import { AlertTriangle, ArrowRight, CheckCircle2, Clock, RotateCcw } from 'lucide-react';
import type { UnderwriterSubmission } from '../types/omniRisk';

interface ReworkQueuePageProps {
  items: UnderwriterSubmission[];
  onOpenClient: (clientId: string) => void;
}

const TIER_STYLES: Record<string, string> = {
  Low: 'bg-emerald-500/15 text-[#22C55E] border-emerald-500/30',
  Moderate: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30',
  High: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
  Decline: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
};

export function ReworkQueuePage({ items, onOpenClient }: ReworkQueuePageProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-widest text-[#F5A623]">
            ACTION REQUIRED
          </div>
          <h1 className="text-2xl font-display font-bold text-[#F4F4F5] tracking-tight mt-0.5">
            Rework Queue
          </h1>
          <p className="text-sm text-[#A1A1AA] mt-1">
            Client files returned by Admin for recheck. Review the Admin remarks below, fix the flagged items, re-run the risk assessment, and resubmit.
          </p>
        </div>

        <div
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-mono font-bold ${
            items.length > 0
              ? 'bg-[#2A1517] border-[#E84C3D]/50 text-[#FF6B6B]'
              : 'bg-emerald-500/10 border-emerald-500/30 text-[#22C55E]'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {items.length} file{items.length === 1 ? '' : 's'} pending rework
        </div>
      </div>

      {items.length === 0 ? (
        <div className="bg-[#141418] border border-[#232329] rounded-xl p-10 text-center space-y-2.5">
          <div className="w-11 h-11 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-5 h-5 text-[#22C55E]" />
          </div>
          <div className="text-sm font-display font-semibold text-[#F4F4F5]">
            Zero files returned for rework
          </div>
          <p className="text-xs text-[#71717A] max-w-md mx-auto">
            All your submitted files are either pending initial review or already approved by Admin.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {items.map((item) => {
            const tierCls =
              (item.overall_risk_tier && TIER_STYLES[item.overall_risk_tier]) ||
              'bg-[#1C1C22] text-[#A1A1AA] border-[#2A2A32]';
            const returnTs = item.reviewed_at || item.submitted_at;

            return (
              <div
                key={item.id}
                className="bg-[#141418] border border-[#3A2422] hover:border-[#E84C3D]/60 rounded-xl p-5 space-y-3.5 transition"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.file_id && (
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B]">
                          #{item.file_id}
                        </span>
                      )}
                      <h2 className="text-base font-display font-bold text-[#F4F4F5] truncate">
                        {item.client_name}
                      </h2>
                      {item.overall_risk_tier && (
                        <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${tierCls}`}>
                          {item.overall_risk_tier}
                          {item.recommended_irdai_product ? ` · ${item.recommended_irdai_product}` : ''}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#71717A] font-mono">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        Returned {new Date(returnTs).toLocaleString()}
                      </span>
                      {item.reviewed_by && (
                        <>
                          <span>·</span>
                          <span>by {item.reviewed_by}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenClient(item.client_id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E84C3D] hover:bg-[#FF5A4E] text-white text-xs font-semibold transition coral-glow shrink-0"
                  >
                    <span>Open &amp; Fix File</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Highlighted Amber/Coral Admin Recheck Remarks Callout */}
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#F5A623] shrink-0 mt-0.5" />
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#F5A623]">
                      Admin Recheck Remarks
                    </div>
                    <p className="text-xs text-[#F4F4F5] leading-relaxed">
                      {item.admin_notes?.trim() ||
                        'Returned by Admin for verification. Review onboarding documents and risk scorecard before resubmitting.'}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
