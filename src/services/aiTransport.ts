import { Capacitor, CapacitorHttp } from '@capacitor/core';
import {
  getOrderedModelsForProvider,
  getProviderSpec,
  resolveEndpointUrl,
  type ProviderSpec,
} from '../../shared/ai-providers';
import { parseModelJSON } from '../../server/provider-response';
import type { ConfiguredAgent } from './aiKeys';
import { cloudEnabled, mobileCloud, siteFetch } from './cloud';

export interface AiPageInput {
  number: number;
  text?: string;
  image?: string;
}

export class ProviderCallError extends Error {
  constructor(
    public status: number | undefined,
    message: string,
    public kind: 'auth' | 'rate' | 'timeout' | 'output' | 'network' | 'provider' | 'not_found',
    public rawText?: string,
  ) {
    super(message);
  }
}

export interface TransportResult {
  rawText: string;
  json?: unknown;
  modelUsed: string;
  latencyMs: number;
  estInputTokens: number;
  estOutputTokens: number;
}

let openRouterTextCache: { expires: number; ids: string[] } | null = null;
let openRouterVisionCache: { expires: number; ids: string[] } | null = null;
const openRouterVisionIds = new Set<string>();

const OPENROUTER_FREE_PRIORITY = [
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'particle-ai/particle-1:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-lightning:free',
  'recursive/flint-v1.1:free',
  'liquid/lfm-3-1.7b:free',
];

const OPENROUTER_FREE_VISION_FALLBACK = [
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'particle-ai/particle-1:free',
];

export function isOpenRouterModelVisionCapable(modelId: string): boolean {
  return openRouterVisionIds.has(modelId);
}

export function resetOpenRouterCacheForTests(): void {
  openRouterTextCache = null;
  openRouterVisionCache = null;
  openRouterVisionIds.clear();
}

