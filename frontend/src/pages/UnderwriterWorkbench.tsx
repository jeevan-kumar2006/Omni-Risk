import React, { useEffect, useState } from 'react';
import {
  Building,
  Code2,
  ExternalLink,
  FileCheck2,
  FileJson,
  History,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { API_BASE_URL, apiClient } from '../api/client';
import { AssessmentHistoryPanel } from '../components/AssessmentHistoryPanel';
import { JsonImportModal } from '../components/JsonImportModal';
import { LiveJsonInspector } from '../components/LiveJsonInspector';
import { OnboardingWizard } from '../components/OnboardingWizard';
import { PolicyEvidencePanel } from '../components/PolicyEvidencePanel';
import { RiskScorecard } from '../components/RiskScorecard';
import { useAuth } from '../context/AuthContext';
import type { ClientDetail, ClientSummary, IndianRiskBrief } from '../types/omniRisk';

const TIER_PILL: Record<string, string> = {
  Low: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  Moderate: 'bg-amber-100 text-amber-800 border-amber-200',
  High: 'bg-orange-100 text-orange-800 border-orange-200',
  Decline: 'bg-rose-100 text-rose-800 border-rose-200',
};

export function UnderwriterWorkbench() {
  const { user, logout } = useAuth();
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [clientDetail, setClientDetail] = useState<ClientDetail | null>(null);
  const [activeTab, setActiveTab] = useState<'scorecard' | 'onboarding' | 'inspector' | 'history'>('scorecard');
  const [brief, setBrief] = useState<IndianRiskBrief | null>(null);
  const [isWhatIfPreview, setIsWhatIfPreview] = useState(false);
  const [highlightedClauseId, setHighlightedClauseId] = useState<string | null>(null);
  const [assessing, setAssessing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [loadingClients, setLoadingClients] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);
  const [showJsonImport, setShowJsonImport] = useState(false);
  const [confirmDeleteClient, setConfirmDeleteClient] = useState<ClientSummary | null>(null);
  const [newClientName, setNewClientName] = useState('');

  useEffect(() => {
    if (!assessing) {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec((Date.now() - startedAt) / 1000);
    }, 100);
    return () => window.clearInterval(timer);
  }, [assessing]);

  const refreshClients = async (selectId?: string) => {
    const list = await apiClient.listClients();
    setClients(list);
    const targetId = selectId || selectedId || (list[0]?.id ?? null);
    if (targetId && list.some((c) => c.id === targetId)) {
      setSelectedId(targetId);
    } else {
      setSelectedId(list[0]?.id ?? null);
    }
  };

  const loadClientDetail = async (id: string) => {
    setErrorMsg(null);
    setHighlightedClauseId(null);
    setIsWhatIfPreview(false);
    const detail = await apiClient.getClient(id);
    setClientDetail(detail);
    setBrief(detail.latest_assessment || null);
  };

  useEffect(() => {
    refreshClients()
      .catch((err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to load clients'))
      .finally(() => setLoadingClients(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedId) {
      loadClientDetail(selectedId).catch((err) =>
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load client details')
      );
    } else {
      setClientDetail(null);
      setBrief(null);
    }
  }, [selectedId]);

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientName.trim()) return;
    setErrorMsg(null);
    try {
      const created = await apiClient.createClient(newClientName.trim());
      setNewClientName('');
      setShowNewModal(false);
      await refreshClients(created.id);
      setActiveTab('onboarding');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create client');
    }
  };

  const handleConfirmDeleteClient = async () => {
    if (!confirmDeleteClient) return;
    try {
      await apiClient.deleteClient(confirmDeleteClient.id);
      setConfirmDeleteClient(null);
      await refreshClients();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete client');
    }
  };

  const handleRunAssessment = async () => {
    if (!clientDetail) return;
    setAssessing(true);
    setErrorMsg(null);
    setHighlightedClauseId(null);
    try {
      const result = await apiClient.assessClient(clientDetail.id);
      setIsWhatIfPreview(false);
      setBrief(result);
      setActiveTab('scorecard');
      await refreshClients(clientDetail.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Risk assessment failed');
    } finally {
      setAssessing(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      {/* Top Navbar */}
      <header className="bg-slate-900 text-white px-6 py-3 flex items-center justify-between border-b border-slate-800 print:hidden">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-600 rounded-lg">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold tracking-tight">Omni Risk</span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
                Underwriter Workbench
              </span>
            </div>
            <p className="text-[11px] text-slate-400">Indian Commercial P&amp;C Pre-Underwriting Copilot</p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <a
            href={`${API_BASE_URL}/docs`}
            target="_blank"
            rel="noreferrer"
            className="hidden sm:inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white"
          >
            Swagger /docs <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <div className="text-right">
            <div className="text-xs font-semibold">{user?.full_name}</div>
            <div className="text-[11px] text-slate-400">{user?.email}</div>
          </div>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row max-w-[1600px] w-full mx-auto">
        {/* Left Sidebar — Isolated Client Workspaces */}
        <aside className="w-full md:w-80 bg-white border-r border-slate-200 p-4 flex flex-col shrink-0 print:hidden">
          <div className="flex items-center justify-between mb-3 gap-1.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Clients ({clients.length})
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowJsonImport(true)}
                title="Import Normalized Profile JSON"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold"
              >
                <FileJson className="w-3.5 h-3.5" /> JSON
              </button>
              <button
                type="button"
                onClick={() => setShowNewModal(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> New
              </button>
            </div>
          </div>

          {loadingClients ? (
            <div className="text-xs text-slate-500 py-6 text-center">Loading client workspaces...</div>
          ) : (
            <div className="space-y-2 overflow-y-auto flex-1">
              {clients.map((c) => {
                const active = c.id === selectedId;
                return (
                  <div
                    key={c.id}
                    onClick={() => setSelectedId(c.id)}
                    className={`group p-3 rounded-xl border cursor-pointer transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-50/70 shadow-sm'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-bold text-slate-900 leading-snug">{c.display_name}</div>
                      {!c.slug && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteClient(c);
                          }}
                          className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-rose-600"
                          title="Delete custom client"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-1.5 flex-wrap">
                      <span className="text-[11px] text-slate-500">
                        {c.completed_steps}/4 steps{c.skipped_steps > 0 ? ` (${c.skipped_steps} skipped)` : ''}
                      </span>
                      <div className="flex items-center gap-1">
                        {c.latest_irdai_product && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold">
                            {c.latest_irdai_product}
                          </span>
                        )}
                        {c.latest_risk_tier && (
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold border ${
                              TIER_PILL[c.latest_risk_tier] || 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {c.latest_risk_tier}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 p-5 space-y-5 overflow-y-auto">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-2">
              <span>{errorMsg}</span>
              {clientDetail && (
                <button
                  type="button"
                  onClick={() => void handleRunAssessment()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-700 hover:bg-rose-800 text-white font-semibold shrink-0"
                >
                  <RefreshCw className="w-3 h-3" /> Retry
                </button>
              )}
            </div>
          )}

          {clientDetail ? (
            <>
              {/* Client Action Bar */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-4 print:hidden">
                <div>
                  <div className="flex items-center gap-2">
                    <Building className="w-4 h-4 text-indigo-600" />
                    <h1 className="text-lg font-bold text-slate-900">{clientDetail.display_name}</h1>
                  </div>
                  <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-500">
                    <span>
                      Client ID: <code className="font-mono">{clientDetail.id.slice(0, 8)}</code>
                    </span>
                    {clientDetail.slug && (
                      <span>
                        Scenario: <code className="font-mono">{clientDetail.slug}</code>
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 flex-wrap">
                  <div className="inline-flex bg-slate-100 p-1 rounded-lg flex-wrap">
                    <button
                      type="button"
                      onClick={() => setActiveTab('scorecard')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition ${
                        activeTab === 'scorecard' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" /> Scorecard
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('onboarding')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition ${
                        activeTab === 'onboarding' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      <FileCheck2 className="w-3.5 h-3.5" /> 4-Step Docs
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('inspector')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition ${
                        activeTab === 'inspector' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      <Code2 className="w-3.5 h-3.5" /> Live JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('history')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition ${
                        activeTab === 'history' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      <History className="w-3.5 h-3.5" /> History
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={assessing}
                    onClick={() => void handleRunAssessment()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold shadow-sm transition"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {assessing ? `Assessing (${elapsedSec.toFixed(1)}s)...` : 'Run Risk Assessment (<20s)'}
                  </button>
                </div>
              </div>

              {/* Workspace Body + Evidence Panel */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                <div className="xl:col-span-8 space-y-5">
                  {activeTab === 'onboarding' && (
                    <OnboardingWizard
                      client={clientDetail}
                      onClientUpdated={async () => {
                        await loadClientDetail(clientDetail.id);
                        await refreshClients(clientDetail.id);
                      }}
                    />
                  )}

                  {activeTab === 'inspector' && (
                    <LiveJsonInspector
                      client={clientDetail}
                      onUpdatedAndReassessed={async () => {
                        await loadClientDetail(clientDetail.id);
                      }}
                      onRunAssessment={handleRunAssessment}
                      onSimulatedWhatIf={(simBrief) => {
                        setIsWhatIfPreview(true);
                        setBrief(simBrief);
                        setActiveTab('scorecard');
                      }}
                      assessing={assessing}
                    />
                  )}

                  {activeTab === 'history' && (
                    <AssessmentHistoryPanel
                      clientId={clientDetail.id}
                      onLoadBrief={(histBrief) => {
                        setIsWhatIfPreview(false);
                        setBrief(histBrief);
                        setActiveTab('scorecard');
                      }}
                    />
                  )}

                  {activeTab === 'scorecard' &&
                    (brief ? (
                      <RiskScorecard
                        clientId={clientDetail.id}
                        clientName={clientDetail.display_name}
                        brief={brief}
                        isWhatIfPreview={isWhatIfPreview}
                        onSelectClause={(cid) => setHighlightedClauseId(cid)}
                      />
                    ) : (
                      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-3">
                        <Sparkles className="w-8 h-8 text-indigo-500 mx-auto" />
                        <h3 className="text-base font-bold text-slate-900">Ready for Pre-Underwriting Triage</h3>
                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                          Pre-extracted Step 1–4 JSON attributes are loaded. Click{' '}
                          <strong>Run Risk Assessment (&lt;20s)</strong> to evaluate deterministic policy rules, query
                          both ChromaDB namespaces, and generate a validated Indian Risk Brief.
                        </p>
                      </div>
                    ))}
                </div>

                <div className="xl:col-span-4 print:hidden">
                  <PolicyEvidencePanel
                    clauses={brief?.retrieved_evidence || []}
                    clientSnippets={brief?.client_evidence_snippets || []}
                    highlightedClauseId={highlightedClauseId}
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              Select a client workspace or create a new client to begin onboarding.
            </div>
          )}
        </main>
      </div>

      {/* New Client Modal */}
      {showNewModal && (
        <div className="fixed inset-0 bg-slate-950/50 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateClient}
            className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">Create Isolated Client Workspace</h3>
            <p className="text-xs text-slate-500">
              Scoped strictly to your underwriter account and isolated in ChromaDB by{' '}
              <code className="font-mono">client_id</code>.
            </p>
            <input
              type="text"
              required
              autoFocus
              value={newClientName}
              onChange={(e) => setNewClientName(e.target.value)}
              placeholder="e.g., Hassan Coffee Curing Works Pvt Ltd"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="px-3 py-2 text-xs font-semibold text-slate-600 rounded-lg border border-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
              >
                Create Client
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteClient && (
        <div className="fixed inset-0 bg-slate-950/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Confirm Workspace Deletion</h3>
            <p className="text-xs text-slate-600">
              Are you sure you want to permanently delete{' '}
              <strong>{confirmDeleteClient.display_name}</strong> along with all parsed steps, assessment audits, and
              binding conditions?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteClient(null)}
                className="px-3 py-2 text-xs font-semibold text-slate-600 rounded-lg border border-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteClient()}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg"
              >
                Delete Workspace
              </button>
            </div>
          </div>
        </div>
      )}

      {showJsonImport && (
        <JsonImportModal
          onClose={() => setShowJsonImport(false)}
          onImported={async (res) => {
            await refreshClients(res.client.id);
            setClientDetail(res.client);
            if (res.assessment) {
              setBrief(res.assessment);
              setActiveTab('scorecard');
            } else {
              setActiveTab('onboarding');
            }
          }}
        />
      )}
    </div>
  );
}
