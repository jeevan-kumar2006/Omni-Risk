import { useEffect, useState } from 'react';
import { ArrowRight, GitCompare, History } from 'lucide-react';
import { apiClient } from '../api/client';
import type { AssessmentComparison, AssessmentHistoryItem, IndianRiskBrief } from '../types/omniRisk';

interface AssessmentHistoryPanelProps {
  clientId: string;
  onLoadBrief: (brief: IndianRiskBrief) => void;
}

export function AssessmentHistoryPanel({ clientId, onLoadBrief }: AssessmentHistoryPanelProps) {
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
          setCandidateId(rows[0].id);
          setBaselineId(rows[1].id);
        } else if (rows.length === 1) {
          setCandidateId(rows[0].id);
          setBaselineId(rows[0].id);
        }
      })
      .catch((err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to load assessment history'))
      .finally(() => setLoading(false));
  }, [clientId]);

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
      <div className="bg-white rounded-xl border border-slate-200 p-6 text-xs text-slate-500">
        Loading assessment history...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{errorMsg}</div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Versioned Assessment History ({history.length})
            </h3>
          </div>

          {history.length >= 2 && (
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <select
                value={baselineId}
                onChange={(e) => setBaselineId(e.target.value)}
                className="px-2 py-1.5 border border-slate-300 rounded-lg bg-white"
              >
                {history.map((h) => (
                  <option key={h.id} value={h.id}>
                    v{h.version_number} ({h.overall_risk_tier})
                  </option>
                ))}
              </select>
              <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={candidateId}
                onChange={(e) => setCandidateId(e.target.value)}
                className="px-2 py-1.5 border border-slate-300 rounded-lg bg-white"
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold"
              >
                <GitCompare className="w-3.5 h-3.5" /> Compare Versions
              </button>
            </div>
          )}
        </div>

        {history.length === 0 ? (
          <p className="text-xs text-slate-500">No persisted assessments yet. Run Risk Assessment first.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2">Version</th>
                  <th className="px-3 py-2">Risk Tier</th>
                  <th className="px-3 py-2">Product</th>
                  <th className="px-3 py-2">Policy Version</th>
                  <th className="px-3 py-2">Model</th>
                  <th className="px-3 py-2">Latency</th>
                  <th className="px-3 py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-mono font-bold text-slate-900">v{row.version_number}</td>
                    <td className="px-3 py-2.5 font-semibold">{row.overall_risk_tier}</td>
                    <td className="px-3 py-2.5">{row.recommended_irdai_product}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-600">{row.policy_version || '—'}</td>
                    <td className="px-3 py-2.5 text-slate-600">{row.model_used || '—'}</td>
                    <td className="px-3 py-2.5 font-mono">{(row.execution_time_ms / 1000).toFixed(2)}s</td>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => onLoadBrief(row.brief_json)}
                        className="text-indigo-600 hover:text-indigo-800 font-semibold"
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
        <div className="bg-white rounded-xl border border-indigo-200 p-5 shadow-sm space-y-3">
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <GitCompare className="w-4 h-4 text-indigo-600" />
            Side-by-Side Comparison: v{comparison.baseline.version_number} vs v{comparison.candidate.version_number}
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="font-semibold text-slate-500">Baseline v{comparison.baseline.version_number}</div>
              <div className="text-sm font-bold text-slate-900 mt-1">
                {comparison.baseline.overall_risk_tier} • {comparison.baseline.recommended_irdai_product}
              </div>
              <div className="text-slate-500 mt-0.5">Policy: {comparison.baseline.policy_version || '—'}</div>
            </div>
            <div className="p-3 rounded-lg bg-indigo-50/50 border border-indigo-200">
              <div className="font-semibold text-indigo-700">Candidate v{comparison.candidate.version_number}</div>
              <div className="text-sm font-bold text-slate-900 mt-1">
                {comparison.candidate.overall_risk_tier} • {comparison.candidate.recommended_irdai_product}
              </div>
              <div className="text-indigo-700 mt-0.5">Policy: {comparison.candidate.policy_version || '—'}</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <span className="px-2.5 py-1 rounded bg-slate-100 text-slate-700">
              Added Breaches: {comparison.added_breaches.length > 0 ? comparison.added_breaches.join(', ') : 'None'}
            </span>
            <span className="px-2.5 py-1 rounded bg-emerald-100 text-emerald-800">
              Resolved Breaches:{' '}
              {comparison.resolved_breaches.length > 0 ? comparison.resolved_breaches.join(', ') : 'None'}
            </span>
          </div>

          {comparison.rule_diffs.length > 0 && (
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-700">Rule Evaluation Status Changes:</div>
              {comparison.rule_diffs.map((d) => (
                <div key={d.rule_id} className="text-xs flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-100">
                  <span className="font-mono font-semibold text-slate-800">
                    {d.rule_id} ({d.clause_id || '—'})
                  </span>
                  <span className="font-mono">
                    {d.baseline_status || 'NONE'} → <strong>{d.candidate_status || 'NONE'}</strong>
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
