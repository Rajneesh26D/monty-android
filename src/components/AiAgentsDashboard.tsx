import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  Cloud,
  DollarSign,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  AI_PROVIDERS,
  GEMINI_CASCADE_MODELS,
  getProviderSpec,
  searchProviders,
  type ProviderId,
} from '../../shared/ai-providers';
import {
  addOrUpdateAgent,
  removeAgent,
  saveAiVault,
  setAgentRetired,
  updateAiPreferences,
  useAiVault,
  type ConfiguredAgent,
} from '../services/aiKeys';
import { testAgentConnection } from '../services/aiTransport';
import {
  fetchCloudAgents,
  saveCloudAgentsRetired,
  type CloudBuiltInAgent,
} from '../services/api';
import { useOverlayBack } from '../services/backNavigation';

function formatUsd(amount: number): string {
  if (!amount) return '$0.00';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

export function AiAgentsDashboard({
  open = true,
  initialAddForm = false,
  backendUrl,
  onBack,
  notify,
}: {
  open?: boolean;
  initialAddForm?: boolean;
  backendUrl?: string;
  onBack: () => void;
  notify: (msg: string) => void;
}) {
  const { agents, prefs } = useAiVault();
  const [cloudAgents, setCloudAgents] = useState<CloudBuiltInAgent[]>([]);
  const [cloudLoading, setCloudLoading] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(initialAddForm);
  const [providerQuery, setProviderQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [providerId, setProviderId] = useState<ProviderId>('gemini');
  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState('auto');
  const [baseUrl, setBaseUrl] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [duplicatePolicy, setDuplicatePolicy] = useState<'replace' | 'retire' | 'keep'>('replace');

  const [testingId, setTestingId] = useState<string | null>(null);
  const [draftTest, setDraftTest] = useState<{ ok: boolean; message: string } | null>(null);

  useOverlayBack(open, onBack);

  useEffect(() => {
    if (initialAddForm) setFormOpen(true);
  }, [initialAddForm]);

  useEffect(() => {
    let active = true;
    setCloudLoading(true);
    void fetchCloudAgents(backendUrl)
      .then((list) => {
        if (active) setCloudAgents(list);
      })
      .finally(() => {
        if (active) setCloudLoading(false);
      });
    return () => {
      active = false;
    };
  }, [backendUrl]);

  const spec = getProviderSpec(providerId);
  const filteredProviders = useMemo(() => searchProviders(providerQuery), [providerQuery]);

  const activeAgents = agents.filter((a) => !a.retired && a.enabled);
  const retiredAgents = agents.filter((a) => !!a.retired || !a.enabled);
  const hasExistingSameProvider = !editingId && agents.some((a) => a.providerId === providerId);

  const totalCalls = agents.reduce((s, a) => s + (a.usage?.calls ?? 0), 0);
  const totalCostUsd = agents.reduce((s, a) => s + (a.usage?.estCostUsd ?? 0), 0);
  const activeCloudCount = cloudAgents.filter((c) => c.configured && !c.retired).length;

  function openNewForm() {
    setEditingId(null);
    setProviderId('gemini');
    setLabel('');
    setApiKey('');
    setShowKey(false);
    setModel(getProviderSpec('gemini').defaultModel);
    setBaseUrl('');
    setShowAdvanced(false);
    setDuplicatePolicy('replace');
    setDraftTest(null);
    setProviderQuery('');
    setDropdownOpen(false);
    setFormOpen(true);
  }

  function openEditForm(agent: ConfiguredAgent) {
    setEditingId(agent.id);
    setProviderId(agent.providerId);
    setLabel(agent.label);
    setApiKey(agent.apiKey);
    setShowKey(false);
    setModel(agent.model || 'auto');
    setBaseUrl(agent.baseUrl ?? '');
    setShowAdvanced(
      (agent.model !== 'auto' && agent.model !== 'auto:free') ||
        !!agent.baseUrl ||
        agent.providerId === 'custom',
    );
    setDraftTest(null);
    setProviderQuery('');
    setDropdownOpen(false);
    setFormOpen(true);
  }

  function selectProvider(id: ProviderId) {
    const nextSpec = getProviderSpec(id);
    setProviderId(id);
    setModel(nextSpec.defaultModel);
    if (!editingId) setLabel('');
    setBaseUrl('');
    setShowAdvanced(id === 'custom');
    setDropdownOpen(false);
    setDraftTest(null);
  }

  async function testDraft() {
    if (!apiKey.trim()) {
      setDraftTest({ ok: false, message: 'Enter an API key before testing.' });
      return;
    }
    setTestingId('draft');
    setDraftTest(null);
    try {
      const candidate: ConfiguredAgent = {
        id: editingId || 'draft',
        providerId,
        label: label.trim() || spec.name,
        apiKey: apiKey.trim(),
        model: model.trim() || spec.defaultModel,
        baseUrl: baseUrl.trim() || undefined,
        enabled: true,
        retired: false,
        priority: spec.priorityRank * 10,
      };
      const res = await testAgentConnection(candidate);
      setDraftTest({
        ok: res.ok,
        message: res.ok
          ? `Working · responded with ${res.modelUsed} (${res.latencyMs}ms)`
          : res.errorMessage || 'Test failed.',
      });
    } finally {
      setTestingId(null);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!apiKey.trim()) {
      notify('Enter an API key.');
      return;
    }
    const existing = editingId ? agents.find((a) => a.id === editingId) : undefined;
    await addOrUpdateAgent(
      {
        id: editingId ?? undefined,
        providerId,
        label: label.trim() || spec.name,
        apiKey: apiKey.trim(),
        model: model.trim() || spec.defaultModel,
        baseUrl: baseUrl.trim() || undefined,
        enabled: existing ? existing.enabled : true,
        retired: existing ? existing.retired : false,
        priority: existing?.priority,
        lastTestedAt: draftTest ? Date.now() : existing?.lastTestedAt,
        lastTestOk: draftTest ? draftTest.ok : existing?.lastTestOk,
        lastTestMessage: draftTest ? draftTest.message : existing?.lastTestMessage,
      },
      duplicatePolicy,
    );
    setFormOpen(false);
    setEditingId(null);
    notify(`${spec.name} saved.`);
  }

  async function testSavedAgent(agent: ConfiguredAgent) {
    setTestingId(agent.id);
    try {
      const res = await testAgentConnection(agent);
      await addOrUpdateAgent({
        ...agent,
        lastTestedAt: Date.now(),
        lastTestOk: res.ok,
        lastTestMessage: res.ok
          ? `Verified · ${res.modelUsed} (${res.latencyMs}ms)`
          : res.errorMessage,
        lastTestLatencyMs: res.latencyMs,
      });
    } finally {
      setTestingId(null);
    }
  }

  async function movePriority(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= activeAgents.length) return;
    const reordered = [...activeAgents];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    const updatedActive = reordered.map((item, idx) => ({ ...item, priority: (idx + 1) * 10 }));
    await saveAiVault({ agents: [...updatedActive, ...retiredAgents], prefs });
  }

  async function toggleCloudRetire(targetId: CloudBuiltInAgent['id'], nextRetired: boolean) {
    const nextList = cloudAgents.map((c) =>
      c.id === targetId ? { ...c, retired: nextRetired } : c,
    );
    const retiredIds = nextList.filter((c) => c.retired).map((c) => c.id);
    setCloudAgents(nextList);
    await updateAiPreferences({ retiredCloudProviders: retiredIds });
    const ok = await saveCloudAgentsRetired(retiredIds);
    notify(
      ok
        ? `${nextList.find((c) => c.id === targetId)?.name} ${nextRetired ? 'retired (paused)' : 'reactivated'}.`
        : 'Updated cloud preference locally.',
    );
  }

  function renderAgentCard(agent: ConfiguredAgent, index: number, isRetired: boolean) {
    const pSpec = getProviderSpec(agent.providerId);
    const isTesting = testingId === agent.id;
    const calls = agent.usage?.calls ?? 0;
    const cost = agent.usage?.estCostUsd ?? 0;
    const modelLabel =
      agent.model === 'auto'
        ? 'Auto cascade'
        : agent.model === 'auto:free'
          ? 'Auto free catalog'
          : agent.model;

    return (
      <div
        key={agent.id}
        className={'ai-agent-card ' + (isRetired ? 'is-retired' : '')}
      >
        <div className="ai-agent-top">
          <div className="ai-agent-meta">
            <span className={'priority-pill ' + (isRetired ? 'retired' : '')}>
              {isRetired ? 'Paused' : `#${index + 1}`}
            </span>
            <div>
              <strong>{agent.label}</strong>
              <small className="muted">
                {pSpec.name} · <code>{modelLabel}</code>
              </small>
            </div>
          </div>
          <span className="cost-badge">{pSpec.costLabel}</span>
        </div>

        <div className="agent-metrics-row">
          <span>
            Calls: <strong>{calls}</strong>
          </span>
          <span>
            Est. cost: <strong>{formatUsd(cost)}</strong>
          </span>
          {agent.usage?.lastUsedModel && (
            <span>
              Last active: <code>{agent.usage.lastUsedModel}</code>
            </span>
          )}
        </div>

        {agent.lastTestMessage && (
          <p className={'ai-agent-status ' + (agent.lastTestOk ? 'ok' : 'error')}>
            {agent.lastTestOk ? <Check size={14} /> : <X size={14} />}
            <span>{agent.lastTestMessage}</span>
          </p>
        )}

        <div className="ai-agent-actions">
          <button
            type="button"
            className="secondary"
            disabled={isTesting}
            onClick={() => void testSavedAgent(agent)}
          >
            {isTesting ? <Loader2 size={14} className="spin" /> : null}
            Test
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              void setAgentRetired(agent.id, !isRetired);
              notify(`${agent.label} ${!isRetired ? 'retired (paused)' : 'reactivated'}.`);
            }}
          >
            {isRetired ? <Play size={14} /> : <Pause size={14} />}
            {isRetired ? 'Reactivate' : 'Retire'}
          </button>
          {!isRetired && (
            <>
              <button
                type="button"
                className="icon-button"
                aria-label={`Move ${agent.label} up`}
                disabled={index === 0}
                onClick={() => void movePriority(index, -1)}
              >
                <ArrowUp size={15} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Move ${agent.label} down`}
                disabled={index === activeAgents.length - 1}
                onClick={() => void movePriority(index, 1)}
              >
                <ArrowDown size={15} />
              </button>
            </>
          )}
          <button
            type="button"
            className="icon-button"
            aria-label={`Edit ${agent.label}`}
            onClick={() => openEditForm(agent)}
          >
            <Pencil size={15} />
          </button>
          <button
            type="button"
            className="icon-button delete"
            aria-label={`Delete ${agent.label}`}
            onClick={() => void removeAgent(agent.id)}
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="ai-dashboard-page">
      <button type="button" className="back-button" onClick={onBack}>
        <ArrowLeft size={18} /> Settings
      </button>

      <div className="page-heading">
        <div>
          <h1>AI Agents Dashboard</h1>
          <p className="muted">
            Paste any API key — Monty auto-picks working models in priority order, tracks usage &amp;
            cost, and lets you retire agents without deleting keys.
          </p>
        </div>
        {!formOpen && (
          <button type="button" className="primary" onClick={openNewForm}>
            <Plus size={16} /> Add API key
          </button>
        )}
      </div>

      <div className="dashboard-stats ai-kpi-grid">
        <div className="dashboard-stat">
          <span className="stat-icon">
            <Bot size={18} />
          </span>
          <div>
            <strong>{activeAgents.length}</strong>
            <span>Active BYOK</span>
          </div>
        </div>
        <div className="dashboard-stat">
          <span className="stat-icon">
            <Pause size={18} />
          </span>
          <div>
            <strong>{retiredAgents.length}</strong>
            <span>Retired</span>
          </div>
        </div>
        <div className="dashboard-stat">
          <span className="stat-icon">
            <Cloud size={18} />
          </span>
          <div>
            <strong>{activeCloudCount}</strong>
            <span>Cloud active</span>
          </div>
        </div>
        <div className="dashboard-stat">
          <span className="stat-icon">
            <DollarSign size={18} />
          </span>
          <div>
            <strong>{formatUsd(totalCostUsd)}</strong>
            <span>{totalCalls} calls est.</span>
          </div>
        </div>
      </div>

      {formOpen && (
        <section className="panel">
          <h2>{editingId ? 'Edit AI Agent' : 'Add AI Provider Key'}</h2>
          <form className="ai-key-form" onSubmit={(e) => void handleSave(e)}>
            <div className="field">
              <span>AI Provider ({AI_PROVIDERS.length} supported)</span>
              <div className="provider-picker">
                <button
                  type="button"
                  className="provider-picker-trigger"
                  aria-expanded={dropdownOpen}
                  aria-label="Select AI provider"
                  onClick={() => setDropdownOpen((v) => !v)}
                >
                  <span className="provider-picker-summary">
                    <strong>{spec.name}</strong>
                    <small className="muted">
                      Tier #{spec.priorityRank} · {spec.costLabel}
                    </small>
                  </span>
                  <ChevronDown size={17} />
                </button>
                {dropdownOpen && (
                  <div className="provider-dropdown" role="listbox" aria-label="AI provider list">
                    <div className="provider-search">
                      <Search size={16} aria-hidden="true" />
                      <input
                        aria-label="Search AI providers"
                        placeholder="Search Gemini, Claude, ChatGPT, Grok, OpenRouter…"
                        value={providerQuery}
                        onChange={(e) => setProviderQuery(e.target.value)}
                      />
                      {providerQuery && (
                        <button
                          type="button"
                          className="icon-button provider-search-clear"
                          aria-label="Clear provider search"
                          onClick={() => setProviderQuery('')}
                        >
                          <X size={15} />
                        </button>
                      )}
                    </div>
                    <div className="provider-options">
                      {filteredProviders.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          role="option"
                          aria-selected={p.id === providerId}
                          className={'provider-option ' + (p.id === providerId ? 'selected' : '')}
                          onClick={() => selectProvider(p.id)}
                        >
                          <div className="provider-option-text">
                            <strong>{p.name}</strong>
                            <small className="muted">
                              {p.vendor} · Tier #{p.priorityRank} · {p.costLabel}
                            </small>
                          </div>
                          {p.id === providerId && <Check size={16} aria-hidden="true" />}
                        </button>
                      ))}
                      {!filteredProviders.length && (
                        <p className="muted provider-empty">No match found. Pick Custom.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <label className="field">
              API Key
              <div className="key-input-row">
                <KeyRound size={16} className="key-icon" aria-hidden="true" />
                <input
                  type={showKey ? 'text' : 'password'}
                  required
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={spec.keyPlaceholder}
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value);
                    setDraftTest(null);
                  }}
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label={showKey ? 'Hide API key' : 'Show API key'}
                  onClick={() => setShowKey((v) => !v)}
                >
                  {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>

            <div className="auto-model-banner">
              <Sparkles size={15} aria-hidden="true" />
              <div>
                <strong>
                  Model mode:{' '}
                  {model === 'auto'
                    ? 'Automatic Smart Cascade'
                    : model === 'auto:free'
                      ? 'Auto Free Catalog'
                      : `Pinned (${model})`}
                </strong>
                {providerId === 'gemini' && (
                  <small className="muted">
                    Tries in exact order:{' '}
                    {GEMINI_CASCADE_MODELS.map((m) => m.id).join(' → ')}
                  </small>
                )}
              </div>
              <button
                type="button"
                className="text-button"
                onClick={() => setShowAdvanced((v) => !v)}
              >
                {showAdvanced ? 'Hide advanced' : 'Pin model / URL'}
              </button>
            </div>

            {showAdvanced && (
              <div className="ai-advanced-box">
                <div className="field">
                  <span>Optional Model Override</span>
                  <div className="model-chip-row">
                    <button
                      type="button"
                      className={'chip-button ' + (model === 'auto' ? 'selected' : '')}
                      onClick={() => setModel('auto')}
                    >
                      Auto Cascade
                    </button>
                    {spec.models.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={'chip-button ' + (model === m.id ? 'selected' : '')}
                        onClick={() => {
                          setModel(m.id);
                          setDraftTest(null);
                        }}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    aria-label="Model ID"
                    placeholder="auto"
                    value={model}
                    onChange={(e) => {
                      setModel(e.target.value);
                      setDraftTest(null);
                    }}
                    spellCheck={false}
                    autoCapitalize="none"
                  />
                </div>
                <label className="field">
                  Nickname (optional)
                  <input
                    type="text"
                    placeholder={spec.name}
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                  />
                </label>
                <label className="field">
                  Base Endpoint URL (optional HTTPS)
                  <input
                    type="url"
                    placeholder={spec.defaultBaseUrl}
                    value={baseUrl}
                    onChange={(e) => {
                      setBaseUrl(e.target.value);
                      setDraftTest(null);
                    }}
                    spellCheck={false}
                    autoCapitalize="none"
                  />
                </label>
              </div>
            )}

            {hasExistingSameProvider && (
              <div className="field">
                <span>Existing {spec.name} key detected</span>
                <div className="segmented">
                  <button
                    type="button"
                    className={duplicatePolicy === 'replace' ? 'selected' : ''}
                    onClick={() => setDuplicatePolicy('replace')}
                  >
                    Replace &amp; delete old
                  </button>
                  <button
                    type="button"
                    className={duplicatePolicy === 'retire' ? 'selected' : ''}
                    onClick={() => setDuplicatePolicy('retire')}
                  >
                    Retire old (pause)
                  </button>
                  <button
                    type="button"
                    className={duplicatePolicy === 'keep' ? 'selected' : ''}
                    onClick={() => setDuplicatePolicy('keep')}
                  >
                    Keep both
                  </button>
                </div>
              </div>
            )}

            {draftTest && (
              <div role="status" className={'ai-test-result ' + (draftTest.ok ? 'ok' : 'error')}>
                {draftTest.ok ? <Check size={16} /> : <X size={16} />}
                <span>{draftTest.message}</span>
              </div>
            )}

            <div className="ai-form-actions">
              <button
                type="button"
                className="secondary"
                disabled={testingId === 'draft'}
                onClick={() => void testDraft()}
              >
                {testingId === 'draft' ? <Loader2 size={16} className="spin" /> : null}
                Test connection
              </button>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setFormOpen(false);
                  setEditingId(null);
                }}
              >
                Cancel
              </button>
              <button type="submit" className="primary">
                Save key
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="panel">
        <h2>My Active Agents ({activeAgents.length})</h2>
        {!activeAgents.length ? (
          <p className="muted">
            No active personal API keys yet. Tap <strong>Add API key</strong> above to add Gemini,
            ChatGPT, Claude, OpenRouter, or any other provider.
          </p>
        ) : (
          <div className="ai-agent-list">
            {activeAgents.map((agent, idx) => renderAgentCard(agent, idx, false))}
          </div>
        )}
      </section>

      {retiredAgents.length > 0 && (
        <section className="panel">
          <h2>Retired / Paused Agents ({retiredAgents.length})</h2>
          <p className="muted">
            Retired keys stay saved safely on your device and are skipped during imports until you
            reactivate them.
          </p>
          <div className="ai-agent-list">
            {retiredAgents.map((agent, idx) => renderAgentCard(agent, idx, true))}
          </div>
        </section>
      )}

      <section className="panel">
        <h2>Built-in Cloud / App Agents</h2>
        <p className="muted">
          Server-side fallback agents configured on your Monty backend Worker. Retire any built-in
          cloud agent here to stop Monty from calling it.
        </p>
        {cloudLoading ? (
          <p className="muted">Checking built-in cloud agents…</p>
        ) : !cloudAgents.length ? (
          <p className="muted">
            Not connected to a hosted Worker backend on this screen. Built-in free models remain
            inactive unless connected.
          </p>
        ) : (
          <div className="ai-agent-list">
            {cloudAgents.map((agent) => (
              <div
                key={agent.id}
                className={'ai-agent-card ' + (agent.retired || !agent.configured ? 'is-retired' : '')}
              >
                <div className="ai-agent-top">
                  <div className="ai-agent-meta">
                    <span className={'priority-pill ' + (agent.retired ? 'retired' : '')}>
                      {!agent.configured ? 'Not set' : agent.retired ? 'Retired' : 'Active'}
                    </span>
                    <div>
                      <strong>{agent.name}</strong>
                      <small className="muted">{agent.costLabel}</small>
                    </div>
                  </div>
                  {agent.configured && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => void toggleCloudRetire(agent.id, !agent.retired)}
                    >
                      {agent.retired ? <Play size={14} /> : <Pause size={14} />}
                      {agent.retired ? 'Reactivate' : 'Retire'}
                    </button>
                  )}
                </div>
                {agent.models.length > 0 && (
                  <details className="agent-status-trace">
                    <summary>Built-in models ({agent.models.length})</summary>
                    <p>
                      <code>{agent.models.join(', ')}</code>
                    </p>
                  </details>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Fallback &amp; Timeout Behavior</h2>
        <div className="ai-prefs-row">
          <label className="field">
            Agent timeout (seconds)
            <select
              aria-label="Agent timeout seconds"
              value={prefs.timeoutSeconds}
              onChange={(e) => void updateAiPreferences({ timeoutSeconds: Number(e.target.value) })}
            >
              {[30, 45, 60, 90, 120].map((s) => (
                <option key={s} value={s}>
                  {s}s per attempt
                </option>
              ))}
            </select>
          </label>
          <div className="review-toggle settings-toggle">
            <label>
              <span>
                Retry once before switching
                <small>
                  Retries transient failures/timeouts once, then switches to next model &amp; agent
                </small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={prefs.retryOnce}
                onChange={(e) => void updateAiPreferences({ retryOnce: e.target.checked })}
              />
            </label>
          </div>
        </div>
      </section>
    </div>
  );
}
