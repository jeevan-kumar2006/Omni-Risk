import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileText,
  Flame,
  History,
  ShieldCheck,
  SkipForward,
  Upload,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { ClientDetail, StepStateResponse } from '../types/omniRisk';
import { formatInrCompact } from '../utils/formatInr';

interface OnboardingWizardProps {
  client: ClientDetail;
  onClientUpdated: () => Promise<void>;
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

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
      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-[#F5A623]/15 text-[#F5A623] border border-[#F5A623]/30">
        SKIPPED
      </span>
    );
  }
  if (step.step_number === 3 && payload.fire_noc_status === 'EXPIRED') {
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-rose-500/15 text-rose-400 border border-rose-500/30">
        EXPIRED NOC
      </span>
    );
  }
  if (step.status === 'UPLOADED' || step.status === 'MANUAL') {
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
        {step.status}
      </span>
    );
  }
  return (
    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-[#18181D] text-[#71717A] border border-[#2A2A32]">
      PENDING
    </span>
  );
}

export function OnboardingWizard({ client, onClientUpdated }: OnboardingWizardProps) {
  const [busyStep, setBusyStep] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showStep1Manual, setShowStep1Manual] = useState(false);
  const [manualForm, setManualForm] = useState({
    gstin: '',
    legal_entity_name: client.display_name,
    pincode: '',
    occupancy_type: '',
    reinstatement_value_inr: '',
    sum_insured_inr: '',
  });

  useEffect(() => {
    const s1 = (client.steps['1']?.extracted_json || {}) as Record<string, unknown>;
    setManualForm({
      gstin: String(s1.gstin || ''),
      legal_entity_name: String(s1.legal_entity_name || client.display_name),
      pincode: String(s1.pincode || ''),
      occupancy_type: String(s1.occupancy_type || ''),
      reinstatement_value_inr: s1.reinstatement_value_inr ? String(s1.reinstatement_value_inr) : '',
      sum_insured_inr: s1.sum_insured_inr ? String(s1.sum_insured_inr) : '',
    });
    setShowStep1Manual(false);
    setErrorMsg(null);
  }, [client.id, client.display_name]);

  const handleFileUpload = async (stepNumber: number, file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg(`File '${file.name}' exceeds the 10 MB PDF upload limit.`);
      return;
    }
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

  const handleApproveReview = async (stepNumber: number) => {
    setBusyStep(stepNumber);
    setErrorMsg(null);
    try {
      await apiClient.reviewStep(client.id, stepNumber, true, 'Underwriter verified extracted fields.');
      await onClientUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Failed to approve Step ${stepNumber} extraction`);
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
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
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
          const extMeta = step.extraction_metadata;

          return (
            <div
              key={meta.number}
              className="bg-[#141418] rounded-xl border border-[#26262C] p-4 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-[#2A1517] border border-[#4A2024] text-[#E84C3D]">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#F4F4F5]">{meta.title}</h3>
                      <p className="text-xs text-[#71717A]">{meta.subtitle}</p>
                    </div>
                  </div>
                  <StatusBadge step={step} />
                </div>

                {/* Extraction Confidence & Review Strip */}
                {extMeta && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-lg bg-[#111114] border border-[#232329]">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[#A1A1AA]">{extMeta.provenance}</span>
                      <span className="text-[#71717A]">
                        Confidence: <strong className="text-[#F4F4F5] font-mono">{Math.round(extMeta.confidence * 100)}%</strong>
                      </span>
                      {step.vector_sync_status && step.vector_sync_status !== 'SYNCED' && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400 border border-rose-500/30 font-semibold">
                          Vector: {step.vector_sync_status}
                        </span>
                      )}
                    </div>
                    {extMeta.needs_review ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleApproveReview(meta.number)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F5A623] hover:brightness-110 text-[#0B0B0D] font-semibold"
                      >
                        <ShieldCheck className="w-3 h-3" /> Needs Review • Approve
                      </button>
                    ) : extMeta.reviewed_by ? (
                      <span className="text-[#22C55E] font-semibold font-mono">
                        Verified by {extMeta.reviewed_by}
                      </span>
                    ) : null}
                  </div>
                )}

                {extMeta?.warnings && extMeta.warnings.length > 0 && (
                  <div className="mt-1.5 text-[11px] text-[#F5A623] bg-[#F5A623]/10 border border-[#F5A623]/30 rounded px-2.5 py-1">
                    {extMeta.warnings.join(' | ')}
                  </div>
                )}

                {/* Extracted Summary Preview */}
                {step.extracted_json ? (
                  <div className="mt-3 p-3 rounded-lg bg-[#0B0B0D] border border-[#232329] text-xs space-y-1.5">
                    {step.source_document && (
                      <div className="flex items-center justify-between text-[#71717A] pb-1.5 border-b border-[#232329]">
                        <span>Source Document</span>
                        <span className="font-mono text-[11px] text-[#F4F4F5]">{step.source_document}</span>
                      </div>
                    )}
                    {meta.number === 1 && (
                      <>
                        <div className="flex justify-between">
                          <span className="text-[#71717A]">GSTIN / PIN</span>
                          <span className="font-mono font-medium text-[#F4F4F5]">
                            {String(data.gstin || '—')} • {String(data.pincode || '—')}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#71717A]">Occupancy</span>
                          <span className="font-medium text-[#F4F4F5]">{String(data.occupancy_type || '—')}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#71717A]">Reinstatement / Sum Insured</span>
                          <span className="font-mono font-semibold text-[#FF6B6B]">
                            {formatInrCompact(Number(data.reinstatement_value_inr))} /{' '}
                            {formatInrCompact(Number(data.sum_insured_inr))}
                          </span>
                        </div>
                      </>
                    )}
                    {meta.number === 2 && (
                      <>
                        <div className="flex justify-between">
                          <span className="text-[#71717A]">Roof &amp; Age</span>
                          <span className="font-medium text-[#F4F4F5]">
                            {data.roof_construction ? `${data.roof_construction} (${data.building_age_years} yrs)` : 'SKIPPED'}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#71717A]">Floor Area / Seismic</span>
                          <span className="font-medium text-[#F4F4F5]">
                            {data.floor_area_sqft ? `${Number(data.floor_area_sqft).toLocaleString('en-IN')} sq.ft.` : '—'} •{' '}
                            {String(data.bis_seismic_zone || '—')}
                          </span>
                        </div>
                        <div className="flex justify-between gap-3">
                          <span className="text-[#71717A] shrink-0">STFI Proximity</span>
                          <span className="font-medium text-[#F4F4F5] text-right">
                            {String(data.stfi_flood_proximity || 'Unverified')}
                          </span>
                        </div>
                      </>
                    )}
                    {meta.number === 3 && (
                      <>
                        <div className="flex justify-between">
                          <span className="text-[#71717A]">Fire NOC Status</span>
                          <span className="font-semibold text-[#F4F4F5]">
                            {String(data.fire_noc_status || 'MISSING')}
                            {data.fire_noc_expiry_date ? ` (Exp: ${String(data.fire_noc_expiry_date)})` : ''}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#71717A]">NBC Group / Sprinklers</span>
                          <span className="font-medium text-[#F4F4F5]">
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
                          <span className="text-[#71717A]">3-Yr Claims / Loss</span>
                          <span className="font-semibold text-[#F4F4F5]">
                            {data.prior_claims_count_3yr !== null && data.prior_claims_count_3yr !== undefined
                              ? `${data.prior_claims_count_3yr} claims • ${formatInrCompact(Number(data.total_loss_inr || 0))}`
                              : 'UNVERIFIED'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#71717A] shrink-0">Perils</span>
                          <span className="font-medium text-[#F4F4F5] text-right">
                            {Array.isArray(data.peril_categories) && data.peril_categories.length > 0
                              ? data.peril_categories.join(', ')
                              : String(data.claims_history || 'None')}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-[#71717A] italic">
                    No document parsed yet. Upload PDF for immediate extraction or skip step.
                  </p>
                )}

                {meta.number === 1 && showStep1Manual && (
                  <form
                    onSubmit={handleStep1ManualSubmit}
                    className="mt-3 p-3 rounded-lg bg-[#F5A623]/10 border border-[#F5A623]/30 space-y-2"
                  >
                    <div className="text-xs font-semibold text-[#F5A623]">
                      Step 1 Manual Fallback (Marks valuation_status: UNVERIFIED)
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        className="px-2.5 py-1.5 text-xs border border-[#2A2A32] rounded bg-[#16161B] text-[#F4F4F5] placeholder-[#71717A] outline-none focus:border-[#F5A623]"
                        placeholder="15-char GSTIN (e.g. 29AABCU9603R1ZM)"
                        value={manualForm.gstin}
                        onChange={(e) => setManualForm({ ...manualForm, gstin: e.target.value })}
                        required
                      />
                      <input
                        className="px-2.5 py-1.5 text-xs border border-[#2A2A32] rounded bg-[#16161B] text-[#F4F4F5] placeholder-[#71717A] outline-none focus:border-[#F5A623]"
                        placeholder="6-digit PIN (e.g. 560001)"
                        value={manualForm.pincode}
                        onChange={(e) => setManualForm({ ...manualForm, pincode: e.target.value })}
                        required
                      />
                      <input
                        className="col-span-2 px-2.5 py-1.5 text-xs border border-[#2A2A32] rounded bg-[#16161B] text-[#F4F4F5] placeholder-[#71717A] outline-none focus:border-[#F5A623]"
                        placeholder="Legal Entity Name"
                        value={manualForm.legal_entity_name}
                        onChange={(e) => setManualForm({ ...manualForm, legal_entity_name: e.target.value })}
                        required
                      />
                      <input
                        className="col-span-2 px-2.5 py-1.5 text-xs border border-[#2A2A32] rounded bg-[#16161B] text-[#F4F4F5] placeholder-[#71717A] outline-none focus:border-[#F5A623]"
                        placeholder="Occupancy Type (e.g. IT Software Office)"
                        value={manualForm.occupancy_type}
                        onChange={(e) => setManualForm({ ...manualForm, occupancy_type: e.target.value })}
                        required
                      />
                      <input
                        type="number"
                        className="px-2.5 py-1.5 text-xs border border-[#2A2A32] rounded bg-[#16161B] text-[#F4F4F5] placeholder-[#71717A] outline-none focus:border-[#F5A623]"
                        placeholder="Reinstatement Value INR"
                        value={manualForm.reinstatement_value_inr}
                        onChange={(e) => setManualForm({ ...manualForm, reinstatement_value_inr: e.target.value })}
                        required
                      />
                      <input
                        type="number"
                        className="px-2.5 py-1.5 text-xs border border-[#2A2A32] rounded bg-[#16161B] text-[#F4F4F5] placeholder-[#71717A] outline-none focus:border-[#F5A623]"
                        placeholder="Sum Insured INR"
                        value={manualForm.sum_insured_inr}
                        onChange={(e) => setManualForm({ ...manualForm, sum_insured_inr: e.target.value })}
                        required
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isBusy}
                      className="w-full py-1.5 bg-[#F5A623] hover:brightness-110 text-[#0B0B0D] text-xs font-bold rounded transition"
                    >
                      Save Manual Fallback &amp; Mark Unverified
                    </button>
                  </form>
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-[#232329] flex items-center justify-between gap-2">
                <label className="flex-1 cursor-pointer inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] hover:brightness-110 text-white text-xs font-semibold transition">
                  <Upload className="w-3.5 h-3.5" />
                  {isBusy ? 'Parsing...' : 'Upload PDF (max 10 MB)'}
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
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#2A2A32] bg-[#16161B] hover:bg-[#1E1E25] hover:border-[#F5A623]/50 text-[#A1A1AA] hover:text-[#F4F4F5] text-xs font-semibold transition"
                >
                  <SkipForward className="w-3.5 h-3.5 text-[#F5A623]" />
                  {meta.number === 1 ? 'Manual Skip' : 'Skip Step'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="p-3.5 rounded-xl bg-[#141418] border border-[#26262C] text-xs text-[#A1A1AA] flex items-center gap-2.5">
        <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
        <span>
          <strong className="text-[#F4F4F5]">Split-Pipeline SLA:</strong> Every uploaded PDF is parsed &amp; embedded immediately on step upload,
          so running the Risk Assessment queries pre-extracted SQLite JSONs + ChromaDB without PDF parsing overhead.
        </span>
      </div>
    </div>
  );
}
