import React, { useState } from 'react';
import { FileJson, UploadCloud, X } from 'lucide-react';
import { apiClient } from '../api/client';
import type { JsonProfileImportResponse, User } from '../types/omniRisk';

interface JsonImportModalProps {
  users?: User[];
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

export function JsonImportModal({ users = [], onClose, onImported }: JsonImportModalProps) {
  const [jsonText, setJsonText] = useState(JSON.stringify(SAMPLE_PROFILE_TEMPLATE, null, 2));
  const [underwriterId, setUnderwriterId] = useState(() => {
    const firstUw = users.find((u) => u.role === 'UNDERWRITER' && !u.is_terminated) || users[0];
    return firstUw?.id || '';
  });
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
    if (underwriterId) {
      parsed.underwriter_id = underwriterId;
    }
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
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <form
        onSubmit={handleSubmit}
        className="bg-[#141418] rounded-xl border border-[#26262C] max-w-2xl w-full p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#2A1517] border border-[#4A2024] text-[#E84C3D]">
              <FileJson className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#F4F4F5]">Import Normalized Client Profile (JSON)</h3>
              <p className="text-xs text-[#A1A1AA]">
                Supports flat profile fields or nested <code className="font-mono text-[#F4F4F5]">steps: {'{1..4}'}</code> schemas.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#71717A] hover:text-[#F4F4F5] hover:bg-[#1E1E25] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <textarea
          rows={15}
          spellCheck={false}
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          className="w-full font-mono text-xs bg-[#0B0B0D] text-[#22C55E] p-4 rounded-xl border border-[#232329] focus:border-[#E84C3D] focus:ring-1 focus:ring-[#E84C3D] outline-none"
        />

        {users.length > 0 && (
          <div>
            <label className="block text-[11px] font-mono uppercase tracking-wider text-[#A1A1AA] mb-1.5">
              Assign Imported Client to Underwriter
            </label>
            <select
              value={underwriterId}
              onChange={(e) => setUnderwriterId(e.target.value)}
              className="w-full rounded-lg border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
            >
              {users
                .filter((u) => !u.is_terminated)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name} ({u.designation}) — {u.email}
                  </option>
                ))}
            </select>
          </div>
        )}

        <label className="flex items-center gap-2 text-xs text-[#A1A1AA] cursor-pointer">
          <input
            type="checkbox"
            checked={runAssessment}
            onChange={(e) => setRunAssessment(e.target.checked)}
            className="rounded border-[#2A2A32] bg-[#16161B] text-[#E84C3D] focus:ring-[#E84C3D]"
          />
          Run immediate pre-underwriting risk assessment after import
        </label>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-semibold text-[#A1A1AA] hover:text-[#F4F4F5] bg-[#16161B] hover:bg-[#1E1E25] rounded-lg border border-[#2A2A32] transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] hover:brightness-110 disabled:opacity-60 rounded-lg transition coral-glow"
          >
            <UploadCloud className="w-4 h-4" />
            {submitting ? 'Importing...' : 'Import JSON Profile'}
          </button>
        </div>
      </form>
    </div>
  );
}
