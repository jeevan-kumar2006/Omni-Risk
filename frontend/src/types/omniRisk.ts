export type RoleType = 'ADMIN' | 'UNDERWRITER';

export type RuleEvaluationStatus = 'PASS' | 'BREACH' | 'UNKNOWN' | 'NOT_APPLICABLE' | 'INSUFFICIENT_EVIDENCE';

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: RoleType;
  designation: string;
  avatar_url?: string | null;
  wallet_balance_inr: number;
  is_flagged_for_termination: boolean;
  termination_reason?: string | null;
  is_terminated: boolean;
  created_at: string;
  client_count: number;
  assessment_count: number;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface ExtractionMetadata {
  provenance: 'PDF_DETERMINISTIC' | 'PDF_LLM_FALLBACK' | 'MANUAL' | 'SKIPPED' | 'JSON_IMPORT';
  confidence: number;
  needs_review: boolean;
  uncertain_fields: string[];
  warnings: string[];
  sha256?: string | null;
  file_size_bytes?: number | null;
  page_count?: number | null;
  duplicate_detected?: boolean;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
}

export interface StepStateResponse {
  step_number: number;
  status: 'PENDING' | 'UPLOADED' | 'MANUAL' | 'SKIPPED';
  source_document?: string | null;
  extracted_json?: Record<string, unknown> | null;
  extraction_metadata?: ExtractionMetadata | null;
  vector_sync_status?: 'SYNCED' | 'PENDING_SYNC' | 'FAILED';
  updated_at?: string | null;
}

