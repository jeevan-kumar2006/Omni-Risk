import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Compass,
  Download,
  FileCheck2,
  LifeBuoy,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { GuidelineClause } from '../types/omniRisk';
import {
  PRIORITY_TIER_META,
  REGULATORY_BASIS_LABEL,
  REGULATORY_BASIS_TOOLTIP,
} from '../utils/priorityTiers';

function inferClausePriority(clause: GuidelineClause) {
  const txt = `${clause.title} ${clause.document}`.toLowerCase();
  if (
    txt.includes('mandatory decline') ||
    txt.includes('automatic decline') ||
    txt.includes('unacceptable') ||
    txt.includes('decline')
  ) {
    return PRIORITY_TIER_META.P1;
  }
  if (
    txt.includes('loading') ||
    txt.includes('conditional') ||
    txt.includes('expired') ||
    txt.includes('underinsurance') ||
    txt.includes('skipped')
  ) {
    return PRIORITY_TIER_META.P2;
  }
  return PRIORITY_TIER_META.P3;
}

const GUIDE_STEPS = [
  {
    step: '01',
    title: 'Select or Onboard a Client & Upload 4-Step PDFs (or Import JSON)',
    icon: FileCheck2,
    color: 'text-[#3B82F6]',
    points: [
      'Pick any seeded MSME client from the left sidebar Clients list, or click "+ New" inside the Clients header to create a fresh workspace.',
      'Open "4-Step Docs & Skip" to upload Indian PDF packets across Step 1 (GSTIN & CE Valuation), Step 2 (Structural OC & Roof), Step 3 (State Fire NOC & CEA), and Step 4 (3-Year Claims Ledger), or click "Import JSON" in the client header for instant normalized ingestion.',
      'Missing documents can be explicitly marked SKIPPED — Omni-Risk never assumes missing evidence is compliant.',
    ],
  },
  {
    step: '02',
    title: 'Run the Dual-Namespace Hybrid RAG Risk Assessment',
    icon: Play,
    color: 'text-[#E84C3D]',
    points: [
      'Click the coral "Run Assessment" button in the client header. The deterministic underwriting engine evaluates all 19 Indian clauses against the active Policy Version first.',
      'Hybrid BM25 + Dense vector retrieval pulls verbatim regulatory rules from `global_indian_pc_rules` and tenant-isolated snippets from `client_documents`.',
      'Structured LLM synthesis (`nvidia/nemotron-3.5-lightning-30b-a3b` via NVIDIA NIM, with optional explicit fallback via `NVIDIA_FALLBACK_MODELS`) generates the executive summary under <20s SLA without overriding deterministic risk tiers or deductibles.',
    ],
  },
  {
    step: '03',
    title: 'Understand P1 / P2 / P3 Priority Tiers & Critical Breaches',
    icon: ShieldCheck,
    color: 'text-[#F5A623]',
    points: [
      'P3 · Advisory (Emerald): Clean approvals or minor observations — highest approval priority without blocking quotation.',
      'P2 · Conditional (Amber): Fixable gaps such as expiring State Fire NOCs, aging non-RCC roofs, or moderate underinsurance — conditionally bindable with persisted Binding Conditions.',
      'P1 · Knockout (Rose/Coral): Catastrophic or mandatory decline triggers (e.g., Group J hazardous chemical storage in High STFI floodplain without sprinklers). Inspect full portfolio breaches under Audit Reports → Critical Breaches.',
    ],
  },
  {
    step: '04',
    title: 'Track Binding Conditions & Raise Support Escalations',
    icon: LifeBuoy,
    color: 'text-[#22C55E]',
    points: [
      'Navigate to Audit Reports → Binding Conditions to transition pre-binding warranties through `OPEN → EVIDENCE_SUBMITTED → VERIFIED / WAIVED` with documented evidence notes or audit waiver reasons.',
      'Need a P2 conditional exception or roof-age override reviewed by an Admin? Open Support in the left sidebar and click "+ New ticket" linked to the client and Clause ID.',
    ],
  },
  {
    step: '05',
    title: 'Export Dual PDF / JSON Reference Reports',
    icon: Download,
    color: 'text-[#3B82F6]',
    points: [
      'Use the "Export Report" menu on the client toolbar to download either a structured JSON risk brief or a formatted A4 PDF Underwriting Report.',
      'Every exported PDF includes the Verdict Summary, INR Deductible, Breaches, Binding Conditions, Policy Clauses, and the mandatory computer-generated reference report disclaimer.',
    ],
  },
  {
    step: '06',
    title: 'Submit Reviewed Files to Admin Queue',
    icon: Send,
    color: 'text-[#E84C3D]',
    points: [
      'Once all 4 steps are completed/skipped (100% on the top Onboarding Progress bar) and at least one assessment is run, click "Submit to Admin".',
      'Select your recommendation (`Recommend Approve`, `Conditional Approval`, `Flag for Admin Review`, or `Recommend Decline`) with remarks. Your "Files Submitted" counter and Profile/Wallet verified counters update immediately.',
    ],
  },
];

