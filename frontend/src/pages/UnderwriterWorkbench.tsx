import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCheck2,
  Flag,
  Folder,
  History,
  LifeBuoy,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Trophy,
  User as UserIcon,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { API_BASE_URL, apiClient } from '../api/client';
import { AssessmentHistoryPanel } from '../components/AssessmentHistoryPanel';
import { BindingConditionsPage } from '../components/BindingConditionsPage';
import { CriticalBreachesPage } from '../components/CriticalBreachesPage';
import { GuidelinesPage } from '../components/GuidelinesPage';
import { JsonImportModal } from '../components/JsonImportModal';
import { LiveJsonInspector } from '../components/LiveJsonInspector';
import { OnboardingWizard } from '../components/OnboardingWizard';
import { PolicyEvidencePanel } from '../components/PolicyEvidencePanel';
import { RiskScorecard } from '../components/RiskScorecard';
import { RiskTriageBoard } from '../components/RiskTriageBoard';
import { RuleEvaluationPage } from '../components/RuleEvaluationPage';
import { SubmitDecisionModal } from '../components/SubmitDecisionModal';
import { SupportCenter } from '../components/SupportCenter';
import { UnderwriterProfilePage } from '../components/UnderwriterProfilePage';
import { WalletIncentivesPage } from '../components/WalletIncentivesPage';
import { useAuth } from '../context/AuthContext';
import type {
  AnalyticsSummary,
  ClientDetail,
  ClientSummary,
  IndianRiskBrief,
  SubmissionDecision,
} from '../types/omniRisk';
import { mapRiskTierToPriority, sortClientsByApprovalPriority } from '../utils/priorityTiers';

const TIER_PILL: Record<string, string> = {
  Low: 'bg-emerald-500/15 text-[#22C55E] border-emerald-500/30',
  Moderate: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30',
  High: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
  Decline: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
};

type RiskFilterTier = 'ALL' | 'Low' | 'Moderate' | 'High' | 'Decline';
type MainNavSection =
  | 'triage'
  | 'support'
  | 'wallet'
  | 'rule_eval'
  | 'breaches'
  | 'conditions'
  | 'guidelines'
  | 'profile';

