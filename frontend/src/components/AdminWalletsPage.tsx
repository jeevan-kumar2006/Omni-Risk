import React from 'react';
import { AlertTriangle, ShieldCheck, Wallet } from 'lucide-react';
import type { UnderwriterWallet } from '../types/omniRisk';

interface AdminWalletsPageProps {
  wallets: UnderwriterWallet[];
  onRefresh?: () => Promise<void>;
  onError?: (msg: string) => void;
  onSuccess?: (msg: string) => void;
}

export const AdminWalletsPage: React.FC<AdminWalletsPageProps> = ({ wallets }) => {
  return (
    <div className="space-y-6 animate-fadeIn">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D] mb-1">
          PAYOUTS & GOVERNANCE
        </p>
        <h1 className="text-2xl font-bold text-[#F4F4F6] tracking-tight">Underwriter Wallets</h1>
        <p className="text-xs text-[#9E9EA8] mt-1">
          Read-only view of underwriter verified file counts, returned-for-rework ratios, live payout balances, and full commission ledger history.
        </p>
      </div>

      {/* Policy Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[#232329] bg-[#111114] px-4 py-3 text-xs text-[#9E9EA8]">
        <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
        <span>
          Standalone deductions are disabled. Commission deductions can only be applied when returning a file for rework inside{' '}
          <span className="font-semibold text-[#F4F4F6]">Submissions &amp; Rechecks</span>, and are strictly capped at each underwriter's available balance (never below ₹0).
        </span>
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
                <th className="px-4 py-3">Returned / Rework</th>
                <th className="px-4 py-3">Total Credited</th>
                <th className="px-4 py-3">Total Deducted</th>
                <th className="px-4 py-3 text-right">Available Balance</th>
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
                  <td className="px-4 py-3 font-mono text-emerald-400">
                    +₹{(w.total_credited_inr ?? 0).toLocaleString('en-IN')}
                  </td>
                  <td className="px-4 py-3 font-mono text-rose-400">
                    -₹{(w.total_deducted_inr ?? 0).toLocaleString('en-IN')}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-bold text-[#F4F4F6]">
                    ₹{Math.max(0, w.wallet_balance_inr).toLocaleString('en-IN')}
                  </td>
                </tr>
              ))}
              {wallets.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-xs text-[#7C7C88]">
                    No active underwriters found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Commission & Ledger Events */}
      <div className="rounded-xl border border-[#232329] bg-[#141418] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-[#E84C3D]" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F4F4F6]">
            Recent Commission Credits &amp; Rework Deductions
          </h2>
        </div>
        {wallets.every((w) => w.transactions.length === 0) ? (
          <p className="text-xs text-[#7C7C88]">No wallet transactions recorded yet.</p>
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
    </div>
  );
};
