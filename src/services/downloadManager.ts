import { Capacitor, registerPlugin } from '@capacitor/core';

export type TransferKind = 'export' | 'restore' | 'download';

export type TransferProgress = {
  id: string;
  kind: TransferKind;
  title: string;
  stage: string;
  percent: number;
  detail?: string;
  done?: boolean;
  error?: string;
};

type SaveLocationPlugin = {
  pickSaveLocation(options: {
    name: string;
    mime: string;
  }): Promise<{ cancelled: boolean; session?: string; displayName?: string }>;
  writeSaveChunk(options: { session: string; data: string }): Promise<{ written: number }>;
  finishSave(options: { session: string }): Promise<{ saved: boolean; bytes: number; displayName?: string }>;
  cancelSave(options: { session: string }): Promise<void>;
};

const nativeSaver = registerPlugin<SaveLocationPlugin>('FileViewer');

export type SaveTarget =
  | { kind: 'android-session'; session: string; displayName: string }
  | { kind: 'web-writable'; handle: FileSystemFileHandle; displayName: string }
  | { kind: 'browser-anchor'; displayName: string };

type FileSystemFileHandle = {
  name?: string;
  createWritable(): Promise<{
    write(data: Blob | Uint8Array): Promise<void>;
    close(): Promise<void>;
    abort?(): Promise<void>;
  }>;
};

const transfers = new Map<string, TransferProgress>();
const listeners = new Set<() => void>();
let transferSeq = 0;

function emit() {
  for (const listener of listeners) listener();
}

export function getTransfers(): TransferProgress[] {
  return [...transfers.values()];
}

export function subscribeTransfers(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissTransfer(id: string) {
  if (transfers.delete(id)) emit();
}

export function beginTransfer(kind: TransferKind, title: string) {
  const id = `tr-${++transferSeq}-${Date.now()}`;
  transfers.set(id, { id, kind, title, stage: 'Preparing…', percent: 0 });
  emit();

  return {
    id,
    update(stage: string, percent: number, detail?: string) {
      const current = transfers.get(id);
      if (!current || current.done) return;
      transfers.set(id, {
        ...current,
        stage,
        percent: percent < 0 ? -1 : Math.min(100, Math.max(0, Math.round(percent))),
        detail,
      });
      emit();
    },
    finish(stage = 'Saved', detail?: string) {
      const current = transfers.get(id);
      if (!current) return;
      transfers.set(id, { ...current, stage, detail, percent: 100, done: true, error: undefined });
      emit();
      setTimeout(() => dismissTransfer(id), 4500);
    },
    fail(error: string) {
      const current = transfers.get(id);
      if (!current) return;
      transfers.set(id, { ...current, stage: 'Failed', error, done: true });
      emit();
      setTimeout(() => dismissTransfer(id), 7500);
    },
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function toBase64Chunk(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 16384) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  }
  return btoa(binary);
}

/**
 * Prompt the user to choose where to store a file BEFORE running heavy export/download work.
 * On Android native this opens system ACTION_CREATE_DOCUMENT; on Chromium desktop it uses
 * showSaveFilePicker when allowed, otherwise falls back cleanly to browser download.
 */
export async function openSavePicker(
  name: string,
  mime: string,
): Promise<SaveTarget | 'cancelled'> {
  if (Capacitor.isNativePlatform()) {
    const picked = await nativeSaver.pickSaveLocation({ name, mime });
    if (picked.cancelled || !picked.session) return 'cancelled';
    return {
      kind: 'android-session',
      session: picked.session,
      displayName: picked.displayName || name,
    };
  }

  const win = typeof window !== 'undefined'
    ? (window as Window & {
        showSaveFilePicker?: (opts?: unknown) => Promise<FileSystemFileHandle>;
      })
    : undefined;

  if (win?.showSaveFilePicker && !navigator.webdriver) {
    try {
      const extMatch = /\.([a-z0-9]+)$/i.exec(name);
      const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : undefined;
      const types =
        ext && mime
          ? [
              {
                description: ext === '.zip' ? 'Monty backup archive' : 'Study file',
                accept: { [mime]: [ext] },
              },
            ]
          : undefined;
      const handle = await win.showSaveFilePicker({
        suggestedName: name,
        ...(types ? { types } : {}),
      });
      return { kind: 'web-writable', handle, displayName: handle.name || name };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
      // Fall back to regular anchor download in restricted/headless contexts.
    }
  }

  return { kind: 'browser-anchor', displayName: name };
}

/** Cancel a previously opened native save session if export/download fails before writing. */
export async function abortSaveTarget(target: SaveTarget) {
  if (target.kind === 'android-session') {
    await nativeSaver.cancelSave({ session: target.session }).catch(() => {});
  }
}

/** Stream bytes in chunks to a chosen SaveTarget with real byte progress callbacks. */
export async function writeToSaveTarget(
  target: SaveTarget,
  bytes: Uint8Array,
  name: string,
  type: string,
  onProgress?: (written: number, total: number) => void,
): Promise<string> {
  const total = bytes.length;
  onProgress?.(0, total);

  if (target.kind === 'android-session') {
    const chunkSize = 262144; // 256 KB per bridge call avoids large base64 strings
    let written = 0;
    try {
      for (let offset = 0; offset < total; offset += chunkSize) {
        const chunk = bytes.subarray(offset, Math.min(total, offset + chunkSize));
        const res = await nativeSaver.writeSaveChunk({
          session: target.session,
          data: toBase64Chunk(chunk),
        });
        written = res.written;
        onProgress?.(written, total);
      }
      const done = await nativeSaver.finishSave({ session: target.session });
      onProgress?.(total, total);
      return done.displayName || target.displayName;
    } catch (error) {
      await nativeSaver.cancelSave({ session: target.session }).catch(() => {});
      throw error;
    }
  }

  if (target.kind === 'web-writable') {
    const writable = await target.handle.createWritable();
    const chunkSize = 1024 * 1024;
    try {
      for (let offset = 0; offset < total; offset += chunkSize) {
        const end = Math.min(total, offset + chunkSize);
        const slice = bytes.subarray(offset, end);
        await writable.write(new Uint8Array(slice));
        onProgress?.(end, total);
      }
      await writable.close();
      return target.displayName;
    } catch (error) {
      await writable.abort?.().catch(() => {});
      throw error;
    }
  }

  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  onProgress?.(total, total);
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return target.displayName || name;
}
