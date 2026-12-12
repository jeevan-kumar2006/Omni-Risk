import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileJson,
  FileText,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type {
  BindingCondition,
  BindingConditionStatus,
  ClientDetail,
  ClientSummary,
  IndianRiskBrief,
  RuleEvaluation,
} from '../types/omniRisk';
import {
  mapRiskTierToPriority,
  mapRuleEvaluationToPriority,
  REGULATORY_BASIS_LABEL,
  REGULATORY_BASIS_TOOLTIP,
  sortClientsByApprovalPriority,
} from '../utils/priorityTiers';

interface RiskTriageBoardProps {
  clients: ClientSummary[];
  clientDetail: ClientDetail;
  brief: IndianRiskBrief | null;
  isWhatIfPreview: boolean;
  assessing: boolean;
  elapsedSec: number;
  tierFilter: 'ALL' | 'Low' | 'Moderate' | 'High' | 'Decline';
  onTierFilterChange: (tier: 'ALL' | 'Low' | 'Moderate' | 'High' | 'Decline') => void;
  onRunAssessment: () => void;
  onOpenImportJson: () => void;
  onOpenSubmitModal: () => void;
  onOpenTab: (tab: 'scorecard' | 'onboarding' | 'inspector' | 'history') => void;
  onToggleEvidence: () => void;
  onHighlightClause: (clauseId: string) => void;
}

const STEP_META = [
  { num: 1, code: '01', label: 'Valuation & GST' },
  { num: 2, code: '02', label: 'Structure & Roof' },
  { num: 3, code: '03', label: 'Fire NOC & Safety' },
  { num: 4, code: '04', label: 'Claims & Exposure' },
];

