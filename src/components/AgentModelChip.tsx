import { useEffect, useState } from 'react';
import { AlertTriangle, Bot, CheckCircle2, RefreshCw } from 'lucide-react';
import {
  formatCompactModelName,
  getLastSuccessfulAgent,
  getLatestAgentStatus,
  subscribeAgentStatus,
  type AgentStatusEvent,
} from '../services/aiOrchestrator';

/**
 * Compact, non-interactive header pill showing only the active or last successful
 * AI agent and real model name. Detailed progress and fallback chains live in AgentStatusBar.
 */
export function AgentModelChip() {
  const [status, setStatus] = useState<AgentStatusEvent | null>(() => getLatestAgentStatus());
  const [lastAgent, setLastAgent] = useState(() => getLastSuccessfulAgent());

  useEffect(
    () =>
      subscribeAgentStatus((event) => {
        setStatus(event);
        if (event.phase === 'succeeded') {
          setLastAgent(getLastSuccessfulAgent());
        }
      }),
    [],
  );

  const running =
    !!status &&
    (status.active ||
      status.phase === 'running' ||
      status.phase === 'retrying' ||
      status.phase === 'switched');
  const phase = status?.phase ?? (lastAgent ? 'succeeded' : 'idle');
  const label = status?.agentLabel?.trim() || lastAgent?.agentLabel || 'AI';
  const rawModel =
    status?.model && !status.model.includes('→')
      ? status.model.trim()
      : (lastAgent?.model ?? (running ? 'choosing model' : 'ready'));
  const compactModel = formatCompactModelName(rawModel);
  const summary = status?.message
    ? `${label} · ${rawModel} — ${status.message}`
    : `${label} · ${rawModel}`;

  return (
    <div className="agent-model">
      <span
        className={'agent-model-chip is-' + phase + (running ? ' is-running' : '')}
        role="status"
        aria-label={`AI model: ${summary}`}
        title={summary}
      >
        {running ? (
          <RefreshCw size={12} className="spin" aria-hidden="true" />
        ) : phase === 'failed' ? (
          <AlertTriangle size={12} aria-hidden="true" />
        ) : phase === 'succeeded' ? (
          <CheckCircle2 size={12} aria-hidden="true" />
        ) : (
          <Bot size={12} aria-hidden="true" />
        )}
        <span className="agent-model-agent">{label}</span>
        <span className="agent-model-sep" aria-hidden="true">
          ·
        </span>
        <code className="agent-model-name">{compactModel}</code>
      </span>
    </div>
  );
}
