import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Building2,
  ClipboardCheck,
  Edit3,
  LifeBuoy,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Save,
  Search,
  Shield,
  Sun,
  Trash2,
  Upload,
  User as UserIcon,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { AdminClientsPage } from '../components/AdminClientsPage';
import { AdminNewClientsPage } from '../components/AdminNewClientsPage';
import { AdminProfilePage } from '../components/AdminProfilePage';
import { AdminSubmissionsPage } from '../components/AdminSubmissionsPage';
import { AdminUnderwritersPage } from '../components/AdminUnderwritersPage';
import { AdminWalletsPage } from '../components/AdminWalletsPage';
import { SupportCenter } from '../components/SupportCenter';
import { useAuth } from '../context/AuthContext';
import type {
  AdminProfileStats,
  ClientLead,
  ClientSummary,
  GuidelineClause,
  PolicyParamDescriptor,
  PolicyParamSchemaResponse,
  PolicyVersionItem,
  UnderwriterSubmission,
  UnderwriterWallet,
  User,
} from '../types/omniRisk';

// Authoritative mirror of backend CLAUSE_PARAM_MAP (`backend/app/services/underwriting/rule_registry.py`)
export const CLAUSE_PARAM_KEYS: Record<string, string[]> = {
  'CL-1.1': ['bsus_max_inr', 'blus_max_inr', 'iar_min_inr', 'bsus_deductible_inr', 'blus_deductible_inr', 'sfsp_deductible_inr', 'iar_deductible_inr'],
  'CL-1.2': ['bsus_blus_underinsurance_tolerance_pct', 'sfsp_iar_underinsurance_tolerance_pct'],
  'CL-3.2': ['sprinkler_area_threshold_sqft'],
  'CL-3.3': ['cea_audit_sum_insured_threshold_inr'],
  'CL-4.1': ['rcc_max_age_years', 'non_rcc_loading_min_age_years'],
  'CL-4.2': ['rcc_max_age_years', 'non_rcc_max_age_years', 'non_rcc_decline_age_years'],
  'CL-5.1': ['moderate_stfi_deductible_inr', 'high_stfi_deductible_inr'],
  'CL-5.2': ['seismic_high_deductible_inr', 'seismic_structural_check_age_years'],
  'CL-6.1': [
    'minor_claim_max_loss_inr',
    'high_risk_claims_count_threshold',
    'high_risk_loss_threshold_inr',
    'decline_claims_count_threshold',
    'decline_loss_threshold_inr',
    'claims_elevated_deductible_inr',
  ],
  'CL-6.2': ['rsmd_deductible_inr'],
  'CL-7.4': ['unverified_claims_min_deductible_inr'],
};

type AdminSection =
  | 'rulebook'
  | 'new_clients'
  | 'clients'
  | 'submissions'
  | 'underwriters'
  | 'wallets'
  | 'support'
  | 'profile';

