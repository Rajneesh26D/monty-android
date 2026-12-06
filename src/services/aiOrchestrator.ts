import {
  estimateCallCostUsd,
  getOrderedModelsForProvider,
  getProviderSpec,
  isModelVisionCapable,
  type ProviderId,
} from '../../shared/ai-providers';
import {
  loadAiVault,
  recordAgentUsage,
  sortAgents,
  type ConfiguredAgent,
} from './aiKeys';
import {
  invokeProviderOnce,
  isOpenRouterModelVisionCapable,
  listOpenRouterFreeModels,
  ProviderCallError,
  type AiPageInput,
} from './aiTransport';

export interface AgentAttemptLog {
  agentLabel: string;
  providerId: ProviderId;
  model: string;
  attempt: number;
  status: 'ok' | 'failed' | 'retrying' | 'skipped';
  detail?: string;
}

export interface AgentStatusEvent {
  active: boolean;
  taskLabel: string;
  providerId?: ProviderId;
  agentLabel?: string;
  model?: string;
  chain?: string[];
  phase: 'running' | 'retrying' | 'switched' | 'succeeded' | 'failed';
  message: string;
  attempt: number;
  maxAttempts: number;
  history: AgentAttemptLog[];
}

export interface LastSuccessfulAgent {
  agentLabel: string;
  model: string;
  providerId?: ProviderId;
}

const LAST_AGENT_STORAGE_KEY = 'monty-last-ai-agent-v1';

function isConcreteModelName(model?: string): model is string {
  const trimmed = model?.trim();
  return (
    !!trimmed &&
    !trimmed.includes('→') &&
    trimmed !== 'choosing model' &&
    trimmed !== 'cloud model'
  );
}

export function getLastSuccessfulAgent(): LastSuccessfulAgent | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(LAST_AGENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastSuccessfulAgent>;
    if (typeof parsed.agentLabel === 'string' && parsed.agentLabel.trim() && isConcreteModelName(parsed.model)) {
      return {
        agentLabel: parsed.agentLabel.trim(),
        model: parsed.model.trim(),
        ...(parsed.providerId ? { providerId: parsed.providerId } : {}),
      };
    }
  } catch {
    /* Ignore storage errors in restricted environments. */
  }
  return null;
}

/** Strips vendor prefixes and `:free` tags and caps length for the compact header pill. */
export function formatCompactModelName(model: string, maxLength = 14): string {
  let clean = model.trim().replace(/:free$/i, '');
  const slash = clean.lastIndexOf('/');
  if (slash >= 0 && slash < clean.length - 1) {
    clean = clean.slice(slash + 1);
  }
  if (clean.length <= maxLength) return clean;
  return clean.slice(0, Math.max(1, maxLength - 1)).trimEnd() + '…';
}

export function getLatestAgentStatus(): AgentStatusEvent | null {
  return latestStatus;
}

export function resetAgentStatusForTests(): void {
  latestStatus = null;
}

export class AggregateAgentError extends Error {
  constructor(
    message: string,
    public history: AgentAttemptLog[],
  ) {
    super(message);
  }
}

const statusListeners = new Set<(event: AgentStatusEvent) => void>();
let latestStatus: AgentStatusEvent | null = null;

export function subscribeAgentStatus(listener: (event: AgentStatusEvent) => void): () => void {
  statusListeners.add(listener);
  if (latestStatus) listener(latestStatus);
  return () => statusListeners.delete(listener);
}

export function emitAgentStatus(event: AgentStatusEvent | null): void {
  latestStatus = event;
  if (!event) return;
  if (event.phase === 'succeeded' && event.agentLabel?.trim() && isConcreteModelName(event.model)) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(
          LAST_AGENT_STORAGE_KEY,
          JSON.stringify({
            agentLabel: event.agentLabel.trim(),
            model: event.model.trim(),
            ...(event.providerId ? { providerId: event.providerId } : {}),
          }),
        );
      }
    } catch {
      /* Ignore storage quota or privacy-mode errors. */
    }
  }
  for (const listener of statusListeners) listener(event);
}

async function resolveCandidateModels(agent: ConfiguredAgent, visionNeeded: boolean): Promise<string[]> {
  const spec = getProviderSpec(agent.providerId);
  if (spec.id === 'openrouter' && (agent.model === 'auto:free' || agent.model === 'auto')) {
    return listOpenRouterFreeModels(visionNeeded);
  }
  return getOrderedModelsForProvider(spec, agent.model);
}

/**
 * Executes an AI task across active (non-retired) user agents strictly in priority order
 * (Gemini 1..9 cascade -> OpenAI -> Anthropic -> xAI -> GitHub Copilot -> OpenRouter -> OpenCode -> others).
 * Retries once on transient errors/timeouts before switching to the next model/agent.
 */
