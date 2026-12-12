import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AI_PROVIDERS,
  GEMINI_CASCADE_MODELS,
  getOrderedModelsForProvider,
  getProviderSpec,
  resolveEndpointUrl,
  searchProviders,
} from '../shared/ai-providers';
import { resetAiVaultCacheForTests, sortAgents, type ConfiguredAgent } from '../src/services/aiKeys';
import { listOpenRouterFreeModels, resetOpenRouterCacheForTests } from '../src/services/aiTransport';
import {
  AggregateAgentError,
  emitAgentStatus,
  formatCompactModelName,
  getLastSuccessfulAgent,
  resetAgentStatusForTests,
  runWithAgentFallback,
  type AgentStatusEvent,
  subscribeAgentStatus,
} from '../src/services/aiOrchestrator';
import { AgentModelChip } from '../src/components/AgentModelChip';
import { AgentStatusBar } from '../src/components/AgentStatusBar';
import { MCQView } from '../src/components/MCQView';
import { AiProvidersSettings } from '../src/components/AiProvidersSettings';
import { AiAgentsDashboard } from '../src/components/AiAgentsDashboard';
import { PdfImportSheet } from '../src/components/PdfImportSheet';
import { extractGeneral, fetchCloudAgents } from '../src/services/api';
import { mcqSchema } from '../shared/monty';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetAiVaultCacheForTests();
  resetOpenRouterCacheForTests();
  resetAgentStatusForTests();
});

describe('AI provider catalog, Gemini cascade & priority ordering', () => {
  it('uses the requested Gemini priority cascade by default', () => {
    const gemini = getProviderSpec('gemini');
    expect(gemini.defaultModel).toBe('auto');
    expect(GEMINI_CASCADE_MODELS.map((m) => m.id)).toEqual([
      'gemini-3.6-flash',
      'gemini-3.5-flash',
      'gemini-3-flash-preview',
      'gemini-3.5-flash-lite',
      'gemma-4-31b-it',
      'gemma-4-26b-a4b-it',
      'gemini-3.1-flash-lite',
    ]);
    expect(GEMINI_CASCADE_MODELS.map((m) => m.id)).not.toContain('gemini-4-hydrogen');
    expect(GEMINI_CASCADE_MODELS.map((m) => m.id)).not.toContain('gemini-3.8-flash');
    // OpenRouter is tier 1, Gemini is tier 2 after the priority migration.
    expect(getProviderSpec('openrouter').priorityRank).toBeLessThan(
      getProviderSpec('gemini').priorityRank,
    );
    expect(getOrderedModelsForProvider(gemini, 'auto')).toEqual(
      GEMINI_CASCADE_MODELS.map((m) => m.id),
    );
  });

  it('includes Gemini, ChatGPT, Claude, SuperGrok, GitHub Copilot, OpenRouter, OpenCode, and specialty providers', () => {
    const ids = AI_PROVIDERS.map((p) => p.id);
    for (const expected of [
      'gemini',
      'openai',
      'anthropic',
      'xai',
      'github',
      'openrouter',
      'opencode',
      'deepseek',
      'groq',
      'mistral',
      'custom',
    ] as const) {
      expect(ids).toContain(expected);
    }
    expect(searchProviders('copilot').map((p) => p.id)).toContain('github');
    expect(searchProviders('grok').map((p) => p.id)).toContain('xai');
    expect(searchProviders('zen').map((p) => p.id)).toContain('opencode');
    expect(resolveEndpointUrl(getProviderSpec('gemini'), undefined, 'gemini-3.6-flash')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent',
    );
  });

  it('sorts active agents strictly before retired agents and in priority order', () => {
    const unsorted: ConfiguredAgent[] = [
      { id: '0', providerId: 'gemini', label: 'Gemini Old', apiKey: 'k0', model: 'auto', enabled: false, retired: true, priority: 10 },
      { id: '1', providerId: 'opencode', label: 'OpenCode', apiKey: 'k', model: 'auto', enabled: true, retired: false, priority: 70 },
      { id: '2', providerId: 'openrouter', label: 'OpenRouter', apiKey: 'k', model: 'auto:free', enabled: true, retired: false, priority: 60 },
      { id: '3', providerId: 'anthropic', label: 'Claude', apiKey: 'k', model: 'auto', enabled: true, retired: false, priority: 30 },
      { id: '4', providerId: 'openai', label: 'ChatGPT', apiKey: 'k', model: 'auto', enabled: true, retired: false, priority: 20 },
      { id: '5', providerId: 'gemini', label: 'Gemini', apiKey: 'k', model: 'auto', enabled: true, retired: false, priority: 10 },
    ];
    expect(sortAgents(unsorted).map((a) => a.id)).toEqual(['5', '4', '3', '2', '1', '0']);
  });
});

