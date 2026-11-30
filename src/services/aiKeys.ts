import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { openDB } from 'idb';
import { SecureStore } from './secure';
import { getProviderSpec, type ProviderId } from '../../shared/ai-providers';

export interface ConfiguredAgent {
  id: string;
  providerId: ProviderId;
  label: string;
  apiKey: string;
  model: string;
  baseUrl?: string;
  enabled: boolean;
  priority: number;
  lastTestedAt?: number;
  lastTestOk?: boolean;
  lastTestMessage?: string;
  lastTestLatencyMs?: number;
}

export interface AiAgentPreferences {
  timeoutSeconds: number;
  retryOnce: boolean;
}

interface StoredVault {
  agents: ConfiguredAgent[];
  prefs: AiAgentPreferences;
}

const STORAGE_KEY = 'monty-ai-keys-v1';
const DEFAULT_PREFS: AiAgentPreferences = { timeoutSeconds: 45, retryOnce: true };

let memoryCache: StoredVault | null = null;
const listeners = new Set<(vault: StoredVault) => void>();

function normalizeVault(raw: Partial<StoredVault> | null | undefined): StoredVault {
  const agents = Array.isArray(raw?.agents)
    ? raw!.agents
        .filter((a): a is ConfiguredAgent => !!a && typeof a.providerId === 'string' && typeof a.apiKey === 'string')
        .map((a) => {
          const spec = getProviderSpec(a.providerId);
          return {
            ...a,
            label: a.label?.trim() || spec.name,
            model: a.model?.trim() || spec.defaultModel,
            enabled: a.enabled !== false,
            priority: Number.isFinite(a.priority) ? a.priority : spec.priorityRank * 10,
          };
        })
    : [];
  const timeoutSeconds =
    typeof raw?.prefs?.timeoutSeconds === 'number' &&
    raw.prefs.timeoutSeconds >= 10 &&
    raw.prefs.timeoutSeconds <= 180
      ? raw.prefs.timeoutSeconds
      : DEFAULT_PREFS.timeoutSeconds;
  return {
    agents: sortAgents(agents),
    prefs: {
      timeoutSeconds,
      retryOnce: raw?.prefs?.retryOnce !== false,
    },
  };
}

/** Deterministic priority order: lowest priority score first, then provider tier rank. */
export function sortAgents(agents: ConfiguredAgent[]): ConfiguredAgent[] {
  return [...agents].sort((a, b) => {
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
  memoryCache = normalized;
  if (Capacitor.isNativePlatform()) {
    await SecureStore.set({ key: STORAGE_KEY, value: JSON.stringify(normalized) });
  } else if (typeof indexedDB !== 'undefined') {
    const db = await openPrivateDb();
    await db.put('private', normalized, STORAGE_KEY);
  } else if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  }
  for (const listener of listeners) listener(normalized);
  return normalized;
}

export async function addOrUpdateAgent(
  input: Omit<ConfiguredAgent, 'id' | 'priority'> & { id?: string; priority?: number },
): Promise<ConfiguredAgent> {
  const vault = await loadAiVault();
  const spec = getProviderSpec(input.providerId);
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
    enabled: input.enabled,
    priority: input.priority ?? spec.priorityRank * 10,
    lastTestedAt: input.lastTestedAt,
    lastTestOk: input.lastTestOk,
    lastTestMessage: input.lastTestMessage,
    lastTestLatencyMs: input.lastTestLatencyMs,
  };
  const nextAgents = vault.agents.some((a) => a.id === entry.id)
    ? vault.agents.map((a) => (a.id === entry.id ? entry : a))
    : [...vault.agents, entry];
  await saveAiVault({ ...vault, agents: nextAgents });
  return entry;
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

/** React hook keeping components updated whenever API keys or priorities change. */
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
