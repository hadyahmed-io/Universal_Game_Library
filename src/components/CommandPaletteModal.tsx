import React, { useEffect, useMemo, useRef, useState } from 'react';
import Fuse from 'fuse.js';
import {
  ArrowRight,
  Command,
  CornerDownLeft,
  Eye,
  FolderPlus,
  Gamepad2,
  HardDrive,
  Home,
  Languages,
  LayoutGrid,
  Layers,
  Play,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Trophy,
  Wrench,
  X,
} from 'lucide-react';
import { GameEntry, GameSource, PlatformCapabilityReport, PlatformId } from '../types/models';
import { buildFallbackCoverSvg, PlatformIcon } from './PlatformBadge';

export interface CommandPaletteAction {
  id: string;
  kind: 'action' | 'navigation' | 'platform' | 'game';
  title: string;
  subtitle: string;
  keywords?: string;
  badge?: string;
  badgeTone?: 'blue' | 'emerald' | 'amber' | 'slate';
  icon?: React.ComponentType<{ className?: string }>;
  platformId?: PlatformId;
  game?: GameEntry;
  onExecute: () => void;
  onSecondaryLaunch?: () => void;
}

interface CommandPaletteModalProps {
  isOpen: boolean;
  games: GameEntry[];
  platforms: PlatformCapabilityReport[];
  unresolvedReviewCount: number;
  onClose: () => void;
  onInspectGame: (gameId: string) => void;
  onLaunchSource: (source: GameSource) => void;
  onNavigateSection: (
    section:
      | 'home'
      | 'all_games'
      | 'installed_games'
      | 'favorites'
      | 'backlog'
      | 'truth_center'
      | 'localization_studio'
      | 'connected_accounts'
      | 'achievements'
      | 'collections'
      | 'diagnostics'
      | 'settings'
  ) => void;
  onSelectPlatformLibrary: (platformId: PlatformId) => void;
  onSyncAll: () => void;
  onRecheckFilesystem: () => void;
  onSurpriseMe: () => void;
  onCreateCollection: () => void;
  onEnterConsoleMode?: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  games,
  platforms,
  unresolvedReviewCount,
  onClose,
  onInspectGame,
  onLaunchSource,
  onNavigateSection,
  onSelectPlatformLibrary,
  onSyncAll,
  onRecheckFilesystem,
  onSurpriseMe,
  onCreateCollection,
  onEnterConsoleMode,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [scopeFilter, setScopeFilter] = useState<'all' | 'games' | 'commands'>('all');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      setScopeFilter('all');
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [isOpen]);

  const staticItems = useMemo<CommandPaletteAction[]>(() => {
    const navAndActions: CommandPaletteAction[] = [
      ...(onEnterConsoleMode
        ? [
            {
              id: 'act_playstation_mode',
              kind: 'action' as const,
              title: 'Enter PlayStation Mode',
              subtitle:
                'Switch into the full-screen controller-first PS5-inspired console experience',
              keywords: 'playstation ps5 console fullscreen controller gamepad big picture',
              badge: 'Console UI',
              badgeTone: 'blue' as const,
              icon: Gamepad2,
              onExecute: () => {
                onClose();
                onEnterConsoleMode();
              },
            },
          ]
        : []),
      {
        id: 'act_surprise',
        kind: 'action',
        title: 'Surprise Me — Pick a Random Game',
        subtitle: 'Spotlight and inspect a random title from your unified archive',
        keywords: 'random dice play director pick suggest',
        badge: 'Instant',
        badgeTone: 'blue',
        icon: Shuffle,
        onExecute: () => {
          onClose();
          onSurpriseMe();
        },
      },
      {
        id: 'act_sync_all',
        kind: 'action',
        title: 'Synchronize All Connected Platforms',
        subtitle: 'Scan Epic, Steam, GOG, Amazon, Ubisoft, EA & custom folders now',
        keywords: 'refresh sync update import epic steam gog',
        badge: 'Sync',
        badgeTone: 'emerald',
        icon: RefreshCw,
        onExecute: () => {
          onClose();
          onSyncAll();
        },
      },
      {
        id: 'act_verify_disk',
        kind: 'action',
        title: 'Verify Local Installation Paths',
        subtitle: 'Run deterministic disk check across all installed game folders',
        keywords: 'filesystem check disk verify exe missing',
        badge: 'Truth Engine',
        badgeTone: 'blue',
        icon: HardDrive,
        onExecute: () => {
          onClose();
          onRecheckFilesystem();
        },
      },
      {
        id: 'act_new_collection',
        kind: 'action',
        title: 'Create New Curated Collection',
        subtitle: 'Group games across multiple storefronts into a custom shelf',
        keywords: 'new collection shelf folder create add',
        icon: FolderPlus,
        onExecute: () => {
          onClose();
          onCreateCollection();
        },
      },
      {
        id: 'nav_home',
        kind: 'navigation',
        title: 'Go to Home Command Center',
        subtitle: 'Featured hero stage, recent activity, truth gauge & Play Director',
        keywords: 'dashboard home overview spotlight',
        icon: Home,
        onExecute: () => {
          onClose();
          onNavigateSection('home');
        },
      },
      {
        id: 'nav_library',
        kind: 'navigation',
        title: 'Browse Full Unified Library',
        subtitle: `Explore all ${games.length} canonical titles across every storefront`,
        keywords: 'all games library grid table archive',
        badge: `${games.length}`,
        badgeTone: 'slate',
        icon: LayoutGrid,
        onExecute: () => {
          onClose();
          onNavigateSection('all_games');
        },
      },
      {
        id: 'nav_installed',
        kind: 'navigation',
        title: 'View Installed & Ready Games',
        subtitle: 'Filter immediately to games installed on local drives',
        keywords: 'installed local disk ready launch',
        icon: Play,
        onExecute: () => {
          onClose();
          onNavigateSection('installed_games');
        },
      },
      {
        id: 'nav_truth',
        kind: 'navigation',
        title: 'Open Library Truth Center',
        subtitle: 'Review non-destructive integrity suggestions, provenance & audit log',
        keywords: 'truth integrity review queue duplicate audit',
        badge: unresolvedReviewCount > 0 ? `${unresolvedReviewCount} Review` : 'Healthy',
        badgeTone: unresolvedReviewCount > 0 ? 'amber' : 'emerald',
        icon: ShieldCheck,
        onExecute: () => {
          onClose();
          onNavigateSection('truth_center');
        },
      },
      {
        id: 'nav_localization_studio',
        kind: 'navigation',
        title: 'Open التعريب — Localization Studio',
        subtitle:
          'Unity-first Arabic localization, side-by-side RTL editor, glossary, font cmap lab & safe installer',
        keywords: 'arabic localization studio تعريب عربي translation unity rtl font hollow knight ori deaths door',
        badge: 'التعريب',
        badgeTone: 'emerald',
        icon: Languages,
        onExecute: () => {
          onClose();
          onNavigateSection('localization_studio');
        },
      },
      {
        id: 'nav_backlog',
        kind: 'navigation',
        title: 'Open Play Director & Backlog Board',
        subtitle: 'Kanban planner for Up Next, Playing Now, On Hold & Completed',
        keywords: 'backlog planner kanban queue playing completed',
        icon: Sparkles,
        onExecute: () => {
          onClose();
          onNavigateSection('backlog');
        },
      },
      {
        id: 'nav_accounts',
        kind: 'navigation',
        title: 'Manage Connected Platforms & Import',
        subtitle: 'Configure storefront accounts, API keys, or manual JSON imports',
        keywords: 'accounts platforms connect import json manual',
        icon: Layers,
        onExecute: () => {
          onClose();
          onNavigateSection('connected_accounts');
        },
      },
      {
        id: 'nav_achievements',
        kind: 'navigation',
        title: 'Achievements & Playtime Telemetry',
        subtitle: 'Inspect recorded playtime and unlocked achievements',
        keywords: 'achievements trophies stats hours playtime',
        icon: Trophy,
        onExecute: () => {
          onClose();
          onNavigateSection('achievements');
        },
      },
      {
        id: 'nav_diagnostics',
        kind: 'navigation',
        title: 'System Tools & Sync Logs',
        subtitle: 'Inspect connector synchronization history and redacted logs',
        keywords: 'tools logs diagnostics history debug',
        icon: Wrench,
        onExecute: () => {
          onClose();
          onNavigateSection('diagnostics');
        },
      },
      {
        id: 'nav_settings',
        kind: 'navigation',
        title: 'Application Settings & SQLite Backup',
        subtitle: 'Configure custom game folders, launch preferences & database backups',
        keywords: 'settings preferences backup restore sqlite folders',
        icon: Settings,
        onExecute: () => {
          onClose();
          onNavigateSection('settings');
        },
      },
    ];

    const platformItems: CommandPaletteAction[] = platforms
      .filter((p) => p.importedGamesCount > 0)
      .sort((a, b) => b.importedGamesCount - a.importedGamesCount)
      .map((p) => ({
        id: `plat_${p.platformId}`,
        kind: 'platform' as const,
        title: `${p.platformName} Library`,
        subtitle: `Filter library to ${p.importedGamesCount} imported ${p.platformName} titles`,
        keywords: `${p.platformId} ${p.platformName} store platform`,
        badge: `${p.importedGamesCount} games`,
        badgeTone: 'blue' as const,
        platformId: p.platformId,
        onExecute: () => {
          onClose();
          onSelectPlatformLibrary(p.platformId);
        },
      }));

    return [...navAndActions, ...platformItems];
  }, [
    games.length,
    platforms,
    unresolvedReviewCount,
    onClose,
    onSurpriseMe,
    onSyncAll,
    onRecheckFilesystem,
    onCreateCollection,
    onNavigateSection,
    onSelectPlatformLibrary,
  ]);

  const gameFuse = useMemo(
    () =>
      new Fuse(games, {
        keys: [
          { name: 'title', weight: 0.55 },
          { name: 'developer', weight: 0.2 },
          { name: 'genres', weight: 0.15 },
          { name: 'sources.platformName', weight: 0.1 },
        ],
        threshold: 0.34,
        ignoreLocation: true,
      }),
    [games]
  );

  const staticFuse = useMemo(
    () =>
      new Fuse(staticItems, {
        keys: [
          { name: 'title', weight: 0.55 },
          { name: 'subtitle', weight: 0.25 },
          { name: 'keywords', weight: 0.2 },
        ],
        threshold: 0.36,
        ignoreLocation: true,
      }),
    [staticItems]
  );

  const results = useMemo<CommandPaletteAction[]>(() => {
    const trimmed = query.trim();

    const toGameAction = (g: GameEntry): CommandPaletteAction => {
      const installedSrc = g.sources.find((s) => s.installationStatus === 'installed');
      const launchableSrc = installedSrc || g.sources.find((s) => Boolean(s.launchUri)) || g.sources[0];
      const storeNames = g.sources.map((s) => s.platformName).join(' • ');
      const hours = g.playtimeMinutes > 0 ? ` • ${(g.playtimeMinutes / 60).toFixed(1)}h` : '';

      return {
        id: `game_${g.id}`,
        kind: 'game',
        title: g.title,
        subtitle: `${storeNames}${g.developer ? ` — ${g.developer}` : ''}${hours}`,
        badge: installedSrc ? 'Installed' : 'Owned',
        badgeTone: installedSrc ? 'emerald' : 'slate',
        game: g,
        onExecute: () => {
          onClose();
          onInspectGame(g.id);
        },
        onSecondaryLaunch: launchableSrc
          ? () => {
              onClose();
              onLaunchSource(launchableSrc);
            }
          : undefined,
      };
    };

    if (!trimmed) {
      const featuredGames = [...games]
        .sort((a, b) => {
          const instDiff =
            (b.installationStatus === 'installed' ? 1 : 0) -
            (a.installationStatus === 'installed' ? 1 : 0);
          if (instDiff !== 0) return instDiff;
          const favDiff = (b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0);
          if (favDiff !== 0) return favDiff;
          return (b.addedAt || '').localeCompare(a.addedAt || '');
        })
        .slice(0, 8)
        .map(toGameAction);

      if (scopeFilter === 'games') return featuredGames;
      if (scopeFilter === 'commands') return staticItems;
      return [...staticItems.slice(0, 6), ...featuredGames, ...staticItems.slice(6, 12)];
    }

    const matchedCommands =
      scopeFilter === 'games' ? [] : staticFuse.search(trimmed).slice(0, 6).map((r) => r.item);

    let matchedGames: CommandPaletteAction[] = [];
    if (scopeFilter !== 'commands') {
      const lower = trimmed.toLowerCase();
      const exacts = games.filter((g) => g.title.toLowerCase().includes(lower));
      const fuzzies = gameFuse.search(trimmed).map((r) => r.item);
      const deduped = new Map<string, GameEntry>();
      for (const g of [...exacts, ...fuzzies]) {
        deduped.set(g.id, g);
        if (deduped.size >= 18) break;
      }
      matchedGames = Array.from(deduped.values()).map(toGameAction);
    }

    return [...matchedGames, ...matchedCommands];
  }, [query, scopeFilter, games, staticItems, gameFuse, staticFuse, onClose, onInspectGame, onLaunchSource]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, scopeFilter]);

  useEffect(() => {
    if (!listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-cmd-index="${activeIndex}"]`);
    if (activeEl && typeof (activeEl as HTMLElement).scrollIntoView === 'function') {
      (activeEl as HTMLElement).scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.length > 0 ? (prev - 1 + results.length) % results.length : 0
      );
      return;
    }
    if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      const target = results[activeIndex];
      if ((e.ctrlKey || e.shiftKey) && target.onSecondaryLaunch) {
        target.onSecondaryLaunch();
      } else {
        target.onExecute();
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[9vh] px-4 bg-[#030912]/80 backdrop-blur-md"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Universal Command Palette"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="ugl-animate-modal w-full max-w-2xl rounded-2xl bg-[#091729]/98 border border-sky-400/30 shadow-[0_30px_90px_-10px_rgba(0,0,0,0.95),0_0_40px_-10px_rgba(8,123,255,0.35)] overflow-hidden flex flex-col max-h-[76vh]"
      >
        {/* Top Command Input Bar */}
        <div className="px-4 py-3.5 border-b border-sky-400/15 bg-[#071322] flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#087BFF]/30 to-[#22D3EE]/20 border border-[#38BDF8]/35 flex items-center justify-center shrink-0">
            <Search className="w-4 h-4 text-[#38BDF8]" />
          </div>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search any game, storefront, view, or command..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-400 outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
              title="Clear query"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <kbd className="px-2 py-1 rounded-md text-[10px] font-mono text-slate-300 bg-[#050E1A] border border-white/10">
            ESC
          </kbd>
        </div>

        {/* Scope Filter Pills */}
        <div className="px-4 py-2 bg-[#081526]/90 border-b border-white/[0.06] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All Results' },
                { id: 'games', label: `Games (${games.length})` },
                { id: 'commands', label: 'Commands & Platforms' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setScopeFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                  scopeFilter === tab.id
                    ? 'bg-[#087BFF] text-white shadow-[0_2px_12px_rgba(8,123,255,0.45)]'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-400 font-mono">
            {results.length} {results.length === 1 ? 'match' : 'matches'}
          </span>
        </div>

        {/* Results List */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2 space-y-1">
          {results.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Command className="w-7 h-7 text-slate-500 mx-auto" />
              <div className="text-xs font-bold text-slate-200">
                No matching games or commands for &ldquo;{query}&rdquo;
              </div>
              <div className="text-[11px] text-slate-400">
                Try searching by game title, developer, genre, or platform name.
              </div>
            </div>
          ) : (
            results.map((item, idx) => {
              const isSelected = idx === activeIndex;
              const Icon = item.icon;
              const primaryPlatform = item.game?.sources[0]?.platformId || item.platformId || 'steam';

              let badgeCls = 'bg-white/[0.07] text-slate-300 border-white/10';
              if (item.badgeTone === 'emerald') {
                badgeCls = 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35';
              } else if (item.badgeTone === 'blue') {
                badgeCls = 'bg-[#087BFF]/25 text-sky-200 border-[#38BDF8]/40';
              } else if (item.badgeTone === 'amber') {
                badgeCls = 'bg-amber-500/20 text-amber-300 border-amber-400/35';
              }

              return (
                <div
                  key={item.id}
                  data-cmd-index={idx}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => item.onExecute()}
                  className={`group flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border transition cursor-pointer ${
                    isSelected
                      ? 'bg-gradient-to-r from-[#087BFF]/28 via-[#087BFF]/14 to-transparent border-[#38BDF8]/50 shadow-[0_4px_18px_rgba(8,123,255,0.18)]'
                      : 'bg-transparent border-transparent hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {item.kind === 'game' && item.game ? (
                      <div className="relative w-9 h-12 rounded-lg overflow-hidden shrink-0 bg-[#050E1A] ring-1 ring-white/15">
                        <img
                          src={
                            item.game.coverImage ||
                            buildFallbackCoverSvg(item.game.title, primaryPlatform)
                          }
                          alt={item.game.title}
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = buildFallbackCoverSvg(
                              item.game!.title,
                              primaryPlatform
                            );
                          }}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : item.kind === 'platform' && item.platformId ? (
                      <div className="w-9 h-9 rounded-xl bg-[#0D1D31] border border-white/10 flex items-center justify-center shrink-0">
                        <PlatformIcon platformId={item.platformId} size="sm" />
                      </div>
                    ) : (
                      <div
                        className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-[#087BFF] border-sky-300/50 text-white'
                            : 'bg-[#0D1D31] border-white/10 text-sky-300'
                        }`}
                      >
                        {Icon ? <Icon className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white truncate">{item.title}</span>
                        {item.kind === 'game' && item.game && (
                          <span className="inline-flex items-center gap-1 shrink-0">
                            {item.game.sources.slice(0, 3).map((s) => (
                              <PlatformIcon key={s.sourceId} platformId={s.platformId} size="xs" />
                            ))}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.badge && (
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${badgeCls}`}
                      >
                        {item.badge}
                      </span>
                    )}

                    {item.kind === 'game' && item.onSecondaryLaunch && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          item.onSecondaryLaunch!();
                        }}
                        title="Launch immediately (Shift+Enter)"
                        className="opacity-0 group-hover:opacity-100 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-extrabold transition cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-slate-950" />
                        <span>Launch</span>
                      </button>
                    )}

                    {isSelected && (
                      <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-semibold text-sky-300">
                        {item.kind === 'game' ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <CornerDownLeft className="w-3.5 h-3.5" />
                        )}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Keyboard Hints */}
        <div className="px-4 py-2.5 bg-[#06111F] border-t border-sky-400/15 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 font-mono text-[10px] text-slate-200">
                ↑↓
              </kbd>
              <span>Navigate</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 font-mono text-[10px] text-slate-200">
                Enter
              </kbd>
              <span>Inspect / Run</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 font-mono text-[10px] text-slate-200">
                Shift+Enter
              </kbd>
              <span>Quick Launch</span>
            </span>
          </div>
          <span className="text-sky-300/90 font-medium">Universal Command Center</span>
        </div>
      </div>
    </div>
  );
};