describe('Auto cascade, Gemma compatibility, Retire & Retry-Once fallback engine', () => {
  it('auto-cascades through Gemini models (skips 404 -> succeeds on next) and skips retired agents', async () => {
    const seenUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        seenUrls.push(String(url));
        if (String(url).includes('gemini-3.6-flash')) {
          return new Response(JSON.stringify({ error: { message: 'Model not available' } }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"ok":true}' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const agents: ConfiguredAgent[] = [
      { id: 'retired', providerId: 'openai', label: 'Retired Key', apiKey: 'skip-me', model: 'auto', enabled: false, retired: true, priority: 5 },
      { id: 'g', providerId: 'gemini', label: 'Gemini', apiKey: 'g-key', model: 'auto', enabled: true, retired: false, priority: 10 },
    ];

    const res = await runWithAgentFallback({
      taskLabel: 'Auto cascade',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      agentsOverride: agents,
      validate: (raw) => raw as { ok: boolean },
    });

    expect(res.modelUsed).toBe('gemini-3.5-flash');
    expect(seenUrls.some((u) => u.includes('openai.com'))).toBe(false);
    expect(seenUrls[0]).toContain('gemini-3.6-flash');
    expect(seenUrls[1]).toContain('gemini-3.5-flash');
  });

  it('omits systemInstruction and responseMimeType for Gemma models on Google AI Studio', async () => {
    let sentBody: any = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        sentBody = JSON.parse(String(init?.body ?? '{}'));
        return new Response(
          JSON.stringify({
            candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"ok":true}' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const agents: ConfiguredAgent[] = [
      { id: 'gemma', providerId: 'gemini', label: 'Gemma', apiKey: 'g-key', model: 'gemma-4-31b-it', enabled: true, retired: false, priority: 10 },
    ];

    const res = await runWithAgentFallback({
      taskLabel: 'Gemma test',
      systemPrompt: 'sys instruction',
      userPrompt: 'usr',
      agentsOverride: agents,
      validate: (raw) => raw as { ok: boolean },
    });

    expect(res.modelUsed).toBe('gemma-4-31b-it');
    expect(sentBody.systemInstruction).toBeUndefined();
    expect(sentBody.generationConfig.responseMimeType).toBeUndefined();
    expect(sentBody.contents[0].parts[0].text).toContain('sys instruction');
  });

  it('retries once on transient HTTP 429 then falls back to next agent in priority order', async () => {
    const events: AgentStatusEvent[] = [];
    const unsub = subscribeAgentStatus((ev) => events.push(ev));

    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls++;
        if (String(url).includes('generativelanguage.googleapis.com')) {
          return new Response(JSON.stringify({ error: { message: 'Rate limited' } }), {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({ choices: [{ message: { content: '{"ok":true,"via":"openai"}' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const agents: ConfiguredAgent[] = [
      { id: 'g', providerId: 'gemini', label: 'Gemini', apiKey: 'g-key', model: 'gemini-3.6-flash', enabled: true, retired: false, priority: 10 },
      { id: 'o', providerId: 'openai', label: 'ChatGPT', apiKey: 'o-key', model: 'gpt-4.1', enabled: true, retired: false, priority: 20 },
    ];

    const res = await runWithAgentFallback({
      taskLabel: 'Test fallback',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      agentsOverride: agents,
      validate: (raw) => raw as { ok: boolean; via: string },
    });

    unsub();
    expect(calls).toBe(3); // 2 attempts on Gemini (initial + retry once) + 1 attempt on ChatGPT
    expect(res.result.via).toBe('openai');
    expect(res.agentLabel).toBe('ChatGPT');
    expect(events.some((e) => e.phase === 'retrying')).toBe(true);
    expect(events.some((e) => e.phase === 'switched')).toBe(true);
  });

  it('fast-fails 401 auth errors without retry and surfaces AggregateAgentError when all fail', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls++;
        return new Response(JSON.stringify({ error: { message: 'Invalid key' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const agents: ConfiguredAgent[] = [
      { id: 'g', providerId: 'gemini', label: 'Gemini', apiKey: 'bad', model: 'auto', enabled: true, retired: false, priority: 10 },
      { id: 'c', providerId: 'anthropic', label: 'Claude', apiKey: 'bad2', model: 'claude-sonnet-4-5', enabled: true, retired: false, priority: 30 },
    ];

    await expect(
      runWithAgentFallback({
        taskLabel: 'Auth fail test',
        systemPrompt: 'sys',
        userPrompt: 'usr',
        agentsOverride: agents,
        validate: (raw) => raw,
      }),
    ).rejects.toBeInstanceOf(AggregateAgentError);
    expect(calls).toBe(2); // 1 per provider key (no retry and no futile cascade after 401 auth rejection)
  });

  it('explains how to enable AI when no personal key is configured', async () => {
    await expect(
      runWithAgentFallback({
        taskLabel: 'No keys test',
        systemPrompt: 'sys',
        userPrompt: 'usr',
        validate: (raw) => raw,
      }),
    ).rejects.toThrow(/Add one in Settings → AI Agents/);
  });
});

describe('Settings AI Dashboard & PdfImportSheet rendering', () => {
  it('renders AiProvidersSettings, AiAgentsDashboard, and PdfImportSheet markup cleanly', () => {
    const summaryHtml = renderToStaticMarkup(createElement(AiProvidersSettings, { notify: vi.fn() }));
    expect(summaryHtml).toContain('Open AI Agents Dashboard');
    expect(summaryHtml).toContain('Add API key');

    const dashHtml = renderToStaticMarkup(
      createElement(AiAgentsDashboard, {
        open: true,
        initialAddForm: true,
        onBack: vi.fn(),
        notify: vi.fn(),
      }),
    );
    expect(dashHtml).toContain('AI Agents Dashboard');
    expect(dashHtml).toContain('My Active Agents');
    expect(dashHtml).toContain('Built-in Cloud / App Agents');
    expect(dashHtml).toContain('Automatic Smart Cascade');
    expect(dashHtml).toContain('gemini-3.6-flash');

    const sheetHtml = renderToStaticMarkup(
      createElement(PdfImportSheet, {
        open: false,
        fileNames: ['compound-interest.pdf'],
        areaLabel: 'Maths',
        onClose: vi.fn(),
        onConfirm: vi.fn(),
      }),
    );
    expect(typeof sheetHtml).toBe('string');
  });

  it('detects built-in Cloud Agents via /health fallback when manual backendUrl is configured', async () => {
    vi.mock('../src/storage/repository', async (importOriginal) => {
      const mod = await importOriginal<typeof import('../src/storage/repository')>();
      return {
        ...mod,
        getToken: vi.fn(async () => '0'.repeat(64)),
      };
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).endsWith('/health')) {
          return new Response(JSON.stringify({ ok: true, storage: true, ai: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
      }),
    );
    const list = await fetchCloudAgents('https://example-backend.workers.dev');
    expect(list).toHaveLength(3);
    expect(list.map((c) => c.id)).toEqual(['gemini', 'inferx', 'openrouter']);
    expect(list.every((c) => c.configured && !c.retired)).toBe(true);
  });

  it('caches OpenRouter text and vision free models separately and excludes toolcall-only models', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            data: [
              { id: 'scaledown/toolcall:free', pricing: { prompt: '0', completion: '0' }, architecture: { input_modalities: ['text'] } },
              { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', pricing: { prompt: '0', completion: '0' }, architecture: { input_modalities: ['text'] } },
              { id: 'nvidia/nemotron-3.5-super-vl:free', pricing: { prompt: '0', completion: '0' }, architecture: { input_modalities: ['text', 'image'] } },
              { id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', pricing: { prompt: '0', completion: '0' }, architecture: { input_modalities: ['text', 'image'] } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const textModels = await listOpenRouterFreeModels(false);
    expect(textModels).not.toContain('scaledown/toolcall:free');
    expect(textModels).toContain('nvidia/nemotron-3-ultra-550b-a55b:free');

    const visionModels = await listOpenRouterFreeModels(true);
    expect(visionModels).not.toContain('nvidia/nemotron-3-ultra-550b-a55b:free');
    expect(visionModels).toContain('nvidia/nemotron-3.5-super-vl:free');
    expect(visionModels).toContain('nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free');
  });

  it('advances past HTTP 429 in multi-model cascade without retrying the same rate-limited model twice', async () => {
    const seenUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        seenUrls.push(String(url));
        if (String(url).includes('gemini-3.6-flash')) {
          return new Response(JSON.stringify({ error: { message: 'Rate limited' } }), {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"ok":true}' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const agents: ConfiguredAgent[] = [
      { id: 'g', providerId: 'gemini', label: 'Gemini', apiKey: 'g-key', model: 'auto', enabled: true, retired: false, priority: 10 },
    ];
    const res = await runWithAgentFallback({
      taskLabel: 'Cascade 429 skip',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      agentsOverride: agents,
      validate: (raw) => raw as { ok: boolean },
    });
    expect(res.modelUsed).toBe('gemini-3.5-flash');
    expect(seenUrls.filter((u) => u.includes('gemini-3.6-flash'))).toHaveLength(1);
  });

  it('tries every enabled configured provider before failing', async () => {
    const seenUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        seenUrls.push(String(url));
        return new Response(JSON.stringify({ error: { message: 'Provider unavailable' } }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
    const agents: ConfiguredAgent[] = [
      { id: 'r', providerId: 'openrouter', label: 'OpenRouter', apiKey: 'or-key', model: 'openai/gpt-4o', enabled: true, retired: false, priority: 10 },
      { id: 'g', providerId: 'gemini', label: 'Gemini', apiKey: 'g-key', model: 'gemini-3.6-flash', enabled: true, retired: false, priority: 20 },
      { id: 'o', providerId: 'openai', label: 'ChatGPT', apiKey: 'o-key', model: 'gpt-4.1', enabled: true, retired: false, priority: 30 },
    ];
    await expect(
      runWithAgentFallback({
        taskLabel: 'All providers fail',
        systemPrompt: 'sys',
        userPrompt: 'usr',
        agentsOverride: agents,
        validate: (raw) => raw,
      }),
    ).rejects.toBeInstanceOf(AggregateAgentError);
    expect(seenUrls[0]).toContain('openrouter.ai');
    expect(seenUrls.some((url) => url.includes('generativelanguage'))).toBe(true);
    expect(seenUrls.some((url) => url.includes('openai.com'))).toBe(true);
  });
});

describe('Header AI indicator, AgentStatusBar, and honest MCQ answer rendering', () => {
  it('never emits or renders the fallback chain inside the header chip and persists last successful agent', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
    vi.stubEnv('VITE_HOSTED', 'true');
    const events: AgentStatusEvent[] = [];
    const unsub = subscribeAgentStatus((ev) => events.push(ev));

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            provider: 'Gemini',
            model: 'gemini-2.5-flash',
            study: [{ title: 'Topic', text: 'Details', hindi: '', page: 1 }],
            questions: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await extractGeneral({
      area: 'maths',
      pages: [{ number: 1, text: 'Compound interest basics' }],
    });
    unsub();

    const running = events.find((e) => e.phase === 'running')!;
    expect(running.model).toBe('choosing model');
    expect(running.model).not.toContain('→');
    expect(running.chain).toEqual(['OpenRouter', 'Gemini', 'InferX']);

    const barHtml = renderToStaticMarkup(createElement(AgentStatusBar));
    // After succeeding, AgentStatusBar hides while AgentModelChip shows persisted agent + model.
    expect(barHtml).toBe('');

    const chipHtml = renderToStaticMarkup(createElement(AgentModelChip));
    expect(chipHtml).toContain('Cloud Gemini');
    expect(chipHtml).toContain('gemini-2.5-fl…');
    expect(chipHtml).not.toContain('→');
    expect(chipHtml).not.toContain('agent-model-popover');
    expect(getLastSuccessfulAgent()).toEqual({
      agentLabel: 'Cloud Gemini',
      model: 'gemini-2.5-flash',
      providerId: 'gemini',
    });

    // Even when a later cloud call is running/failing, AgentStatusBar shows the chain and
    // AgentModelChip shows only the real model, never the chain.
    emitAgentStatus({
      active: true,
      taskLabel: 'Extract maths content',
      agentLabel: 'Cloud Gemini',
      model: 'gemini-2.5-flash',
      chain: ['Gemini', 'InferX', 'OpenRouter'],
      phase: 'running',
      message: 'Trying the shared cloud agents…',
      attempt: 1,
      maxAttempts: 3,
      history: [],
    });
    const activeBarHtml = renderToStaticMarkup(createElement(AgentStatusBar));
    expect(activeBarHtml).toContain('Gemini → InferX → OpenRouter');
    const activeChipHtml = renderToStaticMarkup(createElement(AgentModelChip));
    expect(activeChipHtml).not.toContain('InferX');
    expect(activeChipHtml).not.toContain('OpenRouter');
    expect(formatCompactModelName('nvidia/nemotron-3.5-super-vl:free')).toBe('nemotron-3.5-…');
  });

  it('renders unverified PDF answers honestly and labels imported/AI/PDF sources accurately', () => {
    const unverified = mcqSchema.parse({
      id: 'b-q1',
      number: 1,
      stem: 'Unmarked slide question',
      options: [
        { id: '0', label: 'A', text: '2,120.50' },
        { id: '1', label: 'B', text: '2,520.50' },
      ],
      answerId: '0',
      answerVerified: false,
      page: 7,
      origin: 'pdf',
      answerOrigin: 'pdf',
      solutionRegion: { page: 7, bounds: [0.02, 0.02, 0.48, 0.48] },
    });
    const unverifiedHtml = renderToStaticMarkup(
      createElement(MCQView, { question: unverified, selected: '1', reveal: true }),
    );
    expect(unverifiedHtml).toContain('Answer review');
    expect(unverifiedHtml).toContain('isn&#x27;t marked in this PDF');
    expect(unverifiedHtml).toContain('Original solution from the PDF');
    expect(unverifiedHtml).not.toContain('Correct answer');
    expect(unverifiedHtml).not.toContain('Incorrect');

    const imported = mcqSchema.parse({
      id: 'imp-q7',
      number: 7,
      stem: 'Each of the boys ____ present.',
      options: [
        { id: 'A', label: 'A', text: 'was' },
        { id: 'B', label: 'B', text: 'were' },
      ],
      answerId: 'A',
      page: 7,
      origin: 'import',
      answerOrigin: 'import',
      evidence: 'Imported from Pronoun_PYQ_Test.html',
      explanation: 'Singular verb with each of.',
    });
    const importedHtml = renderToStaticMarkup(
      createElement(MCQView, { question: imported, selected: 'A', reveal: true }),
    );
    expect(importedHtml).toContain('Singular verb with each of.');
    expect(importedHtml).toContain('Answer from the imported quiz · Question 7');
    expect(importedHtml).not.toContain('Answer supplied by the PDF');

    const aiSolved = mcqSchema.parse({
      id: 'ai-q1',
      number: 1,
      stem: '2 + 2 = ?',
      options: [
        { id: '0', label: 'A', text: '4' },
        { id: '1', label: 'B', text: '5' },
      ],
      answerId: '0',
      page: 1,
      origin: 'pdf',
      answerOrigin: 'ai',
      explanation: '2 plus 2 equals 4.',
    });
    const aiHtml = renderToStaticMarkup(
      createElement(MCQView, { question: aiSolved, selected: '0', reveal: true }),
    );
    expect(aiHtml).toContain('AI-solved from the source');
  });
});
