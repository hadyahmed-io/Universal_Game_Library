import React, { useEffect, useMemo, useRef, useState } from 'react';
import Fuse from 'fuse.js';
import { Search, X } from 'lucide-react';
import { GameEntry } from '../types/models';
import { PlatformIcon } from '../components/PlatformBadge';
import { SmartGameImage } from './artworkResolver';
import { consoleAudio } from './consoleAudio';

interface ConsoleSearchProps {
  isOpen: boolean;
  games: GameEntry[];
  externalNavSignal: { id: number; dir: 'left' | 'right' | 'up' | 'down' | 'confirm' } | null;
  onClose: (silent?: boolean) => void;
  onSelectGame: (game: GameEntry) => void;
}

export const ConsoleSearch: React.FC<ConsoleSearchProps> = ({
  isOpen,
  games,
  externalNavSignal,
  onClose,
  onSelectGame,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [isOpen]);

  const fuse = useMemo(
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

  const results = useMemo(() => {
    const q = query.trim();
    if (!q) {
      return [...games]
        .sort((a, b) => {
          const instDiff =
            (b.installationStatus === 'installed' ? 1 : 0) -
            (a.installationStatus === 'installed' ? 1 : 0);
          if (instDiff !== 0) return instDiff;
          return a.title.localeCompare(b.title);
        })
        .slice(0, 18);
    }

    const lower = q.toLowerCase();
    const exacts = games.filter((g) => g.title.toLowerCase().includes(lower));
    const fuzzies = fuse.search(q).map((r) => r.item);
    const dedup = new Map<string, GameEntry>();
    for (const g of [...exacts, ...fuzzies]) {
      dedup.set(g.id, g);
      if (dedup.size >= 24) break;
    }
    return Array.from(dedup.values());
  }, [query, games, fuse]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen || !externalNavSignal) return;
    const { dir } = externalNavSignal;
    const COLS = 6;

    if (dir === 'left') {
      setSelectedIndex((i) => {
        const next = Math.max(0, i - 1);
        if (next !== i) consoleAudio.play('NAVIGATE');
        return next;
      });
    } else if (dir === 'right') {
      setSelectedIndex((i) => {
        const next = Math.min(results.length - 1, i + 1);
        if (next !== i) consoleAudio.play('NAVIGATE');
        return next;
      });
    } else if (dir === 'down') {
      if (document.activeElement === inputRef.current) {
        consoleAudio.play('NAVIGATE');
        inputRef.current?.blur();
      } else {
        setSelectedIndex((i) => {
          const next = i + COLS < results.length ? i + COLS : i;
          if (next !== i) consoleAudio.play('NAVIGATE');
          return next;
        });
      }
    } else if (dir === 'up') {
      if (selectedIndex < COLS) {
        consoleAudio.play('NAVIGATE');
        inputRef.current?.focus();
      } else {
        setSelectedIndex((i) => {
          const next = Math.max(0, i - COLS);
          if (next !== i) consoleAudio.play('NAVIGATE');
          return next;
        });
      }
    } else if (dir === 'confirm') {
      const target = results[selectedIndex];
      if (target) {
        consoleAudio.play('CONFIRM');
        onSelectGame(target);
        onClose(true);
      }
    }
  }, [externalNavSignal, isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-40 bg-[#040812]/92 backdrop-blur-2xl flex flex-col px-8 sm:px-[104px] pt-10 pb-8 select-none"
      onClick={() => onClose(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Console Library Search"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl mx-auto flex-1 flex flex-col min-h-0 space-y-6"
      >
        {/* Top Clean Console Search Bar */}
        <div className="flex items-center gap-4">
          <div className="flex-1 relative flex items-center">
            <Search className="w-5 h-5 text-sky-300 absolute left-5 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && results[selectedIndex]) {
                  e.preventDefault();
                  consoleAudio.play('CONFIRM');
                  onSelectGame(results[selectedIndex]);
                  onClose(true);
                  return;
                }
                if (
                  !e.ctrlKey &&
                  !e.metaKey &&
                  !e.altKey &&
                  (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete')
                ) {
                  consoleAudio.play('KEY_INPUT');
                }
              }}
              placeholder="Search your unified game library by title, studio, genre, or platform..."
              className="w-full bg-white/[0.1] focus:bg-white/[0.14] border border-white/25 focus:border-white rounded-full pl-14 pr-12 py-4 text-base sm:text-lg font-medium text-white placeholder:text-slate-400 outline-none shadow-2xl transition"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  consoleAudio.play('BACK');
                  setQuery('');
                  inputRef.current?.focus();
                }}
                className="absolute right-4 p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => onClose(false)}
            className="px-5 py-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-slate-200 text-sm font-semibold border border-white/15 cursor-pointer"
          >
            Close
          </button>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-400 px-1">
          <span>
            {query.trim()
              ? `${results.length} matching title(s) in your library`
              : 'Highlighted & Installed Titles — Type to search all games'}
          </span>
          <span>Use Arrow Keys or Controller D-Pad to select</span>
        </div>

        {/* Results Grid */}
        <div className="flex-1 overflow-y-auto pr-1">
          {results.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <div className="text-lg font-bold text-white">
                No games matched &ldquo;{query}&rdquo;
              </div>
              <p className="text-xs text-slate-400">
                Try another title, genre, developer, or connected storefront name.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4 py-2">
              {results.map((game, idx) => {
                const isFocused = idx === selectedIndex;

                return (
                  <button
                    key={game.id}
                    type="button"
                    title={game.title}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => {
                      consoleAudio.play('CONFIRM');
                      onSelectGame(game);
                      onClose(true);
                    }}
                    className={`relative aspect-[3/4] rounded-[20px] overflow-hidden bg-[#0A1322] text-left transition-transform duration-150 cursor-pointer ${
                      isFocused
                        ? 'ring-[3px] ring-white scale-[1.04] shadow-2xl z-10'
                        : 'ring-1 ring-white/15 opacity-88 hover:opacity-100'
                    }`}
                  >
                    <SmartGameImage
                      game={game}
                      alt={game.title}
                      className="w-full h-full object-cover object-top"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1 p-1 rounded-md bg-black/70 backdrop-blur-md border border-white/10">
                      {game.sources.slice(0, 2).map((s) => (
                        <PlatformIcon key={s.sourceId} platformId={s.platformId} size="xs" />
                      ))}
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
      </div>
    </div>
  );
};
