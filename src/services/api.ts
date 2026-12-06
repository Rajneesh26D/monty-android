import { aiResponseSchema, discoverySchema, type ProcessRequest } from '../../shared/validation';
import { getToken, setToken } from '../storage/repository';
import { mobileCloud, mobileConnection, siteFetch } from './cloud';
import { loadAiVault } from './aiKeys';
import {
  runWithAgentFallback,
  emitAgentStatus,
  getLastSuccessfulAgent,
  AggregateAgentError,
  type AiSessionTracker,
  type CloudProviderId,
} from './aiOrchestrator';
import { PRIORITY, validateOutput } from '../../server/models';
import { SYSTEM_PROMPT, DISCOVERY_PROMPT, ENRICH_PROMPT } from '../../server/prompt';
import {
  generalPrompt,
  mathsPrompt,
  validateGeneral,
  validatePartialQuestions,
} from '../../shared/ai-validators';
// Avoid newer AbortSignal static methods: Android 7-era WebViews only have
// AbortController and abort events. Always release the timer and listener.
const CLOUD_AGENT_CHAIN = ['Gemini', 'InferX', 'OpenRouter'];
const ALL_CLOUD_PROVIDERS: readonly CloudProviderId[] = ['gemini', 'inferx', 'openrouter'];

export interface UnresolvedAiReport {
  unresolvedQuestions: number[];
  unresolvedPages: number[];
  failureSummary: string;
}

export class CloudRequestError extends Error {
  failedCloudProviders?: CloudProviderId[];
  status?: number;
  constructor(message: string, options?: { failedCloudProviders?: CloudProviderId[]; status?: number }) {
    super(message);
    this.failedCloudProviders = options?.failedCloudProviders;
    this.status = options?.status;
  }
}

export function formatUnresolvedReport(report: UnresolvedAiReport): string {
  const parts: string[] = [];
  if (report.unresolvedQuestions.length)
    parts.push(`Unresolved questions: ${report.unresolvedQuestions.join(', ')}`);
  if (report.unresolvedPages.length)
    parts.push(`Unresolved pages: ${report.unresolvedPages.join(', ')}`);
  if (report.failureSummary) parts.push(report.failureSummary);
  return parts.join(' · ');
}

function recordCloudFailures(
  tracker: AiSessionTracker | undefined,
  failed?: CloudProviderId[],
  fallbackToAllRemaining?: boolean,
) {
  if (!tracker) return;
  if (failed?.length) {
    for (const p of failed) tracker.markCloudProviderExhausted(p);
  } else if (fallbackToAllRemaining) {
    for (const p of ALL_CLOUD_PROVIDERS) tracker.markCloudProviderExhausted(p);
  }
}

function skipCloudList(
  retired: CloudProviderId[] | undefined,
  tracker?: AiSessionTracker,
): CloudProviderId[] {
  return [
    ...new Set([
      ...(retired ?? []),
      ...(tracker ? [...tracker.exhaustedCloudProviders] : []),
    ]),
  ];
}

function emitCloudPhaseStatus(options: {
  taskLabel: string;
  phase: 'running' | 'succeeded' | 'failed';
  provider?: string;
  model?: string;
  error?: unknown;
}) {
  const last = getLastSuccessfulAgent();
  if (options.phase === 'succeeded') {
    const agentLabel = options.provider ? `Cloud ${options.provider}` : 'Cloud';
    const model = options.model?.trim() || last?.model || 'cloud model';
    emitAgentStatus({
      active: false,
      taskLabel: options.taskLabel,
      providerId: cloudProviderId(options.provider),
      agentLabel,
      model,
      phase: 'succeeded',
      message: options.model ? `${agentLabel} (${options.model}) finished` : `${agentLabel} finished`,
      attempt: 1,
      maxAttempts: 1,
      history: [
        {
          agentLabel,
          providerId: cloudProviderId(options.provider),
          model,
          attempt: 1,
          status: 'ok',
          detail: 'Shared cloud agents',
        },
      ],
    });
    return;
  }
  emitAgentStatus({
    active: options.phase === 'running',
    taskLabel: options.taskLabel,
    providerId: last?.providerId,
    agentLabel: last?.agentLabel ?? 'Cloud',
    model: last?.model ?? 'choosing model',
    chain: CLOUD_AGENT_CHAIN,
    phase: options.phase,
    message:
      options.phase === 'running'
        ? 'Trying the shared cloud agents…'
        : options.error instanceof Error
          ? options.error.message
          : 'The shared cloud agents could not finish.',
    attempt: 1,
    maxAttempts: 3,
    history: [],
  });
}

