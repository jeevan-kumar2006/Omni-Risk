import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  IndianRupee,
  Wallet,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { UnderwriterWallet } from '../types/omniRisk';

interface AdminWalletsPageProps {
  wallets: UnderwriterWallet[];
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

export const AdminWalletsPage: React.FC<AdminWalletsPageProps> = ({
  wallets,
  onRefresh,
  onError,
  onSuccess,
}) => {
  const [deductTarget, setDeductTarget] = useState<UnderwriterWallet | null>(null);
  const [amountInr, setAmountInr] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleDeduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deductTarget) return;
    const amt = Number(amountInr);
    if (!Number.isFinite(amt) || amt <= 0) {
      onError('Enter a valid positive INR amount to deduct.');
      return;
    }
    if (reason.trim().length < 5) {
      onError('Enter a clear deduction reason (at least 5 characters).');
      return;
    }
    setSubmitting(true);
    try {
      await apiClient.deductUnderwriterWallet(deductTarget.user_id, {
        amount_inr: amt,
        reason: reason.trim(),
      });
      setDeductTarget(null);
      setAmountInr('');
      setReason('');
      await onRefresh();
      onSuccess(`Recorded ₹${amt.toLocaleString('en-IN')} deduction for ${deductTarget.full_name}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to deduct commission.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D] mb-1">
          PAYOUTS & GOVERNANCE
        </p>
        <h1 className="text-2xl font-bold text-[#F4F4F6] tracking-tight">Underwriter Wallets</h1>
        <p className="text-xs text-[#9E9EA8] mt-1">
          Monitor every underwriter's verified file count, returned-for-recheck ratio, monthly balance, and enforce commission deductions for workflow misuse.
        </p>
      </div>

      {/* Wallets Overview Table */}
      <div className="rounded-xl border border-[#232329] bg-[#141418] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#232329] bg-[#111114] text-[10px] font-semibold uppercase tracking-wider text-[#7C7C88]">
              <tr>
                <th className="px-4 py-3">Underwriter</th>
                <th className="px-4 py-3">Designation</th>
                <th className="px-4 py-3">Verified Files</th>
                <th className="px-4 py-3">Returned / Misuse</th>
                <th className="px-4 py-3">Wallet Balance</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232329]">
              {wallets.map((w) => (
                <tr key={w.user_id} className="hover:bg-[#19191E] transition-colors">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#F4F4F6] flex items-center gap-2">
                      {w.full_name}
                      {w.is_flagged_for_termination && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-400">
                          <AlertTriangle className="h-2.5 w-2.5" />
                          Flagged
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#7C7C88]">{w.email}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full border border-[#3B82F6]/30 bg-[#3B82F6]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#60A5FA]">
                      {w.designation}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-semibold text-emerald-400">{w.verified_files_count}</td>
                  <td className="px-4 py-3">
                    <span className={w.returned_count > 0 ? 'font-semibold text-amber-400' : 'text-[#9E9EA8]'}>
                      {w.returned_count}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono font-bold text-[#F4F4F6]">
                    ₹{w.wallet_balance_inr.toLocaleString('en-IN')}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setDeductTarget(w);
                        setAmountInr('');
                        setReason('');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E84C3D]/40 bg-[#E84C3D]/10 px-3 py-1.5 text-[11px] font-semibold text-[#E84C3D] hover:bg-[#E84C3D]/20"
                    >
                      <ArrowDownRight className="h-3.5 w-3.5" />
                      Deduct Commission
                    </button>
                  </td>
                </tr>
              ))}
              {wallets.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-xs text-[#7C7C88]">
                    No active underwriters found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Deduction / Ledger Entries */}
      <div className="rounded-xl border border-[#232329] bg-[#141418] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-[#E84C3D]" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F4F4F6]">
            Recent Commission Deductions & Ledger Events
          </h2>
        </div>
        {wallets.every((w) => w.transactions.length === 0) ? (
          <p className="text-xs text-[#7C7C88]">No commission deductions recorded yet.</p>
        ) : (
          <div className="space-y-2">
            {wallets
              .flatMap((w) =>
                w.transactions.map((t) => ({ ...t, underwriterName: w.full_name, underwriterEmail: w.email }))
              )
              .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
              .slice(0, 15)
              .map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#232329] bg-[#0B0B0D] px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[#F4F4F6]">
                      {t.underwriterName}{' '}
                      <span className="font-normal text-[#7C7C88]">({t.underwriterEmail})</span>
                    </div>
                    <div className="text-[11px] text-[#9E9EA8] mt-0.5">{t.reason}</div>
                  </div>
                  <div className="text-right">
                    <div
                      className={`font-mono font-bold ${
                        t.transaction_type === 'DEDUCTION' ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {t.transaction_type === 'DEDUCTION' ? '-' : '+'}₹{Math.abs(t.amount_inr).toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-[#7C7C88]">
                      by {t.created_by} · {new Date(t.created_at).toLocaleDateString()}
                    </div>
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>

      {/* Deduct Modal */}
      {deductTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#232329] bg-[#141418] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-[#F4F4F6]">Deduct Underwriter Commission</h3>
                <p className="text-xs text-[#9E9EA8] mt-0.5">
                  {deductTarget.full_name} ({deductTarget.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeductTarget(null)}
                className="text-[#7C7C88] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleDeduct} className="space-y-4">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#9E9EA8] mb-1.5">
                  Deduction Amount (INR)
                </label>
                <div className="relative">
                  <IndianRupee className="h-3.5 w-3.5 text-[#7C7C88] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={amountInr}
                    onChange={(e) => setAmountInr(e.target.value)}
                    placeholder="500"
                    className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] pl-9 pr-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#9E9EA8] mb-1.5">
                  Audit Reason (Shown to Underwriter)
                </label>
                <textarea
                  rows={3}
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g., Repeated unverified Fire NOC skips returned for recheck on File ID #..."
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeductTarget(null)}
                  className="rounded-lg border border-[#232329] px-3.5 py-2 text-xs text-[#9E9EA8] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#E84C3D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d64133] disabled:opacity-50"
                >
                  {submitting ? 'Applying...' : 'Confirm Deduction'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
