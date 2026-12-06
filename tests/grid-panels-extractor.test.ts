import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PageData, TextItem } from '../src/pdf/parser';
import {
  detectGridGeometry,
  runGridPanelsExtractor,
  sliceGridPanels,
} from '../src/pdf/extractors/gridPanels';
import { resetAiVaultCacheForTests, saveAiVault } from '../src/services/aiKeys';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetAiVaultCacheForTests();
});

function item(text: string, x: number, y: number): TextItem {
  return { text, x, y, width: text.length * 5, height: 10, fontName: 'F1' };
}

function make2x2SlidePage(number: number): PageData {
  const items: TextItem[] = [
    // TL panel (Slide 1 concept)
    item('Compound interest basic understanding', 80, 60),
    item('SI vs CI difference formula', 90, 95),
    item('Bhutesh sir Maths', 250, 210),
    // TR panel (Slide 2 MCQ)
    item('Q. 25 Find the compound interest on Rs 8192', 490, 60),
    item('a) 1735  b) 1634', 500, 120),
    item('c) 1640  d) 1740', 500, 140),
    item('Bhutesh sir Maths', 700, 210),
    // BL panel (Slide 3)
    item('Pascal ratio method for 3 years', 80, 310),
    item('Bhutesh sir Maths', 250, 490),
    // BR panel (Slide 4)
    item('Multiplying factor derivation', 490, 310),
    item('Bhutesh sir Maths', 700, 490),
  ];
  return {
    number,
    width: 842,
    height: 595,
    items,
    text: items.map((i) => i.text).join('\n'),
    hasVisualContent: true,
  };
}

