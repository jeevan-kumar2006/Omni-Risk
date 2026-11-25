import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Edit3,
  ExternalLink,
  LogOut,
  Save,
  Search,
  Shield,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { API_BASE_URL, apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { GuidelineClause, User } from '../types/omniRisk';

export function AdminPortal() {
  const { user, logout } = useAuth();
  const [tab, setTab] = useState<'guidelines' | 'users'>('guidelines');
  const [clauses, setClauses] = useState<GuidelineClause[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<GuidelineClause | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = async () => {
    setErrorMsg(null);
    try {
      const [gList, uList] = await Promise.all([apiClient.listGuidelines(), apiClient.listUsers()]);
      setClauses(gList);
      setUsers(uList);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load admin portal data');
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleSaveClause = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiClient.updateGuidelineClause(editing.clause_id, {
        title: editing.title,
        category: editing.category,
        irdai_product_tier: editing.irdai_product_tier,
        effective_date: editing.effective_date,
        source_document: editing.source_document,
        document: editing.document,
      });
      setStatusMsg(`Clause ${editing.clause_id} updated live in ChromaDB 'global_indian_pc_rules'.`);
      setEditing(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update clause');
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
      const res = await apiClient.uploadGuidelineManual(file, false);
      setStatusMsg(`Ingested ${res.clauses_ingested} clauses from '${res.source_document}' into ChromaDB.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Manual upload failed');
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
            <p className="text-[11px] text-slate-400">Zero-Code ChromaDB Rulebook Governance (`global_indian_pc_rules`)</p>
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
          <div className="inline-flex bg-white border border-slate-200 p-1 rounded-lg shadow-sm">
            <button
              type="button"
              onClick={() => setTab('guidelines')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 ${
                tab === 'guidelines' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" /> Indian P&amp;C Rulebook ({clauses.length})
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

          {tab === 'guidelines' && (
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
          )}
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

        {tab === 'guidelines' ? (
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

                    <button
                      type="button"
                      onClick={() => setEditing({ ...clause })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit Clause Live
                    </button>
                  </div>

                  <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-100">
                    {clause.document}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        ) : (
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
        <div className="fixed inset-0 bg-slate-950/50 flex items-center justify-center p-4 z-50">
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

            <div>
              <label className="font-semibold text-slate-700 text-xs block mb-1">
                Clause Text &amp; Quantitative Thresholds (Markdown)
              </label>
              <textarea
                rows={11}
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
                {saving ? 'Re-indexing...' : 'Save & Upsert to ChromaDB'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
