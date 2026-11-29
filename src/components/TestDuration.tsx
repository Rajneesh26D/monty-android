import { QuizOrderControls } from './QuizOrderControls';
import { defaultQuizCustomization, type QuizCustomization } from '../../shared/quiz-customization';
export type TestSetup = QuizCustomization & { minutes: number };
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock3, X } from 'lucide-react';
import { DEFAULT_TIMER_MINUTES, MAX_TIMER_MINUTES } from '../../shared/monty';

export function useTestSetup() {
  const [request, setRequest] = useState<{
    name: string;
    reattempt: boolean;
    count: number;
    saveOnly: boolean;
    initialMinutes: number;
  } | null>(null);
  const [minutes, setMinutes] = useState(String(DEFAULT_TIMER_MINUTES));
  const [customization, setCustomization] = useState<QuizCustomization>(defaultQuizCustomization);
  const resolver = useRef<((value: TestSetup | null) => void) | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  function close(value: TestSetup | null) {
    resolver.current?.(value);
    resolver.current = null;
    setRequest(null);
  }
  useEffect(() => {
    if (request) dialog.current?.showModal();
  }, [request]);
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
  ): Promise<TestSetup | null> {
    resolver.current?.(null);
    setMinutes(String(initialMinutes));
    setCustomization({ ...initial });
    setRequest({ name, reattempt, count, saveOnly, initialMinutes });
    return new Promise((resolve) => {
      resolver.current = resolve;
    });
  }
  const timerDialog =
    request &&
    createPortal(
      <dialog
        ref={dialog}
        className="timer-dialog"
        onCancel={() => close(null)}
        aria-labelledby="timer-title"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const value = Number(minutes);
            if (
              minutes === '0' ||
              (Number.isInteger(value) && value >= 1 && value <= MAX_TIMER_MINUTES)
            )
              close({ minutes: value, ...customization });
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
              ? 'Save your test'
              : request.reattempt
                ? 'Set your reattempt timer'
                : 'Set your test timer'}
          </h2>
          <p className="muted timer-test-name">{request.name}</p>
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
                ? 'Create test'
                : request.reattempt
                  ? 'Start reattempt'
                  : 'Start test'}
            </button>
          </div>
        </form>
      </dialog>,
      document.body,
    );
  return { chooseSetup, timerDialog };
}
