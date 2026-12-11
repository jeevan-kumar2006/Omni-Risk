import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Banknote,
  BarChart3,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCheck2,
  FileJson,
  Flag,
  Flame,
  Folder,
  Gift,
  History,
  Info,
  LifeBuoy,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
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
import { apiClient } from '../api/client';
import { AssessmentHistoryPanel } from '../components/AssessmentHistoryPanel';
import { JsonImportModal } from '../components/JsonImportModal';
import { LiveJsonInspector } from '../components/LiveJsonInspector';
import { OnboardingWizard } from '../components/OnboardingWizard';
import { PolicyEvidencePanel } from '../components/PolicyEvidencePanel';
import { ProjectsOverview } from '../components/ProjectsOverview';
import { RiskScorecard } from '../components/RiskScorecard';
import { RiskTriageBoard } from '../components/RiskTriageBoard';
import { RuleEvaluationPage } from '../components/RuleEvaluationPage';
import { SupportCenter } from '../components/SupportCenter';
import { UnderwriterProfilePage } from '../components/UnderwriterProfilePage';
import { useAuth } from '../context/AuthContext';
import type { AnalyticsSummary, ClientDetail, ClientSummary, IndianRiskBrief } from '../types/omniRisk';

const TIER_PILL: Record<string, string> = {
  Low: 'bg-emerald-500/15 text-[#22C55E] border-emerald-500/30',
  Moderate: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30',
  High: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
  Decline: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
};

