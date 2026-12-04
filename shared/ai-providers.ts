import { z } from 'zod';

export type ProviderId =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'xai'
  | 'github'
  | 'openrouter'
  | 'opencode'
  | 'deepseek'
  | 'groq'
  | 'mistral'
  | 'together'
  | 'fireworks'
  | 'cerebras'
  | 'perplexity'
  | 'cohere'
  | 'inferx'
  | 'custom';

export type ProviderProtocol = 'gemini' | 'openai' | 'anthropic' | 'cohere';

export interface ProviderModelOption {
  id: string;
  label: string;
  vision: boolean;
  free?: boolean;
  inputPerMillionUsd?: number;
  outputPerMillionUsd?: number;
}

export interface ProviderSpec {
  id: ProviderId;
  name: string;
  vendor: string;
  aliases: string[];
  protocol: ProviderProtocol;
  priorityRank: number;
  defaultBaseUrl: string;
  chatPath: string;
  keyPlaceholder: string;
  corsFriendlyInBrowser: boolean;
  supportsVisionCatalog?: boolean;
  costLabel: string;
  models: ProviderModelOption[];
  defaultModel: string;
}

export const GEMINI_CASCADE_MODELS: readonly ProviderModelOption[] = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
  { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
  { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash Preview', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
  { id: 'gemma-4-31b-it', label: 'Gemma 4 31B IT', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
  { id: 'gemma-4-26b-a4b-it', label: 'Gemma 4 26B A4B IT', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
];

export const AI_PROVIDERS: readonly ProviderSpec[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    vendor: 'Google AI Studio',
    aliases: ['google', 'gemini', 'ai studio', 'hydrogen', 'gemma', 'gemini 3', 'gemini 4'],
    protocol: 'gemini',
    priorityRank: 1,
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    chatPath: '/models/{model}:generateContent',
    keyPlaceholder: 'AIzaSy...',
    corsFriendlyInBrowser: true,
    costLabel: 'Free tier / Pay-as-you-go',
    models: [...GEMINI_CASCADE_MODELS],
    defaultModel: 'auto',
  },
  {
    id: 'openai',
    name: 'OpenAI / ChatGPT',
    vendor: 'OpenAI',
    aliases: ['chatgpt', 'openai', 'gpt', 'gpt-4o', 'gpt-4.1', 'o4-mini'],
    protocol: 'openai',
    priorityRank: 2,
    defaultBaseUrl: 'https://api.openai.com/v1',
    chatPath: '/chat/completions',
    keyPlaceholder: 'sk-proj-...',
    corsFriendlyInBrowser: true,
    costLabel: 'Paid BYOK (~$0.15–$2 / 1M tok)',
    models: [
      { id: 'gpt-4.1', label: 'GPT-4.1', vision: true, inputPerMillionUsd: 2.0, outputPerMillionUsd: 8.0 },
      { id: 'gpt-4o', label: 'GPT-4o', vision: true, inputPerMillionUsd: 2.5, outputPerMillionUsd: 10.0 },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', vision: true, inputPerMillionUsd: 0.4, outputPerMillionUsd: 1.6 },
      { id: 'gpt-4o-mini', label: 'GPT-4o Mini', vision: true, inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
      { id: 'o4-mini', label: 'o4-mini', vision: true, inputPerMillionUsd: 1.1, outputPerMillionUsd: 4.4 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'anthropic',
    name: 'Anthropic / Claude',
    vendor: 'Anthropic',
    aliases: ['anthropic', 'claude', 'sonnet', 'haiku', 'opus'],
    protocol: 'anthropic',
    priorityRank: 3,
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    chatPath: '/messages',
    keyPlaceholder: 'sk-ant-...',
    corsFriendlyInBrowser: true,
    costLabel: 'Paid BYOK (~$0.80–$3 / 1M tok)',
    models: [
      { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5', vision: true, inputPerMillionUsd: 3.0, outputPerMillionUsd: 15.0 },
      { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet', vision: true, inputPerMillionUsd: 3.0, outputPerMillionUsd: 15.0 },
      { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku', vision: true, inputPerMillionUsd: 0.8, outputPerMillionUsd: 4.0 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'xai',
    name: 'xAI / SuperGrok',
    vendor: 'xAI',
    aliases: ['xai', 'grok', 'supergrok', 'super grok', 'grok-3'],
    protocol: 'openai',
    priorityRank: 4,
    defaultBaseUrl: 'https://api.x.ai/v1',
    chatPath: '/chat/completions',
    keyPlaceholder: 'xai-...',
    corsFriendlyInBrowser: true,
    costLabel: 'Paid BYOK (~$0.30–$3 / 1M tok)',
    models: [
      { id: 'grok-2-vision-1212', label: 'Grok 2 Vision', vision: true, inputPerMillionUsd: 2.0, outputPerMillionUsd: 10.0 },
      { id: 'grok-3', label: 'Grok 3', vision: false, inputPerMillionUsd: 3.0, outputPerMillionUsd: 15.0 },
      { id: 'grok-3-mini', label: 'Grok 3 Mini', vision: false, inputPerMillionUsd: 0.3, outputPerMillionUsd: 0.5 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'github',
    name: 'GitHub Copilot / Models',
    vendor: 'GitHub',
    aliases: ['github', 'copilot', 'github copilot', 'github models', 'azure ai'],
    protocol: 'openai',
    priorityRank: 5,
    defaultBaseUrl: 'https://models.github.ai/inference',
    chatPath: '/chat/completions',
    keyPlaceholder: 'ghp_... or github_pat_...',
    corsFriendlyInBrowser: false,
    costLabel: 'Included with GitHub / Free tier',
    models: [
      { id: 'openai/gpt-4.1', label: 'OpenAI GPT-4.1 (GitHub)', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
      { id: 'openai/gpt-4o', label: 'OpenAI GPT-4o (GitHub)', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
      { id: 'meta/Llama-4-Scout-17B-16E-Instruct', label: 'Llama 4 Scout (GitHub)', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
      { id: 'deepseek/DeepSeek-V3', label: 'DeepSeek V3 (GitHub)', vision: false, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    vendor: 'OpenRouter',
    aliases: ['openrouter', 'router', 'free models'],
    protocol: 'openai',
    priorityRank: 6,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    chatPath: '/chat/completions',
    keyPlaceholder: 'sk-or-v1-...',
    corsFriendlyInBrowser: true,
    supportsVisionCatalog: true,
    costLabel: 'Free :free pool ($0) / Credits',
    models: [
      { id: 'auto:free', label: 'Auto Free Catalog (Ranked Fallback)', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
      { id: 'nvidia/nemotron-3.5-super-vl:free', label: 'Nemotron 3.5 Super VL (Free Vision)', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
      { id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', label: 'Nemotron 3 Nano Omni (Free Vision)', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
      { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', label: 'Nemotron 3 Ultra 550B (Free)', vision: false, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
      { id: 'google/gemma-4-31b-it:free', label: 'Gemma 4 31B (Free)', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
      { id: 'google/gemini-3-flash-preview', label: 'Gemini 3 Flash Preview (OpenRouter)', vision: true, inputPerMillionUsd: 0.3, outputPerMillionUsd: 2.5 },
      { id: 'anthropic/claude-sonnet-4.5', label: 'Claude Sonnet 4.5 (OpenRouter)', vision: true, inputPerMillionUsd: 3.0, outputPerMillionUsd: 15.0 },
      { id: 'openai/gpt-4o', label: 'GPT-4o (OpenRouter)', vision: true, inputPerMillionUsd: 2.5, outputPerMillionUsd: 10.0 },
    ],
    defaultModel: 'auto:free',
  },
  {
    id: 'opencode',
    name: 'OpenCode Zen',
    vendor: 'OpenCode',
    aliases: ['opencode', 'opencode zen', 'zen'],
    protocol: 'openai',
    priorityRank: 7,
    defaultBaseUrl: 'https://opencode.ai/zen/v1',
    chatPath: '/chat/completions',
    keyPlaceholder: 'oc-... or public',
    corsFriendlyInBrowser: false,
    costLabel: 'Free tier / Zen credits',
    models: [
      { id: 'gpt-5-nano', label: 'GPT-5 Nano (OpenCode)', vision: true, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
      { id: 'glm-4.7-free', label: 'GLM-4.7 Free (OpenCode)', vision: false, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
      { id: 'big-pickle', label: 'Big Pickle (OpenCode)', vision: false, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek Direct',
    vendor: 'DeepSeek',
    aliases: ['deepseek', 'deepseek-chat', 'r1'],
    protocol: 'openai',
    priorityRank: 8,
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    chatPath: '/chat/completions',
    keyPlaceholder: 'sk-...',
    corsFriendlyInBrowser: true,
    costLabel: 'Low-cost BYOK (~$0.27 / 1M tok)',
    models: [
      { id: 'deepseek-chat', label: 'DeepSeek Chat (V3)', vision: false, inputPerMillionUsd: 0.27, outputPerMillionUsd: 1.1 },
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner (R1)', vision: false, inputPerMillionUsd: 0.55, outputPerMillionUsd: 2.19 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'groq',
    name: 'Groq LPU',
    vendor: 'Groq',
    aliases: ['groq', 'lpu', 'llama'],
    protocol: 'openai',
    priorityRank: 9,
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    chatPath: '/chat/completions',
    keyPlaceholder: 'gsk_...',
    corsFriendlyInBrowser: true,
    costLabel: 'Free dev tier / Ultra-fast LPU',
    models: [
      { id: 'meta-llama/llama-4-scout-17b-16e-instruct', label: 'Llama 4 Scout (Vision)', vision: true, free: true, inputPerMillionUsd: 0.11, outputPerMillionUsd: 0.34 },
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B', vision: false, free: true, inputPerMillionUsd: 0.59, outputPerMillionUsd: 0.79 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    vendor: 'Mistral',
    aliases: ['mistral', 'pixtral', 'codestral'],
    protocol: 'openai',
    priorityRank: 10,
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    chatPath: '/chat/completions',
    keyPlaceholder: 'mistral key...',
    corsFriendlyInBrowser: true,
    costLabel: 'Free tier / La Plateforme',
    models: [
      { id: 'pixtral-large-latest', label: 'Pixtral Large (Vision)', vision: true, inputPerMillionUsd: 2.0, outputPerMillionUsd: 6.0 },
      { id: 'mistral-small-latest', label: 'Mistral Small', vision: true, inputPerMillionUsd: 0.1, outputPerMillionUsd: 0.3 },
      { id: 'mistral-large-latest', label: 'Mistral Large', vision: false, inputPerMillionUsd: 2.0, outputPerMillionUsd: 6.0 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'together',
    name: 'Together AI',
    vendor: 'Together',
    aliases: ['together', 'together.xyz'],
    protocol: 'openai',
    priorityRank: 11,
    defaultBaseUrl: 'https://api.together.xyz/v1',
    chatPath: '/chat/completions',
    keyPlaceholder: 'together key...',
    corsFriendlyInBrowser: true,
    costLabel: 'Paid / Trial credits',
    models: [
      { id: 'meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8', label: 'Llama 4 Maverick (Vision)', vision: true, inputPerMillionUsd: 0.27, outputPerMillionUsd: 0.85 },
      { id: 'Qwen/Qwen2.5-72B-Instruct-Turbo', label: 'Qwen 2.5 72B Turbo', vision: false, inputPerMillionUsd: 1.2, outputPerMillionUsd: 1.2 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    vendor: 'Fireworks',
    aliases: ['fireworks', 'fireworks.ai'],
    protocol: 'openai',
    priorityRank: 12,
    defaultBaseUrl: 'https://api.fireworks.ai/inference/v1',
    chatPath: '/chat/completions',
    keyPlaceholder: 'fw_...',
    corsFriendlyInBrowser: true,
    costLabel: 'Paid / Trial credits',
    models: [
      { id: 'accounts/fireworks/models/llama4-maverick-instruct-basic', label: 'Llama 4 Maverick', vision: true, inputPerMillionUsd: 0.22, outputPerMillionUsd: 0.88 },
      { id: 'accounts/fireworks/models/deepseek-v3', label: 'DeepSeek V3', vision: false, inputPerMillionUsd: 0.9, outputPerMillionUsd: 0.9 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    vendor: 'Cerebras',
    aliases: ['cerebras', 'wafer'],
    protocol: 'openai',
    priorityRank: 13,
    defaultBaseUrl: 'https://api.cerebras.ai/v1',
    chatPath: '/chat/completions',
    keyPlaceholder: 'csk-...',
    corsFriendlyInBrowser: true,
    costLabel: 'Free dev tier / Ultra-fast WSE',
    models: [
      { id: 'llama-3.3-70b', label: 'Llama 3.3 70B', vision: false, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
      { id: 'qwen-3-32b', label: 'Qwen 3 32B', vision: false, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    vendor: 'Perplexity AI',
    aliases: ['perplexity', 'sonar', 'pplx'],
    protocol: 'openai',
    priorityRank: 14,
    defaultBaseUrl: 'https://api.perplexity.ai',
    chatPath: '/chat/completions',
    keyPlaceholder: 'pplx-...',
    corsFriendlyInBrowser: true,
    costLabel: 'Paid BYOK (~$1–$3 / 1M tok)',
    models: [
      { id: 'sonar-pro', label: 'Sonar Pro', vision: true, inputPerMillionUsd: 3.0, outputPerMillionUsd: 15.0 },
      { id: 'sonar', label: 'Sonar', vision: false, inputPerMillionUsd: 1.0, outputPerMillionUsd: 1.0 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'cohere',
    name: 'Cohere',
    vendor: 'Cohere',
    aliases: ['cohere', 'command a', 'command r'],
    protocol: 'cohere',
    priorityRank: 15,
    defaultBaseUrl: 'https://api.cohere.com/v2',
    chatPath: '/chat',
    keyPlaceholder: 'cohere key...',
    corsFriendlyInBrowser: true,
    costLabel: 'Trial / Production API',
    models: [
      { id: 'command-a-vision-07-2025', label: 'Command A Vision', vision: true, inputPerMillionUsd: 2.5, outputPerMillionUsd: 10.0 },
      { id: 'command-a-03-2025', label: 'Command A', vision: false, inputPerMillionUsd: 2.5, outputPerMillionUsd: 10.0 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'inferx',
    name: 'InferX',
    vendor: 'InferX',
    aliases: ['inferx', 'deepseek-v4'],
    protocol: 'openai',
    priorityRank: 16,
    defaultBaseUrl: 'https://model.inferx.net/endpoints/v1',
    chatPath: '/chat/completions',
    keyPlaceholder: 'inferx key...',
    corsFriendlyInBrowser: false,
    costLabel: 'Free / InferX tier',
    models: [
      { id: 'deepseek-v4.1-flash-1017-basic', label: 'DeepSeek V4.1 Flash', vision: false, free: true, inputPerMillionUsd: 0, outputPerMillionUsd: 0 },
    ],
    defaultModel: 'auto',
  },
  {
    id: 'custom',
    name: 'Custom OpenAI-Compatible',
    vendor: 'Any Provider',
    aliases: ['custom', 'local', 'ollama', 'lmstudio', 'vllm', 'litellm', 'azure', 'openai compatible'],
    protocol: 'openai',
    priorityRank: 17,
    defaultBaseUrl: 'https://api.openai.com/v1',
    chatPath: '/chat/completions',
    keyPlaceholder: 'Enter API key or token...',
    corsFriendlyInBrowser: false,
    costLabel: 'User-defined endpoint',
    models: [{ id: 'gpt-4o-mini', label: 'Custom Model ID', vision: true }],
    defaultModel: 'gpt-4o-mini',
  },
] as const;

export function getProviderSpec(id: ProviderId): ProviderSpec {
  return AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[AI_PROVIDERS.length - 1];
}

/** Case-insensitive search across provider name, vendor, ID, and aliases. */
export function searchProviders(query: string): ProviderSpec[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...AI_PROVIDERS];
  return AI_PROVIDERS.filter(
    (p) =>
      p.id.includes(q) ||
      p.name.toLowerCase().includes(q) ||
      p.vendor.toLowerCase().includes(q) ||
      p.aliases.some((alias) => alias.includes(q)),
  );
}

/** Returns ordered cascade model IDs when an agent is set to Auto mode (or its single pinned model). */
export function getOrderedModelsForProvider(spec: ProviderSpec, configuredModel?: string): string[] {
  const trimmed = configuredModel?.trim();
  if (!trimmed || trimmed === 'auto') {
    return spec.models.map((m) => m.id);
  }
  if (spec.id === 'openrouter' && trimmed === 'auto:free') {
    return ['auto:free'];
  }
  return [trimmed];
}

/** Estimates USD cost for a single API call from character lengths & provider catalog pricing. */
export function estimateCallCostUsd(
  spec: ProviderSpec,
  modelId: string,
  inputTokens: number,
  outputTokens: number,
): number {
  const m = spec.models.find((x) => x.id === modelId);
  if (!m || m.free) return 0;
  const inRate = m.inputPerMillionUsd ?? 0;
  const outRate = m.outputPerMillionUsd ?? 0;
  return (inputTokens / 1_000_000) * inRate + (outputTokens / 1_000_000) * outRate;
}

/** Computes the exact chat/generation endpoint URL for a provider + baseUrl + model override. */
export function resolveEndpointUrl(spec: ProviderSpec, baseUrlOverride?: string, model?: string): string {
  const base = (baseUrlOverride?.trim() || spec.defaultBaseUrl).replace(/\/+$/, '');
  const fallbackModel = spec.models[0]?.id ?? 'gpt-4o-mini';
  const rawModel = !model?.trim() || model.trim() === 'auto' ? fallbackModel : model.trim();
  const resolvedModel = encodeURIComponent(rawModel);
  const path = spec.chatPath.replace('{model}', resolvedModel);
  return base.endsWith(path) ? base : `${base}${path}`;
}

export function isModelVisionCapable(spec: ProviderSpec, modelId: string): boolean {
  const matched = spec.models.find((m) => m.id === modelId);
  if (matched) return matched.vision;
  if (spec.id === 'gemini' || spec.id === 'anthropic' || spec.id === 'openai') return true;
  if (spec.id === 'openrouter' && (modelId === 'auto' || modelId === 'auto:free')) return true;
  return /vision|vl|omni|multimodal|pixtral|4o|4\.1|gpt-5|gemini|gemma-4|claude|sonnet|opus|haiku|grok-2-vision|scout|maverick/i.test(
    modelId,
  );
}

export const aiProxyRequestSchema = z.object({
  url: z.string().url().max(400),
  headers: z.record(z.string(), z.string().max(4000)).default({}),
  body: z.unknown(),
  timeoutMs: z.number().int().min(2000).max(120000).default(45000),
});

export type AiProxyRequest = z.infer<typeof aiProxyRequestSchema>;
