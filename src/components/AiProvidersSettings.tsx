import { useEffect, useState } from 'react';
import { ArrowUpRight, Bot, Plus } from 'lucide-react';
import { useAiVault } from '../services/aiKeys';
import { fetchCloudAgents } from '../services/api';

function formatUsd(amount: number): string {
  if (!amount) return '$0.00';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

/**
 * Compact AI Agents overview card inside Settings launching the dedicated
 * AI Agents Dashboard (keys, costs, cloud agents, and Retire controls).
 */
export function AiProvidersSettings({
  backendUrl,
  onOpenDashboard,
}: {
  notify: (msg: string) => void;
  backendUrl?: string;
  onOpenDashboard?: (openAddForm: boolean) => void;
}) {
  const { agents, prefs } = useAiVault();
  const [cloudActive, setCloudActive] = useState(0);

  useEffect(() => {
    let active = true;
    void fetchCloudAgents(backendUrl).then((list) => {
      if (active) setCloudActive(list.filter((c) => c.configured && !c.retired).length);
    });
    return () => {
      active = false;
    };
  }, [backendUrl, prefs.retiredCloudProviders]);

  const activeByok = agents.filter((a) => !a.retired && a.enabled).length;
  const retiredCount = agents.filter((a) => !!a.retired || !a.enabled).length;
  const estCost = agents.reduce((s, a) => s + (a.usage?.estCostUsd ?? 0), 0);

  return (
    <section className="panel ai-providers-panel" aria-label="AI Providers and API keys">
      <div className="card-heading">
        <div>
          <h2>
            <Bot size={18} aria-hidden="true" /> AI Agents &amp; API Keys
          </h2>
          <p className="muted">
            {activeByok} personal · {cloudActive} cloud active · {retiredCount} retired · Est. cost{' '}
            {formatUsd(estCost)}
          </p>
        </div>
      </div>
      <div className="ai-dashboard-launch-actions">
        <button
          type="button"
          className="primary"
          onClick={() => onOpenDashboard?.(false)}
        >
          Open AI Agents Dashboard <ArrowUpRight size={16} />
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => onOpenDashboard?.(true)}
        >
          <Plus size={16} /> Add API key
        </button>
      </div>
    </section>
  );
}
