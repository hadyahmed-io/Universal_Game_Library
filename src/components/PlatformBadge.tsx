import React from 'react';
import {
  Cloud,
  CheckCircle2,
  HardDrive,
  Sparkles,
  ShieldCheck,
  Clock,
  AlertCircle,
  HelpCircle,
} from 'lucide-react';
import {
  CloudServiceId,
  InstallationStatus,
  IntegrationCapabilityLabel,
  OwnershipStatus,
  PlatformId,
  PlatformSyncStatus,
} from '../types/models';
import { PlatformIcon, PlatformBadgeIcon, normalizePlatformId } from './PlatformIcon';

export { PlatformIcon, PlatformBadgeIcon, normalizePlatformId };

export const PLATFORM_COLORS: Record<
  PlatformId,
  { bg: string; text: string; border: string; dot: string; short: string; hex: string }
> = {
  steam: {
    bg: 'bg-[#0b172a]/90',
    text: 'text-sky-200',
    border: 'border-sky-400/35',
    dot: 'bg-sky-400',
    short: 'Steam',
    hex: '#38bdf8',
  },
  epic: {
    bg: 'bg-[#14151a]/90',
    text: 'text-zinc-100',
    border: 'border-zinc-300/30',
    dot: 'bg-zinc-200',
    short: 'Epic',
    hex: '#e4e4e7',
  },
  gog: {
    bg: 'bg-[#1d112b]/90',
    text: 'text-purple-200',
    border: 'border-purple-400/35',
    dot: 'bg-purple-400',
    short: 'GOG',
    hex: '#c084fc',
  },
  amazon: {
    bg: 'bg-[#261909]/90',
    text: 'text-amber-200',
    border: 'border-amber-400/35',
    dot: 'bg-amber-400',
    short: 'Amazon',
    hex: '#fbbf24',
  },
  prime_gaming: {
    bg: 'bg-[#08222b]/90',
    text: 'text-cyan-200',
    border: 'border-cyan-400/35',
    dot: 'bg-cyan-400',
    short: 'Prime',
    hex: '#22d3ee',
  },
  ubisoft: {
    bg: 'bg-[#0d1936]/90',
    text: 'text-blue-200',
    border: 'border-blue-400/35',
    dot: 'bg-blue-400',
    short: 'Ubisoft',
    hex: '#60a5fa',
  },
  ea: {
    bg: 'bg-[#290d16]/90',
    text: 'text-rose-200',
    border: 'border-rose-400/35',
    dot: 'bg-rose-400',
    short: 'EA app',
    hex: '#fb7185',
  },
  battlenet: {
    bg: 'bg-[#0b1c38]/90',
    text: 'text-blue-200',
    border: 'border-blue-400/35',
    dot: 'bg-blue-400',
    short: 'Battle.net',
    hex: '#3b82f6',
  },
  xbox: {
    bg: 'bg-[#082417]/90',
    text: 'text-emerald-200',
    border: 'border-emerald-400/35',
    dot: 'bg-emerald-400',
    short: 'Xbox',
    hex: '#34d399',
  },
  gamepass: {
    bg: 'bg-[#092614]/90',
    text: 'text-green-200',
    border: 'border-green-400/35',
    dot: 'bg-green-400',
    short: 'Game Pass',
    hex: '#4ade80',
  },
  itch: {
    bg: 'bg-[#2b0f14]/90',
    text: 'text-red-200',
    border: 'border-red-400/35',
    dot: 'bg-red-400',
    short: 'itch.io',
    hex: '#f87171',
  },
  humble: {
    bg: 'bg-[#2b1010]/90',
    text: 'text-red-200',
    border: 'border-red-400/35',
    dot: 'bg-red-400',
    short: 'Humble',
    hex: '#ef4444',
  },
  rockstar: {
    bg: 'bg-[#261e07]/90',
    text: 'text-yellow-200',
    border: 'border-yellow-400/35',
    dot: 'bg-yellow-400',
    short: 'Rockstar',
    hex: '#facc15',
  },
  riot: {
    bg: 'bg-[#290b12]/90',
    text: 'text-rose-200',
    border: 'border-rose-400/35',
    dot: 'bg-rose-400',
    short: 'Riot',
    hex: '#fb7185',
  },
  bethesda: {
    bg: 'bg-slate-900/90',
    text: 'text-slate-300',
    border: 'border-slate-500/35',
    dot: 'bg-slate-400',
    short: 'Bethesda',
    hex: '#94a3b8',
  },
  psn: {
    bg: 'bg-[#101536]/90',
    text: 'text-indigo-200',
    border: 'border-indigo-400/35',
    dot: 'bg-indigo-400',
    short: 'PlayStation',
    hex: '#818cf8',
  },
  nintendo: {
    bg: 'bg-[#2b0c0c]/90',
    text: 'text-red-200',
    border: 'border-red-400/35',
    dot: 'bg-red-400',
    short: 'Nintendo',
    hex: '#f87171',
  },
  custom: {
    bg: 'bg-[#082422]/90',
    text: 'text-teal-200',
    border: 'border-teal-400/35',
    dot: 'bg-teal-400',
    short: 'Local PC',
    hex: '#2dd4bf',
  },
};

