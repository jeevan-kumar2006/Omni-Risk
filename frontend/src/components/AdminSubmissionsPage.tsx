import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  RotateCcw,
  Search,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { UnderwriterSubmission } from '../types/omniRisk';

interface AdminSubmissionsPageProps {
  submissions: UnderwriterSubmission[];
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

export const AdminSubmissionsPage: React.FC<AdminSubmissionsPageProps> = ({
  submissions,
  onRefresh,
  onError,
  onSuccess,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'SUBMITTED' | 'ADMIN_APPROVED' | 'ADMIN_RETURNED'>('ALL');
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const recheckSummary = useMemo(() => {
    const map = new Map<string, { name: string; email: string; returned: number; total: number }>();
    for (const s of submissions) {
      const entry = map.get(s.underwriter_id) || {
        name: s.underwriter_name,
        email: s.underwriter_email,
        returned: 0,
        total: 0,
      };
      entry.total += 1;
      if (s.status === 'ADMIN_RETURNED') {
        entry.returned += 1;
      }
      map.set(s.underwriter_id, entry);
    }
    return Array.from(map.entries())
      .map(([id, val]) => ({ id, ...val }))
      .sort((a, b) => b.returned - a.returned);
  }, [submissions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return submissions.filter((s) => {
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (s.file_id || '').toLowerCase().includes(q) ||
        s.client_name.toLowerCase().includes(q) ||
        s.underwriter_name.toLowerCase().includes(q) ||
        s.underwriter_email.toLowerCase().includes(q)
      );
    });
  }, [submissions, search, statusFilter]);

  const handleReview = async (
    sub: UnderwriterSubmission,
    nextStatus: 'ADMIN_APPROVED' | 'ADMIN_RETURNED'
  ) => {
    const note = (notesById[sub.id] ?? '').trim();
    if (nextStatus === 'ADMIN_RETURNED' && !note) {
      onError('Enter an Admin reason/note before returning a file for recheck.');
      return;
    }
    setBusyId(sub.id);
    try {
      await apiClient.reviewAdminSubmission(sub.id, {
        status: nextStatus,
        admin_notes: note || (nextStatus === 'ADMIN_APPROVED' ? 'Approved by Admin' : ''),
      });
      await onRefresh();
      onSuccess(
        nextStatus === 'ADMIN_APPROVED'
          ? `Approved submission for ${sub.client_name}.`
          : `Returned ${sub.client_name} (${sub.file_id || sub.client_id}) for underwriter recheck.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to review submission.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D] mb-1">
          QUALITY CONTROL
        </p>
        <h1 className="text-2xl font-bold text-[#F4F4F6] tracking-tight">Submissions & Rechecks</h1>
        <p className="text-xs text-[#9E9EA8] mt-1">
          Approve underwriter files or return them for recheck. Every return is logged per underwriter for misuse and quality audits.
        </p>
      </div>

      {/* Returned-for-Recheck Per-Underwriter Summary Strip */}
      <div className="rounded-xl border border-[#232329] bg-[#141418] p-4">
        <div className="flex items-center gap-2 mb-3">
          <RotateCcw className="h-4 w-4 text-amber-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F4F4F6]">
            Returned-for-Recheck Misuse & Error Log by Underwriter
          </h2>
        </div>
        {recheckSummary.length === 0 ? (
          <p className="text-xs text-[#7C7C88]">No underwriter submissions recorded yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {recheckSummary.map((u) => (
              <div
                key={u.id}
                className={`rounded-lg border p-3 ${
                  u.returned > 0
                    ? 'border-amber-500/30 bg-amber-500/5'
                    : 'border-[#232329] bg-[#111114]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#F4F4F6] truncate">{u.name}</div>
                    <div className="text-[11px] text-[#7C7C88] truncate">{u.email}</div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      u.returned > 0
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-400'
                    }`}
                  >
                    {u.returned} returned
                  </span>
                </div>
                <div className="mt-2 text-[11px] text-[#9E9EA8]">
                  Total files submitted: <span className="text-[#F4F4F6] font-medium">{u.total}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="h-3.5 w-3.5 text-[#7C7C88] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by 15-digit File ID, client, or underwriter..."
            className="w-full rounded-lg border border-[#232329] bg-[#141418] pl-9 pr-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border border-[#232329] bg-[#141418] p-1">
          {(['ALL', 'SUBMITTED', 'ADMIN_APPROVED', 'ADMIN_RETURNED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                statusFilter === st ? 'bg-[#E84C3D] text-white' : 'text-[#9E9EA8] hover:text-white'
              }`}
            >
              {st === 'ALL' ? 'All' : st === 'SUBMITTED' ? 'Pending' : st === 'ADMIN_APPROVED' ? 'Approved' : 'Returned'}
            </button>
          ))}
        </div>
      </div>

