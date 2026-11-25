export type RoleType = 'ADMIN' | 'UNDERWRITER';

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: RoleType;
  created_at: string;
  client_count: number;
  assessment_count: number;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface Step1BusinessValuation {
  gstin: string;
  legal_entity_name: string;
  pincode: string;
  occupancy_type: string;
  reinstatement_value_inr: number;
  sum_insured_inr: number;
  valuation_status: 'VERIFIED' | 'UNVERIFIED';
  source_document?: string | null;
}

export interface Step2BuildingHazard {
  building_age_years?: number | null;
  roof_construction?: 'RCC' | 'Asbestos' | 'Metal Sheet' | null;
  floor_area_sqft?: number | null;
  bis_seismic_zone?: 'Zone II' | 'Zone III' | 'Zone IV' | 'Zone V' | null;
  stfi_flood_proximity?: string | null;
  structural_docs: 'VERIFIED' | 'SKIPPED';
  source_document?: string | null;
}

export interface Step3FireSafety {
  fire_noc_number?: string | null;
  fire_noc_expiry_date?: string | null;
  nbc_group?: string | null;
  sprinkler_installed?: boolean | null;
  hydrant_status?: string | null;
  cea_electrical_audit_valid?: boolean | null;
  fire_noc_status: 'VALID' | 'EXPIRED' | 'MISSING';
  source_document?: string | null;
}

export interface Step4ClaimsLedger {
  prior_claims_count_3yr?: number | null;
  total_loss_inr?: number | null;
  peril_categories: string[];
  claims_history: 'VERIFIED' | 'UNVERIFIED';
  source_document?: string | null;
}

export interface StepStateResponse {
  step_number: number;
  status: 'PENDING' | 'UPLOADED' | 'MANUAL' | 'SKIPPED';
  source_document?: string | null;
  extracted_json?: Record<string, unknown> | null;
  updated_at?: string | null;
}

export interface ClientSummary {
  id: string;
  underwriter_id: string;
  display_name: string;
  slug?: string | null;
  completed_steps: number;
  skipped_steps: number;
  latest_risk_tier?: 'Low' | 'Moderate' | 'High' | 'Decline' | null;
  latest_irdai_product?: 'BSUS' | 'BLUS' | 'SFSP' | 'IAR' | null;
  latest_execution_time_ms?: number | null;
  created_at: string;
  updated_at: string;
}

export interface GuidelineBreach {
  clause_id: string;
  policy_limit: string;
  client_actual_value: string;
  source_document: string;
  severity: 'Warning' | 'Major' | 'Critical';
}

export interface RetrievedClauseEvidence {
  clause_id: string;
  category: string;
  irdai_product_tier: string;
  effective_date: string;
  excerpt: string;
  source_document: string;
}

export interface ClientDocumentSnippet {
  step_number: number;
  source_document: string;
  excerpt: string;
}

export interface IndianRiskBrief {
  recommended_irdai_product: 'BSUS' | 'BLUS' | 'SFSP' | 'IAR';
  overall_risk_tier: 'Low' | 'Moderate' | 'High' | 'Decline';
  skipped_documents: string[];
  key_risk_indicators: string[];
  guideline_breaches: GuidelineBreach[];
  mandatory_endorsements: string[];
  conditional_binding_requirements: string[];
  applicable_deductible_inr: number;
  executive_summary: string;
  retrieved_evidence: RetrievedClauseEvidence[];
  client_evidence_snippets: ClientDocumentSnippet[];
  execution_time_ms?: number | null;
}

export interface ClientDetail {
  id: string;
  underwriter_id: string;
  display_name: string;
  slug?: string | null;
  created_at: string;
  updated_at: string;
  steps: Record<string, StepStateResponse>;
  latest_assessment?: IndianRiskBrief | null;
}

export interface GuidelineClause {
  id: string;
  clause_id: string;
  title: string;
  category: string;
  irdai_product_tier: 'BSUS' | 'BLUS' | 'SFSP' | 'IAR' | 'ALL';
  effective_date: string;
  source_document: string;
  document: string;
}