function cloudProviderId(name?: string): 'gemini' | 'inferx' | 'openrouter' {
  if (name === 'Gemini') return 'gemini';
  if (name === 'InferX') return 'inferx';
  return 'openrouter';
}
async function request(
  url: string,
  body: unknown,
  headers: Record<string, string>,
  milliseconds: number,
  external?: AbortSignal,
) {
  const controller = new AbortController();
  let expired = false;
  const abort = () => controller.abort();
  if (external?.aborted) abort();
  else external?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, milliseconds);
  try {
    const options: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    };
    const r =
      mobileCloud && url.startsWith('/api/')
        ? await siteFetch(url.slice(5), options)
        : await fetch(url, options);
    const json = await r.json();
    if (!r.ok) {
      const failed = Array.isArray(json.failedCloudProviders)
        ? (json.failedCloudProviders as CloudProviderId[])
        : undefined;
      throw new CloudRequestError(
        json.error || 'The service is unavailable. Retry later.',
        { failedCloudProviders: failed, status: r.status },
      );
    }
    return json;
  } catch (e) {
    if (expired) throw new Error('The request timed out. Your import progress is saved.');
    throw e;
  } finally {
    clearTimeout(timer);
    external?.removeEventListener('abort', abort);
  }
}
export function normalizeBackend(value: string): string {
  const url = new URL(value.trim());
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))
  )
    throw new Error('Use an HTTPS backend address.');
  if (url.username || url.password || url.search || url.hash)
    throw new Error('Enter the backend address without credentials, query, or fragment.');
  return url.origin;
}
export async function connectBackend(address: string, code: string) {
  const url = normalizeBackend(address);
  const json = await request(url + '/pair', { code: code.trim() }, {}, 20000);
  if (!/^[a-f0-9]{64}$/.test(json.token))
    throw new Error('The backend returned an invalid device credential.');
  await setToken(json.token);
  return url;
}
export async function processBatch(
  url: string,
  input: ProcessRequest,
  signal?: AbortSignal,
  sessionTracker?: AiSessionTracker,
) {
  const vault = await loadAiVault();
  const hasLocalAgents =
    !sessionTracker?.localAgentsExhausted &&
    vault.agents.some((a) => a.enabled && !a.retired && a.apiKey.trim());
  let localError: unknown;
  if (hasLocalAgents) {
    try {
      const task = input.mode === 'discover' ? DISCOVERY_PROMPT : ENRICH_PROMPT;
      const entries = input.entries.map((e) => ({
        candidateId: e.candidateId,
        word: e.word,
        context: {
          meaningEn: e.meaningEn,
          meaningHi: e.meaningHi,
          synonyms: e.synonyms.map((r) => r.term),
          antonyms: e.antonyms.map((r) => r.term),
        },
        missing: (
          ['meaningEn', 'meaningHi', 'mnemonic', 'example', 'synonyms', 'antonyms'] as const
        ).filter((k) => !e[k].length),
      }));
      const pages = input.pages.map(({ number, text, image }) => ({ number, text, image }));
      const { result, modelUsed } = await runWithAgentFallback({
        taskLabel: input.mode === 'discover' ? 'Discover vocabulary' : 'Enrich vocabulary',
        systemPrompt: SYSTEM_PROMPT + '\n' + task,
        userPrompt: JSON.stringify(
          input.mode === 'discover' ? { pages: input.pages.map(({ number, text }) => ({ number, text })) } : { entries },
        ),
        pages,
        signal,
        sessionTracker,
        validate: (raw) => validateOutput(raw, input),
      });
      return input.mode === 'discover'
        ? discoverySchema.parse(result)
        : aiResponseSchema.parse({ ...result, model: modelUsed });
    } catch (err) {
      if (signal?.aborted) throw err;
      localError = err;
    }
  }
  const skipCloudProviders = skipCloudList(vault.prefs.retiredCloudProviders, sessionTracker);
  const allCloudRetired = ALL_CLOUD_PROVIDERS.every((id) => skipCloudProviders.includes(id));
  if (allCloudRetired) {
    throw (
      localError ??
      new AggregateAgentError(
        'All cloud and local AI agents are retired or exhausted for this session. Reactivate an agent in AI Agents Dashboard or edit manually.',
        [],
      )
    );
  }
  const cloudPayload = skipCloudProviders.length ? { ...input, skipCloudProviders } : input;
  if (import.meta.env.VITE_HOSTED === 'true' || mobileCloud) {
    try {
      const json = await request('/api/process', cloudPayload, {}, 330000, signal);
      recordCloudFailures(sessionTracker, json?.failedCloudProviders);
      return input.mode === 'discover' ? discoverySchema.parse(json) : aiResponseSchema.parse(json);
    } catch (backendError) {
      recordCloudFailures(
        sessionTracker,
        backendError instanceof CloudRequestError ? backendError.failedCloudProviders : undefined,
        true,
      );
      throw localError ?? backendError;
    }
  }
  const token = await getToken();
  if (!url || !token) {
    if (localError) throw localError;
    throw new AggregateAgentError(
      'Add an AI API key in Settings → AI Providers, or connect the free backend to fill missing information.',
      [],
    );
  }
  try {
    const json = await request(
      normalizeBackend(url) + '/process',
      cloudPayload,
      { Authorization: `Bearer ${token}` },
      330000,
      signal,
    );
    recordCloudFailures(sessionTracker, json?.failedCloudProviders);
    return input.mode === 'discover' ? discoverySchema.parse(json) : aiResponseSchema.parse(json);
  } catch (backendError) {
    recordCloudFailures(
      sessionTracker,
      backendError instanceof CloudRequestError ? backendError.failedCloudProviders : undefined,
      true,
    );
    throw localError ?? backendError;
  }
}

