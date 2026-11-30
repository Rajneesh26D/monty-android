import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AI_PROVIDERS,
  getProviderSpec,
  resolveEndpointUrl,
  searchProviders,
} from '../shared/ai-providers';
import { resetAiVaultCacheForTests, sortAgents, type ConfiguredAgent } from '../src/services/aiKeys';
import {
  AggregateAgentError,
  runWithAgentFallback,
  type AgentStatusEvent,
  subscribeAgentStatus,
} from '../src/services/aiOrchestrator';
import { AiProvidersSettings } from '../src/components/AiProvidersSettings';
import { PdfImportSheet } from '../src/components/PdfImportSheet';

afterEach(() => {
  vi.unstubAllGlobals();
  resetAiVaultCacheForTests();
});

describe('AI provider catalog & priority ordering', () => {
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
    expect(resolveEndpointUrl(getProviderSpec('gemini'), undefined, 'gemini-2.5-flash')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    );
  });

  it('sorts configured agents strictly in default priority tier order', () => {
    const unsorted: ConfiguredAgent[] = [
      { id: '1', providerId: 'opencode', label: 'OpenCode', apiKey: 'k', model: 'gpt-5-nano', enabled: true, priority: 70 },
      { id: '2', providerId: 'openrouter', label: 'OpenRouter', apiKey: 'k', model: 'auto:free', enabled: true, priority: 60 },
      { id: '3', providerId: 'anthropic', label: 'Claude', apiKey: 'k', model: 'claude-sonnet-4-5', enabled: true, priority: 30 },
      { id: '4', providerId: 'openai', label: 'ChatGPT', apiKey: 'k', model: 'gpt-4.1', enabled: true, priority: 20 },
      { id: '5', providerId: 'gemini', label: 'Gemini', apiKey: 'k', model: 'gemini-flash-latest', enabled: true, priority: 10 },
    ];
    expect(sortAgents(unsorted).map((a) => a.providerId)).toEqual([
      'gemini',
      'openai',
      'anthropic',
      'openrouter',
      'opencode',
    ]);
  });
});

describe('Agent retry-once and cascade fallback engine', () => {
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
      { id: 'g', providerId: 'gemini', label: 'Gemini', apiKey: 'g-key', model: 'gemini-flash-latest', enabled: true, priority: 10 },
      { id: 'o', providerId: 'openai', label: 'ChatGPT', apiKey: 'o-key', model: 'gpt-4.1', enabled: true, priority: 20 },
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
      { id: 'g', providerId: 'gemini', label: 'Gemini', apiKey: 'bad', model: 'gemini-flash-latest', enabled: true, priority: 10 },
      { id: 'c', providerId: 'anthropic', label: 'Claude', apiKey: 'bad2', model: 'claude-sonnet-4-5', enabled: true, priority: 30 },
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
    expect(calls).toBe(2); // 1 each, zero wasted retries on 401
  });
});

describe('Settings AI Providers & PdfImportSheet rendering', () => {
  it('renders AiProvidersSettings and PdfImportSheet markup cleanly', () => {
    const settingsHtml = renderToStaticMarkup(createElement(AiProvidersSettings, { notify: vi.fn() }));
    expect(settingsHtml).toContain('AI Providers');
    expect(settingsHtml).toContain('Add API key');
    expect(settingsHtml).toContain('Agent timeout (seconds)');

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
});
