import { useEffect, useRef, useState } from 'react';
import { Download, Rocket, X } from 'lucide-react';
import {
  androidUpdates,
  updater,
  type UpdateResult,
  type UpdateStatus,
} from '../services/updates';

const SKIP_KEY = 'monty-skip-update-version';

/**
 * Background update check shown once on app open. It never blocks a fresh launch:
 * an offline or failed check silently closes, and Skip remembers that version.
 */
export function UpdatePrompt() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState<UpdateStatus>();
  const [release, setRelease] = useState<UpdateResult>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!androidUpdates) return;
    let active = true;
    void (async () => {
      try {
        const [installed, next] = await Promise.all([
          updater.getStatus(),
          updater.checkForUpdate(),
        ]);
        if (!active) return;
        setStatus(installed);
        setRelease(next);
        let skipped = 0;
        try {
          skipped = Number(localStorage.getItem(SKIP_KEY) ?? 0) || 0;
        } catch {
          /* Storage can be unavailable; still offer the update. */
        }
        if (next.available && next.compatible && next.versionCode > skipped) setOpen(true);
      } catch {
        /* Offline launches open the study library normally. */
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (open) dialog.current?.showModal();
    else if (dialog.current?.open) dialog.current?.close();
  }, [open]);

  if (!release?.available || !open) return null;

  const skip = () => {
    try {
      localStorage.setItem(SKIP_KEY, String(release.versionCode));
    } catch {
      /* Skip only for this launch if storage is unavailable. */
    }
    setOpen(false);
  };
  const update = async () => {
    setBusy(true);
    setMessage('');
    try {
      await updater.installLatest();
      setOpen(false);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not open the update screen. Try again.',
      );
      setBusy(false);
    }
  };

  const from = status ? `${status.versionName} (${status.versionCode})` : 'your current version';
  const to = `${release.versionName} (${release.versionCode})`;

  return (
    <dialog
      ref={dialog}
      className="update-prompt"
      aria-labelledby="update-prompt-title"
      onClose={() => setOpen(false)}
    >
      <header className="update-prompt-head">
        <span className="update-prompt-icon" aria-hidden="true">
          <Rocket size={22} />
        </span>
        <div>
          <h2 id="update-prompt-title">Monty {release.versionName} is available</h2>
          <p className="muted">
            Installed {from} · New {to}
          </p>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Close update prompt"
          onClick={() => setOpen(false)}
        >
          <X size={18} />
        </button>
      </header>
      <section className="update-prompt-notes">
        <h3>What’s new</h3>
        <p>{release.notes || 'Bug fixes and reliability improvements.'}</p>
        <p className="muted">
          Download size {(release.size / 1024 / 1024).toFixed(1)} MB. Your library and study data
          stay on this device.
        </p>
      </section>
      {message && <p role="alert">{message}</p>}
      <footer className="update-prompt-actions">
        <button type="button" className="secondary" disabled={busy} onClick={skip}>
          Skip this version
        </button>
        <button type="button" className="primary" disabled={busy} onClick={() => void update()}>
          <Download size={17} /> {busy ? 'Opening…' : 'Update'}
        </button>
      </footer>
    </dialog>
  );
}