export async function extractGeneral(
  input: import('../../shared/general').GeneralRequest & {
    customPrompt?: string;
    skipLocalAgents?: boolean;
    priorLocalError?: Error;
  },
  signal?: AbortSignal,
  sessionTracker?: AiSessionTracker,
) {
  const { customPrompt, skipLocalAgents, priorLocalError, ...payload } = input;
  const vault = await loadAiVault();
  const hasLocalAgents =
    !skipLocalAgents &&
    !sessionTracker?.localAgentsExhausted &&
    vault.agents.some((a) => a.enabled && !a.retired && a.apiKey.trim());
  let localError: unknown = priorLocalError;
  if (hasLocalAgents) {
    try {
      const system = customPrompt?.trim()
        ? `${generalPrompt}\n\nADDITIONAL USER INSTRUCTIONS:\n${customPrompt.trim()}`
        : generalPrompt;
      const { result } = await runWithAgentFallback({
        taskLabel: `Extract ${payload.area} content`,
        systemPrompt: system,
        userPrompt: JSON.stringify({ area: payload.area }),
        pages: payload.pages,
        maxTokens: 10000,
        signal,
        sessionTracker,
        validate: (raw) => validateGeneral(raw, payload),
      });
      return result;
    } catch (err) {
      if (signal?.aborted) throw err;
      localError = err;
    }
  }
  const skipCloudProviders = skipCloudList(vault.prefs.retiredCloudProviders, sessionTracker);
  const allCloudRetired = ALL_CLOUD_PROVIDERS.every((id) => skipCloudProviders.includes(id));
  if (allCloudRetired) {
    throw (
      localError ??
      new AggregateAgentError(
        'All cloud and local AI agents are retired or exhausted for this session. Reactivate an agent in AI Agents Dashboard or edit manually.',
        [],
      )
    );
  }
  if (import.meta.env.VITE_OFFLINE === 'true') {
    if (localError) throw localError;
    throw new AggregateAgentError(
      'Add an AI API key in Settings → AI Providers, or use the online app to extract PDFs.',
      [],
    );
  }
  try {
    // The shared backend's /api/extract prompt is fixed, so carry user instructions in
    // the first page's text. This also works with older deployed backends that do not
    // know about customPrompt.
    emitCloudPhaseStatus({
      taskLabel: `Extract ${payload.area} content`,
      phase: 'running',
    });
    const basePayload = {
      ...payload,
      ...(skipCloudProviders.length ? { skipCloudProviders } : {}),
    };
    const cloudPayload = customPrompt?.trim()
      ? {
          ...basePayload,
          pages: basePayload.pages.map((page, index) =>
            index === 0
              ? {
                  ...page,
                  text: `USER CUSTOM INSTRUCTIONS:\n${customPrompt.trim()}\n\n${page.text}`.slice(
                    0,
                    30000,
                  ),
                }
              : page,
          ),
        }
      : basePayload;
    const json = await request('/api/extract', cloudPayload, {}, 180000, signal);
    const { generalOutputSchema } = await import('../../shared/general');
    const parsed = generalOutputSchema.parse(json);
    recordCloudFailures(sessionTracker, parsed.failedCloudProviders);
    emitCloudPhaseStatus({
      taskLabel: `Extract ${payload.area} content`,
      phase: 'succeeded',
      provider: parsed.provider,
      model: parsed.model,
    });
    return parsed;
  } catch (backendError) {
    recordCloudFailures(
      sessionTracker,
      backendError instanceof CloudRequestError ? backendError.failedCloudProviders : undefined,
      true,
    );
    emitCloudPhaseStatus({
      taskLabel: `Extract ${payload.area} content`,
      phase: 'failed',
      error: backendError,
    });
    throw localError ?? backendError;
  }
}