export interface ClientSummary {
  id: string;
  file_id: string;
  underwriter_id: string;
  underwriter_name?: string | null;
  underwriter_email?: string | null;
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

export interface RuleEvaluation {
  rule_id: string;
  clause_id: string;
  description: string;
  status: RuleEvaluationStatus;
  severity?: 'Warning' | 'Major' | 'Critical' | null;
  threshold_source: string;
  policy_limit: string;
  applicant_value: string;
  explanation: string;
  evidence_refs: string[];
}

export interface GuidelineBreach {
  clause_id: string;
  policy_limit: string;
  client_actual_value: string;
  source_document: string;
  severity: 'Warning' | 'Major' | 'Critical';
  rule_id?: string | null;
  policy_version?: string | null;
}

export interface RetrievedClauseEvidence {
  clause_id: string;
  category: string;
  irdai_product_tier: string;
  effective_date: string;
  excerpt: string;
  source_document: string;
  retrieval_score?: number | null;
  policy_version?: string | null;
  document_id?: string | null;
}

export interface ClientDocumentSnippet {
  step_number: number;
  source_document: string;
  excerpt: string;
  page_number?: number | null;
  retrieval_score?: number | null;
}

export interface IndianRiskBrief {
  recommended_irdai_product: 'BSUS' | 'BLUS' | 'SFSP' | 'IAR';
  overall_risk_tier: 'Low' | 'Moderate' | 'High' | 'Decline';
  skipped_documents: string[];
  key_risk_indicators: string[];
  guideline_breaches: GuidelineBreach[];
  rule_evaluations?: RuleEvaluation[];
  mandatory_endorsements: string[];
  conditional_binding_requirements: string[];
  applicable_deductible_inr: number;
  executive_summary: string;
  retrieved_evidence: RetrievedClauseEvidence[];
  client_evidence_snippets: ClientDocumentSnippet[];
  execution_time_ms?: number | null;
  policy_version?: string | null;
  assessment_id?: string | null;
  model_used?: string | null;
  prompt_version?: string | null;
  insufficient_evidence?: boolean;
  token_usage?: Record<string, unknown> | null;
}

export interface ClientDetail {
  id: string;
  file_id: string;
  underwriter_id: string;
  underwriter_name?: string | null;
  underwriter_email?: string | null;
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

export interface AssessmentHistoryItem {
  id: string;
  client_id: string;
  version_number: number;
  overall_risk_tier: 'Low' | 'Moderate' | 'High' | 'Decline';
  recommended_irdai_product: 'BSUS' | 'BLUS' | 'SFSP' | 'IAR';
  policy_version?: string | null;
  model_used?: string | null;
  prompt_version?: string | null;
  execution_time_ms: number;
  created_at: string;
  brief_json: IndianRiskBrief;
}

export interface AssessmentComparison {
  client_id: string;
  baseline: AssessmentHistoryItem;
  candidate: AssessmentHistoryItem;
  risk_tier_changed: boolean;
  product_changed: boolean;
  added_breaches: string[];
  resolved_breaches: string[];
  rule_diffs: Array<{
    rule_id: string;
    clause_id?: string | null;
    baseline_status?: string | null;
    candidate_status?: string | null;
  }>;
}

export type BindingConditionStatus = 'OPEN' | 'EVIDENCE_SUBMITTED' | 'VERIFIED' | 'WAIVED';

export interface BindingCondition {
  id: string;
  client_id: string;
  assessment_id?: string | null;
  clause_id?: string | null;
  condition_text: string;
  status: BindingConditionStatus;
  evidence_note?: string | null;
  waiver_reason?: string | null;
  updated_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PolicyVersionItem {
  id: string;
  version_tag: string;
  effective_date: string;
  parameters_json: Record<string, number>;
  change_note?: string | null;
  updated_by?: string | null;
  is_active: boolean;
  created_at: string;
}

export interface PolicyParamDescriptor {
  key: string;
  type: 'int' | 'float';
  current_value: number;
  default_value: number;
  gt?: number | null;
  ge?: number | null;
  lt?: number | null;
  le?: number | null;
}

export interface PolicyParamSchemaResponse {
  policy_version: string;
  effective_date: string;
  clauses: Record<string, PolicyParamDescriptor[]>;
}

export interface JsonProfileImportResponse {
  client: ClientDetail;
  assessment?: IndianRiskBrief | null;
}

export type TicketCategory =
  | 'Guideline Exception'
  | 'Client Escalation'
  | 'Document Discrepancy'
  | 'System Issue';

export type TicketStatus = 'OPEN' | 'WAITING_ON_USER' | 'CLOSED';

export interface SupportTicketMessage {
  id: string;
  ticket_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: string;
  body: string;
  created_at: string;
}

export interface SupportTicket {
  id: string;
  ticket_number: number;
  created_by_user_id: string;
  created_by_name: string;
  created_by_email: string;
  client_id?: string | null;
  client_name?: string | null;
  clause_id?: string | null;
  subject: string;
  category: TicketCategory;
  description: string;
  status: TicketStatus;
  closed_by_admin?: boolean;
  created_at: string;
  updated_at: string;
  message_count: number;
  messages: SupportTicketMessage[];
}

export interface BreachRankItem {
  clause_id: string;
  label: string;
  count: number;
  share_pct: number;
  severity: string;
}

export interface DailyActivityPoint {
  date: string;
  label: string;
  assessments_run: number;
  updates_count: number;
}

export interface AnalyticsSummary {
  total_clients: number;
  pending_clients: number;
  assessed_clients: number;
  active_rules_count: number;
  runs_audited: number;
  rules_evaluated: number;
  compliance_score_pct: number;
  clean_pass_rate_pct: number;
  bindable_rate_pct: number;
  outcome_pass_count: number;
  outcome_conditional_count: number;
  outcome_breach_count: number;
  outcome_pass_pct: number;
  outcome_conditional_pct: number;
  outcome_breach_pct: number;
  top_breaches: BreachRankItem[];
  assessments_this_week: number;
  completion_pct: number;
  pending_reviews_count: number;
  total_assessments_count: number;
  onboarding_steps_completed: number;
  onboarding_steps_total: number;
  conditions_total: number;
  conditions_verified: number;
  range_days: number;
  daily_activity: DailyActivityPoint[];
}

export type SubmissionDecision =
  | 'RECOMMEND_APPROVE'
  | 'CONDITIONAL_APPROVAL'
  | 'FLAG_FOR_ADMIN'
  | 'RECOMMEND_DECLINE';

export type SubmissionStatus = 'SUBMITTED' | 'ADMIN_APPROVED' | 'ADMIN_RETURNED';

export interface UnderwriterSubmission {
  id: string;
  client_id: string;
  file_id?: string | null;
  client_name: string;
  underwriter_id: string;
  underwriter_name: string;
  underwriter_email: string;
  assessment_id?: string | null;
  overall_risk_tier?: string | null;
  recommended_irdai_product?: string | null;
  decision: SubmissionDecision;
  remarks: string;
  status: SubmissionStatus;
  submitted_at: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  admin_notes?: string | null;
  returned_count_for_underwriter?: number;
}

export interface WalletTransaction {
  id: string;
  user_id: string;
  transaction_type: 'CREDIT' | 'DEDUCTION' | 'ADJUSTMENT' | string;
  amount_inr: number;
  reason: string;
  created_by: string;
  created_at: string;
}

export interface UnderwriterWallet {
  user_id: string;
  full_name: string;
  email: string;
  designation: string;
  wallet_balance_inr: number;
  verified_files_count: number;
  submitted_files_count?: number;
  returned_count: number;
  total_credited_inr?: number;
  total_deducted_inr: number;
  is_flagged_for_termination: boolean;
  termination_reason?: string | null;
  is_terminated: boolean;
  transactions: WalletTransaction[];
}

export interface ReturnedItem {
  submission_id: string;
  client_id: string;
  file_id?: string | null;
  client_name: string;
  decision: string;
  admin_notes?: string | null;
  returned_at?: string | null;
  reviewed_by?: string | null;
}

export interface UnderwriterActivity {
  user_id: string;
  full_name: string;
  email: string;
  designation: string;
  is_flagged_for_termination: boolean;
  termination_reason?: string | null;
  is_terminated: boolean;
  assigned_clients: number;
  completed_assessments: number;
  submitted_files: number;
  approved_count: number;
  returned_count: number;
  compliance_score_pct: number;
  wallet_balance_inr: number;
  total_deducted_inr: number;
  returned_items: ReturnedItem[];
  weekly_activity: Array<{ date: string; label: string; count: number }>;
}

export interface AdminDailyActivityPoint {
  date: string;
  label: string;
  approved_count: number;
  returned_count: number;
  clients_created_count: number;
}

export interface AdminProfileStats {
  files_approved: number;
  files_returned: number;
  clients_created_assigned: number;
  active_underwriters: number;
  flagged_underwriters: number;
  open_support_tickets: number;
  total_deductions_count: number;
  approval_rate_pct?: number;
  total_submissions_reviewed?: number;
  assigned_clients_count?: number;
  range_days?: number;
  daily_activity?: AdminDailyActivityPoint[];
}

export type LeadStatus = 'NEW' | 'CONTACTED' | 'ONBOARDED';

export interface ClientLead {
  id: string;
  company_name: string;
  contact_name: string;
  email: string;
  phone: string;
  city_state?: string | null;
  business_type?: string | null;
  notes?: string | null;
  status: LeadStatus;
  onboarded_client_id?: string | null;
  onboarded_file_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClientLeadConvertResponse {
  lead: ClientLead;
  client_id: string;
  file_id: string;
  display_name: string;
  underwriter_id: string;
}

export interface MySubmissionsResponse {
  submitted_count: number;
  submissions: UnderwriterSubmission[];
}

export interface PortfolioBreachItem {
  client_id: string;
  client_name: string;
  risk_tier: string;
  irdai_product: string;
  clause_id: string;
  severity: string;
  policy_limit: string;
  client_actual_value: string;
  source_document: string;
  evidence_excerpt?: string | null;
  policy_version?: string | null;
}

export interface PortfolioConditionItem {
  id: string;
  client_id: string;
  client_name: string;
  assessment_id?: string | null;
  clause_id?: string | null;
  condition_text: string;
  status: BindingConditionStatus;
  evidence_note?: string | null;
  waiver_reason?: string | null;
  updated_by?: string | null;
  created_at: string;
  updated_at: string;
}
