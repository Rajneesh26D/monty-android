import { Zip, ZipPassThrough, Unzip, UnzipInflate, strToU8, strFromU8 } from 'fflate';
import { upgradeState } from '../../shared/migrate';
import { stateSchema } from '../../shared/state-schema';
import { type State, type Entry, emptyState, uid } from '../../shared/types';
import { blankEntry, mergeEntries, normalize } from '../core/vocabulary';
import { splitMeaning } from '../pdf/parser';
import {
  abortSaveTarget,
  beginTransfer,
  formatBytes,
  openSavePicker,
  openSaveStream,
} from '../services/downloadManager';
import {
  readPdf,
  savePdf,
  readAttachment,
  saveAttachment,
  replaceState,
  restoreTimers,
  readStoredState,
} from './repository';

export type BackupProgress = { stage: string; percent: number; detail?: string };

const MANIFEST_NAMES = new Set(['monty.json', 'vocabmaster.json']);
const PDF_ENTRY = /^pdfs\/([A-Za-z0-9_-]+)\.pdf$/i;
const FILE_ENTRY = /^files\/([A-Za-z0-9_-]{1,100})$/;
const ZIP_CHUNK = 4 * 1024 * 1024;
const READ_CHUNK = 2 * 1024 * 1024;

const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export interface BackupSink {
  write(chunk: Uint8Array): Promise<void>;
  readonly bytesWritten: number;
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

function assetIdsFor(state: State): string[] {
  if (!state.monty) return [];
  return [
    ...new Set([
      ...Object.keys(state.monty.attachments),
      ...Object.keys(state.monty.banks),
      ...Object.keys(state.reading?.articles ?? {}),
    ]),
  ];
}

function attachmentMime(state: State, id: string): string {
  return state.monty?.banks[id] || state.reading?.articles[id]
    ? 'application/json'
    : (state.monty?.attachments[id]?.mime ?? 'application/octet-stream');
}

/** Assemble the archive one entry at a time, writing each chunk straight to the sink. */
export async function writeBackupArchive(
  state: State,
  sink: BackupSink,
  onProgress?: (progress: BackupProgress) => void,
): Promise<void> {
  const safe = await restoreTimers(structuredClone(state));
  safe.settings.backendUrl = '';
  for (const test of safe.tests) if (test.draft?.clock) test.draft.clock.paused = true;
  for (const test of Object.values(safe.monty?.tests ?? {}))
    if (test.draft) test.draft.clock.paused = true;
  const manifestName = state.version === 2 ? 'monty.json' : 'vocabmaster.json';
  const manifest = strToU8(JSON.stringify(safe));

  const assetIds = assetIdsFor(state);
  const totalItems = Math.max(1, state.documents.length + assetIds.length);
  let doneItems = 0;

  let pending: Uint8Array[] = [];
  let failure: Error | null = null;
  let finalized = false;
  const zip = new Zip((error, chunk, final) => {
    if (error) {
      failure = error;
      return;
    }
    if (chunk?.length) pending.push(chunk);
    if (final) finalized = true;
  });

  const drain = async () => {
    while (pending.length) {
      const chunk = pending.shift()!;
      await sink.write(chunk);
    }
    if (failure) throw failure;
  };

  const addEntry = async (name: string, bytes: Uint8Array) => {
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    if (!bytes.length) entry.push(bytes, true);
    else {
      for (let offset = 0; offset < bytes.length; offset += ZIP_CHUNK) {
        const end = Math.min(bytes.length, offset + ZIP_CHUNK);
        entry.push(bytes.subarray(offset, end), end >= bytes.length);
        await drain();
      }
    }
    await drain();
  };

  const report = (stage: string) => {
    onProgress?.({
      stage,
      percent: 5 + Math.round((doneItems / totalItems) * 85),
      detail: `${doneItems} / ${totalItems} files · ${formatBytes(sink.bytesWritten)}`,
    });
  };

  onProgress?.({
    stage: 'Collecting folders & files…',
    percent: 5,
    detail: `0 / ${totalItems} files`,
  });

  // The manifest goes first so a streaming restore knows every expected file before it arrives.
  await addEntry(manifestName, manifest);
  await yieldFrame();

  for (const doc of state.documents) {
    let bytes: Uint8Array | null = null;
    try {
      bytes = await readPdf(doc.id);
    } catch {
      if (!doc.hash.startsWith('legacy:'))
        throw new Error(
          `Original PDF missing for ${doc.name}; restore it before making a complete backup.`,
        );
    }
    if (bytes) await addEntry(`pdfs/${doc.id}.pdf`, bytes);
    doneItems++;
    report(`Packing ${doc.name}…`);
    await yieldFrame();
  }

  for (const id of assetIds) {
    const metaName =
      state.monty?.attachments[id]?.name || state.reading?.articles[id]?.title || 'item';
    const file = await readAttachment(id);
    await addEntry('files/' + id, file.bytes);
    doneItems++;
    report(`Packing ${metaName}…`);
    await yieldFrame();
  }

  onProgress?.({
    stage: 'Finalising archive…',
    percent: 95,
    detail: 'Preserving subjects, folders & bookmarks',
  });
  zip.end();
  await drain();
  for (let attempt = 0; attempt < 20 && !finalized; attempt++) {
    await yieldFrame();
    await drain();
  }
  if (!finalized) throw new Error('Could not finish the backup archive.');
  onProgress?.({
    stage: 'Archive ready',
    percent: 96,
    detail: formatBytes(sink.bytesWritten),
  });
}

export async function createBackup(
  state: State,
  onProgress?: (progress: BackupProgress) => void,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let bytesWritten = 0;
  await writeBackupArchive(
    state,
    {
      get bytesWritten() {
        return bytesWritten;
      },
      async write(chunk) {
        chunks.push(chunk);
        bytesWritten += chunk.length;
      },
    },
    onProgress,
  );
  return concatChunks(chunks);
}

export async function exportBackup(state: State): Promise<boolean> {
  const fileName = `Monty-${new Date().toISOString().slice(0, 10)}.zip`;
  const target = await openSavePicker(fileName, 'application/zip');
  if (target === 'cancelled') return false;

  const transfer = beginTransfer('export', fileName);
  let stream: Awaited<ReturnType<typeof openSaveStream>> | null = null;
  try {
    stream = await openSaveStream(target, fileName, 'application/zip');
    await writeBackupArchive(state, stream, (progress) => {
      transfer.update(progress.stage, progress.percent, progress.detail);
    });
    transfer.update('Saving to device…', 99, formatBytes(stream.bytesWritten));
    const savedName = await stream.close();
    transfer.finish('Backup saved', `${savedName} · ${formatBytes(stream.bytesWritten)}`);
    return true;
  } catch (error) {
    await stream?.abort().catch(() => {});
    await abortSaveTarget(target);
    transfer.fail(error instanceof Error ? error.message : 'Export failed.');
    throw error;
  }
}

export async function importBackup(
  file: File,
  onProgress?: (progress: BackupProgress) => void,
): Promise<State> {
  onProgress?.({ stage: 'Reading backup archive…', percent: 5, detail: formatBytes(file.size) });

  if (/\.json$/i.test(file.name)) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const value = JSON.parse(strFromU8(bytes));
    const state = upgradeState(
      value?.version === 1 || value?.version === 2
        ? (stateSchema.parse(value) as State)
        : importLegacy(value),
    );
    state.settings.backendUrl = '';
    await replaceState(state);
    onProgress?.({ stage: 'Library restored', percent: 100 });
    return state;
  }

  const savedPdfs = new Set<string>();
  const savedFiles = new Set<string>();
  let manifestBytes: Uint8Array | null = null;
  let state: State | null = null;
  let failure: Error | null = null;
  let processedBytes = 0;
  let pendingWork: Promise<void>[] = [];
  const pendingAssets: { id: string; bytes: Uint8Array }[] = [];

  // A failed restore must not delete files the current library already owned.
  const existingPdfs = new Set<string>();
  const existingFiles = new Set<string>();
  try {
    const previous = await readStoredState();
    if (previous) {
      for (const doc of previous.documents) existingPdfs.add(doc.id);
      for (const id of assetIdsFor(previous)) existingFiles.add(id);
    }
  } catch {
    // No readable current state; every file written by this restore is new.
  }

  const processPendingAssets = async () => {
    if (!state || !pendingAssets.length) return;
    const batch = pendingAssets.splice(0, pendingAssets.length);
    for (const item of batch) {
      await saveAttachment(item.id, item.bytes, attachmentMime(state, item.id));
      savedFiles.add(item.id);
    }
  };

  const flush = async () => {
    while (pendingWork.length || (state && pendingAssets.length)) {
      const work = pendingWork.splice(0, pendingWork.length);
      if (work.length) await Promise.all(work);
      await processPendingAssets();
    }
    if (failure) throw failure;
  };

  const handleEntry = async (name: string, bytes: Uint8Array) => {
    if (MANIFEST_NAMES.has(name)) {
      if (!manifestBytes) {
        manifestBytes = bytes;
        state = upgradeState(stateSchema.parse(JSON.parse(strFromU8(bytes))) as State);
      }
      return;
    }
    const pdf = PDF_ENTRY.exec(name);
    if (pdf) {
      await savePdf(pdf[1], bytes);
      savedPdfs.add(pdf[1]);
      return;
    }
    const asset = FILE_ENTRY.exec(name);
    if (asset) {
      if (!state) pendingAssets.push({ id: asset[1], bytes });
      else {
        await saveAttachment(asset[1], bytes, attachmentMime(state, asset[1]));
        savedFiles.add(asset[1]);
      }
    }
  };

  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.onfile = (entry) => {
    const keep =
      MANIFEST_NAMES.has(entry.name) || PDF_ENTRY.test(entry.name) || FILE_ENTRY.test(entry.name);
    const record: { name: string; chunks: Uint8Array[] } = { name: entry.name, chunks: [] };
    entry.ondata = (error, chunk, final) => {
      if (error) {
        failure = error;
        return;
      }
      if (!keep) return;
      if (chunk?.length) record.chunks.push(chunk);
      if (final) {
        pendingWork.push(
          (async () => {
            await handleEntry(record.name, concatChunks(record.chunks));
            const done = savedPdfs.size + savedFiles.size;
            onProgress?.({
              stage: `Restoring ${record.name.replace(/^.*\//, '')}…`,
              percent: Math.min(
                92,
                10 + Math.round((processedBytes / Math.max(1, file.size)) * 55) + Math.min(done, 20),
              ),
              detail: `${done} files · ${formatBytes(processedBytes)}`,
            });
          })(),
        );
      }
    };
    entry.start();
  };

  const cleanup = async () => {
    if (!savedPdfs.size && !savedFiles.size) return;
    try {
      const repo = await import('./repository');
      const jobs: Promise<unknown>[] = [];
      for (const id of savedPdfs) {
        if (existingPdfs.has(id)) continue;
        const job = repo.removePdf?.(id);
        if (job) jobs.push(job.catch(() => {}));
      }
      for (const id of savedFiles) {
        if (existingFiles.has(id)) continue;
        const job = repo.removeAttachment?.(id);
        if (job) jobs.push(job.catch(() => {}));
      }
      await Promise.all(jobs);
    } catch {
      // Best effort: the original error is more useful than cleanup noise.
    }
  };

  try {
    onProgress?.({ stage: 'Unpacking folders & files…', percent: 10 });
    await yieldFrame();

    const canSlice = typeof (file as File & { slice?: unknown }).slice === 'function';
    if (canSlice) {
      for (let offset = 0; offset < file.size; offset += READ_CHUNK) {
        const end = Math.min(file.size, offset + READ_CHUNK);
        const buffer = await file.slice(offset, end).arrayBuffer();
        const chunk = new Uint8Array(buffer);
        if (!chunk.length) break;
        processedBytes += chunk.length;
        unzip.push(chunk, false);
        await flush();
        onProgress?.({
          stage: 'Unpacking folders & files…',
          percent: Math.min(92, 10 + Math.round((processedBytes / Math.max(1, file.size)) * 70)),
          detail: `${formatBytes(processedBytes)} / ${formatBytes(file.size)}`,
        });
        await yieldFrame();
      }
      unzip.push(new Uint8Array(0), true);
      await flush();
    } else {
      const bytes = new Uint8Array(await file.arrayBuffer());
      processedBytes = bytes.length;
      unzip.push(bytes, true);
      await flush();
    }

    if (!manifestBytes || !state)
      throw new Error('This is not a Monty or VocabMaster backup.');
    const restoredState: State = state;
    await processPendingAssets();
    await flush();

    const assetIds = assetIdsFor(restoredState);
    for (const doc of restoredState.documents) {
      if (!doc.hash.startsWith('legacy:') && !savedPdfs.has(doc.id))
        throw new Error(`Backup is missing the PDF for ${doc.name}.`);
    }
    for (const id of assetIds)
      if (!savedFiles.has(id)) throw new Error('Backup is missing an attachment or question bank.');

    onProgress?.({ stage: 'Applying folders, notes & tests…', percent: 95 });
    restoredState.settings.backendUrl = '';
    await replaceState(restoredState);
    onProgress?.({ stage: 'Backup restored', percent: 100 });
    return restoredState;
  } catch (error) {
    await cleanup();
    throw error;
  }
}
export function importLegacy(raw: any): State {
  if (!Array.isArray(raw?.pdfs))
    throw new Error('Expected a VocabMaster backup or the old vm2 JSON export.');
  let state = emptyState();
  for (const pdf of raw.pdfs) {
    if (!Array.isArray(pdf.words)) continue;
    const documentId = uid();
    const marked: Entry[] = [];
    const incoming = pdf.words
      .filter((w: any) => typeof w.w === 'string' && w.w.trim())
      .map((w: any) => {
        const e = blankEntry(w.w);
        Object.assign(e, splitMeaning(String(w.m || '')));
        e.mnemonic = String(w.mn || '');
        e.example = String(w.eg || '');
        e.synonyms = (Array.isArray(w.syn) ? w.syn : []).map((term: any) => ({
          term: String(term),
          explanation: '',
        }));
        e.antonyms = (Array.isArray(w.ant) ? w.ant : []).map((term: any) => ({
          term: String(term),
          explanation: '',
        }));
        e.sources = [{ documentId, page: 1 }];
        if (raw.bm?.[w.id]) marked.push(e);
        return e;
      });
    const merged = mergeEntries(state, incoming);
    state = merged.state;
    for (const entry of marked) {
      const match = Object.values(state.entries).find(
        (e) =>
          normalize(e.word) === normalize(entry.word) &&
          normalize(e.meaningEn) === normalize(entry.meaningEn),
      );
      if (match && !state.bookmarks.includes(match.id)) state.bookmarks.push(match.id);
    }
    state.documents.push({
      id: documentId,
      name: String(pdf.name || 'Imported list'),
      hash: `legacy:${documentId}`,
      createdAt: Date.now(),
      entryIds: merged.ids,
      status: 'pending',
      pendingPages: [],
      error: 'Original PDF was not saved by the old app. Reimport it to restore source pages.',
    });
  }
  return state;
}
