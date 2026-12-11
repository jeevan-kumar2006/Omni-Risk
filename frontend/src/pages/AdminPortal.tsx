import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Edit3,
  GitBranch,
  LifeBuoy,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Shield,
  Sun,
  Trash2,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { SupportCenter } from '../components/SupportCenter';
import { useAuth } from '../context/AuthContext';
import type {
  GuidelineClause,
  PolicyVersionItem,
  RoleType,
  UnderwriterSubmission,
  User,
} from '../types/omniRisk';

const CLAUSE_PARAM_KEYS: Record<string, string[]> = {
  'CL-1.1': ['bsus_max_inr', 'blus_max_inr', 'iar_min_inr', 'bsus_deductible_inr', 'blus_deductible_inr', 'sfsp_deductible_inr', 'iar_deductible_inr'],
  'CL-1.2': ['bsus_blus_underinsurance_tolerance_pct', 'sfsp_iar_underinsurance_tolerance_pct'],
  'CL-2.1': ['expired_noc_max_days'],
  'CL-2.2': ['sprinkler_mandatory_area_sqft'],
  'CL-4.2': ['rcc_max_age_years', 'non_rcc_max_age_years'],
  'CL-5.1': ['high_loss_ratio_count_3yr', 'decline_loss_ratio_count_3yr', 'high_loss_pct_of_sum_insured', 'skipped_claims_min_deductible_inr'],
  'CL-7.1': ['skipped_docs_risk_floor'],
};

