import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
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
  onViewCriticalBreaches?: () => void;
  onViewBindingConditions?: () => void;
}

const TIER_STYLES: Record<
  IndianRiskBrief['overall_risk_tier'],
  { bg: string; border: string; badge: string; text: string; iconBg: string; icon: React.ComponentType<{ className?: string }> }
> = {
  Low: {
    bg: 'bg-[#141418]',
    border: 'border-emerald-500/35',
    badge: 'bg-emerald-500/15 text-[#22C55E] border border-emerald-500/30',
    text: 'text-[#22C55E]',
    iconBg: 'bg-emerald-500/15 text-[#22C55E] border border-emerald-500/30',
    icon: ShieldCheck,
  },
  Moderate: {
    bg: 'bg-[#141418]',
    border: 'border-[#F5A623]/40',
    badge: 'bg-[#F5A623]/15 text-[#F5A623] border border-[#F5A623]/30',
    text: 'text-[#F5A623]',
    iconBg: 'bg-[#F5A623]/15 text-[#F5A623] border border-[#F5A623]/30',
    icon: AlertTriangle,
  },
  High: {
    bg: 'bg-[#141418]',
    border: 'border-orange-500/40',
    badge: 'bg-orange-500/15 text-orange-400 border border-orange-500/30',
    text: 'text-orange-400',
    iconBg: 'bg-orange-500/15 text-orange-400 border border-orange-500/30',
    icon: ShieldAlert,
  },
  Decline: {
    bg: 'bg-[#141418]',
    border: 'border-rose-500/45',
    badge: 'bg-rose-500/15 text-rose-400 border border-rose-500/30',
    text: 'text-rose-400',
    iconBg: 'bg-rose-500/15 text-rose-400 border border-rose-500/30',
    icon: AlertOctagon,
  },
};

