import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  AI_PROVIDERS,
  getProviderSpec,
  searchProviders,
  type ProviderId,
} from '../../shared/ai-providers';
import {
  addOrUpdateAgent,
  removeAgent,
  saveAiVault,
  updateAiPreferences,
  useAiVault,
  type ConfiguredAgent,
} from '../services/aiKeys';
import { testAgentConnection } from '../services/aiTransport';

export function AiProvidersSettings({ notify }: { notify: (msg: string) => void }) {
  const { agents, prefs } = useAiVault();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [providerQuery, setProviderQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [providerId, setProviderId] = useState<ProviderId>('gemini');
  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState('gemini-flash-latest');
  const [baseUrl, setBaseUrl] = useState('');
  const [showBaseUrl, setShowBaseUrl] = useState(false);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [draftTest, setDraftTest] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const spec = getProviderSpec(providerId);
  const filteredProviders = useMemo(() => searchProviders(providerQuery), [providerQuery]);

  function openNewForm() {
    setEditingId(null);
    setProviderId('gemini');
    setLabel('');
    setApiKey('');
    setShowKey(false);
    setModel(getProviderSpec('gemini').defaultModel);
    setBaseUrl('');
    setShowBaseUrl(false);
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
    setModel(agent.model);
    setBaseUrl(agent.baseUrl ?? '');
    setShowBaseUrl(!!agent.baseUrl || agent.providerId === 'custom');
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
    setShowBaseUrl(id === 'custom');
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
        priority: spec.priorityRank * 10,
      };
      const res = await testAgentConnection(candidate);
      setDraftTest({
        ok: res.ok,
        message: res.ok
          ? `Working · ${res.modelUsed} (${res.latencyMs}ms)`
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
    await addOrUpdateAgent({
      id: editingId ?? undefined,
      providerId,
      label: label.trim() || spec.name,
      apiKey: apiKey.trim(),
      model: model.trim() || spec.defaultModel,
      baseUrl: baseUrl.trim() || undefined,
      enabled: existing?.enabled ?? true,
      priority: existing?.priority,
      lastTestedAt: draftTest ? Date.now() : existing?.lastTestedAt,
      lastTestOk: draftTest ? draftTest.ok : existing?.lastTestOk,
      lastTestMessage: draftTest ? draftTest.message : existing?.lastTestMessage,
    });
    setFormOpen(false);
    setEditingId(null);
    notify(`${spec.name} saved on this device.`);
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
    if (target < 0 || target >= agents.length) return;
    const reordered = [...agents];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    const updated = reordered.map((item, idx) => ({ ...item, priority: (idx + 1) * 10 }));
    await saveAiVault({ agents: updated, prefs });
  }

  return (
    <section className="panel ai-providers-panel" aria-label="AI Providers and API keys">
      <div className="card-heading">
        <div>
          <h2>
            <Bot size={18} aria-hidden="true" /> AI Providers &amp; API Keys
          </h2>
          <p className="muted">
            Add keys for Gemini, ChatGPT, Claude, SuperGrok, GitHub Copilot, OpenRouter, OpenCode,
            or any OpenAI-compatible API. Stored only on this device.
          </p>
        </div>
        {!formOpen && (
          <button type="button" className="primary" onClick={openNewForm}>
            <Plus size={16} /> Add API key
          </button>
        )}
      </div>

      {formOpen && (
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
                <span>
                  <strong>{spec.name}</strong>
                  <small className="muted">
                    {' '}
                    · Priority tier #{spec.priorityRank} ({spec.vendor})
                  </small>
                </span>
                <ChevronDown size={17} />
              </button>
              {dropdownOpen && (
                <div className="provider-dropdown" role="listbox" aria-label="AI provider list">
                  <div className="search-input provider-search">
                    <Search size={16} aria-hidden="true" />
                    <input
                      aria-label="Search AI providers"
                      placeholder="Search Gemini, Claude, ChatGPT, Grok, Copilot, OpenCode…"
                      value={providerQuery}
                      onChange={(e) => setProviderQuery(e.target.value)}
                      autoFocus
                    />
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
                        <div>
                          <strong>{p.name}</strong>
                          <small className="muted">
                            {p.vendor} · Tier #{p.priorityRank}
                          </small>
                        </div>
                        {p.id === providerId && <Check size={16} aria-hidden="true" />}
                      </button>
                    ))}
                    {!filteredProviders.length && (
                      <p className="muted provider-empty">No matching provider found. Choose Custom.</p>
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

          <div className="field">
            <span>Model ID</span>
            <div className="model-chip-row">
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
              placeholder={spec.defaultModel}
              value={model}
              onChange={(e) => {
                setModel(e.target.value);
                setDraftTest(null);
              }}
              spellCheck={false}
              autoCapitalize="none"
            />
          </div>

          <div className="ai-advanced-row">
            <label className="field">
              Nickname (optional)
              <input
                type="text"
                placeholder={spec.name}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
            {!showBaseUrl && (
              <button
                type="button"
                className="text-button"
                onClick={() => setShowBaseUrl(true)}
              >
                Override endpoint URL
              </button>
            )}
          </div>

          {showBaseUrl && (
            <label className="field">
              Base Endpoint URL (HTTPS)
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
          )}

          {draftTest && (
            <div
              role="status"
              className={'ai-test-result ' + (draftTest.ok ? 'ok' : 'error')}
            >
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
      )}

      {agents.length > 0 && (
        <div className="ai-agent-list">
          {agents.map((agent, index) => {
            const pSpec = getProviderSpec(agent.providerId);
            const isTesting = testingId === agent.id;
            return (
              <div
                key={agent.id}
                className={'ai-agent-card ' + (!agent.enabled ? 'is-disabled' : '')}
              >
                <div className="ai-agent-top">
                  <div className="ai-agent-meta">
                    <span className="priority-pill">#{index + 1}</span>
                    <div>
                      <strong>{agent.label}</strong>
                      <small className="muted">
                        {pSpec.name} · <code>{agent.model}</code>
                      </small>
                    </div>
                  </div>
                  <div className="ai-agent-controls">
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={`Enable ${agent.label}`}
                      checked={agent.enabled}
                      onChange={(e) =>
                        void addOrUpdateAgent({ ...agent, enabled: e.target.checked })
                      }
                    />
                  </div>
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
                    disabled={index === agents.length - 1}
                    onClick={() => void movePriority(index, 1)}
                  >
                    <ArrowDown size={15} />
                  </button>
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
                    aria-label={`Remove ${agent.label}`}
                    onClick={() => void removeAgent(agent.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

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
              Retry once before switching<small>Cascade automatically to next priority agent if failed</small>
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
  );
}
