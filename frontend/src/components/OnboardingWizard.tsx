import React, { useState } from 'react';
import {
  Building2,
  CheckCircle2,
  FileText,
  Flame,
  History,
  SkipForward,
  Upload,
  AlertTriangle,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { ClientDetail, StepStateResponse } from '../types/omniRisk';
import { formatInrCompact } from '../utils/formatInr';

interface OnboardingWizardProps {
  client: ClientDetail;
  onClientUpdated: () => Promise<void>;
}

const STEP_META = [
  {
    number: 1,
    title: 'Step 1: Business Identity & Valuation',
    subtitle: 'GST Registration & CE Reinstatement Value Certificate (PDF)',
    icon: Building2,
    skipNote: 'Requires manual GSTIN, PIN, occupancy & INR valuation fallback (marks valuation_status: UNVERIFIED).',
  },
  {
    number: 2,
    title: 'Step 2: Building Construction & Hazard',
    subtitle: 'Municipal Occupancy Certificate (OC) & Structural Inspection (PDF)',
    icon: FileText,
    skipNote: 'Sets structural_docs: SKIPPED and mandates an Independent Structural Stability & Roof Audit Certificate.',
  },
  {
    number: 3,
    title: 'Step 3: Fire Protection & Electrical Safety',
    subtitle: 'State Fire Department NOC & CEA Electrical Safety Audit (PDF)',
    icon: Flame,
    skipNote: 'Sets fire_noc_status: MISSING, escalates risk tier to High, and mandates valid State Fire NOC.',
  },
  {
    number: 4,
    title: 'Step 4: 3-Year Prior Claims Ledger',
    subtitle: 'Commercial Property Loss Run & Peril Claims History (PDF)',
    icon: History,
    skipNote: 'Sets claims_history: UNVERIFIED, applies 15% loss-loading warning and 5% / min ₹10,000 deductible.',
  },
];

function StatusBadge({ step }: { step: StepStateResponse }) {
  const payload = step.extracted_json || {};
  if (step.status === 'SKIPPED') {
    return (
      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
        SKIPPED
      </span>
    );
  }
  if (step.step_number === 3 && payload.fire_noc_status === 'EXPIRED') {
    return (
      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-200">
        EXPIRED NOC
      </span>
    );
  }
  if (step.status === 'UPLOADED' || step.status === 'MANUAL') {
    return (
      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
        {step.status}
      </span>
    );
  }
  return (
    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
      PENDING
    </span>
  );
}

export function OnboardingWizard({ client, onClientUpdated }: OnboardingWizardProps) {
  const [busyStep, setBusyStep] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showStep1Manual, setShowStep1Manual] = useState(false);
  const [manualForm, setManualForm] = useState({
    gstin: '29AABCM7890P1Z4',
    legal_entity_name: client.display_name,
    pincode: '577222',
    occupancy_type: 'Spice Cold Storage & Godown',
    reinstatement_value_inr: '90000000',
    sum_insured_inr: '85000000',
  });

  const handleFileUpload = async (stepNumber: number, file: File | undefined) => {
    if (!file) return;
    setBusyStep(stepNumber);
    setErrorMsg(null);
    try {
      await apiClient.uploadStepPdf(client.id, stepNumber, file);
      await onClientUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Step ${stepNumber} upload failed`);
    } finally {
      setBusyStep(null);
    }
  };

  const handleSkip = async (stepNumber: number) => {
    if (stepNumber === 1) {
      setShowStep1Manual((prev) => !prev);
      return;
    }
    setBusyStep(stepNumber);
    setErrorMsg(null);
    try {
      await apiClient.skipStep(client.id, stepNumber);
      await onClientUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Failed to skip Step ${stepNumber}`);
    } finally {
      setBusyStep(null);
    }
  };

  const handleStep1ManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyStep(1);
    setErrorMsg(null);
    try {
      await apiClient.skipStep(client.id, 1, {
        gstin: manualForm.gstin.trim().toUpperCase(),
        legal_entity_name: manualForm.legal_entity_name.trim(),
        pincode: manualForm.pincode.trim(),
        occupancy_type: manualForm.occupancy_type.trim(),
        reinstatement_value_inr: Number(manualForm.reinstatement_value_inr),
        sum_insured_inr: Number(manualForm.sum_insured_inr),
      });
      setShowStep1Manual(false);
      await onClientUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Manual Step 1 entry failed validation');
    } finally {
      setBusyStep(null);
    }
  };

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {STEP_META.map((meta) => {
          const step = client.steps[String(meta.number)] || { step_number: meta.number, status: 'PENDING' };
          const Icon = meta.icon;
          const isBusy = busyStep === meta.number;
          const data = (step.extracted_json || {}) as Record<string, unknown>;

          return (
            <div
              key={meta.number}
              className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-indigo-50 text-indigo-700">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">{meta.title}</h3>
                      <p className="text-xs text-slate-500">{meta.subtitle}</p>
                    </div>
                  </div>
                  <StatusBadge step={step} />
                </div>

                {/* Extracted Summary Preview */}
                {step.extracted_json ? (
                  <div className="mt-3 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                    {step.source_document && (
                      <div className="flex items-center justify-between text-slate-500 pb-1 border-b border-slate-200">
                        <span>Source Document</span>
                        <span className="font-mono text-[11px] text-slate-800">{step.source_document}</span>
                      </div>
                    )}
                    {meta.number === 1 && (
                      <>
                        <div className="flex justify-between">
                          <span className="text-slate-500">GSTIN / PIN</span>
                          <span className="font-medium text-slate-900">
                            {String(data.gstin || '—')} • {String(data.pincode || '—')}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Occupancy</span>
                          <span className="font-medium text-slate-900">{String(data.occupancy_type || '—')}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Reinstatement / Sum Insured</span>
                          <span className="font-semibold text-indigo-700">
                            {formatInrCompact(Number(data.reinstatement_value_inr))} /{' '}
                            {formatInrCompact(Number(data.sum_insured_inr))}
                          </span>
                        </div>
                      </>
                    )}
                    {meta.number === 2 && (
                      <>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Roof &amp; Age</span>
                          <span className="font-medium text-slate-900">
                            {data.roof_construction ? `${data.roof_construction} (${data.building_age_years} yrs)` : 'SKIPPED'}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Floor Area / Seismic</span>
                          <span className="font-medium text-slate-900">
                            {data.floor_area_sqft ? `${Number(data.floor_area_sqft).toLocaleString('en-IN')} sq.ft.` : '—'} •{' '}
                            {String(data.bis_seismic_zone || '—')}
                          </span>
                        </div>
                        <div className="flex justify-between gap-3">
                          <span className="text-slate-500 shrink-0">STFI Proximity</span>
                          <span className="font-medium text-slate-900 text-right">
                            {String(data.stfi_flood_proximity || 'Unverified')}
                          </span>
                        </div>
                      </>
                    )}
                    {meta.number === 3 && (
                      <>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Fire NOC Status</span>
                          <span className="font-semibold text-slate-900">
                            {String(data.fire_noc_status || 'MISSING')}
                            {data.fire_noc_expiry_date ? ` (Exp: ${String(data.fire_noc_expiry_date)})` : ''}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">NBC Group / Sprinklers</span>
                          <span className="font-medium text-slate-900">
                            {String(data.nbc_group || '—')} •{' '}
                            {data.sprinkler_installed === true
                              ? 'Sprinklers Installed'
                              : data.sprinkler_installed === false
                                ? 'No Sprinklers'
                                : 'Unverified'}
                          </span>
                        </div>
                      </>
                    )}
                    {meta.number === 4 && (
                      <>
                        <div className="flex justify-between">
                          <span className="text-slate-500">3-Yr Claims / Loss</span>
                          <span className="font-semibold text-slate-900">
                            {data.prior_claims_count_3yr !== null && data.prior_claims_count_3yr !== undefined
                              ? `${data.prior_claims_count_3yr} claims • ${formatInrCompact(Number(data.total_loss_inr || 0))}`
                              : 'UNVERIFIED'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500 shrink-0">Perils</span>
                          <span className="font-medium text-slate-900 text-right">
                            {Array.isArray(data.peril_categories) && data.peril_categories.length > 0
                              ? data.peril_categories.join(', ')
                              : String(data.claims_history || 'None')}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-400 italic">
                    No document parsed yet. Upload PDF for immediate extraction or skip step.
                  </p>
                )}

                {meta.number === 1 && showStep1Manual && (
                  <form onSubmit={handleStep1ManualSubmit} className="mt-3 p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-2">
                    <div className="text-xs font-semibold text-amber-900">
                      Step 1 Manual Fallback (Marks valuation_status: UNVERIFIED)
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        className="px-2 py-1.5 text-xs border border-amber-300 rounded bg-white"
                        placeholder="15-char GSTIN"
                        value={manualForm.gstin}
                        onChange={(e) => setManualForm({ ...manualForm, gstin: e.target.value })}
                        required
                      />
                      <input
                        className="px-2 py-1.5 text-xs border border-amber-300 rounded bg-white"
                        placeholder="6-digit PIN"
                        value={manualForm.pincode}
                        onChange={(e) => setManualForm({ ...manualForm, pincode: e.target.value })}
                        required
                      />
                      <input
                        className="col-span-2 px-2 py-1.5 text-xs border border-amber-300 rounded bg-white"
                        placeholder="Legal Entity Name"
                        value={manualForm.legal_entity_name}
                        onChange={(e) => setManualForm({ ...manualForm, legal_entity_name: e.target.value })}
                        required
                      />
                      <input
                        className="col-span-2 px-2 py-1.5 text-xs border border-amber-300 rounded bg-white"
                        placeholder="Occupancy Type"
                        value={manualForm.occupancy_type}
                        onChange={(e) => setManualForm({ ...manualForm, occupancy_type: e.target.value })}
                        required
                      />
                      <input
                        type="number"
                        className="px-2 py-1.5 text-xs border border-amber-300 rounded bg-white"
                        placeholder="Reinstatement Value INR"
                        value={manualForm.reinstatement_value_inr}
                        onChange={(e) => setManualForm({ ...manualForm, reinstatement_value_inr: e.target.value })}
                        required
                      />
                      <input
                        type="number"
                        className="px-2 py-1.5 text-xs border border-amber-300 rounded bg-white"
                        placeholder="Sum Insured INR"
                        value={manualForm.sum_insured_inr}
                        onChange={(e) => setManualForm({ ...manualForm, sum_insured_inr: e.target.value })}
                        required
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isBusy}
                      className="w-full py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded"
                    >
                      Save Manual Fallback &amp; Mark Unverified
                    </button>
                  </form>
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <label className="flex-1 cursor-pointer inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition">
                  <Upload className="w-3.5 h-3.5" />
                  {isBusy ? 'Parsing...' : 'Upload PDF'}
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    className="hidden"
                    disabled={isBusy}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      void handleFileUpload(meta.number, f);
                    }}
                  />
                </label>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSkip(meta.number)}
                  title={meta.skipNote}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 hover:bg-amber-50 hover:border-amber-300 text-slate-700 text-xs font-semibold transition"
                >
                  <SkipForward className="w-3.5 h-3.5 text-amber-600" />
                  {meta.number === 1 ? 'Manual Skip' : 'Skip Step'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
        <span>
          <strong>Split-Pipeline SLA:</strong> Every uploaded PDF is parsed &amp; embedded immediately on step upload,
          so running the Risk Assessment queries pre-extracted SQLite JSONs + ChromaDB in under 10 seconds.
        </span>
      </div>
    </div>
  );
}
