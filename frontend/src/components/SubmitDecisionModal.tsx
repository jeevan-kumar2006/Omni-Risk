import { useState } from 'react';
import { Send, X } from 'lucide-react';
import { apiClient } from '../api/client';
import type { SubmissionDecision, UnderwriterSubmission } from '../types/omniRisk';

interface SubmitDecisionModalProps {
  clientId: string;
  clientName: string;
  defaultDecision?: SubmissionDecision;
  onClose: () => void;
  onSubmitted: (submission: UnderwriterSubmission) => void;
}

const DECISIONS: Array<{ value: SubmissionDecision; label: string; desc: string }> = [
  {
    value: 'RECOMMEND_APPROVE',
    label: 'Recommend Approve',
    desc: 'P3 Clean submission — all Indian statutory & structural rules passed.',
  },
  {
    value: 'CONDITIONAL_APPROVAL',
    label: 'Conditional Approval',
    desc: 'P2 Conditional — bindable subject to tracked Binding Conditions.',
  },
  {
    value: 'FLAG_FOR_ADMIN',
    label: 'Flag for Admin Review',
    desc: 'Escalate borderline parameter, skipped documents, or manual override.',
  },
  {
    value: 'RECOMMEND_DECLINE',
    label: 'Recommend Decline',
    desc: 'P1 Knockout — mandatory decline under IRDAI / NBC underwriting rules.',
  },
];

export function SubmitDecisionModal({
  clientId,
  clientName,
  defaultDecision = 'CONDITIONAL_APPROVAL',
  onClose,
  onSubmitted,
}: SubmitDecisionModalProps) {
  const [decision, setDecision] = useState<SubmissionDecision>(defaultDecision);
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const created = await apiClient.submitClientDecision(clientId, {
        decision,
        remarks: remarks.trim(),
      });
      onSubmitted(created);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit decision to Admin');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#141418] border border-[#2A2A32] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#232329] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-display font-bold text-[#F4F4F5]">
              Submit Underwriting Decision to Admin
            </h2>
            <p className="text-[11px] text-[#A1A1AA] mt-0.5 truncate max-w-md">{clientName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-[#71717A] hover:text-[#F4F4F5] hover:bg-[#1E1E25]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {errorMsg && (
            <div className="bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B] rounded-lg px-3 py-2 text-xs">
              {errorMsg}
            </div>
          )}

          <div className="space-y-2">
            <label className="block text-[11px] font-mono uppercase tracking-wider text-[#A1A1AA]">
              Underwriter Decision Recommendation *
            </label>
            <div className="grid grid-cols-1 gap-2">
              {DECISIONS.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  onClick={() => setDecision(d.value)}
                  className={`text-left p-3 rounded-xl border transition ${
                    decision === d.value
                      ? 'bg-[#1F1415] border-[#E84C3D] text-[#F4F4F5]'
                      : 'bg-[#0B0B0D] border-[#232329] hover:border-[#3A3A44] text-[#D4D4D8]'
                  }`}
                >
                  <div className="text-xs font-semibold">{d.label}</div>
                  <div className="text-[11px] text-[#71717A] mt-0.5">{d.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-mono uppercase tracking-wider text-[#A1A1AA] mb-1.5">
              Underwriter Remarks (Optional)
            </label>
            <textarea
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Summarize key findings, warranties verified, or rationale for Admin review..."
              className="w-full px-3 py-2 rounded-lg bg-[#0B0B0D] border border-[#2A2A32] focus:border-[#E84C3D] focus:outline-none text-xs text-[#F4F4F5] resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-xs text-[#A1A1AA]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E84C3D] hover:bg-[#FF5A4E] text-white text-xs font-semibold transition disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'Submitting...' : 'Confirm & Submit'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
