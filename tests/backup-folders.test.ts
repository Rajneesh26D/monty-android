import { expect, it, vi } from 'vitest';
import { emptyState, uid } from '../shared/types';
import { upgradeState } from '../shared/migrate';

const mem = vi.hoisted(() => ({
  pdfs: new Map<string, Uint8Array>(),
  files: new Map<string, { bytes: Uint8Array; mime: string }>(),
  replaced: null as unknown,
}));

vi.mock('../src/storage/repository', () => ({
  savePdf: vi.fn(async (id: string, bytes: Uint8Array) => {
    mem.pdfs.set(id, new Uint8Array(bytes));
  }),
  readPdf: vi.fn(async (id: string) => {
    const found = mem.pdfs.get(id);
    if (!found) throw new Error('missing pdf ' + id);
    return found;
  }),
  saveAttachment: vi.fn(async (id: string, bytes: Uint8Array, mime: string) => {
    mem.files.set(id, { bytes: new Uint8Array(bytes), mime });
  }),
  readAttachment: vi.fn(async (id: string) => {
    const found = mem.files.get(id);
    if (!found) throw new Error('missing file ' + id);
    return found;
  }),
  replaceState: vi.fn(async (state: unknown) => {
    mem.replaced = state;
  }),
  restoreTimers: async (s: unknown) => s,
}));

import { createBackup, importBackup } from '../src/storage/backup';

it('exports and restores subjects, custom folders, notes, practice PDFs, and banks with progress', async () => {
  const s = upgradeState(emptyState());
  const grammarFolderId = uid();
  const noteId = uid();
  const practiceId = uid();
  const bankId = uid();

  s.monty!.folders[grammarFolderId] = {
    id: grammarFolderId,
    parentId: null,
    area: 'grammar',
    name: 'Pronouns & Modifiers',
    pinned: true,
    profile: 'auto',
    createdAt: 100,
  };
  s.monty!.attachments[noteId] = {
    id: noteId,
    folderId: grammarFolderId,
    name: 'pronoun-notes.pdf',
    mime: 'application/pdf',
    size: 9,
    pinned: true,
    kind: 'note',
    createdAt: 101,
    count: 0,
    status: 'saved',
  };
  s.monty!.attachments[practiceId] = {
    id: practiceId,
    folderId: grammarFolderId,
    name: 'pronoun-drill.pdf',
    mime: 'application/pdf',
    size: 11,
    pinned: false,
    kind: 'practice',
    createdAt: 102,
    bankId,
    count: 1,
    status: 'ready',
  };
  s.monty!.banks[bankId] = {
    id: bankId,
    kind: 'general',
    count: 1,
    studyCount: 0,
  };

  mem.files.set(noteId, { bytes: new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52]), mime: 'application/pdf' });
  mem.files.set(practiceId, { bytes: new Uint8Array([37, 80, 68, 70, 45, 49, 46, 53]), mime: 'application/pdf' });
  mem.files.set(bankId, {
    bytes: new TextEncoder().encode(JSON.stringify({ version: 1, id: bankId, kind: 'general', questions: [], study: [], warnings: [] })),
    mime: 'application/json',
  });

  const exportSteps: number[] = [];
  const zip = await createBackup(s, (p) => exportSteps.push(p.percent));
  expect(exportSteps.length).toBeGreaterThan(2);

  mem.pdfs.clear();
  mem.files.clear();

  const restoreSteps: number[] = [];
  const restored = await importBackup(
    {
      name: 'Monty-test.zip',
      size: zip.length,
      arrayBuffer: async () => zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength),
    } as File,
    (p) => restoreSteps.push(p.percent),
  );

  expect(restoreSteps[restoreSteps.length - 1]).toBe(100);
  expect(restored.monty!.folders[grammarFolderId]?.name).toBe('Pronouns & Modifiers');
  expect(restored.monty!.folders[grammarFolderId]?.area).toBe('grammar');
  expect(restored.monty!.attachments[noteId]?.folderId).toBe(grammarFolderId);
  expect(restored.monty!.attachments[practiceId]?.bankId).toBe(bankId);
  expect(mem.files.get(noteId)?.mime).toBe('application/pdf');
  expect(mem.files.get(practiceId)?.mime).toBe('application/pdf');
  expect(mem.files.get(bankId)?.mime).toBe('application/json');
});
