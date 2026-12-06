import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyState, type State } from '../shared/types';
import { upgradeState } from '../shared/migrate';
import { linesOf, type PageData, type TextItem } from '../src/pdf/parser';
import { bankSchema } from '../shared/monty';

const mocks = vi.hoisted(() => ({
  saveAttachment: vi.fn(),
  readAttachment: vi.fn(),
  savePdf: vi.fn(),
  readPdf: vi.fn(),
  readJob: vi.fn(),
  saveJob: vi.fn(),
  readStoredState: vi.fn(),
  openPdf: vi.fn(),
  processBatch: vi.fn(),
  extractGeneral: vi.fn(),
  extractMaths: vi.fn(),
  runCustomJsonAi: vi.fn(),
}));

vi.mock('../src/storage/repository', () => ({
  saveAttachment: mocks.saveAttachment,
  readAttachment: mocks.readAttachment,
  savePdf: mocks.savePdf,
  readPdf: mocks.readPdf,
  readJob: mocks.readJob,
  saveJob: mocks.saveJob,
  readStoredState: mocks.readStoredState,
}));
vi.mock('../src/pdf/reader', () => ({ openPdf: mocks.openPdf }));
vi.mock('../src/services/api', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    processBatch: mocks.processBatch,
    extractGeneral: mocks.extractGeneral,
    extractMaths: mocks.extractMaths,
    runCustomJsonAi: mocks.runCustomJsonAi,
  };
});

function item(text: string, x: number, y: number): TextItem {
  return { text, x, y, width: text.length * 5, height: 10, fontName: 'F1' };
}

function makeFile(name: string, content = '%PDF-1.4\n%test'): File {
  const bytes = new TextEncoder().encode(content);
  return {
    name,
    type: 'application/pdf',
    size: bytes.byteLength,
    arrayBuffer: async () => bytes.buffer.slice(0),
    text: async () => content,
  } as unknown as File;
}

