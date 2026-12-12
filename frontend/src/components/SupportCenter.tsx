import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type {
  ClientSummary,
  SupportTicket,
  TicketCategory,
  TicketStatus,
} from '../types/omniRisk';

interface SupportCenterProps {
  isAdmin?: boolean;
  clients?: ClientSummary[];
  onOpenPolicyEvidence?: () => void;
}

const CATEGORIES: TicketCategory[] = [
  'Guideline Exception',
  'Client Escalation',
  'Document Discrepancy',
  'System Issue',
];

const CATEGORY_BADGE: Record<TicketCategory, string> = {
  'Guideline Exception': 'bg-[#2A1517] border-[#4A2024] text-[#FF6B6B]',
  'Client Escalation': 'bg-[#F5A623]/15 border-[#F5A623]/30 text-[#F5A623]',
  'Document Discrepancy': 'bg-blue-500/15 border-blue-500/30 text-blue-400',
  'System Issue': 'bg-[#1C1C22] border-[#2A2A32] text-[#A1A1AA]',
};

const STATUS_BADGE: Record<TicketStatus, { label: string; cls: string }> = {
  OPEN: {
    label: 'Open',
    cls: 'bg-[#2A1517] border-[#4A2024] text-[#FF6B6B]',
  },
  WAITING_ON_USER: {
    label: 'Replied',
    cls: 'bg-[#F5A623]/15 border-[#F5A623]/30 text-[#F5A623]',
  },
  CLOSED: {
    label: 'Closed',
    cls: 'bg-[#1C1C22] border-[#2A2A32] text-[#A1A1AA]',
  },
};

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function SupportCenter({
  isAdmin = false,
  clients = [],
  onOpenPolicyEvidence,
}: SupportCenterProps) {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | TicketStatus>('ALL');

  // Create form state
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<TicketCategory>('Guideline Exception');
  const [clientId, setClientId] = useState('');
  const [clauseId, setClauseId] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Reply state
  const [replyBody, setReplyBody] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const loadTickets = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await apiClient.listSupportTickets();
      setTickets(list);
      if (selectedTicket) {
        const refreshed = list.find((t) => t.id === selectedTicket.id) || null;
        setSelectedTicket(refreshed);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load support tickets');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTickets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const counts = useMemo(() => {
    const active = tickets.filter((t) => t.status !== 'CLOSED').length;
    const openOnly = tickets.filter((t) => t.status === 'OPEN').length;
    const waiting = tickets.filter((t) => t.status === 'WAITING_ON_USER').length;
    const closed = tickets.filter((t) => t.status === 'CLOSED').length;
    return { active, openOnly, waiting, closed };
  }, [tickets]);
  const reachedCap = !isAdmin && counts.active >= 3;

  const filteredTickets = useMemo(() => {
    if (statusFilter === 'ALL') return tickets;
    return tickets.filter((t) => t.status === statusFilter);
  }, [tickets, statusFilter]);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !description.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const created = await apiClient.createSupportTicket({
        subject: subject.trim(),
        category,
        client_id: clientId || null,
        clause_id: clauseId.trim() || null,
        description: description.trim(),
      });
      setSubject('');
      setCategory('Guideline Exception');
      setClientId('');
      setClauseId('');
      setDescription('');
      setShowCreateModal(false);
      await loadTickets();
      setSelectedTicket(created);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create ticket');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyBody.trim()) return;
    setSendingReply(true);
    setErrorMsg(null);
    try {
      const updated = await apiClient.replySupportTicket(selectedTicket.id, replyBody.trim());
      setReplyBody('');
      setSelectedTicket(updated);
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not post reply');
    } finally {
      setSendingReply(false);
    }
  };

  const handleStatusChange = async (ticketId: string, nextStatus: TicketStatus) => {
    setErrorMsg(null);
    try {
      const updated = await apiClient.updateSupportTicketStatus(ticketId, nextStatus);
      setSelectedTicket(updated);
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update ticket status');
    }
  };

  return (
    <div className="space-y-4">
      {/* Main Header & Summary Shell (Matches PDF Page 3) */}
      <div className="bg-[#141418] border border-[#232329] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-display font-bold text-[#F4F4F5] tracking-tight">
              {isAdmin ? 'Underwriter Support Escalations' : 'Support'}
            </h1>
            <p className="text-sm text-[#A1A1AA] mt-1">
              {isAdmin
                ? 'Review, reply to, and resolve P2 conditional exceptions or manual override escalations raised by underwriters.'
                : 'Raise an escalation ticket directly to Admins for complex underwriting doubts, P2 conditional exceptions, or guideline clarifications.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {!isAdmin && (
              <span
                className={`text-[11px] font-mono px-2.5 py-1.5 rounded-lg border ${
                  reachedCap
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                    : 'bg-[#16161B] border-[#2A2A32] text-[#A1A1AA]'
                }`}
              >
                ACTIVE: {counts.active}/3
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadTickets()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {!isAdmin && (
              <button
                type="button"
                disabled={reachedCap}
                title={
                  reachedCap
                    ? 'Close an existing ticket individually before opening a new one (max 3 active).'
                    : 'Raise a new escalation ticket'
                }
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#F4F4F5] hover:bg-white text-[#0B0B0D] text-xs font-semibold transition shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Plus className="w-3.5 h-3.5" />
                New ticket
              </button>
            )}
          </div>
        </div>

        {/* Coral-tinted Policy Evidence Assistant Banner */}
        {!isAdmin && (
          <div className="bg-[#1F1415] border border-[#4A2224] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#2A1517] border border-[#4A2024] flex items-center justify-center shrink-0 mt-0.5">
                <Sparkles className="w-4 h-4 text-[#FF6B6B]" />
              </div>
              <div>
                <div className="text-sm font-semibold text-[#F4F4F5]">
                  Stuck on a clause? Check the Policy Evidence Assistant first.
                </div>
                <div className="text-xs text-[#A1A1AA] mt-0.5">
                  Search all 19 IRDAI &amp; NBC underwriting clauses instantly — no waiting for an
                  admin reply.
                </div>
              </div>
            </div>
            {onOpenPolicyEvidence && (
              <button
                type="button"
                onClick={onOpenPolicyEvidence}
                className="text-xs font-semibold text-[#FF6B6B] hover:text-[#FF8585] px-2.5 py-1 rounded-md hover:bg-[#2A1517] transition"
              >
                Open
              </button>
            )}
          </div>
        )}

        {/* 3 Stat Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'OPEN' ? 'ALL' : 'OPEN')}
            className={`text-left rounded-xl p-4 border transition ${
              statusFilter === 'OPEN'
                ? 'bg-[#1B1B21] border-[#E84C3D]/60'
                : 'bg-[#121216] border-[#232329] hover:border-[#3A3A44]'
            }`}
          >
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
              ACTIVE {isAdmin ? '' : '(MAX 3)'}
            </div>
            <div className="text-2xl font-display font-bold text-[#F4F4F5] mt-1.5 tabular-nums">
              {counts.active}
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              setStatusFilter(statusFilter === 'WAITING_ON_USER' ? 'ALL' : 'WAITING_ON_USER')
            }
            className={`text-left rounded-xl p-4 border transition ${
              statusFilter === 'WAITING_ON_USER'
                ? 'bg-[#1B1B21] border-[#F5A623]/60'
                : 'bg-[#121216] border-[#232329] hover:border-[#3A3A44]'
            }`}
          >
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
              WAITING ON YOU
            </div>
            <div className="text-2xl font-display font-bold text-[#F4F4F5] mt-1.5 tabular-nums">
              {counts.waiting}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'CLOSED' ? 'ALL' : 'CLOSED')}
            className={`text-left rounded-xl p-4 border transition ${
              statusFilter === 'CLOSED'
                ? 'bg-[#1B1B21] border-[#3A3A44]'
                : 'bg-[#121216] border-[#232329] hover:border-[#3A3A44]'
            }`}
          >
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
              CLOSED
            </div>
            <div className="text-2xl font-display font-bold text-[#F4F4F5] mt-1.5 tabular-nums">
              {counts.closed}
            </div>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B] rounded-xl px-4 py-3 text-xs">
          {errorMsg}
        </div>
      )}

      {/* Ticket List Rows */}
      <div className="space-y-2">
        {loading ? (
          <div className="bg-[#141418] border border-[#232329] rounded-xl p-8 text-center text-xs text-[#71717A]">
            Loading escalation tickets...
          </div>
        ) : filteredTickets.length === 0 ? (
          <div className="bg-[#141418] border border-[#232329] rounded-xl p-8 text-center space-y-2">
            <MessageSquare className="w-6 h-6 text-[#71717A] mx-auto" />
            <div className="text-sm font-medium text-[#F4F4F5]">No support tickets yet</div>
            <p className="text-xs text-[#71717A]">
              Click <span className="text-[#F4F4F5] font-medium">+ New ticket</span> to escalate a
              guideline exception, roof-age override, or document discrepancy to Admin.
            </p>
          </div>
        ) : (
          filteredTickets.map((ticket) => {
            const st = STATUS_BADGE[ticket.status];
            return (
              <div
                key={ticket.id}
                onClick={() => setSelectedTicket(ticket)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedTicket(ticket);
                  }
                }}
                className="bg-[#141418] hover:bg-[#18181D] border border-[#232329] hover:border-[#3A3A44] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3 cursor-pointer transition"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-mono text-[#71717A]">
                      #{ticket.ticket_number}
                    </span>
                    <span className="text-sm font-semibold text-[#F4F4F5] truncate">
                      {ticket.subject}
                    </span>
                    {ticket.clause_id && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#1C1C22] border border-[#2A2A32] text-[#A1A1AA]">
                        {ticket.clause_id}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-[#71717A] mt-1 flex-wrap">
                    <span>{ticket.category}</span>
                    {ticket.client_name && (
                      <>
                        <span>·</span>
                        <span className="text-[#A1A1AA]">{ticket.client_name}</span>
                      </>
                    )}
                    {isAdmin && (
                      <>
                        <span>·</span>
                        <span>Raised by {ticket.created_by_name}</span>
                      </>
                    )}
                    <span>·</span>
                    <span>
                      {ticket.message_count} {ticket.message_count === 1 ? 'message' : 'messages'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-[11px] font-medium px-2.5 py-0.5 rounded-md border ${CATEGORY_BADGE[ticket.category]}`}
                  >
                    {ticket.category}
                  </span>
                  <span
                    className={`text-[11px] font-medium px-2.5 py-0.5 rounded-md border ${st.cls}`}
                  >
                    {ticket.status === 'CLOSED' && ticket.closed_by_admin ? 'Force Closed' : st.label}
                  </span>
                  {ticket.status !== 'CLOSED' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleStatusChange(ticket.id, 'CLOSED');
                      }}
                      className={`text-[11px] font-medium px-2.5 py-0.5 rounded-md border transition ${
                        isAdmin
                          ? 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/35 text-rose-300'
                          : 'bg-[#16161B] hover:bg-[#1E1E25] border-[#2A2A32] text-[#D4D4D8]'
                      }`}
                    >
                      {isAdmin ? 'Force Close' : 'Close'}
                    </button>
                  )}
                  <span className="text-xs font-mono text-[#71717A] ml-1">
                    {formatDate(ticket.updated_at)}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Create Ticket Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#141418] border border-[#2A2A32] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#232329] flex items-center justify-between">
              <div>
                <h2 className="text-sm font-display font-bold text-[#F4F4F5]">
                  New Underwriting Escalation Ticket
                </h2>
                <p className="text-[11px] text-[#71717A]">
                  Persisted directly to Admin support queue with full audit trail.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 rounded-lg text-[#71717A] hover:text-[#F4F4F5] hover:bg-[#1E1E25]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTicket} className="p-5 space-y-4">
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-[#A1A1AA] mb-1.5">
                  Subject *
                </label>
                <input
                  type="text"
                  required
                  minLength={4}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g., Clarification Required — Peenya Garment Unit CL-4.2 Roof Override"
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0B0D] border border-[#2A2A32] focus:border-[#E84C3D] focus:outline-none text-xs text-[#F4F4F5]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[#A1A1AA] mb-1.5">
                    Category *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as TicketCategory)}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B0B0D] border border-[#2A2A32] focus:border-[#E84C3D] focus:outline-none text-xs text-[#F4F4F5]"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[#A1A1AA] mb-1.5">
                    Clause ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={clauseId}
                    onChange={(e) => setClauseId(e.target.value)}
                    placeholder="e.g., CL-4.2"
                    className="w-full px-3 py-2 rounded-lg bg-[#0B0B0D] border border-[#2A2A32] focus:border-[#E84C3D] focus:outline-none text-xs font-mono text-[#F4F4F5]"
                  />
                </div>
              </div>

              {clients.length > 0 && (
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[#A1A1AA] mb-1.5">
                    Linked Client (Optional)
                  </label>
                  <select
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B0B0D] border border-[#2A2A32] focus:border-[#E84C3D] focus:outline-none text-xs text-[#F4F4F5]"
                  >
                    <option value="">No specific client</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.display_name} {c.latest_risk_tier ? `(${c.latest_risk_tier})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-[#A1A1AA] mb-1.5">
                  Description *
                </label>
                <textarea
                  required
                  minLength={8}
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe the underwriting exception, supporting inspection facts, or clarification needed..."
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0B0D] border border-[#2A2A32] focus:border-[#E84C3D] focus:outline-none text-xs text-[#F4F4F5] resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg bg-[#16161B] hover:bg-[#1E1E25] border border-[#2A2A32] text-xs font-medium text-[#A1A1AA]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-[#E84C3D] hover:bg-[#FF5A4E] text-white text-xs font-semibold transition disabled:opacity-50"
                >
                  {submitting ? 'Submitting...' : 'Submit Ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Ticket Thread Drawer / Modal */}
      {selectedTicket && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end">
          <div className="bg-[#111114] border-l border-[#232329] w-full max-w-xl h-full flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-[#232329] flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-mono text-[#71717A]">
                    #{selectedTicket.ticket_number}
                  </span>
                  <span
                    className={`text-[10px] font-medium px-2 py-0.5 rounded border ${STATUS_BADGE[selectedTicket.status].cls}`}
                  >
                    {STATUS_BADGE[selectedTicket.status].label}
                  </span>
                  <span
                    className={`text-[10px] font-medium px-2 py-0.5 rounded border ${CATEGORY_BADGE[selectedTicket.category]}`}
                  >
                    {selectedTicket.category}
                  </span>
                  {selectedTicket.clause_id && (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#1C1C22] border border-[#2A2A32] text-[#A1A1AA]">
                      {selectedTicket.clause_id}
                    </span>
                  )}
                </div>
                <h2 className="text-sm font-display font-bold text-[#F4F4F5] mt-1.5">
                  {selectedTicket.subject}
                </h2>
                <div className="text-[11px] text-[#71717A] mt-0.5">
                  Raised by {selectedTicket.created_by_name}
                  {selectedTicket.client_name ? ` · Client: ${selectedTicket.client_name}` : ''} ·{' '}
                  {formatDate(selectedTicket.created_at)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTicket(null)}
                className="p-1.5 rounded-lg text-[#71717A] hover:text-[#F4F4F5] hover:bg-[#1E1E25]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Admin / User Status Action Bar */}
            <div className="px-5 py-2.5 bg-[#141418] border-b border-[#232329] flex items-center justify-between gap-2">
              <div className="text-[11px] text-[#A1A1AA] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#71717A]" />
                Updated {formatDate(selectedTicket.updated_at)}
              </div>
              <div className="flex items-center gap-2">
                {selectedTicket.status !== 'CLOSED' ? (
                  <button
                    type="button"
                    onClick={() => void handleStatusChange(selectedTicket.id, 'CLOSED')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition ${
                      isAdmin
                        ? 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/35 text-rose-300'
                        : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/30 text-[#22C55E]'
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    {isAdmin ? 'Force Close' : 'Close Ticket'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleStatusChange(selectedTicket.id, 'OPEN')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1C1C22] hover:bg-[#24242B] border border-[#2A2A32] text-[#F4F4F5] text-[11px] font-medium transition"
                  >
                    Reopen Ticket
                  </button>
                )}
              </div>
            </div>

            {/* Thread Messages */}
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {selectedTicket.messages.map((msg) => {
                const isFromAdmin = msg.sender_role === 'ADMIN';
                return (
                  <div
                    key={msg.id}
                    className={`rounded-xl p-3.5 border ${
                      isFromAdmin
                        ? 'bg-[#1F1415] border-[#4A2224]'
                        : 'bg-[#141418] border-[#232329]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[#F4F4F5]">
                          {msg.sender_name}
                        </span>
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                            isFromAdmin
                              ? 'bg-[#2A1517] text-[#FF6B6B]'
                              : 'bg-[#1C1C22] text-[#A1A1AA]'
                          }`}
                        >
                          {msg.sender_role}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-[#71717A]">
                        {formatDate(msg.created_at)}
                      </span>
                    </div>
                    <p className="text-xs text-[#D4D4D8] whitespace-pre-wrap leading-relaxed">
                      {msg.body}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Reply Composer */}
            <form
              onSubmit={handleSendReply}
              className="p-4 border-t border-[#232329] bg-[#141418] flex items-end gap-2"
            >
              <textarea
                rows={2}
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder={
                  isAdmin
                    ? 'Write an admin decision, override note, or guideline clarification...'
                    : 'Add follow-up context or supporting details...'
                }
                className="flex-1 px-3 py-2 rounded-lg bg-[#0B0B0D] border border-[#2A2A32] focus:border-[#E84C3D] focus:outline-none text-xs text-[#F4F4F5] resize-none"
              />
              <button
                type="submit"
                disabled={sendingReply || !replyBody.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#E84C3D] hover:bg-[#FF5A4E] text-white text-xs font-semibold transition disabled:opacity-40"
              >
                <Send className="w-3.5 h-3.5" />
                Reply
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
