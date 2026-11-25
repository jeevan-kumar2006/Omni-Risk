import React, { useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  Clock,
  FileWarning,
  ShieldAlert,
  ShieldCheck,
  Square,
} from 'lucide-react';
import type { IndianRiskBrief } from '../types/omniRisk';
import { formatInrCompact, formatInrExact, IRDAI_PRODUCT_LABELS } from '../utils/formatInr';

interface RiskScorecardProps {
  brief: IndianRiskBrief;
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

export function RiskScorecard({ brief }: RiskScorecardProps) {
  const [checkedConditions, setCheckedConditions] = useState<Record<number, boolean>>({});
  const style = TIER_STYLES[brief.overall_risk_tier] || TIER_STYLES.Moderate;
  const TierIcon = style.icon;

  const execSeconds = brief.execution_time_ms ? (brief.execution_time_ms / 1000).toFixed(2) : null;

  const toggleCondition = (idx: number) => {
    setCheckedConditions((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  return (
    <div className="space-y-5">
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
              </div>
              <p className={`text-sm font-semibold mt-1 ${style.text}`}>
                {IRDAI_PRODUCT_LABELS[brief.recommended_irdai_product] || brief.recommended_irdai_product}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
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
                  <Clock className="w-3 h-3" /> Execution Timer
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
      </div>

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
          <span className="text-xs text-slate-500">100% Clause-ID Grounded</span>
        </div>

        {brief.guideline_breaches.length === 0 ? (
          <div className="p-6 text-center text-sm text-emerald-700 flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            No underwriting guideline breaches detected across retrieved clauses.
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
                    <td className="px-4 py-3 font-mono font-bold text-indigo-700 whitespace-nowrap">
                      {b.clause_id}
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

      {/* Conditional Binding Checklist & Mandatory Endorsements */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <h4 className="text-sm font-bold text-slate-900 mb-3">
            Conditional Binding Requirements ({brief.conditional_binding_requirements.length})
          </h4>
          {brief.conditional_binding_requirements.length === 0 ? (
            <p className="text-xs text-slate-500">No special pre-binding conditions required.</p>
          ) : (
            <ul className="space-y-2">
              {brief.conditional_binding_requirements.map((req, idx) => {
                const checked = Boolean(checkedConditions[idx]);
                return (
                  <li key={idx}>
                    <button
                      type="button"
                      onClick={() => toggleCondition(idx)}
                      className={`w-full text-left flex items-start gap-2.5 p-2.5 rounded-lg border text-xs transition ${
                        checked
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900 line-through'
                          : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      )}
                      <span>{req}</span>
                    </button>
                  </li>
                );
              })}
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