describe('Non-AI-first PDF upload and AI verification', () => {
  let state: State;
  let storedFiles: Map<string, any>;
  let jobs: Map<string, any>;

  beforeEach(() => {
    vi.clearAllMocks();
    state = upgradeState(emptyState());
    storedFiles = new Map();
    jobs = new Map();
    mocks.saveAttachment.mockImplementation(async (id, bytes) => {
      storedFiles.set(id, bytes instanceof Uint8Array ? bytes : new Uint8Array(await bytes.arrayBuffer()));
    });
    mocks.readAttachment.mockImplementation(async (id) => ({
      bytes: storedFiles.get(id),
      mime: 'application/pdf',
    }));
    mocks.savePdf.mockImplementation(async (id, bytes) => {
      storedFiles.set(id, bytes);
    });
    mocks.readPdf.mockImplementation(async (id) => storedFiles.get(id));
    mocks.readJob.mockImplementation(async (id) => jobs.get(id));
    mocks.saveJob.mockImplementation(async (id, v) => jobs.set(id, v));
    mocks.readStoredState.mockImplementation(async () => state);
    mocks.processBatch.mockRejectedValue(new Error('AI must not be called'));
    mocks.extractGeneral.mockRejectedValue(new Error('AI must not be called'));
    mocks.extractMaths.mockRejectedValue(new Error('AI must not be called'));
    mocks.runCustomJsonAi.mockRejectedValue(new Error('AI must not be called'));
  });

  it('Learn addDocument runs zero AI calls by default and attaches source/answer regions when toggled on', async () => {
    const slideItems: TextItem[] = [
      item('Resilient : able to recover quickly (लचीला)', 50, 80),
      item('Synonyms: strong, hardy', 50, 110),
      item('Antonyms: fragile, weak', 50, 140),
    ];
    const page: PageData = {
      number: 1,
      width: 600,
      height: 800,
      items: slideItems,
      text: linesOf(slideItems).join('\n'),
      hasVisualContent: false,
    };
    mocks.openPdf.mockResolvedValue({
      count: 1,
      pages: async () => [page],
      page: async () => page,
      close: vi.fn(),
    });

    const { addDocument } = await import('../src/services/importer');
    const commit = async (updater: (s: State) => State) => {
      state = updater(state);
      return state;
    };

    await addDocument(
      makeFile('vocab-with-regions.pdf'),
      () => state,
      commit,
      () => {},
      undefined,
      { engine: 'without-ai', captureVisualCrops: true },
    );

    expect(mocks.processBatch).not.toHaveBeenCalled();
    expect(mocks.runCustomJsonAi).not.toHaveBeenCalled();
    expect(state.documents).toHaveLength(1);
    const entry = Object.values(state.entries)[0];
    expect(entry.word).toBe('Resilient');
    expect(entry.sourceRegion).toBeDefined();
    expect(entry.answerRegion).toBeDefined();

    // Without captureVisualCrops, regions are omitted on a fresh entry
    const secondItems: TextItem[] = [
      item('Ephemeral : lasting for a very short time (क्षणभंगुर)', 50, 80),
      item('Synonyms: brief, fleeting', 50, 110),
      item('Antonyms: permanent, lasting', 50, 140),
    ];
    const secondPage: PageData = {
      number: 1,
      width: 600,
      height: 800,
      items: secondItems,
      text: linesOf(secondItems).join('\n'),
      hasVisualContent: false,
    };
    mocks.openPdf.mockResolvedValueOnce({
      count: 1,
      pages: async () => [secondPage],
      page: async () => secondPage,
      close: vi.fn(),
    });
    await addDocument(
      makeFile('vocab-no-regions.pdf', '%PDF-1.4\n%second'),
      () => state,
      commit,
      () => {},
      undefined,
      { engine: 'without-ai', captureVisualCrops: false },
    );
    const secondDoc = state.documents[1];
    const secondEntry = state.entries[secondDoc.entryIds[0]];
    expect(secondEntry.word).toBe('Ephemeral');
    expect(secondEntry.sourceRegion).toBeUndefined();
    expect(secondEntry.answerRegion).toBeUndefined();
  });

  it('Practice addPractice runs zero AI calls on 2x2 grids, Maths, and English, and populates Q&A regions', async () => {
    const gridItems: TextItem[] = [
      item('Q. 1 Find 20% of 500.', 50, 60),
      item('a) 50', 50, 100),
      item('b) 100', 150, 100),
      item('Ans: b', 50, 130),
      item('Sol: 500 * 0.2 = 100', 50, 150),
      item('Concept card: Percentage basics', 490, 60),
      item('Q. 2 What is 10% of 200?', 50, 340),
      item('a) 20', 50, 380),
      item('b) 40', 150, 380),
      item('Concept card 2', 490, 340),
    ];
    const gridPage: PageData = {
      number: 1,
      width: 842,
      height: 595,
      items: gridItems,
      text: linesOf(gridItems).join('\n'),
      hasVisualContent: true,
    };
    mocks.openPdf.mockResolvedValue({
      count: 1,
      page: async () => gridPage,
      graphics: async () => ({ images: [], fills: [] }),
      image: async () => 'data:image/jpeg;base64,AAAA',
      close: vi.fn(),
    });

    const { addPractice, readBank } = await import('../src/services/workspace');
    const mathsFolder = state.monty!.folders['maths-percentage'];
    const commit = async (updater: (s: State) => State) => {
      state = updater(state);
      return state;
    };

    await addPractice(
      makeFile('slides-grid.pdf'),
      mathsFolder,
      () => state,
      commit,
      () => {},
      undefined,
      { mode: 'default', engine: 'without-ai', captureVisualCrops: true },
    );

    expect(mocks.extractGeneral).not.toHaveBeenCalled();
    expect(mocks.extractMaths).not.toHaveBeenCalled();
    expect(mocks.runCustomJsonAi).not.toHaveBeenCalled();

    const att = Object.values(state.monty!.attachments)[0];
    const bank = await readBank(att.bankId!);
    expect(bank.questions.length).toBeGreaterThanOrEqual(2);
    expect(bank.questions[0].answerVerified).toBe(true);
    expect(bank.questions[0].answerId).toBe('1');
    expect(bank.questions[0].questionRegion).toBeDefined();
    expect(bank.questions[0].solutionRegion).toBeDefined();

    // Now test English Grammar sheet with captureVisualCrops ON
    const grammarItems: TextItem[] = [
      item('1. Choose the noun.', 40, 80),
      item('a) Run', 40, 100),
      item('b) Table', 40, 120),
      item('Answers', 40, 400),
      item('1. Ans: b', 40, 430),
    ];
    const grammarPage: PageData = {
      number: 1,
      width: 600,
      height: 800,
      items: grammarItems,
      text: linesOf(grammarItems).join('\n'),
      hasVisualContent: false,
    };
    mocks.openPdf.mockResolvedValue({
      count: 1,
      page: async () => grammarPage,
      graphics: async () => ({ images: [], fills: [] }),
      close: vi.fn(),
    });
    const grammarFolder = {
      id: 'grammar-1',
      parentId: null,
      area: 'grammar' as const,
      name: 'Grammar',
      pinned: false,
      profile: 'auto' as const,
      createdAt: 0,
    };
    state.monty!.folders[grammarFolder.id] = grammarFolder;

    await addPractice(
      makeFile('grammar-sheet.pdf', '%PDF-1.4\n%grammar'),
      grammarFolder,
      () => state,
      commit,
      () => {},
      undefined,
      { mode: 'default', engine: 'without-ai', captureVisualCrops: true },
    );

    expect(mocks.extractGeneral).not.toHaveBeenCalled();
    expect(mocks.extractMaths).not.toHaveBeenCalled();
    const grammarAtt = Object.values(state.monty!.attachments).find(
      (a) => a.folderId === 'grammar-1',
    )!;
    const grammarBank = await readBank(grammarAtt.bankId!);
    expect(grammarBank.questions).toHaveLength(1);
    expect(grammarBank.questions[0].questionRegion).toBeDefined();
    expect(grammarBank.questions[0].solutionRegion).toBeDefined();
  });

  it('verifyExtractedBankWithAi only patches inaccurate items and preserves accurate ones & visual regions', async () => {
    mocks.runCustomJsonAi.mockResolvedValueOnce({
      agentLabel: 'Test Agent',
      modelUsed: 'test-model',
      result: {
        items: [
          { id: 'q1', accurate: true },
          {
            id: 'q2',
            accurate: false,
            stem: 'Fixed Q2 stem',
            correctIndex: 1,
            explanation: 'Fixed explanation',
          },
        ],
      },
    });

    const bank = bankSchema.parse({
      version: 1,
      id: 'b-verify',
      kind: 'maths',
      questions: [
        {
          id: 'q1',
          number: 1,
          stem: 'Accurate Q1',
          options: [
            { id: 'A', label: 'A', text: '10' },
            { id: 'B', label: 'B', text: '20' },
          ],
          answerId: 'A',
          page: 1,
          origin: 'pdf',
          questionRegion: { page: 1, bounds: [0.1, 0.1, 0.5, 0.4] },
          solutionRegion: { page: 1, bounds: [0.1, 0.4, 0.5, 0.5] },
        },
        {
          id: 'q2',
          number: 2,
          stem: 'Broken Q2',
          options: [
            { id: 'A', label: 'A', text: '30' },
            { id: 'B', label: 'B', text: '40' },
          ],
          answerId: 'A',
          page: 1,
          origin: 'pdf',
          questionRegion: { page: 1, bounds: [0.1, 0.5, 0.5, 0.8] },
          solutionRegion: { page: 1, bounds: [0.1, 0.8, 0.5, 0.9] },
        },
      ],
      study: [],
      warnings: [],
    });

    const { verifyExtractedBankWithAi } = await import('../src/services/pdfVerifier');
    const res = await verifyExtractedBankWithAi(
      bank,
      [{ number: 1, width: 600, height: 800, items: [], text: 'Page 1 content', hasVisualContent: false }],
      undefined,
    );

    expect(res.patchedCount).toBe(1);
    expect(res.verifiedCount).toBe(2);
    expect(res.result.questions[0].stem).toBe('Accurate Q1');
    expect(res.result.questions[0].answerId).toBe('A');
    expect(res.result.questions[1].stem).toBe('Fixed Q2 stem');
    expect(res.result.questions[1].answerId).toBe('B');
    expect(res.result.questions[1].explanation).toBe('Fixed explanation');
    expect(res.result.questions[1].questionRegion).toEqual(bank.questions[1].questionRegion);
    expect(res.result.questions[1].solutionRegion).toEqual(bank.questions[1].solutionRegion);
  });
});
