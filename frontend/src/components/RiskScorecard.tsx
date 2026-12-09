import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  FileWarning,
  Printer,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type {
  BindingCondition,
  BindingConditionStatus,
  IndianRiskBrief,
  RuleEvaluationStatus,
} from '../types/omniRisk';
import { formatInrCompact, formatInrExact, IRDAI_PRODUCT_LABELS } from '../utils/formatInr';

interface RiskScorecardProps {
  clientId: string;
  clientName: string;
  brief: IndianRiskBrief;
  isWhatIfPreview?: boolean;
  onSelectClause?: (clauseId: string) => void;
}

const TIER_STYLES: Record<
  IndianRiskBrief['overall_risk_tier'],
  { bg: string; border: string; badge: string; text: string; icon: React.ComponentType<{ className?: string }> }
> = {
  Low: {
    bg: 'bg-emerald-50',
    border: 'border-emerald-300',
    badge: 'bg-emerald-600 text-white',
    text: 'text-emerald-900',
    icon: ShieldCheck,
  },
  Moderate: {
    bg: 'bg-amber-50',
    border: 'border-amber-300',
    badge: 'bg-amber-500 text-white',
    text: 'text-amber-950',
    icon: AlertTriangle,
  },
  High: {
    bg: 'bg-orange-50',
    border: 'border-orange-300',
    badge: 'bg-orange-600 text-white',
    text: 'text-orange-950',
    icon: ShieldAlert,
  },
  Decline: {
    bg: 'bg-rose-50',
    border: 'border-rose-300',
    badge: 'bg-rose-700 text-white',
    text: 'text-rose-950',
    icon: AlertOctagon,
  },
};

const SEVERITY_BADGE: Record<string, string> = {
  Warning: 'bg-amber-100 text-amber-800 border-amber-200',
  Major: 'bg-orange-100 text-orange-800 border-orange-200',
  Critical: 'bg-rose-100 text-rose-800 border-rose-200',
};

const RULE_STATUS_BADGE: Record<RuleEvaluationStatus, string> = {
  PASS: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  BREACH: 'bg-rose-100 text-rose-800 border-rose-200',
  UNKNOWN: 'bg-amber-100 text-amber-800 border-amber-200',
  NOT_APPLICABLE: 'bg-slate-100 text-slate-600 border-slate-200',
  INSUFFICIENT_EVIDENCE: 'bg-orange-100 text-orange-900 border-orange-200',
};

const COND_STATUS_BADGE: Record<BindingConditionStatus, string> = {
  OPEN: 'bg-slate-100 text-slate-700 border-slate-200',
  EVIDENCE_SUBMITTED: 'bg-amber-100 text-amber-800 border-amber-200',
  VERIFIED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  WAIVED: 'bg-indigo-100 text-indigo-800 border-indigo-200',
};

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function buildMarkdownReport(clientName: string, brief: IndianRiskBrief): string {
  const lines: string[] = [
    `# Omni Risk — Indian Commercial P&C Underwriting Brief`,
    ``,
    `- **Applicant:** ${clientName}`,
    `- **Risk Tier:** ${brief.overall_risk_tier}`,
    `- **Recommended IRDAI Product:** ${brief.recommended_irdai_product}`,
    `- **Min. Applicable Deductible:** ${formatInrExact(brief.applicable_deductible_inr)}`,
    `- **Policy Version:** ${brief.policy_version || 'v1.0.0'}`,
    `- **Model Used:** ${brief.model_used || 'deterministic'}`,
    `- **Assessment ID:** ${brief.assessment_id || 'preview'}`,
    ``,
    `## Executive Summary`,
    `${brief.executive_summary}`,
    ``,
    `## Guideline Breaches (${brief.guideline_breaches.length})`,
  ];
  if (brief.guideline_breaches.length === 0) {
    lines.push('None.');
  } else {
    for (const b of brief.guideline_breaches) {
      lines.push(`- **${b.clause_id}** [${b.severity}]: Policy limit \`${b.policy_limit}\` vs Applicant \`${b.client_actual_value}\` (${b.source_document})`);
    }
  }
  lines.push('', `## Conditional Binding Requirements (${brief.conditional_binding_requirements.length})`);
  for (const r of brief.conditional_binding_requirements) {
    lines.push(`- ${r}`);
  }
  lines.push('', `## Mandatory Endorsements (${brief.mandatory_endorsements.length})`);
  for (const e of brief.mandatory_endorsements) {
    lines.push(`- ${e}`);
  }
  return lines.join('\n');
}

