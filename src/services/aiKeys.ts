import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { openDB } from 'idb';
import { SecureStore } from './secure';
import { getProviderSpec, type ProviderId } from '../../shared/ai-providers';
import { looksLikeAiVault } from '../../shared/ai-vault';

export interface AgentUsageStats {
  calls: number;
  successes: number;
  failures: number;
  estInputTokens: number;
  estOutputTokens: number;
  estCostUsd: number;
  lastUsedModel?: string;
  lastUsedAt?: number;
}

export interface ConfiguredAgent {
  id: string;
  providerId: ProviderId;
  label: string;
  apiKey: string;
  model: string;
  baseUrl?: string;
  enabled: boolean;
  retired?: boolean;
  priority: number;
  lastTestedAt?: number;
  lastTestOk?: boolean;
  lastTestMessage?: string;
  lastTestLatencyMs?: number;
  usage?: AgentUsageStats;
}

export interface AiAgentPreferences {
  timeoutSeconds: number;
  retryOnce: boolean;
  retiredCloudProviders?: ('gemini' | 'inferx' | 'openrouter')[];
}

interface StoredVault {
  agents: ConfiguredAgent[];
  prefs: AiAgentPreferences;
  /** Bumped when the built-in provider order changes, so defaults can migrate once. */
  priorityVersion?: number;
}

const STORAGE_KEY = 'monty-ai-keys-v1';
const PRIORITY_VERSION = 2;
const LEGACY_PROVIDER_PRIORITY: Partial<Record<ProviderId, number>> = {
  gemini: 10,
  openai: 20,
  anthropic: 30,
  xai: 40,
  github: 50,
  openrouter: 60,
  opencode: 70,
  deepseek: 80,
  groq: 90,
  mistral: 100,
  together: 110,
  fireworks: 120,
  cerebras: 130,
  perplexity: 140,
  cohere: 150,
  inferx: 160,
  custom: 170,
};
const DEFAULT_PREFS: AiAgentPreferences = {
  timeoutSeconds: 45,
  retryOnce: true,
  retiredCloudProviders: [],
};

let memoryCache: StoredVault | null = null;
const listeners = new Set<(vault: StoredVault) => void>();

function normalizeVault(raw: Partial<StoredVault> | null | undefined): StoredVault {
  const storedVersion =
    typeof raw?.priorityVersion === 'number' ? raw.priorityVersion : 1;
  const agents = Array.isArray(raw?.agents)
    ? raw!.agents
        .filter((a): a is ConfiguredAgent => !!a && typeof a.providerId === 'string' && typeof a.apiKey === 'string')
        .map((a) => {
          const spec = getProviderSpec(a.providerId);
          const retired = !!a.retired || a.enabled === false;
          // An untouched old default (e.g. Gemini 10, OpenRouter 60) follows the new
          // tier order once; a manually reordered priority is left exactly as saved.
          const priority =
            Number.isFinite(a.priority) &&
            !(
              storedVersion < PRIORITY_VERSION &&
              a.priority === LEGACY_PROVIDER_PRIORITY[a.providerId]
            )
              ? a.priority
              : spec.priorityRank * 10;
          return {
            ...a,
            label: a.label?.trim() || spec.name,
            model: a.model?.trim() || spec.defaultModel,
            enabled: !retired,
            retired,
            priority,
            usage: a.usage ?? {
              calls: 0,
              successes: 0,
              failures: 0,
              estInputTokens: 0,
              estOutputTokens: 0,
              estCostUsd: 0,
            },
          };
        })
    : [];
  const timeoutSeconds =
    typeof raw?.prefs?.timeoutSeconds === 'number' &&
    raw.prefs.timeoutSeconds >= 10 &&
    raw.prefs.timeoutSeconds <= 180
      ? raw.prefs.timeoutSeconds
      : DEFAULT_PREFS.timeoutSeconds;
  const retiredCloudProviders = Array.isArray(raw?.prefs?.retiredCloudProviders)
    ? raw.prefs.retiredCloudProviders.filter(
        (x): x is 'gemini' | 'inferx' | 'openrouter' =>
          x === 'gemini' || x === 'inferx' || x === 'openrouter',
      )
    : [];
  return {
    agents: sortAgents(agents),
    prefs: {
      timeoutSeconds,
      retryOnce: raw?.prefs?.retryOnce !== false,
      retiredCloudProviders,
    },
    priorityVersion: PRIORITY_VERSION,
  };
}