function getInitials(name?: string | null): string {
  if (!name) return 'AD';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export function AdminPortal() {
  const { user, logout, updateUser } = useAuth();
  const [section, setSection] = useState<AdminSection>('rulebook');
  const [clauses, setClauses] = useState<GuidelineClause[]>([]);
  const [versions, setVersions] = useState<PolicyVersionItem[]>([]);
  const [paramSchema, setParamSchema] = useState<PolicyParamSchemaResponse | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [leads, setLeads] = useState<ClientLead[]>([]);
  const [submissions, setSubmissions] = useState<UnderwriterSubmission[]>([]);
  const [wallets, setWallets] = useState<UnderwriterWallet[]>([]);
  const [profileStats, setProfileStats] = useState<AdminProfileStats | null>(null);

  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<GuidelineClause | null>(null);
  const [editingParams, setEditingParams] = useState<Record<string, string>>({});
  const [showAddClause, setShowAddClause] = useState(false);
  const [newClause, setNewClause] = useState({
    clause_id: '',
    title: '',
    category: 'Property & Fire Underwriting',
    irdai_product_tier: 'ALL' as GuidelineClause['irdai_product_tier'],
    effective_date: new Date().toISOString().slice(0, 10),
    source_document: 'indian_commercial_pc_manual.pdf',
    document: '',
  });
  const [resetOnUpload, setResetOnUpload] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('omni_risk_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('omni_risk_theme', next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const loadData = async () => {
    setErrorMsg(null);
    try {
      const [gList, pSchema, uList, pList, cList, lList, sList, wList, stats] = await Promise.all([
        apiClient.listGuidelines(),
        apiClient.getGuidelineParamSchema().catch(() => null),
        apiClient.listUsers(),
        apiClient.listPolicyVersions().catch(() => []),
        apiClient.listClients().catch(() => []),
        apiClient.listAdminLeads().catch(() => []),
        apiClient.listAdminSubmissions().catch(() => []),
        apiClient.listAdminWallets().catch(() => []),
        apiClient.getAdminProfileStats().catch(() => null),
      ]);
      setClauses(gList);
      setParamSchema(pSchema);
      setUsers(uList);
      setVersions(pList);
      setClients(cList);
      setLeads(lList);
      setSubmissions(sList);
      setWallets(wList);
      setProfileStats(stats);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load admin portal data');
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const activeVersion = versions.find((v) => v.is_active) || versions[0];

  const getClauseParamDescriptors = (clauseId: string): PolicyParamDescriptor[] => {
    const cid = clauseId.toUpperCase();
    if (paramSchema?.clauses?.[cid]) {
      return paramSchema.clauses[cid];
    }
    const keys = CLAUSE_PARAM_KEYS[cid] || [];
    return keys.map((k) => ({
      key: k,
      type: k.endsWith('_pct') || k.endsWith('_sqft') || k.endsWith('_inr') ? 'float' : 'int',
      current_value: activeVersion?.parameters_json?.[k] ?? 0,
      default_value: 0,
    }));
  };

  const openEditClause = (clause: GuidelineClause) => {
    setEditing({ ...clause });
    const descriptors = getClauseParamDescriptors(clause.clause_id);
    const init: Record<string, string> = {};
    for (const d of descriptors) {
      const val = activeVersion?.parameters_json?.[d.key] ?? d.current_value;
      init[d.key] = val !== undefined ? String(val) : '';
    }
    setEditingParams(init);
  };

  const handleCreateClause = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const created = await apiClient.createGuidelineClause(newClause);
      setStatusMsg(`Added new rulebook clause ${created.clause_id} to ChromaDB.`);
      setShowAddClause(false);
      setNewClause({
        clause_id: '',
        title: '',
        category: 'Property & Fire Underwriting',
        irdai_product_tier: 'ALL',
        effective_date: new Date().toISOString().slice(0, 10),
        source_document: 'indian_commercial_pc_manual.pdf',
        document: '',
      });
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create clause');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClause = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);

    const descriptors = getClauseParamDescriptors(editing.clause_id);
    const paramKeys = descriptors.map((d) => d.key);
    const paramsPayload: Record<string, number> = {};
    for (const d of descriptors) {
      const raw = (editingParams[d.key] || '').trim();
      if (raw !== '') {
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) {
          setErrorMsg(`Invalid numeric value for parameter '${d.key}'.`);
          setSaving(false);
          return;
        }
        if (d.type === 'int' && !Number.isInteger(parsed)) {
          setErrorMsg(`Parameter '${d.key}' requires an integer value.`);
          setSaving(false);
          return;
        }
        paramsPayload[d.key] = parsed;
      }
    }
    void paramKeys;

    try {
      await apiClient.updateGuidelineClause(editing.clause_id, {
        title: editing.title,
        category: editing.category,
        irdai_product_tier: editing.irdai_product_tier,
        effective_date: editing.effective_date,
        source_document: editing.source_document,
        document: editing.document,
        ...(Object.keys(paramsPayload).length > 0 ? { parameters: paramsPayload } : {}),
      });
      setStatusMsg(
        `Clause ${editing.clause_id} updated live in ChromaDB 'global_indian_pc_rules'${
          Object.keys(paramsPayload).length > 0 ? ' with validated deterministic policy parameters' : ''
        }.`
      );
      setEditing(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update clause');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClause = async (clauseId: string) => {
    if (!window.confirm(`Delete clause ${clauseId} from ChromaDB 'global_indian_pc_rules'?`)) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiClient.deleteGuidelineClause(clauseId);
      setStatusMsg(`Clause ${clauseId} removed from ChromaDB.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete clause');
    } finally {
      setSaving(false);
    }
  };

  const handleManualUpload = async (file: File | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.pdf') && !lower.endsWith('.docx')) {
      setErrorMsg('Only .docx or .pdf files are supported for Rulebook uploads.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiClient.uploadGuidelineManual(file, resetOnUpload);
      setStatusMsg(`Ingested ${res.clauses_ingested} clauses from '${res.source_document}' into ChromaDB.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Manual upload failed');
    } finally {
      setSaving(false);
    }
  };

  const filteredClauses = clauses.filter(
    (c) =>
      c.clause_id.toLowerCase().includes(search.toLowerCase()) ||
      c.title.toLowerCase().includes(search.toLowerCase()) ||
      c.category.toLowerCase().includes(search.toLowerCase()) ||
      c.document.toLowerCase().includes(search.toLowerCase())
  );

  const newLeadsCount = leads.filter((l) => l.status === 'NEW').length;

  const sectionTitleMap: Record<AdminSection, string> = {
    rulebook: 'Rulebook',
    new_clients: 'New Client Inquiries',
    clients: 'Clients & Assignments',
    submissions: 'Submissions & Rechecks',
    underwriters: 'Underwriters & Activity',
    wallets: 'Underwriter Wallets',
    support: 'Support Tickets',
    profile: 'Profile',
  };

  const navItems: Array<{
    id: AdminSection;
    label: string;
    sublabel?: string;
    badgeCount?: number;
    icon: React.ReactNode;
  }> = [
    {
      id: 'rulebook',
      label: 'Rulebook',
      sublabel: `${clauses.length} clauses`,
      icon: <BookOpen className={`w-4 h-4 shrink-0 ${section === 'rulebook' ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'}`} />,
    },
    {
      id: 'new_clients',
      label: 'New Client',
      sublabel: `${leads.length} inquiries`,
      badgeCount: newLeadsCount,
      icon: <UserPlus className={`w-4 h-4 shrink-0 ${section === 'new_clients' || newLeadsCount > 0 ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'}`} />,
    },
    {
      id: 'clients',
      label: 'Clients & Assignments',
      sublabel: `${clients.length} files`,
      icon: <Building2 className={`w-4 h-4 shrink-0 ${section === 'clients' ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'}`} />,
    },
    {
      id: 'submissions',
      label: 'Submissions & Rechecks',
      sublabel: `${submissions.length} queue`,
      icon: <ClipboardCheck className={`w-4 h-4 shrink-0 ${section === 'submissions' ? 'text-[#22C55E]' : 'text-[#A1A1AA]'}`} />,
    },
    {
      id: 'underwriters',
      label: 'Underwriters & Activity',
      sublabel: `${users.filter((u) => u.role === 'UNDERWRITER').length} team`,
      icon: <Users className={`w-4 h-4 shrink-0 ${section === 'underwriters' ? 'text-[#3B82F6]' : 'text-[#A1A1AA]'}`} />,
    },
    {
      id: 'wallets',
      label: 'Underwriter Wallets',
      sublabel: `${wallets.length} ledgers`,
      icon: <Wallet className={`w-4 h-4 shrink-0 ${section === 'wallets' ? 'text-[#F5A623]' : 'text-[#A1A1AA]'}`} />,
    },
    {
      id: 'support',
      label: 'Support Tickets',
      sublabel: profileStats ? `${profileStats.open_support_tickets} active` : 'Escalations',
      icon: <LifeBuoy className={`w-4 h-4 shrink-0 ${section === 'support' ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'}`} />,
    },
    {
      id: 'profile',
      label: 'Profile',
      sublabel: 'Admin account',
      icon: <UserIcon className={`w-4 h-4 shrink-0 ${section === 'profile' ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'}`} />,
    },
  ];

  return (
    <div
      data-theme={theme}
      className="min-h-screen flex flex-col bg-[#0B0B0D] text-[#F4F4F5] transition-colors"
    >
      {/* Top Navigation Bar (NO personal Wallet pill for Admin) */}
      <header className="h-14 sticky top-0 z-30 bg-[#111114] border-b border-[#232329] px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-[#E84C3D] to-[#FF5A4E] flex items-center justify-center shrink-0 coral-glow">
            <Shield className="w-3.5 h-3.5 text-white" />
          </div>
          <span className="font-display text-sm font-bold tracking-tight text-[#F4F4F5] whitespace-nowrap">
            Omni Risk <span className="text-[#71717A] font-medium">· Admin</span>
          </span>
          <span className="bg-[#2A1517] text-[#FF6B6B] border border-[#4A2024] text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0">
            ADMIN
          </span>
          <span className="text-[#71717A] text-xs hidden sm:inline">/</span>
          <span className="text-xs font-medium text-[#A1A1AA] truncate hidden sm:inline">
            {sectionTitleMap[section]}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#18181D] border border-[#2A2A32] hover:bg-[#1E1E25] text-[#A1A1AA] hover:text-[#F4F4F5] transition"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-[#F5A623]" /> : <Moon className="w-4 h-4 text-[#475569]" />}
          </button>

          <button
            type="button"
            onClick={() => setSection('profile')}
            className="w-7 h-7 rounded-full overflow-hidden bg-gradient-to-br from-[#F5A623]/30 to-[#1E1E25] border border-[#F5A623]/40 flex items-center justify-center text-[10px] font-mono font-bold text-[#F5A623]"
            title="Admin Profile"
          >
            {user?.avatar_url ? (
              <img src={user.avatar_url} alt={user.full_name} className="w-full h-full object-cover" />
            ) : (
              getInitials(user?.full_name)
            )}
          </button>

          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* Left Collapsible Sidebar (Heading = ADMIN) */}
        <aside
          className={`${
            sidebarCollapsed ? 'w-16' : 'w-60'
          } sticky top-14 h-[calc(100vh-3.5rem)] bg-[#111114] border-r border-[#232329] flex flex-col justify-between shrink-0 transition-all duration-200`}
        >
          <div className="p-3 space-y-4 overflow-y-auto">
            <div className="flex items-center justify-between px-1.5 pt-0.5">
              {!sidebarCollapsed && (
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
                  ADMIN
                </span>
              )}
              <button
                type="button"
                onClick={() => setSidebarCollapsed((c) => !c)}
                className="p-1 rounded-md text-[#71717A] hover:text-[#F4F4F5] hover:bg-[#1E1E25] ml-auto"
              >
                {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
              </button>
            </div>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setStatusMsg(null);
                      setErrorMsg(null);
                    }}
                    className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                      active
                        ? 'bg-[#1B1B21] text-[#F4F4F5]'
                        : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                    }`}
                  >
                    {active && <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />}
                    {item.icon}
                    {!sidebarCollapsed && (
                      <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{item.label}</div>
                          {item.sublabel && (
                            <div className="text-[10px] font-mono text-[#71717A] truncate">{item.sublabel}</div>
                          )}
                        </div>
                        {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full font-mono text-[10px] font-bold bg-[#E84C3D] text-white shrink-0">
                            {item.badgeCount}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="border-t border-[#232329] p-3 space-y-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full overflow-hidden bg-gradient-to-br from-[#F5A623] to-[#E84C3D] flex items-center justify-center text-[11px] font-mono font-bold text-white shrink-0">
                {user?.avatar_url ? (
                  <img src={user.avatar_url} alt={user.full_name} className="w-full h-full object-cover" />
                ) : (
                  getInitials(user?.full_name)
                )}
              </div>
              {!sidebarCollapsed && (
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[#F4F4F5] truncate">{user?.full_name}</div>
                  <div className="text-[11px] text-[#71717A] truncate">{user?.email}</div>
                </div>
              )}
            </div>
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={logout}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[11px] font-medium text-[#A1A1AA] hover:text-[#F4F4F5] transition"
              >
                <LogOut className="w-3 h-3" /> Sign out
              </button>
            )}
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 p-6 space-y-5 overflow-y-auto">
          {statusMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center justify-between gap-2">
              <span>{statusMsg}</span>
              <button type="button" onClick={() => setStatusMsg(null)} className="text-emerald-200 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center justify-between gap-2">
              <span>{errorMsg}</span>
              <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-200 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* 1. RULEBOOK ONLY (.docx / .pdf upload + Add / Edit / Delete clauses) */}
          {section === 'rulebook' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D] mb-1">
                    RULEBOOK GOVERNANCE
                  </p>
                  <h1 className="text-2xl font-bold text-[#F4F4F5]">Indian P&amp;C Rulebook</h1>
                  <p className="text-xs text-[#71717A] mt-0.5">
                    Add, edit, or delete underwriting clauses, or upload updated manuals (.docx / .pdf) into ChromaDB (
                    <code className="font-mono text-[#FF6B6B]">global_indian_pc_rules</code>).
                  </p>
                </div>

                <div className="flex items-center gap-2.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setShowAddClause(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#2A2A32] bg-[#16161B] hover:bg-[#1E1E25] text-xs font-semibold text-[#F4F4F5]"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#E84C3D]" />
                    Add Clause
                  </button>
                  <label className="flex items-center gap-1.5 text-xs text-[#A1A1AA] bg-[#16161B] px-3 py-2 rounded-lg border border-[#2A2A32] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resetOnUpload}
                      onChange={(e) => setResetOnUpload(e.target.checked)}
                      className="rounded border-[#2A2A32] bg-[#0B0B0D] text-[#E84C3D]"
                    />
                    Replace existing
                  </label>
                  <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] hover:brightness-110 text-white text-xs font-semibold coral-glow">
                    <Upload className="w-3.5 h-3.5" />
                    {saving ? 'Ingesting...' : 'Upload Manual (.docx / .pdf)'}
                    <input
                      type="file"
                      accept=".docx,.pdf"
                      className="hidden"
                      disabled={saving}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        void handleManualUpload(f);
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="bg-[#121216] border border-[#232329] rounded-xl p-5 space-y-4">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#71717A] absolute left-3.5 top-3" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by clause_id (e.g. CL-4.2), category, or rule threshold..."
                    className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#141418] text-[#F4F4F5] placeholder-[#71717A] border border-[#26262C] rounded-xl focus:border-[#E84C3D] outline-none transition"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3">
                  {filteredClauses.map((clause) => (
                    <div key={clause.id} className="bg-[#141418] rounded-xl border border-[#26262C] p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#2A1517] text-[#FF6B6B] border border-[#4A2024]">
                            {clause.clause_id}
                          </span>
                          <h3 className="text-sm font-bold text-[#F4F4F5]">{clause.title}</h3>
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#18181D] text-[#A1A1AA] border border-[#2A2A32]">
                            {clause.category}
                          </span>
                          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#16161B] text-[#F4F4F5] border border-[#2A2A32] font-semibold">
                            {clause.irdai_product_tier}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditClause(clause)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2A2A32] bg-[#16161B] hover:bg-[#1E1E25] hover:border-[#3A3A44] text-xs font-semibold text-[#E4E4E7] transition"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-[#E84C3D]" /> Edit Clause
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteClause(clause.clause_id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 text-xs font-semibold transition"
                            title="Delete clause from ChromaDB"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <pre className="whitespace-pre-wrap font-sans text-xs text-[#D4D4D8] bg-[#0B0B0D] p-3 rounded-lg border border-[#232329]">
                        {clause.document}
                      </pre>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 1B. NEW CLIENT (Incoming Landing Page Leads) */}
          {section === 'new_clients' && (
            <AdminNewClientsPage
              leads={leads}
              users={users}
              onRefresh={loadData}
              onError={(m) => {
                setStatusMsg(null);
                setErrorMsg(m);
              }}
              onSuccess={(m) => {
                setErrorMsg(null);
                setStatusMsg(m);
              }}
            />
          )}

          {/* 2. CLIENTS & ASSIGNMENTS */}
          {section === 'clients' && (
            <AdminClientsPage
              clients={clients}
              users={users}
              onRefresh={loadData}
              onError={(m) => {
                setStatusMsg(null);
                setErrorMsg(m);
              }}
              onSuccess={(m) => {
                setErrorMsg(null);
                setStatusMsg(m);
              }}
            />
          )}

          {/* 3. SUBMISSIONS & RECHECKS */}
          {section === 'submissions' && (
            <AdminSubmissionsPage
              submissions={submissions}
              wallets={wallets}
              onRefresh={loadData}
              onError={(m) => {
                setStatusMsg(null);
                setErrorMsg(m);
              }}
              onSuccess={(m) => {
                setErrorMsg(null);
                setStatusMsg(m);
              }}
            />
          )}

          {/* 4. UNDERWRITERS & ACTIVITY */}
          {section === 'underwriters' && (
            <AdminUnderwritersPage
              users={users}
              currentAdminId={user?.id || ''}
              onRefresh={loadData}
              onError={(m) => {
                setStatusMsg(null);
                setErrorMsg(m);
              }}
              onSuccess={(m) => {
                setErrorMsg(null);
                setStatusMsg(m);
              }}
            />
          )}

          {/* 5. UNDERWRITER WALLETS */}
          {section === 'wallets' && (
            <AdminWalletsPage
              wallets={wallets}
              onRefresh={loadData}
              onError={(m) => {
                setStatusMsg(null);
                setErrorMsg(m);
              }}
              onSuccess={(m) => {
                setErrorMsg(null);
                setStatusMsg(m);
              }}
            />
          )}

          {/* 6. SUPPORT TICKETS */}
          {section === 'support' && <SupportCenter isAdmin={true} />}

          {/* 7. ADMIN PROFILE */}
          {section === 'profile' && user && (
            <AdminProfilePage
              user={user}
              stats={profileStats}
              onUserUpdated={updateUser}
              onError={(m) => {
                setStatusMsg(null);
                setErrorMsg(m);
              }}
              onSuccess={(m) => {
                setErrorMsg(null);
                setStatusMsg(m);
              }}
            />
          )}
        </main>
      </div>

      {/* Add New Clause Modal */}
      {showAddClause && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto">
          <form
            onSubmit={handleCreateClause}
            className="bg-[#141418] rounded-xl border border-[#26262C] max-w-2xl w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#F4F4F5]">Add New Rulebook Clause</h3>
              <button
                type="button"
                onClick={() => setShowAddClause(false)}
                className="text-[#71717A] hover:text-[#F4F4F5]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-[#A1A1AA] block mb-1">Clause ID *</label>
                <input
                  value={newClause.clause_id}
                  onChange={(e) => setNewClause({ ...newClause, clause_id: e.target.value })}
                  placeholder="e.g., CL-8.1"
                  className="w-full px-3 py-2 border border-[#2A2A32] bg-[#16161B] text-[#F4F4F5] font-mono rounded-lg outline-none focus:border-[#E84C3D]"
                  required
                />
              </div>
              <div>
                <label className="font-semibold text-[#A1A1AA] block mb-1">IRDAI Product Tier *</label>
                <select
                  value={newClause.irdai_product_tier}
                  onChange={(e) =>
                    setNewClause({
                      ...newClause,
                      irdai_product_tier: e.target.value as GuidelineClause['irdai_product_tier'],
                    })
                  }
                  className="w-full px-3 py-2 border border-[#2A2A32] rounded-lg bg-[#16161B] text-[#F4F4F5] outline-none focus:border-[#E84C3D]"
                >
                  <option value="ALL">ALL</option>
                  <option value="BSUS">BSUS</option>
                  <option value="BLUS">BLUS</option>
                  <option value="SFSP">SFSP</option>
                  <option value="IAR">IAR</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-[#A1A1AA] block mb-1">Title *</label>
                <input
                  value={newClause.title}
                  onChange={(e) => setNewClause({ ...newClause, title: e.target.value })}
                  placeholder="e.g., Cold Storage Ammonia Leak Sensors"
                  className="w-full px-3 py-2 border border-[#2A2A32] bg-[#16161B] text-[#F4F4F5] rounded-lg outline-none focus:border-[#E84C3D]"
                  required
                />
              </div>
              <div>
                <label className="font-semibold text-[#A1A1AA] block mb-1">Category *</label>
                <input
                  value={newClause.category}
                  onChange={(e) => setNewClause({ ...newClause, category: e.target.value })}
                  className="w-full px-3 py-2 border border-[#2A2A32] bg-[#16161B] text-[#F4F4F5] rounded-lg outline-none focus:border-[#E84C3D]"
                  required
                />
              </div>
            </div>
            <div>
              <label className="font-semibold text-[#A1A1AA] text-xs block mb-1">
                Rule Text &amp; Quantitative Thresholds *
              </label>
              <textarea
                rows={7}
                value={newClause.document}
                onChange={(e) => setNewClause({ ...newClause, document: e.target.value })}
                placeholder="Write the authoritative Indian underwriting rule..."
                className="w-full font-mono text-xs p-3 bg-[#0B0B0D] text-[#E4E4E7] border border-[#232329] rounded-lg outline-none focus:border-[#E84C3D]"
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddClause(false)}
                className="px-3.5 py-2 text-xs font-semibold text-[#A1A1AA] bg-[#16161B] rounded-lg border border-[#2A2A32]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] hover:brightness-110 rounded-lg coral-glow"
              >
                <Plus className="w-3.5 h-3.5" />
                {saving ? 'Adding...' : 'Publish New Clause'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Live Clause Editor Modal */}
      {editing && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto">
          <form
            onSubmit={handleSaveClause}
            className="bg-[#141418] rounded-xl border border-[#26262C] max-w-2xl w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#F4F4F5]">
                Live Edit Clause <span className="font-mono text-[#FF6B6B]">{editing.clause_id}</span>
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-[#71717A] hover:text-[#F4F4F5]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-[#A1A1AA] block mb-1">Title</label>
                <input
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  className="w-full px-3 py-2 border border-[#2A2A32] bg-[#16161B] text-[#F4F4F5] rounded-lg outline-none focus:border-[#E84C3D]"
                  required
                />
              </div>
              <div>
                <label className="font-semibold text-[#A1A1AA] block mb-1">IRDAI Product Tier</label>
                <select
                  value={editing.irdai_product_tier}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      irdai_product_tier: e.target.value as GuidelineClause['irdai_product_tier'],
                    })
                  }
                  className="w-full px-3 py-2 border border-[#2A2A32] rounded-lg bg-[#16161B] text-[#F4F4F5] outline-none focus:border-[#E84C3D]"
                >
                  <option value="ALL">ALL</option>
                  <option value="BSUS">BSUS</option>
                  <option value="BLUS">BLUS</option>
                  <option value="SFSP">SFSP</option>
                  <option value="IAR">IAR</option>
                </select>
              </div>
            </div>

            {Object.keys(editingParams).length > 0 && (
              <div className="p-3 rounded-lg bg-[#111114] border border-[#232329] space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-bold text-[#FF6B6B]">
                    Validated Deterministic Policy Parameters ({editing.clause_id})
                  </div>
                  {(paramSchema?.policy_version || activeVersion?.version_tag) && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#16161B] text-[#A1A1AA] border border-[#2A2A32]">
                      Active {paramSchema?.policy_version || activeVersion?.version_tag}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {getClauseParamDescriptors(editing.clause_id).map((desc) => {
                    const key = desc.key;
                    const val = editingParams[key] ?? '';
                    const boundsParts: string[] = [];
                    if (desc.ge !== undefined && desc.ge !== null) boundsParts.push(`>= ${desc.ge}`);
                    if (desc.gt !== undefined && desc.gt !== null) boundsParts.push(`> ${desc.gt}`);
                    if (desc.le !== undefined && desc.le !== null) boundsParts.push(`<= ${desc.le}`);
                    if (desc.lt !== undefined && desc.lt !== null) boundsParts.push(`< ${desc.lt}`);
                    const activeVal = activeVersion?.parameters_json?.[key] ?? desc.current_value;
                    return (
                      <div key={key}>
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <label className="font-mono text-[11px] text-[#E4E4E7]">{key}</label>
                          <span className="font-mono text-[10px] text-[#71717A]">
                            Active: {activeVal}
                            {boundsParts.length > 0 ? ` (${boundsParts.join(', ')})` : ''}
                          </span>
                        </div>
                        <input
                          type="number"
                          step={desc.type === 'int' ? '1' : 'any'}
                          value={val}
                          onChange={(e) => setEditingParams({ ...editingParams, [key]: e.target.value })}
                          className="w-full px-2.5 py-1.5 border border-[#2A2A32] rounded bg-[#16161B] text-[#F4F4F5] font-mono outline-none focus:border-[#E84C3D]"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="font-semibold text-[#A1A1AA] text-xs block mb-1">
                Clause Text &amp; Quantitative Thresholds
              </label>
              <textarea
                rows={9}
                value={editing.document}
                onChange={(e) => setEditing({ ...editing, document: e.target.value })}
                className="w-full font-mono text-xs p-3 bg-[#0B0B0D] text-[#E4E4E7] border border-[#232329] rounded-lg outline-none focus:border-[#E84C3D]"
                required
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-3.5 py-2 text-xs font-semibold text-[#A1A1AA] bg-[#16161B] rounded-lg border border-[#2A2A32]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] hover:brightness-110 rounded-lg coral-glow"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Re-indexing...' : 'Save & Publish Policy Update'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
