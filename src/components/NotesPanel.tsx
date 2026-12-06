import { useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Upload, Pin, Pencil, Trash2, FileText, Download, Images } from 'lucide-react';
import type { State } from '../../shared/types';
import type { Commit } from '../services/importer';
import { addFlashcards, addNote } from '../services/workspace';
import { downloadSavedFile, readAttachment, removeAttachment } from '../storage/repository';
import { FileViewer } from './FileViewer';
import { FlashcardThumb, FlashcardViewer } from './FlashcardViewer';
import { isPdf, openNativePdf, openImageInApp } from '../services/openPdf';
export function NotesPanel({
  folderId,
  state,
  commit,
  notify,
}: {
  folderId: string;
  state: State;
  commit: Commit;
  notify: (s: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null),
    flashInput = useRef<HTMLInputElement>(null),
    [busy, setBusy] = useState(false),
    [view, setView] = useState<'files' | 'flashcards'>('files'),
    [flashIndex, setFlashIndex] = useState<number | null>(null),
    [opened, setOpened] = useState<string | null>(null);
  const notes = Object.values(state.monty!.attachments)
      .filter((a) => a.folderId === folderId && a.kind === 'note')
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt),
    cards = Object.values(state.monty!.attachments)
      .filter((a) => a.folderId === folderId && a.kind === 'flashcard')
      .sort((a, b) => a.createdAt - b.createdAt),
    note = notes.find((n) => n.id === opened);
  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not save file.');
    }
  }
  return (
    <section>
      <div className="page-heading">
        <h1>Notes</h1>
        <div className="page-heading-actions">
          <div className="segmented notes-switch" role="group" aria-label="Notes view">
            <button
              type="button"
              className={view === 'files' ? 'selected' : ''}
              aria-pressed={view === 'files'}
              onClick={() => setView('files')}
            >
              <FileText size={15} /> Files
            </button>
            <button
              type="button"
              className={view === 'flashcards' ? 'selected' : ''}
              aria-pressed={view === 'flashcards'}
              onClick={() => setView('flashcards')}
            >
              <Images size={15} /> Flashcards
            </button>
          </div>
          <button
            className="primary"
            disabled={busy}
            onClick={() => (view === 'files' ? input : flashInput).current?.click()}
          >
            <Upload size={17} /> {view === 'files' ? 'Add notes' : 'Add cards'}
          </button>
        </div>
      </div>
      {view === 'files' && (
        <input
          ref={input}
          hidden
          type="file"
          multiple
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            setBusy(true);
            void act(async () => {
              for (const file of files) await addNote(file, folderId, commit);
            }).finally(() => setBusy(false));
          }}
        />
      )}
      {view === 'flashcards' && (
        <input
          ref={flashInput}
          hidden
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            setBusy(true);
            void act(() => addFlashcards(files, folderId, commit)).finally(() => setBusy(false));
          }}
        />
      )}
      {busy && (
        <p role="status">Saving {view === 'files' ? 'notes' : 'flashcards'}…</p>
      )}
      {view === 'flashcards' ? (
        <>
          {!cards.length && (
            <div className="empty-state">
              <Images size={30} />
              <h2>No flashcards yet</h2>
              <p>Add images of formulas, diagrams or notes. They stay in this folder for quick revision.</p>
            </div>
          )}
          <div className="flashcard-grid">
            {cards.map((card, index) => (
              <FlashcardThumb
                key={card.id}
                card={card}
                onClick={() => setFlashIndex(index)}
                onDelete={() => {
                  if (!confirm(`Delete flashcard “${card.name}”?`)) return;
                  void act(async () => {
                    await commit((s) => {
                      const attachments = { ...s.monty!.attachments };
                      delete attachments[card.id];
                      return { ...s, monty: { ...s.monty!, attachments } };
                    });
                    await removeAttachment(card.id);
                  });
                }}
              />
            ))}
          </div>
        </>
      ) : (
        <>
          {!notes.length && (
            <div className="empty-state">
              <FileText size={30} />
              <h2>No notes yet</h2>
              <p>Upload PDFs, images or other study files.</p>
            </div>
          )}
          <div className="notes-list">
            {notes.map((n) => (
              <article className="attachment-card" key={n.id}>
                <button
              className="file-open"
              onClick={() => {
                if (Capacitor.isNativePlatform() && isPdf(n.name, n.mime))
                  void openNativePdf(n, notify);
                else if (
                  Capacitor.isNativePlatform() &&
                  (n.mime.startsWith('image/') ||
                    /\.(jpe?g|png|webp|gif|hei[cf]|bmp|svg)$/i.test(n.name))
                )
                  void openImageInApp(n, notify);
                else setOpened(n.id);
              }}
            >
              <FileText size={22} />
              <span>
                <strong>{n.name}</strong>
                <small>
                  {(n.size / 1024 / 1024).toFixed(1)} MB{n.pinned ? ' · Pinned' : ''}
                </small>
              </span>
            </button>
            <div className="actions">
              <button
                type="button"
                className="icon-button"
                aria-label={`Download ${n.name}`}
                onClick={() =>
                  void act(async () => {
                    await downloadSavedFile(n.id, n.name, n.mime || 'application/octet-stream');
                  })
                }
              >
                <Download size={16} />
              </button>
              <button
                className="icon-button"
                aria-label={`Rename ${n.name}`}
                onClick={() => {
                  const name = prompt('Rename note', n.name)?.trim();
                  if (name)
                    void act(() =>
                      commit((s) => ({
                        ...s,
                        monty: {
                          ...s.monty!,
                          attachments: {
                            ...s.monty!.attachments,
                            [n.id]: { ...s.monty!.attachments[n.id], name },
                          },
                        },
                      })),
                    );
                }}
              >
                <Pencil size={16} />
              </button>
              <button
                className="icon-button"
                aria-label={`${n.pinned ? 'Unpin' : 'Pin'} ${n.name}`}
                aria-pressed={n.pinned}
                onClick={() =>
                  void act(() =>
                    commit((s) => ({
                      ...s,
                      monty: {
                        ...s.monty!,
                        attachments: {
                          ...s.monty!.attachments,
                          [n.id]: { ...s.monty!.attachments[n.id], pinned: !n.pinned },
                        },
                      },
                    })),
                  )
                }
              >
                <Pin size={16} fill={n.pinned ? 'currentColor' : 'none'} />
              </button>
              <button
                className="icon-button delete"
                aria-label={`Delete note ${n.name}`}
                onClick={() => {
                  if (confirm(`Permanently delete “${n.name}”?`))
                    void act(async () => {
                      await commit((s) => {
                        const attachments = { ...s.monty!.attachments };
                        delete attachments[n.id];
                        return { ...s, monty: { ...s.monty!, attachments } };
                      });
                      await removeAttachment(n.id);
                    });
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </article>
        ))}
          </div>
        </>
      )}
      {note && (
        <FileViewer
          key={note.id}
          id={note.id}
          name={note.name}
          mime={note.mime}
          onClose={() => setOpened(null)}
        />
      )}
      {flashIndex !== null && cards[flashIndex] && (
        <FlashcardViewer
          cards={cards}
          index={flashIndex}
          onChange={setFlashIndex}
          onClose={() => setFlashIndex(null)}
        />
      )}
    </section>
  );
}