export const PlatformPill: React.FC<{
  platformId: PlatformId;
  size?: 'xs' | 'sm';
  showDot?: boolean;
  showIcon?: boolean;
}> = ({ platformId, size = 'xs', showDot = false, showIcon = true }) => {
  const cfg = PLATFORM_COLORS[platformId] || PLATFORM_COLORS.custom;
  return (
    <span
      className={`inline-flex items-center gap-1.5 font-semibold tracking-tight rounded-md border backdrop-blur-md shadow-sm ${cfg.bg} ${cfg.text} ${cfg.border} ${
        size === 'xs' ? 'px-1.5 py-0.5 text-[10px] leading-tight' : 'px-2 py-0.5 text-[11px]'
      }`}
    >
      {showIcon ? (
        <PlatformIcon platformId={platformId} size={size === 'xs' ? 'xs' : 'sm'} className="shrink-0" />
      ) : showDot ? (
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dot}`} />
      ) : null}
      {cfg.short}
    </span>
  );
};

export const OwnershipBadge: React.FC<{ status: OwnershipStatus; compact?: boolean }> = ({
  status,
  compact = false,
}) => {
  switch (status) {
    case 'owned':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold tracking-tight rounded-md bg-emerald-500/12 text-emerald-300 border border-emerald-500/25">
          <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
          {compact ? 'Owned' : 'Owned'}
        </span>
      );
    case 'free_claimed':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold tracking-tight rounded-md bg-teal-500/12 text-teal-200 border border-teal-400/25">
          <Sparkles className="w-3 h-3 text-teal-400 shrink-0" />
          {compact ? 'Claimed' : 'Claimed & Owned'}
        </span>
      );
    case 'subscription':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold tracking-tight rounded-md bg-amber-500/12 text-amber-200 border border-amber-400/25">
          <Clock className="w-3 h-3 text-amber-400 shrink-0" />
          Subscription
        </span>
      );
    case 'subscription_expired':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold tracking-tight rounded-md bg-rose-500/12 text-rose-300 border border-rose-500/25">
          <AlertCircle className="w-3 h-3 text-rose-400 shrink-0" />
          Sub Expired
        </span>
      );
    case 'limited_offer':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold tracking-tight rounded-md bg-orange-500/12 text-orange-300 border border-orange-500/25">
          Limited Offer
        </span>
      );
    case 'demo':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold tracking-tight rounded-md bg-purple-500/12 text-purple-300 border border-purple-500/25">
          Demo / Trial
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold tracking-tight rounded-md bg-slate-800/90 text-slate-300 border border-slate-600/40">
          <HelpCircle className="w-3 h-3 text-slate-400 shrink-0" />
          {compact ? 'Local' : 'Unverified Local'}
        </span>
      );
  }
};

export const InstallationBadge: React.FC<{ status: InstallationStatus; compact?: boolean }> = ({
  status,
  compact = false,
}) => {
  switch (status) {
    case 'installed':
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-semibold tracking-tight rounded-md bg-indigo-500/20 text-indigo-200 border border-indigo-400/35 backdrop-blur-md shadow-sm">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />
          {compact ? 'Ready' : 'Installed'}
        </span>
      );
    case 'partially_installed':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold tracking-tight rounded-md bg-amber-500/15 text-amber-200 border border-amber-400/30 backdrop-blur-md">
          <HardDrive className="w-3 h-3 text-amber-400" />
          Partial
        </span>
      );
    case 'not_installed':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium tracking-tight rounded-md bg-[#0b0d14]/85 text-slate-400 border border-white/10 backdrop-blur-md">
          {compact ? 'Not Installed' : 'Not Installed'}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium tracking-tight rounded-md bg-[#0b0d14]/85 text-slate-500 border border-white/10 backdrop-blur-md">
          Status Unknown
        </span>
      );
  }
};

export const CloudBadge: React.FC<{
  serviceId: CloudServiceId;
  status: 'available' | 'account_entitled' | 'requires_subscription';
  compact?: boolean;
}> = ({ serviceId, status, compact = false }) => {
  const labels: Record<CloudServiceId, string> = {
    geforce_now: compact ? 'GFN' : 'GeForce NOW',
    amazon_luna: compact ? 'Luna' : 'Amazon Luna',
    xbox_cloud: compact ? 'xCloud' : 'Xbox Cloud',
    boosteroid: compact ? 'Boosteroid' : 'Boosteroid',
  };
  const isEntitled = status === 'account_entitled';
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold tracking-tight rounded-md border backdrop-blur-md ${
        isEntitled
          ? 'bg-violet-500/20 text-violet-200 border-violet-400/40'
          : 'bg-cyan-500/15 text-cyan-200 border-cyan-400/30'
      }`}
      title={
        isEntitled
          ? `${labels[serviceId]} — Account Cloud Entitlement Verified`
          : `${labels[serviceId]} — Cloud Catalog Compatible`
      }
    >
      <Cloud className="w-2.5 h-2.5 shrink-0" />
      {labels[serviceId]}
    </span>
  );
};

