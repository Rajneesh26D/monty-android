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
  models: ProviderModelOption[];
  defaultModel: string;
}

export const AI_PROVIDERS: readonly ProviderSpec[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    vendor: 'Google AI Studio',
    aliases: ['google', 'gemini', 'ai studio', 'gemini flash', 'gemini pro'],
    protocol: 'gemini',
    priorityRank: 1,
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    chatPath: '/models/{model}:generateContent',
    keyPlaceholder: 'AIzaSy...',
    corsFriendlyInBrowser: true,
    models: [
      { id: 'gemini-flash-latest', label: 'Gemini Flash Latest (Auto)', vision: true },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', vision: true },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', vision: true },
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', vision: true },
    ],
    defaultModel: 'gemini-flash-latest',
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
    models: [
      { id: 'gpt-4.1', label: 'GPT-4.1', vision: true },
      { id: 'gpt-4o', label: 'GPT-4o', vision: true },
      { id: 'gpt-4o-mini', label: 'GPT-4o Mini', vision: true },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', vision: true },
      { id: 'o4-mini', label: 'o4-mini', vision: true },
    ],
    defaultModel: 'gpt-4.1',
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
    models: [
      { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5', vision: true },
      { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet', vision: true },
      { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku', vision: true },
    ],
    defaultModel: 'claude-sonnet-4-5',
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
    models: [
      { id: 'grok-3', label: 'Grok 3', vision: false },
      { id: 'grok-2-vision-1212', label: 'Grok 2 Vision', vision: true },
      { id: 'grok-3-mini', label: 'Grok 3 Mini', vision: false },
    ],
    defaultModel: 'grok-2-vision-1212',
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
    models: [
      { id: 'openai/gpt-4.1', label: 'OpenAI GPT-4.1 (GitHub)', vision: true },
      { id: 'openai/gpt-4o', label: 'OpenAI GPT-4o (GitHub)', vision: true },
      { id: 'deepseek/DeepSeek-V3', label: 'DeepSeek V3 (GitHub)', vision: false },
      { id: 'meta/Llama-4-Scout-17B-16E-Instruct', label: 'Llama 4 Scout (GitHub)', vision: true },
    ],
    defaultModel: 'openai/gpt-4o',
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
    models: [
      { id: 'auto:free', label: 'Auto Free Catalog (Ranked Fallback)', vision: true, free: true },
      { id: 'google/gemma-4-31b-it:free', label: 'Gemma 4 31B (Free)', vision: true, free: true },
      { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash (OpenRouter)', vision: true },
      { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4 (OpenRouter)', vision: true },
      { id: 'openai/gpt-4o', label: 'GPT-4o (OpenRouter)', vision: true },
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
    models: [
      { id: 'gpt-5-nano', label: 'GPT-5 Nano (OpenCode)', vision: true },
      { id: 'glm-4.7-free', label: 'GLM-4.7 Free (OpenCode)', vision: false, free: true },
      { id: 'big-pickle', label: 'Big Pickle (OpenCode)', vision: false, free: true },
    ],
    defaultModel: 'gpt-5-nano',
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
    models: [
      { id: 'deepseek-chat', label: 'DeepSeek Chat (V3)', vision: false },
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner (R1)', vision: false },
    ],
    defaultModel: 'deepseek-chat',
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
    models: [
      { id: 'meta-llama/llama-4-scout-17b-16e-instruct', label: 'Llama 4 Scout (Vision)', vision: true },
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B', vision: false },
    ],
    defaultModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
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
    models: [
      { id: 'pixtral-large-latest', label: 'Pixtral Large (Vision)', vision: true },
      { id: 'mistral-large-latest', label: 'Mistral Large', vision: false },
      { id: 'mistral-small-latest', label: 'Mistral Small', vision: true },
    ],
    defaultModel: 'pixtral-large-latest',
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
    models: [
      {
        id: 'meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8',
        label: 'Llama 4 Maverick (Vision)',
        vision: true,
      },
      { id: 'Qwen/Qwen2.5-72B-Instruct-Turbo', label: 'Qwen 2.5 72B Turbo', vision: false },
    ],
    defaultModel: 'meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8',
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
    models: [
      { id: 'accounts/fireworks/models/llama4-maverick-instruct-basic', label: 'Llama 4 Maverick', vision: true },
      { id: 'accounts/fireworks/models/deepseek-v3', label: 'DeepSeek V3', vision: false },
    ],
    defaultModel: 'accounts/fireworks/models/llama4-maverick-instruct-basic',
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
    models: [
      { id: 'llama-3.3-70b', label: 'Llama 3.3 70B', vision: false },
      { id: 'qwen-3-32b', label: 'Qwen 3 32B', vision: false },
    ],
    defaultModel: 'llama-3.3-70b',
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
    models: [
      { id: 'sonar-pro', label: 'Sonar Pro', vision: true },
      { id: 'sonar', label: 'Sonar', vision: false },
    ],
    defaultModel: 'sonar-pro',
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
    models: [
      { id: 'command-a-03-2025', label: 'Command A', vision: false },
      { id: 'command-a-vision-07-2025', label: 'Command A Vision', vision: true },
    ],
    defaultModel: 'command-a-vision-07-2025',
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
    models: [
      { id: 'deepseek-v4.1-flash-1017-basic', label: 'DeepSeek V4.1 Flash', vision: false },
    ],
    defaultModel: 'deepseek-v4.1-flash-1017-basic',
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

/** Computes the exact chat/generation endpoint URL for a provider + baseUrl + model override. */
export function resolveEndpointUrl(spec: ProviderSpec, baseUrlOverride?: string, model?: string): string {
  const base = (baseUrlOverride?.trim() || spec.defaultBaseUrl).replace(/\/+$/, '');
  const resolvedModel = encodeURIComponent((model?.trim() || spec.defaultModel).trim());
  const path = spec.chatPath.replace('{model}', resolvedModel);
  return base.endsWith(path) ? base : `${base}${path}`;
}

export function isModelVisionCapable(spec: ProviderSpec, modelId: string): boolean {
  const matched = spec.models.find((m) => m.id === modelId);
  if (matched) return matched.vision;
  if (spec.id === 'gemini' || spec.id === 'anthropic' || spec.id === 'openai') return true;
  if (spec.id === 'openrouter' && (modelId === 'auto' || modelId === 'auto:free')) return true;
  return /vision|vl|pixtral|4o|4\.1|gemini|claude|sonnet|opus|haiku|grok-2-vision|scout|maverick/i.test(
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