/** Deterministic priority order: active first, lowest priority score first, then provider tier rank. */
export function sortAgents(agents: ConfiguredAgent[]): ConfiguredAgent[] {
  return [...agents].sort((a, b) => {
    const aRet = a.retired || !a.enabled ? 1 : 0;
    const bRet = b.retired || !b.enabled ? 1 : 0;
    if (aRet !== bRet) return aRet - bRet;
    if (a.priority !== b.priority) return a.priority - b.priority;
    return getProviderSpec(a.providerId).priorityRank - getProviderSpec(b.providerId).priorityRank;
  });
}

async function openPrivateDb() {
  return openDB('vocabmaster', 1, {
    upgrade(db) {
      for (const name of ['state', 'pdfs', 'private'])
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
    },
  });
}

/** Reads personal API keys from Android SecureStore or Web private IndexedDB. */
export async function loadAiVault(): Promise<StoredVault> {
  if (memoryCache) return memoryCache;
  let parsed: Partial<StoredVault> | null = null;
  if (Capacitor.isNativePlatform()) {
    try {
      const { value } = await SecureStore.get({ key: STORAGE_KEY });
      if (value) parsed = JSON.parse(value);
    } catch {
      parsed = null;
    }
    if (!parsed) {
      // The old Android plugin stored every non-cloud key in the device-token entry.
      // Recover a vault that was written there before it is mistaken for a token.
      try {
        const legacy = await SecureStore.get({ key: 'token' });
        if (legacy.value && looksLikeAiVault(legacy.value)) {
          parsed = JSON.parse(legacy.value);
          await SecureStore.set({ key: STORAGE_KEY, value: legacy.value });
          await SecureStore.remove({ key: 'token' });
        }
      } catch {
        // A failed migration must not stop the app from opening; retry on the next load.
      }
    }
  } else if (typeof indexedDB !== 'undefined') {
    try {
      const db = await openPrivateDb();
      parsed = (await db.get('private', STORAGE_KEY)) ?? null;
    } catch {
      parsed = null;
    }
  } else if (typeof localStorage !== 'undefined') {
    try {
      const value = localStorage.getItem(STORAGE_KEY);
      if (value) parsed = JSON.parse(value);
    } catch {
      parsed = null;
    }
  }
  memoryCache = normalizeVault(parsed);
  return memoryCache;
}

/** Persists personal API keys locally on this device only (never synced or exported). */
export async function saveAiVault(vault: StoredVault): Promise<StoredVault> {
  const normalized = normalizeVault(vault);
  // Write first: a failed save must not leave the UI showing agents that were never stored.
  if (Capacitor.isNativePlatform()) {
    await SecureStore.set({ key: STORAGE_KEY, value: JSON.stringify(normalized) });
  } else if (typeof indexedDB !== 'undefined') {
    const db = await openPrivateDb();
    await db.put('private', normalized, STORAGE_KEY);
  } else if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  }
  memoryCache = normalized;
  for (const listener of listeners) listener(normalized);
  return normalized;
}

