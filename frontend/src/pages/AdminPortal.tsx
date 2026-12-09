import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Edit3,
  ExternalLink,
  GitBranch,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { API_BASE_URL, apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { GuidelineClause, PolicyVersionItem, RoleType, User } from '../types/omniRisk';

const CLAUSE_PARAM_KEYS: Record<string, string[]> = {
  'CL-1.1': ['bsus_max_inr', 'blus_max_inr', 'iar_min_inr', 'bsus_deductible_inr', 'blus_deductible_inr', 'sfsp_deductible_inr', 'iar_deductible_inr'],
  'CL-1.2': ['bsus_blus_underinsurance_tolerance_pct', 'sfsp_iar_underinsurance_tolerance_pct'],
  'CL-2.1': ['expired_noc_max_days'],
  'CL-2.2': ['sprinkler_mandatory_area_sqft'],
  'CL-4.2': ['rcc_max_age_years', 'non_rcc_max_age_years'],
  'CL-5.1': ['high_loss_ratio_count_3yr', 'decline_loss_ratio_count_3yr', 'high_loss_pct_of_sum_insured', 'skipped_claims_min_deductible_inr'],
  'CL-7.1': ['skipped_docs_risk_floor'],
};

export function AdminPortal() {
  const { user, logout } = useAuth();
  const [tab, setTab] = useState<'guidelines' | 'versions' | 'users'>('guidelines');
  const [clauses, setClauses] = useState<GuidelineClause[]>([]);
  const [versions, setVersions] = useState<PolicyVersionItem[]>([]);
  const [users, setUsers] = useState<User[]>([]);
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

  const loadData = async () => {
    setErrorMsg(null);
    try {
      const [gList, uList, pList] = await Promise.all([
        apiClient.listGuidelines(),
        apiClient.listUsers(),
        apiClient.listPolicyVersions(),
      ]);
      setClauses(gList);
      setUsers(uList);
      setVersions(pList);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load admin portal data');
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

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      <header className="bg-slate-900 text-white px-6 py-3 flex items-center justify-between border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-amber-600 rounded-lg">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold tracking-tight">Omni Risk</span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/30">
                Admin Guideline Portal
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Zero-Code ChromaDB Rulebook &amp; Policy Parameter Governance (<code className="font-mono">global_indian_pc_rules</code>)
            </p>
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

      <main className="max-w-6xl w-full mx-auto p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex bg-white border border-slate-200 p-1 rounded-lg shadow-sm flex-wrap">
            <button
              type="button"
              onClick={() => setTab('guidelines')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 ${
                tab === 'guidelines' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" /> Rulebook ({clauses.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('versions')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 ${
                tab === 'versions' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" /> Policy Versions ({versions.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('users')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 ${
                tab === 'users' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              <Users className="w-3.5 h-3.5" /> Users &amp; Audits ({users.length})
            </button>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {tab === 'guidelines' && (
              <>
                <label className="flex items-center gap-1.5 text-xs text-slate-700 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={resetOnUpload}
                    onChange={(e) => setResetOnUpload(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Replace existing
                </label>
                <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm">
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
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Reconcile Client Vectors
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleResetPolicy()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Parameters to Defaults
                </button>
              </>
            )}
            {tab === 'users' && (
              <button
                type="button"
                onClick={() => setShowNewUserModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> Create User
              </button>
            )}
          </div>
        </div>

        {statusMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
            {errorMsg}
          </div>
        )}

        {tab === 'guidelines' && (
          <div className="space-y-4">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by clause_id (e.g. CL-4.2), category, or rule threshold..."
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl shadow-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3">
              {filtered.map((clause) => (
                <div key={clause.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-indigo-100 text-indigo-800">
                        {clause.clause_id}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900">{clause.title}</h3>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                        {clause.category}
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-slate-900 text-white font-semibold">
                        {clause.irdai_product_tier}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditClause(clause)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit Clause Live
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteClause(clause.clause_id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold"
                        title="Delete clause from ChromaDB"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-100">
                    {clause.document}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'versions' && (
          <div className="space-y-3">
            {versions.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-6 text-xs text-slate-500">
                No policy versions recorded yet.
              </div>
            ) : (
              versions.map((ver) => (
                <div
                  key={ver.id}
                  className={`bg-white rounded-xl border p-4 shadow-sm space-y-2 ${
                    ver.is_active ? 'border-emerald-400 ring-1 ring-emerald-200' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-900 text-white">
                        {ver.version_tag}
                      </span>
                      {ver.is_active && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                          ACTIVE
                        </span>
                      )}
                      <span className="text-xs text-slate-600">Effective: {ver.effective_date}</span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500">
                      {ver.updated_by || 'system'} • {new Date(ver.created_at).toLocaleString()}
                    </span>
                  </div>
                  {ver.change_note && <p className="text-xs text-slate-700">{ver.change_note}</p>}
                  <pre className="text-[11px] font-mono bg-slate-50 border border-slate-200 rounded p-2.5 overflow-x-auto">
                    {JSON.stringify(ver.parameters_json, null, 2)}
                  </pre>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'users' && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Clients</th>
                  <th className="px-4 py-3">Assessments</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{u.full_name}</td>
                    <td className="px-4 py-3 text-slate-600">{u.email}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          u.role === 'ADMIN' ? 'bg-amber-100 text-amber-800' : 'bg-indigo-100 text-indigo-800'
                        }`}
                      >
                        {u.role}
                      </span>
                    </td>
                    <td className="px-4 py-3">{u.client_count}</td>
                    <td className="px-4 py-3">{u.assessment_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {/* Live Clause Editor Modal */}
      {editing && (
        <div className="fixed inset-0 bg-slate-950/50 flex items-center justify-center p-4 z-50 overflow-y-auto">
          <form
            onSubmit={handleSaveClause}
            className="bg-white rounded-xl border border-slate-200 max-w-2xl w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Live Edit Clause <span className="font-mono text-indigo-700">{editing.clause_id}</span>
              </h3>
              <button type="button" onClick={() => setEditing(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Title</label>
                <input
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">IRDAI Product Tier</label>
                <select
                  value={editing.irdai_product_tier}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      irdai_product_tier: e.target.value as GuidelineClause['irdai_product_tier'],
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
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
              <div className="p-3 rounded-lg bg-indigo-50/70 border border-indigo-200 space-y-2">
                <div className="text-xs font-bold text-indigo-900">
                  Validated Deterministic Policy Parameters ({editing.clause_id})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {Object.entries(editingParams).map(([key, val]) => (
                    <div key={key}>
                      <label className="font-mono text-[11px] text-indigo-800 block mb-0.5">{key}</label>
                      <input
                        type="number"
                        step="any"
                        value={val}
                        onChange={(e) => setEditingParams({ ...editingParams, [key]: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-indigo-300 rounded bg-white font-mono"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="font-semibold text-slate-700 text-xs block mb-1">
                Clause Text &amp; Quantitative Thresholds (Markdown)
              </label>
              <textarea
                rows={9}
                value={editing.document}
                onChange={(e) => setEditing({ ...editing, document: e.target.value })}
                className="w-full font-mono text-xs p-3 border border-slate-300 rounded-lg"
                required
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-3 py-2 text-xs font-semibold text-slate-600 rounded-lg border border-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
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
        <div className="fixed inset-0 bg-slate-950/50 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateUser}
            className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Create Underwriter / Admin User</h3>
              <button type="button" onClick={() => setShowNewUserModal(false)} className="text-slate-400">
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
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
              <input
                type="email"
                required
                placeholder="Email (e.g. ananya@omnirisk.in)"
                value={newUserForm.email}
                onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="Password (>=8 chars, upper, lower, digit)"
                value={newUserForm.password}
                onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
              <select
                value={newUserForm.role}
                onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value as RoleType })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="UNDERWRITER">UNDERWRITER</option>
                <option value="ADMIN">ADMIN</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewUserModal(false)}
                className="px-3 py-2 text-xs font-semibold text-slate-600 rounded-lg border border-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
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
