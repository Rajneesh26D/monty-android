import { QuizOrderControls } from './QuizOrderControls';
import { defaultQuizCustomization, type QuizCustomization } from '../../shared/quiz-customization';
import { useEffect, useRef, useState } from 'react';
import { BookCheck, Clock3, Sparkles, X } from 'lucide-react';
import { DEFAULT_TIMER_MINUTES, MAX_TIMER_MINUTES } from '../../shared/monty';
import { BottomSheet } from './BottomSheet';

export type TestMode = 'test' | 'quiz';
export type TestSetup = QuizCustomization & { minutes: number; mode: TestMode };

export function useTestSetup() {
  const [request, setRequest] = useState<{
    name: string;
    reattempt: boolean;
    count: number;
    saveOnly: boolean;
    initialMinutes: number;
    initialMode: TestMode;
  } | null>(null);
  const [mode, setMode] = useState<TestMode>('test');
  const [minutes, setMinutes] = useState(String(DEFAULT_TIMER_MINUTES));
  const [customization, setCustomization] = useState<QuizCustomization>(defaultQuizCustomization);
  const resolver = useRef<((value: TestSetup | null) => void) | null>(null);

  function close(value: TestSetup | null) {
    resolver.current?.(value);
    resolver.current = null;
    setRequest(null);
  }

  useEffect(
    () => () => {
      resolver.current?.(null);
    },
    [],
  );

  function chooseSetup(
    name: string,
    reattempt = false,
    count = 1,
    initial: QuizCustomization = defaultQuizCustomization,
    saveOnly = false,
    initialMinutes = DEFAULT_TIMER_MINUTES,
    initialMode: TestMode = 'test',
  ): Promise<TestSetup | null> {
    resolver.current?.(null);
    setMode(initialMode);
    setMinutes(String(initialMode === 'quiz' ? 0 : initialMinutes));
    setCustomization({ ...initial });
    setRequest({ name, reattempt, count, saveOnly, initialMinutes, initialMode });
    return new Promise((resolve) => {
      resolver.current = resolve;
    });
  }

  const timerDialog = (
    <BottomSheet
      open={!!request}
      onClose={() => close(null)}
      labelledBy="timer-title"
      className="timer-dialog"
    >
      {request && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (mode === 'quiz') {
              close({ minutes: 0, mode: 'quiz', ...customization });
              return;
            }
            const value = Number(minutes);
            if (
              minutes === '0' ||
              (Number.isInteger(value) && value >= 1 && value <= MAX_TIMER_MINUTES)
            )
              close({ minutes: value, mode: 'test', ...customization });
          }}
        >
          <div className="card-heading">
            <span className="timer-icon">
              <Clock3 size={24} />
            </span>
            <button
              type="button"
              className="icon-button"
              aria-label="Cancel timer setup"
              onClick={() => close(null)}
            >
              <X size={20} />
            </button>
          </div>
          <h2 id="timer-title">
            {request.saveOnly
              ? 'Configure quiz or test'
              : request.reattempt
                ? 'Choose mode & timer'
                : 'Start quiz or test'}
          </h2>
          <p className="muted timer-test-name">{request.name}</p>

          <div className="segmented full" role="radiogroup" aria-label="Session mode">
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'test'}
              className={mode === 'test' ? 'selected' : ''}
              onClick={() => {
                setMode('test');
                if (minutes === '0' && request.initialMinutes > 0) {
                  setMinutes(String(request.initialMinutes));
                }
              }}
            >
              <BookCheck size={15} /> Test Mode
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'quiz'}
              className={mode === 'quiz' ? 'selected' : ''}
              onClick={() => setMode('quiz')}
            >
              <Sparkles size={15} /> Quiz Mode
            </button>
          </div>

          {mode === 'quiz' ? (
            <p className="muted">
              Quiz Mode reveals the correct answer, explanation, and images immediately when you
              tap an option. No timer and no score recorded.
            </p>
          ) : (
            <>
              <p>
                {request.initialMinutes === 0
                  ? 'Untimed by default, or choose a time limit.'
                  : `Default is ${request.initialMinutes} minutes, or choose the time you need.`}
              </p>
              <div className="timer-presets" aria-label="Suggested durations">
                {[5, 15, 30, 60, 0].map((value) => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={Number(minutes) === value}
                    className={Number(minutes) === value ? 'selected' : ''}
                    onClick={() => setMinutes(String(value))}
                  >
                    {value === 0 ? 'No timer' : `${value} min`}
                  </button>
                ))}
              </div>
              {minutes !== '0' && (
                <label className="field">
                  Duration in minutes
                  <input
                    autoFocus
                    required
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_TIMER_MINUTES}
                    step={1}
                    value={minutes}
                    onChange={(event) => setMinutes(event.target.value)}
                  />
                </label>
              )}
            </>
          )}

          <QuizOrderControls value={customization} onChange={setCustomization} />
          {request.count > 1 && (
            <p className="muted">
              The first test starts now. Choose the timer and shuffle settings for each of the{' '}
              {request.count - 1} remaining tests when you start it.
            </p>
          )}
          <div className="timer-dialog-actions">
            <button type="button" className="secondary" onClick={() => close(null)}>
              Cancel
            </button>
            <button type="submit" className="primary">
              {request.saveOnly
                ? mode === 'quiz'
                  ? 'Create quiz'
                  : 'Create test'
                : request.reattempt
                  ? mode === 'quiz'
                    ? 'Start quiz'
                    : 'Start reattempt'
                  : mode === 'quiz'
                    ? 'Start quiz'
                    : 'Start test'}
            </button>
          </div>
        </form>
      )}
    </BottomSheet>
  );

  return { chooseSetup, timerDialog };
}
