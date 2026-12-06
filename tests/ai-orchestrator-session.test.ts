import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AggregateAgentError,
  createAiSessionTracker,
  runWithAgentFallback,
} from '../src/services/aiOrchestrator';
import { resetAiVaultCacheForTests, saveAiVault, type ConfiguredAgent } from '../src/services/aiKeys';
import { extractGeneral, extractMaths } from '../src/services/api';
import { verifyExtractedBankWithAi } from '../src/services/pdfVerifier';
import { bankSchema } from '../shared/monty';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetAiVaultCacheForTests();
});

const geminiAgent: ConfiguredAgent = {
  id: 'gem-1',
  providerId: 'gemini',
  label: 'Gemini Key',
  apiKey: 'AIza-test-123',
  model: 'auto',
  enabled: true,
  retired: false,
  priority: 10,
};

const openaiAgent: ConfiguredAgent = {
  id: 'oai-1',
  providerId: 'openai',
  label: 'OpenAI Key',
  apiKey: 'sk-test-123',
  model: 'gpt-4o-mini',
  enabled: true,
  retired: false,
  priority: 20,
};

describe('AiSessionTracker across batch calls', () => {
  it('blacklists exhausted Gemini models & provider on batch 1 and routes batch 2 directly to OpenAI without looping back', async () => {
    await saveAiVault({
      agents: [geminiAgent, openaiAgent],
      prefs: { timeoutSeconds: 30, retryOnce: false, retiredCloudProviders: [] },
    });

    const calledUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: any) => {
        const u = String(url);
        calledUrls.push(u);
        if (u.includes('generativelanguage.googleapis.com')) {
          return new Response(JSON.stringify({ error: { message: 'Quota exceeded', code: 429 } }), {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const tracker = createAiSessionTracker();

    // Batch 1: tries Gemini cascade (all models fail with 429), falls back to OpenAI
    const b1 = await runWithAgentFallback({
      taskLabel: 'Batch 1',
      systemPrompt: 'Return JSON',
      userPrompt: '1',
      sessionTracker: tracker,
      validate: (raw) => raw as { ok: boolean },
    });
    expect(b1.agentLabel).toBe('OpenAI Key');
    expect(b1.result.ok).toBe(true);
    expect(tracker.isAgentExhausted('gem-1')).toBe(true);
    const geminiCallsBatch1 = calledUrls.filter((u) => u.includes('generativelanguage.googleapis.com')).length;
    expect(geminiCallsBatch1).toBeGreaterThan(0);

    calledUrls.length = 0;

    // Batch 2: MUST skip Gemini entirely and call OpenAI directly
    const b2 = await runWithAgentFallback({
      taskLabel: 'Batch 2',
      systemPrompt: 'Return JSON',
      userPrompt: '2',
      sessionTracker: tracker,
      validate: (raw) => raw as { ok: boolean },
    });
    expect(b2.agentLabel).toBe('OpenAI Key');
    expect(calledUrls.some((u) => u.includes('generativelanguage.googleapis.com'))).toBe(false);
    expect(calledUrls).toHaveLength(1);
  });

  it('marks localAgentsExhausted and skips exhausted cloud providers across chunks', async () => {
    vi.stubEnv('VITE_HOSTED', 'true');
    await saveAiVault({
      agents: [openaiAgent],
      prefs: { timeoutSeconds: 30, retryOnce: false, retiredCloudProviders: [] },
    });

    const requests: { url: string; body: any }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: any, init?: any) => {
        const u = String(url);
        const body = init?.body ? JSON.parse(init.body) : {};
        requests.push({ url: u, body });
        if (u.includes('api.openai.com')) {
          return new Response(JSON.stringify({ error: { message: 'Invalid key' } }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        // Cloud endpoint: Gemini failed earlier, InferX succeeded on chunk 1
        return new Response(
          JSON.stringify({
            provider: 'InferX',
            model: 'deepseek-v4.1-flash-1017-basic',
            failedCloudProviders: ['gemini'],
            study: [{ title: 'T', text: 'B', hindi: '', page: body.pages[0].number }],
            questions: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const tracker = createAiSessionTracker();

    // Chunk 1: tries OpenAI (401 auth -> exhausted), marks localAgentsExhausted, calls cloud /api/extract
    await extractGeneral(
      { area: 'grammar', task: 'study', pages: [{ number: 1, text: 'Page 1 text content here' }] },
      undefined,
      tracker,
    );
    expect(tracker.localAgentsExhausted).toBe(true);
    expect(tracker.isCloudProviderExhausted('gemini')).toBe(true);

    requests.length = 0;

    // Chunk 2: skips OpenAI completely AND sends skipCloudProviders: ['gemini'] to cloud
    await extractGeneral(
      { area: 'grammar', task: 'study', pages: [{ number: 2, text: 'Page 2 text content here' }] },
      undefined,
      tracker,
    );
    expect(requests.some((r) => r.url.includes('api.openai.com'))).toBe(false);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('/api/extract');
    expect(requests[0].body.skipCloudProviders).toEqual(['gemini']);
  });

  it('stops verification and reports exact unresolved questions and pages when all providers fail', async () => {
    vi.stubEnv('VITE_OFFLINE', 'true');
    await saveAiVault({
      agents: [openaiAgent],
      prefs: { timeoutSeconds: 30, retryOnce: false, retiredCloudProviders: [] },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ error: { message: 'Bad request' } }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const bank = bankSchema.parse({
      version: 1,
      id: 'b1',
      kind: 'maths',
      questions: [
        {
          id: 'q1',
          number: 1,
          stem: 'Q1 stem',
          options: [
            { id: 'A', label: 'A', text: '1' },
            { id: 'B', label: 'B', text: '2' },
          ],
          answerId: 'A',
          page: 1,
          origin: 'pdf',
        },
        {
          id: 'q2',
          number: 2,
          stem: 'Q2 stem',
          options: [
            { id: 'A', label: 'A', text: '3' },
            { id: 'B', label: 'B', text: '4' },
          ],
          answerId: 'B',
          page: 2,
          origin: 'pdf',
        },
        {
          id: 'q3',
          number: 3,
          stem: 'Q3 stem',
          options: [
            { id: 'A', label: 'A', text: '5' },
            { id: 'B', label: 'B', text: '6' },
          ],
          answerId: 'A',
          page: 3,
          origin: 'pdf',
        },
        {
          id: 'q4',
          number: 4,
          stem: 'Q4 stem',
          options: [
            { id: 'A', label: 'A', text: '7' },
            { id: 'B', label: 'B', text: '8' },
          ],
          answerId: 'A',
          page: 4,
          origin: 'pdf',
        },
      ],
      study: [],
      warnings: [],
    });

    const tracker = createAiSessionTracker();
    const res = await verifyExtractedBankWithAi(
      bank,
      [
        { number: 1, width: 600, height: 800, items: [], text: 'Q1 text', hasVisualContent: false },
        { number: 2, width: 600, height: 800, items: [], text: 'Q2 text', hasVisualContent: false },
        { number: 3, width: 600, height: 800, items: [], text: 'Q3 text', hasVisualContent: false },
        { number: 4, width: 600, height: 800, items: [], text: 'Q4 text', hasVisualContent: false },
      ],
      undefined,
      { batchSize: 3 },
      tracker,
    );

    expect(res.unresolved.unresolvedQuestions).toEqual([1, 2, 3, 4]);
    expect(res.unresolved.unresolvedPages).toEqual([1, 2, 3, 4]);
    expect(res.result.warnings.some((w) => w.includes('Unresolved questions: 1, 2, 3, 4'))).toBe(true);
    expect(tracker.localAgentsExhausted).toBe(true);
  });

  it('throws AggregateAgentError immediately if all cloud providers are retired/exhausted and local failed', async () => {
    await saveAiVault({
      agents: [openaiAgent],
      prefs: {
        timeoutSeconds: 30,
        retryOnce: false,
        retiredCloudProviders: ['gemini', 'inferx', 'openrouter'],
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('fail', { status: 404 })),
    );

    const tracker = createAiSessionTracker();
    await expect(
      extractMaths(
        {
          area: 'maths',
          targets: [1],
          answers: [],
          pages: [{ number: 1, text: '1. 2+2=?' }],
        },
        undefined,
        tracker,
      ),
    ).rejects.toBeInstanceOf(AggregateAgentError);
    expect(tracker.localAgentsExhausted).toBe(true);
  });
});