function formatInr(amount?: number | null): string {
  if (amount == null) return '—';
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function RiskTriageBoard({
  clients,
  clientDetail,
  brief,
  isWhatIfPreview,
  assessing,
  elapsedSec,
  tierFilter,
  onTierFilterChange,
  onRunAssessment,
  onOpenImportJson,
  onOpenSubmitModal,
  onOpenTab,
  onToggleEvidence,
  onHighlightClause,
}: RiskTriageBoardProps) {
  const [selectedRuleIdx, setSelectedRuleIdx] = useState<number>(0);
  const [conditions, setConditions] = useState<BindingCondition[]>([]);
  const [updatingCondId, setUpdatingCondId] = useState<string | null>(null);
  const [condError, setCondError] = useState<string | null>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const sortedClients = useMemo(
    () => sortClientsByApprovalPriority(clients),
    [clients]
  );

  const clientIndex = useMemo(() => {
    const idx = sortedClients.findIndex((c) => c.id === clientDetail.id);
    return idx >= 0 ? idx + 1 : 1;
  }, [sortedClients, clientDetail.id]);

  const verdictPriority = useMemo(
    () => mapRiskTierToPriority(brief?.overall_risk_tier ?? null),
    [brief?.overall_risk_tier]
  );

  const step1Json = clientDetail.steps['1']?.extracted_json as Record<string, unknown> | undefined;
  const gstin = typeof step1Json?.gstin === 'string' && step1Json.gstin ? step1Json.gstin : null;

  const evaluations: RuleEvaluation[] = useMemo(() => {
    return brief?.rule_evaluations ?? [];
  }, [brief]);

  useEffect(() => {
    setSelectedRuleIdx(0);
    setShowExportMenu(false);
  }, [clientDetail.id, brief?.assessment_id]);

  useEffect(() => {
    apiClient
      .listConditions(clientDetail.id)
      .then(setConditions)
      .catch(() => setConditions([]));
  }, [clientDetail.id, brief?.assessment_id]);

  const selectedRule = evaluations[selectedRuleIdx] || null;

  const matchingEvidence = useMemo(() => {
    if (!selectedRule || !brief?.retrieved_evidence) return null;
    return (
      brief.retrieved_evidence.find(
        (ev) => ev.clause_id.toUpperCase() === selectedRule.clause_id.toUpperCase()
      ) || null
    );
  }, [selectedRule, brief]);

  const matchingCondition = useMemo(() => {
    if (!selectedRule) return null;
    return (
      conditions.find(
        (c) =>
          c.clause_id && c.clause_id.toUpperCase() === selectedRule.clause_id.toUpperCase()
      ) || null
    );
  }, [selectedRule, conditions]);

  const outcomeCounts = useMemo(() => {
    let pass = 0;
    let warn = 0;
    let breach = 0;
    for (const ev of evaluations) {
      if (ev.status === 'PASS') pass += 1;
      else if (ev.status === 'BREACH') breach += 1;
      else if (ev.status !== 'NOT_APPLICABLE') warn += 1;
    }
    const activeTotal = Math.max(1, pass + warn + breach);
    return {
      pass,
      warn,
      breach,
      passPct: (pass / activeTotal) * 100,
      warnPct: (warn / activeTotal) * 100,
      breachPct: (breach / activeTotal) * 100,
    };
  }, [evaluations]);

  const completedStepsCount = Object.values(clientDetail.steps).filter(
    (s) => s.status !== 'PENDING'
  ).length;
  const skippedStepsCount = Object.values(clientDetail.steps).filter(
    (s) => s.status === 'SKIPPED'
  ).length;
  const canSubmitToAdmin = completedStepsCount >= 4 && Boolean(brief);

  const statusInfo = brief
    ? { label: 'Assessed', dot: 'bg-[#22C55E]', text: 'text-[#22C55E]' }
    : completedStepsCount === 4 && skippedStepsCount === 0
      ? { label: 'Ready to assess', dot: 'bg-[#3B82F6]', text: 'text-blue-400' }
      : skippedStepsCount > 0
        ? { label: 'Incomplete', dot: 'bg-[#F5A623]', text: 'text-[#F5A623]' }
        : { label: 'In progress', dot: 'bg-[#F5A623]', text: 'text-[#F5A623]' };

  const latencyMs = brief?.execution_time_ms ?? null;
  const slaHealthy = latencyMs !== null && latencyMs <= 20000;

  const handleUpdateCondition = async (
    cond: BindingCondition,
    nextStatus: BindingConditionStatus
  ) => {
    setUpdatingCondId(cond.id);
    setCondError(null);
    try {
      const updated = await apiClient.updateCondition(clientDetail.id, cond.id, {
        status: nextStatus,
        evidence_note:
          nextStatus === 'EVIDENCE_SUBMITTED'
            ? 'Submitted via Risk Triage Inspector'
            : cond.evidence_note || undefined,
        waiver_reason:
          nextStatus === 'WAIVED'
            ? 'Waived during underwriting triage review'
            : cond.waiver_reason || undefined,
      });
      setConditions((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      setCondError(err instanceof Error ? err.message : 'Could not update binding condition');
    } finally {
      setUpdatingCondId(null);
    }
  };

  const handleExportBriefJson = () => {
    if (!brief) return;
    setShowExportMenu(false);
    const blob = new Blob([JSON.stringify(brief, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${clientDetail.slug || clientDetail.id}-risk-brief.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportBriefPdf = async () => {
    if (!brief) return;
    setExportingPdf(true);
    setShowExportMenu(false);
    setCondError(null);
    try {
      const blob = await apiClient.exportClientPdf(clientDetail.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${clientDetail.slug || clientDetail.id}-underwriting-report.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setCondError(err instanceof Error ? err.message : 'Failed to export PDF report');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="bg-[#111114] border border-[#232329] rounded-2xl overflow-hidden shadow-xl">
      {/* 1. Top Compact Header Bar (Cleaned: Import JSON, Policy icon, Run Assessment, Submit to Admin) */}
      <div className="px-4 py-3 border-b border-[#232329] flex flex-wrap items-center justify-between gap-3 bg-[#121216]">
        <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
          <span className="text-xs font-mono font-bold text-[#F4F4F5] shrink-0">
            #{clientIndex} · <span className="text-[#E84C3D]">{clientDetail.file_id || gstin || clientDetail.id.slice(0, 12)}</span>
          </span>
          {gstin && (
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#18181D] border border-[#2A2A32] text-[#A1A1AA]">
              GSTIN {gstin}
            </span>
          )}
          <span className="text-sm font-display font-semibold text-[#F4F4F5] truncate max-w-[260px]">
            {clientDetail.display_name}
          </span>
          <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusInfo.text}`}>
            <span className={`w-2 h-2 rounded-full ${statusInfo.dot}`} />
            {statusInfo.label}
          </span>
          {brief?.recommended_irdai_product && (
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B]">
              {brief.recommended_irdai_product}
            </span>
          )}
          {isWhatIfPreview && (
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#F5A623]/15 border border-[#F5A623]/30 text-[#F5A623]">
              WHAT-IF PREVIEW
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onOpenImportJson}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-xs text-[#D4D4D8] transition"
          >
            <FileJson className="w-3.5 h-3.5 text-[#A1A1AA]" />
            Import JSON
          </button>

          <button
            type="button"
            onClick={onToggleEvidence}
            title="Toggle Policy Evidence Panel"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[#A1A1AA] hover:text-[#F4F4F5] transition"
          >
            <BookOpen className="w-3.5 h-3.5" />
          </button>

          {/* Signature Coral-Red Primary Action Button */}
          <button
            type="button"
            onClick={onRunAssessment}
            disabled={assessing}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E84C3D] hover:bg-[#FF5A4E] text-white text-xs font-semibold transition coral-glow disabled:opacity-60"
          >
            {assessing ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>{elapsedSec.toFixed(1)}s</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Run Assessment</span>
              </>
            )}
          </button>

          {/* Submit Decision to Admin CTA */}
          <button
            type="button"
            onClick={onOpenSubmitModal}
            disabled={!canSubmitToAdmin}
            title={
              canSubmitToAdmin
                ? 'Submit completed & assessed client file to Admin queue'
                : 'Complete/skip all 4 steps and run an assessment before submitting'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#22C55E] hover:brightness-110 text-[#0B0B0D] text-xs font-bold transition disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Submit to Admin</span>
          </button>
        </div>
      </div>

      {/* 2. Compact Toolbar Strip (Removed client selector dropdown & What-If JSON button; Dual PDF/JSON Export menu) */}
      <div className="px-4 py-2.5 border-b border-[#232329] bg-[#0F0F12] flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex items-center gap-1 bg-[#141418] border border-[#232329] rounded-lg p-0.5">
          {(['ALL', 'Low', 'Moderate', 'High', 'Decline'] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => onTierFilterChange(tier)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition ${
                tierFilter === tier
                  ? 'bg-[#24242B] text-[#F4F4F5]'
                  : 'text-[#71717A] hover:text-[#D4D4D8]'
              }`}
            >
              {tier}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap relative">
          <button
            type="button"
            onClick={() => onOpenTab('onboarding')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[11px] text-[#A1A1AA] hover:text-[#F4F4F5] transition"
          >
            <FileText className="w-3 h-3" />
            4-Step Docs
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowExportMenu((m) => !m)}
              disabled={!brief || exportingPdf}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[11px] text-[#D4D4D8] hover:text-[#F4F4F5] transition disabled:opacity-40"
            >
              <Download className="w-3 h-3 text-[#E84C3D]" />
              <span>{exportingPdf ? 'Exporting PDF...' : 'Export Report'}</span>
              <ChevronDown className="w-3 h-3 text-[#71717A]" />
            </button>

            {showExportMenu && brief && (
              <div className="absolute right-0 mt-1.5 w-48 z-30 rounded-xl bg-[#141418] border border-[#2A2A32] shadow-2xl p-1.5 space-y-1">
                <button
                  type="button"
                  onClick={() => void handleExportBriefPdf()}
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E1E25] text-xs text-[#F4F4F5] flex items-center gap-2 transition"
                >
                  <FileText className="w-3.5 h-3.5 text-[#E84C3D]" />
                  Export as PDF
                </button>
                <button
                  type="button"
                  onClick={handleExportBriefJson}
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#1E1E25] text-xs text-[#D4D4D8] flex items-center gap-2 transition"
                >
                  <FileJson className="w-3.5 h-3.5 text-[#3B82F6]" />
                  Export as JSON
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSelectedRuleIdx(0)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[11px] text-[#A1A1AA] hover:text-[#F4F4F5] transition"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>
      </div>

      {/* 3. Visual Risk & Pipeline Strip */}
      <div className="p-4 space-y-4">
        <div className="bg-[#121216] border border-[#232329] rounded-xl p-4 space-y-3.5">
          {/* 4 Underwriting Stages + Verdict Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1 min-w-[280px]">
              {STEP_META.map((st) => {
                const state = clientDetail.steps[String(st.num)];
                const status = state?.status ?? 'PENDING';
                const style =
                  status === 'UPLOADED' || status === 'MANUAL'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-[#22C55E]'
                    : status === 'SKIPPED'
                      ? 'border-[#F5A623]/40 bg-[#F5A623]/10 text-[#F5A623]'
                      : 'border-[#2A2A32] bg-[#16161B] text-[#71717A]';
                return (
                  <button
                    key={st.num}
                    type="button"
                    onClick={() => onOpenTab('onboarding')}
                    className={`text-left px-3 py-2 rounded-lg border transition hover:brightness-110 ${style}`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span>{st.code}</span>
                      <span>{status}</span>
                    </div>
                    <div className="text-xs font-medium text-[#F4F4F5] mt-0.5 truncate">
                      {st.label}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Risk Verdict Compact Pill Cluster */}
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <div
                className={`px-3 py-2 rounded-lg border text-xs font-display font-bold ${
                  brief?.overall_risk_tier === 'Low'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-[#22C55E]'
                    : brief?.overall_risk_tier === 'Moderate'
                      ? 'bg-[#F5A623]/15 border-[#F5A623]/40 text-[#F5A623]'
                      : brief?.overall_risk_tier === 'High'
                        ? 'bg-orange-500/15 border-orange-500/40 text-orange-400'
                        : brief?.overall_risk_tier === 'Decline'
                          ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                          : 'bg-[#16161B] border-[#2A2A32] text-[#A1A1AA]'
                }`}
              >
                {brief ? `${brief.overall_risk_tier.toUpperCase()} RISK` : 'UNASSESSED'}
              </div>

              {verdictPriority && (
                <span
                  title={verdictPriority.approvalPriority}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-mono font-semibold ${verdictPriority.badgeClass}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${verdictPriority.dotClass}`} />
                  {verdictPriority.label}
                </span>
              )}

              <div className="px-3 py-2 rounded-lg bg-[#16161B] border border-[#2A2A32] text-xs font-mono text-[#D4D4D8]">
                Deductible:{' '}
                <span className="text-[#F4F4F5] font-semibold">
                  {formatInr(brief?.applicable_deductible_inr)}
                </span>
              </div>

              {latencyMs !== null && (
                <div
                  className={`px-2.5 py-2 rounded-lg border text-xs font-mono ${
                    slaHealthy
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-[#22C55E]'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                  }`}
                >
                  {(latencyMs / 1000).toFixed(2)}s {slaHealthy ? 'SLA OK' : '>20s'}
                </div>
              )}

              <span
                title={REGULATORY_BASIS_TOOLTIP}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#16161B] border border-[#2A2A32] text-[10px] font-mono text-[#A1A1AA]"
              >
                <ShieldCheck className="w-3 h-3 text-[#22C55E]" />
                {REGULATORY_BASIS_LABEL}
              </span>
            </div>
          </div>

          {/* Segmented Color-Coded Proportional Rule Outcomes Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-[#71717A]">
              <span>RULE OUTCOME SPECTRUM ({evaluations.length} CLAUSES)</span>
              <div className="flex items-center gap-3">
                <span className="text-[#22C55E]">{outcomeCounts.pass} PASS (P3)</span>
                <span className="text-[#F5A623]">{outcomeCounts.warn} CONDITIONAL (P2)</span>
                <span className="text-[#E84C3D]">{outcomeCounts.breach} BREACH (P1/P2)</span>
              </div>
            </div>
            <div
              key={`${clientDetail.id}-${brief?.assessment_id ?? 'none'}`}
              className="h-3.5 rounded-lg bg-[#1B1B21] border border-[#26262C] overflow-hidden flex gap-0.5 p-0.5"
            >
              {evaluations.length === 0 ? (
                <div className="w-full h-full rounded bg-[#232329]" />
              ) : (
                <>
                  {outcomeCounts.pass > 0 && (
                    <div
                      className="h-full rounded-sm bg-[#22C55E] animate-bar-x"
                      style={{ width: `${outcomeCounts.passPct}%`, animationDelay: '0ms' }}
                      title={`Pass (P3 Advisory): ${outcomeCounts.pass}`}
                    />
                  )}
                  {outcomeCounts.warn > 0 && (
                    <div
                      className="h-full rounded-sm bg-[#F5A623] animate-bar-x"
                      style={{ width: `${outcomeCounts.warnPct}%`, animationDelay: '60ms' }}
                      title={`Conditional / Unknown (P2): ${outcomeCounts.warn}`}
                    />
                  )}
                  {outcomeCounts.breach > 0 && (
                    <div
                      className="h-full rounded-sm bg-[#E84C3D] animate-bar-x"
                      style={{ width: `${outcomeCounts.breachPct}%`, animationDelay: '120ms' }}
                      title={`Breach (P1/P2): ${outcomeCounts.breach}`}
                    />
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {/* 4. Focused Clause Inspector Panel (Clause pill grid removed per spec; prev/next stepping preserved) */}
        {selectedRule ? (
          <div className="bg-[#141418] border border-[#2A2A32] rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232329] pb-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="w-2.5 h-2.5 rounded-full bg-[#E84C3D]" />
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#F4F4F5]">
                  INSPECTING CLAUSE {selectedRule.clause_id} · {selectedRuleIdx + 1} OF{' '}
                  {evaluations.length}
                </span>
                <span className="text-xs text-[#A1A1AA]">— {selectedRule.description}</span>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    disabled={selectedRuleIdx <= 0}
                    onClick={() => {
                      const next = Math.max(0, selectedRuleIdx - 1);
                      setSelectedRuleIdx(next);
                      onHighlightClause(evaluations[next].clause_id);
                    }}
                    className="p-1 rounded bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[#A1A1AA] disabled:opacity-40"
                    title="Previous clause"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={selectedRuleIdx >= evaluations.length - 1}
                    onClick={() => {
                      const next = Math.min(evaluations.length - 1, selectedRuleIdx + 1);
                      setSelectedRuleIdx(next);
                      onHighlightClause(evaluations[next].clause_id);
                    }}
                    className="p-1 rounded bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[#A1A1AA] disabled:opacity-40"
                    title="Next clause"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onHighlightClause(selectedRule.clause_id);
                    onToggleEvidence();
                  }}
                  className="text-[11px] font-mono text-[#FF6B6B] hover:underline"
                >
                  View in Policy Evidence →
                </button>
              </div>
            </div>

            {/* Structured Key-Value Boxes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {(() => {
                const rulePriority = mapRuleEvaluationToPriority(selectedRule);
                return (
                  <div className="bg-[#0B0B0D] border border-[#232329] rounded-lg p-3">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                      PRIORITY TIER
                    </div>
                    <div className="mt-1">
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold px-2 py-0.5 rounded border ${rulePriority.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${rulePriority.dotClass}`} />
                        {rulePriority.label}
                      </span>
                    </div>
                    <div className="text-[10px] text-[#71717A] mt-1">
                      {rulePriority.approvalPriority}
                    </div>
                  </div>
                );
              })()}

              <div className="bg-[#0B0B0D] border border-[#232329] rounded-lg p-3">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                  RULE STATUS
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[#F4F4F5]">
                  {selectedRule.status === 'PASS' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E]" />
                  ) : selectedRule.status === 'BREACH' ? (
                    <ShieldAlert className="w-3.5 h-3.5 text-[#E84C3D]" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-[#F5A623]" />
                  )}
                  <span>{selectedRule.status}</span>
                  {selectedRule.severity && (
                    <span className="text-[10px] font-mono text-[#A1A1AA]">
                      ({selectedRule.severity})
                    </span>
                  )}
                </div>
              </div>

              <div className="bg-[#0B0B0D] border border-[#232329] rounded-lg p-3">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                  APPLICANT VALUE
                </div>
                <div className="mt-1 text-xs font-mono text-[#F4F4F5] break-words">
                  {selectedRule.applicant_value || 'Not provided'}
                </div>
              </div>

              <div className="bg-[#0B0B0D] border border-[#232329] rounded-lg p-3">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                  POLICY THRESHOLD
                </div>
                <div className="mt-1 text-xs font-mono text-[#D4D4D8] break-words">
                  {selectedRule.policy_limit || 'See manual clause'}
                </div>
              </div>
            </div>

            {/* Explanation & Verbatim Policy Excerpt */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="bg-[#0F0F12] border border-[#232329] rounded-lg p-3">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A] mb-1">
                  DETERMINISTIC FINDING
                </div>
                <p className="text-xs text-[#D4D4D8] leading-relaxed">
                  {selectedRule.explanation}
                </p>
              </div>

              <div className="bg-[#0F0F12] border border-[#232329] rounded-lg p-3">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A] mb-1">
                  RETRIEVED POLICY EXCERPT ({selectedRule.clause_id})
                </div>
                <p className="text-xs text-[#A1A1AA] leading-relaxed line-clamp-4">
                  {matchingEvidence?.excerpt ||
                    'Run assessment or open Policy Evidence to inspect full retrieved clause text.'}
                </p>
              </div>
            </div>

            {/* Inline Action Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[#232329]">
              <div className="flex items-center gap-2 flex-wrap">
                {matchingCondition ? (
                  <>
                    <span className="text-[11px] font-mono text-[#A1A1AA]">
                      BINDING CONDITION:
                    </span>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#1C1C22] border border-[#2A2A32] text-[#F4F4F5]">
                      {matchingCondition.status}
                    </span>
                    {(['EVIDENCE_SUBMITTED', 'VERIFIED', 'WAIVED'] as BindingConditionStatus[]).map(
                      (nextSt) => (
                        <button
                          key={nextSt}
                          type="button"
                          disabled={
                            updatingCondId === matchingCondition.id ||
                            matchingCondition.status === nextSt
                          }
                          onClick={() => void handleUpdateCondition(matchingCondition, nextSt)}
                          className="px-2.5 py-1 rounded-md bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[10px] font-mono text-[#D4D4D8] disabled:opacity-40 transition"
                        >
                          → {nextSt.replace('_', ' ')}
                        </button>
                      )
                    )}
                  </>
                ) : (
                  <span className="text-[11px] text-[#71717A]">
                    No active binding condition linked to {selectedRule.clause_id}.
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenTab('onboarding')}
                  className="px-2.5 py-1 rounded-md bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[11px] text-[#D4D4D8] transition"
                >
                  Upload / Skip Step PDF
                </button>
                <button
                  type="button"
                  onClick={() => onOpenTab('inspector')}
                  className="px-2.5 py-1 rounded-md bg-[#2A1517] hover:bg-[#3A1B1E] border border-[#4A2024] text-[11px] font-medium text-[#FF6B6B] transition"
                >
                  Simulate in What-If JSON
                </button>
              </div>
            </div>

            {condError && (
              <div className="text-xs text-[#FF6B6B] bg-[#2A1517] border border-[#4A2024] rounded-lg px-3 py-2">
                {condError}
              </div>
            )}
          </div>
        ) : (
          <div className="bg-[#141418] border border-dashed border-[#2A2A32] rounded-xl p-6 text-center text-xs text-[#71717A]">
            No deterministic rule evaluations yet. Click{' '}
            <span className="text-[#FF6B6B] font-semibold">Run Assessment</span> to evaluate all
            19 Indian commercial P&amp;C clauses.
          </div>
        )}
      </div>
    </div>
  );
}