function getInitials(name?: string | null): string {
  if (!name) return 'UW';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export function UnderwriterWorkbench() {
  const { user, logout } = useAuth();
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [clientDetail, setClientDetail] = useState<ClientDetail | null>(null);
  const [activeTab, setActiveTab] = useState<'scorecard' | 'onboarding' | 'inspector' | 'history'>('scorecard');
  const [navSection, setNavSection] = useState<MainNavSection>('triage');
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [submittedCount, setSubmittedCount] = useState<number>(0);
  const [submissionResetActive, setSubmissionResetActive] = useState(false);
  const [showSubmittedBadge, setShowSubmittedBadge] = useState(false);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [brief, setBrief] = useState<IndianRiskBrief | null>(null);
  const [isWhatIfPreview, setIsWhatIfPreview] = useState(false);
  const [highlightedClauseId, setHighlightedClauseId] = useState<string | null>(null);
  const [assessing, setAssessing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [loadingClients, setLoadingClients] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);
  const [showJsonImport, setShowJsonImport] = useState(false);
  const [confirmDeleteClient, setConfirmDeleteClient] = useState<ClientSummary | null>(null);
  const [newClientName, setNewClientName] = useState('');

  // Shell UI states
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [clientsExpanded, setClientsExpanded] = useState(true);
  const [auditExpanded, setAuditExpanded] = useState(true);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('omni_risk_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<RiskFilterTier>('ALL');
  const [showFiltersBar, setShowFiltersBar] = useState(false);
  const [showEvidenceDrawer, setShowEvidenceDrawer] = useState(false);
  const [showEvidenceSplit, setShowEvidenceSplit] = useState(true);
  const [showSlaPopover, setShowSlaPopover] = useState(false);
  const [autoCompareHistory, setAutoCompareHistory] = useState(false);

  useEffect(() => {
    if (!assessing) {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec((Date.now() - startedAt) / 1000);
    }, 100);
    return () => window.clearInterval(timer);
  }, [assessing]);

  const refreshClients = async (selectId?: string) => {
    const [list, summary, mySubs] = await Promise.all([
      apiClient.listClients(),
      apiClient.getAnalyticsSummary(7).catch(() => null),
      apiClient.getMySubmissions().catch(() => null),
    ]);
    setClients(list);
    if (summary) setAnalytics(summary);
    if (mySubs) setSubmittedCount(mySubs.submitted_count);
    const targetId = selectId || selectedId || (list[0]?.id ?? null);
    if (targetId && list.some((c) => c.id === targetId)) {
      setSelectedId(targetId);
    } else {
      setSelectedId(list[0]?.id ?? null);
    }
  };

  const loadClientDetail = async (id: string) => {
    setErrorMsg(null);
    setHighlightedClauseId(null);
    setIsWhatIfPreview(false);
    setSubmissionResetActive(false);
    const detail = await apiClient.getClient(id);
    setClientDetail(detail);
    setBrief(detail.latest_assessment || null);
  };

  useEffect(() => {
    refreshClients()
      .catch((err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to load clients'))
      .finally(() => setLoadingClients(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedId) {
      loadClientDetail(selectedId).catch((err) =>
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load client details')
      );
    } else {
      setClientDetail(null);
      setBrief(null);
    }
  }, [selectedId]);

  const filteredClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = clients.filter((c) => {
      const matchesQuery =
        !q ||
        c.display_name.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        (c.slug && c.slug.toLowerCase().includes(q));
      const matchesTier = tierFilter === 'ALL' || c.latest_risk_tier === tierFilter;
      return matchesQuery && matchesTier;
    });
    return sortClientsByApprovalPriority(matched);
  }, [clients, searchQuery, tierFilter]);

  const activeClientSummary = useMemo(
    () => clients.find((c) => c.id === selectedId) || null,
    [clients, selectedId]
  );

  const completedSteps = useMemo(() => {
    if (clientDetail) {
      return Object.values(clientDetail.steps).filter((s) => s.status !== 'PENDING').length;
    }
    return activeClientSummary?.completed_steps ?? 0;
  }, [clientDetail, activeClientSummary]);

  const skippedSteps = useMemo(() => {
    if (clientDetail) {
      return Object.values(clientDetail.steps).filter((s) => s.status === 'SKIPPED').length;
    }
    return activeClientSummary?.skipped_steps ?? 0;
  }, [clientDetail, activeClientSummary]);

  const lastRunLatencyText = useMemo(() => {
    const ms = brief?.execution_time_ms ?? activeClientSummary?.latest_execution_time_ms;
    if (!ms) return 'Not run';
    return `${(ms / 1000).toFixed(2)}s`;
  }, [brief, activeClientSummary]);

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

  const breachCount = brief?.guideline_breaches?.length ?? 0;
  const criticalBreachCount =
    brief?.guideline_breaches?.filter((b) => b.severity === 'Critical').length ?? 0;

  const displayCompletedSteps = submissionResetActive ? 0 : completedSteps;
  const progressPct = Math.min(100, Math.max(0, (displayCompletedSteps / 4) * 100));

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientName.trim()) return;
    setErrorMsg(null);
    try {
      const created = await apiClient.createClient(newClientName.trim());
      setNewClientName('');
      setShowNewModal(false);
      await refreshClients(created.id);
      setNavSection('triage');
      setActiveTab('onboarding');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create client');
    }
  };

  const handleConfirmDeleteClient = async () => {
    if (!confirmDeleteClient) return;
    try {
      await apiClient.deleteClient(confirmDeleteClient.id);
      setConfirmDeleteClient(null);
      await refreshClients();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete client');
    }
  };

  const handleRunAssessment = async () => {
    if (!clientDetail) return;
    setAssessing(true);
    setErrorMsg(null);
    setHighlightedClauseId(null);
    try {
      const result = await apiClient.assessClient(clientDetail.id);
      setIsWhatIfPreview(false);
      setBrief(result);
      setNavSection('triage');
      setActiveTab('scorecard');
      await refreshClients(clientDetail.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Risk assessment failed');
    } finally {
      setAssessing(false);
    }
  };

  const isFiltering = searchQuery.trim().length > 0 || tierFilter !== 'ALL' || showFiltersBar;

  const activeBreadcrumb =
    navSection === 'support'
      ? 'Support'
      : navSection === 'rule_eval'
        ? 'Rule Evaluation'
        : navSection === 'breaches'
          ? 'Critical Breaches'
          : navSection === 'conditions'
            ? 'Binding Conditions'
            : navSection === 'guidelines'
              ? 'Guidelines'
              : navSection === 'profile'
                ? 'Profile'
                : navSection === 'wallet'
                  ? 'Wallet'
                  : clientDetail?.display_name || 'Client Triage';

  const defaultSubmitDecision: SubmissionDecision =
    brief?.overall_risk_tier === 'Low'
      ? 'RECOMMEND_APPROVE'
      : brief?.overall_risk_tier === 'Decline'
        ? 'RECOMMEND_DECLINE'
        : 'CONDITIONAL_APPROVAL';

  return (
    <div
      data-theme={theme}
      className="min-h-screen flex flex-col bg-[#0B0B0D] text-[#F4F4F5] transition-colors"
    >
      {/* 2A. Top Navigation Bar */}
      <header className="h-14 sticky top-0 z-30 bg-[#111114] border-b border-[#232329] px-5 flex items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-[#E84C3D] to-[#FF5A4E] flex items-center justify-center shrink-0 coral-glow">
            <ShieldCheck className="w-3.5 h-3.5 text-white" />
          </div>
          <span className="font-display text-sm font-bold tracking-tight text-[#F4F4F5] whitespace-nowrap">
            Omni Risk <span className="text-[#71717A] font-medium">· Underwriter</span>
          </span>
          <span className="bg-[#2A1517] text-[#FF6B6B] border border-[#4A2024] text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0">
            BETA
          </span>
          <span className="text-[#71717A] text-xs hidden sm:inline">/</span>
          <span className="text-xs font-medium text-[#A1A1AA] truncate hidden sm:inline max-w-[260px]">
            {activeBreadcrumb}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#18181D] border border-[#2A2A32] hover:bg-[#1E1E25] text-[#A1A1AA] hover:text-[#F4F4F5] transition"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#F5A623]" />
            ) : (
              <Moon className="w-4 h-4 text-[#475569]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setNavSection('wallet')}
            title="Commission Wallet Placeholder"
            className="inline-flex items-center gap-1.5 bg-[#18181D] border border-[#2A2A32] hover:bg-[#1E1E25] rounded-lg px-2.5 py-1 text-xs transition"
          >
            <Wallet className="w-3.5 h-3.5 text-[#E84C3D]" />
            <span className="font-display font-semibold tabular-nums text-[#F4F4F5]">₹0</span>
          </button>

          <button
            type="button"
            onClick={() => setNavSection('profile')}
            className="w-7 h-7 rounded-full bg-gradient-to-br from-[#2A1517] to-[#1E1E25] border border-[#4A2024] flex items-center justify-center text-[10px] font-mono font-bold text-[#FF6B6B] overflow-hidden"
            title={user?.full_name || 'Underwriter'}
          >
            {user?.avatar_url ? (
              <img
                src={user.avatar_url}
                alt={user.full_name}
                className="w-full h-full rounded-full object-cover"
              />
            ) : (
              getInitials(user?.full_name)
            )}
          </button>

          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] hover:border-[#3A3A44] text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* 2B. Left Collapsible Sidebar */}
        <aside
          className={`${
            sidebarCollapsed ? 'w-16' : 'w-60'
          } sticky top-14 h-[calc(100vh-3.5rem)] bg-[#111114] border-r border-[#232329] flex flex-col justify-between shrink-0 transition-all duration-200 print:hidden`}
        >
          <div className="p-3 space-y-4 overflow-y-auto">
            {/* Top Section Header */}
            <div className="flex items-center justify-between px-1.5 pt-0.5">
              {!sidebarCollapsed && (
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
                  WORKSPACE
                </span>
              )}
              <button
                type="button"
                onClick={() => setSidebarCollapsed((c) => !c)}
                title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="p-1 rounded-md text-[#71717A] hover:text-[#F4F4F5] hover:bg-[#1E1E25] transition ml-auto"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* Primary Navigation Menu (Simplified Clean Structure) */}
            <nav className="space-y-1">
              {/* 1. Clients (Expandable list + New Client button) */}
              <div>
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (sidebarCollapsed) {
                        setSidebarCollapsed(false);
                        setClientsExpanded(true);
                      } else {
                        setClientsExpanded((e) => !e);
                      }
                    }}
                    className="flex-1 flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60 transition min-w-0"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Folder className="w-4 h-4 text-[#E84C3D] shrink-0" />
                      {!sidebarCollapsed && <span className="truncate">Clients ({clients.length})</span>}
                    </span>
                    {!sidebarCollapsed &&
                      (clientsExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-[#71717A]" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-[#71717A]" />
                      ))}
                  </button>
                  {!sidebarCollapsed && (
                    <button
                      type="button"
                      onClick={() => setShowNewModal(true)}
                      title="Create New Client"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[10px] font-mono text-[#D4D4D8] hover:text-[#F4F4F5] shrink-0 transition"
                    >
                      <Plus className="w-3 h-3 text-[#E84C3D]" />
                      New
                    </button>
                  )}
                </div>

                {!sidebarCollapsed && clientsExpanded && (
                  <div className="mt-1.5 ml-2 pl-2 border-l border-[#232329] space-y-1.5">
                    <div className="relative pr-1">
                      <Search className="w-3 h-3 text-[#71717A] absolute left-2 top-2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter clients..."
                        className="w-full bg-[#0B0B0D] border border-[#232329] focus:border-[#E84C3D] rounded-md pl-6 pr-2 py-1 text-[11px] text-[#F4F4F5] placeholder-[#71717A] outline-none"
                      />
                    </div>
                    <div className="space-y-1 max-h-60 overflow-y-auto pr-1">
                      {loadingClients ? (
                        <div className="text-[11px] text-[#71717A] py-1.5 px-2">Loading clients...</div>
                      ) : filteredClients.length === 0 ? (
                        <div className="text-[11px] text-[#71717A] py-1.5 px-2">No matching clients</div>
                      ) : (
                        filteredClients.map((c) => {
                          const isSelected = c.id === selectedId && navSection === 'triage';
                          const prio = mapRiskTierToPriority(c.latest_risk_tier);
                          return (
                            <div
                              key={c.id}
                              onClick={() => {
                                setSelectedId(c.id);
                                setNavSection('triage');
                              }}
                              className={`group flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-md cursor-pointer text-[11px] transition ${
                                isSelected
                                  ? 'bg-[#1B1B21] text-[#F4F4F5] border border-[#2A2A32]'
                                  : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#16161B]'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-1">
                                  <span className="truncate font-medium">{c.display_name}</span>
                                  {prio && (
                                    <span
                                      title={prio.approvalPriority}
                                      className={`px-1 py-0.2 rounded text-[9px] font-mono border shrink-0 ${prio.badgeClass}`}
                                    >
                                      {prio.code}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 text-[10px] font-mono text-[#71717A]">
                                  <span>{c.completed_steps}/4</span>
                                  {c.latest_irdai_product && <span>· {c.latest_irdai_product}</span>}
                                  {c.latest_risk_tier && (
                                    <span
                                      className={
                                        c.latest_risk_tier === 'Low'
                                          ? 'text-[#22C55E]'
                                          : c.latest_risk_tier === 'Moderate'
                                            ? 'text-[#F5A623]'
                                            : c.latest_risk_tier === 'Decline'
                                              ? 'text-rose-400'
                                              : 'text-orange-400'
                                      }
                                    >
                                      · {c.latest_risk_tier}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {!c.slug && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setConfirmDeleteClient(c);
                                  }}
                                  className="opacity-0 group-hover:opacity-100 text-[#71717A] hover:text-rose-400 p-0.5 transition"
                                  title="Delete custom client"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Support */}
              <button
                type="button"
                onClick={() => setNavSection('support')}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  navSection === 'support'
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {navSection === 'support' && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <LifeBuoy
                  className={`w-4 h-4 shrink-0 ${
                    navSection === 'support' ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'
                  }`}
                />
                {!sidebarCollapsed && <span className="text-xs font-medium">Support</span>}
              </button>

              {/* 3. Wallet */}
              <button
                type="button"
                onClick={() => setNavSection('wallet')}
                className={`relative w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  navSection === 'wallet'
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {navSection === 'wallet' && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <span className="flex items-center gap-2.5">
                  <Wallet
                    className={`w-4 h-4 shrink-0 ${
                      navSection === 'wallet' ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'
                    }`}
                  />
                  {!sidebarCollapsed && <span className="text-xs font-medium">Wallet</span>}
                </span>
                {!sidebarCollapsed && (
                  <span className="text-[10px] font-mono font-bold text-[#F4F4F5] bg-[#18181D] border border-[#2A2A32] px-1.5 py-0.5 rounded">
                    ₹0
                  </span>
                )}
              </button>

              {/* 4. Audit Reports (Expandable: Rule Evaluation, Critical Breaches, Binding Conditions) */}
              <div>
                <button
                  type="button"
                  onClick={() => {
                    if (sidebarCollapsed) {
                      setNavSection('rule_eval');
                    } else {
                      setAuditExpanded((a) => !a);
                    }
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60 transition"
                >
                  <span className="flex items-center gap-2.5">
                    <BarChart3 className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                    {!sidebarCollapsed && <span>Audit Reports</span>}
                  </span>
                  {!sidebarCollapsed &&
                    (auditExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[#71717A]" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[#71717A]" />
                    ))}
                </button>

                {!sidebarCollapsed && auditExpanded && (
                  <div className="mt-1 ml-4 pl-2 border-l border-[#232329] space-y-1">
                    <button
                      type="button"
                      onClick={() => setNavSection('rule_eval')}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-[11px] transition ${
                        navSection === 'rule_eval'
                          ? 'bg-[#1B1B21] text-[#F4F4F5] font-medium'
                          : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                      }`}
                    >
                      <BarChart3
                        className={`w-3.5 h-3.5 shrink-0 ${
                          navSection === 'rule_eval' ? 'text-[#E84C3D]' : 'text-[#71717A]'
                        }`}
                      />
                      <span className="truncate">Rule Evaluation</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNavSection('breaches')}
                      className={`w-full flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-md text-[11px] transition ${
                        navSection === 'breaches'
                          ? 'bg-[#1B1B21] text-[#F4F4F5] font-medium'
                          : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <ShieldAlert
                          className={`w-3.5 h-3.5 shrink-0 ${
                            navSection === 'breaches' ? 'text-[#E84C3D]' : 'text-[#71717A]'
                          }`}
                        />
                        <span className="truncate">Critical Breaches</span>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold shrink-0 ${
                          criticalBreachCount > 0 || breachCount > 0
                            ? 'bg-[#F5A623]/15 text-[#F5A623] border border-[#F5A623]/30'
                            : 'bg-emerald-500/15 text-[#22C55E] border border-emerald-500/30'
                        }`}
                      >
                        {brief ? `${breachCount}` : '0'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNavSection('conditions')}
                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-[11px] transition ${
                        navSection === 'conditions'
                          ? 'bg-[#1B1B21] text-[#F4F4F5] font-medium'
                          : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                      }`}
                    >
                      <CheckCircle2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          navSection === 'conditions' ? 'text-[#E84C3D]' : 'text-[#71717A]'
                        }`}
                      />
                      <span className="truncate">Binding Conditions</span>
                    </button>
                  </div>
                )}
              </div>

              {/* 5. Guidelines (Dedicated Full Page) */}
              <button
                type="button"
                onClick={() => setNavSection('guidelines')}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  navSection === 'guidelines'
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {navSection === 'guidelines' && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <BookOpen
                  className={`w-4 h-4 shrink-0 ${
                    navSection === 'guidelines' ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'
                  }`}
                />
                {!sidebarCollapsed && <span className="text-xs font-medium">Guidelines</span>}
              </button>

              {/* 6. Profile */}
              <button
                type="button"
                onClick={() => setNavSection('profile')}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  navSection === 'profile'
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {navSection === 'profile' && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <UserIcon
                  className={`w-4 h-4 shrink-0 ${
                    navSection === 'profile' ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'
                  }`}
                />
                {!sidebarCollapsed && <span className="text-xs font-medium">Profile</span>}
              </button>

              {/* 7. Swagger /docs */}
              <a
                href={`${API_BASE_URL}/docs`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60 transition"
              >
                <span className="flex items-center gap-2.5">
                  <ExternalLink className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                  {!sidebarCollapsed && <span>Swagger /docs</span>}
                </span>
              </a>
            </nav>
          </div>

          {/* Pinned Bottom Profile Footer */}
          <div className="border-t border-[#232329] p-3 space-y-2.5">
            <div
              onClick={() => setNavSection('profile')}
              className="flex items-center gap-2.5 min-w-0 cursor-pointer hover:opacity-90 transition"
            >
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#E84C3D] to-[#FF5A4E] flex items-center justify-center text-[11px] font-mono font-bold text-white shrink-0 overflow-hidden">
                {user?.avatar_url ? (
                  <img
                    src={user.avatar_url}
                    alt={user.full_name}
                    className="w-full h-full rounded-full object-cover"
                  />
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
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] hover:border-[#3A3A44] text-[11px] font-medium text-[#A1A1AA] hover:text-[#F4F4F5] transition"
              >
                <LogOut className="w-3 h-3" /> Sign out
              </button>
            )}
          </div>
        </aside>

        {/* 3. Main Workspace Content Area */}
        <main className="flex-1 bg-[#0B0B0D] p-6 pb-24 space-y-5 overflow-y-auto min-w-0">
          {/* Dedicated Support & Escalation Center */}
          {navSection === 'support' && (
            <SupportCenter
              isAdmin={user?.role === 'ADMIN'}
              clients={clients}
              onOpenPolicyEvidence={() => setNavSection('guidelines')}
            />
          )}

          {/* Dedicated Rule Evaluation Analytics Page */}
          {navSection === 'rule_eval' && (
            <RuleEvaluationPage clients={clients} initialAnalytics={analytics} />
          )}

          {/* Dedicated Critical Breaches Audit Page */}
          {navSection === 'breaches' && (
            <CriticalBreachesPage
              clients={clients}
              initialClientId={selectedId || ''}
              onSelectClientInWorkspace={(cid) => {
                setSelectedId(cid);
                setNavSection('triage');
              }}
            />
          )}

          {/* Dedicated Binding Conditions Workflow Page */}
          {navSection === 'conditions' && (
            <BindingConditionsPage
              clients={clients}
              initialClientId={selectedId || ''}
              onSelectClientInWorkspace={(cid) => {
                setSelectedId(cid);
                setNavSection('triage');
              }}
            />
          )}

          {/* Dedicated Full-Page Guidelines & Underwriter User Guide */}
          {navSection === 'guidelines' && <GuidelinesPage />}

          {/* Dedicated Underwriter Profile & Activity Page */}
          {navSection === 'profile' && (
            <UnderwriterProfilePage
              user={user}
              initialAnalytics={analytics}
              submittedCount={submittedCount}
            />
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center justify-between gap-2 print:hidden">
              <span>{errorMsg}</span>
              {clientDetail && (
                <button
                  type="button"
                  onClick={() => void handleRunAssessment()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E84C3D] hover:brightness-110 text-white font-semibold shrink-0"
                >
                  <RefreshCw className="w-3 h-3" /> Retry
                </button>
              )}
            </div>
          )}

          {/* Dedicated Wallet & Performance Incentives View (Hardcoded ₹0, Zero Deductions) */}
          {navSection === 'wallet' && (
            <WalletIncentivesPage submittedCount={submittedCount} />
          )}

          {/* Main Client Workspace (Triage) */}
          {navSection === 'triage' && (
            <>
              {/* 1. Dynamic Onboarding Progress Card AT THE VERY TOP */}
              <div className="bg-[#141418] border border-[#26262C] rounded-xl p-5 space-y-4 print:hidden">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Zap className="w-4 h-4 text-[#E84C3D]" />
                      <span className="text-sm font-display font-bold text-[#F4F4F5]">
                        Onboarding Progress
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#2A1517] border border-[#4A2024] font-display text-xs font-semibold tabular-nums text-[#FF6B6B]">
                        {displayCompletedSteps}/4 steps ({progressPct}%)
                      </span>
                      {showSubmittedBadge && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-[#22C55E] text-xs font-semibold">
                          Submitted ✓
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#71717A] mt-1 pl-6">
                      {skippedSteps} step{skippedSteps === 1 ? '' : 's'} skipped · Last run{' '}
                      <span className="font-mono text-[#A1A1AA]">{lastRunLatencyText}</span>
                    </p>
                  </div>

                  <div className="bg-[#1C1C22] border border-[#2C2C34] rounded-full px-3.5 py-1 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E]" />
                    <span className="text-xs font-display font-bold text-[#F4F4F5] tabular-nums">
                      {submittedCount} Files Submitted
                    </span>
                  </div>
                </div>

                {/* Horizontal Road-Style Progress Bar with Polished Milestone Flag Pills */}
                <div className="pt-9 pb-1">
                  <div className="relative">
                    {/* 3 Milestone Flag Pills at 25%, 50%, 75% */}
                    {[25, 50, 75].map((pct, idx) => {
                      const reached = displayCompletedSteps >= idx + 1;
                      return (
                        <div
                          key={pct}
                          style={{ left: `${pct}%` }}
                          className="absolute -top-9 -translate-x-1/2 flex flex-col items-center"
                        >
                          <div
                            className={`inline-flex items-center justify-center p-1.5 rounded-full border transition ${
                              reached
                                ? 'bg-[#2A1517] border-[#E84C3D]/50 text-[#FF6B6B] shadow-sm'
                                : 'bg-[#16161B] border-[#2A2A32] text-[#71717A]'
                            }`}
                          >
                            <Flag
                              className={`w-3 h-3 ${
                                reached ? 'text-[#E84C3D] fill-[#E84C3D]/30' : 'text-[#71717A]'
                              }`}
                            />
                          </div>
                          <span
                            className={`w-px h-2 mt-0.5 ${
                              reached ? 'bg-[#E84C3D]/60' : 'bg-[#2A2A32]'
                            }`}
                          />
                        </div>
                      );
                    })}

                    {/* Finish Marker Pill at 100% */}
                    <div className="absolute -top-9 right-0 flex flex-col items-end">
                      <div
                        className={`inline-flex items-center justify-center p-1.5 rounded-full border transition ${
                          displayCompletedSteps >= 4
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-[#22C55E] shadow-sm'
                            : 'bg-[#16161B] border-[#2A2A32] text-[#71717A]'
                        }`}
                      >
                        <Flag
                          className={`w-3 h-3 ${
                            displayCompletedSteps >= 4 ? 'text-[#22C55E] fill-[#22C55E]/30' : 'text-[#71717A]'
                          }`}
                        />
                      </div>
                      <span
                        className={`w-px h-2 mt-0.5 mr-3 ${
                          displayCompletedSteps >= 4 ? 'bg-[#22C55E]/60' : 'bg-[#2A2A32]'
                        }`}
                      />
                    </div>

                    {/* Continuous Track */}
                    <div className="h-2.5 rounded-full bg-[#24242B] relative overflow-visible">
                      <div className="absolute inset-0 road-dashes opacity-45 rounded-full pointer-events-none" />
                      <div
                        style={{ width: `${progressPct}%` }}
                        className="h-full rounded-full bg-gradient-to-r from-[#D94032] to-[#FF5E52] relative transition-all duration-300"
                      >
                        <div className="absolute inset-0 road-dashes opacity-60 rounded-full pointer-events-none" />
                        {progressPct > 0 && (
                          <span className="absolute -right-1.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-[#FF5E52] border-2 border-[#0B0B0D] coral-glow" />
                        )}
                      </div>
                    </div>

                    {/* Step Tick Scale */}
                    <div className="flex items-center justify-between mt-2 text-[11px] font-display font-medium text-[#71717A]">
                      <span>0%</span>
                      <span>Step 1 (25%)</span>
                      <span>Step 2 (50%)</span>
                      <span>Step 3 (75%)</span>
                      <span>Step 4 (100%)</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. Compact Client Workspace Board */}
              {clientDetail && (
                <RiskTriageBoard
                  clients={clients}
                  clientDetail={clientDetail}
                  brief={brief}
                  isWhatIfPreview={isWhatIfPreview}
                  assessing={assessing}
                  elapsedSec={elapsedSec}
                  tierFilter={tierFilter}
                  onTierFilterChange={setTierFilter}
                  onRunAssessment={() => void handleRunAssessment()}
                  onOpenImportJson={() => setShowJsonImport(true)}
                  onOpenSubmitModal={() => setShowSubmitModal(true)}
                  onOpenTab={(nextTab) => setActiveTab(nextTab)}
                  onToggleEvidence={() => setShowEvidenceSplit((s) => !s)}
                  onHighlightClause={(cid) => setHighlightedClauseId(cid)}
                />
              )}

              {/* 3. Segmented Pill Tab Switcher & Bottom Assessment History / Policy Evidence Section */}
              <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
                <div className="bg-[#141418] border border-[#26262C] p-1 rounded-xl inline-flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('scorecard')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-display font-semibold flex items-center gap-1.5 transition ${
                      activeTab === 'scorecard'
                        ? 'bg-[#09090B] text-[#F4F4F5] border border-[#2F2F38] shadow-sm'
                        : 'text-[#8E8E98] hover:text-[#F4F4F5]'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#E84C3D]" /> Risk Scorecard
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('onboarding')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-display font-semibold flex items-center gap-1.5 transition ${
                      activeTab === 'onboarding'
                        ? 'bg-[#09090B] text-[#F4F4F5] border border-[#2F2F38] shadow-sm'
                        : 'text-[#8E8E98] hover:text-[#F4F4F5]'
                    }`}
                  >
                    <FileCheck2 className="w-3.5 h-3.5 text-[#F5A623]" /> 4-Step Docs &amp; Skip
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('inspector')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-display font-semibold flex items-center gap-1.5 transition ${
                      activeTab === 'inspector'
                        ? 'bg-[#09090B] text-[#F4F4F5] border border-[#2F2F38] shadow-sm'
                        : 'text-[#8E8E98] hover:text-[#F4F4F5]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#22C55E]" /> Live What-If JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAutoCompareHistory(false);
                      setActiveTab('history');
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-display font-semibold flex items-center gap-1.5 transition ${
                      activeTab === 'history'
                        ? 'bg-[#09090B] text-[#F4F4F5] border border-[#2F2F38] shadow-sm'
                        : 'text-[#8E8E98] hover:text-[#F4F4F5]'
                    }`}
                  >
                    <History className="w-3.5 h-3.5 text-[#A1A1AA]" /> History &amp; Compare
                  </button>
                </div>
              </div>

              {/* 3D. Secondary Filter & Quick-Compare Toolbar Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setShowFiltersBar((s) => !s)}
                    className={`bg-[#141418] border rounded-lg px-3 py-1.5 text-xs flex items-center gap-1.5 transition ${
                      showFiltersBar || tierFilter !== 'ALL'
                        ? 'border-[#E84C3D]/60 text-[#F4F4F5]'
                        : 'border-[#2A2A32] hover:border-[#3A3A44] text-[#D4D4D8]'
                    }`}
                  >
                    <span>Filters</span>
                    {tierFilter !== 'ALL' && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#2A1517] text-[#FF6B6B]">
                        {tierFilter}
                      </span>
                    )}
                    <ChevronDown className="w-3.5 h-3.5 text-[#71717A]" />
                  </button>

                  {isFiltering && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(['ALL', 'Low', 'Moderate', 'High', 'Decline'] as RiskFilterTier[]).map((tier) => (
                        <button
                          key={tier}
                          type="button"
                          onClick={() => setTierFilter(tier)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-mono border transition ${
                            tierFilter === tier
                              ? 'bg-[#2A1517] text-[#FF6B6B] border-[#E84C3D]/60'
                              : 'bg-[#141418] text-[#A1A1AA] border-[#26262C] hover:text-[#F4F4F5]'
                          }`}
                        >
                          {tier === 'ALL' ? 'All Tiers' : tier}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setAutoCompareHistory(true);
                      setActiveTab('history');
                    }}
                    className="bg-[#141418] border border-[#2A2A32] hover:border-[#3A3A44] hover:bg-[#1E1E25] rounded-lg px-3 py-1.5 text-xs text-[#D4D4D8] inline-flex items-center gap-1.5 transition"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 text-[#F5A623]" />
                    Baseline ↔ Candidate
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowEvidenceSplit((s) => !s)}
                    className={`bg-[#141418] border rounded-lg px-3 py-1.5 text-xs inline-flex items-center gap-1.5 transition ${
                      showEvidenceSplit
                        ? 'border-[#E84C3D]/50 text-[#F4F4F5]'
                        : 'border-[#2A2A32] hover:border-[#3A3A44] text-[#D4D4D8]'
                    }`}
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 text-[#E84C3D]" />
                    Policy Evidence ↔ Brief
                  </button>
                </div>
              </div>

              {/* Filterable Client List Strip / Empty State */}
              {isFiltering && (
                filteredClients.length === 0 ? (
                  <div className="bg-[#121216] border border-[#232329] rounded-xl p-8 text-center text-xs text-[#71717A] print:hidden">
                    No clients match your search or filter.
                  </div>
                ) : (
                  <div className="bg-[#121216] border border-[#232329] rounded-xl p-3 flex items-center gap-2 flex-wrap print:hidden">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-[#71717A] px-1">
                      Matching Clients ({filteredClients.length}):
                    </span>
                    {filteredClients.map((c) => {
                      const active = c.id === selectedId;
                      const prio = mapRiskTierToPriority(c.latest_risk_tier);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedId(c.id)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs border flex items-center gap-2 transition ${
                            active
                              ? 'bg-[#2A1517] border-[#E84C3D]/60 text-[#F4F4F5]'
                              : 'bg-[#16161B] border-[#2A2A32] text-[#A1A1AA] hover:text-[#F4F4F5] hover:border-[#3A3A44]'
                          }`}
                        >
                          {prio && (
                            <span
                              title={prio.approvalPriority}
                              className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${prio.badgeClass}`}
                            >
                              {prio.code}
                            </span>
                          )}
                          <span className="font-medium">{c.display_name}</span>
                          {c.latest_risk_tier && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                                TIER_PILL[c.latest_risk_tier] || 'bg-[#18181D] text-[#A1A1AA] border-[#2A2A32]'
                              }`}
                            >
                              {c.latest_risk_tier}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )
              )}

              {/* 3E. Dark-Themed Workspace Panels */}
              {clientDetail ? (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                  <div className={showEvidenceSplit ? 'xl:col-span-8 space-y-5' : 'xl:col-span-12 space-y-5'}>
                    <div className="bg-[#121216] border border-[#232329] rounded-xl p-5">
                      {activeTab === 'onboarding' && (
                        <OnboardingWizard
                          client={clientDetail}
                          onClientUpdated={async () => {
                            setSubmissionResetActive(false);
                            await loadClientDetail(clientDetail.id);
                            await refreshClients(clientDetail.id);
                          }}
                        />
                      )}

                      {activeTab === 'inspector' && (
                        <LiveJsonInspector
                          client={clientDetail}
                          onUpdatedAndReassessed={async () => {
                            setSubmissionResetActive(false);
                            await loadClientDetail(clientDetail.id);
                          }}
                          onRunAssessment={handleRunAssessment}
                          onSimulatedWhatIf={(simBrief) => {
                            setIsWhatIfPreview(true);
                            setBrief(simBrief);
                            setActiveTab('scorecard');
                          }}
                          assessing={assessing}
                        />
                      )}

                      {activeTab === 'history' && (
                        <AssessmentHistoryPanel
                          clientId={clientDetail.id}
                          autoCompareLatest={autoCompareHistory}
                          onLoadBrief={(histBrief) => {
                            setIsWhatIfPreview(false);
                            setBrief(histBrief);
                            setActiveTab('scorecard');
                          }}
                        />
                      )}

                      {activeTab === 'scorecard' &&
                        (brief ? (
                          <RiskScorecard
                            clientId={clientDetail.id}
                            clientName={clientDetail.display_name}
                            brief={brief}
                            isWhatIfPreview={isWhatIfPreview}
                            onSelectClause={(cid) => {
                              setHighlightedClauseId(cid);
                              if (!showEvidenceSplit) {
                                setShowEvidenceDrawer(true);
                              }
                            }}
                            onViewCriticalBreaches={() => setNavSection('breaches')}
                            onViewBindingConditions={() => setNavSection('conditions')}
                          />
                        ) : (
                          <div className="bg-[#141418] rounded-xl border border-[#26262C] p-10 text-center space-y-3">
                            <Sparkles className="w-8 h-8 text-[#E84C3D] mx-auto" />
                            <h3 className="text-base font-bold text-[#F4F4F5]">Ready for Pre-Underwriting Triage</h3>
                            <p className="text-xs text-[#A1A1AA] max-w-md mx-auto">
                              Pre-extracted Step 1–4 JSON attributes are loaded. Click{' '}
                              <strong className="text-[#F4F4F5]">Run Assessment</strong> to evaluate deterministic policy rules, query
                              both ChromaDB namespaces, and generate a validated Indian Risk Brief.
                            </p>
                          </div>
                        ))}
                    </div>
                  </div>

                  {showEvidenceSplit && (
                    <div className="xl:col-span-4 print:hidden">
                      <PolicyEvidencePanel
                        clauses={brief?.retrieved_evidence || []}
                        clientSnippets={brief?.client_evidence_snippets || []}
                        highlightedClauseId={highlightedClauseId}
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-[#121216] rounded-xl border border-[#232329] p-10 text-center text-sm text-[#71717A]">
                  {clients.length === 0
                    ? 'Create a new client or import a JSON profile to begin onboarding.'
                    : 'Select a client workspace or create a new client to begin onboarding.'}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* 3F. Floating Bottom-Right Utility Stack */}
      <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-2.5 print:hidden">
        {showSlaPopover && (
          <div className="w-72 p-4 rounded-xl bg-[#141418] border border-[#26262C] shadow-2xl space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-bold text-[#F4F4F5]">
                <Trophy className="w-4 h-4 text-[#F5A623]" />
                SLA &amp; Portfolio Pulse
              </div>
              <button
                type="button"
                onClick={() => setShowSlaPopover(false)}
                className="text-[#71717A] hover:text-[#F4F4F5]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-1.5 font-mono text-[11px]">
              <div className="flex justify-between">
                <span className="text-[#71717A]">Workspaces</span>
                <span className="text-[#F4F4F5] font-bold">{clients.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#71717A]">Active Latency</span>
                <span className="text-[#22C55E] font-bold">{lastRunLatencyText}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#71717A]">Commission Earned</span>
                <span className="text-[#F4F4F5] font-bold">₹0</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setNavSection('rule_eval');
                setShowSlaPopover(false);
              }}
              className="w-full py-1.5 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[#F4F4F5] font-semibold transition"
            >
              Open Rule Evaluation
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowSlaPopover((s) => !s)}
          title="SLA & Portfolio Summary"
          className="w-11 h-11 rounded-full bg-[#18181D] border border-[#2C2C35] hover:border-[#F5A623]/60 flex items-center justify-center shadow-lg transition"
        >
          <Trophy className="w-4 h-4 text-[#F5A623]" />
        </button>

        <button
          type="button"
          onClick={() => setShowEvidenceDrawer((d) => !d)}
          title="Toggle Policy Evidence / AI Triage Drawer"
          className="w-12 h-12 rounded-xl bg-[#18181D] border border-[#E84C3D]/50 hover:border-[#E84C3D] flex flex-col items-center justify-center gap-0.5 shadow-xl transition"
        >
          <Bot className="w-4 h-4 text-[#E84C3D]" />
          <span className="text-[9px] font-semibold text-[#F4F4F5]">Ask AI</span>
        </button>
      </div>

      {/* AI Triage / Policy Evidence Drawer */}
      {showEvidenceDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs print:hidden">
          <div className="w-full max-w-md bg-[#111114] border-l border-[#232329] h-full flex flex-col p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-[#E84C3D]" />
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#F4F4F5]">
                  AI Triage &amp; Policy Evidence
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowEvidenceDrawer(false)}
                className="p-1.5 rounded-lg text-[#71717A] hover:text-[#F4F4F5] hover:bg-[#1E1E25]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              <PolicyEvidencePanel
                clauses={brief?.retrieved_evidence || []}
                clientSnippets={brief?.client_evidence_snippets || []}
                highlightedClauseId={highlightedClauseId}
              />
            </div>
          </div>
        </div>
      )}

      {/* New Client Modal */}
      {showNewModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateClient}
            className="bg-[#141418] rounded-xl border border-[#26262C] max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#F4F4F5]">Create Isolated Client Workspace</h3>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="text-[#71717A] hover:text-[#F4F4F5]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#A1A1AA]">
              Scoped strictly to your underwriter account and isolated in ChromaDB by{' '}
              <code className="font-mono text-[#FF6B6B]">client_id</code>.
            </p>
            <input
              type="text"
              required
              autoFocus
              value={newClientName}
              onChange={(e) => setNewClientName(e.target.value)}
              placeholder="e.g., Hassan Coffee Curing Works Pvt Ltd"
              className="w-full px-3 py-2 text-sm bg-[#16161B] text-[#F4F4F5] placeholder-[#71717A] border border-[#2A2A32] rounded-lg focus:border-[#E84C3D] focus:ring-1 focus:ring-[#E84C3D] outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="px-3.5 py-2 text-xs font-semibold text-[#A1A1AA] hover:text-[#F4F4F5] bg-[#16161B] hover:bg-[#1E1E25] rounded-lg border border-[#2A2A32]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] hover:brightness-110 rounded-lg coral-glow"
              >
                Create Client
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteClient && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-[#141418] rounded-xl border border-[#26262C] max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-[#F4F4F5]">Confirm Workspace Deletion</h3>
            <p className="text-xs text-[#A1A1AA] leading-relaxed">
              Are you sure you want to permanently delete{' '}
              <strong className="text-[#F4F4F5]">{confirmDeleteClient.display_name}</strong> along with all parsed steps, assessment audits, and
              binding conditions?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteClient(null)}
                className="px-3.5 py-2 text-xs font-semibold text-[#A1A1AA] hover:text-[#F4F4F5] bg-[#16161B] hover:bg-[#1E1E25] rounded-lg border border-[#2A2A32]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteClient()}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-lg"
              >
                Delete Workspace
              </button>
            </div>
          </div>
        </div>
      )}

      {showJsonImport && (
        <JsonImportModal
          onClose={() => setShowJsonImport(false)}
          onImported={async (res) => {
            await refreshClients(res.client.id);
            setClientDetail(res.client);
            setNavSection('triage');
            if (res.assessment) {
              setBrief(res.assessment);
              setActiveTab('scorecard');
            } else {
              setActiveTab('onboarding');
            }
          }}
        />
      )}

      {showSubmitModal && clientDetail && (
        <SubmitDecisionModal
          clientId={clientDetail.id}
          clientName={clientDetail.display_name}
          defaultDecision={defaultSubmitDecision}
          onClose={() => setShowSubmitModal(false)}
          onSubmitted={async () => {
            setShowSubmitModal(false);
            setSubmittedCount((prev) => prev + 1);
            setSubmissionResetActive(true);
            setShowSubmittedBadge(true);
            window.setTimeout(() => setShowSubmittedBadge(false), 3500);
            await refreshClients(clientDetail.id);
          }}
        />
      )}
    </div>
  );
}
