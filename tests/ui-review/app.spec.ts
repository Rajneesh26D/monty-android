import { test, expect, type Page } from '@playwright/test';
import { upgradeState } from '../../shared/migrate';
import { emptyState } from '../../shared/types';
import { bankSchema } from '../../shared/monty';
import { blankEntry } from '../../src/core/vocabulary';
import { review } from './contrast';
const meaning = {
  word: 'resilient',
  partOfSpeech: 'adjective',
  meaningEn: 'Able to recover quickly after difficulty.',
  meaningHi: 'कठिनाइयों से जल्दी उबरने में सक्षम',
  synonyms: ['strong', 'adaptable', 'hardy'],
  antonyms: ['fragile', 'weak', 'vulnerable'],
};
const themes = ['midnight', 'paper', 'slate', 'gold', 'editorial'];
const appearances = [
  { surface: 'amoled', accent: 'blue' },
  { surface: 'amoled', accent: 'ruby' },
  { surface: 'obsidian', accent: 'violet' },
  { surface: 'obsidian', accent: 'teal' },
  { surface: 'obsidian', accent: 'amber' },
  { surface: 'light', accent: 'blue' },
  { surface: 'light', accent: 'ruby' },
  { surface: 'light', accent: 'rose' },
];
const bank = bankSchema.parse({
  version: 1,
  id: 'qa-bank',
  kind: 'maths',
  questions: [
    {
      id: 'qa-q1',
      number: 63,
      stem: 'Which number is the largest?',
      options: [
        { id: 'a', label: 'A', text: '15' },
        { id: 'b', label: 'B', text: '20' },
        { id: 'c', label: 'C', text: '25' },
        { id: 'd', label: 'D', text: '30' },
      ],
      answerId: 'd',
      page: 1,
      origin: 'pdf',
      explanation: '30 is greater than the other numbers.',
    },
    {
      id: 'qa-q2',
      number: 65,
      sourcePart: 'ii',
      stem: 'Which number is the smallest?',
      options: [
        { id: 'a', label: 'A', text: '15' },
        { id: 'b', label: 'B', text: '20' },
      ],
      answerId: 'a',
      page: 1,
      origin: 'pdf',
    },
  ],
  study: [
    {
      id: 'qa-study',
      title: 'Comparing numbers',
      text: 'Compare place values from left to right.',
      hindi: 'बाएँ से दाएँ स्थान मान की तुलना करें।',
      page: 1,
    },
  ],
  warnings: [],
});
async function prepare(
  page: Page,
  appearance: { surface: string; accent: string } | { mode: string; color: string },
  readerTheme = 'midnight',
  populated = true,
  vocabularySheets = false,
) {
  await page.addInitScript(
    ({ appearance, readerTheme }) => {
      if (!localStorage.getItem('monty-appearance-v3'))
        localStorage.setItem('monty-appearance-v3', JSON.stringify(appearance));
      if (!localStorage.getItem('monty-reader-theme'))
        localStorage.setItem('monty-reader-theme', readerTheme);
    },
    { appearance, readerTheme },
  );
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'What shall we study?' })).toBeVisible();
  const state = upgradeState(emptyState());
  state.reading = {
    articles: populated
      ? {
          'qa-article': {
            id: 'qa-article',
            title: 'The power of small habits',
            createdAt: 1,
            wordCount: 20,
            preview: 'A resilient mind learns to adapt.',
          },
        }
      : {},
    words: populated
      ? {
          resilient: {
            ...meaning,
            id: 'resilient',
            savedAt: 1,
            articleTitle: 'The power of small habits',
            context: 'A resilient mind learns to adapt.',
          },
        }
      : {},
  };
  if (vocabularySheets)
    for (let sheet = 1; sheet <= 3; sheet++) {
      const doc = {
        id: `sheet-${sheet}`,
        name: `Vocabulary sheet ${sheet}`,
        hash: `sheet-${sheet}`,
        entryIds: [] as string[],
        pendingPages: [],
        status: 'ready' as const,
        createdAt: sheet,
        parserVersion: 3,
      };
      for (let number = 1; number <= 30; number++) {
        const entry = {
          ...blankEntry(`Term ${sheet}.${number}`),
          meaningEn: 'Definition',
          synonyms: [{ term: 'Similar', explanation: '' }],
          antonyms: [{ term: 'Opposite', explanation: '' }],
        };
        state.entries[entry.id] = entry;
        doc.entryIds.push(entry.id);
      }
      state.documents.push(doc);
    }
  state.monty!.folders['qa-maths'] = {
    id: 'qa-maths',
    area: 'maths',
    profile: 'maths',
    parentId: null,
    name: 'QA Maths',
    createdAt: 1,
    pinned: true,
  };
  state.monty!.attachments['qa-sheet'] = {
    id: 'qa-sheet',
    folderId: 'qa-maths',
    name: 'Number practice',
    mime: 'application/json',
    kind: 'practice',
    createdAt: 1,
    size: 100,
    pinned: false,
    count: bank.questions.length,
    status: 'ready',
    bankId: 'qa-bank',
  };
  state.monty!.tests['qa-test'] = {
    id: 'qa-test',
    folderId: 'qa-maths',
    attachmentId: 'qa-sheet',
    bankId: 'qa-bank',
    name: 'Number test',
    source: 'pdf',
    questionIds: ['qa-q1'],
    createdAt: 1,
    selectionNumbers: [1],
    durationMinutes: 15,
  };
  state.monty!.banks['qa-bank'] = {
    id: 'qa-bank',
    kind: 'maths',
    count: bank.questions.length,
    studyCount: 1,
  };
  await page.evaluate(
    async ({ state, bank }) => {
      const open = (name: string, stores: string[]) =>
        new Promise<IDBDatabase>((resolve, reject) => {
          const r = indexedDB.open(name, 1);
          r.onupgradeneeded = () =>
            stores.forEach((s) => {
              if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s);
            });
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
      const db = await open('vocabmaster', ['state', 'pdfs', 'private']);
      const tx = db.transaction('state', 'readwrite');
      tx.objectStore('state').put(state, 'current');
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      const assets = await open('monty-assets', ['files', 'jobs', 'timers']);
      const t = assets.transaction('files', 'readwrite');
      for (const [id, content] of Object.entries({
        'qa-bank': bank,
        'qa-article': {
          blocks: [
            { kind: 'heading', text: 'A daily practice' },
            {
              kind: 'paragraph',
              text: 'A resilient mind learns to adapt. Reading a little every day builds confidence and improves understanding.',
            },
            { kind: 'quote', text: 'Small steps lead to lasting change.' },
          ],
        },
      }))
        t.objectStore('files').put(
          { bytes: new TextEncoder().encode(JSON.stringify(content)), mime: 'application/json' },
          id,
        );
      await new Promise<void>((resolve, reject) => {
        t.oncomplete = () => resolve();
        t.onerror = () => reject(t.error);
      });
      assets.close();
    },
    { state, bank },
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'What shall we study?' })).toBeVisible();
}
for (const mode of ['dark', 'light'])
  for (const theme of themes)
    test(`reader ${theme} over ${mode} app`, async ({ page }, info) => {
      await prepare(page, { mode, color: mode === 'dark' ? 'amoled' : 'violet' }, theme, false);
      await page.getByRole('button', { name: 'Article reading' }).click();
      await review(page, info, 'empty-library');
      await page.getByRole('button', { name: 'Add article', exact: true }).click();
      await review(page, info, 'import-dialog');
      const dialog = page.locator('dialog.reader-import[open]');
      await expect(
        dialog.getByRole('heading', { name: 'Add an article', exact: true }),
      ).toBeVisible();
      await dialog.getByLabel('Title', { exact: true }).fill('The power of small habits');
      await dialog.getByRole('combobox', { name: 'Format', exact: true }).selectOption('html');
      await dialog
        .getByLabel('Article', { exact: true })
        .fill(
          '<article><h1>The power of small habits</h1><p>A resilient mind learns to adapt. Reading every day builds confidence and improves understanding.</p><blockquote>Keep going.</blockquote></article>',
        );
      await dialog.getByRole('button', { name: 'Save & read' }).click();
      await expect(page.getByRole('heading', { name: 'The power of small habits' })).toBeVisible();
      await review(page, info, 'article');
      await page.route('**/api/process', (route) => route.fulfill({ json: meaning }));
      await page.getByRole('button', { name: 'Look up resilient', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Save word', exact: true })).toBeVisible();
      await review(page, info, 'word-sheet');
      await page.getByRole('button', { name: 'Save word', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Saved to your words' })).toBeVisible();
      await page.getByRole('button', { name: 'Close word lookup' }).click();
      await page.getByRole('button', { name: 'Back to articles' }).click();
      await review(page, info, 'populated-library');
      await page.getByRole('button', { name: /^Saved/ }).click();
      await review(page, info, 'saved-words');
      await page.getByRole('button', { name: 'Back to Monty' }).click();
      await page.getByRole('button', { name: 'Article reading' }).click();
      await expect(page.getByLabel('Reading theme')).toHaveValue(theme);
    });
for (const appearance of appearances)
  test(`workspace ${appearance.surface} ${appearance.accent}`, async ({ page }, info) => {
    await prepare(page, appearance);
    await review(page, info, 'home');
    await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
    await review(page, info, 'drawer');
    await page
      .getByRole('dialog', { name: 'Menu', exact: true })
      .getByRole('button', { name: 'Settings', exact: true })
      .click();
    await review(page, info, 'settings');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: 'English', exact: false }).first().click();
    await review(page, info, 'english');
    await page.getByRole('button', { name: 'Grammar', exact: false }).first().click();
    await review(page, info, 'grammar-folders');
    await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Menu', exact: true })
      .getByRole('button', { name: 'Mathematics', exact: true })
      .click();
    await review(page, info, 'maths-folders');
    await page.getByRole('button', { name: 'QA Maths', exact: false }).first().click();
    await review(page, info, 'maths-sheets');
    await page.getByRole('button', { name: 'Notes', exact: true }).click();
    await review(page, info, 'notes');
    await page
      .locator('.folder-nav')
      .getByRole('button', { name: 'Practice', exact: true })
      .click();
    await page
      .locator('.document-card')
      .filter({ hasText: 'Number practice' })
      .getByRole('button', { name: 'Practice', exact: true })
      .click();
    await expect(page.getByText('Which number is the largest?', { exact: true })).toBeVisible();
    await review(page, info, 'practice-question');
    await page.getByRole('button', { name: 'Palette', exact: true }).click();
    await review(page, info, 'palette');
    await page.getByRole('button', { name: 'Close question palette' }).click();
    await page.locator('.folder-nav').getByRole('button', { name: 'Tests', exact: true }).click();
    await review(page, info, 'quiz-setup');
    await page.getByRole('button', { name: 'Start test', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Exam question' })).toBeVisible();
    await review(page, info, 'exam');
    await page.getByRole('button', { name: 'Submit test', exact: true }).first().click();
    await review(page, info, 'submission-dialog');
    await page.getByRole('button', { name: 'Confirm submission', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Analyse answers' })).toBeVisible();
    await review(page, info, 'result');
    await page.getByRole('button', { name: 'Analyse answers' }).click();
    await review(page, info, 'answer-analysis');
  });

for (const appearance of [
  { surface: 'obsidian', accent: 'blue', mode: 'dark' },
  { surface: 'amoled', accent: 'ruby', mode: 'dark' },
  { surface: 'light', accent: 'ruby', mode: 'light' },
]) {
  test(`English quizzes show selected classifications in ${appearance.surface} ${appearance.accent}`, async ({
    page,
  }, info) => {
    await prepare(page, appearance, 'paper', true, true);
    await page.getByRole('button', { name: 'English', exact: false }).first().click();
    await page.getByRole('button', { name: 'Vocab', exact: true }).first().click();
    await page.getByRole('button', { name: /^Anto \/ Syno/ }).click();
    await page.getByRole('button', { name: 'Quiz', exact: true }).click();
    await page.getByRole('checkbox', { name: /Vocabulary sheet 1/ }).check();
    await page.getByRole('checkbox', { name: /Vocabulary sheet 3/ }).check();
    await expect(page.getByText(/60 questions available/)).toBeVisible();
    await page.getByLabel('Choose questions').fill('30 to 31');
    await page.getByRole('button', { name: 'Create test', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'No timer' }).click();
    await dialog.getByRole('button', { name: 'Create test', exact: true }).click();
    const saved = page.getByRole('region', { name: 'Saved tests' });
    await expect(saved.getByText('2 questions · Untimed', { exact: false })).toBeVisible();
    await saved.getByRole('button', { name: 'Start test', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Exam question' })).toBeVisible();
    await expect(page.getByRole('timer')).toHaveCount(0);
    await expect(page.getByText('Term 1.30', { exact: true })).toBeVisible();
    const choice = page.getByRole('group', { name: 'Classify Similar' });
    const synonym = choice.getByRole('button', { name: 'Synonym', exact: true });
    const antonym = choice.getByRole('button', { name: 'Antonym', exact: true });
    const selectedFill = appearance.mode === 'dark' ? 'rgb(168, 199, 255)' : 'rgb(36, 86, 186)';
    const unselectedFill = await synonym.evaluate(
      (button) => getComputedStyle(button).backgroundColor,
    );
    expect(unselectedFill).not.toBe(selectedFill);
    await expect(synonym.locator('.choice-check')).toBeHidden();
    await synonym.click();
    await expect(synonym).toHaveCSS('background-color', selectedFill);
    await expect(synonym.locator('.choice-check')).toBeVisible();
    await expect(antonym).toHaveCSS('background-color', unselectedFill);
    await expect(antonym.locator('.choice-check')).toBeHidden();
    await review(page, info, 'selected-classification');
    await antonym.click();
    await expect(antonym).toHaveCSS('background-color', selectedFill);
    await expect(antonym.locator('.choice-check')).toBeVisible();
    await expect(synonym).toHaveCSS('background-color', unselectedFill);
    await expect(synonym.locator('.choice-check')).toBeHidden();
    await page.getByRole('button', { name: 'Clear Response', exact: true }).click();
    await expect(antonym).toHaveAttribute('aria-pressed', 'false');
    await expect(antonym.locator('.choice-check')).toBeHidden();
    await synonym.click();
    await page.getByRole('button', { name: 'Mark for Review & Next', exact: true }).click();
    await expect(page.getByText('Term 3.1', { exact: true })).toBeVisible();
    await review(page, info, 'untimed-vocabulary-exam');
    await page.getByRole('button', { name: 'Submit test', exact: true }).first().click();
    await page.getByRole('button', { name: 'Confirm submission', exact: true }).click();
    await expect(page.getByText('Test completed', { exact: true })).toBeVisible();
    await review(page, info, 'vocabulary-result');
    await page.getByRole('button', { name: 'Analyse answers' }).click();
    await review(page, info, 'vocabulary-analysis');
    await page.locator('.analysis').getByRole('button', { name: 'Results', exact: true }).click();
    await page.getByRole('button', { name: 'Reattempt test' }).click();
    await dialog.getByRole('checkbox', { name: 'Shuffle answer options' }).check();
    await dialog.getByRole('button', { name: '5 min', exact: true }).click();
    await dialog.getByRole('button', { name: 'Start reattempt' }).click();
    await expect(page.getByRole('timer')).toBeVisible();
  });
}

test('surface and accent presets stay selected across navigation and reload', async ({
  page,
}, info) => {
  await prepare(page, { surface: 'amoled', accent: 'blue' });
  const settings = async () => {
    await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Menu', exact: true })
      .getByRole('button', { name: 'Settings', exact: true })
      .click();
  };
  await settings();
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await page.getByRole('button', { name: 'Ruby accent', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-surface', 'light');
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'ruby');
  await review(page, info, 'ruby-light-appearance');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-surface', 'light');
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'ruby');
  await settings();
  await expect(page.getByRole('button', { name: 'Light', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Ruby accent', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'AMOLED', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-surface', 'amoled');
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'ruby');
  await review(page, info, 'amoled-ruby-appearance');
});

test('maths practice shows PDF question numbers across gaps and subparts', async ({ page }) => {
  await prepare(page, { mode: 'dark', color: 'red' });
  await page.getByRole('button', { name: 'Maths', exact: false }).first().click();
  await page.getByRole('button', { name: /^QA Maths/ }).click();
  await page.locator('.folder-nav').getByRole('button', { name: 'Practice', exact: true }).click();
  await page
    .locator('.document-card')
    .filter({ hasText: 'Number practice' })
    .getByRole('button', { name: 'Practice', exact: true })
    .click();
  await expect(page.getByText('Question 63', { exact: true })).toBeVisible();
  const paletteButton = page.getByRole('button', { name: 'Palette', exact: true });
  await paletteButton.click();
  const palette = page.getByRole('dialog', { name: 'Question palette' });
  await expect(palette.getByText('Practice · Question 63', { exact: true })).toBeVisible();
  await expect(palette.getByRole('button', { name: /^Question 64,/ })).toHaveCount(0);
  await palette.getByRole('button', { name: 'Question 65 (ii), not visited' }).click();
  await expect(page.getByText('Question 65 (ii)', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Which number is the smallest?' })).toBeVisible();
  await paletteButton.click();
  await expect(palette.getByRole('button', { name: /^Question 65 \(ii\),/ })).toHaveAttribute(
    'aria-current',
    'step',
  );
});

test('saved PDF notes open inside Monty and download only on request', async ({ page }) => {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 5 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 5 0 R >>',
    '<< /Length 28 >>\nstream\n0 0 1 rg 50 50 100 100 re f\nendstream',
  ];
  let source = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = source.length;
    source += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = source.length;
  source +=
    'xref\n0 6\n0000000000 65535 f \n' +
    offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('');
  source += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  await prepare(page, { mode: 'light', color: 'red' });
  await page.getByRole('button', { name: 'Maths', exact: false }).first().click();
  await page.getByRole('button', { name: /^QA Maths/ }).click();
  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'Study note.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(source),
  });
  let downloads = 0;
  page.on('download', () => downloads++);
  const note = page.getByRole('button', { name: /^Study note.pdf/ });
  await note.click();
  const viewer = page.getByRole('dialog', { name: 'Study note.pdf' });
  await expect(viewer.getByRole('img', { name: 'PDF page 1' })).toBeVisible();
  await viewer.getByRole('button', { name: 'Next PDF page' }).click();
  await expect(viewer.getByRole('img', { name: 'PDF page 2' })).toBeVisible();
  await viewer.getByLabel('PDF zoom').selectOption('150');
  expect(downloads).toBe(0);
  const downloaded = page.waitForEvent('download');
  await viewer.getByRole('button', { name: 'Download file' }).click();
  expect((await downloaded).suggestedFilename()).toBe('Study note.pdf');
  await viewer.getByRole('button', { name: 'Close viewer' }).click();
  await expect(note).toBeFocused();
});

test('a newly saved maths quiz starts immediately and accepts an answer', async ({ page }) => {
  await prepare(page, { mode: 'dark', color: 'red' });
  await page.getByRole('button', { name: 'Maths', exact: false }).first().click();
  await page.getByRole('button', { name: /^QA Maths/ }).click();
  await page.locator('.folder-nav').getByRole('button', { name: 'Tests', exact: true }).click();
  await page.getByRole('checkbox', { name: /Number practice/ }).check();
  await page.getByLabel('Choose questions').fill('1');
  await page.getByRole('button', { name: 'Create test', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Create test', exact: true }).click();
  const created = page
    .locator('.test-card')
    .filter({ has: page.getByRole('heading', { name: 'Number practice', exact: true }) });
  await created.getByRole('button', { name: 'Start test', exact: true }).click();
  await page.getByRole('radio', { name: /30$/ }).check();
  await expect(page.getByRole('radio', { name: /30$/ })).toBeChecked();
  await expect(page.getByText('Test paused', { exact: true })).toHaveCount(0);
});

test('phone layout handles 135% font scale without horizontal overflow', async ({ page }, info) => {
  await prepare(page, { surface: 'obsidian', accent: 'blue' }, 'paper', true, true);
  await page.addStyleTag({ content: 'html { font-size: 135% !important; }' });
  await review(page, info, 'home-large-font');
  await page.getByRole('button', { name: 'English', exact: false }).first().click();
  await page.getByRole('button', { name: 'Vocab', exact: true }).first().click();
  await page.getByRole('button', { name: /^Anto \/ Syno/ }).click();
  await review(page, info, 'vocab-large-font');
});

for (const width of [393, 320]) {
  test(`phone layout at ${width}px and 135% font avoids overflow across Practice, answer note, Quiz, Notes, and Settings`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await prepare(page, { surface: 'obsidian', accent: 'blue' }, 'paper', true, true);
    await page.evaluate(async () => {
      localStorage.setItem(
        'monty-last-ai-agent-v1',
        JSON.stringify({ agentLabel: 'Cloud Gemini', model: 'gemini-2.5-flash' }),
      );
      const brokenBank = {
        version: 1,
        id: 'qa-broken-bank',
        kind: 'general',
        questions: [
          {
            id: 'qa-broken-q1',
            number: 7,
            stem: 'A sum amounts to Rs 2,520.50 in two years at simple interest. What is the compound interest on the same sum with long bilingual explanatory stem text?',
            options: [
              { id: '0', label: 'A', text: '2,120.50 b) 2,520.50' },
              { id: '1', label: 'B', text: '2,322.50 d) 2,320.50' },
            ],
            answerId: '0',
            page: 7,
            origin: 'pdf',
            answerOrigin: 'pdf',
            explanation: 'Extracted directly from slide box. Open slide view if handwritten notes are attached.',
            sourceSolution: { text: 'See slide box 7 on PDF page 7.', pages: [7] },
            questionRegion: { page: 7, bounds: [0.02, 0.02, 0.48, 0.48] },
            solutionRegion: { page: 7, bounds: [0.02, 0.02, 0.48, 0.48] },
          },
          {
            id: 'qa-verified-q2',
            number: 8,
            stem: 'Verified question from the same deck',
            options: [
              { id: '0', label: 'A', text: '100' },
              { id: '1', label: 'B', text: '200' },
            ],
            answerId: '1',
            page: 8,
            origin: 'pdf',
            answerOrigin: 'pdf',
            answerVerified: true,
            explanation: 'Answer key says B.',
          },
        ],
        study: [],
        warnings: ['Slides 1–4: used offline box fallback (Gemini rate limited).'],
      };
      const open = (name: string) =>
        new Promise<IDBDatabase>((resolve, reject) => {
          const r = indexedDB.open(name, 1);
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
      const db = await open('vocabmaster');
      const state = await new Promise<any>((resolve, reject) => {
        const tx = db.transaction('state', 'readonly');
        const req = tx.objectStore('state').get('current');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      state.monty.attachments['qa-long-pdf'] = {
        id: 'qa-long-pdf',
        folderId: 'qa-maths',
        name: 'CONCEPT_PDF_Compound_Interest_Class_Notes_Super_Long_Filename_2026_Final_Edition',
        mime: 'application/pdf',
        kind: 'practice',
        createdAt: 2,
        size: 500,
        pinned: false,
        count: 2,
        status: 'review',
        error: 'Slides 1–4: used offline box fallback (Rate limit reached on shared agent).',
        bankId: 'qa-broken-bank',
      };
      state.monty.banks['qa-broken-bank'] = {
        id: 'qa-broken-bank',
        kind: 'general',
        count: 2,
        studyCount: 0,
      };
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('state', 'readwrite');
        tx.objectStore('state').put(state, 'current');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      const assets = await open('monty-assets');
      await new Promise<void>((resolve, reject) => {
        const tx = assets.transaction('files', 'readwrite');
        tx.objectStore('files').put(
          { bytes: new TextEncoder().encode(JSON.stringify(brokenBank)), mime: 'application/json' },
          'qa-broken-bank',
        );
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      assets.close();
    });

    await page.reload();
    await page.addStyleTag({ content: 'html { font-size: 135% !important; }' });

    // Header AI chip never shows fallback chain and has no popover.
    await expect(page.locator('.agent-model-popover')).toHaveCount(0);
    const chipText = await page.locator('.agent-model-chip').textContent();
    expect(chipText).toContain('gemini-2.5-fl');
    expect(chipText).not.toContain('→');

    await page.getByRole('button', { name: 'Maths', exact: false }).first().click();
    await page.getByRole('button', { name: /^QA Maths/ }).click();
    await page.locator('.folder-nav').getByRole('button', { name: 'Practice', exact: true }).click();
    await review(page, info, `practice-list-${width}-135`);

    // Open the migrated bank and verify split options + unverified answer note.
    await page
      .locator('.document-card')
      .filter({ hasText: 'CONCEPT_PDF_Compound_Interest' })
      .getByRole('button', { name: 'Practice', exact: true })
      .click();
    await expect(page.getByRole('radio', { name: /2,120\.50/ })).toBeVisible();
    await expect(page.getByRole('radio', { name: /2,520\.50/ })).toBeVisible();
    await expect(page.getByRole('radio', { name: /2,322\.50/ })).toBeVisible();
    await expect(page.getByRole('radio', { name: /2,320\.50/ })).toBeVisible();
    await page.getByRole('radio', { name: /2,520\.50/ }).click();
    await expect(page.locator('.answer-note')).toContainText("The answer isn't marked in this PDF.");
    await expect(page.locator('.mcq-options')).not.toContainText('Correct answer');
    await review(page, info, `practice-answer-note-${width}-135`);

    await page.locator('.folder-nav').getByRole('button', { name: 'Tests', exact: true }).click();
    await page.getByRole('checkbox', { name: /CONCEPT_PDF_Compound_Interest/ }).check();
    await expect(page.getByText(/excluded from scored tests/i)).toBeVisible();
    await review(page, info, `quiz-${width}-135`);

    await page.locator('.folder-nav').getByRole('button', { name: 'Notes', exact: true }).click();
    await review(page, info, `notes-${width}-135`);

    await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Menu', exact: true })
      .getByRole('button', { name: 'Settings', exact: true })
      .click();
    await review(page, info, `settings-${width}-135`);
  });
}

test('Settings AI providers dropdown search and extraction prompt sheet pass layout checks', async ({
  page,
}, info) => {
  await prepare(page, { surface: 'obsidian', accent: 'blue' }, 'paper', true, true);
  await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Menu', exact: true })
    .getByRole('button', { name: 'Settings', exact: true })
    .click();
  await page.getByRole('button', { name: 'Add API key', exact: true }).click();
  await page.getByRole('button', { name: 'Select AI provider', exact: true }).click();
  await page.getByLabel('Search AI providers').fill('grok');
  await expect(page.getByRole('option', { name: /SuperGrok/ })).toBeVisible();
  await page.getByRole('option', { name: /SuperGrok/ }).click();
  await review(page, info, 'settings-ai-providers');
});

test('imports a quiz file into the Quiz tab and starts it', async ({ page }) => {
  await prepare(page, { mode: 'dark', color: 'red' });
  await page.getByRole('button', { name: 'Maths', exact: false }).first().click();
  await page.getByRole('button', { name: /^QA Maths/ }).click();
  await page.locator('.folder-nav').getByRole('button', { name: 'Tests', exact: true }).click();
  await page.locator('input[type=file][accept*=".json"]').setInputFiles({
    name: 'imported grammar.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify([
        {
          question: 'Which word is a pronoun?',
          options: ['Table', 'She', 'Quickly', 'Blue'],
          answer: 'B',
        },
      ]),
    ),
  });
  const imported = page.locator('.test-card').filter({
    has: page.getByRole('heading', { name: 'imported grammar', exact: true }),
  });
  await expect(imported).toBeVisible();
  await expect(imported.getByText('1 questions', { exact: false })).toBeVisible();
  await imported.getByRole('button', { name: 'Start test', exact: true }).click();
  const setupDialog = page.getByRole('dialog');
  await expect(setupDialog.getByRole('radio', { name: /Test Mode/ })).toBeChecked();
  await setupDialog.getByRole('button', { name: 'Start test', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Which word is a pronoun?' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /She/ })).toBeVisible();
});

for (const width of [393, 320]) {
  test(`AI Agents Dashboard has zero overflow at ${width}px with 135% font scale`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await prepare(page, { surface: 'obsidian', accent: 'blue' }, 'paper');
    await page.addInitScript(() => {
      localStorage.setItem(
        'monty-ai-vault-v1',
        JSON.stringify({
          agents: [
            {
              id: 'gem-ui',
              providerId: 'gemini',
              label: 'Google Gemini Primary Long Name',
              apiKey: 'AIza-demo-key-123456',
              model: 'auto',
              enabled: true,
              retired: false,
              priority: 10,
              usage: {
                calls: 12,
                estInputTokens: 1000,
                estOutputTokens: 500,
                estCostUsd: 0.0025,
                lastUsedModel: 'gemini-2.5-flash',
              },
              lastTestOk: true,
              lastTestMessage: 'Verified · gemini-2.5-flash (412ms)',
            },
            {
              id: 'or-ui',
              providerId: 'openrouter',
              label: 'OpenRouter Free Pool',
              apiKey: 'sk-or-demo-123',
              model: 'nvidia/nemotron-3.5-super-vl:free',
              enabled: true,
              retired: true,
              priority: 20,
            },
          ],
          prefs: { timeoutSeconds: 45, retryOnce: true, retiredCloudProviders: [] },
        }),
      );
    });
    await page.reload();
    await page.addStyleTag({ content: 'html { font-size: 135% !important; }' });
    await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Menu', exact: true })
      .getByRole('button', { name: 'Settings', exact: true })
      .click();
    await page.getByRole('button', { name: /AI Agents/i }).first().click();
    await expect(page.getByRole('heading', { name: 'AI Agents Dashboard' })).toBeVisible();
    await review(page, info, `ai-dashboard-${width}-135`);
    await page.getByRole('button', { name: 'Add API key', exact: true }).click();
    await review(page, info, `ai-dashboard-form-${width}-135`);
  });
}

test('Practice HTML import shows Q&A image toggles, lightbox zoom, and supports Quiz Mode vs Test Mode', async ({
  page,
}, info) => {
  const sampleWebpBase64 =
    'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=';
  const html = `<!doctype html><html><body><script>
    const QUESTIONS = [
      {
        "id": 1,
        "topic": "Basic Profit & Loss",
        "question": "A shopkeeper bought 5 watches for ₹6000 and sold each at ₹1100. Find loss %.",
        "options": {"a": "8% loss", "b": "8.33% loss", "c": "7.5% loss", "d": "6.67% loss"},
        "correct": "b",
        "solution": "Total CP = 6000\\nTotal SP = 5500\\nLoss% = 8.33%",
        "q_img": "${sampleWebpBase64}",
        "a_img": "${sampleWebpBase64}"
      },
      {
        "id": 2,
        "topic": "Discount",
        "question": "Text-only question without images",
        "options": {"a": "10%", "b": "20%", "c": "25%", "d": "30%"},
        "correct": "c",
        "solution": "Direct text solution.",
        "q_img": "",
        "a_img": ""
      }
    ];
  </script></body></html>`;

  await prepare(page, { surface: 'obsidian', accent: 'blue' });
  await page.getByRole('button', { name: 'Maths', exact: false }).first().click();
  await page.getByRole('button', { name: /^QA Maths/ }).click();

  await page.locator('input[type=file][accept*=".html"]').setInputFiles({
    name: 'Profit_Loss_Parmar.html',
    mimeType: 'text/html',
    buffer: Buffer.from(html),
  });

  const card = page.locator('.document-card').filter({ hasText: 'Profit Loss Parmar' });
  await expect(card).toBeVisible();
  await expect(card.getByText('2 questions · ready')).toBeVisible();
  await card.getByRole('button', { name: 'Practice', exact: true }).click();

  await expect(page.getByText('Basic Profit & Loss')).toBeVisible();
  const qToggle = page.getByRole('button', { name: 'Show Question Image', exact: true });
  await expect(qToggle).toBeVisible();
  await qToggle.click();
  await expect(page.getByRole('button', { name: 'Hide Question Image', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Zoom Question 1 image/ }).click();
  await expect(page.getByRole('dialog', { name: 'Question 1 image' })).toBeVisible();
  await page.getByRole('button', { name: 'Close zoomed image' }).click();

  await page.getByRole('radio', { name: /8\.33% loss/ }).click();
  const aToggle = page.getByRole('button', { name: 'Show Answer Image', exact: true });
  await expect(aToggle).toBeVisible();
  await aToggle.click();
  await expect(page.getByRole('button', { name: 'Hide Answer Image', exact: true })).toBeVisible();
  await review(page, info, 'html-practice-qa-images');

  // Next question is text-only: no image toggles rendered
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Text-only question without images')).toBeVisible();
  await expect(page.getByRole('button', { name: /Show Question Image/ })).toHaveCount(0);

  // Create a Quiz Mode session from the imported HTML bank
  await page.locator('.folder-nav').getByRole('button', { name: 'Tests', exact: true }).click();
  await page.getByRole('checkbox', { name: /Profit Loss Parmar/ }).check();
  await page.getByLabel('Choose questions').fill('1 to 2');
  await page.getByRole('button', { name: 'Create test', exact: true }).click();
  const setup = page.getByRole('dialog');
  await setup.getByRole('radio', { name: /Quiz Mode/ }).click();
  await setup.getByRole('button', { name: 'Create quiz', exact: true }).click();

  const quizCard = page.locator('.test-card').filter({ hasText: 'Quiz Mode · Untimed' });
  await expect(quizCard).toBeVisible();
  await quizCard.getByRole('button', { name: 'Start quiz', exact: true }).click();
  await expect(page.getByText('Quiz Mode · Untimed · No score')).toBeVisible();
  await expect(page.getByRole('timer')).toHaveCount(0);
  await page.getByRole('radio', { name: /8\.33% loss/ }).click();
  await expect(page.locator('.answer-note')).toContainText('Correct');
  await review(page, info, 'quiz-mode-instant-reveal');
});

test('PDF upload opens Extraction Choice Sheet defaulting to Without AI with one Image/Text selector', async ({
  page,
}, info) => {
  await prepare(page, { surface: 'obsidian', accent: 'blue' });
  await page.getByRole('button', { name: 'Maths', exact: false }).first().click();
  await page.getByRole('button', { name: /^QA Maths/ }).click();

  await page.locator('input[type=file][accept*=".pdf"]').setInputFiles({
    name: 'Algebra_Practice.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n%fake'),
  });

  const sheet = page.getByRole('dialog', { name: 'PDF Extraction Options' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('radio', { name: /Without AI/ })).toBeChecked();
  // The old duplicate Q&A image checkbox must not exist.
  await expect(
    sheet.getByRole('switch', { name: /Extract Question and Answer images too/ }),
  ).toHaveCount(0);
  await sheet.getByRole('radio', { name: /With AI/ }).click();
  const imageExtract = sheet.getByRole('button', { name: /Image Extract/ });
  const textExtract = sheet.getByRole('button', { name: /Normal Text Extract/ });
  await expect(imageExtract).toBeVisible();
  await expect(textExtract).toBeVisible();
  await expect(imageExtract).toHaveClass(/selected/);
  await textExtract.click();
  await expect(textExtract).toHaveClass(/selected/);
  await expect(imageExtract).not.toHaveClass(/selected/);
  await sheet.getByRole('radio', { name: /Without AI/ }).click();
  await review(page, info, 'pdf-extraction-choice-sheet');
  await sheet.getByRole('button', { name: 'Cancel', exact: true }).click();
});

test('adds image flashcards and navigates the slide viewer', async ({ page }) => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
    'base64',
  );
  await prepare(page, { surface: 'obsidian', accent: 'blue' });
  await page.getByRole('button', { name: 'Maths', exact: false }).first().click();
  await page.getByRole('button', { name: /^QA Maths/ }).click();
  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await page.locator('input[type=file][accept="image/*"]').setInputFiles([
    { name: 'Card one.png', mimeType: 'image/png', buffer: png },
    { name: 'Card two.png', mimeType: 'image/png', buffer: png },
  ]);
  await page.getByRole('button', { name: 'Open Card one.png' }).click();
  const viewer = page.locator('dialog.flashcard-viewer');
  await expect(viewer.getByRole('img', { name: 'Card one.png' })).toBeVisible();
  await viewer.getByRole('button', { name: 'Zoom in' }).click();
  await viewer.getByRole('button', { name: 'Reset zoom to fit' }).click();
  await viewer.getByRole('button', { name: /Next/ }).click();
  await expect(viewer.getByRole('img', { name: 'Card two.png' })).toBeVisible();
  await viewer.getByRole('button', { name: /Previous/ }).click();
  await expect(viewer.getByRole('img', { name: 'Card one.png' })).toBeVisible();
  await viewer.getByRole('button', { name: 'Close flashcards' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'What shall we study?' })).toBeVisible();
  await page.getByRole('button', { name: 'Maths', exact: false }).first().click();
  await page.getByRole('button', { name: /^QA Maths/ }).click();
  await page.getByRole('button', { name: 'Notes', exact: true }).click();
  await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open Card one.png' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Card two.png' })).toBeVisible();
});
