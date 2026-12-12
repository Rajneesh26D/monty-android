import { beforeEach, describe, expect, it, vi } from 'vitest';
import { looksLikeAiVault } from '../shared/ai-vault';

const STORAGE_KEY = 'monty-ai-keys-v1';

const store = vi.hoisted(() => ({
  values: new Map<string, string>(),
  failSet: false,
  removed: [] as string[],
  writes: [] as { key?: string; value: string }[],
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
}));

vi.mock('../src/services/secure', () => ({
  SecureStore: {
    async get(options?: { key?: string }) {
      const key = options?.key ?? 'token';
      return { value: store.values.get(key) ?? null };
    },
    async set(options: { key?: string; value: string }) {
      if (store.failSet) throw new Error('Could not save the device connection.');
      const key = options.key ?? 'token';
      store.values.set(key, options.value);
      store.writes.push({ key, value: options.value });
    },
    async remove(options?: { key?: string }) {
      const key = options?.key ?? 'token';
      store.removed.push(key);
      store.values.delete(key);
    },
  },
}));

import { loadAiVault, resetAiVaultCacheForTests, saveAiVault } from '../src/services/aiKeys';

const prefs = { timeoutSeconds: 45, retryOnce: true };

function agent(id: string, label = 'Gemini study') {
  return {
    id,
    providerId: 'gemini' as const,
    label,
    apiKey: 'test-key-' + id,
    model: 'auto',
    enabled: true,
    retired: false,
    priority: 10,
  };
}

beforeEach(() => {
  store.values.clear();
  store.writes.length = 0;
  store.removed.length = 0;
  store.failSet = false;
  resetAiVaultCacheForTests();
});

describe('AI vault storage', () => {
  it('uses a namespaced SecureStore key and never the device-token slot', async () => {
    await saveAiVault({ agents: [agent('a')], prefs });

    expect(store.writes.at(-1)?.key).toBe(STORAGE_KEY);
    expect(store.values.get(STORAGE_KEY)).toContain('test-key-a');
    expect(store.values.has('token')).toBe(false);
  });

  it('migrates a vault written to the old token slot and clears that slot', async () => {
    const legacy = JSON.stringify({ agents: [agent('legacy')], prefs });
    store.values.set('token', legacy);

    const vault = await loadAiVault();

    expect(vault.agents).toHaveLength(1);
    expect(vault.agents[0].label).toBe('Gemini study');
    expect(store.values.get(STORAGE_KEY)).toBe(legacy);
    expect(store.values.has('token')).toBe(false);
    expect(store.removed).toContain('token');
  });

  it('leaves a real device token in place when it is not an AI vault', async () => {
    store.values.set('token', 'device-pairing-token');

    const vault = await loadAiVault();

    expect(vault.agents).toHaveLength(0);
    expect(store.values.get('token')).toBe('device-pairing-token');
    expect(store.removed).not.toContain('token');
  });

  it('migrates untouched old priorities to OpenRouter-first, preserving manual reorder', async () => {
    store.values.set(
      STORAGE_KEY,
      JSON.stringify({
        agents: [
          { ...agent('g'), priority: 10 },
          { ...agent('o'), providerId: 'openrouter', label: 'OpenRouter', priority: 60 },
          { ...agent('a'), providerId: 'anthropic', label: 'Claude', priority: 30 },
          { ...agent('m'), providerId: 'openai', label: 'Manual', priority: 5 },
        ],
        prefs,
      }),
    );

    const vault = await loadAiVault();
    expect(vault.agents.map((item) => item.id)).toEqual(['m', 'o', 'g', 'a']);
    expect(vault.agents.map((item) => item.priority)).toEqual([5, 10, 20, 40]);
    expect(vault.priorityVersion).toBe(2);
  });

  it('does not rewrite priorities after the one-time migration', async () => {
    store.values.set(
      STORAGE_KEY,
      JSON.stringify({
        priorityVersion: 2,
        agents: [
          { ...agent('g'), priority: 10 },
          { ...agent('o'), providerId: 'openrouter', label: 'OpenRouter', priority: 60 },
        ],
        prefs,
      }),
    );

    const vault = await loadAiVault();
    expect(vault.agents.map((item) => item.id)).toEqual(['g', 'o']);
    expect(vault.agents.map((item) => item.priority)).toEqual([10, 60]);
  });

  it('keeps the previous vault when a save fails', async () => {
    await saveAiVault({ agents: [agent('a')], prefs });

    store.failSet = true;
    await expect(
      saveAiVault({ agents: [agent('a'), agent('b', 'OpenRouter')], prefs }),
    ).rejects.toThrow(/Could not save/);

    const vault = await loadAiVault();
    expect(vault.agents).toHaveLength(1);
    expect(vault.agents[0].id).toBe('a');
    expect(JSON.parse(store.values.get(STORAGE_KEY)!).agents).toHaveLength(1);
  });
});

describe('looksLikeAiVault', () => {
  it('recognises vault JSON only', () => {
    expect(looksLikeAiVault(JSON.stringify({ agents: [], prefs }))).toBe(true);
    expect(looksLikeAiVault('device-token')).toBe(false);
    expect(looksLikeAiVault(JSON.stringify({ token: 'x' }))).toBe(false);
    expect(looksLikeAiVault('{broken')).toBe(false);
    expect(looksLikeAiVault(null)).toBe(false);
  });
});
