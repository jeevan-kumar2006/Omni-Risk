import { useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Download,
  FileCheck2,
  Info,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';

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

const ARCHIVED_CYCLES = [
  {
    cycle: 'Nov 2026',
    period: '1 Nov – 30 Nov 2026',
    filesVerified: 0,
    tierRate: '₹500/file',
    incentiveEarned: '₹0',
    status: 'Archived',
  },
  {
    cycle: 'Oct 2026',
    period: '1 Oct – 31 Oct 2026',
    filesVerified: 0,
    tierRate: '₹500/file',
    incentiveEarned: '₹0',
    status: 'Archived',
  },
];

export function WalletIncentivesPage({ submittedCount = 0 }: { submittedCount?: number }) {
  const [selectedCycleId, setSelectedCycleId] = useState<string>('2026-12');
  const activeCycle =
    BILLING_CYCLES.find((c) => c.id === selectedCycleId) ?? BILLING_CYCLES[0];

  const handleDownloadStatement = (cycleLabel: string) => {
    const rows = [
      ['Billing Cycle', 'Files Verified', 'Tier Rate', 'Incentive Earned', 'Status'],
      [cycleLabel, '0', 'INR 500/file', 'INR 0', 'Archived'],
    ];
    const csv = rows.map((r) => r.map((v) => `"${v}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omni-risk-incentive-statement-${cycleLabel.toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header matching Wallet Reference Screenshot */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <div className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
            WALLET
          </div>
          <h1 className="text-2xl font-display font-bold text-[#F4F4F5] tracking-tight mt-0.5">
            Performance Incentives
          </h1>
          <p className="text-sm text-[#A1A1AA] mt-1 leading-relaxed">
            Monthly performance bonus paid on top of fixed base salary. Incentives are
            decision-neutral across Approve, Conditional, and Decline verdicts and lock into
            permanent monthly history on cycle rollover.
          </p>
        </div>

        {/* Cycle Selector Dropdown */}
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

      {/* Top 4 Metric Cards (All hardcoded at ₹0 / 0 — zero deductions) */}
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
              ₹0
            </span>
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#F5A623]/15 border border-[#F5A623]/30 text-[#F5A623]">
              Pending verification
            </span>
          </div>
          <div className="text-xs text-[#71717A]">₹0 toward next payout</div>
        </div>

        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
              FILES VERIFIED
            </span>
            <FileCheck2 className="w-3.5 h-3.5 text-[#3B82F6]" />
          </div>
          <div className="text-3xl font-display font-bold text-[#F4F4F5] tabular-nums">
            {submittedCount}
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
          <div className="text-3xl font-display font-bold text-[#F4F4F5] tabular-nums">₹0</div>
          <div className="text-xs text-[#71717A]">archived across all cycles</div>
        </div>

        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
              CURRENT TIER RATE
            </span>
            <TrendingUp className="w-3.5 h-3.5 text-[#F5A623]" />
          </div>
          <div className="text-3xl font-display font-bold text-[#F4F4F5] tabular-nums">
            ₹500<span className="text-base font-normal text-[#A1A1AA]">/file</span>
          </div>
          <div className="text-xs text-[#71717A]">Tier 1 · unlocks ₹750/file at 11 files</div>
        </div>
      </div>

      {/* Middle Row: 2 Cards (Rate Tiers & Cycle Payout Progress) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: How incentives work + Rate tiers */}
        <div className="lg:col-span-7 bg-[#141418] border border-[#232329] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-display font-semibold text-[#F4F4F5]">
                How incentives work · Rate tiers
              </h2>
              <p className="text-xs text-[#71717A] mt-0.5">
                Decision-neutral per-file bonuses credited once all 4 onboarding steps and audit
                verifications complete.
              </p>
            </div>
            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[#22C55E] shrink-0">
              Decision-Neutral
            </span>
          </div>

          <div className="space-y-2.5">
            {/* Tier 1 (Active) */}
            <div className="rounded-xl p-3.5 bg-[#1B1517] border border-[#4A2224] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-[#E84C3D] shrink-0 coral-glow" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#F4F4F5]">
                    Tier 1 (1–10 verified files)
                  </div>
                  <div className="text-[11px] font-mono text-[#FF6B6B] mt-0.5">
                    you&apos;re here · 0 files
                  </div>
                </div>
              </div>
              <div className="text-sm font-display font-bold text-[#F4F4F5] font-mono tabular-nums">
                ₹500/file
              </div>
            </div>

            {/* Tier 2 */}
            <div className="rounded-xl p-3.5 bg-[#111114] border border-[#232329] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-[#2A2A32] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#D4D4D8]">
                    Tier 2 (11–20 verified files · ≥85% clean)
                  </div>
                  <div className="text-[11px] font-mono text-[#71717A] mt-0.5">
                    unlocks in 11 files
                  </div>
                </div>
              </div>
              <div className="text-sm font-display font-semibold text-[#A1A1AA] font-mono tabular-nums">
                ₹750/file
              </div>
            </div>

            {/* Tier 3 */}
            <div className="rounded-xl p-3.5 bg-[#111114] border border-[#232329] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-[#2A2A32] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#D4D4D8]">
                    Tier 3 (21+ verified files · ≥92% clean)
                  </div>
                  <div className="text-[11px] font-mono text-[#71717A] mt-0.5">
                    unlocks in 21 files
                  </div>
                </div>
              </div>
              <div className="text-sm font-display font-semibold text-[#A1A1AA] font-mono tabular-nums">
                ₹1,000/file
              </div>
            </div>
          </div>
        </div>

        {/* Right: Cycle Payout Progress */}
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
              <span className="text-xs text-[#A1A1AA]">0 released this cycle</span>
              <span className="text-xs font-mono font-semibold text-[#F4F4F5] tabular-nums">
                ₹0 / ₹1,000
              </span>
            </div>

            {/* Animated Horizontal Progress Bar */}
            <div className="h-2.5 rounded-full bg-[#1C1C22] border border-[#26262C] overflow-hidden">
              <div
                key={selectedCycleId}
                className="h-full rounded-full bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] animate-bar-x"
                style={{ width: '2%', animationDelay: '60ms' }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-[#71717A]">
              <span>Min release threshold: ₹1,000</span>
              <span>0%</span>
            </div>
          </div>

          <div className="rounded-xl p-3.5 bg-[#111114] border border-[#232329] flex items-start gap-2.5 text-xs text-[#A1A1AA] leading-relaxed">
            <Info className="w-4 h-4 text-[#3B82F6] shrink-0 mt-0.5" />
            <p>
              The active cycle resets to <span className="text-[#F4F4F5] font-mono">₹0</span> on
              the 1st of each month, while all past monthly earnings remain permanently archived in
              your payout history below.
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Card: Previous Months & Payout History (Permanent Archive) */}
      <div className="bg-[#141418] border border-[#232329] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#232329] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-display font-semibold text-[#F4F4F5]">
              Previous Months &amp; Payout History
            </h2>
            <p className="text-xs text-[#71717A] mt-0.5">
              Permanent immutable archive of verified monthly underwriting incentive cycles.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#71717A]">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E]" />
            Zero clawbacks · Zero deductions
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#232329] text-[10px] font-mono uppercase tracking-wider text-[#71717A] bg-[#111114]">
                <th className="px-5 py-3">Billing Cycle</th>
                <th className="px-5 py-3 text-right">Files Verified</th>
                <th className="px-5 py-3 text-right">Tier Rate</th>
                <th className="px-5 py-3 text-right">Incentive Earned</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Statement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232329] text-xs">
              {ARCHIVED_CYCLES.map((row) => (
                <tr key={row.cycle} className="hover:bg-[#18181D] transition">
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-[#F4F4F5]">{row.cycle}</div>
                    <div className="text-[11px] text-[#71717A]">{row.period}</div>
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono text-[#D4D4D8] tabular-nums">
                    {row.filesVerified} files
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono text-[#A1A1AA] tabular-nums">
                    {row.tierRate}
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono font-bold text-[#F4F4F5] tabular-nums">
                    {row.incentiveEarned}
                  </td>
                  <td className="px-5 py-3.5">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#1C1C22] border border-[#2A2A32] text-[11px] font-medium text-[#A1A1AA]">
                      {row.status}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => handleDownloadStatement(row.cycle)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[11px] font-mono text-[#D4D4D8] transition"
                    >
                      <Download className="w-3 h-3" />
                      CSV
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
