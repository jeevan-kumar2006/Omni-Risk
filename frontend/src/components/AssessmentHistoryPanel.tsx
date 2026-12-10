import { useEffect, useState } from 'react';
import { ArrowRight, GitCompare, History } from 'lucide-react';
import { apiClient } from '../api/client';
import type { AssessmentComparison, AssessmentHistoryItem, IndianRiskBrief } from '../types/omniRisk';

interface AssessmentHistoryPanelProps {
  clientId: string;
  onLoadBrief: (brief: IndianRiskBrief) => void;
  autoCompareLatest?: boolean;
}

export function AssessmentHistoryPanel({
  clientId,
  onLoadBrief,
  autoCompareLatest = false,
}: AssessmentHistoryPanelProps) {
  const [history, setHistory] = useState<AssessmentHistoryItem[]>([]);
  const [baselineId, setBaselineId] = useState<string>('');
  const [candidateId, setCandidateId] = useState<string>('');
  const [comparison, setComparison] = useState<AssessmentComparison | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setComparison(null);
    setErrorMsg(null);
    apiClient
      .listAssessments(clientId)
      .then((rows) => {
        setHistory(rows);
        if (rows.length >= 2) {
          const cand = rows[0].id;
          const base = rows[1].id;
          setCandidateId(cand);
          setBaselineId(base);
          if (autoCompareLatest) {
            apiClient
              .compareAssessments(clientId, base, cand)
              .then(setComparison)
              .catch(() => {
                // ignore auto-compare error; user can click Compare manually
              });
          }
        } else if (rows.length === 1) {
          setCandidateId(rows[0].id);
          setBaselineId(rows[0].id);
        }
      })
      .catch((err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to load assessment history'))
      .finally(() => setLoading(false));
  }, [clientId, autoCompareLatest]);

  const handleCompare = async () => {
    if (!baselineId || !candidateId) return;
    setErrorMsg(null);
    try {
      const diff = await apiClient.compareAssessments(clientId, baselineId, candidateId);
      setComparison(diff);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Comparison failed');
    }
  };

  if (loading) {
    return (
      <div className="bg-[#121216] rounded-xl border border-[#232329] p-6 text-xs text-[#71717A] font-mono">
        Loading assessment history...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      <div className="bg-[#121216] rounded-xl border border-[#232329] p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#E84C3D]" />
            <h3 className="text-sm font-bold text-[#F4F4F5]">
              Versioned Assessment History ({history.length})
            </h3>
          </div>

          {history.length >= 2 && (
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <select
                value={baselineId}
                onChange={(e) => setBaselineId(e.target.value)}
                className="px-2.5 py-1.5 border border-[#2A2A32] rounded-lg bg-[#16161B] text-[#F4F4F5] font-mono text-xs outline-none focus:border-[#E84C3D]"
              >
                {history.map((h) => (
                  <option key={h.id} value={h.id}>
                    v{h.version_number} ({h.overall_risk_tier})
                  </option>
                ))}
              </select>
              <ArrowRight className="w-3.5 h-3.5 text-[#71717A]" />
              <select
                value={candidateId}
                onChange={(e) => setCandidateId(e.target.value)}
                className="px-2.5 py-1.5 border border-[#2A2A32] rounded-lg bg-[#16161B] text-[#F4F4F5] font-mono text-xs outline-none focus:border-[#E84C3D]"
              >
                {history.map((h) => (
                  <option key={h.id} value={h.id}>
                    v{h.version_number} ({h.overall_risk_tier})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleCompare()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] hover:brightness-110 text-white font-semibold transition"
              >
                <GitCompare className="w-3.5 h-3.5" /> Compare Versions
              </button>
            </div>
          )}
        </div>

        {history.length === 0 ? (
          <p className="text-xs text-[#71717A]">No persisted assessments yet. Run Risk Assessment first.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#232329]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#141418] text-[#71717A] font-mono text-[11px] uppercase tracking-wider border-b border-[#232329]">
                <tr>
                  <th className="px-3.5 py-2.5">Version</th>
                  <th className="px-3.5 py-2.5">Risk Tier</th>
                  <th className="px-3.5 py-2.5">Product</th>
                  <th className="px-3.5 py-2.5">Policy Version</th>
                  <th className="px-3.5 py-2.5">Model</th>
                  <th className="px-3.5 py-2.5">Latency</th>
                  <th className="px-3.5 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#232329]">
                {history.map((row) => (
                  <tr key={row.id} className="hover:bg-[#18181D] transition">
                    <td className="px-3.5 py-2.5 font-mono font-bold text-[#F4F4F5]">v{row.version_number}</td>
                    <td className="px-3.5 py-2.5 font-semibold text-[#F4F4F5]">{row.overall_risk_tier}</td>
                    <td className="px-3.5 py-2.5 font-mono text-[#A1A1AA]">{row.recommended_irdai_product}</td>
                    <td className="px-3.5 py-2.5 font-mono text-[#A1A1AA]">{row.policy_version || '—'}</td>
                    <td className="px-3.5 py-2.5 text-[#A1A1AA] font-mono">{row.model_used || '—'}</td>
                    <td className="px-3.5 py-2.5 font-mono text-[#22C55E]">
                      {(row.execution_time_ms / 1000).toFixed(2)}s
                    </td>
                    <td className="px-3.5 py-2.5">
                      <button
                        type="button"
                        onClick={() => onLoadBrief(row.brief_json)}
                        className="text-[#FF6B6B] hover:text-[#FF857A] font-semibold transition"
                      >
                        View Brief
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {comparison && (
        <div className="bg-[#121216] rounded-xl border border-[#26262C] p-5 space-y-3">
          <h4 className="text-sm font-bold text-[#F4F4F5] flex items-center gap-2">
            <GitCompare className="w-4 h-4 text-[#E84C3D]" />
            Side-by-Side Comparison: v{comparison.baseline.version_number} vs v{comparison.candidate.version_number}
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-lg bg-[#141418] border border-[#26262C]">
              <div className="font-mono font-semibold text-[#71717A]">
                Baseline v{comparison.baseline.version_number}
              </div>
              <div className="text-sm font-bold text-[#F4F4F5] mt-1">
                {comparison.baseline.overall_risk_tier} • {comparison.baseline.recommended_irdai_product}
              </div>
              <div className="text-[#A1A1AA] font-mono mt-0.5">
                Policy: {comparison.baseline.policy_version || '—'}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-[#2A1517]/40 border border-[#E84C3D]/40">
              <div className="font-mono font-semibold text-[#FF6B6B]">
                Candidate v{comparison.candidate.version_number}
              </div>
              <div className="text-sm font-bold text-[#F4F4F5] mt-1">
                {comparison.candidate.overall_risk_tier} • {comparison.candidate.recommended_irdai_product}
              </div>
              <div className="text-[#FF6B6B] font-mono mt-0.5">
                Policy: {comparison.candidate.policy_version || '—'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <span className="px-2.5 py-1 rounded bg-[#16161B] border border-[#2A2A32] text-[#A1A1AA]">
              Added Breaches:{' '}
              <strong className="text-[#F4F4F5]">
                {comparison.added_breaches.length > 0 ? comparison.added_breaches.join(', ') : 'None'}
              </strong>
            </span>
            <span className="px-2.5 py-1 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
              Resolved Breaches:{' '}
              <strong>
                {comparison.resolved_breaches.length > 0 ? comparison.resolved_breaches.join(', ') : 'None'}
              </strong>
            </span>
          </div>

          {comparison.rule_diffs.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[#A1A1AA]">Rule Evaluation Status Changes:</div>
              {comparison.rule_diffs.map((d) => (
                <div
                  key={d.rule_id}
                  className="text-xs flex items-center justify-between p-2.5 rounded-lg bg-[#141418] border border-[#26262C]"
                >
                  <span className="font-mono font-semibold text-[#F4F4F5]">
                    {d.rule_id} ({d.clause_id || '—'})
                  </span>
                  <span className="font-mono text-[#A1A1AA]">
                    {d.baseline_status || 'NONE'} → <strong className="text-[#F4F4F5]">{d.candidate_status || 'NONE'}</strong>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