function getInitials(name?: string | null): string {
  if (!name) return 'AD';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export function AdminPortal() {
  const { user, logout } = useAuth();
  const [tab, setTab] = useState<'guidelines' | 'versions' | 'users' | 'support' | 'submissions'>('guidelines');
  const [clauses, setClauses] = useState<GuidelineClause[]>([]);
  const [versions, setVersions] = useState<PolicyVersionItem[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [submissions, setSubmissions] = useState<UnderwriterSubmission[]>([]);
  const [adminNotesBySub, setAdminNotesBySub] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<GuidelineClause | null>(null);
  const [editingParams, setEditingParams] = useState<Record<string, string>>({});
  const [resetOnUpload, setResetOnUpload] = useState(false);
  const [showNewUserModal, setShowNewUserModal] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    full_name: '',
    email: '',
    password: '',
    role: 'UNDERWRITER' as RoleType,
  });
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('omni_risk_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('omni_risk_theme', next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const loadData = async () => {
    setErrorMsg(null);
    try {
      const [gList, uList, pList, sList] = await Promise.all([
        apiClient.listGuidelines(),
        apiClient.listUsers(),
        apiClient.listPolicyVersions(),
        apiClient.listAdminSubmissions().catch(() => []),
      ]);
      setClauses(gList);
      setUsers(uList);
      setVersions(pList);
      setSubmissions(sList);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load admin portal data');
    }
  };

  const handleReviewSubmission = async (
    subId: string,
    status: 'ADMIN_APPROVED' | 'ADMIN_RETURNED'
  ) => {
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await apiClient.reviewAdminSubmission(subId, {
        status,
        admin_notes: (adminNotesBySub[subId] || '').trim(),
      });
      setSubmissions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setStatusMsg(`Submission for ${updated.client_name} marked ${status.replace('_', ' ')}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update submission status');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const activeVersion = versions.find((v) => v.is_active) || versions[0];

  const openEditClause = (clause: GuidelineClause) => {
    setEditing({ ...clause });
    const keys = CLAUSE_PARAM_KEYS[clause.clause_id.toUpperCase()] || [];
    const init: Record<string, string> = {};
    for (const k of keys) {
      const val = activeVersion?.parameters_json?.[k];
      init[k] = val !== undefined ? String(val) : '';
    }
    setEditingParams(init);
  };

  const handleSaveClause = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);

    const paramKeys = CLAUSE_PARAM_KEYS[editing.clause_id.toUpperCase()] || [];
    const paramsPayload: Record<string, number> = {};
    for (const k of paramKeys) {
      const raw = (editingParams[k] || '').trim();
      if (raw !== '') {
        paramsPayload[k] = Number(raw);
      }
    }

    try {
      await apiClient.updateGuidelineClause(editing.clause_id, {
        title: editing.title,
        category: editing.category,
        irdai_product_tier: editing.irdai_product_tier,
        effective_date: editing.effective_date,
        source_document: editing.source_document,
        document: editing.document,
        ...(Object.keys(paramsPayload).length > 0 ? { parameters: paramsPayload } : {}),
      });
      setStatusMsg(
        `Clause ${editing.clause_id} updated live in ChromaDB 'global_indian_pc_rules'${
          Object.keys(paramsPayload).length > 0 ? ' with validated deterministic policy parameters' : ''
        }.`
      );
      setEditing(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update clause');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClause = async (clauseId: string) => {
    if (!window.confirm(`Delete clause ${clauseId} from ChromaDB 'global_indian_pc_rules'?`)) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiClient.deleteGuidelineClause(clauseId);
      setStatusMsg(`Clause ${clauseId} removed from ChromaDB.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete clause');
    } finally {
      setSaving(false);
    }
  };

  const handleManualUpload = async (file: File | undefined) => {
    if (!file) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiClient.uploadGuidelineManual(file, resetOnUpload);
      setStatusMsg(`Ingested ${res.clauses_ingested} clauses from '${res.source_document}' into ChromaDB.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Manual upload failed');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPolicy = async () => {
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const ver = await apiClient.resetPolicyVersions();
      setStatusMsg(`Active underwriting parameters reset to authoritative defaults (${ver.version_tag}).`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Policy reset failed');
    } finally {
      setSaving(false);
    }
  };

  const handleReconcileVectors = async () => {
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiClient.reconcileVectors();
      setStatusMsg(
        `Vector reconciliation checked ${res.checked_steps} steps: ${res.reconciled_steps} reconciled, ${res.failed_steps} failed.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Vector reconciliation failed');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const created = await apiClient.createUser(newUserForm);
      setStatusMsg(`Created ${created.role} account for ${created.email}.`);
      setNewUserForm({ full_name: '', email: '', password: '', role: 'UNDERWRITER' });
      setShowNewUserModal(false);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create user');
    } finally {
      setSaving(false);
    }
  };

  const filtered = clauses.filter(
    (c) =>
      c.clause_id.toLowerCase().includes(search.toLowerCase()) ||
      c.title.toLowerCase().includes(search.toLowerCase()) ||
      c.category.toLowerCase().includes(search.toLowerCase()) ||
      c.document.toLowerCase().includes(search.toLowerCase())
  );

  const tabBreadcrumb =
    tab === 'guidelines'
      ? 'Rulebook Governance'
      : tab === 'versions'
        ? 'Policy Versions'
        : tab === 'support'
          ? 'Support Tickets'
          : tab === 'submissions'
            ? 'Submissions Queue'
            : 'Users & Audits';

  return (
    <div
      data-theme={theme}
      className="min-h-screen flex flex-col bg-[#0B0B0D] text-[#F4F4F5] transition-colors"
    >
      {/* Top Navigation Bar */}
      <header className="h-14 sticky top-0 z-30 bg-[#111114] border-b border-[#232329] px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-[#E84C3D] to-[#FF5A4E] flex items-center justify-center shrink-0 coral-glow">
            <Shield className="w-3.5 h-3.5 text-white" />
          </div>
          <span className="font-display text-sm font-bold tracking-tight text-[#F4F4F5] whitespace-nowrap">
            Omni Risk <span className="text-[#71717A] font-medium">· Admin</span>
          </span>
          <span className="bg-[#2A1517] text-[#FF6B6B] border border-[#4A2024] text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0">
            BETA
          </span>
          <span className="text-[#71717A] text-xs hidden sm:inline">/</span>
          <span className="text-xs font-medium text-[#A1A1AA] truncate hidden sm:inline">{tabBreadcrumb}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#18181D] border border-[#2A2A32] hover:bg-[#1E1E25] text-[#A1A1AA] hover:text-[#F4F4F5] transition"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-[#F5A623]" /> : <Moon className="w-4 h-4 text-[#475569]" />}
          </button>

          <div className="inline-flex items-center gap-1.5 bg-[#18181D] border border-[#2A2A32] rounded-lg px-2.5 py-1 text-xs">
            <Wallet className="w-3.5 h-3.5 text-[#E84C3D]" />
            <span className="font-display font-semibold tabular-nums text-[#F4F4F5]">₹0</span>
          </div>

          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#F5A623]/30 to-[#1E1E25] border border-[#F5A623]/40 flex items-center justify-center text-[10px] font-mono font-bold text-[#F5A623]">
            {getInitials(user?.full_name)}
          </div>

          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* Left Collapsible Sidebar */}
        <aside
          className={`${
            sidebarCollapsed ? 'w-16' : 'w-60'
          } sticky top-14 h-[calc(100vh-3.5rem)] bg-[#111114] border-r border-[#232329] flex flex-col justify-between shrink-0 transition-all duration-200`}
        >
          <div className="p-3 space-y-4">
            <div className="flex items-center justify-between px-1.5 pt-0.5">
              {!sidebarCollapsed && (
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
                  GOVERNANCE
                </span>
              )}
              <button
                type="button"
                onClick={() => setSidebarCollapsed((c) => !c)}
                className="p-1 rounded-md text-[#71717A] hover:text-[#F4F4F5] hover:bg-[#1E1E25] ml-auto"
              >
                {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
              </button>
            </div>

            <nav className="space-y-1">
              <button
                type="button"
                onClick={() => setTab('guidelines')}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  tab === 'guidelines'
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {tab === 'guidelines' && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <BookOpen className={`w-4 h-4 shrink-0 ${tab === 'guidelines' ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'}`} />
                {!sidebarCollapsed && (
                  <div>
                    <div className="text-xs font-semibold">Rulebook</div>
                    <div className="text-[10px] font-mono text-[#71717A]">{clauses.length} clauses</div>
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setTab('versions')}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  tab === 'versions'
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {tab === 'versions' && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <GitBranch className={`w-4 h-4 shrink-0 ${tab === 'versions' ? 'text-[#F5A623]' : 'text-[#A1A1AA]'}`} />
                {!sidebarCollapsed && (
                  <div>
                    <div className="text-xs font-semibold">Policy Versions</div>
                    <div className="text-[10px] font-mono text-[#71717A]">{versions.length} snapshots</div>
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setTab('users')}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  tab === 'users'
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {tab === 'users' && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <Users className={`w-4 h-4 shrink-0 ${tab === 'users' ? 'text-[#22C55E]' : 'text-[#A1A1AA]'}`} />
                {!sidebarCollapsed && (
                  <div>
                    <div className="text-xs font-semibold">Users &amp; Audits</div>
                    <div className="text-[10px] font-mono text-[#71717A]">{users.length} accounts</div>
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setTab('support')}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  tab === 'support'
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {tab === 'support' && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <LifeBuoy className={`w-4 h-4 shrink-0 ${tab === 'support' ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'}`} />
                {!sidebarCollapsed && (
                  <div>
                    <div className="text-xs font-semibold">Support Tickets</div>
                    <div className="text-[10px] font-mono text-[#71717A]">Escalation queue</div>
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setTab('submissions')}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  tab === 'submissions'
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {tab === 'submissions' && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <Send className={`w-4 h-4 shrink-0 ${tab === 'submissions' ? 'text-[#22C55E]' : 'text-[#A1A1AA]'}`} />
                {!sidebarCollapsed && (
                  <div>
                    <div className="text-xs font-semibold">Submissions Queue</div>
                    <div className="text-[10px] font-mono text-[#71717A]">{submissions.length} files</div>
                  </div>
                )}
              </button>
            </nav>
          </div>

          <div className="border-t border-[#232329] p-3 space-y-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#F5A623] to-[#E84C3D] flex items-center justify-center text-[11px] font-mono font-bold text-white shrink-0">
                {getInitials(user?.full_name)}
              </div>
              {!sidebarCollapsed && (
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[#F4F4F5] truncate">{user?.full_name}</div>
                  <div className="text-[11px] text-[#71717A] truncate">{user?.email}</div>
                </div>
              )}
            </div>
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={logout}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[11px] font-medium text-[#A1A1AA] hover:text-[#F4F4F5] transition"
              >
                <LogOut className="w-3 h-3" /> Sign out
              </button>
            )}
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 p-6 space-y-5 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-xl font-bold text-[#F4F4F5]">{tabBreadcrumb}</h1>
              <p className="text-xs text-[#71717A] mt-0.5">
                Zero-Code ChromaDB Rulebook &amp; Policy Parameter Governance (<code className="font-mono text-[#FF6B6B]">global_indian_pc_rules</code>)
              </p>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              {tab === 'guidelines' && (
                <>
                  <label className="flex items-center gap-1.5 text-xs text-[#A1A1AA] bg-[#16161B] px-3 py-2 rounded-lg border border-[#2A2A32] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resetOnUpload}
                      onChange={(e) => setResetOnUpload(e.target.checked)}
                      className="rounded border-[#2A2A32] bg-[#0B0B0D] text-[#E84C3D]"
                    />
                    Replace existing
                  </label>
                  <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] hover:brightness-110 text-white text-xs font-semibold coral-glow">
                    <Upload className="w-3.5 h-3.5" />
                    {saving ? 'Ingesting...' : 'Upload Manual (.md / .pdf)'}
                    <input
                      type="file"
                      accept=".md,.txt,.pdf"
                      className="hidden"
                      disabled={saving}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        void handleManualUpload(f);
                      }}
                    />
                  </label>
                </>
              )}
              {tab === 'versions' && (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleReconcileVectors()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#2A2A32] bg-[#16161B] hover:bg-[#1E1E25] text-xs font-semibold text-[#E4E4E7]"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#22C55E]" /> Reconcile Client Vectors
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleResetPolicy()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F5A623] hover:brightness-110 text-[#0B0B0D] text-xs font-bold"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset Parameters to Defaults
                  </button>
                </>
              )}
              {tab === 'users' && (
                <button
                  type="button"
                  onClick={() => setShowNewUserModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] hover:brightness-110 text-white text-xs font-semibold coral-glow"
                >
                  <Plus className="w-3.5 h-3.5" /> Create User
                </button>
              )}
            </div>
          </div>

          {/* Segmented Pill Tab Switcher */}
          <div className="bg-[#141418] border border-[#26262C] p-1 rounded-lg inline-flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setTab('guidelines')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-display font-semibold flex items-center gap-1.5 transition ${
                tab === 'guidelines'
                  ? 'bg-[#09090B] text-[#F4F4F5] border border-[#2F2F38] shadow-sm'
                  : 'text-[#8E8E98] hover:text-[#F4F4F5]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 text-[#E84C3D]" /> Rulebook ({clauses.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('versions')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-display font-semibold flex items-center gap-1.5 transition ${
                tab === 'versions'
                  ? 'bg-[#09090B] text-[#F4F4F5] border border-[#2F2F38] shadow-sm'
                  : 'text-[#8E8E98] hover:text-[#F4F4F5]'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5 text-[#F5A623]" /> Policy Versions ({versions.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('users')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-display font-semibold flex items-center gap-1.5 transition ${
                tab === 'users'
                  ? 'bg-[#09090B] text-[#F4F4F5] border border-[#2F2F38] shadow-sm'
                  : 'text-[#8E8E98] hover:text-[#F4F4F5]'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-[#22C55E]" /> Users &amp; Audits ({users.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('submissions')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-display font-semibold flex items-center gap-1.5 transition ${
                tab === 'submissions'
                  ? 'bg-[#09090B] text-[#F4F4F5] border border-[#2F2F38] shadow-sm'
                  : 'text-[#8E8E98] hover:text-[#F4F4F5]'
              }`}
            >
              <Send className="w-3.5 h-3.5 text-[#3B82F6]" /> Submissions Queue ({submissions.length})
            </button>
          </div>

          {statusMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
              {statusMsg}
            </div>
          )}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          {tab === 'guidelines' && (
            <div className="bg-[#121216] border border-[#232329] rounded-xl p-5 space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 text-[#71717A] absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by clause_id (e.g. CL-4.2), category, or rule threshold..."
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#141418] text-[#F4F4F5] placeholder-[#71717A] border border-[#26262C] rounded-xl focus:border-[#E84C3D] outline-none transition"
                />
              </div>

              <div className="grid grid-cols-1 gap-3">
                {filtered.map((clause) => (
                  <div key={clause.id} className="bg-[#141418] rounded-xl border border-[#26262C] p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#2A1517] text-[#FF6B6B] border border-[#4A2024]">
                          {clause.clause_id}
                        </span>
                        <h3 className="text-sm font-bold text-[#F4F4F5]">{clause.title}</h3>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#18181D] text-[#A1A1AA] border border-[#2A2A32]">
                          {clause.category}
                        </span>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#16161B] text-[#F4F4F5] border border-[#2A2A32] font-semibold">
                          {clause.irdai_product_tier}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditClause(clause)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2A2A32] bg-[#16161B] hover:bg-[#1E1E25] hover:border-[#3A3A44] text-xs font-semibold text-[#E4E4E7] transition"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[#E84C3D]" /> Edit Clause Live
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteClause(clause.clause_id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 text-xs font-semibold transition"
                          title="Delete clause from ChromaDB"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <pre className="whitespace-pre-wrap font-sans text-xs text-[#D4D4D8] bg-[#0B0B0D] p-3 rounded-lg border border-[#232329]">
                      {clause.document}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'versions' && (
            <div className="bg-[#121216] border border-[#232329] rounded-xl p-5 space-y-3">
              {versions.length === 0 ? (
                <div className="bg-[#141418] rounded-xl border border-[#26262C] p-6 text-xs text-[#71717A]">
                  No policy versions recorded yet.
                </div>
              ) : (
                versions.map((ver) => (
                  <div
                    key={ver.id}
                    className={`bg-[#141418] rounded-xl border p-4 space-y-2.5 ${
                      ver.is_active ? 'border-emerald-500/45 ring-1 ring-emerald-500/20' : 'border-[#26262C]'
                    }`}
                  >
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#18181D] border border-[#2A2A32] text-[#F4F4F5]">
                          {ver.version_tag}
                        </span>
                        {ver.is_active && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/15 text-[#22C55E] border border-emerald-500/30">
                            ACTIVE
                          </span>
                        )}
                        <span className="text-xs text-[#A1A1AA]">Effective: {ver.effective_date}</span>
                      </div>
                      <span className="text-[11px] font-mono text-[#71717A]">
                        {ver.updated_by || 'system'} • {new Date(ver.created_at).toLocaleString()}
                      </span>
                    </div>
                    {ver.change_note && <p className="text-xs text-[#D4D4D8]">{ver.change_note}</p>}
                    <pre className="text-[11px] font-mono bg-[#0B0B0D] text-[#22C55E] border border-[#232329] rounded-lg p-3 overflow-x-auto">
                      {JSON.stringify(ver.parameters_json, null, 2)}
                    </pre>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'support' && (
            <SupportCenter isAdmin={true} />
          )}

          {tab === 'submissions' && (
            <div className="bg-[#121216] border border-[#232329] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#232329] bg-[#141418] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Send className="w-4 h-4 text-[#22C55E]" />
                  <h2 className="text-sm font-display font-semibold text-[#F4F4F5]">
                    Underwriter File Submissions ({submissions.length})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => void loadData()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-xs text-[#A1A1AA]"
                >
                  <RefreshCw className="w-3 h-3" /> Refresh
                </button>
              </div>

              {submissions.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#71717A]">
                  No underwriter submissions yet. Files submitted via &quot;Submit to Admin&quot; appear here.
                </div>
              ) : (
                <div className="divide-y divide-[#232329]">
                  {submissions.map((sub) => (
                    <div key={sub.id} className="p-5 space-y-3 hover:bg-[#18181D] transition">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-[#F4F4F5]">
                              {sub.client_name}
                            </span>
                            {sub.recommended_irdai_product && (
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#1C1C22] border border-[#2A2A32] text-[#D4D4D8]">
                                {sub.recommended_irdai_product} · {sub.overall_risk_tier || 'Assessed'}
                              </span>
                            )}
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B]">
                              {sub.decision.replace(/_/g, ' ')}
                            </span>
                            <span
                              className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                                sub.status === 'ADMIN_APPROVED'
                                  ? 'bg-emerald-500/15 border-emerald-500/30 text-[#22C55E]'
                                  : sub.status === 'ADMIN_RETURNED'
                                    ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                                    : 'bg-[#F5A623]/15 border-[#F5A623]/30 text-[#F5A623]'
                              }`}
                            >
                              {sub.status}
                            </span>
                          </div>
                          <div className="text-xs text-[#71717A]">
                            Submitted by <span className="text-[#A1A1AA]">{sub.underwriter_name}</span> ({sub.underwriter_email}) ·{' '}
                            {new Date(sub.submitted_at).toLocaleString()}
                          </div>
                          {sub.remarks && (
                            <p className="text-xs text-[#D4D4D8] bg-[#0B0B0D] border border-[#232329] rounded-lg p-2.5 mt-1">
                              {sub.remarks}
                            </p>
                          )}
                          {sub.admin_notes && (
                            <p className="text-[11px] text-[#22C55E] font-mono">
                              Admin Note ({sub.reviewed_by}): {sub.admin_notes}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={adminNotesBySub[sub.id] ?? ''}
                          onChange={(e) =>
                            setAdminNotesBySub((prev) => ({ ...prev, [sub.id]: e.target.value }))
                          }
                          placeholder="Optional Admin review notes..."
                          className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg bg-[#0B0B0D] border border-[#2A2A32] focus:border-[#E84C3D] focus:outline-none text-xs text-[#F4F4F5]"
                        />
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleReviewSubmission(sub.id, 'ADMIN_APPROVED')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#22C55E] hover:brightness-110 text-[#0B0B0D] text-xs font-bold transition disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleReviewSubmission(sub.id, 'ADMIN_RETURNED')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2A1517] hover:bg-[#3A1B1E] border border-[#4A2024] text-[#FF6B6B] text-xs font-semibold transition disabled:opacity-50"
                        >
                          Return
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'users' && (
            <div className="bg-[#121216] rounded-xl border border-[#232329] overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#141418] text-[#71717A] font-mono text-[11px] uppercase tracking-wider border-b border-[#232329]">
                  <tr>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Clients</th>
                    <th className="px-4 py-3">Assessments</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#232329]">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-[#18181D] transition">
                      <td className="px-4 py-3 font-semibold text-[#F4F4F5]">{u.full_name}</td>
                      <td className="px-4 py-3 text-[#A1A1AA] font-mono">{u.email}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold border ${
                            u.role === 'ADMIN'
                              ? 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30'
                              : 'bg-[#2A1517] text-[#FF6B6B] border-[#4A2024]'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[#F4F4F5]">{u.client_count}</td>
                      <td className="px-4 py-3 font-mono text-[#F4F4F5]">{u.assessment_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </main>
      </div>

      {/* Live Clause Editor Modal */}
      {editing && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto">
          <form
            onSubmit={handleSaveClause}
            className="bg-[#141418] rounded-xl border border-[#26262C] max-w-2xl w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#F4F4F5]">
                Live Edit Clause <span className="font-mono text-[#FF6B6B]">{editing.clause_id}</span>
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-[#71717A] hover:text-[#F4F4F5]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-[#A1A1AA] block mb-1">Title</label>
                <input
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  className="w-full px-3 py-2 border border-[#2A2A32] bg-[#16161B] text-[#F4F4F5] rounded-lg outline-none focus:border-[#E84C3D]"
                  required
                />
              </div>
              <div>
                <label className="font-semibold text-[#A1A1AA] block mb-1">IRDAI Product Tier</label>
                <select
                  value={editing.irdai_product_tier}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      irdai_product_tier: e.target.value as GuidelineClause['irdai_product_tier'],
                    })
                  }
                  className="w-full px-3 py-2 border border-[#2A2A32] rounded-lg bg-[#16161B] text-[#F4F4F5] outline-none focus:border-[#E84C3D]"
                >
                  <option value="ALL">ALL</option>
                  <option value="BSUS">BSUS</option>
                  <option value="BLUS">BLUS</option>
                  <option value="SFSP">SFSP</option>
                  <option value="IAR">IAR</option>
                </select>
              </div>
            </div>

            {Object.keys(editingParams).length > 0 && (
              <div className="p-3 rounded-lg bg-[#111114] border border-[#232329] space-y-2">
                <div className="text-xs font-bold text-[#FF6B6B]">
                  Validated Deterministic Policy Parameters ({editing.clause_id})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {Object.entries(editingParams).map(([key, val]) => (
                    <div key={key}>
                      <label className="font-mono text-[11px] text-[#A1A1AA] block mb-0.5">{key}</label>
                      <input
                        type="number"
                        step="any"
                        value={val}
                        onChange={(e) => setEditingParams({ ...editingParams, [key]: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-[#2A2A32] rounded bg-[#16161B] text-[#F4F4F5] font-mono outline-none focus:border-[#E84C3D]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="font-semibold text-[#A1A1AA] text-xs block mb-1">
                Clause Text &amp; Quantitative Thresholds (Markdown)
              </label>
              <textarea
                rows={9}
                value={editing.document}
                onChange={(e) => setEditing({ ...editing, document: e.target.value })}
                className="w-full font-mono text-xs p-3 bg-[#0B0B0D] text-[#E4E4E7] border border-[#232329] rounded-lg outline-none focus:border-[#E84C3D]"
                required
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-3.5 py-2 text-xs font-semibold text-[#A1A1AA] bg-[#16161B] rounded-lg border border-[#2A2A32]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] hover:brightness-110 rounded-lg coral-glow"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Re-indexing...' : 'Save & Publish Policy Update'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create User Modal */}
      {showNewUserModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateUser}
            className="bg-[#141418] rounded-xl border border-[#26262C] max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#F4F4F5]">Create Underwriter / Admin User</h3>
              <button
                type="button"
                onClick={() => setShowNewUserModal(false)}
                className="text-[#71717A] hover:text-[#F4F4F5]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <input
                type="text"
                required
                placeholder="Full Name"
                value={newUserForm.full_name}
                onChange={(e) => setNewUserForm({ ...newUserForm, full_name: e.target.value })}
                className="w-full px-3 py-2 bg-[#16161B] text-[#F4F4F5] placeholder-[#71717A] border border-[#2A2A32] rounded-lg outline-none focus:border-[#E84C3D]"
              />
              <input
                type="email"
                required
                placeholder="Email (e.g. ananya@omnirisk.in)"
                value={newUserForm.email}
                onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                className="w-full px-3 py-2 bg-[#16161B] text-[#F4F4F5] placeholder-[#71717A] border border-[#2A2A32] rounded-lg outline-none focus:border-[#E84C3D]"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="Password (>=8 chars, upper, lower, digit)"
                value={newUserForm.password}
                onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                className="w-full px-3 py-2 bg-[#16161B] text-[#F4F4F5] placeholder-[#71717A] border border-[#2A2A32] rounded-lg outline-none focus:border-[#E84C3D]"
              />
              <select
                value={newUserForm.role}
                onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value as RoleType })}
                className="w-full px-3 py-2 border border-[#2A2A32] rounded-lg bg-[#16161B] text-[#F4F4F5] outline-none focus:border-[#E84C3D]"
              >
                <option value="UNDERWRITER">UNDERWRITER</option>
                <option value="ADMIN">ADMIN</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewUserModal(false)}
                className="px-3.5 py-2 text-xs font-semibold text-[#A1A1AA] bg-[#16161B] rounded-lg border border-[#2A2A32]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] hover:brightness-110 rounded-lg coral-glow"
              >
                Create User
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
