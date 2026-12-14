import type {
  AnalyticsSummary,
  AssessmentComparison,
  AssessmentHistoryItem,
  BindingCondition,
  BindingConditionStatus,
  ClientDetail,
  ClientLead,
  ClientLeadConvertResponse,
  ClientSummary,
  GuidelineClause,
  IndianRiskBrief,
  JsonProfileImportResponse,
  LeadStatus,
  MySubmissionsResponse,
  PolicyParamSchemaResponse,
  PolicyVersionItem,
  PortfolioBreachItem,
  PortfolioConditionItem,
  RoleType,
  StepStateResponse,
  SubmissionDecision,
  SupportTicket,
  TicketCategory,
  TicketStatus,
  TokenResponse,
  UnderwriterSubmission,
  UnderwriterActivity,
  UnderwriterWallet,
  AdminProfileStats,
  User,
} from '../types/omniRisk';

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/+$/, '');

const TOKEN_STORAGE_KEY = 'omni_risk_jwt';
let unauthorizedHandler: (() => void) | null = null;

export function setOnUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function getStoredToken(): string | null {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  return sessionStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  if (token) {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/login') && unauthorizedHandler) {
      unauthorizedHandler();
    }
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      if (typeof errBody.detail === 'string') {
        detail = errBody.detail;
      } else if (errBody.detail && typeof errBody.detail.message === 'string') {
        detail = errBody.detail.message;
      } else if (Array.isArray(errBody.detail)) {
        detail = errBody.detail
          .map((d: { msg?: string; loc?: string[] }) => `${(d.loc || []).join('.')}: ${d.msg}`)
          .join('; ');
      }
    } catch {
      detail = await res.text();
    }
    throw new Error(detail);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export const apiClient = {
  // Auth
  login: (email: string, password: string) =>
    request<TokenResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  updateAvatar: (avatar_url: string | null) =>
    request<User>('/api/auth/me/avatar', {
      method: 'PATCH',
      body: JSON.stringify({ avatar_url }),
    }),
  me: () => request<User>('/api/auth/me'),

  // Clients & 4-Step Onboarding
  listClients: (q?: string) => {
    const params = new URLSearchParams({ limit: '200', offset: '0' });
    if (q && q.trim()) params.set('q', q.trim());
    return request<ClientSummary[]>(`/api/clients?${params.toString()}`);
  },
  createClient: (display_name: string, underwriter_id?: string | null) =>
    request<ClientDetail>('/api/clients', {
      method: 'POST',
      body: JSON.stringify({ display_name, underwriter_id: underwriter_id || null }),
    }),
  updateClient: (clientId: string, payload: { display_name?: string; underwriter_id?: string }) =>
    request<ClientDetail>(`/api/clients/${clientId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  importJsonProfile: (payload: Record<string, unknown>) =>
    request<JsonProfileImportResponse>('/api/clients/import-json', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getClient: (clientId: string) => request<ClientDetail>(`/api/clients/${clientId}`),
  deleteClient: (clientId: string) =>
    request<void>(`/api/clients/${clientId}`, { method: 'DELETE' }),

  uploadStepPdf: (clientId: string, stepNumber: number, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<StepStateResponse>(`/api/clients/${clientId}/steps/${stepNumber}/upload`, {
      method: 'POST',
      body: form,
    });
  },

  reviewStep: (clientId: string, stepNumber: number, approved: boolean, notes?: string) =>
    request<StepStateResponse>(`/api/clients/${clientId}/steps/${stepNumber}/review`, {
      method: 'POST',
      body: JSON.stringify({ approved, notes: notes || null }),
    }),

  skipStep: (clientId: string, stepNumber: number, manual_data?: Record<string, unknown>) =>
    request<StepStateResponse>(`/api/clients/${clientId}/steps/${stepNumber}/skip`, {
      method: 'POST',
      body: JSON.stringify({ manual_data: manual_data ?? null }),
    }),

  patchStep: (clientId: string, stepNumber: number, data: Record<string, unknown>) =>
    request<StepStateResponse>(`/api/clients/${clientId}/steps/${stepNumber}`, {
      method: 'PATCH',
      body: JSON.stringify({ data }),
    }),

  assessClient: (clientId: string) =>
    request<IndianRiskBrief>(`/api/clients/${clientId}/assess`, {
      method: 'POST',
    }),

  simulateWhatIf: (clientId: string, step_overrides: Record<string, Record<string, unknown>>, run_llm = false) =>
    request<IndianRiskBrief>(`/api/clients/${clientId}/what-if`, {
      method: 'POST',
      body: JSON.stringify({ step_overrides, run_llm }),
    }),

  listAssessments: (clientId: string) =>
    request<AssessmentHistoryItem[]>(`/api/clients/${clientId}/assessments?limit=50&offset=0`),

  compareAssessments: (clientId: string, baselineId: string, candidateId: string) =>
    request<AssessmentComparison>(
      `/api/clients/${clientId}/assessments/compare?baseline_id=${encodeURIComponent(baselineId)}&candidate_id=${encodeURIComponent(candidateId)}`
    ),

  listConditions: (clientId: string) =>
    request<BindingCondition[]>(`/api/clients/${clientId}/conditions`),

  updateCondition: (
    clientId: string,
    conditionId: string,
    payload: { status: BindingConditionStatus; evidence_note?: string; waiver_reason?: string }
  ) =>
    request<BindingCondition>(`/api/clients/${clientId}/conditions/${conditionId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Admin Guideline Governance
  listGuidelines: () => request<GuidelineClause[]>('/api/admin/guidelines'),
  getGuidelineParamSchema: () => request<PolicyParamSchemaResponse>('/api/admin/guidelines/param-schema'),
  createGuidelineClause: (payload: {
    clause_id: string;
    title: string;
    category: string;
    irdai_product_tier: 'BSUS' | 'BLUS' | 'SFSP' | 'IAR' | 'ALL';
    effective_date: string;
    source_document: string;
    document: string;
    parameters?: Record<string, number>;
  }) =>
    request<GuidelineClause>('/api/admin/guidelines', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  uploadGuidelineManual: (file: File, resetExisting = false) => {
    const form = new FormData();
    form.append('file', file);
    form.append('reset_existing', String(resetExisting));
    return request<{ source_document: string; clauses_ingested: number; clause_ids: string[] }>(
      '/api/admin/guidelines/upload',
      {
        method: 'POST',
        body: form,
      }
    );
  },
  updateGuidelineClause: (
    clauseId: string,
    payload: {
      title: string;
      category: string;
      irdai_product_tier: 'BSUS' | 'BLUS' | 'SFSP' | 'IAR' | 'ALL';
      effective_date: string;
      source_document: string;
      document: string;
      parameters?: Record<string, number>;
    }
  ) =>
    request<GuidelineClause>(`/api/admin/guidelines/${clauseId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteGuidelineClause: (clauseId: string) =>
    request<void>(`/api/admin/guidelines/${clauseId}`, {
      method: 'DELETE',
    }),
  listUsers: () => request<User[]>('/api/admin/users?limit=200&offset=0'),
  createUser: (payload: {
    email: string;
    full_name: string;
    password: string;
    role: RoleType;
    designation?: string;
  }) =>
    request<User>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (
    userId: string,
    payload: {
      full_name?: string;
      email?: string;
      password?: string;
      designation?: string;
      is_flagged_for_termination?: boolean;
      termination_reason?: string | null;
      is_terminated?: boolean;
    }
  ) =>
    request<User>(`/api/admin/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteUser: (userId: string) =>
    request<void>(`/api/admin/users/${userId}`, {
      method: 'DELETE',
    }),
  getUnderwriterActivity: (userId: string) =>
    request<UnderwriterActivity>(`/api/admin/users/${userId}/activity`),
  listAdminWallets: () => request<UnderwriterWallet[]>('/api/admin/wallets'),
  deductUnderwriterWallet: (
    userId: string,
    payload: { amount_inr: number; reason: string; submission_id: string }
  ) =>
    request<UnderwriterWallet>(`/api/admin/wallets/${userId}/deduct`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getMyWallet: () => request<UnderwriterWallet>('/api/clients/wallet/me'),
  getMyReworkFiles: () => request<UnderwriterSubmission[]>('/api/clients/rework'),
  getAdminProfileStats: (rangeDays = 7) =>
    request<AdminProfileStats>(`/api/admin/profile/stats?range_days=${encodeURIComponent(String(rangeDays))}`),

  // Public Contact-the-Team Leads & Admin New Client Queue
  submitPublicLead: (payload: {
    company_name: string;
    contact_name: string;
    email: string;
    phone: string;
    city_state?: string;
    business_type?: string;
    notes?: string;
  }) =>
    request<ClientLead>('/api/leads', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listAdminLeads: () => request<ClientLead[]>('/api/admin/leads'),
  updateAdminLeadStatus: (leadId: string, status: LeadStatus) =>
    request<ClientLead>(`/api/admin/leads/${leadId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  convertAdminLead: (
    leadId: string,
    payload: { display_name?: string; underwriter_id?: string | null }
  ) =>
    request<ClientLeadConvertResponse>(`/api/admin/leads/${leadId}/convert`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listPolicyVersions: () => request<PolicyVersionItem[]>('/api/admin/policy-versions'),
  resetPolicyVersions: () =>
    request<PolicyVersionItem>('/api/admin/policy-versions/reset', {
      method: 'POST',
    }),
  reconcileVectors: () =>
    request<{ checked_steps: number; reconciled_steps: number; failed_steps: number; errors: string[] }>(
      '/api/admin/reconcile-vectors',
      { method: 'POST' }
    ),

  // Analytics Summary (Projects, Rule Evaluation & Profile)
  getAnalyticsSummary: (rangeDays = 7, clientId?: string | null) => {
    const params = new URLSearchParams({ range_days: String(rangeDays) });
    if (clientId) params.set('client_id', clientId);
    return request<AnalyticsSummary>(`/api/clients/analytics/summary?${params.toString()}`);
  },

  // Support & Escalation Tickets
  listSupportTickets: (statusFilter?: TicketStatus) => {
    const query = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
    return request<SupportTicket[]>(`/api/support/tickets${query}`);
  },
  createSupportTicket: (payload: {
    subject: string;
    category: TicketCategory;
    client_id?: string | null;
    clause_id?: string | null;
    description: string;
  }) =>
    request<SupportTicket>('/api/support/tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  replySupportTicket: (ticketId: string, body: string) =>
    request<SupportTicket>(`/api/support/tickets/${ticketId}/reply`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),
  updateSupportTicketStatus: (ticketId: string, status: TicketStatus) =>
    request<SupportTicket>(`/api/support/tickets/${ticketId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  // Underwriter Submission Workflow, Audit Pages, Guidelines & PDF Export
  submitClientDecision: (
    clientId: string,
    payload: { decision: SubmissionDecision; remarks: string }
  ) =>
    request<UnderwriterSubmission>(`/api/clients/${clientId}/submit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getMySubmissions: () => request<MySubmissionsResponse>('/api/clients/submissions/me'),
  listAdminSubmissions: () => request<UnderwriterSubmission[]>('/api/admin/submissions'),
  reviewAdminSubmission: (
    submissionId: string,
    payload: {
      status: 'ADMIN_APPROVED' | 'ADMIN_RETURNED';
      admin_notes: string;
      deduct_commission?: boolean;
      deduction_amount_inr?: number;
    }
  ) =>
    request<UnderwriterSubmission>(`/api/admin/submissions/${submissionId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  listUnderwriterGuidelines: () => request<GuidelineClause[]>('/api/clients/guidelines'),
  listPortfolioBreaches: (clientId?: string | null) => {
    const query = clientId ? `?client_id=${encodeURIComponent(clientId)}` : '';
    return request<PortfolioBreachItem[]>(`/api/clients/audit/breaches${query}`);
  },
  listPortfolioConditions: (clientId?: string | null) => {
    const query = clientId ? `?client_id=${encodeURIComponent(clientId)}` : '';
    return request<PortfolioConditionItem[]>(`/api/clients/audit/conditions${query}`);
  },
  exportClientPdf: async (clientId: string): Promise<Blob> => {
    const token = getStoredToken();
    const headers = new Headers();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const res = await fetch(`${API_BASE_URL}/api/clients/${clientId}/export-pdf`, {
      method: 'GET',
      headers,
    });
    if (!res.ok) {
      if (res.status === 401 && unauthorizedHandler) {
        unauthorizedHandler();
      }
      let msg = `Failed to export PDF (HTTP ${res.status})`;
      try {
        const body = await res.json();
        if (typeof body.detail === 'string') msg = body.detail;
      } catch {
        // ignore non-json error
      }
      throw new Error(msg);
    }
    return res.blob();
  },
};
