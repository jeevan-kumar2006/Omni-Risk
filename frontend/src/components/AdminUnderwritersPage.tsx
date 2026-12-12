import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Edit3,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { UnderwriterActivity, User } from '../types/omniRisk';

interface AdminUnderwritersPageProps {
  users: User[];
  currentAdminId: string;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

export const AdminUnderwritersPage: React.FC<AdminUnderwritersPageProps> = ({
  users,
  currentAdminId,
  onRefresh,
  onError,
  onSuccess,
}) => {
  const [showAdd, setShowAdd] = useState(false);
  const [addName, setAddName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addPassword, setAddPassword] = useState('');
  const [addDesignation, setAddDesignation] = useState('Junior Underwriter');
  const [adding, setAdding] = useState(false);

  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editDesignation, setEditDesignation] = useState('Junior Underwriter');
  const [savingEdit, setSavingEdit] = useState(false);

  const [flagTarget, setFlagTarget] = useState<User | null>(null);
  const [flagReason, setFlagReason] = useState('');
  const [savingFlag, setSavingFlag] = useState(false);

  const [activity, setActivity] = useState<UnderwriterActivity | null>(null);
  const [loadingActivity, setLoadingActivity] = useState(false);

  const sortedUsers = useMemo(
    () =>
      [...users].sort((a, b) => {
        if (a.role !== b.role) return a.role === 'UNDERWRITER' ? -1 : 1;
        return a.full_name.localeCompare(b.full_name);
      }),
    [users]
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdding(true);
    try {
      await apiClient.createUser({
        full_name: addName.trim(),
        email: addEmail.trim(),
        password: addPassword,
        role: 'UNDERWRITER',
        designation: addDesignation.trim() || 'Junior Underwriter',
      });
      setShowAdd(false);
      setAddName('');
      setAddEmail('');
      setAddPassword('');
      setAddDesignation('Junior Underwriter');
      await onRefresh();
      onSuccess('Created new Junior Underwriter account.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create underwriter.');
    } finally {
      setAdding(false);
    }
  };

