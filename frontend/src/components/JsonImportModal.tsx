import React, { useState } from 'react';
import { FileJson, UploadCloud, X } from 'lucide-react';
import { apiClient } from '../api/client';
import type { JsonProfileImportResponse } from '../types/omniRisk';

interface JsonImportModalProps {
  onClose: () => void;
  onImported: (res: JsonProfileImportResponse) => Promise<void>;
}

const SAMPLE_PROFILE_TEMPLATE = {
  display_name: 'Narmada Engineering Works Pvt Ltd',
  gstin: '27AABCN1234E1Z5',
  pincode: '411026',
  occupancy_type: 'Precision Auto Component Machining',
  reinstatement_value_inr: 150000000,
  sum_insured_inr: 145000000,
  building_age_years: 10,
  roof_construction: 'RCC',
  floor_area_sqft: 32000,
  bis_seismic_zone: 'Zone III',
  stfi_flood_proximity: 'Low',
  fire_noc_number: 'MH-PUNE-2025-441',
  fire_noc_expiry_date: '2027-08-31',
  nbc_group: 'Group G',
  sprinkler_installed: true,
  hydrant_status: 'Functional',
  cea_electrical_audit_valid: true,
  prior_claims_count_3yr: 0,
  total_loss_inr: 0,
  peril_categories: [],
  run_assessment: false,
};

export function JsonImportModal({ onClose, onImported }: JsonImportModalProps) {
  const [jsonText, setJsonText] = useState(JSON.stringify(SAMPLE_PROFILE_TEMPLATE, null, 2));
  const [runAssessment, setRunAssessment] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      setErrorMsg('Invalid JSON syntax. Please check quotes, commas, and brackets.');
      return;
    }

    parsed.run_assessment = runAssessment;
    setSubmitting(true);
    try {
      const res = await apiClient.importJsonProfile(parsed);
      await onImported(res);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'JSON profile import failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-950/60 flex items-center justify-center p-4 z-50">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl border border-slate-200 max-w-2xl w-full p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-indigo-50 text-indigo-700">
              <FileJson className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Import Normalized Client Profile (JSON)</h3>
              <p className="text-xs text-slate-500">
                Supports flat profile fields or nested <code className="font-mono">steps: {'{1..4}'}</code> schemas.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        <textarea
          rows={15}
          spellCheck={false}
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          className="w-full font-mono text-xs bg-slate-950 text-emerald-300 p-4 rounded-xl border border-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
        />

        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={runAssessment}
            onChange={(e) => setRunAssessment(e.target.checked)}
            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          Run immediate pre-underwriting risk assessment after import
        </label>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {errorMsg}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-2 text-xs font-semibold text-slate-600 rounded-lg border border-slate-300"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 rounded-lg"
          >
            <UploadCloud className="w-4 h-4" />
            {submitting ? 'Importing...' : 'Import JSON Profile'}
          </button>
        </div>
      </form>
    </div>
  );
}
