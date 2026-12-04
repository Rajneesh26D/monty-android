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
  runWithAgentFallback,
  type AgentStatusEvent,
  subscribeAgentStatus,
} from '../src/services/aiOrchestrator';
import { AiProvidersSettings } from '../src/components/AiProvidersSettings';
import { AiAgentsDashboard } from '../src/components/AiAgentsDashboard';
import { PdfImportSheet } from '../src/components/PdfImportSheet';
import { fetchCloudAgents } from '../src/services/api';

afterEach(() => {
  vi.unstubAllGlobals();
  resetAiVaultCacheForTests();
  resetOpenRouterCacheForTests();
});

describe('AI provider catalog, Gemini 1..9 cascade & priority ordering', () => {
  it('uses the exact requested 9-model Gemini priority cascade by default', () => {
    const gemini = getProviderSpec('gemini');
    expect(gemini.defaultModel).toBe('auto');
    expect(GEMINI_CASCADE_MODELS.map((m) => m.id)).toEqual([
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3.5-flash',
      'gemini-3-flash-preview',
      'gemini-3.5-flash-lite',
      'gemma-4-31b-it',
      'gemma-4-26b-a4b-it',
      'gemini-3.1-flash-lite',
    ]);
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
    expect(resolveEndpointUrl(getProviderSpec('gemini'), undefined, 'gemini-4-hydrogen')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent',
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
  it('auto-cascades through Gemini 1..9 models (skips 404 -> succeeds on next) and skips retired agents', async () => {
    const seenUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        seenUrls.push(String(url));
        if (String(url).includes('gemini-4-hydrogen')) {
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

    expect(res.modelUsed).toBe('gemini-3.8-flash');
    expect(seenUrls.some((u) => u.includes('openai.com'))).toBe(false);
    expect(seenUrls[0]).toContain('gemini-4-hydrogen');
    expect(seenUrls[1]).toContain('gemini-3.8-flash');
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
      { id: 'g', providerId: 'gemini', label: 'Gemini', apiKey: 'g-key', model: 'gemini-3.8-flash', enabled: true, retired: false, priority: 10 },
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
    expect(dashHtml).toContain('gemini-4-hydrogen');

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
        if (String(url).includes('gemini-4-hydrogen')) {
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
    expect(res.modelUsed).toBe('gemini-3.8-flash');
    expect(seenUrls.filter((u) => u.includes('gemini-4-hydrogen'))).toHaveLength(1);
  });
});