const RULE_STATUS_BADGE: Record<RuleEvaluationStatus, string> = {
  PASS: 'bg-emerald-500/15 text-[#22C55E] border-emerald-500/30',
  BREACH: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  UNKNOWN: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30',
  NOT_APPLICABLE: 'bg-[#18181D] text-[#A1A1AA] border-[#2A2A32]',
  INSUFFICIENT_EVIDENCE: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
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
  onViewCriticalBreaches,
  onViewBindingConditions,
}: RiskScorecardProps) {
  const [conditions, setConditions] = useState<BindingCondition[]>([]);
  const [exportingPdf, setExportingPdf] = useState(false);

  const style = TIER_STYLES[brief.overall_risk_tier] || TIER_STYLES.Moderate;
  const TierIcon = style.icon;
  const execSeconds = brief.execution_time_ms ? (brief.execution_time_ms / 1000).toFixed(2) : null;

  useEffect(() => {
    if (isWhatIfPreview) {
      setConditions([]);
      return;
    }
    apiClient
      .listConditions(clientId)
      .then(setConditions)
      .catch(() => setConditions([]));
  }, [clientId, brief.assessment_id, isWhatIfPreview]);

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const blob = await apiClient.exportClientPdf(clientId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${clientName.replace(/\s+/g, '_').toLowerCase()}_underwriting_report.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5 print:space-y-4 print-reset">
      {isWhatIfPreview && (
        <div className="rounded-xl border border-[#F5A623]/40 bg-[#F5A623]/10 px-4 py-3 text-xs text-[#F5A623] flex items-center justify-between gap-2">
          <span>
            <strong>Non-Destructive What-If Preview:</strong> Calculated in-memory from temporary JSON edits. Database steps and audit history were not modified.
          </span>
        </div>
      )}

      {/* Decision Verdict Banner */}
      <div className={`rounded-xl border p-5 ${style.bg} ${style.border}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className={`p-3 rounded-xl ${style.iconBg}`}>
              <TierIcon className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide ${style.badge}`}>
                  {brief.overall_risk_tier} Risk
                  {brief.overall_risk_tier === 'High' ? ' (Conditional Approval)' : ''}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-[#18181D] text-[#F4F4F5] border border-[#2A2A32]">
                  IRDAI: {brief.recommended_irdai_product}
                </span>
                {brief.policy_version && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-[#16161B] text-[#A1A1AA] border border-[#2A2A32]">
                    Policy {brief.policy_version}
                  </span>
                )}
              </div>
              <p className={`text-sm font-semibold mt-1.5 ${style.text}`}>
                {IRDAI_PRODUCT_LABELS[brief.recommended_irdai_product] || brief.recommended_irdai_product}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="bg-[#111114] border border-[#232329] rounded-lg px-3.5 py-2 text-right">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A] font-semibold">
                Min. Applicable Deductible
              </div>
              <div className="text-sm font-mono font-bold text-[#F4F4F5] mt-0.5">
                {formatInrExact(brief.applicable_deductible_inr)}{' '}
                <span className="text-xs font-normal text-[#A1A1AA]">
                  ({formatInrCompact(brief.applicable_deductible_inr)})
                </span>
              </div>
            </div>

            {execSeconds && (
              <div className="bg-[#111114] border border-emerald-500/30 rounded-lg px-3.5 py-2 text-right">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#22C55E] font-semibold flex items-center gap-1 justify-end">
                  <Clock className="w-3 h-3" /> Execution Latency
                </div>
                <div className="text-sm font-mono font-bold text-[#22C55E] mt-0.5">
                  {execSeconds}s{' '}
                  <span className="text-[11px] font-medium text-[#71717A]">/ &lt;20s SLA</span>
                </div>
              </div>
            )}
          </div>
        </div>

        <p className="mt-4 text-sm text-[#E4E4E7] leading-relaxed bg-[#0B0B0D] rounded-lg p-3.5 border border-[#232329]">
          {brief.executive_summary}
        </p>

        {/* Provenance & Export Actions */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#71717A]">
          <div className="flex items-center gap-3 flex-wrap font-mono">
            {brief.model_used && <span>Model: <span className="text-[#A1A1AA]">{brief.model_used}</span></span>}
            {brief.prompt_version && <span>Prompt: <span className="text-[#A1A1AA]">{brief.prompt_version}</span></span>}
            {brief.assessment_id && <span>Audit: <span className="text-[#A1A1AA]">{brief.assessment_id.slice(0, 8)}</span></span>}
          </div>
          <div className="flex items-center gap-2 print:hidden">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleExportPdf()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#16161B] border border-[#2A2A32] hover:bg-[#1E1E25] hover:border-[#3A3A44] text-[#E4E4E7] font-semibold transition disabled:opacity-50"
            >
              <FileText className="w-3 h-3 text-[#E84C3D]" /> {exportingPdf ? 'Exporting...' : 'Export PDF'}
            </button>
            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  `${clientName.replace(/\s+/g, '_').toLowerCase()}_risk_brief.json`,
                  JSON.stringify(brief, null, 2),
                  'application/json'
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#16161B] border border-[#2A2A32] hover:bg-[#1E1E25] hover:border-[#3A3A44] text-[#E4E4E7] font-semibold transition"
            >
              <Download className="w-3 h-3 text-[#3B82F6]" /> Export JSON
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
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#16161B] border border-[#2A2A32] hover:bg-[#1E1E25] hover:border-[#3A3A44] text-[#E4E4E7] font-semibold transition"
            >
              <FileText className="w-3 h-3 text-[#F5A623]" /> Export MD
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#16161B] border border-[#2A2A32] hover:bg-[#1E1E25] hover:border-[#3A3A44] text-[#E4E4E7] font-semibold transition"
            >
              <Printer className="w-3 h-3 text-[#22C55E]" /> Print Report
            </button>
          </div>
        </div>
      </div>

      {/* Insufficient Evidence Alert */}
      {brief.insufficient_evidence && (
        <div className="rounded-xl border border-orange-500/35 bg-orange-500/10 p-4 text-xs text-orange-300 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
          <div>
            <strong className="text-orange-200">Insufficient Documentary Evidence:</strong> One or more critical underwriting rules remain in{' '}
            <code className="font-mono text-orange-200">UNKNOWN</code> or <code className="font-mono text-orange-200">INSUFFICIENT_EVIDENCE</code>{' '}
            state. Final policy binding cannot rely on unverified assumptions.
          </div>
        </div>
      )}

      {/* Skipped Documents Alert */}
      {brief.skipped_documents.length > 0 && (
        <div className="rounded-xl border border-[#F5A623]/35 bg-[#F5A623]/10 p-4">
          <div className="flex items-center gap-2 text-[#F5A623] font-bold text-sm mb-2">
            <FileWarning className="w-4 h-4 text-[#F5A623]" />
            Skipped / Unverified Onboarding Documents ({brief.skipped_documents.length})
          </div>
          <ul className="list-disc list-inside text-xs text-[#F5A623]/90 space-y-1">
            {brief.skipped_documents.map((doc, idx) => (
              <li key={idx}>{doc}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Key Risk Indicators */}
      {brief.key_risk_indicators.length > 0 && (
        <div className="bg-[#141418] rounded-xl border border-[#26262C] p-4">
          <h4 className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#71717A] mb-2.5">
            Key Risk Indicators
          </h4>
          <div className="flex flex-wrap gap-2">
            {brief.key_risk_indicators.map((kri, idx) => (
              <span
                key={idx}
                className="px-3 py-1.5 rounded-lg bg-[#16161B] text-[#E4E4E7] text-xs font-medium border border-[#2A2A32]"
              >
                {kri}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Compact Clickable Summary Badges for Critical Breaches & Binding Conditions (Full tables live in dedicated Audit Reports pages) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => onViewCriticalBreaches?.()}
          className={`text-left rounded-xl border p-4 flex items-center justify-between gap-3 transition ${
            brief.guideline_breaches.length > 0
              ? 'bg-[#1F1415] border-[#4A2224] hover:border-[#E84C3D]'
              : 'bg-[#141418] border-[#26262C] hover:border-[#3A3A44]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#2A1517] border border-[#4A2024] flex items-center justify-center shrink-0">
              {brief.guideline_breaches.length > 0 ? (
                <ShieldAlert className="w-4 h-4 text-[#FF6B6B]" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#22C55E]" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-display font-bold text-[#F4F4F5]">
                {brief.guideline_breaches.length} Critical / Guideline{' '}
                {brief.guideline_breaches.length === 1 ? 'Breach' : 'Breaches'}
              </div>
              <div className="text-xs text-[#A1A1AA] truncate">
                {brief.guideline_breaches.length > 0
                  ? brief.guideline_breaches.map((b) => b.clause_id).join(', ')
                  : 'All evaluated clauses compliant'}
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-[#FF6B6B] shrink-0">
            View <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onViewBindingConditions?.()}
          className="text-left rounded-xl border border-[#26262C] hover:border-[#F5A623]/60 bg-[#141418] p-4 flex items-center justify-between gap-3 transition"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#F5A623]/15 border border-[#F5A623]/30 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4 text-[#F5A623]" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-display font-bold text-[#F4F4F5]">
                {conditions.length > 0
                  ? conditions.length
                  : brief.conditional_binding_requirements.length}{' '}
                Binding Conditions
              </div>
              <div className="text-xs text-[#A1A1AA] truncate">
                {conditions.filter((c) => c.status === 'OPEN').length} open ·{' '}
                {conditions.filter((c) => c.status === 'VERIFIED').length} verified
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-[#F5A623] shrink-0">
            Manage <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </button>
      </div>

      {/* 5-State Deterministic Rule Evaluations Breakdown */}
      {brief.rule_evaluations && brief.rule_evaluations.length > 0 && (
        <div id="section-rule-evaluations" className="bg-[#141418] rounded-xl border border-[#26262C] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#232329] bg-[#111114] flex items-center justify-between flex-wrap gap-2">
            <h4 className="text-sm font-bold text-[#F4F4F5]">
              Deterministic Rule Evaluations ({brief.rule_evaluations.length})
            </h4>
            <span className="text-xs font-mono text-[#71717A]">5-State Underwriting Engine</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#111114] text-[#71717A] font-mono text-[11px] uppercase tracking-wider border-b border-[#232329]">
                <tr>
                  <th className="px-4 py-2.5">Rule / Clause</th>
                  <th className="px-4 py-2.5">State</th>
                  <th className="px-4 py-2.5">Applicant Value</th>
                  <th className="px-4 py-2.5">Explanation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#232329]">
                {brief.rule_evaluations.map((r) => (
                  <tr key={r.rule_id} className="hover:bg-[#18181D] transition">
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="font-mono font-bold text-[#F4F4F5]">{r.rule_id}</div>
                      <button
                        type="button"
                        onClick={() => onSelectClause?.(r.clause_id)}
                        className="font-mono text-[11px] text-[#FF6B6B] hover:underline"
                      >
                        {r.clause_id}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold border ${
                          RULE_STATUS_BADGE[r.status] || RULE_STATUS_BADGE.UNKNOWN
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-[#E4E4E7]">{r.applicant_value}</td>
                    <td className="px-4 py-2.5 text-[#A1A1AA]">{r.explanation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Mandatory Endorsements & Loadings */}
      <div className="bg-[#141418] rounded-xl border border-[#26262C] p-4">
        <h4 className="text-sm font-bold text-[#F4F4F5] mb-3">
          Mandatory Endorsements &amp; Loadings ({brief.mandatory_endorsements.length})
        </h4>
        {brief.mandatory_endorsements.length === 0 ? (
          <p className="text-xs text-[#71717A]">Standard IRDAI policy wording applies.</p>
        ) : (
          <ul className="space-y-2 text-xs text-[#E4E4E7]">
            {brief.mandatory_endorsements.map((end, idx) => (
              <li key={idx} className="p-2.5 rounded-lg bg-[#0B0B0D] border border-[#232329]">
                {end}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
