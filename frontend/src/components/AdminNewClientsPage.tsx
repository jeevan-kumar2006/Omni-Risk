import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  Mail,
  MapPin,
  Phone,
  PhoneCall,
  UserPlus,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { ClientLead, LeadStatus, User } from '../types/omniRisk';

interface AdminNewClientsPageProps {
  leads: ClientLead[];
  users: User[];
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

const STATUS_BADGE: Record<LeadStatus, { label: string; cls: string }> = {
  NEW: {
    label: 'New',
    cls: 'bg-[#2A1517] border-[#E84C3D]/40 text-[#FF6B6B]',
  },
  CONTACTED: {
    label: 'Contacted',
    cls: 'bg-[#F5A623]/15 border-[#F5A623]/35 text-[#F5A623]',
  },
  ONBOARDED: {
    label: 'Onboarded',
    cls: 'bg-emerald-500/15 border-emerald-500/35 text-[#22C55E]',
  },
};

export const AdminNewClientsPage: React.FC<AdminNewClientsPageProps> = ({
  leads,
  users,
  onRefresh,
  onError,
  onSuccess,
}) => {
  const [filter, setFilter] = useState<'ALL' | LeadStatus>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [convertLead, setConvertLead] = useState<ClientLead | null>(null);
  const [clientDisplayName, setClientDisplayName] = useState('');
  const [selectedUnderwriterId, setSelectedUnderwriterId] = useState('');
  const [converting, setConverting] = useState(false);

  const activeUnderwriters = useMemo(
    () => users.filter((u) => !u.is_terminated),
    [users]
  );

  const filteredLeads = useMemo(() => {
    if (filter === 'ALL') return leads;
    return leads.filter((l) => l.status === filter);
  }, [leads, filter]);

  const counts = useMemo(
    () => ({
      newCount: leads.filter((l) => l.status === 'NEW').length,
      contactedCount: leads.filter((l) => l.status === 'CONTACTED').length,
      onboardedCount: leads.filter((l) => l.status === 'ONBOARDED').length,
    }),
    [leads]
  );

  const handleMarkContacted = async (lead: ClientLead) => {
    setBusyId(lead.id);
    try {
      await apiClient.updateAdminLeadStatus(lead.id, 'CONTACTED');
      await onRefresh();
      onSuccess(`Marked "${lead.company_name}" as Contacted.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update lead status.');
    } finally {
      setBusyId(null);
    }
  };

  const openConvertModal = (lead: ClientLead) => {
    setConvertLead(lead);
    setClientDisplayName(lead.company_name);
    const defaultUw =
      activeUnderwriters.find((u) => u.role === 'UNDERWRITER') || activeUnderwriters[0];
    setSelectedUnderwriterId(defaultUw?.id || '');
  };

  const handleConfirmConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertLead || !clientDisplayName.trim()) return;
    setConverting(true);
    try {
      const res = await apiClient.convertAdminLead(convertLead.id, {
        display_name: clientDisplayName.trim(),
        underwriter_id: selectedUnderwriterId || null,
      });
      setConvertLead(null);
      await onRefresh();
      onSuccess(
        `Onboarded "${res.display_name}" with 15-digit File ID #${res.file_id} and assigned to underwriter.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to convert lead into client.');
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D] mb-1">
            INCOMING LEADS
          </p>
          <h1 className="text-2xl font-bold text-[#F4F4F6] tracking-tight">New Client Inquiries</h1>
          <p className="text-xs text-[#9E9EA8] mt-1">
            Prospective commercial clients who submitted the public &ldquo;Contact the Team&rdquo; form. Contact them, then convert &amp; assign a 15-digit File ID to an underwriter.
          </p>
        </div>

        <div className="flex items-center gap-1.5 rounded-lg border border-[#232329] bg-[#141418] p-1">
          {(['ALL', 'NEW', 'CONTACTED', 'ONBOARDED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                filter === st ? 'bg-[#E84C3D] text-white' : 'text-[#9E9EA8] hover:text-white'
              }`}
            >
              {st === 'ALL'
                ? `All (${leads.length})`
                : st === 'NEW'
                ? `New (${counts.newCount})`
                : st === 'CONTACTED'
                ? `Contacted (${counts.contactedCount})`
                : `Onboarded (${counts.onboardedCount})`}
            </button>
          ))}
        </div>
      </div>

      {filteredLeads.length === 0 ? (
        <div className="rounded-xl border border-[#232329] bg-[#141418] p-10 text-center space-y-2">
          <Building2 className="w-7 h-7 text-[#71717A] mx-auto" />
          <div className="text-sm font-semibold text-[#F4F4F5]">No client inquiries in this view</div>
          <p className="text-xs text-[#71717A]">
            Leads submitted via the landing page &ldquo;Contact the Team&rdquo; form will appear here immediately.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredLeads.map((lead) => {
            const st = STATUS_BADGE[lead.status];
            return (
              <div
                key={lead.id}
                className={`rounded-xl border bg-[#141418] p-5 space-y-3.5 transition ${
                  lead.status === 'NEW' ? 'border-[#4A2024]' : 'border-[#232329]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-[#F4F4F5]">{lead.company_name}</h2>
                      <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${st.cls}`}>
                        {st.label}
                      </span>
                      {lead.onboarded_file_id && (
                        <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                          File ID #{lead.onboarded_file_id}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#A1A1AA]">
                      <span className="font-medium text-[#F4F4F5]">{lead.contact_name}</span>
                      <span className="inline-flex items-center gap-1">
                        <Mail className="w-3.5 h-3.5 text-[#71717A]" />
                        {lead.email}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 text-[#71717A]" />
                        {lead.phone}
                      </span>
                      {lead.city_state && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#71717A]" />
                          {lead.city_state}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-[11px] font-mono text-[#71717A] inline-flex items-center gap-1 shrink-0">
                    <Clock className="w-3 h-3" />
                    {new Date(lead.created_at).toLocaleString()}
                  </div>
                </div>

                {(lead.business_type || lead.notes) && (
                  <div className="rounded-lg border border-[#232329] bg-[#0B0B0D] px-3.5 py-2.5 text-xs text-[#D4D4D8] space-y-1">
                    {lead.business_type && (
                      <div>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#71717A] mr-2">
                          Occupancy / Type:
                        </span>
                        <span className="font-medium text-[#F4F4F5]">{lead.business_type}</span>
                      </div>
                    )}
                    {lead.notes && (
                      <div>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#71717A] mr-2">
                          Notes:
                        </span>
                        <span>{lead.notes}</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {lead.status === 'NEW' && (
                    <button
                      type="button"
                      disabled={busyId === lead.id}
                      onClick={() => void handleMarkContacted(lead)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50 transition"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      Mark Contacted
                    </button>
                  )}

                  {lead.status !== 'ONBOARDED' ? (
                    <button
                      type="button"
                      onClick={() => openConvertModal(lead)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#E84C3D] hover:bg-[#FF5A4E] px-3.5 py-1.5 text-xs font-semibold text-white transition coral-glow"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Create &amp; Assign Client
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[#22C55E]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Onboarded to Clients &amp; Assignments
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create & Assign Pre-filled Modal */}
      {convertLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#232329] bg-[#141418] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-[#F4F4F6]">Create &amp; Assign Client</h3>
                <p className="text-xs text-[#9E9EA8] mt-0.5">
                  Pre-filled from inquiry by {convertLead.contact_name} ({convertLead.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConvertLead(null)}
                className="text-[#7C7C88] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmConvert} className="space-y-4">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#9E9EA8] mb-1.5">
                  Client / Insured Legal Name
                </label>
                <input
                  type="text"
                  required
                  value={clientDisplayName}
                  onChange={(e) => setClientDisplayName(e.target.value)}
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#9E9EA8] mb-1.5">
                  Assign to Underwriter
                </label>
                <select
                  value={selectedUnderwriterId}
                  onChange={(e) => setSelectedUnderwriterId(e.target.value)}
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                >
                  {activeUnderwriters.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} ({u.designation}) — {u.email}
                    </option>
                  ))}
                </select>
                <p className="mt-1.5 text-[11px] text-[#7C7C88]">
                  Generates a unique 15-digit File ID, initializes 4 onboarding steps, and marks this inquiry as Onboarded.
                </p>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConvertLead(null)}
                  className="rounded-lg border border-[#232329] px-3.5 py-2 text-xs text-[#9E9EA8] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={converting}
                  className="rounded-lg bg-[#E84C3D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d64133] disabled:opacity-50"
                >
                  {converting ? 'Onboarding...' : 'Create Client & Issue File ID'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
