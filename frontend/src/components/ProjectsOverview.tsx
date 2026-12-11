import { ArrowRight, Folder, ShieldCheck } from 'lucide-react';
import type { AnalyticsSummary, ClientSummary } from '../types/omniRisk';

interface ProjectsOverviewProps {
  clients: ClientSummary[];
  analytics: AnalyticsSummary | null;
  onOpenWorkspace: () => void;
}

export function ProjectsOverview({
  clients,
  analytics,
  onOpenWorkspace,
}: ProjectsOverviewProps) {
  const totalCount = analytics?.total_clients ?? clients.length;
  const assessedCount =
    analytics?.assessed_clients ?? clients.filter((c) => Boolean(c.latest_risk_tier)).length;
  const pendingCount = analytics?.pending_clients ?? Math.max(0, totalCount - assessedCount);
  const activeRules = analytics?.active_rules_count ?? 19;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-display font-bold text-[#F4F4F5] tracking-tight">
          Projects
        </h1>
        <p className="text-sm text-[#A1A1AA] mt-1">
          All commercial underwriting workspaces and portfolios you manage. Your default workspace
          opens automatically.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div
          onClick={onOpenWorkspace}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenWorkspace();
            }
          }}
          className="group bg-[#141418] border border-[#3A2422] hover:border-[#E84C3D]/70 rounded-xl p-5 max-w-md cursor-pointer transition-all duration-150 flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Folder className="w-4 h-4 text-[#A1A1AA] group-hover:text-[#E84C3D] transition shrink-0" />
                <h2 className="text-sm font-display font-semibold text-[#F4F4F5] truncate">
                  India Commercial P&amp;C Underwriting
                </h2>
              </div>
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B] shrink-0">
                DEFAULT
              </span>
            </div>

            <p className="text-xs text-[#A1A1AA] leading-relaxed">
              IRDAI BSUS / BLUS / SFSP / IAR pre-underwriting &amp; RAG risk triage
            </p>

            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[#22C55E]">
                <ShieldCheck className="w-3 h-3" />
                Active
              </span>
            </div>
          </div>

          <div className="space-y-3 pt-1">
            <div className="text-xs text-[#A1A1AA] font-mono">
              <span className="text-[#F4F4F5] font-semibold">{pendingCount}</span> clients to
              assess · <span className="text-[#F4F4F5] font-semibold">{totalCount}</span> total
              clients · <span className="text-[#F4F4F5] font-semibold">{activeRules}</span> active
              clauses
            </div>

            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F4F4F5] group-hover:text-[#FF6B6B] transition">
              <span>Open</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