export async function addOrUpdateAgent(
  input: Omit<ConfiguredAgent, 'id' | 'priority'> & { id?: string; priority?: number },
  duplicatePolicy: 'replace' | 'retire' | 'keep' = 'replace',
): Promise<ConfiguredAgent> {
  const vault = await loadAiVault();
  const spec = getProviderSpec(input.providerId);
  const retired = !!input.retired || input.enabled === false;
  const existingSameId = input.id ? vault.agents.find((a) => a.id === input.id) : undefined;
  const entry: ConfiguredAgent = {
    id:
      input.id ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${spec.id}-${Date.now()}`),
    providerId: spec.id,
    label: input.label.trim() || spec.name,
    apiKey: input.apiKey.trim(),
    model: input.model.trim() || spec.defaultModel,
    baseUrl: input.baseUrl?.trim() || undefined,
    enabled: !retired,
    retired,
    priority: input.priority ?? spec.priorityRank * 10,
    lastTestedAt: input.lastTestedAt,
    lastTestOk: input.lastTestOk,
    lastTestMessage: input.lastTestMessage,
    lastTestLatencyMs: input.lastTestLatencyMs,
    usage: input.usage ?? existingSameId?.usage,
  };

  let nextAgents: ConfiguredAgent[];
  if (existingSameId) {
    nextAgents = vault.agents.map((a) => (a.id === entry.id ? entry : a));
  } else {
    let baseList = vault.agents;
    if (duplicatePolicy === 'replace') {
      baseList = baseList.filter((a) => a.providerId !== entry.providerId);
    } else if (duplicatePolicy === 'retire') {
      baseList = baseList.map((a) =>
        a.providerId === entry.providerId ? { ...a, retired: true, enabled: false } : a,
      );
    }
    nextAgents = [...baseList, entry];
  }
  await saveAiVault({ ...vault, agents: nextAgents });
  return entry;
}

/** Pauses (retires) or reactivates a saved agent key without deleting it. */
export async function setAgentRetired(id: string, retired: boolean): Promise<void> {
  const vault = await loadAiVault();
  await saveAiVault({
    ...vault,
    agents: vault.agents.map((a) => (a.id === id ? { ...a, retired, enabled: !retired } : a)),
  });
}

export async function recordAgentUsage(
  id: string,
  event: { ok: boolean; modelUsed: string; inputTokens: number; outputTokens: number; estCostUsd: number },
): Promise<void> {
  const vault = await loadAiVault();
  if (!vault.agents.some((a) => a.id === id)) return;
  await saveAiVault({
    ...vault,
    agents: vault.agents.map((a) => {
      if (a.id !== id) return a;
      const prev = a.usage ?? {
        calls: 0,
        successes: 0,
        failures: 0,
        estInputTokens: 0,
        estOutputTokens: 0,
        estCostUsd: 0,
      };
      return {
        ...a,
        usage: {
          calls: prev.calls + 1,
          successes: prev.successes + (event.ok ? 1 : 0),
          failures: prev.failures + (event.ok ? 0 : 1),
          estInputTokens: prev.estInputTokens + event.inputTokens,
          estOutputTokens: prev.estOutputTokens + event.outputTokens,
          estCostUsd: Number((prev.estCostUsd + event.estCostUsd).toFixed(6)),
          lastUsedModel: event.modelUsed,
          lastUsedAt: Date.now(),
        },
      };
    }),
  });
}

export async function removeAgent(id: string): Promise<void> {
  const vault = await loadAiVault();
  await saveAiVault({ ...vault, agents: vault.agents.filter((a) => a.id !== id) });
}

export async function updateAiPreferences(patch: Partial<AiAgentPreferences>): Promise<void> {
  const vault = await loadAiVault();
  await saveAiVault({ ...vault, prefs: { ...vault.prefs, ...patch } });
}

export function resetAiVaultCacheForTests(): void {
  memoryCache = null;
}

/** React hook keeping components updated whenever API keys, retire state, or usage change. */
export function useAiVault() {
  const [vault, setVault] = useState<StoredVault>(() => memoryCache ?? { agents: [], prefs: DEFAULT_PREFS });
  const [loaded, setLoaded] = useState(!!memoryCache);
  useEffect(() => {
    let active = true;
    void loadAiVault().then((v) => {
      if (active) {
        setVault(v);
        setLoaded(true);
      }
    });
    const onChange = (next: StoredVault) => {
      if (active) setVault(next);
    };
    listeners.add(onChange);
    return () => {
      active = false;
      listeners.delete(onChange);
    };
  }, []);
  return { ...vault, loaded };
}
