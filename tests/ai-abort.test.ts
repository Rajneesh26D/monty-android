import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
  CapacitorHttp: { request: vi.fn(() => new Promise(() => {})) },
  registerPlugin: () => ({ get: async () => ({ value: null }), set: async () => {}, remove: async () => {} }),
}));

import { invokeProviderOnce } from '../src/services/aiTransport';
import { runWithAgentFallback } from '../src/services/aiOrchestrator';
import {
  resetAiVaultCacheForTests,
  saveAiVault,
  type ConfiguredAgent,
} from '../src/services/aiKeys';

const agent: ConfiguredAgent = {
  id: 'native-test',
  providerId: 'openai',
  label: 'Native test',
  apiKey: 'sk-test',
  model: 'gpt-4o-mini',
  enabled: true,
  retired: false,
  priority: 10,
};

afterEach(() => {
  vi.useRealTimers();
  resetAiVaultCacheForTests();
});

describe('native AI transport cancellation and timeout', () => {
  it('rejects promptly when Pause aborts an in-flight native request', async () => {
    const controller = new AbortController();
    const pending = invokeProviderOnce({
      agent,
      systemPrompt: 'Reply with JSON.',
      userPrompt: 'Return {"ok":true}',
      timeoutMs: 60000,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 5);
    await expect(pending).rejects.toThrow('Cancelled by user.');
  });

  it('uses the configured timeout instead of waiting for the native request', async () => {
    vi.useFakeTimers();
    const pending = invokeProviderOnce({
      agent,
      systemPrompt: 'Reply with JSON.',
      userPrompt: 'Return {"ok":true}',
      timeoutMs: 1200,
    });
    const assertion = expect(pending).rejects.toThrow('Timed out after 1s.');
    await vi.advanceTimersByTimeAsync(1201);
    await assertion;
  });

  it('honors the saved agent timeout preference during fallback', async () => {
    vi.useFakeTimers();
    await saveAiVault({
      agents: [agent],
      prefs: { timeoutSeconds: 10, retryOnce: false, retiredCloudProviders: [] },
    });
    const pending = runWithAgentFallback({
      taskLabel: 'Timeout preference',
      systemPrompt: 'Reply with JSON.',
      userPrompt: 'Return {"ok":true}',
      validate: (raw) => raw,
    });
    const assertion = expect(pending).rejects.toThrow('Timed out after 10s.');
    await vi.advanceTimersByTimeAsync(10001);
    await assertion;
  });
});
