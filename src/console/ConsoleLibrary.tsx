import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  FolderHeart,
  Gamepad2,
  Heart,
  Hourglass,
  Layers,
  Play,
  Sparkles,
} from 'lucide-react';
import { GameCollection, GameEntry } from '../types/models';
import { PlatformIcon } from '../components/PlatformBadge';
import { ConsoleNavTab } from './ConsoleTopNavigation';
import { SmartGameImage } from './artworkResolver';
import { consoleAudio } from './consoleAudio';

export type LibraryCategoryFilter =
  | 'all'
  | 'available'
  | 'recently_played'
  | 'recently_added'
  | 'favorites'
  | 'unplayed';

interface ConsoleLibraryProps {
  mode: Exclude<ConsoleNavTab, 'home'>;
  games: GameEntry[];
  collections: GameCollection[];
  isActiveArea: boolean;
  externalNavSignal: { id: number; dir: 'left' | 'right' | 'up' | 'down' | 'confirm' } | null;
  onHighlightGame: (game: GameEntry) => void;
  onSelectGameForHub: (game: GameEntry) => void;
}

export const ConsoleLibrary: React.FC<ConsoleLibraryProps> = ({
  mode,
  games,
  collections,
  isActiveArea,
  externalNavSignal,
  onHighlightGame,
  onSelectGameForHub,
}) => {
  // Games Tab (Curated Horizontal Shelves) State
  const [shelfRowIdx, setShelfRowIdx] = useState(0);
  const [shelfColIdx, setShelfColIdx] = useState(0);

  // Your Library Tab (Full Grid + Filter Bar) State
  const [categoryFilter, setCategoryFilter] = useState<LibraryCategoryFilter>('all');
  const [gridFocusZone, setGridFocusZone] = useState<'filters' | 'grid'>('grid');
  const [filterFocusIdx, setFilterFocusIdx] = useState(0);
  const [gridIndex, setGridIndex] = useState(0);
  const [visibleLimit, setVisibleLimit] = useState(72);

  // Collections Tab State
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(
    () => collections[0]?.id || null
  );
  const [colFocusZone, setColFocusZone] = useState<'shelves' | 'items'>('shelves');
  const [colShelfIdx, setColShelfIdx] = useState(0);
  const [colItemIdx, setColItemIdx] = useState(0);

  const gridContainerRef = useRef<HTMLDivElement | null>(null);

  // 1. Build Real Shelves for "Games" Tab
  const shelves = useMemo(() => {
    const available = games.filter((g) => g.installationStatus === 'installed');
    const recentlyPlayed = [...games]
      .filter((g) => Boolean(g.lastPlayedAt) || g.playtimeMinutes > 0)
      .sort((a, b) => {
        const tA = a.lastPlayedAt ? Date.parse(a.lastPlayedAt) : 0;
        const tB = b.lastPlayedAt ? Date.parse(b.lastPlayedAt) : 0;
        if (tB !== tA) return tB - tA;
        return b.playtimeMinutes - a.playtimeMinutes;
      })
      .slice(0, 18);
    const recentlyAdded = [...games]
      .sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || ''))
      .slice(0, 18);
    const favorites = games.filter((g) => g.isFavorite);
    const unplayed = games.filter((g) => !g.playtimeMinutes || g.playtimeMinutes === 0).slice(0, 24);

    const list: Array<{
      id: string;
      title: string;
      subtitle: string;
      icon: React.ComponentType<{ className?: string }>;
      items: GameEntry[];
    }> = [];

    if (available.length > 0) {
      list.push({
        id: 'shelf_available',
        title: 'Available to Play',
        subtitle: `${available.length} locally installed & verified`,
        icon: Play,
        items: available,
      });
    }
    if (recentlyPlayed.length > 0) {
      list.push({
        id: 'shelf_recent',
        title: 'Recently Played',
        subtitle: 'Titles with recorded play activity',
        icon: Clock,
        items: recentlyPlayed,
      });
    }
    if (recentlyAdded.length > 0) {
      list.push({
        id: 'shelf_added',
        title: 'Recently Added',
        subtitle: 'Latest additions synchronized into UGL',
        icon: Sparkles,
        items: recentlyAdded,
      });
    }
    if (favorites.length > 0) {
      list.push({
        id: 'shelf_favorites',
        title: 'Favorites',
        subtitle: `${favorites.length} personal favorites`,
        icon: Heart,
        items: favorites,
      });
    }
    if (unplayed.length > 0) {
      list.push({
        id: 'shelf_unplayed',
        title: 'Unplayed in Library',
        subtitle: 'Owned titles with zero recorded playtime',
        icon: Hourglass,
        items: unplayed,
      });
    }

    return list;
  }, [games]);

  // 2. Build Filtered List for "Your Library" Tab
  const filterTabs: Array<{ id: LibraryCategoryFilter; label: string; count: number }> = useMemo(() => {
    return [
      { id: 'all', label: 'All Games', count: games.length },
      {
        id: 'available',
        label: 'Available to Play',
        count: games.filter((g) => g.installationStatus === 'installed').length,
      },
      {
        id: 'recently_played',
        label: 'Recently Played',
        count: games.filter((g) => Boolean(g.lastPlayedAt) || g.playtimeMinutes > 0).length,
      },
      { id: 'recently_added', label: 'Recently Added', count: games.length },
      {
        id: 'favorites',
        label: 'Favorites',
        count: games.filter((g) => g.isFavorite).length,
      },
      {
        id: 'unplayed',
        label: 'Unplayed',
        count: games.filter((g) => !g.playtimeMinutes || g.playtimeMinutes === 0).length,
      },
    ];
  }, [games]);

  const filteredLibraryGames = useMemo(() => {
    switch (categoryFilter) {
      case 'available':
        return games.filter((g) => g.installationStatus === 'installed');
      case 'recently_played':
        return [...games]
          .filter((g) => Boolean(g.lastPlayedAt) || g.playtimeMinutes > 0)
          .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes);
      case 'recently_added':
        return [...games].sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || ''));
      case 'favorites':
        return games.filter((g) => g.isFavorite);
      case 'unplayed':
        return games.filter((g) => !g.playtimeMinutes || g.playtimeMinutes === 0);
      case 'all':
      default:
        return [...games].sort((a, b) => a.title.localeCompare(b.title));
    }
  }, [games, categoryFilter]);

  // 3. Build Collections View Data
  const activeCollection = useMemo(
    () => collections.find((c) => c.id === selectedCollectionId) || collections[0] || null,
    [collections, selectedCollectionId]
  );

  const collectionMemberGames = useMemo(() => {
    if (!activeCollection) return [];
    return games.filter((g) => g.collectionIds.includes(activeCollection.id));
  }, [games, activeCollection]);

  // Reset indices safely when switching tabs or filters
  useEffect(() => {
    setGridIndex(0);
    setVisibleLimit(72);
  }, [categoryFilter, mode]);

  // Expand windowed limit automatically when controller cursor approaches the end
  useEffect(() => {
    if (gridIndex + 18 >= visibleLimit && visibleLimit < filteredLibraryGames.length) {
      setVisibleLimit((prev) => Math.min(filteredLibraryGames.length, prev + 72));
    }
  }, [gridIndex, visibleLimit, filteredLibraryGames.length]);

  // Keep focused grid tile visible immediately (never queue overlapping smooth scrolls on rapid steps)
  useEffect(() => {
    if (mode !== 'library' || !gridContainerRef.current) return;
    const el = gridContainerRef.current.querySelector(`[data-console-tile="${gridIndex}"]`);
    if (el && typeof (el as HTMLElement).scrollIntoView === 'function') {
      (el as HTMLElement).scrollIntoView({ block: 'nearest', behavior: 'auto' });
    }
  }, [gridIndex, mode]);

  // Synchronize highlighted game with DynamicGameBackground
  useEffect(() => {
    if (mode === 'games') {
      const g = shelves[shelfRowIdx]?.items[shelfColIdx];
      if (g) onHighlightGame(g);
    } else if (mode === 'library') {
      const g = filteredLibraryGames[gridIndex];
      if (g) onHighlightGame(g);
    } else if (mode === 'collections') {
      const g = collectionMemberGames[colItemIdx];
      if (g) onHighlightGame(g);
    }
  }, [
    mode,
    shelves,
    shelfRowIdx,
    shelfColIdx,
    filteredLibraryGames,
    gridIndex,
    collectionMemberGames,
    colItemIdx,
  ]);

  // Handle Controller / Keyboard directional & confirm signals routed from PlayStationMode
  useEffect(() => {
    if (!externalNavSignal || !isActiveArea) return;
    const { dir } = externalNavSignal;
    const GRID_COLS = 6;

    if (mode === 'games') {
      const curShelf = shelves[shelfRowIdx];
      if (!curShelf) return;
      if (dir === 'left') {
        setShelfColIdx((c) => {
          const next = Math.max(0, c - 1);
          if (next !== c) consoleAudio.play('nav_step');
          return next;
        });
      } else if (dir === 'right') {
        setShelfColIdx((c) => {
          const next = Math.min(curShelf.items.length - 1, c + 1);
          if (next !== c) consoleAudio.play('nav_step');
          return next;
        });
      } else if (dir === 'down') {
        if (shelfRowIdx + 1 < shelves.length) {
          const nextRow = shelfRowIdx + 1;
          consoleAudio.play('nav_step');
          setShelfRowIdx(nextRow);
          setShelfColIdx((c) => Math.min(shelves[nextRow].items.length - 1, c));
        }
      } else if (dir === 'up') {
        if (shelfRowIdx > 0) {
          const prevRow = shelfRowIdx - 1;
          consoleAudio.play('nav_step');
          setShelfRowIdx(prevRow);
          setShelfColIdx((c) => Math.min(shelves[prevRow].items.length - 1, c));
        }
      } else if (dir === 'confirm') {
        const g = curShelf.items[shelfColIdx];
        if (g) {
          consoleAudio.play('confirm');
          onSelectGameForHub(g);
        }
      }
      return;
    }

    if (mode === 'library') {
      if (gridFocusZone === 'filters') {
        if (dir === 'left') {
          const next = Math.max(0, filterFocusIdx - 1);
          if (next !== filterFocusIdx) consoleAudio.play('tab_switch');
          setFilterFocusIdx(next);
          setCategoryFilter(filterTabs[next].id);
        } else if (dir === 'right') {
          const next = Math.min(filterTabs.length - 1, filterFocusIdx + 1);
          if (next !== filterFocusIdx) consoleAudio.play('tab_switch');
          setFilterFocusIdx(next);
          setCategoryFilter(filterTabs[next].id);
        } else if (dir === 'down' && filteredLibraryGames.length > 0) {
          consoleAudio.play('nav_step');
          setGridFocusZone('grid');
        }
      } else {
        if (dir === 'left') {
          setGridIndex((i) => {
            const next = Math.max(0, i - 1);
            if (next !== i) consoleAudio.play('nav_step');
            return next;
          });
        } else if (dir === 'right') {
          setGridIndex((i) => {
            const next = Math.min(filteredLibraryGames.length - 1, i + 1);
            if (next !== i) consoleAudio.play('nav_step');
            return next;
          });
        } else if (dir === 'down') {
          setGridIndex((i) => {
            const next = i + GRID_COLS < filteredLibraryGames.length ? i + GRID_COLS : i;
            if (next !== i) consoleAudio.play('nav_step');
            return next;
          });
        } else if (dir === 'up') {
          if (gridIndex < GRID_COLS) {
            consoleAudio.play('nav_step');
            setGridFocusZone('filters');
          } else {
            setGridIndex((i) => {
              const next = Math.max(0, i - GRID_COLS);
              if (next !== i) consoleAudio.play('nav_step');
              return next;
            });
          }
        } else if (dir === 'confirm') {
          const g = filteredLibraryGames[gridIndex];
          if (g) {
            consoleAudio.play('confirm');
            onSelectGameForHub(g);
          }
        }
      }
      return;
    }

    if (mode === 'collections') {
      if (colFocusZone === 'shelves') {
        if (dir === 'left') {
          const next = Math.max(0, colShelfIdx - 1);
          if (next !== colShelfIdx) consoleAudio.play('tab_switch');
          setColShelfIdx(next);
          if (collections[next]) {
            setSelectedCollectionId(collections[next].id);
            setColItemIdx(0);
          }
        } else if (dir === 'right') {
          const next = Math.min(collections.length - 1, colShelfIdx + 1);
          if (next !== colShelfIdx) consoleAudio.play('tab_switch');
          setColShelfIdx(next);
          if (collections[next]) {
            setSelectedCollectionId(collections[next].id);
            setColItemIdx(0);
          }
        } else if (dir === 'down' && collectionMemberGames.length > 0) {
          consoleAudio.play('nav_step');
          setColFocusZone('items');
        }
      } else {
        if (dir === 'left') {
          setColItemIdx((i) => {
            const next = Math.max(0, i - 1);
            if (next !== i) consoleAudio.play('nav_step');
            return next;
          });
        } else if (dir === 'right') {
          setColItemIdx((i) => {
            const next = Math.min(collectionMemberGames.length - 1, i + 1);
            if (next !== i) consoleAudio.play('nav_step');
            return next;
          });
        } else if (dir === 'down') {
          setColItemIdx((i) => {
            const next = i + GRID_COLS < collectionMemberGames.length ? i + GRID_COLS : i;
            if (next !== i) consoleAudio.play('nav_step');
            return next;
          });
        } else if (dir === 'up') {
          if (colItemIdx < GRID_COLS) {
            consoleAudio.play('nav_step');
            setColFocusZone('shelves');
          } else {
            setColItemIdx((i) => {
              const next = Math.max(0, i - GRID_COLS);
              if (next !== i) consoleAudio.play('nav_step');
              return next;
            });
          }
        } else if (dir === 'confirm') {
          const g = collectionMemberGames[colItemIdx];
          if (g) {
            consoleAudio.play('confirm');
            onSelectGameForHub(g);
          }
        }
      }
    }
  }, [externalNavSignal]);

  if (mode === 'games') {
    return (
      <div className="relative z-20 flex-1 overflow-y-auto px-8 sm:px-[104px] py-4 space-y-7 select-none">
        {shelves.map((shelf, rIdx) => {
          const Icon = shelf.icon;
          const isActiveRow = rIdx === shelfRowIdx;
          return (
            <section key={shelf.id} className="space-y-3">
              <div className="flex items-baseline justify-between">
                <div className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 text-sky-400" />
                  <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                    {shelf.title}
                  </h2>
                  <span className="text-xs text-slate-300">{shelf.subtitle}</span>
                </div>
              </div>

              <div className="flex items-center gap-4 overflow-x-auto py-2.5 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {shelf.items.slice(0, 18).map((game, cIdx) => {
                  const isFocused = isActiveArea && isActiveRow && cIdx === shelfColIdx;
                  const plat = game.sources[0]?.platformId || 'steam';

                  return (
                    <button
                      key={game.id}
                      type="button"
                      title={game.title}
                      onMouseEnter={() => {
                        setShelfRowIdx(rIdx);
                        setShelfColIdx(cIdx);
                      }}
                      onClick={() => {
                        consoleAudio.play('confirm');
                        onSelectGameForHub(game);
                      }}
                      className={`group relative w-36 sm:w-44 aspect-[3/4] rounded-[20px] overflow-hidden bg-[#0A1322] shrink-0 transition-transform duration-150 cursor-pointer ${
                        isFocused
                          ? 'ring-[3px] ring-white scale-[1.05] shadow-[0_18px_42px_rgba(0,0,0,0.92),0_0_26px_rgba(56,189,248,0.42)] z-10'
                          : 'opacity-88 hover:opacity-100 ring-1 ring-white/15'
                      }`}
                    >
                      <SmartGameImage
                        game={game}
                        alt={game.title}
                        className="w-full h-full object-cover object-top"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />

                      <div className="absolute top-2.5 left-2.5 p-1 rounded-md bg-black/70 backdrop-blur-md border border-white/10">
                        <PlatformIcon platformId={plat} size="xs" />
                      </div>

                      {game.installationStatus === 'installed' && (
                        <span className="absolute top-3 right-3 w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />
                      )}

                      <div className="absolute inset-x-3 bottom-3 text-left">
                        <div className="text-xs font-bold text-white leading-snug tracking-normal truncate pr-1 pb-0.5">
                          {game.title}
                        </div>
                        <div className="text-[10px] text-slate-300 truncate">
                          {game.playtimeMinutes > 0
                            ? `${(game.playtimeMinutes / 60).toFixed(1)}h`
                            : game.installationStatus === 'installed'
                              ? 'Ready to Play'
                              : 'Owned'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    );
  }

  if (mode === 'collections') {
    return (
      <div className="relative z-20 flex-1 overflow-y-auto px-8 sm:px-[104px] py-4 space-y-6 select-none">
        {/* Collections Horizontal Selector */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-sky-300">
            <FolderHeart className="w-4 h-4" />
            <span>Your Curated Collections ({collections.length})</span>
          </div>

          <div className="flex items-center gap-3 overflow-x-auto py-2 px-1">
            {collections.map((col, idx) => {
              const count = games.filter((g) => g.collectionIds.includes(col.id)).length;
              const isSelected = activeCollection?.id === col.id;
              const isFocused = isActiveArea && colFocusZone === 'shelves' && colShelfIdx === idx;
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => {
                    consoleAudio.play('MENU_OPEN');
                    setColShelfIdx(idx);
                    setSelectedCollectionId(col.id);
                    setColItemIdx(0);
                  }}
                  className={`px-5 py-3.5 rounded-2xl text-left shrink-0 min-w-[200px] backdrop-blur-xl transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-white/[0.16] text-white border border-white/35'
                      : 'bg-[#0B1424]/75 text-slate-300 border border-white/10 hover:bg-white/[0.1]'
                  } ${isFocused ? 'ring-[3px] ring-sky-400 scale-[1.03]' : ''}`}
                >
                  <div className="text-sm font-bold truncate">{col.name}</div>
                  <div className="text-xs text-slate-300 mt-0.5">
                    {count} {count === 1 ? 'game' : 'games'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Collection Member Grid */}
        {activeCollection && (
          <div className="space-y-3">
            <div>
              <h2 className="text-xl font-extrabold text-white">{activeCollection.name}</h2>
              <p className="text-xs text-slate-300">{activeCollection.description}</p>
            </div>

            {collectionMemberGames.length === 0 ? (
              <div className="rounded-2xl bg-[#0B1424]/80 backdrop-blur-xl border border-white/12 p-10 text-center max-w-lg">
                <Layers className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                <div className="text-sm font-bold text-white">No Games Assigned Yet</div>
                <p className="text-xs text-slate-400 mt-1">
                  Highlight any game in PlayStation Mode and press Game Options to add it to{' '}
                  <strong className="text-slate-200">{activeCollection.name}</strong>.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4 py-2">
                {collectionMemberGames.map((game, idx) => {
                  const isFocused =
                    isActiveArea && colFocusZone === 'items' && colItemIdx === idx;
                  const plat = game.sources[0]?.platformId || 'steam';

                  return (
                    <button
                      key={game.id}
                      type="button"
                      onMouseEnter={() => {
                        setColFocusZone('items');
                        setColItemIdx(idx);
                      }}
                      onClick={() => onSelectGameForHub(game)}
                      className={`relative aspect-[3/4] rounded-[20px] overflow-hidden bg-[#0A1322] text-left transition-transform duration-150 cursor-pointer ${
                        isFocused
                          ? 'ring-[3px] ring-white scale-[1.04] shadow-2xl z-10'
                          : 'ring-1 ring-white/15 opacity-90 hover:opacity-100'
                      }`}
                    >
                      <SmartGameImage
                        game={game}
                        alt={game.title}
                        className="w-full h-full object-cover object-top"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-transparent" />
                      <div className="absolute top-2.5 left-2.5 p-1 rounded-md bg-black/70 backdrop-blur-md border border-white/10">
                        <PlatformIcon platformId={plat} size="xs" />
                      </div>
                      <div className="absolute inset-x-3 bottom-2.5">
                        <div className="text-xs font-bold text-white truncate">{game.title}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // Default: "Your Library" Full Console Grid
  return (
    <div
      ref={gridContainerRef}
      className="relative z-20 flex-1 overflow-y-auto px-8 sm:px-[104px] py-4 space-y-5 select-none"
    >
      {/* Filter Category Strip */}
      <div className="flex flex-wrap items-center gap-2">
        {filterTabs.map((ft, idx) => {
          const active = categoryFilter === ft.id;
          const isFocused = isActiveArea && gridFocusZone === 'filters' && filterFocusIdx === idx;
          return (
            <button
              key={ft.id}
              type="button"
              onClick={() => {
                setFilterFocusIdx(idx);
                setCategoryFilter(ft.id);
              }}
              className={`px-4 py-2 rounded-full text-xs font-bold transition cursor-pointer ${
                active
                  ? 'bg-white text-slate-950 shadow-lg'
                  : 'bg-white/[0.09] text-slate-200 hover:bg-white/[0.16] border border-white/15 backdrop-blur-md'
              } ${isFocused ? 'ring-[3px] ring-sky-400' : ''}`}
            >
              {ft.label}{' '}
              <span className={active ? 'text-slate-600 font-mono' : 'text-slate-400 font-mono'}>
                ({ft.count})
              </span>
            </button>
          );
        })}
      </div>

      {filteredLibraryGames.length === 0 ? (
        <div className="rounded-2xl bg-[#0B1424]/80 backdrop-blur-xl border border-white/12 p-12 text-center max-w-md mx-auto my-8">
          <Gamepad2 className="w-9 h-9 text-slate-400 mx-auto mb-2.5" />
          <div className="text-base font-bold text-white">No Games in This Category</div>
          <p className="text-xs text-slate-400 mt-1">
            Select another filter pill above to browse your unified library.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4 pb-6">
          {filteredLibraryGames.slice(0, visibleLimit).map((game, idx) => {
            const isFocused = isActiveArea && gridFocusZone === 'grid' && gridIndex === idx;
            const plat = game.sources[0]?.platformId || 'steam';

            return (
              <button
                key={game.id}
                data-console-tile={idx}
                type="button"
                title={game.title}
                onMouseEnter={() => {
                  setGridFocusZone('grid');
                  setGridIndex(idx);
                }}
                onClick={() => {
                  consoleAudio.play('confirm');
                  onSelectGameForHub(game);
                }}
                className={`group relative aspect-[3/4] rounded-[20px] overflow-hidden bg-[#0A1322] text-left transition-transform duration-150 cursor-pointer ${
                  isFocused
                    ? 'ring-[3px] ring-white scale-[1.04] shadow-[0_18px_40px_rgba(0,0,0,0.92),0_0_24px_rgba(56,189,248,0.4)] z-10'
                    : 'ring-1 ring-white/15 opacity-90 hover:opacity-100'
                }`}
              >
                <SmartGameImage
                  game={game}
                  alt={game.title}
                  className="w-full h-full object-cover object-top"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />

                <div className="absolute top-2.5 left-2.5 p-1 rounded-md bg-black/70 backdrop-blur-md border border-white/10">
                  <PlatformIcon platformId={plat} size="xs" />
                </div>

                {game.installationStatus === 'installed' && (
                  <span className="absolute top-3 right-3 w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />
                )}

                <div className="absolute inset-x-3 bottom-2.5">
                  <div className="text-xs font-bold text-white leading-snug tracking-normal truncate pr-1 pb-0.5">
                    {game.title}
                  </div>
                  <div className="text-[10px] text-slate-300 truncate">
                    {game.sources.map((s) => s.platformName).join(' • ')}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
