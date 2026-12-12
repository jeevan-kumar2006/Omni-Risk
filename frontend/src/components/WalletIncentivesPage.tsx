import { useEffect, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Download,
  FileCheck2,
  Info,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { UnderwriterWallet } from '../types/omniRisk';

interface BillingCycleOption {
  id: string;
  label: string;
  shortName: string;
  isCurrent: boolean;
}

const BILLING_CYCLES: BillingCycleOption[] = [
  { id: '2026-12', label: '1 Dec – 31 Dec 2026 · current', shortName: 'Dec 2026', isCurrent: true },
  { id: '2026-11', label: '1 Nov – 30 Nov 2026', shortName: 'Nov 2026', isCurrent: false },
  { id: '2026-10', label: '1 Oct – 31 Oct 2026', shortName: 'Oct 2026', isCurrent: false },
];

const FLAT_RATE_INR = 1000;

export function WalletIncentivesPage({ submittedCount = 0 }: { submittedCount?: number }) {
  const [selectedCycleId, setSelectedCycleId] = useState<string>('2026-12');
  const [wallet, setWallet] = useState<UnderwriterWallet | null>(null);

  useEffect(() => {
    apiClient
      .getMyWallet()
      .then(setWallet)
      .catch(() => setWallet(null));
  }, [submittedCount]);

  const activeCycle =
    BILLING_CYCLES.find((c) => c.id === selectedCycleId) ?? BILLING_CYCLES[0];

  const currentBalance = wallet?.wallet_balance_inr ?? 0;
  const totalCredited = wallet?.total_credited_inr ?? Math.max(0, currentBalance);
  const totalDeducted = wallet?.total_deducted_inr ?? 0;
  const filesSubmitted = wallet?.submitted_files_count ?? wallet?.verified_files_count ?? submittedCount;
  const transactions = wallet?.transactions ?? [];
  const deductions = transactions.filter((t) => t.transaction_type === 'DEDUCTION');

  const formatInr = (val: number) => `${val < 0 ? '-' : ''}₹${Math.abs(val).toLocaleString('en-IN')}`;

  const payoutProgressPct = Math.min(100, Math.max(0, Math.round((Math.max(0, currentBalance) / 1000) * 100)));

  const handleDownloadStatement = () => {
    const rows = [
      ['Date', 'Type', 'Reason', 'Amount (INR)', 'Recorded By'],
      ...transactions.map((t) => [
        new Date(t.created_at).toISOString(),
        t.transaction_type,
        t.reason,
        t.transaction_type === 'DEDUCTION' ? `-${t.amount_inr}` : `+${t.amount_inr}`,
        t.created_by,
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omni-risk-wallet-ledger-${activeCycle.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <div className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
            WALLET
          </div>
          <h1 className="text-2xl font-display font-bold text-[#F4F4F5] tracking-tight mt-0.5">
            Performance Incentives
          </h1>
          <p className="text-sm text-[#A1A1AA] mt-1 leading-relaxed">
            Flat static commission credited automatically on every completed file submission
            (<span className="text-[#F4F4F5] font-mono">₹1,000/file</span>). Live balance reflects all
            submission credits minus any Admin audit deductions.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative inline-flex items-center">
            <Calendar className="w-3.5 h-3.5 text-[#71717A] absolute left-3 pointer-events-none" />
            <select
              value={selectedCycleId}
              onChange={(e) => setSelectedCycleId(e.target.value)}
              aria-label="Select billing cycle"
              className="pl-8 pr-4 py-2 rounded-xl bg-[#141418] border border-[#2A2A32] hover:border-[#3A3A44] focus:border-[#E84C3D] focus:outline-none text-xs font-medium text-[#F4F4F5] transition"
            >
              {BILLING_CYCLES.map((cycle) => (
                <option key={cycle.id} value={cycle.id}>
                  {cycle.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Top 4 Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
              THIS MONTH&apos;S INCENTIVE
            </span>
            <Wallet className="w-3.5 h-3.5 text-[#E84C3D]" />
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="text-3xl font-display font-bold text-[#F4F4F5] tabular-nums">
              {formatInr(currentBalance)}
            </span>
            <span
              className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                deductions.length > 0
                  ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                  : currentBalance >= 1000
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-[#22C55E]'
                  : 'bg-[#F5A623]/15 border-[#F5A623]/30 text-[#F5A623]'
              }`}
            >
              {deductions.length > 0
                ? `${deductions.length} deduction(s)`
                : currentBalance >= 1000
                ? 'Payout eligible'
                : 'Active cycle'}
            </span>
          </div>
          <div className="text-xs text-[#71717A]">
            Credits {formatInr(totalCredited)} · Deductions {formatInr(totalDeducted)}
          </div>
        </div>

        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
              FILES SUBMITTED
            </span>
            <FileCheck2 className="w-3.5 h-3.5 text-[#3B82F6]" />
          </div>
          <div className="text-3xl font-display font-bold text-[#F4F4F5] tabular-nums">
            {filesSubmitted}
          </div>
          <div className="text-xs text-[#71717A]">4-step submitted &amp; assessed files</div>
        </div>

        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
              LIFETIME INCENTIVES
            </span>
            <ShieldCheck className="w-3.5 h-3.5 text-[#22C55E]" />
          </div>
          <div className="text-3xl font-display font-bold text-[#F4F4F5] tabular-nums">
            {formatInr(totalCredited)}
          </div>
          <div className="text-xs text-[#71717A]">total flat credits earned</div>
        </div>

        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
              STATIC RATE
            </span>
            <TrendingUp className="w-3.5 h-3.5 text-[#F5A623]" />
          </div>
          <div className="text-3xl font-display font-bold text-[#F4F4F5] tabular-nums">
            ₹{FLAT_RATE_INR.toLocaleString('en-IN')}
            <span className="text-base font-normal text-[#A1A1AA]">/file</span>
          </div>
          <div className="text-xs text-[#71717A]">Flat rate · No variable tiers</div>
        </div>
      </div>

      {/* Middle Row: Flat Rate Policy + Cycle Payout Progress */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-[#141418] border border-[#232329] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-display font-semibold text-[#F4F4F5]">
                Static Flat-Rate Commission Policy
              </h2>
              <p className="text-xs text-[#71717A] mt-0.5">
                Every completed 4-step file submission automatically credits a fixed ₹1,000 regardless of volume or risk verdict.
              </p>
            </div>
            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[#22C55E] shrink-0">
              Flat ₹1,000/file
            </span>
          </div>

          <div className="rounded-xl p-4 bg-[#1B1517] border border-[#4A2224] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-[#E84C3D] shrink-0 coral-glow" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#F4F4F5]">
                  Uniform Per-File Rate (All Submissions)
                </div>
                <div className="text-[11px] font-mono text-[#FF6B6B] mt-0.5">
                  1 file = ₹1,000 · 10 files = ₹10,000 · N files = N × ₹1,000
                </div>
              </div>
            </div>
            <div className="text-base font-display font-bold text-[#F4F4F5] font-mono tabular-nums">
              ₹1,000/file
            </div>
          </div>

          <div className="rounded-xl p-3.5 bg-[#111114] border border-[#232329] flex items-start gap-2.5 text-xs text-[#A1A1AA] leading-relaxed">
            <Info className="w-4 h-4 text-[#3B82F6] shrink-0 mt-0.5" />
            <p>
              Duplicate credits on accidental double-submissions for the same client File ID are automatically prevented.
            </p>
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-display font-semibold text-[#F4F4F5]">
                Cycle Payout Progress
              </h2>
              <span className="text-[11px] font-mono text-[#71717A]">
                {activeCycle.shortName}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs text-[#A1A1AA]">
                {filesSubmitted} file{filesSubmitted === 1 ? '' : 's'} submitted this cycle
              </span>
              <span className="text-xs font-mono font-semibold text-[#F4F4F5] tabular-nums">
                {formatInr(currentBalance)} / ₹1,000
              </span>
            </div>

            <div className="h-2.5 rounded-full bg-[#1C1C22] border border-[#26262C] overflow-hidden">
              <div
                key={`${selectedCycleId}-${currentBalance}`}
                className="h-full rounded-full bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] animate-bar-x"
                style={{ width: `${Math.max(2, payoutProgressPct)}%`, animationDelay: '60ms' }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-[#71717A]">
              <span>Min release threshold: ₹1,000</span>
              <span>{payoutProgressPct}%</span>
            </div>
          </div>

          <div className="rounded-xl p-3.5 bg-[#111114] border border-[#232329] flex items-center justify-between gap-2 text-xs text-[#A1A1AA]">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[#22C55E]" />
              Net payable balance synced with Admin Wallets
            </span>
          </div>
        </div>
      </div>

      {/* Commission Ledger (Credits & Admin Deductions) */}
      <div className="bg-[#141418] border border-[#232329] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#232329] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-display font-semibold text-[#F4F4F5]">
              Commission &amp; Deduction Ledger ({transactions.length})
            </h2>
            <p className="text-xs text-[#71717A] mt-0.5">
              Immutable record of flat +₹1,000 submission credits and any Admin audit deductions.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadStatement}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[11px] font-mono text-[#D4D4D8] transition"
          >
            <Download className="w-3.5 h-3.5" />
            Export Ledger CSV
          </button>
        </div>

        {transactions.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#71717A]">
            No commission entries yet. Submit your first completed 4-step client file to earn ₹1,000.
          </div>
        ) : (
          <div className="divide-y divide-[#232329]">
            {transactions.map((t) => {
              const isDeduction = t.transaction_type === 'DEDUCTION';
              return (
                <div
                  key={t.id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#18181D] transition text-xs"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                        isDeduction
                          ? 'bg-rose-500/15 border border-rose-500/30 text-rose-400'
                          : 'bg-emerald-500/15 border border-emerald-500/30 text-[#22C55E]'
                      }`}
                    >
                      {isDeduction ? (
                        <ArrowDownRight className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-medium text-[#F4F4F5]">{t.reason}</div>
                      <div className="text-[10px] font-mono text-[#71717A] mt-0.5">
                        {t.transaction_type} · recorded by {t.created_by} ·{' '}
                        {new Date(t.created_at).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <div
                    className={`font-mono font-bold text-sm tabular-nums ${
                      isDeduction ? 'text-rose-400' : 'text-[#22C55E]'
                    }`}
                  >
                    {isDeduction ? '-' : '+'}₹{Math.abs(t.amount_inr).toLocaleString('en-IN')}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
