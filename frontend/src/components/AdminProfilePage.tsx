import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Building2,
  Camera,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { apiClient } from '../api/client';
import type { AdminProfileStats, User } from '../types/omniRisk';
import { compressImageToAvatarDataUrl } from '../utils/avatarUtils';

type RangeMode = 'week' | 'month' | 'custom';

interface AdminProfilePageProps {
  user: User;
  stats: AdminProfileStats | null;
  onUserUpdated: (nextUser: User) => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

export const AdminProfilePage: React.FC<AdminProfilePageProps> = ({
  user,
  stats: initialStats,
  onUserUpdated,
  onError,
  onSuccess,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [rangeMode, setRangeMode] = useState<RangeMode>('week');
  const [customDays, setCustomDays] = useState(14);
  const [stats, setStats] = useState<AdminProfileStats | null>(initialStats);
  const [loadingStats, setLoadingStats] = useState(false);
  const [ringMounted, setRingMounted] = useState(false);
  const [hoveredReviewIdx, setHoveredReviewIdx] = useState<number | null>(null);
  const [hoveredCreatedIdx, setHoveredCreatedIdx] = useState<number | null>(null);

  const rangeDays = rangeMode === 'week' ? 7 : rangeMode === 'month' ? 30 : customDays;

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setRingMounted(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const loadRangeStats = async (days: number) => {
    setLoadingStats(true);
    try {
      const fresh = await apiClient.getAdminProfileStats(days);
      setStats(fresh);
    } catch {
      // keep existing stats on transient error
    } finally {
      setLoadingStats(false);
    }
  };

  useEffect(() => {
    void loadRangeStats(rangeDays);
  }, [rangeDays]);

  const initials = user.full_name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await compressImageToAvatarDataUrl(file);
      const updated = await apiClient.updateAvatar(dataUrl);
      onUserUpdated(updated);
      onSuccess('Admin profile photo saved permanently.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save profile photo.');
    } finally {
      setUploading(false);
    }
  };

  const filesApproved = stats?.files_approved ?? 0;
  const filesReturned = stats?.files_returned ?? 0;
  const totalReviewed = stats?.total_submissions_reviewed ?? filesApproved + filesReturned;
  const clientsCreated = stats?.clients_created_assigned ?? 0;
  const assignedClients = stats?.assigned_clients_count ?? clientsCreated;
  const approvalRatePct = Math.min(
    100,
    Math.max(
      0,
      Math.round(
        stats?.approval_rate_pct ??
          (totalReviewed > 0 ? (filesApproved / totalReviewed) * 100 : 0)
      )
    )
  );
  const returnedSharePct =
    totalReviewed > 0 ? Math.round((filesReturned / totalReviewed) * 100) : 0;
  const assignmentCoveragePct =
    clientsCreated > 0 ? Math.min(100, Math.round((assignedClients / clientsCreated) * 100)) : 0;

  // Animated SVG circular progress ring math
  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference - (approvalRatePct / 100) * circumference;
  const strokeDashoffset = ringMounted ? targetOffset : circumference;

  const series = stats?.daily_activity ?? [];
  const maxReviewTotal = Math.max(
    1,
    ...series.map((d) => d.approved_count + d.returned_count)
  );
  const maxCreated = Math.max(1, ...series.map((d) => d.clients_created_count));
  const joinedYear = user.created_at ? new Date(user.created_at).getFullYear() : 2026;

  return (
    <div className="space-y-5">
      {/* Top Full-Width Hero Profile Card */}
      <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-wrap items-center justify-between gap-5">
        <div className="flex items-center gap-4 min-w-0">
          <div className="relative group shrink-0">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="h-16 w-16 rounded-full overflow-hidden border-2 border-[#E84C3D]/70 bg-[#1B1B22] flex items-center justify-center text-lg font-display font-bold text-[#F4F4F6] relative focus:outline-none transition"
              title="Click to upload profile picture"
            >
              {user.avatar_url ? (
                <img src={user.avatar_url} alt={user.full_name} className="h-full w-full object-cover" />
              ) : (
                initials
              )}
              <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                <Camera className="h-4 w-4 text-white" />
              </span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handlePhotoChange}
              className="hidden"
            />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-display font-bold text-[#F4F4F5] truncate">
                {user.full_name}
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E84C3D]/15 border border-[#E84C3D]/35 px-2.5 py-0.5 text-[10px] font-semibold text-[#FF6B6B]">
                <ShieldCheck className="h-3 w-3" />
                {user.designation || 'Admin'}
              </span>
              <span className="text-xs text-[#71717A] font-mono">joined {joinedYear}</span>
            </div>
            <p className="text-xs text-[#A1A1AA] mt-0.5 truncate">{user.email}</p>
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-mono text-[#FF6B6B] hover:underline"
            >
              <Camera className="h-3 w-3" />
              {uploading ? 'Saving photo...' : 'Upload circular photo'}
            </button>
          </div>
        </div>

        {/* 4 Compact Stat Boxes + Animated Coral SVG Ring */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-[#111114] border border-[#232329] rounded-xl px-3.5 py-2.5 min-w-[104px]">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
              CLIENTS CREATED
            </div>
            <div className="text-xl font-display font-bold text-[#F4F4F5] mt-1 tabular-nums">
              {clientsCreated}
            </div>
          </div>

          <div className="bg-[#111114] border border-[#232329] rounded-xl px-3.5 py-2.5 min-w-[104px]">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
              FILES APPROVED
            </div>
            <div className="text-xl font-display font-bold text-[#22C55E] mt-1 tabular-nums">
              {filesApproved}
            </div>
          </div>

          <div className="bg-[#111114] border border-[#232329] rounded-xl px-3.5 py-2.5 min-w-[104px]">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
              RETURNED
            </div>
            <div className="text-xl font-display font-bold text-[#F5A623] mt-1 tabular-nums">
              {filesReturned}
            </div>
          </div>

          <div className="bg-[#111114] border border-[#232329] rounded-xl px-3.5 py-2 flex items-center justify-between gap-2.5 min-w-[138px]">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                APPROVAL RATE
              </div>
              <div className="text-lg font-display font-bold text-[#F4F4F5] mt-0.5 tabular-nums">
                {approvalRatePct}%
              </div>
            </div>
            <svg width="44" height="44" viewBox="0 0 44 44" className="-rotate-90 shrink-0">
              <circle
                cx="22"
                cy="22"
                r={radius}
                fill="none"
                stroke="#232329"
                strokeWidth="4"
              />
              <circle
                cx="22"
                cy="22"
                r={radius}
                fill="none"
                stroke="#E84C3D"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className="animate-ring-progress"
              />
            </svg>
          </div>
        </div>
      </div>

      {/* Middle Row: Team Summary + Animated Governance Pipeline */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#A1A1AA]">Active Underwriters Managed</span>
            <div className="w-8 h-8 rounded-lg bg-[#2A1517] border border-[#4A2024] flex items-center justify-center">
              <Users className="w-4 h-4 text-[#E84C3D]" />
            </div>
          </div>
          <div className="text-3xl font-display font-bold text-[#F4F4F5] tabular-nums">
            {stats?.active_underwriters ?? 0}
          </div>
          <div className="text-xs text-[#71717A]">
            {stats?.flagged_underwriters ?? 0} flagged · {stats?.open_support_tickets ?? 0} open tickets ·{' '}
            {stats?.total_deductions_count ?? 0} deductions
          </div>
        </div>

        <div className="lg:col-span-2 bg-[#141418] border border-[#232329] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
              GOVERNANCE PIPELINE
            </div>
            <span className="text-[11px] font-mono text-[#A1A1AA]">
              {totalReviewed} reviewed · {assignedClients}/{clientsCreated} assigned
            </span>
          </div>

          <div className="space-y-3">
            {/* Bar 1: Submissions Reviewed (Approved vs Returned) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#D4D4D8] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#3B82F6]" />
                  Submissions Reviewed (Approved vs. Returned)
                </span>
                <span className="font-mono text-[#A1A1AA] tabular-nums">
                  {filesApproved} approved · {filesReturned} returned
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[#1C1C22] overflow-hidden flex">
                <div
                  className="h-full bg-[#3B82F6] animate-bar-x"
                  style={{ width: `${approvalRatePct}%` }}
                />
                <div
                  className="h-full bg-[#E84C3D] animate-bar-x"
                  style={{ width: `${returnedSharePct}%`, animationDelay: '90ms' }}
                />
              </div>
            </div>

            {/* Bar 2: Client Assignment Coverage */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#D4D4D8] flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-[#22C55E]" />
                  Client Assignment Coverage
                </span>
                <span className="font-mono text-[#A1A1AA] tabular-nums">
                  {assignmentCoveragePct}% ({assignedClients}/{clientsCreated})
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[#1C1C22] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#22C55E] to-[#3B82F6] animate-bar-x"
                  style={{ width: `${Math.max(2, assignmentCoveragePct)}%`, animationDelay: '120ms' }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Row: ADMIN ACTIVITY with Week | Month | Custom pills + 2 Animated Bar Charts */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#E84C3D]" />
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#F4F4F5]">
              ADMIN ACTIVITY
            </h2>
            <span className="text-[11px] font-mono text-[#71717A]">
              · LAST {rangeDays} DAYS
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1 bg-[#141418] border border-[#232329] rounded-lg p-0.5">
              {(['week', 'month', 'custom'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setRangeMode(mode)}
                  className={`px-3 py-1 rounded-md text-xs font-medium capitalize transition ${
                    rangeMode === mode
                      ? 'bg-[#24242B] text-[#F4F4F5]'
                      : 'text-[#71717A] hover:text-[#D4D4D8]'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
            {rangeMode === 'custom' && (
              <input
                type="number"
                min={3}
                max={90}
                value={customDays}
                onChange={(e) => setCustomDays(Math.min(90, Math.max(3, Number(e.target.value) || 14)))}
                className="w-16 px-2 py-1 rounded-lg bg-[#141418] border border-[#2A2A32] text-xs font-mono text-[#F4F4F5] focus:border-[#E84C3D] focus:outline-none"
                title="Custom days"
              />
            )}
            <button
              type="button"
              onClick={() => void loadRangeStats(rangeDays)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#141418] border border-[#232329] text-xs text-[#A1A1AA] hover:text-[#F4F4F5]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Chart 1: Submissions Reviewed (Approved Blue + Returned Coral) */}
          <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-display font-semibold text-[#F4F4F5]">
                  Submissions Reviewed
                </h3>
                <p className="text-[11px] font-mono text-[#71717A]">
                  LAST {rangeDays} DAYS
                </p>
              </div>
              <div className="flex items-center gap-3 text-[10px] font-mono text-[#A1A1AA]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#3B82F6]" />
                  Approved
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#E84C3D]" />
                  Returned
                </span>
              </div>
            </div>

            <div className="h-44 flex items-end gap-1.5 pt-6 relative">
              {series.map((pt, idx) => {
                const total = pt.approved_count + pt.returned_count;
                const approvedH = Math.round((pt.approved_count / maxReviewTotal) * 120);
                const returnedH = Math.round((pt.returned_count / maxReviewTotal) * 120);
                const isHovered = hoveredReviewIdx === idx;
                const showLabel = series.length <= 10 || idx % Math.ceil(series.length / 7) === 0 || idx === series.length - 1;
                return (
                  <div
                    key={pt.date}
                    onMouseEnter={() => setHoveredReviewIdx(idx)}
                    onMouseLeave={() => setHoveredReviewIdx(null)}
                    className="flex-1 flex flex-col items-center gap-1.5 relative group"
                  >
                    {isHovered && (
                      <div className="absolute -top-7 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap rounded-md bg-[#0B0B0D] border border-[#2A2A32] px-2 py-1 text-[10px] font-mono text-[#F4F4F5] shadow-lg pointer-events-none">
                        {pt.label}: {pt.approved_count} ok · {pt.returned_count} ret
                      </div>
                    )}
                    <div className="w-full h-32 flex items-end justify-center gap-0.5">
                      {total === 0 ? (
                        <div className="w-full max-w-[20px] h-1.5 rounded-t bg-[#232329]" />
                      ) : (
                        <>
                          {pt.approved_count > 0 && (
                            <div
                              className="flex-1 max-w-[14px] rounded-t bg-[#3B82F6] animate-bar-y"
                              style={{
                                height: `${Math.max(8, approvedH)}px`,
                                animationDelay: `${Math.min(idx * 35, 350)}ms`,
                              }}
                            />
                          )}
                          {pt.returned_count > 0 && (
                            <div
                              className="flex-1 max-w-[14px] rounded-t bg-[#E84C3D] animate-bar-y"
                              style={{
                                height: `${Math.max(8, returnedH)}px`,
                                animationDelay: `${Math.min(idx * 35 + 40, 390)}ms`,
                              }}
                            />
                          )}
                        </>
                      )}
                    </div>
                    <span className="text-[10px] font-mono text-[#71717A] h-3.5 truncate">
                      {showLabel ? pt.label : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Chart 2: Clients Created & Assigned */}
          <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-display font-semibold text-[#F4F4F5]">
                  Clients Created &amp; Assigned
                </h3>
                <p className="text-[11px] font-mono text-[#71717A]">
                  LAST {rangeDays} DAYS
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#A1A1AA]">
                <RotateCcw className="w-3 h-3 text-[#E84C3D]" />
                15-digit File IDs issued
              </span>
            </div>

            <div className="h-44 flex items-end gap-1.5 pt-6 relative">
              {series.map((pt, idx) => {
                const barH = Math.round((pt.clients_created_count / maxCreated) * 120);
                const isHovered = hoveredCreatedIdx === idx;
                const showLabel = series.length <= 10 || idx % Math.ceil(series.length / 7) === 0 || idx === series.length - 1;
                return (
                  <div
                    key={pt.date}
                    onMouseEnter={() => setHoveredCreatedIdx(idx)}
                    onMouseLeave={() => setHoveredCreatedIdx(null)}
                    className="flex-1 flex flex-col items-center gap-1.5 relative"
                  >
                    {isHovered && (
                      <div className="absolute -top-7 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap rounded-md bg-[#0B0B0D] border border-[#2A2A32] px-2 py-1 text-[10px] font-mono text-[#F4F4F5] shadow-lg pointer-events-none">
                        {pt.label}: {pt.clients_created_count} client{pt.clients_created_count === 1 ? '' : 's'}
                      </div>
                    )}
                    <div className="w-full h-32 flex items-end justify-center">
                      <div
                        className={`w-full max-w-[22px] rounded-t animate-bar-y ${
                          pt.clients_created_count > 0
                            ? 'bg-gradient-to-t from-[#E84C3D] to-[#FF6B6B]'
                            : 'bg-[#232329]'
                        }`}
                        style={{
                          height: `${pt.clients_created_count > 0 ? Math.max(8, barH) : 6}px`,
                          animationDelay: `${Math.min(idx * 35, 350)}ms`,
                        }}
                      />
                    </div>
                    <span className="text-[10px] font-mono text-[#71717A] h-3.5 truncate">
                      {showLabel ? pt.label : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
