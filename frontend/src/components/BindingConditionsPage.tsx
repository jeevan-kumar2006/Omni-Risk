import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiClient } from '../api/client';
import type {
  BindingConditionStatus,
  ClientSummary,
  PortfolioConditionItem,
} from '../types/omniRisk';

interface BindingConditionsPageProps {
  clients: ClientSummary[];
  initialClientId?: string;
  onSelectClientInWorkspace?: (clientId: string) => void;
}

const COND_BADGE: Record<BindingConditionStatus, string> = {
  OPEN: 'bg-[#18181D] text-[#A1A1AA] border-[#2A2A32]',
  EVIDENCE_SUBMITTED: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30',
  VERIFIED: 'bg-emerald-500/15 text-[#22C55E] border-emerald-500/30',
  WAIVED: 'bg-[#2A1517] text-[#FF6B6B] border-[#4A2024]',
};

export function BindingConditionsPage({
  clients,
  initialClientId = '',
  onSelectClientInWorkspace,
}: BindingConditionsPageProps) {
  const [selectedClientId, setSelectedClientId] = useState<string>(initialClientId);
  const [statusFilter, setStatusFilter] = useState<'ALL' | BindingConditionStatus>('ALL');
  const [conditions, setConditions] = useState<PortfolioConditionItem[]>([]);
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadConditions = async (cid: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await apiClient.listPortfolioConditions(cid || null);
      setConditions(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load binding conditions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConditions(selectedClientId);
  }, [selectedClientId]);

  const counts = useMemo(() => {
    return {
      total: conditions.length,
      open: conditions.filter((c) => c.status === 'OPEN').length,
      submitted: conditions.filter((c) => c.status === 'EVIDENCE_SUBMITTED').length,
      verified: conditions.filter((c) => c.status === 'VERIFIED').length,
      waived: conditions.filter((c) => c.status === 'WAIVED').length,
    };
  }, [conditions]);

  const visibleConditions = useMemo(() => {
    if (statusFilter === 'ALL') return conditions;
    return conditions.filter((c) => c.status === statusFilter);
  }, [conditions, statusFilter]);

  const handleTransition = async (
    cond: PortfolioConditionItem,
    nextStatus: BindingConditionStatus
  ) => {
    setBusyId(cond.id);
    setErrorMsg(null);
    const noteText = (draftNotes[cond.id] || '').trim();
    try {
      const updated = await apiClient.updateCondition(cond.client_id, cond.id, {
        status: nextStatus,
        evidence_note:
          nextStatus === 'EVIDENCE_SUBMITTED' || nextStatus === 'VERIFIED'
            ? noteText || cond.evidence_note || undefined
            : undefined,
        waiver_reason:
          nextStatus === 'WAIVED' ? noteText || cond.waiver_reason || undefined : undefined,
      });
      setConditions((prev) =>
        prev.map((item) =>
          item.id === updated.id
            ? { ...item, ...updated, client_name: item.client_name }
            : item
        )
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Condition transition failed');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
            AUDIT REPORTS
          </div>
          <h1 className="text-2xl font-display font-bold text-[#F4F4F5] tracking-tight mt-0.5">
            Binding Conditions
          </h1>
          <p className="text-sm text-[#A1A1AA] mt-1 max-w-2xl">
            Backend-persisted pre-binding compliance workflow (`OPEN → EVIDENCE_SUBMITTED → VERIFIED / WAIVED`) across all commercial P&amp;C files.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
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
            onClick={() => void loadConditions(selectedClientId)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">OPEN</div>
          <div className="text-3xl font-display font-bold text-[#F4F4F5] mt-2 tabular-nums">
            {counts.open}
          </div>
        </div>
        <div className="bg-[#141418] border border-[#F5A623]/25 rounded-xl p-5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#F5A623]">
            EVIDENCE SUBMITTED
          </div>
          <div className="text-3xl font-display font-bold text-[#F5A623] mt-2 tabular-nums">
            {counts.submitted}
          </div>
        </div>
        <div className="bg-[#141418] border border-emerald-500/25 rounded-xl p-5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#22C55E]">
            VERIFIED
          </div>
          <div className="text-3xl font-display font-bold text-[#22C55E] mt-2 tabular-nums">
            {counts.verified}
          </div>
        </div>
        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#FF6B6B]">WAIVED</div>
          <div className="text-3xl font-display font-bold text-[#FF6B6B] mt-2 tabular-nums">
            {counts.waived}
          </div>
        </div>
      </div>

      {/* Status Filter Pills */}
      <div className="flex items-center gap-2 flex-wrap">
        {(['ALL', 'OPEN', 'EVIDENCE_SUBMITTED', 'VERIFIED', 'WAIVED'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono border transition ${
              statusFilter === st
                ? 'bg-[#2A1517] border-[#E84C3D] text-[#FF6B6B]'
                : 'bg-[#141418] border-[#232329] text-[#A1A1AA] hover:text-[#F4F4F5]'
            }`}
          >
            {st.replace('_', ' ')}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B] rounded-xl px-4 py-3 text-xs">
          {errorMsg}
        </div>
      )}

      {/* Interactive Workflow List */}
      <div className="bg-[#141418] border border-[#232329] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#232329] bg-[#111114] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#22C55E]" />
            <h2 className="text-sm font-display font-semibold text-[#F4F4F5]">
              Persisted Binding Warranties ({visibleConditions.length})
            </h2>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-[#71717A]">
            Loading binding conditions...
          </div>
        ) : visibleConditions.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#71717A] flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#22C55E]" />
            No binding conditions match the selected filter.
          </div>
        ) : (
          <div className="divide-y divide-[#232329]">
            {visibleConditions.map((cond) => {
              const isBusy = busyId === cond.id;
              return (
                <div key={cond.id} className="p-5 space-y-3 hover:bg-[#18181D] transition">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-[#F4F4F5]">
                          {cond.client_name}
                        </span>
                        {cond.clause_id && (
                          <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B]">
                            {cond.clause_id}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${COND_BADGE[cond.status]}`}
                        >
                          {cond.status}
                        </span>
                      </div>
                      <p className="text-xs text-[#D4D4D8] leading-relaxed">
                        {cond.condition_text}
                      </p>
                    </div>

                    {onSelectClientInWorkspace && (
                      <button
                        type="button"
                        onClick={() => onSelectClientInWorkspace(cond.client_id)}
                        className="text-[11px] font-mono text-[#FF6B6B] hover:underline shrink-0"
                      >
                        Open Client →
                      </button>
                    )}
                  </div>

                  {cond.evidence_note && (
                    <div className="text-[11px] text-[#22C55E] bg-emerald-500/10 border border-emerald-500/25 rounded px-3 py-1.5">
                      Evidence: {cond.evidence_note}
                    </div>
                  )}
                  {cond.waiver_reason && (
                    <div className="text-[11px] text-[#FF6B6B] bg-[#2A1517] border border-[#4A2024] rounded px-3 py-1.5">
                      Waiver Reason: {cond.waiver_reason}
                    </div>
                  )}
                  {cond.updated_by && (
                    <div className="text-[10px] font-mono text-[#71717A]">
                      Last updated by {cond.updated_by}
                    </div>
                  )}

                  {cond.status !== 'VERIFIED' && cond.status !== 'WAIVED' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={draftNotes[cond.id] || ''}
                        onChange={(e) =>
                          setDraftNotes((prev) => ({ ...prev, [cond.id]: e.target.value }))
                        }
                        placeholder={
                          cond.status === 'OPEN'
                            ? 'Enter evidence note (min 3 chars) or waiver reason (min 5 chars)...'
                            : 'Optional reviewer verification note...'
                        }
                        className="flex-1 min-w-[240px] px-3 py-1.5 rounded-lg bg-[#0B0B0D] border border-[#2A2A32] focus:border-[#E84C3D] focus:outline-none text-xs text-[#F4F4F5]"
                      />
                      {cond.status === 'OPEN' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleTransition(cond, 'EVIDENCE_SUBMITTED')}
                          className="px-3 py-1.5 rounded-lg bg-[#F5A623] hover:brightness-110 text-[#0B0B0D] text-xs font-bold transition disabled:opacity-50"
                        >
                          Submit Evidence
                        </button>
                      )}
                      {cond.status === 'EVIDENCE_SUBMITTED' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleTransition(cond, 'VERIFIED')}
                          className="px-3 py-1.5 rounded-lg bg-[#22C55E] hover:brightness-110 text-[#0B0B0D] text-xs font-bold transition disabled:opacity-50"
                        >
                          Verify Condition
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleTransition(cond, 'WAIVED')}
                        className="px-3 py-1.5 rounded-lg border border-[#E84C3D]/40 bg-[#2A1517]/60 hover:bg-[#2A1517] text-[#FF6B6B] text-xs font-semibold transition disabled:opacity-50"
                      >
                        Waive (Audit Reason)
                      </button>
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