export async function extractMaths(
  input: import('../../shared/maths-extraction').MathsRequest,
  signal?: AbortSignal,
  sessionTracker?: AiSessionTracker,
) {
  const vault = await loadAiVault();
  const hasLocalAgents =
    !sessionTracker?.localAgentsExhausted &&
    vault.agents.some((a) => a.enabled && !a.retired && a.apiKey.trim());
  let localError: unknown;
  if (hasLocalAgents) {
    try {
      const { pages, ...metadata } = input;
      const { result } = await runWithAgentFallback({
        taskLabel: 'Recover maths questions',
        systemPrompt: mathsPrompt,
        userPrompt: JSON.stringify(metadata),
        pages,
        maxTokens: 10000,
        signal,
        sessionTracker,
        validate: (raw) => validatePartialQuestions(raw, input),
      });
      return result;
    } catch (err) {
      if (signal?.aborted) throw err;
      localError = err;
    }
  }
  const skipCloudProviders = skipCloudList(vault.prefs.retiredCloudProviders, sessionTracker);
  const allCloudRetired = ALL_CLOUD_PROVIDERS.every((id) => skipCloudProviders.includes(id));
  if (allCloudRetired) {
    throw (
      localError ??
      new AggregateAgentError(
        'All cloud and local AI agents are retired or exhausted for this session. Reactivate an agent in AI Agents Dashboard or edit manually.',
        [],
      )
    );
  }
  try {
    emitCloudPhaseStatus({
      taskLabel: 'Recover maths questions',
      phase: 'running',
    });
    const cloudPayload = skipCloudProviders.length ? { ...input, skipCloudProviders } : input;
    const json = await request('/api/extract', cloudPayload, {}, 150000, signal);
    const { mathsOutputSchema } = await import('../../shared/maths-extraction');
    const parsed = mathsOutputSchema.parse(json);
    recordCloudFailures(sessionTracker, parsed.failedCloudProviders);
    emitCloudPhaseStatus({
      taskLabel: 'Recover maths questions',
      phase: 'succeeded',
      provider: parsed.provider,
      model: parsed.model,
    });
    return parsed;
  } catch (backendError) {
    recordCloudFailures(
      sessionTracker,
      backendError instanceof CloudRequestError ? backendError.failedCloudProviders : undefined,
      true,
    );
    emitCloudPhaseStatus({
      taskLabel: 'Recover maths questions',
      phase: 'failed',
      error: backendError,
    });
    throw localError ?? backendError;
  }
}

export interface CloudBuiltInAgent {
  id: 'gemini' | 'inferx' | 'openrouter';
  name: string;
  configured: boolean;
  retired: boolean;
  costLabel: string;
  models: string[];
}

