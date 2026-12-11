import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { ClientSummary, PortfolioBreachItem } from '../types/omniRisk';
import {
  mapSeverityToPriority,
  REGULATORY_BASIS_LABEL,
  REGULATORY_BASIS_TOOLTIP,
} from '../utils/priorityTiers';

interface CriticalBreachesPageProps {
  clients: ClientSummary[];
  initialClientId?: string;
  onSelectClientInWorkspace?: (clientId: string) => void;
}

export function CriticalBreachesPage({
  clients,
  initialClientId = '',
  onSelectClientInWorkspace,
}: CriticalBreachesPageProps) {
  const [selectedClientId, setSelectedClientId] = useState<string>(initialClientId);
  const [breaches, setBreaches] = useState<PortfolioBreachItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | 'P1' | 'P2'>('ALL');

  const loadBreaches = async (cid: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await apiClient.listPortfolioBreaches(cid || null);
      setBreaches(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load portfolio breaches');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBreaches(selectedClientId);
  }, [selectedClientId]);

  const counts = useMemo(() => {
    let p1 = 0;
    let p2 = 0;
    const clientSet = new Set<string>();
    for (const b of breaches) {
      clientSet.add(b.client_id);
      const pr = mapSeverityToPriority(b.severity);
      if (pr.code === 'P1') p1 += 1;
      else p2 += 1;
    }
    return { total: breaches.length, p1, p2, affectedClients: clientSet.size };
  }, [breaches]);

  const visibleBreaches = useMemo(() => {
    if (priorityFilter === 'ALL') return breaches;
    return breaches.filter((b) => mapSeverityToPriority(b.severity).code === priorityFilter);
  }, [breaches, priorityFilter]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
            AUDIT REPORTS
          </div>
          <h1 className="text-2xl font-display font-bold text-[#F4F4F5] tracking-tight mt-0.5">
            Critical Breaches
          </h1>
          <p className="text-sm text-[#A1A1AA] mt-1 max-w-2xl">
            Deterministic P1 Knockout and P2 Conditional guideline breaches across assessed
            commercial property files, verified against verbatim manual clauses.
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
            onClick={() => void loadBreaches(selectedClientId)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
            TOTAL BREACHES
          </div>
          <div className="text-3xl font-display font-bold text-[#F4F4F5] mt-2 tabular-nums">
            {counts.total}
          </div>
          <div className="text-xs text-[#71717A] mt-1">active across latest runs</div>
        </div>

        <div className="bg-[#141418] border border-rose-500/25 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-rose-400">
              P1 · KNOCKOUT
            </span>
            <AlertOctagon className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-3xl font-display font-bold text-rose-400 mt-2 tabular-nums">
            {counts.p1}
          </div>
          <div className="text-xs text-[#71717A] mt-1">critical / decline triggers</div>
        </div>

        <div className="bg-[#141418] border border-[#F5A623]/25 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#F5A623]">
              P2 · CONDITIONAL
            </span>
            <AlertTriangle className="w-4 h-4 text-[#F5A623]" />
          </div>
          <div className="text-3xl font-display font-bold text-[#F5A623] mt-2 tabular-nums">
            {counts.p2}
          </div>
          <div className="text-xs text-[#71717A] mt-1">major / bindable w/ warranty</div>
        </div>

        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
            AFFECTED CLIENTS
          </div>
          <div className="text-3xl font-display font-bold text-[#F4F4F5] mt-2 tabular-nums">
            {counts.affectedClients}
          </div>
          <div className="text-xs text-[#71717A] mt-1">out of {clients.length} workspaces</div>
        </div>
      </div>

      {/* Priority Filter Pills */}
      <div className="flex items-center gap-2">
        {(['ALL', 'P1', 'P2'] as const).map((pf) => (
          <button
            key={pf}
            type="button"
            onClick={() => setPriorityFilter(pf)}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono border transition ${
              priorityFilter === pf
                ? 'bg-[#2A1517] border-[#E84C3D] text-[#FF6B6B]'
                : 'bg-[#141418] border-[#232329] text-[#A1A1AA] hover:text-[#F4F4F5]'
            }`}
          >
            {pf === 'ALL' ? `All Breaches (${counts.total})` : pf === 'P1' ? `P1 Knockout (${counts.p1})` : `P2 Conditional (${counts.p2})`}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B] rounded-xl px-4 py-3 text-xs">
          {errorMsg}
        </div>
      )}

      {/* Breaches List */}
      <div className="bg-[#141418] border border-[#232329] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#232329] bg-[#111114] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#E84C3D]" />
            <h2 className="text-sm font-display font-semibold text-[#F4F4F5]">
              Triggered Guideline Breaches ({visibleBreaches.length})
            </h2>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-[#71717A]">Loading critical breaches...</div>
        ) : visibleBreaches.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#22C55E] flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            No breaches match the current filter.
          </div>
        ) : (
          <div className="divide-y divide-[#232329]">
            {visibleBreaches.map((b, idx) => {
              const prio = mapSeverityToPriority(b.severity);
              return (
                <div
                  key={`${b.client_id}-${b.clause_id}-${idx}`}
                  className="p-5 hover:bg-[#18181D] transition space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B]">
                        {b.clause_id}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded border ${prio.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${prio.dotClass}`} />
                        {prio.label}
                      </span>
                      <span className="text-sm font-semibold text-[#F4F4F5]">{b.client_name}</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#1C1C22] border border-[#2A2A32] text-[#A1A1AA]">
                        {b.irdai_product} · {b.risk_tier}
                      </span>
                    </div>

                    {onSelectClientInWorkspace && (
                      <button
                        type="button"
                        onClick={() => onSelectClientInWorkspace(b.client_id)}
                        className="text-[11px] font-mono text-[#FF6B6B] hover:underline"
                      >
                        Open Client Workspace →
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="bg-[#0B0B0D] border border-[#232329] rounded-lg p-3">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A] mb-1">
                        POLICY THRESHOLD ({b.source_document})
                      </div>
                      <div className="text-[#D4D4D8]">{b.policy_limit}</div>
                    </div>
                    <div className="bg-[#0B0B0D] border border-[#232329] rounded-lg p-3">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A] mb-1">
                        APPLICANT ACTUAL VALUE
                      </div>
                      <div className="text-[#F4F4F5] font-medium">{b.client_actual_value}</div>
                    </div>
                  </div>

                  {b.evidence_excerpt && (
                    <div className="bg-[#0F0F12] border border-[#232329] rounded-lg p-3 text-[11px] text-[#A1A1AA] leading-relaxed">
                      <span className="font-mono text-[#71717A] uppercase mr-2">Excerpt:</span>
                      {b.evidence_excerpt}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