      {/* Submissions List */}
      <div className="space-y-3">
        {filtered.map((sub) => (
          <div
            key={sub.id}
            className="rounded-xl border border-[#232329] bg-[#141418] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  {sub.file_id && (
                    <span className="rounded border border-[#E84C3D]/40 bg-[#E84C3D]/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#E84C3D]">
                      #{sub.file_id}
                    </span>
                  )}
                  <h3 className="text-sm font-bold text-[#F4F4F6]">{sub.client_name}</h3>
                  <span className="rounded-full border border-[#232329] bg-[#1A1A20] px-2 py-0.5 text-[10px] font-semibold text-[#D1D1D6]">
                    {sub.decision.replace(/_/g, ' ')}
                  </span>
                  {sub.overall_risk_tier && (
                    <span className="rounded-full bg-[#3B82F6]/15 px-2 py-0.5 text-[10px] font-semibold text-[#60A5FA]">
                      {sub.overall_risk_tier} · {sub.recommended_irdai_product}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#9E9EA8] mt-1">
                  Submitted by <span className="text-[#F4F4F6] font-medium">{sub.underwriter_name}</span> ({sub.underwriter_email}) ·{' '}
                  {new Date(sub.submitted_at).toLocaleString()} ·{' '}
                  <span className="text-amber-400">
                    Prior returns: {sub.returned_count_for_underwriter ?? 0}
                  </span>
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                  sub.status === 'ADMIN_APPROVED'
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : sub.status === 'ADMIN_RETURNED'
                    ? 'bg-amber-500/15 text-amber-400'
                    : 'bg-[#3B82F6]/15 text-[#60A5FA]'
                }`}
              >
                {sub.status === 'ADMIN_APPROVED' && <CheckCircle2 className="h-3 w-3" />}
                {sub.status === 'ADMIN_RETURNED' && <AlertTriangle className="h-3 w-3" />}
                {sub.status === 'SUBMITTED' && <ClipboardCheck className="h-3 w-3" />}
                {sub.status}
              </span>
            </div>

            {sub.remarks && (
              <div className="rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#D1D1D6]">
                <span className="text-[10px] uppercase tracking-wider text-[#7C7C88] mr-2">Underwriter Remarks:</span>
                {sub.remarks}
              </div>
            )}

            {sub.admin_notes && (
              <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-200">
                <span className="text-[10px] uppercase tracking-wider text-amber-400 mr-2">Admin Decision Note:</span>
                {sub.admin_notes}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                value={notesById[sub.id] ?? ''}
                onChange={(e) => setNotesById((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                placeholder="Admin review notes (required when returning for recheck)..."
                className="flex-1 min-w-[220px] rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-1.5 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
              />
              <button
                type="button"
                disabled={busyId === sub.id}
                onClick={() => handleReview(sub, 'ADMIN_APPROVED')}
                className="rounded-lg bg-emerald-600/90 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                Approve
              </button>
              <button
                type="button"
                disabled={busyId === sub.id}
                onClick={() => handleReview(sub, 'ADMIN_RETURNED')}
                className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
              >
                Return for Recheck
              </button>
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="rounded-xl border border-[#232329] bg-[#141418] p-10 text-center text-xs text-[#7C7C88]">
            No underwriter submissions match the current filter.
          </div>
        )}
      </div>
    </div>
  );
};
