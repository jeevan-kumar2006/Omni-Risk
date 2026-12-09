import { useEffect, useState } from 'react';
import { Beaker, Code2, Play, RotateCcw } from 'lucide-react';
import { apiClient } from '../api/client';
import type { ClientDetail, IndianRiskBrief } from '../types/omniRisk';

interface LiveJsonInspectorProps {
  client: ClientDetail;
  onUpdatedAndReassessed: () => Promise<void>;
  onRunAssessment: () => Promise<void>;
  onSimulatedWhatIf: (simulatedBrief: IndianRiskBrief) => void;
  assessing: boolean;
}

export function LiveJsonInspector({
  client,
  onUpdatedAndReassessed,
  onRunAssessment,
  onSimulatedWhatIf,
  assessing,
}: LiveJsonInspectorProps) {
  const [selectedStep, setSelectedStep] = useState<number>(2);
  const [jsonText, setJsonText] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const loadStepText = (stepNum: number) => {
    const payload = client.steps[String(stepNum)]?.extracted_json || {};
    setJsonText(JSON.stringify(payload, null, 2));
    setErrorMsg(null);
    setSavedNotice(null);
  };

  useEffect(() => {
    loadStepText(selectedStep);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client.id, selectedStep, client.updated_at]);

  const parseJsonInput = (): Record<string, unknown> | null => {
    try {
      return JSON.parse(jsonText) as Record<string, unknown>;
    } catch {
      setErrorMsg('Invalid JSON syntax. Please check braces, quotes, and commas.');
      return null;
    }
  };

  const handleSimulateWhatIf = async () => {
    setErrorMsg(null);
    setSavedNotice(null);
    const parsed = parseJsonInput();
    if (!parsed) return;

    setSimulating(true);
    try {
      const sim = await apiClient.simulateWhatIf(client.id, { [String(selectedStep)]: parsed }, false);
      onSimulatedWhatIf(sim);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'What-if simulation failed validation');
    } finally {
      setSimulating(false);
    }
  };

  const handleSaveAndAssess = async () => {
    setErrorMsg(null);
    setSavedNotice(null);
    const parsed = parseJsonInput();
    if (!parsed) return;

    setSaving(true);
    try {
      await apiClient.patchStep(client.id, selectedStep, parsed);
      await onUpdatedAndReassessed();
      setSavedNotice(`Step ${selectedStep} updated in SQLite. Running re-assessment...`);
      await onRunAssessment();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to patch step JSON');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-lg bg-slate-900 text-white">
            <Code2 className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Live What-If JSON Inspector</h3>
            <p className="text-xs text-slate-500">
              Preview deterministic risk changes without saving (<em>Simulate What-If</em>), or persist edits to SQLite.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {[1, 2, 3, 4].map((num) => (
            <button
              key={num}
              type="button"
              onClick={() => setSelectedStep(num)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                selectedStep === num
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Step {num}
            </button>
          ))}
        </div>
      </div>

      <textarea
        value={jsonText}
        onChange={(e) => setJsonText(e.target.value)}
        rows={13}
        spellCheck={false}
        className="w-full font-mono text-xs bg-slate-950 text-emerald-300 p-4 rounded-xl border border-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
      />

      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
          {errorMsg}
        </div>
      )}
      {savedNotice && !errorMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {savedNotice}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => loadStepText(selectedStep)}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 rounded-lg border border-slate-300 hover:bg-slate-50"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Edits
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={simulating || saving || assessing}
            onClick={() => void handleSimulateWhatIf()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-60 text-indigo-800 text-xs font-semibold transition"
          >
            <Beaker className="w-3.5 h-3.5" />
            {simulating ? 'Simulating...' : 'Simulate What-If (Non-Destructive)'}
          </button>

          <button
            type="button"
            disabled={saving || assessing || simulating}
            onClick={() => void handleSaveAndAssess()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold transition"
          >
            <Play className="w-3.5 h-3.5" />
            {saving || assessing ? 'Re-Evaluating...' : 'Save JSON & Re-Run Assessment'}
          </button>
        </div>
      </div>
    </div>
  );
}
