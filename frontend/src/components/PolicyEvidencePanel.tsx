import { useState } from 'react';
import { BookOpen, FileSearch } from 'lucide-react';
import type { ClientDocumentSnippet, RetrievedClauseEvidence } from '../types/omniRisk';

interface PolicyEvidencePanelProps {
  clauses: RetrievedClauseEvidence[];
  clientSnippets: ClientDocumentSnippet[];
}

export function PolicyEvidencePanel({ clauses, clientSnippets }: PolicyEvidencePanelProps) {
  const [tab, setTab] = useState<'rules' | 'client'>('rules');

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col h-full">
      <div className="p-4 border-b border-slate-200">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">Retrieved Policy Evidence Panel</h3>
          </div>
          <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
            Verbatim ChromaDB
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`py-1.5 px-2 rounded-md text-xs font-semibold transition ${
              tab === 'rules' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Rulebook Clauses ({clauses.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('client')}
            className={`py-1.5 px-2 rounded-md text-xs font-semibold transition ${
              tab === 'client' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Client PDF Snippets ({clientSnippets.length})
          </button>
        </div>
      </div>

      <div className="p-4 space-y-3 overflow-y-auto max-h-[760px]">
        {tab === 'rules' ? (
          clauses.length === 0 ? (
            <p className="text-xs text-slate-500">Run an assessment to inspect retrieved Indian underwriting clauses.</p>
          ) : (
            clauses.map((clause) => (
              <div key={clause.clause_id} className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-mono text-xs font-bold text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded">
                    {clause.clause_id}
                  </span>
                  <span className="text-[11px] font-medium text-slate-600">
                    {clause.category} • {clause.irdai_product_tier}
                  </span>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 leading-relaxed">
                  {clause.excerpt}
                </pre>
                <div className="text-[10px] text-slate-400 font-mono">
                  Source: {clause.source_document} {clause.effective_date ? `• Effective ${clause.effective_date}` : ''}
                </div>
              </div>
            ))
          )
        ) : clientSnippets.length === 0 ? (
          <div className="text-xs text-slate-500 flex items-center gap-2 p-2">
            <FileSearch className="w-4 h-4 text-slate-400" />
            No uploaded PDF snippets retrieved for this client (manual or skipped onboarding).
          </div>
        ) : (
          clientSnippets.map((snip, idx) => (
            <div key={idx} className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-800">Step {snip.step_number}</span>
                <span className="font-mono text-slate-500">{snip.source_document}</span>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 leading-relaxed">
                {snip.excerpt}
              </pre>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
