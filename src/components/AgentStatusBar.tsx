import { useEffect, useState } from 'react';
import { AlertTriangle, Bot, CheckCircle2, RefreshCw } from 'lucide-react';
import {
  getLatestAgentStatus,
  subscribeAgentStatus,
  type AgentStatusEvent,
} from '../services/aiOrchestrator';

/** Displays which AI agent is currently active, retrying, or switched during extraction. */
export function AgentStatusBar() {
  const [status, setStatus] = useState<AgentStatusEvent | null>(() => getLatestAgentStatus());

  useEffect(() => subscribeAgentStatus(setStatus), []);

  if (!status || (!status.active && status.phase !== 'failed')) return null;

  return (
    <div
      className={'agent-status-bar ' + status.phase}
      role="status"
      aria-live="polite"
    >
      <div className="agent-status-head">
        {status.phase === 'retrying' || status.phase === 'switched' ? (
          <RefreshCw size={15} className="spin" aria-hidden="true" />
        ) : status.phase === 'failed' ? (
          <AlertTriangle size={15} aria-hidden="true" />
        ) : status.phase === 'succeeded' ? (
          <CheckCircle2 size={15} aria-hidden="true" />
        ) : (
          <Bot size={15} aria-hidden="true" />
        )}
        <span>{status.message}</span>
      </div>
      {status.chain && status.chain.length > 0 && (
        <div className="agent-status-chain">
          Fallback chain: {status.chain.join(' → ')}
        </div>
      )}
      {status.history.length > 0 && (
        <details className="agent-status-trace">
          <summary>Agent fallback log ({status.history.length})</summary>
          <ul>
            {status.history.map((entry, idx) => (
              <li key={idx}>
                <strong>{entry.agentLabel}</strong> (<code>{entry.model}</code>): {entry.status}
                {entry.detail ? ` — ${entry.detail}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
