import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { AnalyticsSummary, ClientSummary } from '../types/omniRisk';
import {
  mapSeverityToPriority,
  REGULATORY_BASIS_LABEL,
  REGULATORY_BASIS_TOOLTIP,
} from '../utils/priorityTiers';

interface RuleEvaluationPageProps {
  clients: ClientSummary[];
  initialAnalytics?: AnalyticsSummary | null;
}

export function RuleEvaluationPage({
  clients,
  initialAnalytics = null,
}: RuleEvaluationPageProps) {
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(initialAnalytics);
  const [loading, setLoading] = useState(!initialAnalytics);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAnalytics = async (clientIdFilter: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiClient.getAnalyticsSummary(7, clientIdFilter || null);
      setAnalytics(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load rule evaluation analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAnalytics(selectedClientId);
  }, [selectedClientId]);

  const exportCsv = () => {
    if (!analytics) return;
    const rows = [
      ['Clause ID', 'Rule Label', 'Severity', 'Occurrences', 'Share (%)'],
      ...analytics.top_breaches.map((b) => [
        b.clause_id,
        b.label,
        b.severity,
        String(b.count),
        `${b.share_pct}%`,
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omni-risk-rule-evaluation-${selectedClientId || 'portfolio'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const maxBreachCount = Math.max(
    1,
    ...(analytics?.top_breaches.map((b) => b.count) ?? [1])
  );

  return (
    <div className="space-y-6">
      {/* Header matching PDF Page 4 */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
            WORKSPACE
          </div>
          <h1 className="text-2xl font-display font-bold text-[#F4F4F5] tracking-tight mt-0.5">
            Rule Evaluation
          </h1>
          <p className="text-sm text-[#A1A1AA] mt-1 max-w-2xl">
            How submissions scored against the {analytics?.active_rules_count ?? 19} Indian
            underwriting clauses — pass vs conditional vs breach mix, top triggered rules, and
            bindability.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span
            title={REGULATORY_BASIS_TOOLTIP}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141418] border border-[#232329] text-[11px] font-mono text-[#A1A1AA]"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#22C55E]" />
            {REGULATORY_BASIS_LABEL}
          </span>
          <select
            value={selectedClientId}
            onChange={(e) => setSelectedClientId(e.target.value)}
            className="px-3 py-2 rounded-lg bg-[#141418] border border-[#2A2A32] text-xs text-[#F4F4F5] focus:border-[#E84C3D] focus:outline-none"
          >
            <option value="">All Clients ({clients.length})</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.display_name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void loadAnalytics(selectedClientId)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B] rounded-xl px-4 py-3 text-xs">
          {errorMsg}
        </div>
      )}

      {/* Top 4 Large Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
            ASSESSMENTS AUDITED
          </div>
          <div className="text-3xl font-display font-bold text-[#F4F4F5] mt-2 tabular-nums">
            {analytics?.runs_audited ?? 0}
          </div>
          <div className="text-xs text-[#71717A] mt-1">finalized runs</div>
        </div>

        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
            RULES EVALUATED
          </div>
          <div className="text-3xl font-display font-bold text-[#F4F4F5] mt-2 tabular-nums">
            {analytics?.rules_evaluated ?? 0}
          </div>
          <div className="text-xs text-[#71717A] mt-1">
            {analytics?.active_rules_count ?? 19} clauses/run
          </div>
        </div>

        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
            COMPLIANCE SCORE
          </div>
          <div className="text-3xl font-display font-bold text-[#F4F4F5] mt-2 tabular-nums">
            {analytics ? `${analytics.compliance_score_pct}%` : '0%'}
          </div>
          <div className="text-xs text-[#71717A] mt-1">weighted pass rate</div>
        </div>

        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
            CLEAN PASS RATE
          </div>
          <div className="text-3xl font-display font-bold text-[#F4F4F5] mt-2 tabular-nums">
            {analytics ? `${analytics.clean_pass_rate_pct}%` : '0%'}
          </div>
          <div className="text-xs text-[#71717A] mt-1">no guideline breaches</div>
        </div>
      </div>

      {/* Middle 3 Large Analytics Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 1. Outcome mix */}
        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#E84C3D]" />
            <h2 className="text-sm font-display font-semibold text-[#F4F4F5]">Outcome mix</h2>
          </div>

          <div key={selectedClientId || 'all'} className="space-y-4">
            {/* Pass */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#D4D4D8]">Pass (P3 Clean)</span>
                <span className="font-mono text-[#A1A1AA] tabular-nums">
                  {analytics?.outcome_pass_count ?? 0} · {analytics?.outcome_pass_pct ?? 0}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#1C1C22] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#22C55E] animate-bar-x"
                  style={{ width: `${analytics?.outcome_pass_pct ?? 0}%`, animationDelay: '0ms' }}
                />
              </div>
            </div>

            {/* Conditional / Unknown */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#D4D4D8]">Conditional / Unknown (P2)</span>
                <span className="font-mono text-[#A1A1AA] tabular-nums">
                  {analytics?.outcome_conditional_count ?? 0} ·{' '}
                  {analytics?.outcome_conditional_pct ?? 0}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#1C1C22] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#F5A623] animate-bar-x"
                  style={{ width: `${analytics?.outcome_conditional_pct ?? 0}%`, animationDelay: '60ms' }}
                />
              </div>
            </div>

            {/* Breaches */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#D4D4D8]">Guideline Breaches (P1/Major)</span>
                <span className="font-mono text-[#A1A1AA] tabular-nums">
                  {analytics?.outcome_breach_count ?? 0} · {analytics?.outcome_breach_pct ?? 0}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#1C1C22] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#E84C3D] animate-bar-x"
                  style={{ width: `${analytics?.outcome_breach_pct ?? 0}%`, animationDelay: '120ms' }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* 2. Top triggered breaches */}
        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#F5A623]" />
            <h2 className="text-sm font-display font-semibold text-[#F4F4F5]">
              Top triggered breaches
            </h2>
          </div>

          {!analytics || analytics.top_breaches.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#71717A]">
              No guideline breaches recorded yet. Run client assessments to populate breach rankings.
            </div>
          ) : (
            <div key={selectedClientId || 'all-breaches'} className="space-y-2.5">
              {analytics.top_breaches.slice(0, 5).map((item, idx) => {
                const prio = mapSeverityToPriority(item.severity);
                return (
                  <div key={item.clause_id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#D4D4D8] truncate flex items-center gap-1.5">
                        <span
                          className={`text-[9px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${prio.badgeClass}`}
                        >
                          {prio.code}
                        </span>
                        <span className="font-mono text-[#FF6B6B]">{item.clause_id}</span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="font-mono text-[#A1A1AA] shrink-0 tabular-nums">
                        {item.count}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#1C1C22] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#E84C3D]/80 animate-bar-x"
                        style={{
                          width: `${Math.max(10, (item.count / maxBreachCount) * 100)}%`,
                          animationDelay: `${idx * 60}ms`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 3. Bindable rate */}
        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#E84C3D]" />
            <h2 className="text-sm font-display font-semibold text-[#F4F4F5]">Bindable rate</h2>
          </div>

          <div className="py-4">
            <div className="text-4xl font-display font-bold text-[#F4F4F5] tabular-nums">
              {analytics ? `${analytics.bindable_rate_pct}%` : '0%'}
            </div>
            <p className="text-xs text-[#A1A1AA] mt-2 leading-relaxed">
              Clean + P2 conditional submissions (Low &amp; Moderate tiers) — eligible for quotation
              without hard decline.
            </p>
          </div>

          <div className="text-[11px] font-mono text-[#71717A] border-t border-[#232329] pt-3">
            {analytics?.assessed_clients ?? 0} of {analytics?.total_clients ?? 0} clients assessed
          </div>
        </div>
      </div>

      {/* Bottom Clause Breach Breakdown Table (Matches PDF Page 4 bottom section) */}
      <div className="bg-[#141418] border border-[#232329] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#232329] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#E84C3D]" />
            <h2 className="text-sm font-display font-semibold text-[#F4F4F5]">
              Clause breach breakdown
            </h2>
          </div>
          <button
            type="button"
            onClick={exportCsv}
            disabled={!analytics || analytics.top_breaches.length === 0}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[11px] font-mono text-[#A1A1AA] hover:text-[#F4F4F5] transition disabled:opacity-40"
          >
            <Download className="w-3 h-3" />
            CSV
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#232329] text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                <th className="px-5 py-2.5">CLAUSE &amp; RULE</th>
                <th className="px-5 py-2.5">PRIORITY</th>
                <th className="px-5 py-2.5">SEVERITY</th>
                <th className="px-5 py-2.5 text-right">COUNT</th>
                <th className="px-5 py-2.5 text-right">SHARE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232329] text-xs">
              {!analytics || analytics.top_breaches.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-6 text-center text-[#71717A]">
                    No clause breaches in current scope.
                  </td>
                </tr>
              ) : (
                analytics.top_breaches.map((b) => {
                  const prio = mapSeverityToPriority(b.severity);
                  return (
                  <tr key={b.clause_id} className="hover:bg-[#18181D] transition">
                    <td className="px-5 py-3">
                      <span className="font-mono font-semibold text-[#F4F4F5] mr-2">
                        {b.clause_id}
                      </span>
                      <span className="text-[#A1A1AA]">{b.label}</span>
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded border ${prio.badgeClass}`}
                      >
                        {prio.label}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                          b.severity === 'Critical'
                            ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                            : b.severity === 'Major'
                              ? 'bg-[#F5A623]/15 border-[#F5A623]/30 text-[#F5A623]'
                              : 'bg-[#1C1C22] border-[#2A2A32] text-[#A1A1AA]'
                        }`}
                      >
                        {b.severity}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-[#F4F4F5] tabular-nums">
                      {b.count}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-[#22C55E] tabular-nums">
                      {b.share_pct}%
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