export function RiskScorecard({
  clientId,
  clientName,
  brief,
  isWhatIfPreview = false,
  onSelectClause,
}: RiskScorecardProps) {
  const [conditions, setConditions] = useState<BindingCondition[]>([]);
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [condError, setCondError] = useState<string | null>(null);
  const [busyCondId, setBusyCondId] = useState<string | null>(null);

  const style = TIER_STYLES[brief.overall_risk_tier] || TIER_STYLES.Moderate;
  const TierIcon = style.icon;
  const execSeconds = brief.execution_time_ms ? (brief.execution_time_ms / 1000).toFixed(2) : null;

  useEffect(() => {
    if (isWhatIfPreview) {
      setConditions([]);
      return;
    }
    setCondError(null);
    apiClient
      .listConditions(clientId)
      .then(setConditions)
      .catch(() => setConditions([]));
  }, [clientId, brief.assessment_id, isWhatIfPreview]);

  const handleTransitionCondition = async (
    cond: BindingCondition,
    nextStatus: BindingConditionStatus
  ) => {
    setBusyCondId(cond.id);
    setCondError(null);
    const noteText = (draftNotes[cond.id] || '').trim();
    try {
      const updated = await apiClient.updateCondition(clientId, cond.id, {
        status: nextStatus,
        evidence_note:
          nextStatus === 'EVIDENCE_SUBMITTED' || nextStatus === 'VERIFIED'
            ? noteText || cond.evidence_note || undefined
            : undefined,
        waiver_reason: nextStatus === 'WAIVED' ? noteText || cond.waiver_reason || undefined : undefined,
      });
      setConditions((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      setCondError(err instanceof Error ? err.message : 'Condition update failed');
    } finally {
      setBusyCondId(null);
    }
  };

  return (
    <div className="space-y-5 print:space-y-4">
      {isWhatIfPreview && (
        <div className="rounded-xl border border-indigo-300 bg-indigo-50 px-4 py-3 text-xs text-indigo-900 flex items-center justify-between gap-2">
          <span>
            <strong>Non-Destructive What-If Preview:</strong> Calculated in-memory from temporary JSON edits. Database steps and audit history were not modified.
          </span>
        </div>
      )}

      {/* Decision Verdict Banner */}
      <div className={`rounded-xl border-2 p-5 ${style.bg} ${style.border}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className={`p-3 rounded-xl ${style.badge}`}>
              <TierIcon className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide ${style.badge}`}>
                  {brief.overall_risk_tier} Risk
                  {brief.overall_risk_tier === 'High' ? ' (Conditional Approval)' : ''}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-900 text-white">
                  IRDAI: {brief.recommended_irdai_product}
                </span>
                {brief.policy_version && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-white/80 text-slate-700 border border-slate-300">
                    Policy {brief.policy_version}
                  </span>
                )}
              </div>
              <p className={`text-sm font-semibold mt-1 ${style.text}`}>
                {IRDAI_PRODUCT_LABELS[brief.recommended_irdai_product] || brief.recommended_irdai_product}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="bg-white/90 border border-slate-200 rounded-lg px-3.5 py-2 text-right">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                Min. Applicable Deductible
              </div>
              <div className="text-sm font-bold text-slate-900">
                {formatInrExact(brief.applicable_deductible_inr)}{' '}
                <span className="text-xs font-normal text-slate-500">
                  ({formatInrCompact(brief.applicable_deductible_inr)})
                </span>
              </div>
            </div>

            {execSeconds && (
              <div className="bg-white/90 border border-emerald-200 rounded-lg px-3.5 py-2 text-right">
                <div className="text-[11px] uppercase tracking-wider text-emerald-700 font-semibold flex items-center gap-1 justify-end">
                  <Clock className="w-3 h-3" /> Execution Latency
                </div>
                <div className="text-sm font-bold text-emerald-800">
                  {execSeconds}s{' '}
                  <span className="text-[11px] font-medium text-emerald-600">/ &lt;20s SLA</span>
                </div>
              </div>
            )}
          </div>
        </div>

        <p className="mt-4 text-sm text-slate-800 leading-relaxed bg-white/75 rounded-lg p-3.5 border border-white">
          {brief.executive_summary}
        </p>

        {/* Provenance & Export Actions */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <div className="flex items-center gap-3 flex-wrap font-mono">
            {brief.model_used && <span>Model: {brief.model_used}</span>}
            {brief.prompt_version && <span>Prompt: {brief.prompt_version}</span>}
            {brief.assessment_id && <span>Audit: {brief.assessment_id.slice(0, 8)}</span>}
          </div>
          <div className="flex items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  `${clientName.replace(/\s+/g, '_').toLowerCase()}_risk_brief.json`,
                  JSON.stringify(brief, null, 2),
                  'application/json'
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold"
            >
              <Download className="w-3 h-3" /> Export JSON
            </button>
            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  `${clientName.replace(/\s+/g, '_').toLowerCase()}_risk_brief.md`,
                  buildMarkdownReport(clientName, brief),
                  'text/markdown'
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold"
            >
              <FileText className="w-3 h-3" /> Export MD
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold"
            >
              <Printer className="w-3 h-3" /> Print Report
            </button>
          </div>
        </div>
      </div>

      {/* Insufficient Evidence Alert */}
      {brief.insufficient_evidence && (
        <div className="rounded-xl border border-orange-300 bg-orange-50 p-4 text-xs text-orange-950 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
          <div>
            <strong>Insufficient Documentary Evidence:</strong> One or more critical underwriting rules remain in{' '}
            <code className="font-mono">UNKNOWN</code> or <code className="font-mono">INSUFFICIENT_EVIDENCE</code>{' '}
            state. Final policy binding cannot rely on unverified assumptions.
          </div>
        </div>
      )}

      {/* Skipped Documents Alert */}
      {brief.skipped_documents.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
          <div className="flex items-center gap-2 text-amber-900 font-bold text-sm mb-2">
            <FileWarning className="w-4 h-4 text-amber-600" />
            Skipped / Unverified Onboarding Documents ({brief.skipped_documents.length})
          </div>
          <ul className="list-disc list-inside text-xs text-amber-900 space-y-1">
            {brief.skipped_documents.map((doc, idx) => (
              <li key={idx}>{doc}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Key Risk Indicators */}
      {brief.key_risk_indicators.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
            Key Risk Indicators
          </h4>
          <div className="flex flex-wrap gap-2">
            {brief.key_risk_indicators.map((kri, idx) => (
              <span
                key={idx}
                className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-800 text-xs font-medium border border-slate-200"
              >
                {kri}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Guideline Breaches Comparison Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <h4 className="text-sm font-bold text-slate-900">
            Guideline Breaches ({brief.guideline_breaches.length})
          </h4>
          <span className="text-xs text-slate-500">Click a Clause ID to inspect policy evidence</span>
        </div>

        {brief.guideline_breaches.length === 0 ? (
          <div className="p-6 text-center text-sm text-emerald-700 flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            No deterministic underwriting breaches detected across evaluated clauses.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5">Clause ID</th>
                  <th className="px-4 py-2.5">Severity</th>
                  <th className="px-4 py-2.5">Policy Limit</th>
                  <th className="px-4 py-2.5">Client Actual Value</th>
                  <th className="px-4 py-2.5">Source Doc</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {brief.guideline_breaches.map((b, idx) => (
                  <tr key={`${b.clause_id}-${idx}`} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectClause?.(b.clause_id)}
                        className="font-mono font-bold text-indigo-700 hover:text-indigo-900 underline decoration-dotted"
                      >
                        {b.clause_id}
                      </button>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                          SEVERITY_BADGE[b.severity] || SEVERITY_BADGE.Warning
                        }`}
                      >
                        {b.severity}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{b.policy_limit}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{b.client_actual_value}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{b.source_document}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 5-State Deterministic Rule Evaluations Breakdown */}
      {brief.rule_evaluations && brief.rule_evaluations.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900">
              Deterministic Rule Evaluations ({brief.rule_evaluations.length})
            </h4>
            <span className="text-xs text-slate-500">5-State Underwriting Engine</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2">Rule / Clause</th>
                  <th className="px-4 py-2">State</th>
                  <th className="px-4 py-2">Applicant Value</th>
                  <th className="px-4 py-2">Explanation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {brief.rule_evaluations.map((r) => (
                  <tr key={r.rule_id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-800">{r.rule_id}</div>
                      <button
                        type="button"
                        onClick={() => onSelectClause?.(r.clause_id)}
                        className="font-mono text-[11px] text-indigo-700 hover:underline"
                      >
                        {r.clause_id}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                          RULE_STATUS_BADGE[r.status] || RULE_STATUS_BADGE.UNKNOWN
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{r.applicant_value}</td>
                    <td className="px-4 py-2.5 text-slate-600">{r.explanation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Persistent Conditional Binding Workflow & Mandatory Endorsements */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-slate-900">
              Conditional Binding Workflow (
              {conditions.length > 0 ? conditions.length : brief.conditional_binding_requirements.length})
            </h4>
            <span className="text-[11px] text-slate-500">Backend Persisted</span>
          </div>

          {condError && (
            <div className="p-2 rounded bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {condError}
            </div>
          )}

          {conditions.length > 0 ? (
            <ul className="space-y-3">
              {conditions.map((cond) => {
                const isBusy = busyCondId === cond.id;
                return (
                  <li key={cond.id} className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium text-slate-900">{cond.condition_text}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                          COND_STATUS_BADGE[cond.status]
                        }`}
                      >
                        {cond.status}
                      </span>
                    </div>

                    {cond.evidence_note && (
                      <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                        Evidence: {cond.evidence_note}
                      </div>
                    )}
                    {cond.waiver_reason && (
                      <div className="text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded px-2 py-1">
                        Waiver Reason: {cond.waiver_reason}
                      </div>
                    )}
                    {cond.updated_by && (
                      <div className="text-[10px] text-slate-500 font-mono">
                        Updated by {cond.updated_by}
                      </div>
                    )}

                    {cond.status !== 'VERIFIED' && cond.status !== 'WAIVED' && (
                      <div className="space-y-1.5 pt-1 print:hidden">
                        <input
                          type="text"
                          value={draftNotes[cond.id] || ''}
                          onChange={(e) => setDraftNotes({ ...draftNotes, [cond.id]: e.target.value })}
                          placeholder={
                            cond.status === 'OPEN'
                              ? 'Enter documentary evidence note or waiver reason...'
                              : 'Optional verification note...'
                          }
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                        />
                        <div className="flex flex-wrap gap-1.5">
                          {cond.status === 'OPEN' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleTransitionCondition(cond, 'EVIDENCE_SUBMITTED')}
                              className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold"
                            >
                              Submit Evidence
                            </button>
                          )}
                          {cond.status === 'EVIDENCE_SUBMITTED' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleTransitionCondition(cond, 'VERIFIED')}
                              className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                            >
                              Verify Condition
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleTransitionCondition(cond, 'WAIVED')}
                            className="px-2.5 py-1 rounded border border-indigo-300 text-indigo-700 hover:bg-indigo-50 text-[11px] font-semibold"
                          >
                            Waive (Audit Reason)
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : brief.conditional_binding_requirements.length === 0 ? (
            <p className="text-xs text-slate-500">No special pre-binding conditions required.</p>
          ) : (
            <ul className="space-y-2 text-xs text-slate-800">
              {brief.conditional_binding_requirements.map((req, idx) => (
                <li key={idx} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  {req}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <h4 className="text-sm font-bold text-slate-900 mb-3">
            Mandatory Endorsements &amp; Loadings ({brief.mandatory_endorsements.length})
          </h4>
          {brief.mandatory_endorsements.length === 0 ? (
            <p className="text-xs text-slate-500">Standard IRDAI policy wording applies.</p>
          ) : (
            <ul className="space-y-2 text-xs text-slate-800">
              {brief.mandatory_endorsements.map((end, idx) => (
                <li key={idx} className="p-2.5 rounded-lg bg-indigo-50/60 border border-indigo-100">
                  {end}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