export function GuidelinesPage() {
  const [activeSubTab, setActiveSubTab] = useState<'manual' | 'guide'>('manual');
  const [clauses, setClauses] = useState<GuidelineClause[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');

  const loadClauses = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await apiClient.listUnderwriterGuidelines();
      setClauses(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load underwriting manual');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadClauses();
  }, []);

  const categories = useMemo(() => {
    const uniq = Array.from(new Set(clauses.map((c) => c.category).filter(Boolean)));
    return ['ALL', ...uniq];
  }, [clauses]);

  const filteredClauses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clauses.filter((c) => {
      const matchesCat = categoryFilter === 'ALL' || c.category === categoryFilter;
      const matchesSearch =
        !q ||
        c.clause_id.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.document.toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [clauses, search, categoryFilter]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-widest text-[#71717A]">
            KNOWLEDGE BASE &amp; MANUAL
          </div>
          <h1 className="text-2xl font-display font-bold text-[#F4F4F5] tracking-tight mt-0.5">
            Guidelines &amp; Underwriter Guide
          </h1>
          <p className="text-sm text-[#A1A1AA] mt-1 max-w-2xl">
            Authoritative Indian Commercial P&amp;C Underwriting Manual ({clauses.length || 19} active
            clauses) and step-by-step Omni-Risk operational handbook.
          </p>
        </div>

        <span
          title={REGULATORY_BASIS_TOOLTIP}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141418] border border-[#232329] text-[11px] font-mono text-[#A1A1AA]"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-[#22C55E]" />
          {REGULATORY_BASIS_LABEL}
        </span>
      </div>

      {/* Two Polished Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="bg-[#141418] border border-[#26262C] p-1 rounded-xl inline-flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setActiveSubTab('manual')}
            className={`px-4 py-2 rounded-lg text-xs font-display font-semibold flex items-center gap-2 transition ${
              activeSubTab === 'manual'
                ? 'bg-[#09090B] text-[#F4F4F5] border border-[#2F2F38] shadow-sm'
                : 'text-[#8E8E98] hover:text-[#F4F4F5]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-[#E84C3D]" />
            Indian Commercial P&amp;C Underwriting Manual ({clauses.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('guide')}
            className={`px-4 py-2 rounded-lg text-xs font-display font-semibold flex items-center gap-2 transition ${
              activeSubTab === 'guide'
                ? 'bg-[#09090B] text-[#F4F4F5] border border-[#2F2F38] shadow-sm'
                : 'text-[#8E8E98] hover:text-[#F4F4F5]'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-[#3B82F6]" />
            How to Use Omni-Risk (Underwriter User Guide)
          </button>
        </div>

        {activeSubTab === 'manual' && (
          <button
            type="button"
            onClick={() => void loadClauses()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-xs text-[#A1A1AA] hover:text-[#F4F4F5] transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        )}
      </div>

      {/* Tab 1: Searchable 19-Clause Underwriting Manual */}
      {activeSubTab === 'manual' && (
        <div className="space-y-4">
          <div className="bg-[#141418] border border-[#232329] rounded-xl p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-2.5 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by clause ID (CL-4.2), NBC group, BIS zone, CEA audit, or keyword..."
                className="w-full bg-[#0B0B0D] border border-[#2A2A32] focus:border-[#E84C3D] focus:outline-none rounded-lg pl-8 pr-3 py-2 text-xs text-[#F4F4F5]"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0B0B0D] border border-[#2A2A32] text-xs text-[#F4F4F5] focus:border-[#E84C3D] focus:outline-none"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'ALL' ? `All Categories (${clauses.length})` : cat}
                </option>
              ))}
            </select>
          </div>

          {errorMsg && (
            <div className="bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B] rounded-xl px-4 py-3 text-xs">
              {errorMsg}
            </div>
          )}

          {loading ? (
            <div className="bg-[#141418] border border-[#232329] rounded-xl p-8 text-center text-xs text-[#71717A]">
              Loading Indian Commercial P&amp;C Underwriting Manual...
            </div>
          ) : filteredClauses.length === 0 ? (
            <div className="bg-[#141418] border border-[#232329] rounded-xl p-8 text-center text-xs text-[#71717A]">
              No manual clauses match your search or category filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {filteredClauses.map((clause) => {
                const prio = inferClausePriority(clause);
                return (
                  <div
                    key={clause.id}
                    className="bg-[#141418] border border-[#232329] hover:border-[#3A3A44] rounded-xl p-5 space-y-3 transition"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B]">
                          {clause.clause_id}
                        </span>
                        <h3 className="text-sm font-display font-bold text-[#F4F4F5]">
                          {clause.title}
                        </h3>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded border ${prio.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${prio.dotClass}`} />
                          {prio.label}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#1C1C22] border border-[#2A2A32] text-[#D4D4D8]">
                          {clause.irdai_product_tier}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#111114] border border-[#232329] text-[#A1A1AA]">
                          {clause.category}
                        </span>
                      </div>
                    </div>

                    <div className="bg-[#0B0B0D] border border-[#232329] rounded-lg p-3.5 text-xs text-[#D4D4D8] whitespace-pre-wrap leading-relaxed font-sans">
                      {clause.document}
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-mono text-[#71717A] flex-wrap gap-2">
                      <span>Source: {clause.source_document}</span>
                      <span>Effective: {clause.effective_date}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Underwriter Operational Guide */}
      {activeSubTab === 'guide' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {GUIDE_STEPS.map((g) => {
            const Icon = g.icon;
            return (
              <div
                key={g.step}
                className="bg-[#141418] border border-[#232329] rounded-xl p-5 space-y-3"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-[#111114] border border-[#2A2A32] flex items-center justify-center shrink-0">
                    <Icon className={`w-4 h-4 ${g.color}`} />
                  </div>
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-widest text-[#71717A]">
                      STEP {g.step}
                    </div>
                    <h3 className="text-sm font-display font-bold text-[#F4F4F5]">{g.title}</h3>
                  </div>
                </div>

                <ul className="space-y-2 pt-1">
                  {g.points.map((pt, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-[#A1A1AA] leading-relaxed">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E] shrink-0 mt-0.5" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
