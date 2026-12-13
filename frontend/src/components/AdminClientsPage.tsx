import React, { useMemo, useState } from 'react';
import {
  Building2,
  Edit3,
  FileJson,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { ClientSummary, User } from '../types/omniRisk';
import { JsonImportModal } from './JsonImportModal';

interface AdminClientsPageProps {
  clients: ClientSummary[];
  users: User[];
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

export const AdminClientsPage: React.FC<AdminClientsPageProps> = ({
  clients,
  users,
  onRefresh,
  onError,
  onSuccess,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showJsonImport, setShowJsonImport] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUnderwriterId, setNewUnderwriterId] = useState('');
  const [creating, setCreating] = useState(false);

  const [editingClient, setEditingClient] = useState<ClientSummary | null>(null);
  const [editName, setEditName] = useState('');
  const [editUnderwriterId, setEditUnderwriterId] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const underwriters = useMemo(
    () => users.filter((u) => !u.is_terminated),
    [users]
  );

  const filteredClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        (c.file_id || '').toLowerCase().includes(q) ||
        c.display_name.toLowerCase().includes(q) ||
        (c.underwriter_name || '').toLowerCase().includes(q) ||
        (c.underwriter_email || '').toLowerCase().includes(q)
    );
  }, [clients, searchQuery]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const created = await apiClient.createClient(newName.trim(), newUnderwriterId || null);
      setNewName('');
      setNewUnderwriterId('');
      setShowCreateModal(false);
      await onRefresh();
      onSuccess(`Client created & assigned with 15-digit File ID ${created.file_id}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create client.');
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (c: ClientSummary) => {
    setEditingClient(c);
    setEditName(c.display_name);
    setEditUnderwriterId(c.underwriter_id);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClient || !editName.trim()) return;
    setSavingEdit(true);
    try {
      const updated = await apiClient.updateClient(editingClient.id, {
        display_name: editName.trim(),
        underwriter_id: editUnderwriterId,
      });
      const reassigned = editUnderwriterId !== editingClient.underwriter_id;
      setEditingClient(null);
      await onRefresh();
      onSuccess(
        reassigned
          ? `Client reassigned — new 15-digit File ID issued: ${updated.file_id}.`
          : `Client "${updated.display_name}" updated.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update client.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (c: ClientSummary) => {
    if (!window.confirm(`Delete client "${c.display_name}" (File ID: ${c.file_id}) and its isolated documents?`)) {
      return;
    }
    try {
      await apiClient.deleteClient(c.id);
      await onRefresh();
      onSuccess(`Deleted client "${c.display_name}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete client.');
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D] mb-1">
            ADMINISTRATION
          </p>
          <h1 className="text-2xl font-bold text-[#F4F4F6] tracking-tight">Clients & Assignments</h1>
          <p className="text-xs text-[#9E9EA8] mt-1">
            Only Admins can create, edit, delete, and assign Indian client workspaces. Every assignment generates a unique 15-digit File ID.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowJsonImport(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#2A2A32] bg-[#16161B] hover:bg-[#1E1E25] px-4 py-2 text-xs font-semibold text-[#F4F4F6] transition"
          >
            <FileJson className="h-3.5 w-3.5 text-[#E84C3D]" />
            Import JSON
          </button>
          <button
            type="button"
            onClick={() => {
              if (!newUnderwriterId && underwriters.length > 0) {
                const firstUw = underwriters.find((u) => u.role === 'UNDERWRITER') || underwriters[0];
                setNewUnderwriterId(firstUw.id);
              }
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#E84C3D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d64133] transition"
          >
            <Plus className="h-3.5 w-3.5" />
            New Client & Assign
          </button>
        </div>
      </div>

      {/* Instant 15-Digit File ID Search Bar */}
      <div className="rounded-xl border border-[#232329] bg-[#141418] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[260px]">
          <Search className="h-4 w-4 text-[#7C7C88] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Instant search by 15-digit File ID, client name, or underwriter..."
            className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] pl-10 pr-9 py-2 text-xs text-[#F4F4F6] placeholder-[#6E6E78] focus:border-[#E84C3D] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7C7C88] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="text-xs text-[#9E9EA8]">
          Showing <span className="font-semibold text-[#F4F4F6]">{filteredClients.length}</span> of {clients.length} client files
        </div>
      </div>

      {/* Clients Table */}
      <div className="rounded-xl border border-[#232329] bg-[#141418] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#232329] bg-[#111114] text-[10px] font-semibold uppercase tracking-wider text-[#7C7C88]">
              <tr>
                <th className="px-4 py-3">15-Digit File ID</th>
                <th className="px-4 py-3">Client / Entity</th>
                <th className="px-4 py-3">Assigned Underwriter</th>
                <th className="px-4 py-3">Onboarding</th>
                <th className="px-4 py-3">Latest Tier</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232329]">
              {filteredClients.map((c) => (
                <tr key={c.id} className="hover:bg-[#19191E] transition-colors">
                  <td className="px-4 py-3 font-mono text-[11px] font-semibold text-[#E84C3D]">
                    {c.file_id || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Building2 className="h-3.5 w-3.5 text-[#7C7C88] shrink-0" />
                      <span className="font-semibold text-[#F4F4F6]">{c.display_name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5 text-[#D1D1D6]">
                      <UserCheck className="h-3.5 w-3.5 text-[#3B82F6]" />
                      <span>{c.underwriter_name || c.underwriter_email || c.underwriter_id}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[#9E9EA8]">
                    {c.completed_steps}/4 steps {c.skipped_steps > 0 ? `(${c.skipped_steps} skipped)` : ''}
                  </td>
                  <td className="px-4 py-3">
                    {c.latest_risk_tier ? (
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          c.latest_risk_tier === 'Low'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : c.latest_risk_tier === 'Moderate'
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-rose-500/15 text-rose-400'
                        }`}
                      >
                        {c.latest_risk_tier} {c.latest_irdai_product ? `· ${c.latest_irdai_product}` : ''}
                      </span>
                    ) : (
                      <span className="text-[#6E6E78]">Not assessed</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(c)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#232329] bg-[#1A1A20] px-2.5 py-1 text-[11px] font-medium text-[#D1D1D6] hover:border-[#3B82F6]/60 hover:text-white"
                      >
                        <Edit3 className="h-3 w-3" />
                        Edit / Reassign
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(c)}
                        className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3 w-3" />
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredClients.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-xs text-[#7C7C88]">
                    No clients matched that File ID or query.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create & Assign Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#232329] bg-[#141418] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-[#F4F4F6]">Create & Assign Client File</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-[#7C7C88] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#9E9EA8] mb-1.5">
                  Client / Insured Legal Name
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Cauvery Precision Forgings Pvt Ltd"
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#9E9EA8] mb-1.5">
                  Assign to Underwriter
                </label>
                <select
                  value={newUnderwriterId}
                  onChange={(e) => setNewUnderwriterId(e.target.value)}
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                >
                  {underwriters.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} ({u.designation}) — {u.email}
                    </option>
                  ))}
                </select>
                <p className="mt-1.5 text-[11px] text-[#7C7C88]">
                  A unique 15-digit numeric File ID is automatically generated upon assignment.
                </p>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-[#232329] px-3.5 py-2 text-xs text-[#9E9EA8] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-[#E84C3D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d64133] disabled:opacity-50"
                >
                  {creating ? 'Creating...' : 'Create & Issue File ID'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit & Reassign Modal */}
      {editingClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#232329] bg-[#141418] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-[#F4F4F6]">Edit / Reassign Client</h3>
                <p className="text-[11px] font-mono text-[#E84C3D] mt-0.5">
                  Current File ID: {editingClient.file_id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingClient(null)}
                className="text-[#7C7C88] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#9E9EA8] mb-1.5">
                  Client Legal Name
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#9E9EA8] mb-1.5">
                  Assigned Underwriter
                </label>
                <select
                  value={editUnderwriterId}
                  onChange={(e) => setEditUnderwriterId(e.target.value)}
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                >
                  {underwriters.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} ({u.designation}) — {u.email}
                    </option>
                  ))}
                </select>
                {editUnderwriterId !== editingClient.underwriter_id && (
                  <p className="mt-1.5 text-[11px] text-amber-400">
                    Reassigning to a different underwriter will generate a fresh 15-digit File ID.
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingClient(null)}
                  className="rounded-lg border border-[#232329] px-3.5 py-2 text-xs text-[#9E9EA8] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-[#E84C3D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d64133] disabled:opacity-50"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showJsonImport && (
        <JsonImportModal
          users={underwriters}
          onClose={() => setShowJsonImport(false)}
          onImported={async (res) => {
            setShowJsonImport(false);
            await onRefresh();
            onSuccess(`Imported JSON client "${res.client.display_name}" with 15-digit File ID ${res.client.file_id}.`);
          }}
        />
      )}
    </div>
  );
};
