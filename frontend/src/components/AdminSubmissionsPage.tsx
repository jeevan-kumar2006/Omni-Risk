import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  IndianRupee,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { UnderwriterSubmission, UnderwriterWallet } from '../types/omniRisk';

interface AdminSubmissionsPageProps {
  submissions: UnderwriterSubmission[];
  wallets: UnderwriterWallet[];
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

export const AdminSubmissionsPage: React.FC<AdminSubmissionsPageProps> = ({
  submissions,
  wallets,
  onRefresh,
  onError,
  onSuccess,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'SUBMITTED' | 'ADMIN_APPROVED' | 'ADMIN_RETURNED'>('ALL');
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  // Return-for-Rework modal state
  const [reworkTarget, setReworkTarget] = useState<UnderwriterSubmission | null>(null);
  const [reworkNotes, setReworkNotes] = useState('');
  const [deductCommission, setDeductCommission] = useState(false);
  const [deductionAmount, setDeductionAmount] = useState('1000');

  const walletBalanceByUw = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of wallets) {
      map.set(w.user_id, Math.max(0, Number(w.wallet_balance_inr || 0)));
    }
    return map;
  }, [wallets]);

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

  const handleApprove = async (sub: UnderwriterSubmission) => {
    const note = (notesById[sub.id] ?? '').trim();
    setBusyId(sub.id);
    try {
      await apiClient.reviewAdminSubmission(sub.id, {
        status: 'ADMIN_APPROVED',
        admin_notes: note || 'Approved by Admin',
      });
      await onRefresh();
      onSuccess(`Approved submission for ${sub.client_name}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to approve submission.');
    } finally {
      setBusyId(null);
    }
  };

  const openReworkModal = (sub: UnderwriterSubmission) => {
    const avail = walletBalanceByUw.get(sub.underwriter_id) ?? 0;
    setReworkTarget(sub);
    setReworkNotes((notesById[sub.id] ?? '').trim());
    setDeductCommission(false);
    setDeductionAmount(String(Math.min(1000, avail)));
  };

  const handleConfirmRework = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reworkTarget) return;
    const trimmedNotes = reworkNotes.trim();
    if (!trimmedNotes) {
      onError('Rework remarks are required before returning a file.');
      return;
    }
    const avail = walletBalanceByUw.get(reworkTarget.underwriter_id) ?? 0;
    const parsedAmt = Math.floor(Number(deductionAmount));
    if (deductCommission) {
      if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
        onError('Enter a positive deduction amount.');
        return;
      }
      if (parsedAmt > avail) {
        onError(`Deduction cannot exceed underwriter's available balance (₹${avail.toLocaleString('en-IN')}).`);
        return;
      }
    }

    setBusyId(reworkTarget.id);
    try {
      await apiClient.reviewAdminSubmission(reworkTarget.id, {
        status: 'ADMIN_RETURNED',
        admin_notes: trimmedNotes,
        deduct_commission: deductCommission,
        deduction_amount_inr: deductCommission ? parsedAmt : 0,
      });
      const targetName = reworkTarget.client_name;
      const targetFile = reworkTarget.file_id || reworkTarget.client_id;
      setReworkTarget(null);
      setReworkNotes('');
      setDeductCommission(false);
      await onRefresh();
      onSuccess(
        deductCommission
          ? `Returned ${targetName} (${targetFile}) for rework and deducted ₹${parsedAmt.toLocaleString('en-IN')}.`
          : `Returned ${targetName} (${targetFile}) for underwriter rework.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to return submission for rework.');
    } finally {
      setBusyId(null);
    }
  };

  const reworkAvailableBalance = reworkTarget ? walletBalanceByUw.get(reworkTarget.underwriter_id) ?? 0 : 0;

  return (
    <div className="space-y-6 animate-fadeIn">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D] mb-1">
          QUALITY CONTROL
        </p>
        <h1 className="text-2xl font-bold text-[#F4F4F6] tracking-tight">Submissions &amp; Rechecks</h1>
        <p className="text-xs text-[#9E9EA8] mt-1">
          Approve underwriter files or return them for rework. Optional commission deductions can only be applied during a rework return (capped at available wallet balance).
        </p>
      </div>

      {/* Returned-for-Recheck Per-Underwriter Summary Strip */}
      <div className="rounded-xl border border-[#232329] bg-[#141418] p-4">
        <div className="flex items-center gap-2 mb-3">
          <RotateCcw className="h-4 w-4 text-amber-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F4F4F6]">
            Returned-for-Recheck Misuse &amp; Error Log by Underwriter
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
                placeholder="Optional approval note..."
                className="flex-1 min-w-[220px] rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-1.5 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
              />
              <button
                type="button"
                disabled={busyId === sub.id}
                onClick={() => handleApprove(sub)}
                className="rounded-lg bg-emerald-600/90 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                Approve
              </button>
              <button
                type="button"
                disabled={busyId === sub.id}
                onClick={() => openReworkModal(sub)}
                className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
              >
                Return for Rework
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

      {/* Return for Rework Modal (with Optional Non-Negative Commission Deduction) */}
      {reworkTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#232329] bg-[#141418] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-[#F4F4F6]">Return File for Rework</h3>
                <p className="text-xs text-[#9E9EA8] mt-0.5">
                  {reworkTarget.client_name} · {reworkTarget.underwriter_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReworkTarget(null)}
                className="text-[#7C7C88] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmRework} className="space-y-4">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#9E9EA8] mb-1.5">
                  Rework Remarks (Required)
                </label>
                <textarea
                  rows={3}
                  required
                  value={reworkNotes}
                  onChange={(e) => setReworkNotes(e.target.value)}
                  placeholder="Specify what needs correction before resubmission..."
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                />
              </div>

              <div className="rounded-xl border border-[#232329] bg-[#0B0B0D] p-3.5 space-y-3">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={deductCommission}
                    disabled={reworkAvailableBalance <= 0}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setDeductCommission(checked);
                      if (checked) {
                        setDeductionAmount(String(Math.min(1000, reworkAvailableBalance)));
                      }
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-[#3A3A44] bg-[#141418] accent-[#E84C3D]"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-[#F4F4F6]">Deduct commission for this rework?</div>
                    <div className="text-[11px] text-[#7C7C88] mt-0.5">
                      Available wallet balance:{' '}
                      <span className="font-mono font-semibold text-[#F4F4F6]">
                        ₹{reworkAvailableBalance.toLocaleString('en-IN')}
                      </span>
                      {reworkAvailableBalance <= 0 && ' (no balance available to deduct)'}
                    </div>
                  </div>
                </label>

                {deductCommission && reworkAvailableBalance > 0 && (
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#9E9EA8] mb-1">
                      Deduction Amount (INR, max ₹{reworkAvailableBalance.toLocaleString('en-IN')})
                    </label>
                    <div className="relative">
                      <IndianRupee className="h-3.5 w-3.5 text-[#7C7C88] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="number"
                        min={1}
                        max={reworkAvailableBalance}
                        step={1}
                        required
                        value={deductionAmount}
                        onChange={(e) => setDeductionAmount(e.target.value)}
                        className="w-full rounded-lg border border-[#232329] bg-[#141418] pl-9 pr-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReworkTarget(null)}
                  className="rounded-lg border border-[#232329] px-3.5 py-2 text-xs text-[#9E9EA8] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === reworkTarget.id}
                  className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                >
                  {busyId === reworkTarget.id ? 'Returning...' : 'Confirm Return for Rework'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
