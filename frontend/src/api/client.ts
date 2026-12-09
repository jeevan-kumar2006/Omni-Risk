import type {
  ClientDetail,
  ClientSummary,
  GuidelineClause,
  IndianRiskBrief,
  StepStateResponse,
  TokenResponse,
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
      } else if (Array.isArray(errBody.detail)) {
        detail = errBody.detail.map((d: { msg?: string; loc?: string[] }) => `${(d.loc || []).join('.')}: ${d.msg}`).join('; ');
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
  me: () => request<User>('/api/auth/me'),

  // Clients & 4-Step Onboarding
  listClients: () => request<ClientSummary[]>('/api/clients'),
  createClient: (display_name: string) =>
    request<ClientDetail>('/api/clients', {
      method: 'POST',
      body: JSON.stringify({ display_name }),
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

  // Admin Portal
  listGuidelines: () => request<GuidelineClause[]>('/api/admin/guidelines'),
  updateGuidelineClause: (
    clauseId: string,
    payload: {
      title: string;
      category: string;
      irdai_product_tier: 'BSUS' | 'BLUS' | 'SFSP' | 'IAR' | 'ALL';
      effective_date: string;
      source_document: string;
      document: string;
    }
  ) =>
    request<GuidelineClause>(`/api/admin/guidelines/${encodeURIComponent(clauseId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  uploadGuidelineManual: (file: File, resetExisting: boolean) => {
    const form = new FormData();
    form.append('file', file);
    form.append('reset_existing', String(resetExisting));
    return request<{ source_document: string; clauses_ingested: number; clause_ids: string[] }>(
      '/api/admin/guidelines/upload',
      { method: 'POST', body: form }
    );
  },

  listUsers: () => request<User[]>('/api/admin/users'),
};
