import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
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
  writeToSaveTarget,
} from '../services/downloadManager';
import {
  readPdf,
  savePdf,
  saveState,
  readAttachment,
  saveAttachment,
  replaceState,
  restoreTimers,
} from './repository';

export type BackupProgress = { stage: string; percent: number; detail?: string };

const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function createBackup(
  state: State,
  onProgress?: (progress: BackupProgress) => void,
) {
  const files: Record<string, Uint8Array> = {};
  const safe = await restoreTimers(structuredClone(state));
  safe.settings.backendUrl = '';
  for (const test of safe.tests) if (test.draft?.clock) test.draft.clock.paused = true;
  for (const test of Object.values(safe.monty?.tests ?? {}))
    if (test.draft) test.draft.clock.paused = true;
  files[state.version === 2 ? 'monty.json' : 'vocabmaster.json'] = strToU8(JSON.stringify(safe));

  const assetIds = state.monty
    ? [
        ...new Set([
          ...Object.keys(state.monty.attachments),
          ...Object.keys(state.monty.banks),
          ...Object.keys(state.reading?.articles ?? {}),
        ]),
      ]
    : [];
  const totalItems = Math.max(1, state.documents.length + assetIds.length);
  let doneItems = 0;

  onProgress?.({
    stage: 'Collecting folders & files…',
    percent: 5,
    detail: `0 / ${state.documents.length + assetIds.length} files`,
  });

  for (const doc of state.documents) {
    try {
      files[`pdfs/${doc.id}.pdf`] = await readPdf(doc.id);
    } catch {
      if (!doc.hash.startsWith('legacy:'))
        throw new Error(
          `Original PDF missing for ${doc.name}; restore it before making a complete backup.`,
        );
    }
    doneItems++;
    onProgress?.({
      stage: `Reading ${doc.name}…`,
      percent: 5 + Math.round((doneItems / totalItems) * 60),
      detail: `${doneItems} / ${totalItems} files`,
    });
    await yieldFrame();
  }

  if (state.monty) {
    let total = Object.values(files).reduce((n, f) => n + f.length, 0);
    for (const id of assetIds) {
      const metaName = state.monty.attachments[id]?.name || state.reading?.articles[id]?.title || 'item';
      const file = await readAttachment(id);
      total += file.bytes.length;
      if (total > 195 * 1024 * 1024)
        throw new Error('This complete backup exceeds 195 MB. Your online files remain saved.');
      files['files/' + id] = file.bytes;
      doneItems++;
      onProgress?.({
        stage: `Packing ${metaName}…`,
        percent: 5 + Math.round((doneItems / totalItems) * 60),
        detail: `${doneItems} / ${totalItems} · ${formatBytes(total)}`,
      });
      await yieldFrame();
    }
  }

  onProgress?.({
    stage: 'Building archive…',
    percent: 70,
    detail: 'Preserving subjects, folders & bookmarks',
  });
  await yieldFrame();
  return zipSync(files, { level: 0 });
}

export async function exportBackup(state: State): Promise<boolean> {
  const fileName = `Monty-${new Date().toISOString().slice(0, 10)}.zip`;
  const target = await openSavePicker(fileName, 'application/zip');
  if (target === 'cancelled') return false;

  const transfer = beginTransfer('export', fileName);
  try {
    const zip = await createBackup(state, (p) => {
      transfer.update(p.stage, p.percent, p.detail);
    });
    transfer.update('Saving to device…', 75, formatBytes(zip.length));
    const savedName = await writeToSaveTarget(
      target,
      zip,
      fileName,
      'application/zip',
      (written, total) => {
        const pct = 75 + Math.round((written / Math.max(1, total)) * 25);
        transfer.update('Saving to device…', pct, `${formatBytes(written)} / ${formatBytes(total)}`);
      },
    );
    transfer.finish('Backup saved', `${savedName} · ${formatBytes(zip.length)}`);
    return true;
  } catch (error) {
    await abortSaveTarget(target);
    transfer.fail(error instanceof Error ? error.message : 'Export failed.');
    throw error;
  }
}

export async function importBackup(
  file: File,
  onProgress?: (progress: BackupProgress) => void,
): Promise<State> {
  if (file.size > 200 * 1024 * 1024) throw new Error('Backup is larger than 200 MB.');
  onProgress?.({ stage: 'Reading backup archive…', percent: 5, detail: formatBytes(file.size) });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.json$/i.test(file.name)) {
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
  onProgress?.({ stage: 'Unpacking folders & files…', percent: 12 });
  await yieldFrame();
  const files = unzipSync(bytes, {
    filter: (file) =>
      file.originalSize < 200 * 1024 * 1024 &&
      (['vocabmaster.json', 'monty.json'].includes(file.name) ||
        /^pdfs\/[A-Za-z0-9_-]+\.pdf$/i.test(file.name) ||
        /^files\/[A-Za-z0-9_-]{1,100}$/.test(file.name)),
  });
  const manifest = files['monty.json'] ?? files['vocabmaster.json'];
  if (!manifest) throw new Error('This is not a Monty or VocabMaster backup.');
  const state = upgradeState(stateSchema.parse(JSON.parse(strFromU8(manifest))) as State);
  if (Object.values(files).reduce((n, f) => n + f.length, 0) > 250 * 1024 * 1024)
    throw new Error('Unpacked backup is too large.');

  const assetIds = state.monty
    ? [
        ...new Set([
          ...Object.keys(state.monty.attachments),
          ...Object.keys(state.monty.banks),
          ...Object.keys(state.reading?.articles ?? {}),
        ]),
      ]
    : [];
  const totalRestore = Math.max(1, state.documents.length + assetIds.length);
  let restoredCount = 0;

  for (const doc of state.documents) {
    if (!files[`pdfs/${doc.id}.pdf`] && !doc.hash.startsWith('legacy:'))
      throw new Error(`Backup is missing the PDF for ${doc.name}.`);
    if (files[`pdfs/${doc.id}.pdf`]) await savePdf(doc.id, files[`pdfs/${doc.id}.pdf`]);
    restoredCount++;
    onProgress?.({
      stage: `Restoring ${doc.name}…`,
      percent: 15 + Math.round((restoredCount / totalRestore) * 70),
      detail: `${restoredCount} / ${totalRestore} files`,
    });
  }
  if (state.monty)
    for (const id of assetIds) {
      const entry = files['files/' + id];
      if (!entry) throw new Error('Backup is missing an attachment or question bank.');
      await saveAttachment(
        id,
        entry,
        state.monty.banks[id] || state.reading?.articles[id]
          ? 'application/json'
          : (state.monty.attachments[id]?.mime ?? 'application/octet-stream'),
      );
      restoredCount++;
      onProgress?.({
        stage: `Restoring ${state.monty.attachments[id]?.name || 'study data'}…`,
        percent: 15 + Math.round((restoredCount / totalRestore) * 70),
        detail: `${restoredCount} / ${totalRestore} files`,
      });
    }
  onProgress?.({ stage: 'Applying folders, notes & tests…', percent: 92 });
  state.settings.backendUrl = '';
  await replaceState(state);
  onProgress?.({ stage: 'Backup restored', percent: 100 });
  return state;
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