  const openEdit = (u: User) => {
    setEditingUser(u);
    setEditName(u.full_name);
    setEditEmail(u.email);
    setEditPassword('');
    setEditDesignation(u.designation || (u.role === 'ADMIN' ? 'Admin' : 'Junior Underwriter'));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingEdit(true);
    try {
      await apiClient.updateUser(editingUser.id, {
        full_name: editName.trim(),
        email: editEmail.trim(),
        designation: editDesignation.trim(),
        ...(editPassword.trim() ? { password: editPassword } : {}),
      });
      setEditingUser(null);
      await onRefresh();
      onSuccess(`Updated account for ${editName.trim()}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update underwriter.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleFlag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flagTarget) return;
    setSavingFlag(true);
    try {
      const nextFlag = !flagTarget.is_flagged_for_termination;
      await apiClient.updateUser(flagTarget.id, {
        is_flagged_for_termination: nextFlag,
        termination_reason: nextFlag ? flagReason.trim() || 'Workflow misuse / repeated returns' : null,
      });
      setFlagTarget(null);
      setFlagReason('');
      await onRefresh();
      onSuccess(
        nextFlag
          ? `Flagged ${flagTarget.full_name} for termination review.`
          : `Cleared termination flag for ${flagTarget.full_name}.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update termination flag.');
    } finally {
      setSavingFlag(false);
    }
  };

  const handleTerminate = async (u: User) => {
    const nextState = !u.is_terminated;
    const msg = nextState
      ? `Terminate & immediately revoke login/API access for "${u.full_name}"?`
      : `Restore access for "${u.full_name}"?`;
    if (!window.confirm(msg)) return;
    try {
      await apiClient.updateUser(u.id, {
        is_terminated: nextState,
        ...(nextState ? { is_flagged_for_termination: true } : {}),
      });
      await onRefresh();
      if (activity && activity.user_id === u.id) {
        const refreshed = await apiClient.getUnderwriterActivity(u.id);
        setActivity(refreshed);
      }
      onSuccess(nextState ? `Terminated & revoked access for ${u.full_name}.` : `Restored ${u.full_name}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update termination status.');
    }
  };

  const handleDelete = async (u: User) => {
    if (
      !window.confirm(
        `Permanently delete "${u.full_name}" (${u.email})? Existing client files will be reassigned safely to Admin and their JWT access revoked immediately.`
      )
    ) {
      return;
    }
    try {
      await apiClient.deleteUser(u.id);
      if (activity?.user_id === u.id) setActivity(null);
      await onRefresh();
      onSuccess(`Deleted ${u.full_name} and reassigned owned clients safely.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete user.');
    }
  };

  const inspectActivity = async (u: User) => {
    setLoadingActivity(true);
    try {
      const data = await apiClient.getUnderwriterActivity(u.id);
      setActivity(data);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not load underwriter activity.');
    } finally {
      setLoadingActivity(false);
    }
  };

  const maxWeeklyBar = useMemo(() => {
    if (!activity) return 1;
    return Math.max(1, ...activity.weekly_activity.map((d) => d.count));
  }, [activity]);

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D] mb-1">
            TEAM & MISUSE CONTROLS
          </p>
          <h1 className="text-2xl font-bold text-[#F4F4F6] tracking-tight">Underwriters & Activity</h1>
          <p className="text-xs text-[#9E9EA8] mt-1">
            Add or edit Junior Underwriter credentials, inspect per-underwriter activity and returned-for-recheck logs, flag for termination, or revoke access.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#E84C3D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d64133] transition"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Underwriter
        </button>
      </div>

      {/* Users Table */}
      <div className="rounded-xl border border-[#232329] bg-[#141418] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#232329] bg-[#111114] text-[10px] font-semibold uppercase tracking-wider text-[#7C7C88]">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Designation</th>
                <th className="px-4 py-3">Clients / Runs</th>
                <th className="px-4 py-3">Governance State</th>
                <th className="px-4 py-3 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232329]">
              {sortedUsers.map((u) => {
                const isSelf = u.id === currentAdminId;
                return (
                  <tr
                    key={u.id}
                    onClick={() => inspectActivity(u)}
                    className="cursor-pointer hover:bg-[#19191E] transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="h-8 w-8 rounded-full overflow-hidden border border-[#2A2A32] bg-[#1F1F26] flex items-center justify-center text-[11px] font-bold text-[#F4F4F6] shrink-0">
                          {u.avatar_url ? (
                            <img src={u.avatar_url} alt={u.full_name} className="h-full w-full object-cover" />
                          ) : (
                            u.full_name
                              .split(' ')
                              .map((s) => s[0])
                              .join('')
                              .slice(0, 2)
                              .toUpperCase()
                          )}
                        </div>
                        <div>
                          <div className="font-semibold text-[#F4F4F6]">{u.full_name}</div>
                          <div className="text-[11px] text-[#7C7C88]">{u.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                          u.role === 'ADMIN'
                            ? 'bg-[#E84C3D]/15 text-[#E84C3D]'
                            : 'bg-[#3B82F6]/15 text-[#60A5FA]'
                        }`}
                      >
                        <UserCheck className="h-3 w-3" />
                        {u.designation || (u.role === 'ADMIN' ? 'Admin' : 'Junior Underwriter')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#D1D1D6]">
                      {u.client_count} files · {u.assessment_count} runs
                    </td>
                    <td className="px-4 py-3">
                      {u.is_terminated ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2.5 py-0.5 text-[10px] font-bold text-rose-400">
                          <Ban className="h-3 w-3" />
                          Terminated
                        </span>
                      ) : u.is_flagged_for_termination ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
                          <AlertTriangle className="h-3 w-3" />
                          Flagged
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" />
                          Active
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => inspectActivity(u)}
                          className="rounded-md border border-[#232329] bg-[#1A1A20] px-2.5 py-1 text-[11px] text-[#D1D1D6] hover:text-white"
                        >
                          Activity
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#232329] bg-[#1A1A20] px-2.5 py-1 text-[11px] text-[#D1D1D6] hover:border-[#3B82F6]/50 hover:text-white"
                        >
                          <Edit3 className="h-3 w-3" />
                          Edit
                        </button>
                        {!isSelf && u.role !== 'ADMIN' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setFlagTarget(u);
                                setFlagReason(u.termination_reason || '');
                              }}
                              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                                u.is_flagged_for_termination
                                  ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                              }`}
                            >
                              <ShieldAlert className="h-3 w-3" />
                              {u.is_flagged_for_termination ? 'Unflag' : 'Flag'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTerminate(u)}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
                            >
                              <Ban className="h-3 w-3" />
                              {u.is_terminated ? 'Restore' : 'Terminate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(u)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#232329] bg-[#1A1A20] px-2 py-1 text-[11px] text-rose-400 hover:border-rose-500/50"
                              title="Delete underwriter"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Activity Inspector Drawer/Panel */}
      {(loadingActivity || activity) && (
        <div className="rounded-xl border border-[#232329] bg-[#141418] p-5 space-y-5">
          {loadingActivity ? (
            <div className="text-xs text-[#9E9EA8]">Loading underwriter activity report...</div>
          ) : (
            activity && (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#232329] pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-bold text-[#F4F4F6]">{activity.full_name}</h2>
                      <span className="rounded-full bg-[#3B82F6]/15 px-2.5 py-0.5 text-[10px] font-semibold text-[#60A5FA]">
                        {activity.designation}
                      </span>
                      {activity.is_flagged_for_termination && (
                        <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          Flagged for Termination
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#7C7C88] mt-0.5">{activity.email}</p>
                    {activity.termination_reason && (
                      <p className="text-xs text-amber-300 mt-1">
                        Termination / Misuse Flag Note: {activity.termination_reason}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActivity(null)}
                    className="rounded-lg border border-[#232329] px-2.5 py-1 text-xs text-[#9E9EA8] hover:text-white"
                  >
                    Close Inspector
                  </button>
                </div>

                {/* 5 Summary Stat Cards */}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <div className="rounded-lg border border-[#232329] bg-[#0B0B0D] p-3">
                    <div className="text-[10px] uppercase tracking-wider text-[#7C7C88]">Assigned Clients</div>
                    <div className="text-xl font-bold text-[#F4F4F6] mt-1">{activity.assigned_clients}</div>
                  </div>
                  <div className="rounded-lg border border-[#232329] bg-[#0B0B0D] p-3">
                    <div className="text-[10px] uppercase tracking-wider text-[#7C7C88]">Assessments Run</div>
                    <div className="text-xl font-bold text-[#3B82F6] mt-1">{activity.completed_assessments}</div>
                  </div>
                  <div className="rounded-lg border border-[#232329] bg-[#0B0B0D] p-3">
                    <div className="text-[10px] uppercase tracking-wider text-[#7C7C88]">Files Submitted</div>
                    <div className="text-xl font-bold text-emerald-400 mt-1">{activity.submitted_files}</div>
                  </div>
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                    <div className="text-[10px] uppercase tracking-wider text-amber-300">Returned for Recheck</div>
                    <div className="text-xl font-bold text-amber-400 mt-1">{activity.returned_count}</div>
                  </div>
                  <div className="rounded-lg border border-[#232329] bg-[#0B0B0D] p-3">
                    <div className="text-[10px] uppercase tracking-wider text-[#7C7C88]">Compliance Score</div>
                    <div className="text-xl font-bold text-[#F4F4F6] mt-1">{activity.compliance_score_pct}%</div>
                  </div>
                </div>

                {/* 7-day Activity Bar Chart + Returned File IDs */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-lg border border-[#232329] bg-[#0B0B0D] p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9E9EA8] mb-3">
                      7-Day Assessment Activity
                    </div>
                    <div className="flex items-end gap-2 h-28 pt-2">
                      {activity.weekly_activity.map((pt) => {
                        const total = pt.count;
                        const pct = Math.max(8, Math.round((total / maxWeeklyBar) * 100));
                        return (
                          <div key={pt.date} className="flex-1 flex flex-col items-center gap-1.5">
                            <div className="w-full h-20 flex items-end justify-center">
                              <div
                                title={`${pt.label}: ${pt.count} assessments`}
                                style={{ height: `${total === 0 ? 6 : pct}%` }}
                                className={`w-full max-w-[26px] rounded-t transition-all ${
                                  total > 0 ? 'bg-[#3B82F6]' : 'bg-[#232329]'
                                }`}
                              />
                            </div>
                            <span className="text-[10px] text-[#7C7C88]">{pt.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-lg border border-[#232329] bg-[#0B0B0D] p-4 space-y-2">
                    <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                      <RotateCcw className="h-3.5 w-3.5" />
                      Returned-for-Recheck File IDs ({activity.returned_items.length})
                    </div>
                    {activity.returned_items.length === 0 ? (
                      <p className="text-xs text-[#7C7C88] pt-2">Zero returned submissions for this underwriter.</p>
                    ) : (
                      <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
                        {activity.returned_items.map((item) => (
                          <div
                            key={item.submission_id}
                            className="rounded border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[#F4F4F6]">{item.client_name}</span>
                              {item.file_id && (
                                <span className="font-mono text-[10px] text-[#E84C3D]">#{item.file_id}</span>
                              )}
                            </div>
                            {item.admin_notes && (
                              <p className="text-[11px] text-amber-200 mt-1">{item.admin_notes}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )
          )}
        </div>
      )}

      {/* Add Underwriter Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#232329] bg-[#141418] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-[#F4F4F6]">Add Junior Underwriter</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="text-[#7C7C88] hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleAdd} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-semibold uppercase text-[#9E9EA8] mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  placeholder="Rohan Kulkarni"
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase text-[#9E9EA8] mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={addEmail}
                  onChange={(e) => setAddEmail(e.target.value)}
                  placeholder="rohan.underwriter@omnirisk.in"
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase text-[#9E9EA8] mb-1">Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={addPassword}
                  onChange={(e) => setAddPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase text-[#9E9EA8] mb-1">Designation Tag</label>
                <input
                  type="text"
                  required
                  value={addDesignation}
                  onChange={(e) => setAddDesignation(e.target.value)}
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="rounded-lg border border-[#232329] px-3.5 py-2 text-xs text-[#9E9EA8]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adding}
                  className="rounded-lg bg-[#E84C3D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d64133] disabled:opacity-50"
                >
                  {adding ? 'Adding...' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Credentials Modal (Admin-only Email & Password Control) */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#232329] bg-[#141418] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-[#F4F4F6]">Edit Account Credentials</h3>
              <button type="button" onClick={() => setEditingUser(null)} className="text-[#7C7C88] hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-semibold uppercase text-[#9E9EA8] mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase text-[#9E9EA8] mb-1">
                  Email (Admin-Locked)
                </label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase text-[#9E9EA8] mb-1">
                  New Password (leave blank to keep current)
                </label>
                <input
                  type="password"
                  minLength={6}
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase text-[#9E9EA8] mb-1">Designation</label>
                <input
                  type="text"
                  required
                  value={editDesignation}
                  onChange={(e) => setEditDesignation(e.target.value)}
                  className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-lg border border-[#232329] px-3.5 py-2 text-xs text-[#9E9EA8]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-[#E84C3D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d64133] disabled:opacity-50"
                >
                  {savingEdit ? 'Saving...' : 'Update Credentials'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Flag for Termination Modal */}
      {flagTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#232329] bg-[#141418] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-[#F4F4F6]">
                {flagTarget.is_flagged_for_termination ? 'Update / Clear Termination Flag' : 'Flag for Termination'}
              </h3>
              <button type="button" onClick={() => setFlagTarget(null)} className="text-[#7C7C88] hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[#9E9EA8] mb-4">
              Account: <span className="text-[#F4F4F6] font-semibold">{flagTarget.full_name}</span> ({flagTarget.email})
            </p>
            <form onSubmit={handleToggleFlag} className="space-y-4">
              {!flagTarget.is_flagged_for_termination && (
                <div>
                  <label className="block text-[11px] font-semibold uppercase text-[#9E9EA8] mb-1">
                    Misuse / Poor Workflow Reason
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={flagReason}
                    onChange={(e) => setFlagReason(e.target.value)}
                    placeholder="e.g., Multiple returns for unverified Fire NOC & skipped engineering reports."
                    className="w-full rounded-lg border border-[#232329] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F4F4F6] focus:border-[#E84C3D] focus:outline-none"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFlagTarget(null)}
                  className="rounded-lg border border-[#232329] px-3.5 py-2 text-xs text-[#9E9EA8]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingFlag}
                  className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-black hover:bg-amber-400 disabled:opacity-50"
                >
                  {savingFlag
                    ? 'Saving...'
                    : flagTarget.is_flagged_for_termination
                    ? 'Clear Termination Flag'
                    : 'Flag Underwriter'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
