import React, { useEffect, useMemo, useState } from 'react';
import {
  Gamepad2,
  HardDrive,
  Home,
  Layers,
  LogOut,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { GameEntry } from '../types/models';
import { LibraryTruthSummary } from '../engine/libraryTruthEngine';
import { PlatformIcon } from '../components/PlatformBadge';
import { SmartGameImage } from './artworkResolver';
import { consoleAudio } from './consoleAudio';

interface ControlCenterProps {
  isOpen: boolean;
  recentGames: GameEntry[];
  truthSummary: LibraryTruthSummary | null;
  isSyncing: boolean;
  isCheckingFilesystem: boolean;
  externalNavSignal: { id: number; dir: 'left' | 'right' | 'up' | 'down' | 'confirm' } | null;
  onClose: (silent?: boolean) => void;
  onGoHome: () => void;
  onSelectRecentGame: (game: GameEntry) => void;
  onOpenSearch: () => void;
  onOpenCollections: () => void;
  onSyncAll: () => void;
  onRecheckDisk: () => void;
  onOpenDesktopTruthCenter: () => void;
  onOpenSettings: () => void;
  onExitConsoleMode: () => void;
}

export const ControlCenter: React.FC<ControlCenterProps> = ({
  isOpen,
  recentGames,
  truthSummary,
  isSyncing,
  isCheckingFilesystem,
  externalNavSignal,
  onClose,
  onGoHome,
  onSelectRecentGame,
  onOpenSearch,
  onOpenCollections,
  onSyncAll,
  onRecheckDisk,
  onOpenDesktopTruthCenter,
  onOpenSettings,
  onExitConsoleMode,
}) => {
  const [focusRow, setFocusRow] = useState<'cards' | 'dock'>('dock');
  const [dockIdx, setDockIdx] = useState(0);
  const [cardIdx, setCardIdx] = useState(0);

  const switcherSlice = useMemo(() => recentGames.slice(0, 4), [recentGames]);
  // Total vertical PS5 activity cards: 0 = Library Truth Card, 1 = Disk & Sync Card, 2..N = Switcher Game Cards
  const totalCards = 2 + switcherSlice.length;

  const dockItems = [
    {
      id: 'home',
      label: 'Home',
      icon: Home,
      action: () => {
        consoleAudio.play('CONFIRM');
        onClose(true);
        onGoHome();
      },
    },
    {
      id: 'switcher',
      label: 'Game Switcher',
      icon: Gamepad2,
      action: () => {
        consoleAudio.play('CONFIRM');
        setFocusRow('cards');
        setCardIdx(switcherSlice.length > 0 ? 2 : 0);
      },
    },
    {
      id: 'search',
      label: 'Search',
      icon: Search,
      action: () => {
        onClose(true);
        onOpenSearch();
      },
    },
    {
      id: 'collections',
      label: 'Collections',
      icon: Layers,
      action: () => {
        onClose(true);
        onOpenCollections();
      },
    },
    {
      id: 'sync',
      label: isSyncing ? 'Syncing Platforms...' : 'Sync Platforms',
      icon: RefreshCw,
      action: () => {
        consoleAudio.play('CONFIRM');
        onSyncAll();
      },
    },
    {
      id: 'disk',
      label: isCheckingFilesystem ? 'Verifying Disk...' : 'Verify Disk Paths',
      icon: HardDrive,
      action: () => {
        consoleAudio.play('CONFIRM');
        onRecheckDisk();
      },
    },
    {
      id: 'truth',
      label: 'Library Truth Center',
      icon: ShieldCheck,
      action: () => {
        onClose(true);
        onOpenDesktopTruthCenter();
      },
    },
    {
      id: 'settings',
      label: 'Console Settings',
      icon: Settings,
      action: () => {
        onClose(true);
        onOpenSettings();
      },
    },
    {
      id: 'exit',
      label: 'Return to Desktop',
      icon: LogOut,
      action: () => {
        onExitConsoleMode();
      },
    },
  ];

  useEffect(() => {
    if (isOpen) {
      setFocusRow('dock');
      setDockIdx(0);
      setCardIdx(0);
    }
  }, [isOpen]);

  const triggerCard = (idx: number) => {
    if (idx === 0) {
      onClose(true);
      onOpenDesktopTruthCenter();
    } else if (idx === 1) {
      consoleAudio.play('CONFIRM');
      onSyncAll();
    } else {
      const g = switcherSlice[idx - 2];
      if (g) {
        consoleAudio.play('CONFIRM');
        onSelectRecentGame(g);
        onClose(true);
      }
    }
  };

  useEffect(() => {
    if (!isOpen || !externalNavSignal) return;
    const { dir } = externalNavSignal;

    if (focusRow === 'dock') {
      if (dir === 'left') {
        setDockIdx((i) => {
          const next = (i - 1 + dockItems.length) % dockItems.length;
          if (next !== i) consoleAudio.play('NAVIGATE');
          return next;
        });
      } else if (dir === 'right') {
        setDockIdx((i) => {
          const next = (i + 1) % dockItems.length;
          if (next !== i) consoleAudio.play('NAVIGATE');
          return next;
        });
      } else if (dir === 'up') {
        consoleAudio.play('NAVIGATE');
        setFocusRow('cards');
      } else if (dir === 'confirm') {
        dockItems[dockIdx]?.action();
      }
    } else {
      if (dir === 'left') {
        setCardIdx((i) => {
          const next = Math.max(0, i - 1);
          if (next !== i) consoleAudio.play('NAVIGATE');
          return next;
        });
      } else if (dir === 'right') {
        setCardIdx((i) => {
          const next = Math.min(totalCards - 1, i + 1);
          if (next !== i) consoleAudio.play('NAVIGATE');
          return next;
        });
      } else if (dir === 'down') {
        consoleAudio.play('NAVIGATE');
        setFocusRow('dock');
      } else if (dir === 'confirm') {
        triggerCard(cardIdx);
      }
    }
  }, [externalNavSignal, isOpen, totalCards]);

  if (!isOpen) return null;

  const trustPct = truthSummary?.metrics.overallTrustScorePercent ?? 100;

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col justify-end bg-gradient-to-t from-black/88 via-black/45 to-black/15 backdrop-blur-[3px] select-none"
      onClick={() => onClose(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Console Control Center"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ugl-animate-toast w-full px-6 lg:px-14 xl:px-[104px] pb-7 pt-10 space-y-7"
      >
        {/* 1. PS5 Vertical Activity & Quick-Switcher Cards Row */}
        <div className="flex items-stretch gap-4 overflow-x-auto py-2 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {/* Card 0: PS5-Style Percentage Telemetry Card (Library Truth) */}
          <button
            type="button"
            onMouseEnter={() => {
              setFocusRow('cards');
              setCardIdx(0);
            }}
            onClick={() => triggerCard(0)}
            className={`relative w-[205px] sm:w-[220px] h-[252px] sm:h-[272px] rounded-[20px] overflow-hidden shrink-0 text-left p-4 flex flex-col justify-between bg-gradient-to-br from-[#0F294A]/95 via-[#0B1930]/95 to-[#060D1A]/98 backdrop-blur-2xl transition-all duration-150 cursor-pointer ${
              focusRow === 'cards' && cardIdx === 0
                ? 'ring-[3px] ring-white scale-[1.03] shadow-[0_22px_50px_rgba(0,0,0,0.92),0_0_28px_rgba(56,189,248,0.4)]'
                : 'ring-1 ring-white/15 opacity-92 hover:opacity-100 shadow-2xl'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="w-8 h-8 rounded-lg bg-white/15 backdrop-blur-md flex items-center justify-center text-emerald-300">
                <ShieldCheck className="w-4 h-4" />
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                Verified
              </span>
            </div>

            <div className="space-y-2 my-auto pt-2">
              <div className="text-4xl sm:text-[42px] font-black text-white tracking-tight leading-none">
                {trustPct}%
              </div>
              <span className="inline-block px-2.5 py-1 rounded-md border border-white/35 bg-white/10 text-[11px] font-semibold text-white">
                {truthSummary?.unresolvedCount === 0
                  ? 'All Verified'
                  : `${truthSummary?.unresolvedCount || 0} Review Item(s)`}
              </span>
            </div>

            <div>
              <div className="text-[11px] text-sky-200/85 truncate">
                {truthSummary?.metrics.verifiedAccountSourcesCount ?? 0} account entitlements
              </div>
              <div className="text-sm font-extrabold text-white truncate mt-0.5">
                Library Truth Center
              </div>
            </div>
          </button>

          {/* Card 1: Live Platform Sync & Disk Verification Card */}
          <button
            type="button"
            onMouseEnter={() => {
              setFocusRow('cards');
              setCardIdx(1);
            }}
            onClick={() => triggerCard(1)}
            className={`relative w-[205px] sm:w-[220px] h-[252px] sm:h-[272px] rounded-[20px] overflow-hidden shrink-0 text-left p-4 flex flex-col justify-between bg-gradient-to-br from-[#172554]/95 via-[#0F172A]/95 to-[#060B16]/98 backdrop-blur-2xl transition-all duration-150 cursor-pointer ${
              focusRow === 'cards' && cardIdx === 1
                ? 'ring-[3px] ring-white scale-[1.03] shadow-[0_22px_50px_rgba(0,0,0,0.92),0_0_28px_rgba(56,189,248,0.4)]'
                : 'ring-1 ring-white/15 opacity-92 hover:opacity-100 shadow-2xl'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="w-8 h-8 rounded-lg bg-white/15 backdrop-blur-md flex items-center justify-center text-sky-300">
                <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
                Auto-Sync
              </span>
            </div>

            <div className="space-y-2 my-auto pt-2">
              <div className="text-3xl font-black text-white tracking-tight leading-none">
                {truthSummary?.metrics.installedSourcesVerifiedCount ?? 0}
              </div>
              <span className="inline-block px-2.5 py-1 rounded-md border border-white/35 bg-white/10 text-[11px] font-semibold text-white">
                {isSyncing ? 'Syncing Now...' : 'Installed Verified'}
              </span>
            </div>

            <div>
              <div className="text-[11px] text-slate-300 truncate">
                Click to synchronize storefronts
              </div>
              <div className="text-sm font-extrabold text-white truncate mt-0.5">
                Platform Synchronization
              </div>
            </div>
          </button>

          {/* Cards 2..N: Full-Bleed Vertical Switcher Game Cards */}
          {switcherSlice.map((g, idx) => {
            const cIndex = idx + 2;
            const focused = focusRow === 'cards' && cardIdx === cIndex;
            const plat = g.sources[0]?.platformId || 'steam';

            return (
              <button
                key={g.id}
                type="button"
                title={g.title}
                onMouseEnter={() => {
                  setFocusRow('cards');
                  setCardIdx(cIndex);
                }}
                onClick={() => triggerCard(cIndex)}
                className={`group relative w-[205px] sm:w-[220px] h-[252px] sm:h-[272px] rounded-[20px] overflow-hidden shrink-0 text-left bg-[#08101E] transition-all duration-150 cursor-pointer ${
                  focused
                    ? 'ring-[3px] ring-white scale-[1.03] shadow-[0_22px_50px_rgba(0,0,0,0.92),0_0_28px_rgba(56,189,248,0.4)]'
                    : 'ring-1 ring-white/15 opacity-90 hover:opacity-100 shadow-2xl'
                }`}
              >
                <SmartGameImage
                  game={g}
                  alt={g.title}
                  className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/92 via-black/35 to-black/20" />

                <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between">
                  <span className="p-1.5 rounded-lg bg-black/65 backdrop-blur-md border border-white/15">
                    <PlatformIcon platformId={plat} size="xs" />
                  </span>
                  {g.installationStatus === 'installed' && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/25 backdrop-blur-md border border-emerald-400/40 text-[10px] font-bold text-emerald-200">
                      Ready
                    </span>
                  )}
                </div>

                <div className="absolute inset-x-4 bottom-4 space-y-1">
                  <div className="text-[11px] text-sky-200/90 font-medium truncate">
                    {g.playtimeMinutes > 0
                      ? `${(g.playtimeMinutes / 60).toFixed(1)} hrs played`
                      : 'Quick Switcher'}
                  </div>
                  <div className="text-sm font-extrabold text-white leading-snug tracking-normal truncate pr-1 pb-0.5 drop-shadow">
                    {g.title}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* 2. Signature PS5 Bottom Circular Control Center Icon Dock */}
        <div className="flex flex-col items-center space-y-2.5 pt-1">
          {/* Active Dock Item Title Floating Above the Dock */}
          <div className="h-5 text-xs sm:text-sm font-semibold text-white tracking-wide drop-shadow">
            {focusRow === 'dock' ? dockItems[dockIdx]?.label : 'Quick Activity Cards'}
          </div>

          <div className="inline-flex flex-wrap items-center justify-center gap-3 sm:gap-4 px-5 py-2.5 rounded-full bg-[#091120]/88 backdrop-blur-2xl border border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.95)]">
            {dockItems.map((item, idx) => {
              const Icon = item.icon;
              const isFocused = focusRow === 'dock' && dockIdx === idx;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={item.label}
                  title={item.label}
                  onMouseEnter={() => {
                    setFocusRow('dock');
                    setDockIdx(idx);
                  }}
                  onClick={item.action}
                  className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all duration-150 cursor-pointer ${
                    isFocused
                      ? 'bg-white text-slate-950 scale-110 ring-4 ring-white/25 shadow-[0_0_26px_rgba(255,255,255,0.55)]'
                      : 'text-slate-200 hover:bg-white/[0.14] hover:text-white'
                  }`}
                >
                  <Icon
                    className={`w-5 h-5 ${
                      (item.id === 'sync' && isSyncing) ||
                      (item.id === 'disk' && isCheckingFilesystem)
                        ? 'animate-spin'
                        : ''
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