export const CapabilityBadge: React.FC<{ label: IntegrationCapabilityLabel }> = ({ label }) => {
  switch (label) {
    case 'Full supported import':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-emerald-500/12 text-emerald-300 border border-emerald-500/30">
          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
          Full supported import
        </span>
      );
    case 'Partial import':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-amber-500/12 text-amber-300 border border-amber-500/30">
          Partial import
        </span>
      );
    case 'Local detection only':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-sky-500/12 text-sky-300 border border-sky-500/30">
          Local detection only
        </span>
      );
    case 'Manual import':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-purple-500/12 text-purple-300 border border-purple-500/30">
          Manual import
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-rose-500/12 text-rose-300 border border-rose-500/30">
          Unsupported
        </span>
      );
  }
};

export const SyncStatusBadge: React.FC<{ status: PlatformSyncStatus }> = ({ status }) => {
  const map: Record<PlatformSyncStatus, { label: string; cls: string; dot: string }> = {
    synchronized: {
      label: 'Synchronized',
      cls: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25',
      dot: 'bg-emerald-400',
    },
    partially_synchronized: {
      label: 'Partial Sync',
      cls: 'bg-amber-500/12 text-amber-300 border-amber-500/25',
      dot: 'bg-amber-400',
    },
    connected: {
      label: 'Connected',
      cls: 'bg-sky-500/12 text-sky-300 border-sky-500/25',
      dot: 'bg-sky-400',
    },
    syncing: {
      label: 'Syncing...',
      cls: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/40 animate-pulse',
      dot: 'bg-indigo-400',
    },
    auth_expired: {
      label: 'Auth Expired',
      cls: 'bg-orange-500/12 text-orange-300 border-orange-500/25',
      dot: 'bg-orange-400',
    },
    failed: {
      label: 'Sync Failed',
      cls: 'bg-rose-500/12 text-rose-300 border-rose-500/25',
      dot: 'bg-rose-400',
    },
    temporarily_unavailable: {
      label: 'Unavailable',
      cls: 'bg-amber-500/12 text-amber-300 border-amber-500/25',
      dot: 'bg-amber-400',
    },
    unsupported: {
      label: 'Retired / Unsupported',
      cls: 'bg-slate-800/70 text-slate-400 border-slate-700/60',
      dot: 'bg-slate-500',
    },
    not_connected: {
      label: 'Not Connected',
      cls: 'bg-slate-900 text-slate-400 border-slate-800',
      dot: 'bg-slate-500',
    },
  };
  const cfg = map[status] || map.not_connected;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold rounded-full border ${cfg.cls}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
};

/**
 * Generates a curated editorial SVG cover fallback when artwork is unavailable or fails to load.
 */
export function buildFallbackCoverSvg(title: string, platformId: PlatformId = 'steam'): string {
  const accent = PLATFORM_COLORS[platformId]?.hex || '#6366f1';
  const clean = (title || 'Untitled Game')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const words = clean.split(/\s+/);
  const line1 = words.slice(0, 3).join(' ').slice(0, 22);
  const line2 = words.slice(3, 7).join(' ').slice(0, 24);

  const initials = (title || 'G')
    .replace(/[^a-zA-Z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 540" width="360" height="540">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0.8" y2="1">
        <stop offset="0%" stop-color="#0b0e18"/>
        <stop offset="55%" stop-color="#121629"/>
        <stop offset="100%" stop-color="#080a11"/>
      </linearGradient>
      <radialGradient id="glow" cx="0.5" cy="0.32" r="0.55">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="360" height="540" fill="url(#bg)"/>
    <rect width="360" height="540" fill="url(#glow)"/>
    <line x1="28" y1="42" x2="332" y2="42" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
    <line x1="28" y1="468" x2="332" y2="468" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
    <rect x="116" y="130" width="128" height="128" rx="28" fill="rgba(255,255,255,0.035)" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5"/>
    <text x="180" y="210" text-anchor="middle" fill="#f8fafc" font-family="Segoe UI, system-ui, sans-serif" font-size="48" font-weight="800" letter-spacing="2">${initials || 'UG'}</text>
    <text x="180" y="346" text-anchor="middle" fill="#f1f5f9" font-family="Segoe UI, system-ui, sans-serif" font-size="18" font-weight="700">${line1}</text>
    ${line2 ? `<text x="180" y="374" text-anchor="middle" fill="#94a3b8" font-family="Segoe UI, system-ui, sans-serif" font-size="14" font-weight="600">${line2}</text>` : ''}
    <text x="180" y="502" text-anchor="middle" fill="${accent}" font-family="Segoe UI, system-ui, sans-serif" font-size="11" font-weight="700" letter-spacing="3.5">${platformId.toUpperCase()} EDITION</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
