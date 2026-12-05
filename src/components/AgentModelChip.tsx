import { useEffect, useState } from 'react';
import { AlertTriangle, Bot, CheckCircle2, RefreshCw, X } from 'lucide-react';
import { subscribeAgentStatus, type AgentStatusEvent } from '../services/aiOrchestrator';

/**
 * Compact, persistent indicator of which AI agent and model is working (or ran last).
 * Tapping it opens the attempt log so a fallback or failure is visible instead of silent.
 */
export function AgentModelChip() {
  const [status, setStatus] = useState<AgentStatusEvent | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => subscribeAgentStatus(setStatus), []);
  if (!status) return null;
  const running =
    status.active || status.phase === 'running' || status.phase === 'retrying' || status.phase === 'switched';
  const label = status.agentLabel ?? 'Cloud';
  const model = status.model ?? 'cloud model';
  return (
    <div className={'agent-model ' + (open ? 'is-open' : '')}>
      <button
        type="button"
        className={'agent-model-chip is-' + status.phase + (running ? ' is-running' : '')}
        aria-expanded={open}
        aria-label={`AI model: ${label} ${model}. ${status.message}`}
        title={status.message}
        onClick={() => setOpen((value) => !value)}
      >
        {running ? (
          <RefreshCw size={13} className="spin" aria-hidden="true" />
        ) : status.phase === 'failed' ? (
          <AlertTriangle size={13} aria-hidden="true" />
        ) : status.phase === 'succeeded' ? (
          <CheckCircle2 size={13} aria-hidden="true" />
        ) : (
          <Bot size={13} aria-hidden="true" />
        )}
        <span className="agent-model-agent">{label}</span>
        <code className="agent-model-name">{model}</code>
      </button>
      {open && (
        <div className="agent-model-popover" role="dialog" aria-label="AI model activity">
          <div className="agent-model-popover-head">
            <strong>{running ? 'Working now' : 'Last AI run'}</strong>
            <button
              type="button"
              className="icon-button"
              aria-label="Close AI activity"
              onClick={() => setOpen(false)}
            >
              <X size={14} />
            </button>
          </div>
          <p>{status.message}</p>
          <small>{status.taskLabel}</small>
          {status.history.length > 0 && (
            <ul>
              {status.history.map((entry, index) => (
                <li key={index}>
                  <strong>{entry.agentLabel}</strong> <code>{entry.model}</code>
                  <span className={'agent-attempt ' + entry.status}>{entry.status}</span>
                  {entry.detail ? <em>{entry.detail}</em> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
