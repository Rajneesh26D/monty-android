import { afterEach, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { emptyState, uid, type State } from '../shared/types';
import { upgradeState } from '../shared/migrate';

const mem = vi.hoisted(() => ({
  pdfs: new Map<string, Uint8Array>(),
  files: new Map<string, { bytes: Uint8Array; mime: string }>(),
  replaced: null as unknown,
  storedState: null as unknown,
  removedPdfs: [] as string[],
  removedFiles: [] as string[],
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
  readStoredState: vi.fn(async () => mem.storedState),
  restoreTimers: async (s: unknown) => s,
  removePdf: vi.fn(async (id: string) => {
    mem.removedPdfs.push(id);
    mem.pdfs.delete(id);
  }),
  removeAttachment: vi.fn(async (id: string) => {
    mem.removedFiles.push(id);
    mem.files.delete(id);
  }),
}));

import { createBackup, importBackup, writeBackupArchive } from '../src/storage/backup';

afterEach(() => {
  mem.pdfs.clear();
  mem.files.clear();
  mem.replaced = null;
  mem.storedState = null;
  mem.removedPdfs.length = 0;
  mem.removedFiles.length = 0;
});

function fileFrom(zip: Uint8Array, name = 'Monty.zip') {
  return {
    name,
    size: zip.length,
    arrayBuffer: async () => zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength),
  } as unknown as File;
}

function chunkedFile(zip: Uint8Array, reportedSize: number, name = 'Monty.zip') {
  return {
    name,
    size: reportedSize,
    arrayBuffer: async () => zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength),
    slice(start: number, end: number) {
      const from = Math.min(start, zip.length);
      const to = Math.min(end, zip.length);
      const part = zip.subarray(from, to);
      return {
        arrayBuffer: async () =>
          part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength),
      };
    },
  } as unknown as File;
}

function stateWithDocument() {
  const state = upgradeState(emptyState());
  const id = uid();
  state.documents.push({
    id,
    name: 'Large notes',
    hash: 'sha256:test',
    createdAt: 1,
    entryIds: [],
    status: 'ready',
    pendingPages: [],
  });
  return { state, id };
}

describe('streaming backup archive', () => {
  it('restores chunked input even when the file reports more than the old 200 MB limit', async () => {
    const { state, id } = stateWithDocument();
    const pdf = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
    mem.pdfs.set(id, pdf);

    const zip = await createBackup(state);
    mem.pdfs.clear();

    const restored = await importBackup(chunkedFile(zip, 300 * 1024 * 1024));

    expect(restored.documents.map((doc) => doc.id)).toContain(id);
    expect(mem.pdfs.get(id)).toEqual(pdf);
    expect(mem.replaced).toBeTruthy();
  });

  it('exports an attachment past the old 195 MB limit without buffering the whole archive', async () => {
    const state: State = upgradeState(emptyState());
    const attachmentId = uid();
    state.monty!.attachments[attachmentId] = {
      id: attachmentId,
      folderId: null,
      name: 'large-scan.pdf',
      mime: 'application/pdf',
      size: 196 * 1024 * 1024,
      pinned: false,
      kind: 'note',
      createdAt: 1,
      count: 0,
      status: 'saved',
    };
    mem.files.set(attachmentId, {
      bytes: new Uint8Array(196 * 1024 * 1024),
      mime: 'application/pdf',
    });

    const sink = {
      bytesWritten: 0,
      async write(chunk: Uint8Array) {
        this.bytesWritten += chunk.length;
      },
    };
    await writeBackupArchive(state, sink);

    expect(sink.bytesWritten).toBeGreaterThan(195 * 1024 * 1024);
  }, 120000);

  it('removes partially restored files when the archive is incomplete', async () => {
    const state = upgradeState(emptyState());
    const savedId = uid();
    const missingId = uid();
    for (const id of [savedId, missingId]) {
      state.documents.push({
        id,
        name: id,
        hash: 'sha256:test',
        createdAt: 1,
        entryIds: [],
        status: 'ready',
        pendingPages: [],
      });
    }
    const zip = zipSync(
      {
        'monty.json': strToU8(JSON.stringify(state)),
        [`pdfs/${savedId}.pdf`]: new Uint8Array([37, 80, 68, 70]),
      },
      { level: 0 },
    );

    await expect(importBackup(fileFrom(zip))).rejects.toThrow(/missing the PDF/);
    expect(mem.removedPdfs).toContain(savedId);
    expect(mem.replaced).toBeNull();
  });

  it('keeps files the current library already owned when a restore fails', async () => {
    const current = upgradeState(emptyState());
    const keptId = uid();
    const missingId = uid();
    for (const id of [keptId, missingId]) {
      current.documents.push({
        id,
        name: id,
        hash: 'sha256:test',
        createdAt: 1,
        entryIds: [],
        status: 'ready',
        pendingPages: [],
      });
    }
    mem.storedState = current;
    mem.pdfs.set(keptId, new Uint8Array([1, 2, 3]));

    const zip = zipSync(
      {
        'monty.json': strToU8(JSON.stringify(current)),
        [`pdfs/${keptId}.pdf`]: new Uint8Array([37, 80, 68, 70]),
      },
      { level: 0 },
    );

    await expect(importBackup(fileFrom(zip))).rejects.toThrow(/missing the PDF/);
    expect(mem.removedPdfs).not.toContain(keptId);
    expect(mem.pdfs.has(keptId)).toBe(true);
    expect(mem.replaced).toBeNull();
  });
});