type RiskFilterTier = 'ALL' | 'Low' | 'Moderate' | 'High' | 'Decline';
type MainNavSection = 'projects' | 'triage' | 'portfolio' | 'support' | 'rule_eval' | 'profile' | 'wallet';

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
  const [analysisExpanded, setAnalysisExpanded] = useState(false);
  const [auditExpanded, setAuditExpanded] = useState(true);
  const [guidelinesExpanded, setGuidelinesExpanded] = useState(false);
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
  const [showInfoPopover, setShowInfoPopover] = useState(false);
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
    const [list, summary] = await Promise.all([
      apiClient.listClients(),
      apiClient.getAnalyticsSummary(7).catch(() => null),
    ]);
    setClients(list);
    if (summary) setAnalytics(summary);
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
    return clients.filter((c) => {
      const matchesQuery =
        !q ||
        c.display_name.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        (c.slug && c.slug.toLowerCase().includes(q));
      const matchesTier = tierFilter === 'ALL' || c.latest_risk_tier === tierFilter;
      return matchesQuery && matchesTier;
    });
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

  const progressPct = Math.min(100, Math.max(0, (completedSteps / 4) * 100));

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

  const scrollToScorecardSection = (elementId: string) => {
    setNavSection('triage');
    setActiveTab('scorecard');
    window.setTimeout(() => {
      document.getElementById(elementId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const isFiltering = searchQuery.trim().length > 0 || tierFilter !== 'ALL' || showFiltersBar;

  const activeBreadcrumb =
    navSection === 'projects'
      ? 'Projects'
      : navSection === 'support'
        ? 'Support'
        : navSection === 'rule_eval'
          ? 'Rule Evaluation'
          : navSection === 'profile'
            ? 'Profile'
            : navSection === 'portfolio'
              ? 'Portfolio Overview'
              : navSection === 'wallet'
                ? 'Commission Wallet'
                : clientDetail?.display_name || 'Risk Triage';

  const headerTitle =
    navSection === 'projects'
      ? 'Projects'
      : navSection === 'support'
        ? 'Support'
        : navSection === 'rule_eval'
          ? 'Rule Evaluation'
          : navSection === 'profile'
            ? 'Profile'
            : navSection === 'portfolio'
              ? 'Portfolio Overview'
              : navSection === 'wallet'
                ? 'Commission Wallet'
                : clientDetail?.display_name || 'Risk Triage';

  const hasDedicatedPageHeader =
    navSection === 'projects' ||
    navSection === 'support' ||
    navSection === 'rule_eval' ||
    navSection === 'profile';

  const isRiskTriageActive = navSection === 'triage' && (activeTab === 'scorecard' || activeTab === 'onboarding');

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

          <div
            className="w-7 h-7 rounded-full bg-gradient-to-br from-[#2A1517] to-[#1E1E25] border border-[#4A2024] flex items-center justify-center text-[10px] font-mono font-bold text-[#FF6B6B]"
            title={user?.full_name || 'Underwriter'}
          >
            {getInitials(user?.full_name)}
          </div>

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

            {/* Primary Navigation Menu */}
            <nav className="space-y-1">
              {/* Projects Overview (PDF Page 1) */}
              <button
                type="button"
                onClick={() => setNavSection('projects')}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  navSection === 'projects'
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {navSection === 'projects' && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <Folder
                  className={`w-4 h-4 shrink-0 ${
                    navSection === 'projects' ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'
                  }`}
                />
                {!sidebarCollapsed && <span className="text-xs font-medium">Projects</span>}
              </button>

              {/* Clients (Expandable selector) */}
              <div>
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
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60 transition"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Folder className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                    {!sidebarCollapsed && <span className="truncate">Clients ({clients.length})</span>}
                  </span>
                  {!sidebarCollapsed &&
                    (clientsExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[#71717A]" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[#71717A]" />
                    ))}
                </button>

                {!sidebarCollapsed && clientsExpanded && (
                  <div className="mt-1 ml-2 pl-2 border-l border-[#232329] space-y-1 max-h-64 overflow-y-auto pr-1">
                    {loadingClients ? (
                      <div className="text-[11px] text-[#71717A] py-1.5 px-2">Loading clients...</div>
                    ) : filteredClients.length === 0 ? (
                      <div className="text-[11px] text-[#71717A] py-1.5 px-2">No matching clients</div>
                    ) : (
                      filteredClients.map((c) => {
                        const isSelected = c.id === selectedId;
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
                              <div className="truncate font-medium">{c.display_name}</div>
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
                )}
              </div>

              {/* Risk Triage (Active default) */}
              <button
                type="button"
                onClick={() => {
                  setNavSection('triage');
                  setActiveTab('scorecard');
                }}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  isRiskTriageActive
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {isRiskTriageActive && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <Activity
                  className={`w-4 h-4 shrink-0 ${isRiskTriageActive ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'}`}
                />
                {!sidebarCollapsed && (
                  <div className="min-w-0">
                    <div className="text-xs font-semibold leading-tight">Risk Triage</div>
                    <div className="text-[10px] font-mono text-[#71717A] leading-tight mt-0.5">
                      4-Step · &lt;20s
                    </div>
                  </div>
                )}
              </button>

              {/* Portfolio */}
              <button
                type="button"
                onClick={() => setNavSection('portfolio')}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  navSection === 'portfolio'
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {navSection === 'portfolio' && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <Trophy
                  className={`w-4 h-4 shrink-0 ${
                    navSection === 'portfolio' ? 'text-[#F5A623]' : 'text-[#A1A1AA]'
                  }`}
                />
                {!sidebarCollapsed && <span className="text-xs font-medium">Portfolio</span>}
              </button>

              {/* JSON Import */}
              <button
                type="button"
                onClick={() => setShowJsonImport(true)}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60 transition"
              >
                <FileJson className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                {!sidebarCollapsed && <span>JSON Import</span>}
              </button>

              {/* What-If Lab */}
              <button
                type="button"
                onClick={() => {
                  setNavSection('triage');
                  setActiveTab('inspector');
                }}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  navSection === 'triage' && activeTab === 'inspector'
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {navSection === 'triage' && activeTab === 'inspector' && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <SlidersHorizontal
                  className={`w-4 h-4 shrink-0 ${
                    navSection === 'triage' && activeTab === 'inspector' ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'
                  }`}
                />
                {!sidebarCollapsed && <span className="text-xs font-medium">What-If Lab</span>}
              </button>

              {/* History & Diff */}
              <button
                type="button"
                onClick={() => {
                  setAutoCompareHistory(false);
                  setNavSection('triage');
                  setActiveTab('history');
                }}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition overflow-hidden ${
                  navSection === 'triage' && activeTab === 'history'
                    ? 'bg-[#1B1B21] text-[#F4F4F5]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60'
                }`}
              >
                {navSection === 'triage' && activeTab === 'history' && (
                  <span className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r bg-[#E84C3D]" />
                )}
                <History
                  className={`w-4 h-4 shrink-0 ${
                    navSection === 'triage' && activeTab === 'history' ? 'text-[#E84C3D]' : 'text-[#A1A1AA]'
                  }`}
                />
                {!sidebarCollapsed && <span className="text-xs font-medium">History &amp; Diff</span>}
              </button>

              {/* Support & Escalations (PDF Page 3) */}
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

              {/* Wallet */}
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

              {/* Expandable Analysis */}
              <div>
                <button
                  type="button"
                  onClick={() => {
                    if (sidebarCollapsed) {
                      setShowEvidenceDrawer(true);
                    } else {
                      setAnalysisExpanded((a) => !a);
                    }
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60 transition"
                >
                  <span className="flex items-center gap-2.5">
                    <Sparkles className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                    {!sidebarCollapsed && <span>Analysis</span>}
                  </span>
                  {!sidebarCollapsed &&
                    (analysisExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[#71717A]" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[#71717A]" />
                    ))}
                </button>
                {!sidebarCollapsed && analysisExpanded && (
                  <div className="mt-1 ml-6 space-y-1">
                    <button
                      type="button"
                      onClick={() => setShowEvidenceDrawer(true)}
                      className="w-full text-left px-2 py-1.5 rounded text-[11px] text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/50 transition"
                    >
                      Evidence Drawer
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNavSection('triage');
                        setActiveTab('onboarding');
                      }}
                      className="w-full text-left px-2 py-1.5 rounded text-[11px] text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/50 transition"
                    >
                      4-Step Extraction Review
                    </button>
                  </div>
                )}
              </div>

              {/* Expandable Audit Reports (expanded by default) */}
              <div>
                <button
                  type="button"
                  onClick={() => {
                    if (sidebarCollapsed) {
                      scrollToScorecardSection('section-rule-evaluations');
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
                      onClick={() => scrollToScorecardSection('section-critical-breaches')}
                      className="w-full flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-md text-[11px] text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60 transition"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <ShieldAlert className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                        <span className="truncate">Critical breaches</span>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold shrink-0 ${
                          criticalBreachCount > 0 || breachCount > 0
                            ? 'bg-[#F5A623]/15 text-[#F5A623] border border-[#F5A623]/30'
                            : 'bg-emerald-500/15 text-[#22C55E] border border-emerald-500/30'
                        }`}
                      >
                        {brief ? `${breachCount}` : '0%'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollToScorecardSection('section-binding-conditions')}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-[11px] text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60 transition"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                      <span className="truncate">Binding conditions</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Expandable Guidelines */}
              <div>
                <button
                  type="button"
                  onClick={() => {
                    if (sidebarCollapsed) {
                      setShowEvidenceDrawer(true);
                    } else {
                      setGuidelinesExpanded((g) => !g);
                    }
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/60 transition"
                >
                  <span className="flex items-center gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                    {!sidebarCollapsed && <span>Guidelines</span>}
                  </span>
                  {!sidebarCollapsed &&
                    (guidelinesExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[#71717A]" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[#71717A]" />
                    ))}
                </button>
                {!sidebarCollapsed && guidelinesExpanded && (
                  <div className="mt-1 ml-6 space-y-1">
                    <button
                      type="button"
                      onClick={() => setShowEvidenceDrawer(true)}
                      className="w-full text-left px-2 py-1.5 rounded text-[11px] text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1B1B21]/50 transition"
                    >
                      Retrieved Clause Evidence
                    </button>
                  </div>
                )}
              </div>

              {/* Underwriter Profile & Activity (PDF Page 5) */}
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
            </nav>
          </div>

          {/* Pinned Bottom Profile Footer */}
          <div className="border-t border-[#232329] p-3 space-y-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#E84C3D] to-[#FF5A4E] flex items-center justify-center text-[11px] font-mono font-bold text-white shrink-0">
                {getInitials(user?.full_name)}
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
          {/* 3A. Page Header & Action Bar (hidden on dedicated Page 1/3/4/5 views which render their own headers) */}
          {!hasDedicatedPageHeader && (
          <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
            <div className="flex items-center gap-2.5 relative min-w-0">
              <h1 className="text-xl font-display font-bold text-[#F4F4F5] tracking-tight truncate max-w-[420px]">
                {headerTitle}
              </h1>
              <button
                type="button"
                onClick={() => setShowInfoPopover((p) => !p)}
                title="Workspace & client metadata"
                className="w-5 h-5 rounded-full bg-[#16161B] border border-[#2A2A32] hover:border-[#3A3A44] flex items-center justify-center text-[#71717A] hover:text-[#F4F4F5] shrink-0 transition"
              >
                <Info className="w-3 h-3" />
              </button>

              {showInfoPopover && clientDetail && (
                <div className="absolute top-8 left-0 z-30 w-72 p-3 rounded-xl bg-[#141418] border border-[#26262C] shadow-2xl text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                      Workspace Telemetry
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowInfoPopover(false)}
                      className="text-[#71717A] hover:text-[#F4F4F5]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#71717A]">Client ID</span>
                    <code className="font-mono text-[#F4F4F5]">{clientDetail.id.slice(0, 8)}</code>
                  </div>
                  {clientDetail.slug && (
                    <div className="flex justify-between">
                      <span className="text-[#71717A]">Scenario</span>
                      <code className="font-mono text-[#FF6B6B]">{clientDetail.slug}</code>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-[#71717A]">Policy Version</span>
                    <code className="font-mono text-[#F4F4F5]">{brief?.policy_version || 'v1.0.0'}</code>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              {/* 3 Uniform Outlined Action Buttons */}
              <button
                type="button"
                onClick={() => setShowJsonImport(true)}
                className="bg-[#16161B] border border-[#2A2A32] hover:bg-[#1E1E25] hover:border-[#3F3F4A] font-display text-xs font-medium text-[#E4E4E7] px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition"
              >
                <FileJson className="w-3.5 h-3.5 text-[#E84C3D]" />
                Import JSON
              </button>

              <button
                type="button"
                onClick={() => setShowNewModal(true)}
                className="bg-[#16161B] border border-[#2A2A32] hover:bg-[#1E1E25] hover:border-[#3F3F4A] font-display text-xs font-medium text-[#E4E4E7] px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition"
              >
                <Plus className="w-3.5 h-3.5 text-[#A1A1AA]" />
                New Client
              </button>

              <button
                type="button"
                disabled={assessing || !clientDetail}
                onClick={() => void handleRunAssessment()}
                className="bg-[#16161B] border border-[#E84C3D]/50 hover:bg-[#1E1E25] hover:border-[#E84C3D] disabled:opacity-50 font-display text-xs font-semibold text-[#F4F4F5] px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition"
              >
                <Play className="w-3.5 h-3.5 text-[#E84C3D]" />
                {assessing ? (
                  <span className="font-mono text-[#FF6B6B]">Assessing {elapsedSec.toFixed(1)}s...</span>
                ) : (
                  'Run Assessment'
                )}
              </button>

              {/* Search box */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search all clients: name or id..."
                  className="bg-[#121216] border border-[#26262C] focus:border-[#E84C3D] rounded-xl pl-8 pr-3 py-2 text-xs text-[#F4F4F5] placeholder-[#71717A] w-60 outline-none transition"
                />
              </div>

              {/* Far-Right Two Commission Placeholder Mini-KPIs */}
              <div className="flex items-center gap-3 pl-2.5 border-l border-[#232329]">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center">
                    <Banknote className="w-3.5 h-3.5 text-[#22C55E]" />
                  </div>
                  <div className="leading-tight">
                    <div className="text-[10px] font-display font-medium uppercase tracking-wide text-[#71717A]">
                      Earned
                    </div>
                    <div className="text-xs font-display font-bold tabular-nums text-[#F4F4F5]">₹0</div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-[#F5A623]/10 border border-[#F5A623]/25 flex items-center justify-center">
                    <Gift className="w-3.5 h-3.5 text-[#F5A623]" />
                  </div>
                  <div className="leading-tight">
                    <div className="text-[10px] font-display font-medium uppercase tracking-wide text-[#71717A]">
                      Bonus
                    </div>
                    <div className="text-xs font-display font-bold tabular-nums text-[#F4F4F5]">+₹0</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          )}

          {/* Dedicated Projects Overview (PDF Page 1) */}
          {navSection === 'projects' && (
            <ProjectsOverview
              clients={clients}
              analytics={analytics}
              onOpenWorkspace={() => {
                setNavSection('triage');
                setActiveTab('scorecard');
              }}
            />
          )}

          {/* Dedicated Support & Escalation Center (PDF Page 3) */}
          {navSection === 'support' && (
            <SupportCenter
              isAdmin={user?.role === 'ADMIN'}
              clients={clients}
              onOpenPolicyEvidence={() => setShowEvidenceDrawer(true)}
            />
          )}

          {/* Dedicated Rule Evaluation Analytics Page (PDF Page 4) */}
          {navSection === 'rule_eval' && (
            <RuleEvaluationPage clients={clients} initialAnalytics={analytics} />
          )}

          {/* Dedicated Underwriter Profile & Activity Page (PDF Page 5) */}
          {navSection === 'profile' && (
            <UnderwriterProfilePage user={user} initialAnalytics={analytics} />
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

          {/* Dedicated Wallet Placeholder View */}
          {navSection === 'wallet' && (
            <div className="bg-[#121216] border border-[#232329] rounded-xl p-6 space-y-5">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#2A1517] border border-[#4A2024] flex items-center justify-center">
                    <Wallet className="w-5 h-5 text-[#E84C3D]" />
                  </div>
                  <div>
                    <h2 className="text-base font-display font-bold text-[#F4F4F5]">Commission Wallet</h2>
                    <p className="text-xs text-[#71717A]">
                      Static commission &amp; milestone placeholder — live payout settlement will connect later.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setNavSection('triage')}
                  className="px-3 py-1.5 rounded-lg bg-[#16161B] border border-[#2A2A32] hover:bg-[#1E1E25] text-xs font-display font-medium text-[#E4E4E7]"
                >
                  Back to Risk Triage
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-[#141418] border border-[#26262C]">
                  <div className="text-[11px] font-display font-medium uppercase tracking-wider text-[#71717A]">
                    Wallet Balance
                  </div>
                  <div className="text-2xl font-display font-bold tabular-nums text-[#F4F4F5] mt-1">₹0</div>
                </div>
                <div className="p-4 rounded-xl bg-[#141418] border border-[#26262C]">
                  <div className="text-[11px] font-display font-medium uppercase tracking-wider text-[#71717A]">
                    Earned Total
                  </div>
                  <div className="text-2xl font-display font-bold tabular-nums text-[#22C55E] mt-1">₹0</div>
                </div>
                <div className="p-4 rounded-xl bg-[#141418] border border-[#26262C]">
                  <div className="text-[11px] font-display font-medium uppercase tracking-wider text-[#71717A]">
                    Bonus Rewards
                  </div>
                  <div className="text-2xl font-display font-bold tabular-nums text-[#F5A623] mt-1">+₹0</div>
                </div>
              </div>
            </div>
          )}

          {/* Dedicated Portfolio Overview View */}
          {navSection === 'portfolio' && (
            <div className="bg-[#121216] border border-[#232329] rounded-xl p-6 space-y-5">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#F5A623]/10 border border-[#F5A623]/30 flex items-center justify-center">
                    <Trophy className="w-5 h-5 text-[#F5A623]" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-[#F4F4F5]">Underwriting Portfolio Summary</h2>
                    <p className="text-xs text-[#71717A]">
                      {clients.length} isolated commercial MSME workspaces scoped to {user?.full_name}.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setNavSection('triage')}
                  className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] text-xs font-semibold text-white"
                >
                  Open Active Triage
                </button>
              </div>

              {filteredClients.length === 0 ? (
                <div className="bg-[#141418] border border-[#232329] rounded-xl p-10 text-center text-xs text-[#71717A]">
                  No clients match your search or filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {filteredClients.map((c) => (
                    <div
                      key={c.id}
                      onClick={() => {
                        setSelectedId(c.id);
                        setNavSection('triage');
                      }}
                      className={`p-4 rounded-xl border cursor-pointer transition ${
                        c.id === selectedId
                          ? 'bg-[#1B1B21] border-[#E84C3D]/60'
                          : 'bg-[#141418] border-[#26262C] hover:border-[#3A3A44]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-bold text-[#F4F4F5]">{c.display_name}</div>
                        {c.latest_risk_tier && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                              TIER_PILL[c.latest_risk_tier] || 'bg-[#18181D] text-[#A1A1AA] border-[#2A2A32]'
                            }`}
                          >
                            {c.latest_risk_tier}
                          </span>
                        )}
                      </div>
                      <div className="mt-3 flex items-center justify-between text-[11px] font-mono text-[#71717A]">
                        <span>{c.completed_steps}/4 steps</span>
                        <span>{c.latest_irdai_product || 'Pending IRDAI'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Main Risk Triage Workspace */}
          {navSection === 'triage' && (
            <>
              {/* Compact High-Density Risk Triage Board (PDF Page 2) */}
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
                  onSelectClient={(id) => setSelectedId(id)}
                  onRunAssessment={() => void handleRunAssessment()}
                  onOpenImportJson={() => setShowJsonImport(true)}
                  onOpenNewClient={() => setShowNewModal(true)}
                  onOpenTab={(nextTab) => setActiveTab(nextTab)}
                  onToggleEvidence={() => setShowEvidenceSplit((s) => !s)}
                  onHighlightClause={(cid) => setHighlightedClauseId(cid)}
                />
              )}

              {/* 3B. Hero Progress / Milestone Track Card */}
              <div className="bg-[#141418] border border-[#26262C] rounded-xl p-5 space-y-4 print:hidden">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2">
                      <Zap className="w-4 h-4 text-[#E84C3D]" />
                      <span className="text-sm font-display font-bold text-[#F4F4F5]">
                        Onboarding Progress
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#2A1517] border border-[#4A2024] font-display text-xs font-semibold tabular-nums text-[#FF6B6B]">
                        {completedSteps}/4 steps
                      </span>
                    </div>
                    <p className="text-xs text-[#71717A] mt-1 pl-6">
                      {skippedSteps} step{skippedSteps === 1 ? '' : 's'} skipped · Last run{' '}
                      <span className="font-mono text-[#A1A1AA]">{lastRunLatencyText}</span>
                    </p>
                  </div>

                  <div className="bg-[#1C1C22] border border-[#2C2C34] rounded-full px-3 py-1 flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-[#E84C3D]" />
                    <span className="text-xs font-display font-bold text-[#F4F4F5]">1x</span>
                  </div>
                </div>

                {/* Horizontal Road-Style Progress Bar with Polished Milestone Flag Pills */}
                <div className="pt-9 pb-1">
                  <div className="relative">
                    {/* 3 Milestone Flag Pills at 25%, 50%, 75% */}
                    {[25, 50, 75].map((pct, idx) => {
                      const reached = completedSteps >= idx + 1;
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
                          completedSteps >= 4
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-[#22C55E] shadow-sm'
                            : 'bg-[#16161B] border-[#2A2A32] text-[#71717A]'
                        }`}
                      >
                        <Flag
                          className={`w-3 h-3 ${
                            completedSteps >= 4 ? 'text-[#22C55E] fill-[#22C55E]/30' : 'text-[#71717A]'
                          }`}
                        />
                      </div>
                      <span
                        className={`w-px h-2 mt-0.5 mr-3 ${
                          completedSteps >= 4 ? 'bg-[#22C55E]/60' : 'bg-[#2A2A32]'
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
                      <span>0</span>
                      <span>Step 1</span>
                      <span>Step 2</span>
                      <span>Step 3</span>
                      <span>Step 4</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 3C. Segmented Pill Tab Switcher */}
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
                            await loadClientDetail(clientDetail.id);
                            await refreshClients(clientDetail.id);
                          }}
                        />
                      )}

                      {activeTab === 'inspector' && (
                        <LiveJsonInspector
                          client={clientDetail}
                          onUpdatedAndReassessed={async () => {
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
                setNavSection('portfolio');
                setShowSlaPopover(false);
              }}
              className="w-full py-1.5 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-[#F4F4F5] font-semibold transition"
            >
              Open Portfolio View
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
    </div>
  );
}
