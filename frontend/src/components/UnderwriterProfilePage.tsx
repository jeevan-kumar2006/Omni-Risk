import { useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, Camera, FileCheck2, RefreshCw, Trash2 } from 'lucide-react';
import { apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { AnalyticsSummary, User } from '../types/omniRisk';

interface UnderwriterProfilePageProps {
  user: User | null;
  initialAnalytics?: AnalyticsSummary | null;
  submittedCount?: number;
}

type RangeMode = 'week' | 'month' | 'custom';

function getInitials(name?: string | null): string {
  if (!name) return 'UW';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export function UnderwriterProfilePage({
  user,
  initialAnalytics = null,
  submittedCount = 0,
}: UnderwriterProfilePageProps) {
  const { updateUser } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rangeMode, setRangeMode] = useState<RangeMode>('week');
  const [customDays, setCustomDays] = useState(14);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(initialAnalytics);
  const [loading, setLoading] = useState(!initialAnalytics);
  const [hoveredAssessIdx, setHoveredAssessIdx] = useState<number | null>(null);
  const [hoveredUpdateIdx, setHoveredUpdateIdx] = useState<number | null>(null);
  const [ringMounted, setRingMounted] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  const rangeDays = rangeMode === 'week' ? 7 : rangeMode === 'month' ? 30 : customDays;

  const handleAvatarSelected = (file?: File) => {
    if (!file) return;
    setAvatarError(null);
    const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setAvatarError('Please select a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setAvatarError('Profile photo must be 2 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setAvatarBusy(true);
      try {
        const updated = await apiClient.updateAvatar(dataUrl);
        updateUser(updated);
      } catch (err) {
        setAvatarError(err instanceof Error ? err.message : 'Failed to upload profile photo');
      } finally {
        setAvatarBusy(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveAvatar = async () => {
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const updated = await apiClient.updateAvatar(null);
      updateUser(updated);
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Failed to remove profile photo');
    } finally {
      setAvatarBusy(false);
    }
  };

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setRingMounted(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const loadAnalytics = async (days: number) => {
    setLoading(true);
    try {
      const data = await apiClient.getAnalyticsSummary(days);
      setAnalytics(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAnalytics(rangeDays);
  }, [rangeDays]);

  const joinedYear = user?.created_at ? new Date(user.created_at).getFullYear() : 2026;
  const completionPct = Math.min(100, Math.max(0, Math.round(analytics?.completion_pct ?? 0)));
  const onboardingPct =
    analytics && analytics.onboarding_steps_total > 0
      ? Math.round((analytics.onboarding_steps_completed / analytics.onboarding_steps_total) * 100)
      : 0;
  const assessmentPipelinePct =
    analytics && analytics.total_clients > 0
      ? Math.round((analytics.assessed_clients / analytics.total_clients) * 100)
      : 0;

  // SVG circular ring math (animated from full circumference -> target on mount)
  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference - (completionPct / 100) * circumference;
  const strokeDashoffset = ringMounted ? targetOffset : circumference;

  const series = analytics?.daily_activity ?? [];
  const maxAssess = Math.max(1, ...series.map((d) => d.assessments_run));
  const maxUpdates = Math.max(1, ...series.map((d) => d.updates_count));

  return (
    <div className="space-y-5">
      {/* Top Full-Width Hero Profile Card (Matches PDF Page 5) */}
      <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-wrap items-center justify-between gap-5">
        <div className="flex items-center gap-4 min-w-0">
          <div className="relative group shrink-0">
            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => fileInputRef.current?.click()}
              title="Click to upload profile photo (JPG / PNG / WebP, max 2 MB)"
              className="w-16 h-16 rounded-full bg-gradient-to-br from-[#2A1517] to-[#1E1E25] border-2 border-[#4A2024] hover:border-[#E84C3D] flex items-center justify-center text-lg font-display font-bold text-[#FF6B6B] overflow-hidden relative transition"
            >
              {user?.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.full_name}
                  className="w-full h-full rounded-full object-cover"
                />
              ) : (
                <span>{getInitials(user?.full_name)}</span>
              )}
              <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                <Camera className="w-4 h-4 text-white" />
              </span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                handleAvatarSelected(f);
              }}
            />
          </div>

          <div className="min-w-0">
            <h1 className="text-lg font-display font-bold text-[#F4F4F5] truncate">
              {user?.full_name || 'Commercial Underwriter'}
            </h1>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#1C1C22] border border-[#2A2A32] text-[#D4D4D8]">
                {user?.role === 'ADMIN' ? 'Admin' : 'Underwriter'}
              </span>
              <span className="text-xs text-[#71717A] font-mono">joined {joinedYear}</span>
              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 text-[11px] font-mono text-[#FF6B6B] hover:underline"
              >
                <Camera className="w-3 h-3" /> Upload photo
              </button>
              {user?.avatar_url && (
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => void handleRemoveAvatar()}
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-[#71717A] hover:text-rose-400"
                >
                  <Trash2 className="w-3 h-3" /> Remove
                </button>
              )}
            </div>
            <div className="text-xs text-[#A1A1AA] mt-1 truncate">{user?.email}</div>
            {avatarError && <div className="text-[11px] text-[#FF6B6B] mt-1">{avatarError}</div>}
          </div>
        </div>

        {/* 4 Compact Bordered Mini-Stat Boxes */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 w-full xl:w-auto">
          <div className="bg-[#111114] border border-[#232329] rounded-xl px-4 py-3 min-w-[115px]">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
              ASSIGNED
            </div>
            <div className="text-xl font-display font-bold text-[#F4F4F5] mt-1 tabular-nums">
              {analytics?.total_clients ?? 0}
            </div>
            <div className="text-[10px] text-[#71717A] mt-0.5">clients owned</div>
          </div>

          <div className="bg-[#111114] border border-[#232329] rounded-xl px-4 py-3 min-w-[115px]">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
              SUBMITTED
            </div>
            <div className="text-xl font-display font-bold text-[#22C55E] mt-1 tabular-nums">
              {submittedCount}
            </div>
            <div className="text-[10px] text-[#71717A] mt-0.5">files sent to Admin</div>
          </div>

          <div className="bg-[#111114] border border-[#232329] rounded-xl px-4 py-3 min-w-[115px]">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
              THIS WEEK
            </div>
            <div className="text-xl font-display font-bold text-[#F4F4F5] mt-1 tabular-nums">
              {analytics?.assessments_this_week ?? 0}
            </div>
            <div className="text-[10px] text-[#71717A] mt-0.5">runs (last 7d)</div>
          </div>

          <div className="bg-[#111114] border border-[#232329] rounded-xl px-4 py-3 min-w-[165px] flex items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                COMPLETION
              </div>
              <div className="text-xl font-display font-bold text-[#F4F4F5] mt-0.5 tabular-nums">
                {completionPct}%
              </div>
              <div className="flex items-center gap-2 text-[10px] text-[#71717A] mt-1">
                <span className="inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#E84C3D]" />
                  Onboarded
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#3B82F6]" />
                  Assessed
                </span>
              </div>
            </div>

            <svg className="w-11 h-11 -rotate-90 shrink-0" viewBox="0 0 44 44">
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

      {/* Middle Row: 3 Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Card 1: Pending Reviews / High-Risk Alerts */}
        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-[#E84C3D] flex items-center justify-center text-white">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <span className="text-sm font-display font-semibold text-[#F4F4F5]">
              Pending Reviews / P1 Alerts
            </span>
          </div>

          <div>
            <div className="text-4xl font-display font-bold text-[#F4F4F5] tabular-nums">
              {analytics?.pending_reviews_count ?? 0}
            </div>
            <div className="text-xs text-[#71717A] mt-1">
              Unassessed clients + P1/P2 high-risk escalations
            </div>
          </div>

          <div className="h-1.5 rounded-full bg-[#1C1C22] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#E84C3D] animate-bar-x"
              style={{
                width: `${
                  analytics && analytics.total_clients > 0
                    ? Math.min(
                        100,
                        Math.round((analytics.pending_reviews_count / analytics.total_clients) * 100)
                      )
                    : 0
                }%`,
                animationDelay: '0ms',
              }}
            />
          </div>
        </div>

        {/* Card 2: Total Client Assessments */}
        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-[#3B82F6] flex items-center justify-center text-white">
              <Activity className="w-4 h-4" />
            </div>
            <span className="text-sm font-display font-semibold text-[#F4F4F5]">
              Total Client Assessments
            </span>
          </div>

          <div>
            <div className="text-4xl font-display font-bold text-[#F4F4F5] tabular-nums">
              {analytics?.total_assessments_count ?? 0}
            </div>
            <div className="text-xs text-[#71717A] mt-1">
              Versioned risk briefs persisted in audit log
            </div>
          </div>

          <div className="h-1.5 rounded-full bg-[#1C1C22] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#3B82F6] animate-bar-x"
              style={{ width: `${Math.min(100, assessmentPipelinePct)}%`, animationDelay: '60ms' }}
            />
          </div>
        </div>

        {/* Card 3: UNDERWRITING PIPELINE */}
        <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
              UNDERWRITING PIPELINE
            </span>
            <span className="text-[11px] font-mono text-[#71717A]">
              {analytics?.total_clients ?? 0} total
            </span>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 text-[#D4D4D8] font-medium">
                  <span className="w-2 h-2 rounded-full bg-[#E84C3D]" />
                  Document Onboarding
                </span>
                <span className="font-mono text-[#71717A] tabular-nums">
                  {analytics?.onboarding_steps_completed ?? 0}/
                  {analytics?.onboarding_steps_total ?? 0} steps
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[#1C1C22] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#E84C3D] animate-bar-x"
                  style={{ width: `${onboardingPct}%`, animationDelay: '60ms' }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 text-[#D4D4D8] font-medium">
                  <span className="w-2 h-2 rounded-full bg-[#3B82F6]" />
                  Risk Assessments
                </span>
                <span className="font-mono text-[#71717A] tabular-nums">
                  {analytics?.assessed_clients ?? 0}/{analytics?.total_clients ?? 0} clients
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[#1C1C22] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#3B82F6] animate-bar-x"
                  style={{ width: `${assessmentPipelinePct}%`, animationDelay: '120ms' }}
                />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 text-[11px] text-[#71717A] pt-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-sm bg-[#2A2A32]" />
              In progress
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-sm bg-[#3B82F6]" />
              Submitted / Assessed
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Row: SUBMITTED WORK + Segmented Filter Pills + 2 Bar Charts */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#71717A]">
              SUBMITTED WORK
            </span>
            {loading && <RefreshCw className="w-3 h-3 text-[#71717A] animate-spin" />}
          </div>

          <div className="flex items-center gap-2">
            {rangeMode === 'custom' && (
              <select
                value={customDays}
                onChange={(e) => setCustomDays(Number(e.target.value))}
                className="px-2 py-1 rounded-md bg-[#141418] border border-[#2A2A32] text-[11px] font-mono text-[#F4F4F5]"
              >
                <option value={14}>14 days</option>
                <option value={21}>21 days</option>
                <option value={60}>60 days</option>
              </select>
            )}
            <div className="inline-flex items-center bg-[#141418] border border-[#232329] rounded-lg p-0.5">
              {(['week', 'month', 'custom'] as RangeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setRangeMode(mode)}
                  className={`px-3 py-1 rounded-md text-xs font-medium capitalize transition ${
                    rangeMode === mode
                      ? 'bg-[#F4F4F5] text-[#0B0B0D]'
                      : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Chart 1: Assessments run */}
          <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-[#3B82F6]" />
                <span className="text-sm font-display font-semibold text-[#F4F4F5]">
                  Assessments run
                </span>
              </div>
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                LAST {rangeDays} DAYS
              </span>
            </div>

            <div className="h-44 flex items-end gap-1.5 pt-6">
              {series.map((pt, idx) => {
                const heightPct =
                  pt.assessments_run === 0
                    ? 4
                    : Math.max(14, Math.round((pt.assessments_run / maxAssess) * 100));
                const showLabel = series.length <= 10 || idx % Math.ceil(series.length / 7) === 0;
                return (
                  <div
                    key={`${rangeMode}-${customDays}-${pt.date}`}
                    onMouseEnter={() => setHoveredAssessIdx(idx)}
                    onMouseLeave={() => setHoveredAssessIdx(null)}
                    className="flex-1 h-full flex flex-col items-center justify-end relative group"
                  >
                    {hoveredAssessIdx === idx && (
                      <div className="absolute -top-6 z-10 px-2 py-0.5 rounded bg-[#1E1E25] border border-[#3A3A44] text-[10px] font-mono text-[#F4F4F5] whitespace-nowrap shadow-lg">
                        {pt.date}: {pt.assessments_run}
                      </div>
                    )}
                    <div
                      className={`w-full rounded-t-md animate-bar-y transition-colors duration-150 ${
                        pt.assessments_run > 0
                          ? 'bg-[#3B82F6] group-hover:bg-[#60A5FA] group-hover:brightness-110'
                          : 'bg-[#1C1C22]'
                      }`}
                      style={{
                        height: `${heightPct}%`,
                        animationDelay: `${idx * 45}ms`,
                      }}
                    />
                    <span className="text-[10px] font-mono text-[#71717A] mt-2 h-3.5 truncate">
                      {showLabel ? pt.label : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Chart 2: Clients & conditions updated */}
          <div className="bg-[#141418] border border-[#232329] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#E84C3D]" />
                <span className="text-sm font-display font-semibold text-[#F4F4F5]">
                  Clients &amp; conditions updated
                </span>
              </div>
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                LAST {rangeDays} DAYS
              </span>
            </div>

            <div className="h-44 flex items-end gap-1.5 pt-6">
              {series.map((pt, idx) => {
                const heightPct =
                  pt.updates_count === 0
                    ? 4
                    : Math.max(14, Math.round((pt.updates_count / maxUpdates) * 100));
                const showLabel = series.length <= 10 || idx % Math.ceil(series.length / 7) === 0;
                return (
                  <div
                    key={`${rangeMode}-${customDays}-upd-${pt.date}`}
                    onMouseEnter={() => setHoveredUpdateIdx(idx)}
                    onMouseLeave={() => setHoveredUpdateIdx(null)}
                    className="flex-1 h-full flex flex-col items-center justify-end relative group"
                  >
                    {hoveredUpdateIdx === idx && (
                      <div className="absolute -top-6 z-10 px-2 py-0.5 rounded bg-[#1E1E25] border border-[#3A3A44] text-[10px] font-mono text-[#F4F4F5] whitespace-nowrap shadow-lg">
                        {pt.date}: {pt.updates_count}
                      </div>
                    )}
                    <div
                      className={`w-full rounded-t-md animate-bar-y transition-colors duration-150 ${
                        pt.updates_count > 0
                          ? 'bg-[#E84C3D] group-hover:bg-[#FF5A4E] group-hover:brightness-110'
                          : 'bg-[#1C1C22]'
                      }`}
                      style={{
                        height: `${heightPct}%`,
                        animationDelay: `${idx * 45}ms`,
                      }}
                    />
                    <span className="text-[10px] font-mono text-[#71717A] mt-2 h-3.5 truncate">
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
}