describe('Multi-panel 2x2 grid slicer & extractor', () => {
  it('detects 2x2 landscape slide grids without triggering on portrait pages', () => {
    const landscapeGrid = [make2x2SlidePage(1), make2x2SlidePage(2)];
    const geometry = detectGridGeometry(landscapeGrid);
    expect(geometry).not.toBeNull();
    expect(geometry!.cols).toBe(2);
    expect(geometry!.rows).toBe(2);
    expect(geometry!.confidence).toBeGreaterThanOrEqual(0.85);

    const portraitPage: PageData = {
      number: 1,
      width: 595,
      height: 842,
      items: [item('1. Single column standard worksheet question?', 60, 100)],
      text: '1. Single column standard worksheet question?',
      hasVisualContent: false,
    };
    expect(detectGridGeometry([portraitPage])).toBeNull();
  });

  it('slices 2x2 pages into 4 sequential panels with isolated text and valid visual crops', async () => {
    const pages = [make2x2SlidePage(1)];
    const slices = sliceGridPanels(pages, 2, 2);
    expect(slices).toHaveLength(4);
    expect(slices[0].text).toContain('Compound interest');
    expect(slices[0].text).not.toContain('Find the compound interest');
    expect(slices[1].text).toContain('Q. 25');
    expect(slices[2].text).toContain('Pascal ratio');
    expect(slices[3].text).toContain('Multiplying factor');

    const fakePdf = {
      count: 1,
      image: async () => 'data:image/jpeg;base64,AAAA',
    } as any;
    const bank = await runGridPanelsExtractor({
      pages,
      cols: 2,
      rows: 2,
      area: 'maths',
      bankId: 'bank-grid',
      jobId: 'job-grid',
      pdf: fakePdf,
      progress: () => {},
      captureVisualCrops: true,
    });
    expect(bank.study.length).toBeGreaterThanOrEqual(3);
    expect(bank.study[0].visualRegion?.bounds[2]).toBeLessThan(0.55);
    expect(bank.questions).toHaveLength(1);
    expect(bank.questions[0].number).toBe(25);
    expect(bank.questions[0].options.map((o) => o.text)).toEqual(['1735', '1634', '1640', '1740']);
    expect(bank.questions[0].answerVerified).toBe(false);
    expect(bank.questions[0].explanation).toBe('');
    expect(bank.questions[0].sourceSolution).toBeUndefined();
    expect(bank.questions[0].questionRegion).toBeDefined();
    expect(bank.questions[0].solutionRegion).toBeDefined();
  });

  it('marks AI panel MCQs with null correctIndex as unverified without fabricating answers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    panels: [
                      {
                        panelIndex: 2,
                        kind: 'mcq',
                        title: 'Q25',
                        summary: '',
                        stem: 'Find CI on Rs 8192',
                        options: ['a) 1735 b) 1634', 'c) 1640 d) 1740'],
                        correctIndex: null,
                        explanation: '',
                        solutionText: '',
                        solutionSide: 'left',
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    await saveAiVault({
      agents: [
        {
          id: 'or-unverified',
          providerId: 'openrouter',
          label: 'OpenRouter',
          apiKey: 'sk-or-test',
          model: 'nvidia/nemotron-3.5-super-vl:free',
          enabled: true,
          retired: false,
          priority: 10,
        },
      ],
      prefs: { timeoutSeconds: 30, retryOnce: false, retiredCloudProviders: [] },
    });

    const pages = [make2x2SlidePage(1)];
    const fakePdf = {
      count: 1,
      image: async () => 'data:image/jpeg;base64,AAAA',
    } as any;
    const bank = await runGridPanelsExtractor({
      pages,
      cols: 2,
      rows: 2,
      area: 'maths',
      bankId: 'bank-ai-unverified',
      jobId: 'job-ai-unverified',
      pdf: fakePdf,
      progress: () => {},
      captureVisualCrops: true,
    });
    expect(bank.questions).toHaveLength(1);
    expect(bank.questions[0].options.map((o) => o.text)).toEqual(['1735', '1634', '1640', '1740']);
    expect(bank.questions[0].answerVerified).toBe(false);
    expect(bank.questions[0].sourceSolution).toBeUndefined();
    expect(bank.questions[0].solutionRegion).toBeDefined();
  });

  it('accepts study panels with questionNumber: 0 or null fields from AI models without throwing Zod errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    panels: [
                      {
                        panelIndex: 1,
                        kind: 'study',
                        title: 'Compound interest basics',
                        summary: 'Principal * (1 + r/100)^t',
                        questionNumber: 0,
                        stem: '',
                        options: [],
                        correctIndex: null,
                        explanation: null,
                        solutionText: null,
                        solutionSide: 'left',
                      },
                      {
                        panelIndex: 2,
                        kind: 'mcq',
                        title: 'Q25',
                        summary: '',
                        stem: 'Find CI on Rs 8192',
                        options: ['1735', '1634', '1640', '1740'],
                        correctIndex: 1,
                        explanation: 'Tree method',
                        solutionText: 'Step 1',
                        solutionSide: 'left',
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    await saveAiVault({
      agents: [
        {
          id: 'or-test',
          providerId: 'openrouter',
          label: 'OpenRouter',
          apiKey: 'sk-or-test',
          model: 'nvidia/nemotron-3.5-super-vl:free',
          enabled: true,
          retired: false,
          priority: 10,
        },
      ],
      prefs: { timeoutSeconds: 30, retryOnce: false, retiredCloudProviders: [] },
    });

    const pages = [make2x2SlidePage(1)];
    const fakePdf = {
      count: 1,
      image: async () => 'data:image/jpeg;base64,AAAA',
    } as any;
    const bank = await runGridPanelsExtractor({
      pages,
      cols: 2,
      rows: 2,
      area: 'maths',
      bankId: 'bank-ai-zero',
      jobId: 'job-ai-zero',
      pdf: fakePdf,
      progress: () => {},
      captureVisualCrops: true,
    });
    vi.unstubAllGlobals();
    resetAiVaultCacheForTests();
    expect(bank.warnings).toEqual([]);
    expect(bank.study.some((s) => s.title === 'Compound interest basics')).toBe(true);
    expect(bank.questions.some((q) => q.number === 25 && q.answerId === '1')).toBe(true);
  });

  it('uses the connected cloud agents for slide panels when no personal key is configured', async () => {
    vi.stubEnv('VITE_HOSTED', 'true');
    const study = [
      { title: 'Compound interest', text: 'CI = P(1+r)^t - P', hindi: '', page: 1 },
      { title: 'Pascal ratio', text: 'Ratio method for 3 years', hindi: '', page: 3 },
      { title: 'Multiplying factor', text: 'MF = (1+r)^t', hindi: '', page: 4 },
    ];
    const questions = [
      {
        stem: 'Find CI on Rs 8192',
        passage: '',
        options: ['1735', '1634', '1640', '1740'],
        correctIndex: 1,
        page: 2,
        evidence: 'Find CI',
        generated: true,
        explanation: 'Tree method',
      },
    ];
    const requests: { url: string; body: any }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: any, init: any) => {
        const body = JSON.parse(init.body);
        requests.push({ url: String(url), body });
        const requested = new Set<number>(body.pages.map((p: any) => p.number));
        return new Response(
          JSON.stringify({
            study: study.filter((item) => requested.has(item.page)),
            questions: questions.filter((item) => requested.has(item.page)),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const pages = [make2x2SlidePage(1)];
    const fakePdf = {
      count: 1,
      image: async () => 'data:image/jpeg;base64,AAAA',
    } as any;
    const bank = await runGridPanelsExtractor({
      pages,
      cols: 2,
      rows: 2,
      area: 'maths',
      bankId: 'bank-cloud',
      jobId: 'job-cloud',
      pdf: fakePdf,
      progress: () => {},
      captureVisualCrops: true,
    });

    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every((r) => r.url === '/api/extract')).toBe(true);
    expect(requests[0].body.pages.length).toBeLessThanOrEqual(3);
    expect(bank.warnings).toEqual([]);
    expect(bank.study.map((s) => s.title)).toEqual(
      expect.arrayContaining(['Compound interest', 'Pascal ratio', 'Multiplying factor']),
    );
    expect(bank.questions).toHaveLength(1);
    expect(bank.questions[0].number).toBe(25);
    expect(bank.questions[0].answerId).toBe('1');
  });

  it('keeps using AI for later panels when one batch returns malformed JSON', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        if (calls === 1)
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: '{"panels": [{"panelIndex": 1,' } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    panels: [5, 6, 7, 8].map((panelIndex) => ({
                      panelIndex,
                      kind: 'study',
                      title: `Later panel ${panelIndex}`,
                      summary: `Recovered panel ${panelIndex}`,
                      hindi: '',
                      questionNumber: null,
                      stem: '',
                      options: [],
                      correctIndex: null,
                      explanation: '',
                      solutionText: '',
                      solutionSide: 'left',
                    })),
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );
    await saveAiVault({
      agents: [
        {
          id: 'or-recover',
          providerId: 'openrouter',
          label: 'OpenRouter',
          apiKey: 'sk-or-test',
          model: 'nvidia/nemotron-3.5-super-vl:free',
          enabled: true,
          retired: false,
          priority: 10,
        },
      ],
      prefs: { timeoutSeconds: 30, retryOnce: false, retiredCloudProviders: [] },
    });

    const pages = [make2x2SlidePage(1), make2x2SlidePage(2)];
    const fakePdf = {
      count: 2,
      image: async () => 'data:image/jpeg;base64,AAAA',
    } as any;
    const bank = await runGridPanelsExtractor({
      pages,
      cols: 2,
      rows: 2,
      area: 'maths',
      bankId: 'bank-ai-recover',
      jobId: 'job-ai-recover',
      pdf: fakePdf,
      progress: () => {},
      captureVisualCrops: true,
    });
    resetAiVaultCacheForTests();

    expect(calls).toBe(2);
    expect(bank.warnings).toHaveLength(1);
    expect(bank.warnings[0]).toContain('Slides 1–4');
    expect(bank.study.map((s) => s.title)).toEqual(
      expect.arrayContaining(['Later panel 5', 'Later panel 6', 'Later panel 7', 'Later panel 8']),
    );
  });

  it('keeps readable panels when the model marks them as skip', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    panels: [1, 2, 3, 4].map((panelIndex) => ({
                      panelIndex,
                      kind: 'skip',
                      title: '',
                      summary: '',
                      hindi: '',
                      questionNumber: null,
                      stem: '',
                      options: [],
                      correctIndex: null,
                      explanation: '',
                      solutionText: '',
                      solutionSide: 'left',
                    })),
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    await saveAiVault({
      agents: [
        {
          id: 'or-skip',
          providerId: 'openrouter',
          label: 'OpenRouter',
          apiKey: 'sk-or-test',
          model: 'nvidia/nemotron-3.5-super-vl:free',
          enabled: true,
          retired: false,
          priority: 10,
        },
      ],
      prefs: { timeoutSeconds: 30, retryOnce: false, retiredCloudProviders: [] },
    });

    const pages = [make2x2SlidePage(1)];
    const fakePdf = {
      count: 1,
      image: async () => 'data:image/jpeg;base64,AAAA',
    } as any;
    const bank = await runGridPanelsExtractor({
      pages,
      cols: 2,
      rows: 2,
      area: 'maths',
      bankId: 'bank-ai-skip',
      jobId: 'job-ai-skip',
      pdf: fakePdf,
      progress: () => {},
      captureVisualCrops: true,
    });
    resetAiVaultCacheForTests();

    expect(bank.warnings).toEqual([]);
    expect(bank.study.length + bank.questions.length).toBe(4);
  });
});