export async function runWithAgentFallback<T>(options: {
  taskLabel: string;
  systemPrompt: string;
  userPrompt: string;
  pages?: AiPageInput[];
  maxTokens?: number;
  requireJson?: boolean;
  validate: (raw: unknown, rawText: string) => T;
  signal?: AbortSignal;
  agentsOverride?: ConfiguredAgent[];
  timeoutMsOverride?: number;
}): Promise<{ result: T; agentLabel: string; modelUsed: string; history: AgentAttemptLog[] }> {
  const vault = await loadAiVault();
  const agents = sortAgents(
    (options.agentsOverride ?? vault.agents).filter(
      (a) => a.enabled && !a.retired && a.apiKey.trim(),
    ),
  );
  const timeoutMs = options.timeoutMsOverride ?? vault.prefs.timeoutSeconds * 1000;
  const maxAttemptsPerModel = vault.prefs.retryOnce ? 2 : 1;
  const pages = options.pages ?? [];
  const visionNeeded = pages.some((p) => !!p.image);
  const history: AgentAttemptLog[] = [];

  for (const agent of agents) {
    if (options.signal?.aborted) throw new Error('Operation paused by user.');
    const spec = getProviderSpec(agent.providerId);
    const models = await resolveCandidateModels(agent, visionNeeded);
    let agentAuthFailed = false;

    for (const model of models) {
      if (agentAuthFailed) break;
      if (options.signal?.aborted) throw new Error('Operation paused by user.');
      if (
        visionNeeded &&
        !isModelVisionCapable(spec, model) &&
        !(spec.id === 'openrouter' && isOpenRouterModelVisionCapable(model))
      ) {
        history.push({
          agentLabel: agent.label,
          providerId: agent.providerId,
          model,
          attempt: 0,
          status: 'skipped',
          detail: 'Model does not support page images',
        });
        continue;
      }

      for (let attempt = 1; attempt <= maxAttemptsPerModel; attempt++) {
        emitAgentStatus({
          active: true,
          taskLabel: options.taskLabel,
          providerId: agent.providerId,
          agentLabel: agent.label,
          model,
          phase: attempt > 1 ? 'retrying' : history.length ? 'switched' : 'running',
          message:
            attempt > 1
              ? `${agent.label} (${model}) retrying (${attempt}/${maxAttemptsPerModel})…`
              : `${history.length ? 'Switched to ' : 'Using '}${agent.label} (${model})`,
          attempt,
          maxAttempts: maxAttemptsPerModel,
          history: [...history],
        });

        try {
          const res = await invokeProviderOnce({
            agent,
            modelOverride: model,
            systemPrompt: options.systemPrompt,
            userPrompt: options.userPrompt,
            pages,
            maxTokens: options.maxTokens,
            requireJson: options.requireJson,
            timeoutMs,
            signal: options.signal,
          });
          const validated = options.validate(res.json ?? res.rawText, res.rawText);
          const estCostUsd = estimateCallCostUsd(
            spec,
            res.modelUsed,
            res.estInputTokens,
            res.estOutputTokens,
          );
          if (!options.agentsOverride) {
            void recordAgentUsage(agent.id, {
              ok: true,
              modelUsed: res.modelUsed,
              inputTokens: res.estInputTokens,
              outputTokens: res.estOutputTokens,
              estCostUsd,
            }).catch(() => {});
          }
          history.push({
            agentLabel: agent.label,
            providerId: agent.providerId,
            model: res.modelUsed,
            attempt,
            status: 'ok',
            detail: `${res.latencyMs}ms`,
          });
          emitAgentStatus({
            active: false,
            taskLabel: options.taskLabel,
            providerId: agent.providerId,
            agentLabel: agent.label,
            model: res.modelUsed,
            phase: 'succeeded',
            message: `${agent.label} (${res.modelUsed}) succeeded in ${res.latencyMs}ms`,
            attempt,
            maxAttempts: maxAttemptsPerModel,
            history: [...history],
          });
          return {
            result: validated,
            agentLabel: agent.label,
            modelUsed: res.modelUsed,
            history,
          };
        } catch (err) {
          if (options.signal?.aborted) throw err;
          const msg = err instanceof Error ? err.message : 'Unknown error';
          const isAuth = err instanceof ProviderCallError && err.kind === 'auth';
          const isNotFound = err instanceof ProviderCallError && err.kind === 'not_found';
          const isBadRequest =
            err instanceof ProviderCallError &&
            err.kind === 'provider' &&
            (err.status === 400 || err.status === 200);
          // In multi-model cascade mode, advance immediately on 429 rate limits instead of sleeping and hammering the same rate-limited model twice.
          const skipSameModelRetry =
            isAuth ||
            isNotFound ||
            isBadRequest ||
            (models.length > 1 && err instanceof ProviderCallError && err.kind === 'rate');
          if (isAuth) agentAuthFailed = true;
          history.push({
            agentLabel: agent.label,
            providerId: agent.providerId,
            model,
            attempt,
            status:
              attempt < maxAttemptsPerModel && !skipSameModelRetry ? 'retrying' : 'failed',
            detail: msg,
          });
          if (skipSameModelRetry || attempt >= maxAttemptsPerModel) {
            if (!options.agentsOverride) {
              void recordAgentUsage(agent.id, {
                ok: false,
                modelUsed: model,
                inputTokens: 0,
                outputTokens: 0,
                estCostUsd: 0,
              }).catch(() => {});
            }
            break;
          }
          await new Promise((r) => setTimeout(r, 1200));
        }
      }
    }
  }

  const summary = history.length
    ? history
        .filter((h) => h.status === 'failed')
        .map((h) => `${h.agentLabel} (${h.model}): ${h.detail}`)
        .join(' | ')
    : 'No active AI key is configured. Add one in Settings → AI Agents, or connect this phone to use the cloud agents.';
  emitAgentStatus({
    active: false,
    taskLabel: options.taskLabel,
    phase: 'failed',
    message: summary,
    attempt: 0,
    maxAttempts: maxAttemptsPerModel,
    history,
  });
  throw new AggregateAgentError(summary, history);
}
