import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Columns,
  Database,
  Download,
  FolderPlus,
  HardDrive,
  List,
  ListTodo,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sliders,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AppSettings,
  BacklogPriority,
  BacklogStatus,
  DiagnosticLog,
  GameEntry,
  PortableCurationBundle,
  PortableCurationPreview,
  RestorePreviewReport,
  SyncReport,
} from '../types/models';
import {
  buildFallbackCoverSvg,
  InstallationBadge,
  OwnershipBadge,
  PlatformPill,
} from './PlatformBadge';

interface BacklogViewProps {
  games: GameEntry[];
  onSelectGame: (game: GameEntry) => void;
  onUpdateBacklog: (
    gameId: string,
    updates: {
      backlogStatus?: BacklogStatus;
      backlogPriority?: BacklogPriority;
      personalRating?: number;
    }
  ) => void;
}

export const BacklogPlannerView: React.FC<BacklogViewProps> = ({
  games,
  onSelectGame,
  onUpdateBacklog,
}) => {
  const [plannerMode, setPlannerMode] = useState<'board' | 'table'>('board');
  const [statusFilter, setStatusFilter] = useState<BacklogStatus | 'all'>('all');
  const [sortBy, setSortBy] = useState<'priority' | 'playtime' | 'rating' | 'title'>('priority');
  const [quickAddSearch, setQuickAddSearch] = useState('');

  const priorityRank: Record<BacklogPriority, number> = {
    critical: 4,
    high: 3,
    medium: 2,
    low: 1,
    none: 0,
  };

  const statusColumns: Array<{
    key: BacklogStatus;
    label: string;
    subtitle: string;
    accentText: string;
    accentBorder: string;
    badgeBg: string;
  }> = [
    {
      key: 'want_to_play',
      label: 'Up Next / Queue',
      subtitle: 'Planned for near future',
      accentText: 'text-sky-300',
      accentBorder: 'border-sky-500/35',
      badgeBg: 'bg-sky-500/15 text-sky-200',
    },
    {
      key: 'playing',
      label: 'Currently Playing',
      subtitle: 'In active rotation',
      accentText: 'text-indigo-300',
      accentBorder: 'border-indigo-500/40',
      badgeBg: 'bg-indigo-500/20 text-indigo-200',
    },
    {
      key: 'on_hold',
      label: 'On Hold',
      subtitle: 'Paused playthrough',
      accentText: 'text-amber-300',
      accentBorder: 'border-amber-500/35',
      badgeBg: 'bg-amber-500/15 text-amber-200',
    },
    {
      key: 'completed',
      label: 'Completed',
      subtitle: 'Finished main campaign',
      accentText: 'text-emerald-300',
      accentBorder: 'border-emerald-500/35',
      badgeBg: 'bg-emerald-500/15 text-emerald-200',
    },
    {
      key: 'abandoned',
      label: 'Retired',
      subtitle: 'Stepped away',
      accentText: 'text-rose-300',
      accentBorder: 'border-rose-500/35',
      badgeBg: 'bg-rose-500/15 text-rose-200',
    },
  ];

  // Smart recommendations from the user's real library
  const curatorRecommendations = useMemo(() => {
    const unassigned = games.filter((g) => g.backlogStatus === 'none');
    const readyInstalled = unassigned.find((g) => g.installationStatus === 'installed');
    const multiStoreGem = unassigned.find(
      (g) => g.sources.length > 1 && g.id !== readyInstalled?.id
    );
    const cloudGem = unassigned.find(
      (g) =>
        g.cloudAvailability.length > 0 &&
        g.id !== readyInstalled?.id &&
        g.id !== multiStoreGem?.id
    );
    return [
      readyInstalled && {
        tag: 'Ready on Disk',
        reason: 'Installed locally and ready for immediate launch',
        game: readyInstalled,
      },
      multiStoreGem && {
        tag: 'Multi-Store Pick',
        reason: `Owned across ${multiStoreGem.sources.map((s) => s.platformName).join(' & ')}`,
        game: multiStoreGem,
      },
      cloudGem && {
        tag: 'Instant Cloud Stream',
        reason: `Compatible with ${cloudGem.cloudAvailability[0]?.serviceName}`,
        game: cloudGem,
      },
    ].filter(Boolean) as Array<{ tag: string; reason: string; game: GameEntry }>;
  }, [games]);

  const quickAddMatches = useMemo(() => {
    const q = quickAddSearch.trim().toLowerCase();
    if (!q) return [];
    return games
      .filter((g) => g.title.toLowerCase().includes(q))
      .slice(0, 6);
  }, [games, quickAddSearch]);

  const backlogGames = useMemo(() => {
    return games
      .filter((g) => (statusFilter === 'all' ? true : g.backlogStatus === statusFilter))
      .sort((a, b) => {
        if (sortBy === 'priority') {
          const diff = priorityRank[b.backlogPriority] - priorityRank[a.backlogPriority];
          if (diff !== 0) return diff;
        } else if (sortBy === 'playtime') {
          return b.playtimeMinutes - a.playtimeMinutes;
        } else if (sortBy === 'rating') {
          return (b.personalRating ?? 0) - (a.personalRating ?? 0);
        }
        return a.title.localeCompare(b.title);
      });
  }, [games, statusFilter, sortBy]);

  const totalAssigned = games.filter((g) => g.backlogStatus !== 'none').length;

  return (
    <div className="space-y-6">
      {/* Executive Planner Header */}
      <div className="ugl-surface-elevated rounded-2xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-widest text-indigo-400 mb-1">
              Personal Curator & Play Companion
            </div>
            <h2 className="text-2xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
              Backlog & Play Planner
              <span className="px-2.5 py-0.5 text-xs font-bold rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                {totalAssigned} Active in Planner
              </span>
            </h2>
            <p className="text-xs text-slate-400 mt-1 max-w-2xl">
              Organize what to play next, track active playthroughs, and record personal ratings
              across your entire multi-platform collection.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Board vs Table Switcher */}
            <div className="inline-flex rounded-xl bg-[#050E1A] p-1 border border-white/[0.07]">
              <button
                onClick={() => setPlannerMode('board')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  plannerMode === 'board'
                    ? 'bg-[#087BFF] text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Columns className="w-3.5 h-3.5" />
                Kanban Board
              </button>
              <button
                onClick={() => setPlannerMode('table')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  plannerMode === 'table'
                    ? 'bg-[#087BFF] text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                Full Library Table
              </button>
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200 outline-none"
            >
              <option value="priority">Sort: Personal Priority</option>
              <option value="playtime">Sort: Playtime</option>
              <option value="rating">Sort: Personal Rating</option>
              <option value="title">Sort: Alphabetical (A–Z)</option>
            </select>
          </div>
        </div>

        {/* Quick-Queue Search Bar + Stage Summary Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start pt-1">
          {/* Quick Queue Picker */}
          <div className="lg:col-span-5 relative">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Quick-Add Any Library Title to Planner
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={quickAddSearch}
                onChange={(e) => setQuickAddSearch(e.target.value)}
                placeholder="Type any game title to assign to Up Next or Playing..."
                className="w-full bg-[#050E1A] border border-white/10 focus:border-indigo-500 rounded-xl pl-9 pr-8 py-2 text-xs text-white outline-none"
              />
              {quickAddSearch && (
                <button
                  onClick={() => setQuickAddSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {quickAddMatches.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-[#0e111b] border border-white/15 rounded-xl shadow-2xl p-2 space-y-1">
                {quickAddMatches.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg hover:bg-white/[0.05] text-xs"
                  >
                    <span className="font-semibold text-white truncate">{m.title}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => {
                          onUpdateBacklog(m.id, {
                            backlogStatus: 'want_to_play',
                            backlogPriority:
                              m.backlogPriority === 'none' ? 'high' : m.backlogPriority,
                          });
                          setQuickAddSearch('');
                        }}
                        className="px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 text-[10px] font-semibold cursor-pointer"
                      >
                        + Up Next
                      </button>
                      <button
                        onClick={() => {
                          onUpdateBacklog(m.id, {
                            backlogStatus: 'playing',
                            backlogPriority: 'critical',
                          });
                          setQuickAddSearch('');
                        }}
                        className="px-2 py-1 rounded bg-[#087BFF] hover:bg-indigo-500 text-white text-[10px] font-semibold cursor-pointer"
                      >
                        + Playing Now
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 5 Stage Counter Pills */}
          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {statusColumns.map((col) => {
              const count = games.filter((g) => g.backlogStatus === col.key).length;
              const active = statusFilter === col.key;
              return (
                <button
                  key={col.key}
                  onClick={() => {
                    setStatusFilter(active ? 'all' : col.key);
                    if (plannerMode === 'board' && !active) {
                      setPlannerMode('table');
                    }
                  }}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    active
                      ? 'bg-[#087BFF]/20 border-indigo-400 ring-1 ring-indigo-400/30'
                      : 'bg-[#050E1A]/80 border-white/[0.06] hover:border-white/15'
                  }`}
                >
                  <div className="text-xl font-extrabold text-white">{count}</div>
                  <div className={`text-[11px] font-bold mt-0.5 truncate ${col.accentText}`}>
                    {col.label}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Smart "What Should I Play Next?" Curator Strip */}
      {curatorRecommendations.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              Curator Suggestions From Your Library
            </h3>
            <span className="text-[11px] text-slate-500">
              One-click queue into your active rotation
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {curatorRecommendations.map(({ tag, reason, game }) => {
              const fallback = buildFallbackCoverSvg(
                game.title,
                game.sources[0]?.platformId || 'steam'
              );
              return (
                <div
                  key={game.id}
                  className="ugl-surface-elevated rounded-2xl p-3.5 flex items-center gap-3.5 group"
                >
                  <img
                    src={game.coverImage || fallback}
                    alt={game.title}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = fallback;
                    }}
                    onClick={() => onSelectGame(game)}
                    className="w-14 h-20 rounded-lg object-cover shrink-0 bg-[#050E1A] ring-1 ring-white/10 cursor-pointer"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <span className="inline-block px-2 py-0.5 text-[10px] font-bold rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                      {tag}
                    </span>
                    <h4
                      onClick={() => onSelectGame(game)}
                      className="text-xs font-bold text-white truncate hover:text-indigo-300 cursor-pointer"
                    >
                      {game.title}
                    </h4>
                    <p className="text-[11px] text-slate-400 truncate">{reason}</p>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        onClick={() =>
                          onUpdateBacklog(game.id, {
                            backlogStatus: 'want_to_play',
                            backlogPriority: 'high',
                          })
                        }
                        className="px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-[10px] font-semibold transition cursor-pointer"
                      >
                        + Queue Up Next
                      </button>
                      <button
                        onClick={() =>
                          onUpdateBacklog(game.id, {
                            backlogStatus: 'playing',
                            backlogPriority: 'critical',
                          })
                        }
                        className="px-2.5 py-1 rounded-md bg-[#087BFF] hover:bg-indigo-500 text-white text-[10px] font-semibold transition cursor-pointer"
                      >
                        Start Playing
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Planner Mode 1: Interactive 5-Column Kanban Board */}
      {plannerMode === 'board' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4">
          {statusColumns.map((col) => {
            const colGames = games
              .filter((g) => g.backlogStatus === col.key)
              .sort((a, b) => priorityRank[b.backlogPriority] - priorityRank[a.backlogPriority]);

            return (
              <div
                key={col.key}
                className="ugl-surface-elevated rounded-2xl p-3.5 flex flex-col min-h-[380px]"
              >
                <div className="flex items-center justify-between pb-3 mb-3 border-b border-white/[0.07]">
                  <div>
                    <h3 className={`text-xs font-extrabold ${col.accentText}`}>{col.label}</h3>
                    <p className="text-[10px] text-slate-500">{col.subtitle}</p>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[11px] font-bold rounded-full ${col.badgeBg}`}
                  >
                    {colGames.length}
                  </span>
                </div>

                {colGames.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center p-4 border border-dashed border-white/[0.06] rounded-xl">
                    <p className="text-xs font-semibold text-slate-400">No titles in {col.label}</p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Use the Quick-Add search bar above or switch to Table View to assign games.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5 flex-1">
                    {colGames.map((g) => {
                      const fallback = buildFallbackCoverSvg(
                        g.title,
                        g.sources[0]?.platformId || 'steam'
                      );
                      return (
                        <div
                          key={g.id}
                          className="p-2.5 rounded-xl bg-[#050E1A]/90 border border-white/[0.07] hover:border-indigo-500/40 transition space-y-2"
                        >
                          <div className="flex items-start gap-2.5">
                            <img
                              src={g.coverImage || fallback}
                              alt={g.title}
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).src = fallback;
                              }}
                              onClick={() => onSelectGame(g)}
                              className="w-10 h-14 rounded-md object-cover shrink-0 cursor-pointer bg-slate-950"
                            />
                            <div className="min-w-0 flex-1">
                              <button
                                onClick={() => onSelectGame(g)}
                                className="text-xs font-bold text-white hover:text-indigo-300 text-left line-clamp-1 cursor-pointer"
                              >
                                {g.title}
                              </button>
                              <div className="flex flex-wrap gap-1 mt-1">
                                {g.sources.slice(0, 2).map((s) => (
                                  <PlatformPill
                                    key={s.sourceId}
                                    platformId={s.platformId}
                                    showDot={false}
                                  />
                                ))}
                              </div>
                              {g.backlogPriority !== 'none' && (
                                <span className="inline-block mt-1 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                                  Priority: {g.backlogPriority}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-1 pt-1.5 border-t border-white/[0.05]">
                            <select
                              value={g.backlogStatus}
                              onChange={(e) =>
                                onUpdateBacklog(g.id, {
                                  backlogStatus: e.target.value as BacklogStatus,
                                })
                              }
                              className="bg-[#081526] border border-white/10 rounded-md px-1.5 py-0.5 text-[10px] text-slate-200 outline-none"
                            >
                              <option value="want_to_play">Up Next</option>
                              <option value="playing">Playing</option>
                              <option value="on_hold">On Hold</option>
                              <option value="completed">Completed</option>
                              <option value="abandoned">Retired</option>
                              <option value="none">Remove</option>
                            </select>

                            <select
                              value={g.backlogPriority}
                              onChange={(e) =>
                                onUpdateBacklog(g.id, {
                                  backlogPriority: e.target.value as BacklogPriority,
                                })
                              }
                              className="bg-[#081526] border border-white/10 rounded-md px-1.5 py-0.5 text-[10px] text-slate-300 outline-none"
                            >
                              <option value="none">Prio: None</option>
                              <option value="critical">★ Critical</option>
                              <option value="high">High</option>
                              <option value="medium">Medium</option>
                              <option value="low">Low</option>
                            </select>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* Planner Mode 2: Full Library Structured Table View */
        <div className="ugl-surface-elevated rounded-2xl overflow-hidden">
          <div className="px-5 py-3 bg-[#050E1A] border-b border-white/[0.07] flex items-center justify-between">
            <span className="text-xs font-bold text-slate-300">
              Showing { Math.min(80, backlogGames.length) } of {backlogGames.length} Titles
            </span>
            {statusFilter !== 'all' && (
              <button
                onClick={() => setStatusFilter('all')}
                className="text-xs text-indigo-400 hover:text-indigo-300 font-semibold cursor-pointer"
              >
                Show All Library Titles
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#050E1A]/90 text-slate-400 border-b border-white/[0.07] uppercase tracking-wider text-[10px] font-bold">
                  <th className="py-3.5 px-4">Game Title</th>
                  <th className="py-3.5 px-4">Storefronts</th>
                  <th className="py-3.5 px-4">Ownership & State</th>
                  <th className="py-3.5 px-4">Playtime</th>
                  <th className="py-3.5 px-4">Planner Stage</th>
                  <th className="py-3.5 px-4">Priority</th>
                  <th className="py-3.5 px-4">Personal Rating</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-slate-200">
                {backlogGames.slice(0, 80).map((g) => {
                  const fallback = buildFallbackCoverSvg(
                    g.title,
                    g.sources[0]?.platformId || 'steam'
                  );
                  return (
                    <tr key={g.id} className="hover:bg-white/[0.03] transition">
                      <td className="py-2.5 px-4">
                        <button
                          onClick={() => onSelectGame(g)}
                          className="flex items-center gap-3 text-left hover:text-indigo-300 transition cursor-pointer"
                        >
                          <img
                            src={g.coverImage || fallback}
                            alt={g.title}
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).src = fallback;
                            }}
                            className="w-8 h-11 rounded object-cover shrink-0 bg-[#050E1A]"
                          />
                          <div>
                            <div className="font-bold text-white">{g.title}</div>
                            {g.personalNotes && (
                              <div className="text-[11px] text-slate-400 truncate max-w-xs">
                                “{g.personalNotes}”
                              </div>
                            )}
                          </div>
                        </button>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex flex-wrap gap-1">
                          {g.sources.map((s) => (
                            <PlatformPill key={s.sourceId} platformId={s.platformId} />
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-1.5">
                          <OwnershipBadge status={g.ownershipStatus} compact />
                          <InstallationBadge status={g.installationStatus} compact />
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-300 font-mono">
                        {g.playtimeMinutes > 0
                          ? `${(g.playtimeMinutes / 60).toFixed(1)}h`
                          : '—'}
                      </td>
                      <td className="py-2.5 px-4">
                        <select
                          value={g.backlogStatus}
                          onChange={(e) =>
                            onUpdateBacklog(g.id, {
                              backlogStatus: e.target.value as BacklogStatus,
                            })
                          }
                          className="bg-[#050E1A] border border-white/10 rounded-lg px-2.5 py-1 text-xs text-white outline-none"
                        >
                          <option value="none">Unassigned</option>
                          <option value="want_to_play">Up Next / Queue</option>
                          <option value="playing">Currently Playing</option>
                          <option value="on_hold">On Hold</option>
                          <option value="completed">Completed</option>
                          <option value="abandoned">Retired</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-4">
                        <select
                          value={g.backlogPriority}
                          onChange={(e) =>
                            onUpdateBacklog(g.id, {
                              backlogPriority: e.target.value as BacklogPriority,
                            })
                          }
                          className="bg-[#050E1A] border border-white/10 rounded-lg px-2.5 py-1 text-xs text-white outline-none"
                        >
                          <option value="none">None</option>
                          <option value="critical">★ Critical</option>
                          <option value="high">High</option>
                          <option value="medium">Medium</option>
                          <option value="low">Low</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-1 text-amber-400 font-semibold">
                          <Star className="w-3.5 h-3.5 fill-amber-400" />
                          <span>{g.personalRating ? `${g.personalRating}/10` : '—'}</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

interface DiagnosticsViewProps {
  syncHistory: SyncReport[];
  diagnosticLogs: DiagnosticLog[];
  databasePath: string;
}

export const DiagnosticsLogsView: React.FC<DiagnosticsViewProps> = ({
  syncHistory,
  diagnosticLogs,
  databasePath,
}) => {
  const [levelFilter, setLevelFilter] = useState<'all' | 'info' | 'warn' | 'error'>('all');
  const [logSearch, setLogSearch] = useState('');

  const filteredLogs = diagnosticLogs.filter((l) => {
    if (levelFilter !== 'all' && l.level !== levelFilter) return false;
    if (logSearch.trim()) {
      const q = logSearch.toLowerCase();
      return (
        l.message.toLowerCase().includes(q) ||
        (l.platformId || '').toLowerCase().includes(q) ||
        l.operation.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="ugl-surface-elevated rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-widest text-indigo-400 mb-1">
            Engine Telemetry & Security Audit
          </div>
          <h2 className="text-2xl font-extrabold text-white tracking-tight flex items-center gap-2">
            Synchronization History & Redacted Diagnostics
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Inspect every account synchronization job and connector event. API keys, bearer tokens,
            and cookies are automatically redacted via <code className="text-indigo-300">redactSecrets()</code>.
          </p>
        </div>
        <div className="text-xs text-slate-400 bg-[#050E1A] px-3.5 py-2.5 rounded-xl border border-white/[0.07]">
          <span className="text-slate-500 block text-[10px] uppercase tracking-wider font-bold">
            Active SQLite Storage Engine
          </span>
          <code className="text-indigo-300 text-[11px]">{databasePath}</code>
        </div>
      </div>

      {/* Sync Reports */}
      <div className="ugl-surface-elevated rounded-2xl p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">Recent Synchronization Jobs</h3>
          <span className="text-xs text-slate-400">{syncHistory.length} recorded runs</span>
        </div>
        <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
          {syncHistory.map((rep) => (
            <div
              key={rep.id}
              className="p-3.5 rounded-xl bg-[#050E1A]/85 border border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-md font-bold uppercase text-[10px] ${
                      rep.status === 'success'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : rep.status === 'partial'
                          ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                          : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                    }`}
                  >
                    {rep.status}
                  </span>
                  <strong className="text-white">{rep.platformName}</strong>
                  <span className="text-slate-500 font-mono text-[11px]">• {rep.operation}</span>
                </div>
                <p className="text-slate-300">{rep.message}</p>
                {rep.errorDetails && (
                  <p className="text-rose-400 font-mono text-[11px]">{rep.errorDetails}</p>
                )}
              </div>
              <div className="text-right text-[11px] text-slate-400 shrink-0 font-mono">
                <div>{new Date(rep.completedAt).toLocaleString()}</div>
                <div className="text-slate-300">
                  Found: <strong>{rep.gamesFound}</strong> (+{rep.gamesAdded} new / ~
                  {rep.gamesUpdated} updated)
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Diagnostic Event Log */}
      <div className="ugl-surface-elevated rounded-2xl p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-white">Diagnostic Event Stream</h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Filter logs..."
                className="bg-[#050E1A] border border-white/10 rounded-lg pl-8 pr-3 py-1 text-xs text-white outline-none"
              />
            </div>
            <div className="flex items-center gap-1 bg-[#050E1A] p-1 rounded-lg border border-white/[0.07]">
              {(['all', 'info', 'warn', 'error'] as const).map((lvl) => (
                <button
                  key={lvl}
                  onClick={() => setLevelFilter(lvl)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold uppercase transition cursor-pointer ${
                    levelFilter === lvl
                      ? 'bg-[#087BFF] text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-1.5 max-h-80 overflow-y-auto font-mono text-xs">
          {filteredLogs.map((log) => (
            <div
              key={log.id}
              className="p-2.5 rounded-xl bg-[#050E1A]/90 border border-white/[0.06] flex items-start gap-3"
            >
              <span className="text-slate-500 shrink-0">
                {new Date(log.timestamp).toLocaleTimeString()}
              </span>
              <span
                className={`uppercase font-bold shrink-0 ${
                  log.level === 'error'
                    ? 'text-rose-400'
                    : log.level === 'warn'
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              >
                [{log.level}]
              </span>
              <span className="text-indigo-300 shrink-0">[{log.platformId || 'system'}]</span>
              <span className="text-slate-200 break-all">{log.message}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

interface SettingsViewProps {
  settings: AppSettings;
  databasePath: string;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onBackupDatabase: () => Promise<string>;
  onRestoreDatabase: () => Promise<string>;
  onPreviewRestore?: () => Promise<RestorePreviewReport>;
  onExportPortableCuration?: () => PortableCurationBundle;
  onPreviewPortableCuration?: (raw: unknown) => PortableCurationPreview;
  onApplyPortableCuration?: (
    raw: unknown,
    overwriteConflicts: boolean
  ) => {
    appliedGamesCount: number;
    appliedCollectionsCount: number;
  };
  onScanCustomFolders: () => void;
  onEraseAllData: () => void;
}

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  title: string;
  subtitle: string;
}> = ({ checked, onChange, title, subtitle }) => (
  <div
    onClick={() => onChange(!checked)}
    className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#050E1A]/85 border border-white/[0.07] hover:border-white/15 cursor-pointer transition"
  >
    <div className="text-xs">
      <div className="font-bold text-white">{title}</div>
      <div className="text-[11px] text-slate-400 mt-0.5">{subtitle}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`w-10 h-5.5 rounded-full p-0.5 transition-colors shrink-0 relative ${
        checked ? 'bg-[#087BFF]' : 'bg-slate-800'
      }`}
    >
      <span
        className={`block w-4.5 h-4.5 rounded-full bg-white shadow transform transition-transform ${
          checked ? 'translate-x-4.5' : 'translate-x-0'
        }`}
      />
    </button>
  </div>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  databasePath,
  onUpdateSettings,
  onBackupDatabase,
  onRestoreDatabase,
  onPreviewRestore,
  onExportPortableCuration,
  onPreviewPortableCuration,
  onApplyPortableCuration,
  onScanCustomFolders,
  onEraseAllData,
}) => {
  const [newFolderInput, setNewFolderInput] = useState('');
  const [newExcludedInput, setNewExcludedInput] = useState('');
  const [statusBanner, setStatusBanner] = useState('');
  const [showEraseConfirmModal, setShowEraseConfirmModal] = useState(false);

  // Safe SQLite Restore Preview Modal State
  const [restorePreview, setRestorePreview] = useState<RestorePreviewReport | null>(null);
  const [showRestoreModal, setShowRestoreModal] = useState(false);

  // Portable User Curation Export/Import State
  const [curationJsonText, setCurationJsonText] = useState('');
  const [curationPreview, setCurationPreview] = useState<PortableCurationPreview | null>(null);

  const flashBanner = (msg: string) => {
    setStatusBanner(msg);
    setTimeout(() => setStatusBanner(''), 4500);
  };

  const handleOpenRestorePreview = async () => {
    if (onPreviewRestore) {
      const report = await onPreviewRestore();
      setRestorePreview(report);
      setShowRestoreModal(true);
    } else {
      const path = await onRestoreDatabase();
      flashBanner(`Database restored from: ${path}`);
    }
  };

  const handleExportCuration = () => {
    if (!onExportPortableCuration) return;
    const bundle = onExportPortableCuration();
    const formatted = JSON.stringify(bundle, null, 2);
    setCurationJsonText(formatted);
    try {
      const blob = new Blob([formatted], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ugl-curation-bundle-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore in non-browser context
    }
    flashBanner(
      `Exported Portable Curation Bundle (${bundle.gameCuration.length} curated games, ${bundle.collections.length} collections, zero credentials).`
    );
  };

  const handleValidateCurationJson = (rawText: string) => {
    setCurationJsonText(rawText);
    if (!rawText.trim() || !onPreviewPortableCuration) {
      setCurationPreview(null);
      return;
    }
    try {
      const parsed = JSON.parse(rawText);
      const preview = onPreviewPortableCuration(parsed);
      setCurationPreview(preview);
    } catch (e: any) {
      setCurationPreview({
        valid: false,
        exportedAt: '',
        collectionsToAdd: 0,
        collectionsToUpdate: 0,
        gamesMatchedInLibrary: 0,
        gamesUnmatchedInLibrary: 0,
        curationUpdatesCount: 0,
        conflicts: [],
        warnings: [`Malformed JSON syntax: ${e?.message || String(e)}`],
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="ugl-surface-elevated rounded-2xl p-6">
        <div className="text-[10px] font-bold uppercase tracking-widest text-indigo-400 mb-1">
          Desktop Preferences & Local Vault
        </div>
        <h2 className="text-2xl font-extrabold text-white tracking-tight flex items-center gap-2">
          Application Settings, Database & Privacy
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          Configure appearance, launch behavior, automatic synchronization, local game detection,
          SQLite backups, and privacy controls. All settings persist locally.
        </p>
      </div>

      {statusBanner && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-xs font-semibold">
          <Check className="w-4 h-4 text-emerald-400" />
          {statusBanner}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Appearance & Layout */}
        <div className="ugl-surface-elevated rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-white">Interface, Theme & Layout Defaults</h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs text-slate-300 mb-1.5 font-medium">
                Application Theme
              </label>
              <select
                value={settings.theme}
                onChange={(e) =>
                  onUpdateSettings({ theme: e.target.value as 'dark' | 'light' })
                }
                className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
              >
                <option value="dark">Obsidian Archive (Recommended)</option>
                <option value="light">Daylight Slate</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5 font-medium">
                Default Library View
              </label>
              <select
                value={settings.defaultLibraryView}
                onChange={(e) =>
                  onUpdateSettings({
                    defaultLibraryView: e.target.value as AppSettings['defaultLibraryView'],
                  })
                }
                className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
              >
                <option value="grid_large">Cover Artwork Showcase Grid</option>
                <option value="grid_compact">High-Density Compact Grid</option>
                <option value="list_detailed">Detailed Telemetry Table</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs text-slate-300 mb-1.5 font-medium">
                Cover Card Density
              </label>
              <select
                value={settings.cardSize}
                onChange={(e) =>
                  onUpdateSettings({ cardSize: e.target.value as AppSettings['cardSize'] })
                }
                className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
              >
                <option value="small">Compact Scale</option>
                <option value="medium">Balanced Gallery Scale</option>
                <option value="large">Cinema Showcase Scale</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5 font-medium">
                Preferred Launch Protocol
              </label>
              <select
                value={settings.preferredLaunchBehavior}
                onChange={(e) =>
                  onUpdateSettings({
                    preferredLaunchBehavior: e.target
                      .value as AppSettings['preferredLaunchBehavior'],
                  })
                }
                className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
              >
                <option value="prefer_launcher_uri">
                  Platform Protocol URI (steam://, com.epicgames...)
                </option>
                <option value="prefer_installed_exe">
                  Direct Verified Executable (.exe) When Available
                </option>
              </select>
            </div>
          </div>
        </div>

        {/* Desktop Behavior & Synchronization */}
        <div className="ugl-surface-elevated rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">
            Windows Desktop & Synchronization Behavior
          </h3>

          <ToggleSwitch
            checked={settings.autoSyncOnStartup}
            onChange={(next) => onUpdateSettings({ autoSyncOnStartup: next })}
            title="Automatically Synchronize Connected Accounts on Startup"
            subtitle="Runs non-blocking background sync while displaying cached SQLite library immediately"
          />

          <ToggleSwitch
            checked={settings.offlineMode}
            onChange={(next) => onUpdateSettings({ offlineMode: next })}
            title="Strict Offline Mode"
            subtitle="Disables external network requests and operates exclusively from local SQLite database"
          />

          <ToggleSwitch
            checked={settings.launchAtWindowsStartup}
            onChange={(next) => onUpdateSettings({ launchAtWindowsStartup: next })}
            title="Launch at Windows Login"
            subtitle="Registers Universal Game Library in HKCU\Software\Microsoft\Windows\CurrentVersion\Run"
          />

          <ToggleSwitch
            checked={settings.privacyHideAccountIds}
            onChange={(next) => onUpdateSettings({ privacyHideAccountIds: next })}
            title="Streamer & Screenshot Privacy Mode"
            subtitle="Partially masks account IDs across platform cards and game detail views"
          />

          <div className="pt-3 mt-3 border-t border-white/[0.08] space-y-3">
            <div className="text-xs font-bold text-sky-300 uppercase tracking-wider">
              PlayStation Mode (Console Experience)
            </div>

            <ToggleSwitch
              checked={settings.consoleMode?.autoFullscreen !== false}
              onChange={(next) =>
                onUpdateSettings({
                  consoleMode: {
                    autoFullscreen: next,
                    dynamicBackgroundTransitions:
                      settings.consoleMode?.dynamicBackgroundTransitions !== false,
                    backgroundBlur: settings.consoleMode?.backgroundBlur || 'subtle',
                    animationIntensity: settings.consoleMode?.animationIntensity || 'standard',
                    defaultSection: settings.consoleMode?.defaultSection || 'home',
                    entryShortcut: settings.consoleMode?.entryShortcut || 'Ctrl+Shift+P',
                    exitShortcut: settings.consoleMode?.exitShortcut || 'Escape',
                    buttonPromptStyle: settings.consoleMode?.buttonPromptStyle || 'auto',
                    lastSelectedGameId: settings.consoleMode?.lastSelectedGameId,
                  },
                })
              }
              title="Automatic Fullscreen in PlayStation Mode"
              subtitle="Expands to native fullscreen on entry and restores your desktop window size & state upon exit"
            />

            <ToggleSwitch
              checked={settings.consoleMode?.dynamicBackgroundTransitions !== false}
              onChange={(next) =>
                onUpdateSettings({
                  consoleMode: {
                    ...settings.consoleMode!,
                    autoFullscreen: settings.consoleMode?.autoFullscreen !== false,
                    dynamicBackgroundTransitions: next,
                    backgroundBlur: settings.consoleMode?.backgroundBlur || 'subtle',
                    animationIntensity: settings.consoleMode?.animationIntensity || 'standard',
                    defaultSection: settings.consoleMode?.defaultSection || 'home',
                    entryShortcut: settings.consoleMode?.entryShortcut || 'Ctrl+Shift+P',
                    exitShortcut: settings.consoleMode?.exitShortcut || 'Escape',
                    buttonPromptStyle: settings.consoleMode?.buttonPromptStyle || 'auto',
                  },
                })
              }
              title="Dynamic Game Artwork Crossfade"
              subtitle="Adapts the console background atmosphere to the currently highlighted game"
            />

            <ToggleSwitch
              checked={settings.consoleMode?.soundEffectsEnabled !== false}
              onChange={(next) =>
                onUpdateSettings({
                  consoleMode: {
                    ...settings.consoleMode!,
                    autoFullscreen: settings.consoleMode?.autoFullscreen !== false,
                    dynamicBackgroundTransitions:
                      settings.consoleMode?.dynamicBackgroundTransitions !== false,
                    backgroundBlur: settings.consoleMode?.backgroundBlur || 'subtle',
                    animationIntensity: settings.consoleMode?.animationIntensity || 'standard',
                    defaultSection: settings.consoleMode?.defaultSection || 'home',
                    entryShortcut: settings.consoleMode?.entryShortcut || 'Ctrl+Shift+P',
                    exitShortcut: settings.consoleMode?.exitShortcut || 'Escape',
                    buttonPromptStyle: settings.consoleMode?.buttonPromptStyle || 'auto',
                    soundEffectsEnabled: next,
                  },
                })
              }
              title="Console UI Sound Effects"
              subtitle="Subtle electronic feedback when navigating games, confirming selections, and opening menus"
            />

            <div className="flex items-center justify-between gap-4 px-3.5 py-2.5 rounded-xl bg-[#050E1A] border border-white/[0.07]">
              <div>
                <div className="text-xs font-semibold text-white">Console UI Sound Volume</div>
                <div className="text-[11px] text-slate-400">
                  Adjust master volume for PlayStation Mode interface sounds
                </div>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={settings.consoleMode?.soundVolume ?? 60}
                  onChange={(e) =>
                    onUpdateSettings({
                      consoleMode: {
                        ...settings.consoleMode!,
                        autoFullscreen: settings.consoleMode?.autoFullscreen !== false,
                        dynamicBackgroundTransitions:
                          settings.consoleMode?.dynamicBackgroundTransitions !== false,
                        backgroundBlur: settings.consoleMode?.backgroundBlur || 'subtle',
                        animationIntensity: settings.consoleMode?.animationIntensity || 'standard',
                        defaultSection: settings.consoleMode?.defaultSection || 'home',
                        entryShortcut: settings.consoleMode?.entryShortcut || 'Ctrl+Shift+P',
                        exitShortcut: settings.consoleMode?.exitShortcut || 'Escape',
                        buttonPromptStyle: settings.consoleMode?.buttonPromptStyle || 'auto',
                        soundVolume: Number(e.target.value),
                      },
                    })
                  }
                  className="w-28 accent-[#087BFF] cursor-pointer"
                />
                <span className="text-xs font-mono font-bold text-sky-300 w-10 text-right">
                  {settings.consoleMode?.soundVolume ?? 60}%
                </span>
              </div>
            </div>

            <ToggleSwitch
              checked={settings.consoleMode?.ambientAudioEnabled !== false}
              onChange={(next) =>
                onUpdateSettings({
                  consoleMode: {
                    ...settings.consoleMode!,
                    autoFullscreen: settings.consoleMode?.autoFullscreen !== false,
                    dynamicBackgroundTransitions:
                      settings.consoleMode?.dynamicBackgroundTransitions !== false,
                    backgroundBlur: settings.consoleMode?.backgroundBlur || 'subtle',
                    animationIntensity: settings.consoleMode?.animationIntensity || 'standard',
                    defaultSection: settings.consoleMode?.defaultSection || 'home',
                    entryShortcut: settings.consoleMode?.entryShortcut || 'Ctrl+Shift+P',
                    exitShortcut: settings.consoleMode?.exitShortcut || 'Escape',
                    buttonPromptStyle: settings.consoleMode?.buttonPromptStyle || 'auto',
                    ambientAudioEnabled: next,
                  },
                })
              }
              title="PlayStation Mode Ambient Audio"
              subtitle="Calm, continuous suspended atmosphere playing softly beneath console interactions"
            />

            <div className="flex items-center justify-between gap-4 px-3.5 py-2.5 rounded-xl bg-[#050E1A] border border-white/[0.07]">
              <div>
                <div className="text-xs font-semibold text-white">Ambient Audio Volume</div>
                <div className="text-[11px] text-slate-400">
                  Independently adjust PlayStation Mode background atmosphere level
                </div>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={settings.consoleMode?.ambientSoundVolume ?? 45}
                  onChange={(e) =>
                    onUpdateSettings({
                      consoleMode: {
                        ...settings.consoleMode!,
                        autoFullscreen: settings.consoleMode?.autoFullscreen !== false,
                        dynamicBackgroundTransitions:
                          settings.consoleMode?.dynamicBackgroundTransitions !== false,
                        backgroundBlur: settings.consoleMode?.backgroundBlur || 'subtle',
                        animationIntensity: settings.consoleMode?.animationIntensity || 'standard',
                        defaultSection: settings.consoleMode?.defaultSection || 'home',
                        entryShortcut: settings.consoleMode?.entryShortcut || 'Ctrl+Shift+P',
                        exitShortcut: settings.consoleMode?.exitShortcut || 'Escape',
                        buttonPromptStyle: settings.consoleMode?.buttonPromptStyle || 'auto',
                        ambientSoundVolume: Number(e.target.value),
                      },
                    })
                  }
                  className="w-28 accent-[#087BFF] cursor-pointer"
                />
                <span className="text-xs font-mono font-bold text-sky-300 w-10 text-right">
                  {settings.consoleMode?.ambientSoundVolume ?? 45}%
                </span>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    consoleMode: {
                      ...settings.consoleMode!,
                      autoFullscreen: settings.consoleMode?.autoFullscreen !== false,
                      dynamicBackgroundTransitions:
                        settings.consoleMode?.dynamicBackgroundTransitions !== false,
                      backgroundBlur: settings.consoleMode?.backgroundBlur || 'subtle',
                      animationIntensity: settings.consoleMode?.animationIntensity || 'standard',
                      defaultSection: settings.consoleMode?.defaultSection || 'home',
                      entryShortcut: settings.consoleMode?.entryShortcut || 'Ctrl+Shift+P',
                      exitShortcut: settings.consoleMode?.exitShortcut || 'Escape',
                      buttonPromptStyle: settings.consoleMode?.buttonPromptStyle || 'auto',
                      soundEffectsEnabled: true,
                      soundVolume: 60,
                      navigationSoundVolume: 55,
                      ambientAudioEnabled: true,
                      ambientSoundVolume: 45,
                    },
                  })
                }
                className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-slate-200 cursor-pointer"
              >
                Reset Audio Settings to Default
              </button>
            </div>

            <ToggleSwitch
              checked={settings.consoleMode?.homeButtonToggleEnabled !== false}
              onChange={(next) =>
                onUpdateSettings({
                  consoleMode: {
                    ...settings.consoleMode!,
                    autoFullscreen: settings.consoleMode?.autoFullscreen !== false,
                    dynamicBackgroundTransitions:
                      settings.consoleMode?.dynamicBackgroundTransitions !== false,
                    backgroundBlur: settings.consoleMode?.backgroundBlur || 'subtle',
                    animationIntensity: settings.consoleMode?.animationIntensity || 'standard',
                    defaultSection: settings.consoleMode?.defaultSection || 'home',
                    entryShortcut: settings.consoleMode?.entryShortcut || 'Ctrl+Shift+P',
                    exitShortcut: settings.consoleMode?.exitShortcut || 'Escape',
                    buttonPromptStyle: settings.consoleMode?.buttonPromptStyle || 'auto',
                    homeButtonToggleEnabled: next,
                  },
                })
              }
              title="GameSir / Controller HOME Button Direct Toggle"
              subtitle="Press the physical HOME button on your controller to enter and exit PlayStation Mode from any screen"
            />
          </div>
        </div>

        {/* Local Game Detection & Folders */}
        <div className="ugl-surface-elevated rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-indigo-400" />
              Local Game Detection & Custom Folders
            </h3>
            <button
              onClick={() => {
                onScanCustomFolders();
                flashBanner('Scanned configured local game folders and launcher manifests.');
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#087BFF] hover:bg-indigo-500 text-white text-xs font-bold transition cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Scan Local Folders Now
            </button>
          </div>

          <ToggleSwitch
            checked={settings.enableLocalGameDetection}
            onChange={(next) => onUpdateSettings({ enableLocalGameDetection: next })}
            title="Enable Automatic Local Installation Detection"
            subtitle="Associates installed game folders with account records or marks unverified folders as Local"
          />

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Watched Game Folders
            </label>
            <div className="space-y-1.5 mb-2">
              {settings.customGameFolders.map((folder) => (
                <div
                  key={folder}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#050E1A] border border-white/[0.07] text-xs text-slate-200 font-mono"
                >
                  <span className="truncate">{folder}</span>
                  <button
                    onClick={() =>
                      onUpdateSettings({
                        customGameFolders: settings.customGameFolders.filter((f) => f !== folder),
                      })
                    }
                    className="text-rose-400 hover:text-rose-300 text-[11px] font-sans font-semibold ml-2 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newFolderInput}
                onChange={(e) => setNewFolderInput(e.target.value)}
                placeholder="e.g., E:\Games"
                className="flex-1 bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={() => {
                  if (newFolderInput.trim()) {
                    onUpdateSettings({
                      customGameFolders: [
                        ...settings.customGameFolders,
                        newFolderInput.trim(),
                      ],
                    });
                    setNewFolderInput('');
                  }
                }}
                className="flex items-center gap-1 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-white text-xs font-semibold cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Add Folder
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Excluded Directories
            </label>
            <div className="space-y-1.5 mb-2">
              {settings.excludedFolders.map((folder) => (
                <div
                  key={folder}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#050E1A] border border-white/[0.07] text-xs text-slate-400 font-mono"
                >
                  <span className="truncate">{folder}</span>
                  <button
                    onClick={() =>
                      onUpdateSettings({
                        excludedFolders: settings.excludedFolders.filter((f) => f !== folder),
                      })
                    }
                    className="text-rose-400 hover:text-rose-300 text-[11px] font-sans font-semibold ml-2 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newExcludedInput}
                onChange={(e) => setNewExcludedInput(e.target.value)}
                placeholder="e.g., D:\Backup"
                className="flex-1 bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={() => {
                  if (newExcludedInput.trim()) {
                    onUpdateSettings({
                      excludedFolders: [
                        ...settings.excludedFolders,
                        newExcludedInput.trim(),
                      ],
                    });
                    setNewExcludedInput('');
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-white text-xs font-semibold cursor-pointer"
              >
                Exclude
              </button>
            </div>
          </div>
        </div>

        {/* SQLite Database Backup, Restore & Data Erasure */}
        <div className="ugl-surface-elevated rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-400" />
            Local SQLite Database Backup, Verified Restore & Vault Reset
          </h3>

          <div className="p-3.5 rounded-xl bg-[#050E1A] border border-white/[0.07] text-xs space-y-1">
            <div className="text-slate-400 text-[10px] font-bold uppercase tracking-wider">
              Active SQLite Database File
            </div>
            <div className="font-mono text-indigo-300 break-all text-[11px]">{databasePath}</div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              onClick={async () => {
                const path = await onBackupDatabase();
                flashBanner(
                  `Verified SQLite backup created (PRAGMA integrity_check: ok) at: ${path}`
                );
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Backup SQLite Database (Verified)
            </button>

            <button
              onClick={handleOpenRestorePreview}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/10 text-xs font-semibold transition cursor-pointer"
            >
              <Upload className="w-4 h-4 text-sky-400" />
              Inspect & Restore Backup...
            </button>
          </div>

          {/* Portable User Curation Export & Validated Import */}
          <div className="pt-4 border-t border-white/[0.07] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-sky-300">
                  Portable User Curation Bundle (JSON Export & Import)
                </div>
                <p className="text-[11px] text-slate-400">
                  Exports favorites, backlog status, personal notes/ratings, collections, and review
                  decisions. Credentials and tokens are strictly excluded.
                </p>
              </div>
              {onExportPortableCuration && (
                <button
                  type="button"
                  onClick={handleExportCuration}
                  className="px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-500/35 text-xs font-semibold shrink-0 cursor-pointer"
                >
                  Export Curation JSON
                </button>
              )}
            </div>

            {onPreviewPortableCuration && (
              <div className="space-y-2">
                <textarea
                  value={curationJsonText}
                  onChange={(e) => handleValidateCurationJson(e.target.value)}
                  rows={4}
                  placeholder="Paste a Portable Curation JSON bundle here (or click Export Curation JSON above to inspect your current bundle)..."
                  className="w-full bg-[#050E1A] border border-white/10 rounded-xl p-2.5 text-[11px] font-mono text-slate-200 outline-none focus:border-sky-500"
                />

                {curationPreview && (
                  <div className="p-3 rounded-xl bg-[#050E1A] border border-white/10 space-y-2 text-xs">
                    {!curationPreview.valid ? (
                      <div className="text-rose-300 space-y-1">
                        <div className="font-bold">Portable Curation Validation Failed:</div>
                        {curationPreview.warnings.map((err, idx) => (
                          <div key={idx} className="font-mono text-[11px]">
                            • {err}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-emerald-300 font-semibold">
                            ✓ Valid Portable Curation Bundle (ugl_portable_curation_v1)
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            {curationPreview.gamesMatchedInLibrary} matched games ·{' '}
                            {curationPreview.curationUpdatesCount} updates · +
                            {curationPreview.collectionsToAdd} new / ~
                            {curationPreview.collectionsToUpdate} updated collections
                          </span>
                        </div>

                        {curationPreview.conflicts.length > 0 && (
                          <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
                            <strong>{curationPreview.conflicts.length} live data conflict(s)</strong>{' '}
                            detected (e.g., {curationPreview.conflicts[0].title}:{' '}
                            {curationPreview.conflicts[0].field}). Choose whether to preserve newer
                            live data or overwrite conflicts.
                          </div>
                        )}

                        {onApplyPortableCuration && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                const parsed = JSON.parse(curationJsonText);
                                const res = onApplyPortableCuration(parsed, false);
                                flashBanner(
                                  `Applied portable curation (${res.appliedGamesCount} games updated, ${res.appliedCollectionsCount} collections merged).`
                                );
                                setCurationPreview(null);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                            >
                              Safe Merge (Preserve Newer Live Data)
                            </button>
                            {curationPreview.conflicts.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const parsed = JSON.parse(curationJsonText);
                                  const res = onApplyPortableCuration(parsed, true);
                                  flashBanner(
                                    `Applied portable curation with overwrite (${res.appliedGamesCount} games updated, ${res.appliedCollectionsCount} collections merged).`
                                  );
                                  setCurationPreview(null);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-amber-600/80 hover:bg-amber-600 text-white text-xs font-semibold cursor-pointer"
                              >
                                Import & Overwrite Conflicts
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-white/[0.07] space-y-2.5">
            <div className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              Erase Imported Account Data & Stored Credentials
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Wipes all imported account records and deletes the local Windows DPAPI credential
              vault.
            </p>
            <button
              onClick={() => setShowEraseConfirmModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 text-xs font-semibold transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Erase All Imported Library Data...
            </button>
          </div>
        </div>
      </div>

      {/* Safe SQLite Restore Preview & Conflict Confirmation Modal */}
      {showRestoreModal && restorePreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg bg-[#081526] border border-sky-500/35 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Database className="w-5 h-5 text-sky-400" />
                SQLite Backup Integrity & Conflict Preview
              </h3>
              <button
                onClick={() => setShowRestoreModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#050E1A] border border-white/10 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Backup File:</span>
                <span className="font-mono text-slate-200 truncate max-w-[280px]">
                  {restorePreview.backupPath}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">SQLite Integrity Check:</span>
                <span
                  className={`font-bold ${
                    restorePreview.integrityOk ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {restorePreview.integrityMessage}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Schema Version:</span>
                <span className="font-mono text-sky-300">
                  v{restorePreview.schemaVersion} (
                  {restorePreview.canRestore ? 'Compatible' : 'Incompatible'})
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10 text-[11px]">
                <div>
                  <div className="text-slate-400">Backup Snapshot</div>
                  <div className="font-semibold text-white">
                    {restorePreview.backupGameCount} games · {restorePreview.collectionsInBackup}{' '}
                    collections · {restorePreview.favoritesInBackup} favorites
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Current Live DB</div>
                  <div className="font-semibold text-white">
                    {restorePreview.liveGameCount} games ({restorePreview.newerLiveRecordsCount}{' '}
                    newer live records)
                  </div>
                </div>
              </div>
            </div>

            {(restorePreview.newerLiveRecordsCount > 0 || restorePreview.conflicts.length > 0) && (
              <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/35 space-y-2 text-xs">
                <div className="font-bold text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Warning: {restorePreview.conflicts.length} Live Record(s) Differ or Are Newer Than
                  Backup
                </div>
                <div className="max-h-32 overflow-y-auto space-y-1 text-[11px] text-amber-100/90">
                  {restorePreview.conflicts.slice(0, 8).map((c, idx) => (
                    <div key={idx} className="font-mono">
                      • {c.title} ({c.field}: live="{c.liveValue}" vs backup="{c.backupValue}")
                    </div>
                  ))}
                </div>
              </div>
            )}

            <p className="text-[11px] text-slate-400 leading-relaxed">
              Before restoring, Universal Game Library will automatically create and verify a
              pre-restore safety backup (<code className="text-sky-300">universal_game_library_pre_restore_safety.db</code>).
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowRestoreModal(false)}
                className="px-3.5 py-2 rounded-xl bg-white/[0.06] text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={!restorePreview.canRestore}
                onClick={async () => {
                  const path = await onRestoreDatabase();
                  setShowRestoreModal(false);
                  flashBanner(
                    `Database safely restored from ${path} (pre-restore safety backup saved).`
                  );
                }}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
              >
                Confirm & Restore Backup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Native Confirmation Modal for Destructive Erase */}
      {showEraseConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-[#081526] border border-rose-500/30 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5 text-rose-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-base font-bold text-white">
                Confirm Complete Library & Credential Reset
              </h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              This action will disconnect all platforms, remove imported game records from memory,
              and clear stored credentials. You can re-import your local accounts at any time by
              clicking <strong>Sync Accounts</strong>.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowEraseConfirmModal(false)}
                className="px-3.5 py-2 rounded-xl bg-white/[0.06] text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onEraseAllData();
                  setShowEraseConfirmModal(false);
                  flashBanner('All imported account records and stored credentials were erased.');
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                Confirm Erase
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
