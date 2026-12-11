import type { ClientSummary, RuleEvaluation } from '../types/omniRisk';

export type PriorityTierCode = 'P1' | 'P2' | 'P3';

export interface PriorityTierMeta {
  code: PriorityTierCode;
  label: string;
  shortLabel: string;
  approvalPriority: string;
  badgeClass: string;
  dotClass: string;
  sortWeight: number;
}

export const REGULATORY_BASIS_LABEL = 'IRDAI · NBC 2016 · BIS IS 1893 · CEA';
export const REGULATORY_BASIS_TOOLTIP =
  'Grounded in IRDAI Bharat Sookshma/Laghu Udyam Suraksha guidelines, National Building Code (NBC 2016 Part 4), BIS IS 1893 Seismic Zones, CEA Electrical Safety Regulations, and State Fire Department NOC norms.';

export const PRIORITY_TIER_META: Record<PriorityTierCode, PriorityTierMeta> = {
  P1: {
    code: 'P1',
    label: 'P1 · Knockout',
    shortLabel: 'P1 Knockout',
    approvalPriority: 'Lowest Priority / Hold',
    badgeClass: 'bg-rose-500/15 border-rose-500/35 text-rose-400',
    dotClass: 'bg-[#E84C3D]',
    sortWeight: 4,
  },
  P2: {
    code: 'P2',
    label: 'P2 · Conditional',
    shortLabel: 'P2 Conditional',
    approvalPriority: 'Medium Priority (Bindable w/ Conditions)',
    badgeClass: 'bg-[#F5A623]/15 border-[#F5A623]/35 text-[#F5A623]',
    dotClass: 'bg-[#F5A623]',
    sortWeight: 2,
  },
  P3: {
    code: 'P3',
    label: 'P3 · Advisory',
    shortLabel: 'P3 Advisory',
    approvalPriority: 'High Approval Priority',
    badgeClass: 'bg-emerald-500/15 border-emerald-500/35 text-[#22C55E]',
    dotClass: 'bg-[#22C55E]',
    sortWeight: 1,
  },
};

export function mapRiskTierToPriority(
  riskTier?: 'Low' | 'Moderate' | 'High' | 'Decline' | null
): PriorityTierMeta | null {
  if (!riskTier) return null;
  if (riskTier === 'Decline') return PRIORITY_TIER_META.P1;
  if (riskTier === 'High' || riskTier === 'Moderate') return PRIORITY_TIER_META.P2;
  return PRIORITY_TIER_META.P3;
}

export function mapRuleEvaluationToPriority(ev: RuleEvaluation): PriorityTierMeta {
  if (ev.status === 'BREACH') {
    if (ev.severity === 'Critical') return PRIORITY_TIER_META.P1;
    return PRIORITY_TIER_META.P2;
  }
  if (ev.status === 'UNKNOWN' || ev.status === 'INSUFFICIENT_EVIDENCE') {
    return PRIORITY_TIER_META.P2;
  }
  return PRIORITY_TIER_META.P3;
}

export function mapSeverityToPriority(severity?: string | null): PriorityTierMeta {
  const s = (severity || '').toLowerCase();
  if (s === 'critical') return PRIORITY_TIER_META.P1;
  if (s === 'major' || s === 'warning') return PRIORITY_TIER_META.P2;
  return PRIORITY_TIER_META.P3;
}

/**
 * Sort clients by anti-bias Approval Priority:
 * P3 Advisory (Low) -> P2 Conditional (Moderate -> High) -> Unassessed -> P1 Knockout (Decline).
 */
export function sortClientsByApprovalPriority(clients: ClientSummary[]): ClientSummary[] {
  const rank = (c: ClientSummary): number => {
    switch (c.latest_risk_tier) {
      case 'Low':
        return 1;
      case 'Moderate':
        return 2;
      case 'High':
        return 3;
      case 'Decline':
        return 5;
      default:
        return 4;
    }
  };
  return [...clients].sort((a, b) => {
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return a.display_name.localeCompare(b.display_name);
  });
}