export async function fetchCloudAgents(backendUrl?: string): Promise<CloudBuiltInAgent[]> {
  const vault = await loadAiVault();
  const localRetired = new Set(vault.prefs.retiredCloudProviders ?? []);
  const defaultCloudList = (aiConfigured: boolean): CloudBuiltInAgent[] => [
    {
      id: 'gemini',
      name: 'Cloud Gemini (Backend Secret)',
      configured: aiConfigured,
      retired: localRetired.has('gemini'),
      costLabel: 'Free tier / Connected backend',
      models: ['gemini-flash-latest'],
    },
    {
      id: 'inferx',
      name: 'Cloud InferX DeepSeek (Backend Secret)',
      configured: aiConfigured,
      retired: localRetired.has('inferx'),
      costLabel: 'Free tier / Connected backend',
      models: ['deepseek-v4.1-flash-1017-basic'],
    },
    {
      id: 'openrouter',
      name: 'Cloud OpenRouter Free Pool (Backend Secret)',
      configured: aiConfigured,
      retired: localRetired.has('openrouter'),
      costLabel: '$0 OpenRouter :free pool',
      models: [...PRIORITY],
    },
  ];

  // 1. Hosted web or paired Android mobileCloud gateway
  if (import.meta.env.VITE_HOSTED === 'true' || mobileCloud) {
    if (mobileCloud) {
      const conn = await mobileConnection();
      if (!conn || conn.expiresAt <= Date.now()) return [];
    }
    try {
      const r = mobileCloud ? await siteFetch('agents', { method: 'GET' }) : await fetch('/api/agents');
      if (r.ok) {
        const json = (await r.json()) as { agents?: CloudBuiltInAgent[] };
        if (Array.isArray(json.agents) && json.agents.length) {
          return json.agents.map((a) => ({
            ...a,
            retired: a.retired || localRetired.has(a.id),
          }));
        }
      }
    } catch {
      /* Older deployed gateway doesn't expose /api/agents yet; fall through to /api/health. */
    }
    try {
      const hr = mobileCloud ? await siteFetch('health', { method: 'GET' }) : await fetch('/api/health');
      if (hr.ok) {
        const health = (await hr.json()) as { ok?: boolean; ai?: boolean };
        if (health.ok) return defaultCloudList(health.ai !== false);
      }
    } catch {
      /* Fallback failed cleanly. */
    }
    return [];
  }

  // 2. Manual Settings backendUrl + Bearer token connection
  if (backendUrl?.trim()) {
    const token = await getToken();
    if (token) {
      try {
        const origin = normalizeBackend(backendUrl);
        const r = await fetch(`${origin}/health`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (r.ok) {
          const health = (await r.json()) as { ok?: boolean; ai?: boolean };
          if (health.ok) return defaultCloudList(health.ai !== false);
        }
      } catch {
        return [];
      }
    }
  }

  return [];
}

export async function saveCloudAgentsRetired(
  retired: ('gemini' | 'inferx' | 'openrouter')[],
): Promise<boolean> {
  if (!import.meta.env.VITE_HOSTED && !mobileCloud) return false;
  try {
    const options: RequestInit = {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ retired }),
    };
    const r = mobileCloud ? await siteFetch('agents', options) : await fetch('/api/agents', options);
    return r.ok;
  } catch {
    return false;
  }
}

/**
 * Runs an arbitrary validated JSON AI prompt through configured user agents in priority order,
 * with automatic timeout, retry-once, fallback cascade, and optional connected-backend fallback.
 */
export async function runCustomJsonAi<T>(options: {
  taskLabel: string;
  systemPrompt: string;
  userPrompt: string;
  pages?: { number: number; text?: string; image?: string }[];
  maxTokens?: number;
  validate: (raw: unknown) => T;
  signal?: AbortSignal;
  sessionTracker?: AiSessionTracker;
}): Promise<{ result: T; agentLabel: string; modelUsed: string }> {
  const { result, agentLabel, modelUsed } = await runWithAgentFallback({
    taskLabel: options.taskLabel,
    systemPrompt: options.systemPrompt,
    userPrompt: options.userPrompt,
    pages: options.pages,
    maxTokens: options.maxTokens ?? 8000,
    signal: options.signal,
    sessionTracker: options.sessionTracker,
    validate: (raw) => options.validate(raw),
  });
  return { result, agentLabel, modelUsed };
}
