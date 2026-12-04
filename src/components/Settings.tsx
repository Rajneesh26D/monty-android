import { AppearanceSettings } from './AppearanceSettings';
import { useEffect, useState, useRef } from 'react';
import { ArrowLeft, Download, Upload, Link, Unlink } from 'lucide-react';
import type { State } from '../../shared/types';
import { connectBackend } from '../services/api';
import { clearToken, getToken } from '../storage/repository';
import { exportBackup, importBackup } from '../storage/backup';
import { exportOffline } from '../storage/offline';
import { androidUpdates } from '../services/updates';
import { Updates } from './Updates';
import { cloudEnabled, mobileCloud } from '../services/cloud';
import { CloudSettings } from './CloudSettings';
import { getHapticsEnabled, setHapticsEnabled, triggerHaptic } from '../services/haptics';
import { AiProvidersSettings } from './AiProvidersSettings';
import { AiAgentsDashboard } from './AiAgentsDashboard';
import { beginTransfer } from '../services/downloadManager';
export function Settings({
  state,
  onUpdate,
  onBack,
  notify,
}: {
  state: State;
  onUpdate: (state: State) => Promise<unknown>;
  onBack: () => void;
  notify: (message: string) => void;
}) {
  const [url, setUrl] = useState(state.settings.backendUrl),
    [code, setCode] = useState(''),
    [connected, setConnected] = useState(false),
    [busy, setBusy] = useState(false),
    [haptics, setHaptics] = useState(() => getHapticsEnabled()),
    [aiDashboard, setAiDashboard] = useState<{ open: boolean; addForm: boolean }>({
      open: false,
      addForm: false,
    });
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    getToken().then((t) => setConnected(!!t && !!state.settings.backendUrl));
  }, [state.settings.backendUrl]);
  async function action(fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not complete this action.');
    } finally {
      setBusy(false);
    }
  }
  if (aiDashboard.open) {
    return (
      <AiAgentsDashboard
        open={aiDashboard.open}
        initialAddForm={aiDashboard.addForm}
        backendUrl={state.settings.backendUrl}
        onBack={() => setAiDashboard({ open: false, addForm: false })}
        notify={notify}
      />
    );
  }
  return (
    <div className="settings-page">
      <button className="back-button" onClick={onBack}>
        <ArrowLeft size={18} /> Back
      </button>
      <h1>Settings</h1>
      <section className="panel settings-backup">
        <h2>
          <Download size={18} aria-hidden="true" /> Backup &amp; restore
        </h2>
        <p className="muted">
          Save your subjects, folders, PDFs, notes, practice, bookmarks and results in one archive.
          Restoring replaces this device’s library, so export a copy first.
        </p>
        <div className="settings-action-stack">
          <button
            className="secondary full"
            disabled={busy}
            onClick={() =>
              void action(async () => {
                const saved = await exportBackup(state);
                if (saved) notify('Backup saved to your chosen location.');
              })
            }
          >
            <Download size={18} /> Export backup
          </button>
          <button
            className="secondary full"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <Upload size={18} /> Restore backup
          </button>
        </div>
        <input
          ref={input}
          hidden
          type="file"
          accept=".zip,.json"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (
              file &&
              confirm(
                cloudEnabled
                  ? 'Replace your library and results with this backup? If connected, the restored library also syncs to your other devices. Export a backup first to keep the current data.'
                  : 'Replace this device’s library and results with this backup? Export a backup first if you want to keep them.',
              )
            )
              void action(async () => {
                const transfer = beginTransfer('restore', file.name);
                try {
                  const restored = await importBackup(file, (p) => {
                    transfer.update(p.stage, p.percent, p.detail);
                  });
                  await clearToken();
                  await onUpdate(restored);
                  setConnected(false);
                  setUrl('');
                  transfer.finish(
                    'Backup restored',
                    `${Object.keys(restored.monty?.folders ?? {}).length} folders`,
                  );
                  notify('Backup restored.');
                } catch (err) {
                  transfer.fail(err instanceof Error ? err.message : 'Restore failed.');
                  throw err;
                }
              });
          }}
        />
      </section>
      <AppearanceSettings />
      <section className="panel">
        <h2>Feedback</h2>
        <div className="review-toggle settings-toggle">
          <label>
            <span>
              Haptic feedback<small>Subtle vibration on answers and actions on Android</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={haptics}
              onChange={(e) => {
                const next = e.target.checked;
                setHaptics(next);
                setHapticsEnabled(next);
                if (next) triggerHaptic('light');
              }}
            />
          </label>
        </div>
      </section>
      <AiProvidersSettings
        notify={notify}
        backendUrl={state.settings.backendUrl}
        onOpenDashboard={(addForm) => setAiDashboard({ open: true, addForm })}
      />
      {cloudEnabled && <CloudSettings notify={notify} />}
      {androidUpdates && <Updates />}
      {import.meta.env.VITE_HOSTED === 'true' && (
        <section className="panel">
          <h2>Keep an offline copy</h2>
          <p className="muted">
            Download Monty with your current library, PDFs, practice progress and quizzes. The
            downloaded copy runs in a browser without a ChatGPT subscription or hosting.
          </p>
          <button
            className="secondary full"
            disabled={busy}
            onClick={() => action(() => exportOffline(state))}
          >
            <Download size={18} /> Download offline Monty
          </button>
          <p className="footnote">
            Open the HTML file in a browser that allows local webpages and storage. On phones, your
            file manager may open an HTML viewer; use a browser instead. Offline changes stay in
            that browser. Export backups to keep them. AI imports and online sync need the online
            app.
          </p>
        </section>
      )}
      {cloudEnabled ? (
        <section className="panel">
          <h2>Online backup</h2>
          <p className="muted">
            Your library, PDFs, bookmarks and latest results sync to your private account.
            {mobileCloud
              ? ' Connect this phone once to use the same AI service as the web app.'
              : ' AI is connected automatically.'}
          </p>
        </section>
      ) : import.meta.env.VITE_OFFLINE === 'true' ? (
        <section className="panel">
          <h2>Offline library</h2>
          <p className="muted">
            This copy runs entirely on your device. Practice, quizzes, saved PDFs and results work
            without ChatGPT. It does not sync with the online app. Keep this file and export a
            backup after studying.
          </p>
        </section>
      ) : (
        <section className="panel">
          <h2>
            AI connection{' '}
            <span className={'status ' + (connected ? 'ready' : '')}>
              {connected ? 'Connected' : 'Not connected'}
            </span>
          </h2>
          <p className="muted">
            Connect once to your free backend. Your OpenRouter key stays on the backend.
          </p>
          {connected ? (
            <>
              <p className="connection-url">{state.settings.backendUrl}</p>
              <button
                className="secondary full"
                disabled={busy}
                onClick={() =>
                  action(async () => {
                    await clearToken();
                    await onUpdate({ ...state, settings: { ...state.settings, backendUrl: '' } });
                    setConnected(false);
                  })
                }
              >
                <Unlink size={18} /> Disconnect device
              </button>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void action(async () => {
                  const backendUrl = await connectBackend(url, code);
                  await onUpdate({ ...state, settings: { ...state.settings, backendUrl } });
                  setCode('');
                  setConnected(true);
                  notify('Device connected. Retry missing information from Library.');
                });
              }}
            >
              <label className="field">
                Backend address
                <input
                  type="url"
                  required
                  placeholder="https://vocabmaster-api.…workers.dev"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </label>
              <label className="field">
                One-time connection code
                <input
                  required
                  type="password"
                  autoComplete="off"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Paste your connection code"
                />
              </label>
              <button className="primary full" disabled={busy}>
                <Link size={17} /> {busy ? 'Connecting…' : 'Connect device'}
              </button>
            </form>
          )}
        </section>
      )}
      <p className="footnote">
        {import.meta.env.VITE_OFFLINE === 'true'
          ? 'Your browser stores your progress. Clearing its data removes those local changes; your downloaded snapshot stays in the HTML file.'
          : cloudEnabled
            ? 'Free AI has daily limits. Imports resume from the last saved word.'
            : 'Learning and quizzes stay on this device. Free AI has daily limits. See the included setup guide to deploy your backend.'}
      </p>
      <div className="settings-build-meta" aria-label="App build info">
        <span>
          Monty v{typeof __MONTY_VERSION__ !== 'undefined' ? __MONTY_VERSION__ : '2.4.2'} (build{' '}
          {typeof __MONTY_BUILD__ !== 'undefined' ? __MONTY_BUILD__ : 20402})
        </span>
        <span>commit {typeof __MONTY_COMMIT__ !== 'undefined' ? __MONTY_COMMIT__ : 'local'}</span>
      </div>
    </div>
  );
}
