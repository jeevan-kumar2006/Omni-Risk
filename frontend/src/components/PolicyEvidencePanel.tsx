import { useEffect, useState } from 'react';
import { BookOpen, FileSearch } from 'lucide-react';
import type { ClientDocumentSnippet, RetrievedClauseEvidence } from '../types/omniRisk';

interface PolicyEvidencePanelProps {
  clauses: RetrievedClauseEvidence[];
  clientSnippets: ClientDocumentSnippet[];
  highlightedClauseId?: string | null;
}

export function PolicyEvidencePanel({
  clauses,
  clientSnippets,
  highlightedClauseId,
}: PolicyEvidencePanelProps) {
  const [tab, setTab] = useState<'rules' | 'client'>('rules');

  useEffect(() => {
    if (highlightedClauseId) {
      setTab('rules');
      const el = document.getElementById(`clause-card-${highlightedClauseId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }, [highlightedClauseId]);

  return (
    <div className="bg-[#121216] rounded-xl border border-[#232329] flex flex-col h-full">
      <div className="p-4 border-b border-[#232329]">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#E84C3D]" />
            <h3 className="text-sm font-bold text-[#F4F4F5]">Policy Evidence Panel</h3>
          </div>
          <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded bg-[#18181D] text-[#A1A1AA] border border-[#2A2A32]">
            Hybrid BM25 + Dense
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1 bg-[#141418] border border-[#26262C] p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`py-1.5 px-2 rounded-md text-xs font-semibold transition ${
              tab === 'rules'
                ? 'bg-[#09090B] text-[#F4F4F5] border border-[#2F2F38] shadow-sm'
                : 'text-[#8E8E98] hover:text-[#F4F4F5]'
            }`}
          >
            Rulebook Clauses ({clauses.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('client')}
            className={`py-1.5 px-2 rounded-md text-xs font-semibold transition ${
              tab === 'client'
                ? 'bg-[#09090B] text-[#F4F4F5] border border-[#2F2F38] shadow-sm'
                : 'text-[#8E8E98] hover:text-[#F4F4F5]'
            }`}
          >
            Client PDF Snippets ({clientSnippets.length})
          </button>
        </div>
      </div>

      <div className="p-4 space-y-3 overflow-y-auto max-h-[820px]">
        {tab === 'rules' ? (
          clauses.length === 0 ? (
            <p className="text-xs text-[#71717A] py-4 text-center">
              Run an assessment to inspect retrieved Indian underwriting clauses.
            </p>
          ) : (
            clauses.map((clause) => {
              const isHighlighted = highlightedClauseId === clause.clause_id;
              return (
                <div
                  key={clause.clause_id}
                  id={`clause-card-${clause.clause_id}`}
                  className={`p-3 rounded-xl border space-y-2 transition ${
                    isHighlighted
                      ? 'border-[#E84C3D] bg-[#2A1517]/50 ring-1 ring-[#E84C3D]/50'
                      : 'border-[#26262C] bg-[#141418]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold text-[#FF6B6B] bg-[#2A1517] border border-[#4A2024] px-2 py-0.5 rounded">
                      {clause.clause_id}
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#A1A1AA]">
                      <span>{clause.category} • {clause.irdai_product_tier}</span>
                      {clause.retrieval_score !== null && clause.retrieval_score !== undefined && (
                        <span className="px-1.5 py-0.5 rounded bg-[#18181D] border border-[#2A2A32] text-[#A1A1AA] font-mono text-[10px]">
                          score {clause.retrieval_score.toFixed(2)}
                        </span>
                      )}
                    </div>
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-xs text-[#D4D4D8] leading-relaxed">
                    {clause.excerpt}
                  </pre>
                  <div className="text-[10px] text-[#71717A] font-mono">
                    Source: {clause.source_document}
                    {clause.effective_date ? ` • Effective ${clause.effective_date}` : ''}
                    {clause.policy_version ? ` • Policy ${clause.policy_version}` : ''}
                  </div>
                </div>
              );
            })
          )
        ) : clientSnippets.length === 0 ? (
          <div className="text-xs text-[#71717A] flex items-center gap-2 p-3 rounded-xl bg-[#141418] border border-[#26262C]">
            <FileSearch className="w-4 h-4 text-[#71717A] shrink-0" />
            No uploaded PDF snippets retrieved for this client (manual or skipped onboarding).
          </div>
        ) : (
          clientSnippets.map((snip, idx) => (
            <div key={idx} className="p-3 rounded-xl border border-[#26262C] bg-[#141418] space-y-1.5">
              <div className="flex items-center justify-between text-[11px] flex-wrap gap-1">
                <span className="font-semibold text-[#F4F4F5]">
                  Step {snip.step_number}
                  {snip.page_number ? ` • Page ${snip.page_number}` : ''}
                </span>
                <span className="font-mono text-[#71717A]">
                  {snip.source_document}
                  {snip.retrieval_score !== null && snip.retrieval_score !== undefined
                    ? ` (${snip.retrieval_score.toFixed(2)})`
                    : ''}
                </span>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-xs text-[#D4D4D8] leading-relaxed">
                {snip.excerpt}
              </pre>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