async function httpPost(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ status: number; data: any; text: string }> {
  if (signal?.aborted) throw new ProviderCallError(undefined, 'Cancelled by user.', 'network');

  // On Android APK, CapacitorHttp bypasses WebView CORS limits natively.
  if (Capacitor.isNativePlatform()) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new ProviderCallError(
              408,
              `Timed out after ${Math.round(timeoutMs / 1000)}s.`,
              'timeout',
            ),
          ),
        timeoutMs,
      );
    });
    // CapacitorHttp has no native abort/cancel call, so reject the logical request
    // immediately on Pause and ignore any late response. This keeps Stop instant and
    // prevents a paused import from continuing into the next page/batch.
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () =>
        reject(new ProviderCallError(undefined, 'Cancelled by user.', 'network'));
      if (signal?.aborted) onAbort();
      else signal?.addEventListener('abort', onAbort, { once: true });
    });
    try {
      const res = await Promise.race([
        CapacitorHttp.request({
          url,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          data: body,
          connectTimeout: Math.min(20000, timeoutMs),
          readTimeout: timeoutMs,
        }),
        timeout,
        aborted,
      ]);
      const text = typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? {});
      let parsed: any = res.data;
      if (typeof res.data === 'string') {
        try {
          parsed = JSON.parse(res.data);
        } catch {
          parsed = { raw: res.data };
        }
      }
      return { status: res.status, data: parsed, text };
    } finally {
      if (timer) clearTimeout(timer);
      if (onAbort) signal?.removeEventListener('abort', onAbort);
    }
  }

  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const runFetch = async (useProxy: boolean) => {
    const options: RequestInit = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(useProxy ? {} : headers),
      },
      body: JSON.stringify(useProxy ? { url, headers, body, timeoutMs } : body),
      signal: controller.signal,
    };
    const r = useProxy
      ? mobileCloud
        ? await siteFetch('ai-proxy', options)
        : await fetch('/api/ai-proxy', options)
      : await fetch(url, options);
    const text = await r.text();
    let parsed: any = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { raw: text };
    }
    return { status: r.status, data: parsed, text };
  };

  try {
    try {
      return await runFetch(false);
    } catch (err) {
      if (timedOut)
        throw new ProviderCallError(408, `Timed out after ${Math.round(timeoutMs / 1000)}s.`, 'timeout');
      if (signal?.aborted) throw err;
      // On hosted Web/Netlify builds, fall back to /api/ai-proxy if browser CORS blocked the direct call.
      if (cloudEnabled) return await runFetch(true);
      if (typeof location !== 'undefined' && /^https?:$/i.test(location.protocol)) {
        try {
          const proxied = await runFetch(true);
          if (proxied.status !== 404) return proxied;
        } catch {
          // Proxy endpoint unavailable; throw original direct error.
        }
      }
      throw err;
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function listOpenRouterFreeModels(visionNeeded: boolean): Promise<string[]> {
  const existing = visionNeeded ? openRouterVisionCache : openRouterTextCache;
  if (existing && existing.expires > Date.now()) return existing.ids;
  const fallback = visionNeeded ? OPENROUTER_FREE_VISION_FALLBACK : OPENROUTER_FREE_PRIORITY;
  try {
    const r = await fetch('https://openrouter.ai/api/v1/models');
    if (!r.ok) return fallback;
    const json = (await r.json()) as {
      data?: { id: string; pricing?: Record<string, string>; architecture?: { input_modalities?: string[] } }[];
    };
    const allFree = (json.data ?? []).filter(
      (m) =>
        m.id.endsWith(':free') &&
        Number(m.pricing?.prompt) === 0 &&
        Number(m.pricing?.completion) === 0 &&
        !/toolcall/i.test(m.id),
    );
    for (const m of allFree) {
      if (m.architecture?.input_modalities?.includes('image')) {
        openRouterVisionIds.add(m.id);
      }
    }
    const textIds = [
      ...OPENROUTER_FREE_PRIORITY.filter((id) => allFree.some((m) => m.id === id)),
      ...allFree.map((m) => m.id).filter((id) => !OPENROUTER_FREE_PRIORITY.includes(id)),
    ].slice(0, 12);
    const visionFree = allFree.filter((m) => m.architecture?.input_modalities?.includes('image'));
    const visionIds = [
      ...OPENROUTER_FREE_PRIORITY.filter((id) => visionFree.some((m) => m.id === id)),
      ...visionFree.map((m) => m.id).filter((id) => !OPENROUTER_FREE_PRIORITY.includes(id)),
    ].slice(0, 12);

    const expires = Date.now() + 1800_000;
    openRouterTextCache = { expires, ids: textIds.length ? textIds : OPENROUTER_FREE_PRIORITY };
    openRouterVisionCache = {
      expires,
      ids: visionIds.length ? visionIds : OPENROUTER_FREE_VISION_FALLBACK,
    };
    return visionNeeded ? openRouterVisionCache.ids : openRouterTextCache.ids;
  } catch {
    return fallback;
  }
}

function extractErrorMessage(data: any, status: number): string {
  const detail =
    data?.error?.metadata?.raw ||
    data?.error?.message ||
    data?.message ||
    (typeof data?.error === 'string' ? data.error : '') ||
    (typeof data?.raw === 'string' ? data.raw.slice(0, 220) : '');
  return detail ? `HTTP ${status}: ${String(detail).slice(0, 220)}` : `HTTP ${status} from provider`;
}

function classifyHttpError(status: number, data: any): ProviderCallError {
  const msg = extractErrorMessage(data, status);
  if (status === 401 || status === 402 || status === 403) return new ProviderCallError(status, msg, 'auth');
  if (status === 404) return new ProviderCallError(status, msg, 'not_found');
  if (status === 429) return new ProviderCallError(status, msg, 'rate');
  if (status === 408 || status === 504) return new ProviderCallError(status, msg, 'timeout');
  return new ProviderCallError(status, msg, 'provider');
}

function stripDataPrefix(dataUrl: string): { mimeType: string; data: string } {
  const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (m) return { mimeType: m[1], data: m[2] };
  return { mimeType: 'image/jpeg', data: dataUrl.split(',')[1] || dataUrl };
}

function buildPayload(
  spec: ProviderSpec,
  modelId: string,
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  pages: AiPageInput[],
  maxTokens: number,
  requireJson: boolean,
): { headers: Record<string, string>; body: unknown } {
  if (spec.protocol === 'gemini') {
    const isGemma = modelId.startsWith('gemma-');
    const parts: any[] = [];
    if (isGemma) {
      parts.push({
        text: `${systemPrompt}\n${requireJson ? 'Return valid JSON only.\n' : ''}\n${userPrompt}`,
      });
    } else {
      parts.push({ text: userPrompt });
    }
    for (const p of pages) {
      if (p.text) parts.push({ text: `[Page ${p.number}]\n${p.text}` });
      if (p.image) {
        const { mimeType, data } = stripDataPrefix(p.image);
        parts.push({ text: `Image for page ${p.number}:` });
        parts.push({ inlineData: { mimeType, data } });
      }
    }
    return {
      headers: { 'X-goog-api-key': apiKey },
      body: {
        ...(!isGemma ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
        contents: [{ role: 'user', parts }],
        generationConfig: {
          maxOutputTokens: maxTokens,
          ...(requireJson && !isGemma ? { responseMimeType: 'application/json' } : {}),
        },
      },
    };
  }

  if (spec.protocol === 'anthropic') {
    const content: any[] = [{ type: 'text', text: userPrompt }];
    for (const p of pages) {
      if (p.text) content.push({ type: 'text', text: `[Page ${p.number}]\n${p.text}` });
      if (p.image) {
        const { mimeType, data } = stripDataPrefix(p.image);
        content.push({
          type: 'image',
          source: { type: 'base64', media_type: mimeType, data },
        });
      }
    }
    return {
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: {
        model: modelId,
        max_tokens: maxTokens,
        system: systemPrompt,
        messages: [{ role: 'user', content }],
      },
    };
  }

  if (spec.protocol === 'cohere') {
    const pageText = pages.map((p) => `[Page ${p.number}]\n${p.text ?? ''}`).join('\n');
    return {
      headers: { Authorization: `Bearer ${apiKey}` },
      body: {
        model: modelId,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: pageText ? `${userPrompt}\n\n${pageText}` : userPrompt },
        ],
      },
    };
  }

  // OpenAI-compatible protocol (OpenAI, xAI, GitHub Models, OpenRouter, OpenCode Zen, DeepSeek, Groq, Mistral, etc.)
  const hasImages = pages.some((p) => !!p.image);
  let userContent: any;
  if (!hasImages) {
    const pageText = pages.map((p) => `[Page ${p.number}]\n${p.text ?? ''}`).join('\n');
    userContent = pageText ? `${userPrompt}\n\n${pageText}` : userPrompt;
  } else {
    const blocks: any[] = [{ type: 'text', text: userPrompt }];
    for (const p of pages) {
      if (p.text) blocks.push({ type: 'text', text: `[Page ${p.number}]\n${p.text}` });
      if (p.image) {
        blocks.push({ type: 'text', text: `Image for page ${p.number}:` });
        blocks.push({ type: 'image_url', image_url: { url: p.image } });
      }
    }
    userContent = blocks;
  }

  const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` };
  if (spec.id === 'openrouter') {
    headers['HTTP-Referer'] = 'https://monty.study';
    headers['X-Title'] = 'Monty Study';
  }
  return {
    headers,
    body: {
      model: modelId,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
      max_tokens: maxTokens,
      temperature: 0.1,
    },
  };
}

function extractRawText(spec: ProviderSpec, data: any): string {
  if (data?.error) {
    const code = Number(data.error.code);
    throw classifyHttpError(Number.isFinite(code) && code >= 400 ? code : 502, data);
  }
  if (spec.protocol === 'gemini') {
    const parts = data?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return '';
    return parts
      .filter((p: any) => !p.thought)
      .map((p: any) => p.text || '')
      .join('');
  }
  if (spec.protocol === 'anthropic') {
    const blocks = data?.content;
    if (!Array.isArray(blocks)) return '';
    return blocks
      .filter((b: any) => b.type === 'text')
      .map((b: any) => b.text || '')
      .join('');
  }
  if (spec.protocol === 'cohere') {
    return data?.message?.content?.[0]?.text ?? '';
  }
  const msg = data?.choices?.[0]?.message;
  if (msg?.refusal) {
    throw new ProviderCallError(200, `Model refused: ${String(msg.refusal).slice(0, 180)}`, 'provider');
  }
  const content = msg?.content;
  if (Array.isArray(content)) {
    return content
      .filter((part: any) => part?.type === 'text' || typeof part?.text === 'string')
      .map((part: any) => part.text || '')
      .join('');
  }
  return typeof content === 'string' ? content : '';
}

function estimateTokens(textLength: number, imageCount: number): number {
  return Math.max(1, Math.round(textLength / 4) + imageCount * 600);
}

export async function invokeProviderOnce(options: {
  agent: ConfiguredAgent;
  modelOverride?: string;
  systemPrompt: string;
  userPrompt: string;
  pages?: AiPageInput[];
  maxTokens?: number;
  requireJson?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<TransportResult> {
  const {
    agent,
    modelOverride,
    systemPrompt,
    userPrompt,
    pages = [],
    maxTokens = 6000,
    requireJson = true,
    timeoutMs = 45000,
    signal,
  } = options;
  const spec = getProviderSpec(agent.providerId);
  const resolvedDefault = getOrderedModelsForProvider(spec, agent.model)[0] ?? 'gpt-4o-mini';
  const modelId = modelOverride && modelOverride !== 'auto' ? modelOverride : resolvedDefault;
  const url = resolveEndpointUrl(spec, agent.baseUrl, modelId);
  const { headers, body } = buildPayload(
    spec,
    modelId,
    agent.apiKey,
    systemPrompt,
    userPrompt,
    pages,
    maxTokens,
    requireJson,
  );
  const estInputTokens = estimateTokens(
    systemPrompt.length +
      userPrompt.length +
      pages.reduce((s, p) => s + (p.text?.length ?? 0), 0),
    pages.filter((p) => !!p.image).length,
  );
  const started = Date.now();
  const res = await httpPost(url, headers, body, timeoutMs, signal);
  const latencyMs = Date.now() - started;

  if (res.status < 200 || res.status >= 300) throw classifyHttpError(res.status, res.data);

  const rawText = extractRawText(spec, res.data);
  if (!rawText.trim())
    throw new ProviderCallError(res.status, 'Provider returned an empty completion.', 'output');
  const estOutputTokens = estimateTokens(rawText.length, 0);

  if (!requireJson)
    return { rawText, modelUsed: modelId, latencyMs, estInputTokens, estOutputTokens };
  try {
    return {
      rawText,
      json: parseModelJSON(rawText),
      modelUsed: modelId,
      latencyMs,
      estInputTokens,
      estOutputTokens,
    };
  } catch (e) {
    throw new ProviderCallError(
      res.status,
      e instanceof Error ? e.message : 'Model returned invalid JSON.',
      'output',
      rawText,
    );
  }
}

/**
 * Probes an API key across its ordered model cascade (or pinned model) and returns
 * the exact model name and latency that answered, or the full error message.
 */
export async function testAgentConnection(agent: ConfiguredAgent): Promise<{
  ok: boolean;
  latencyMs: number;
  modelUsed: string;
  errorMessage?: string;
}> {
  const spec = getProviderSpec(agent.providerId);
  const candidates =
    spec.id === 'openrouter' && (agent.model === 'auto' || agent.model === 'auto:free')
      ? await listOpenRouterFreeModels(false)
      : getOrderedModelsForProvider(spec, agent.model);

  const started = Date.now();
  let lastError = 'Connection failed.';
  let lastModel = candidates[0] || spec.defaultModel;

  for (const modelToTest of candidates) {
    lastModel = modelToTest;
    try {
      const res = await invokeProviderOnce({
        agent,
        modelOverride: modelToTest,
        systemPrompt: 'You are a health check endpoint. Reply strictly with valid JSON {"ok":true} and nothing else.',
        userPrompt: 'Return {"ok":true}',
        maxTokens: 512,
        requireJson: true,
        timeoutMs: 25000,
      });
      return { ok: true, latencyMs: res.latencyMs, modelUsed: res.modelUsed };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Connection failed.';
      if (err instanceof ProviderCallError && err.kind === 'auth') break;
    }
  }

  return {
    ok: false,
    latencyMs: Date.now() - started,
    modelUsed: lastModel,
    errorMessage: lastError,
  };
}
