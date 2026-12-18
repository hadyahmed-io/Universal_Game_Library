import React, { useMemo } from 'react';
import { LayoutGrid } from 'lucide-react';
import { GameEntry } from '../types/models';
import { PlatformIcon } from '../components/PlatformBadge';
import { SmartGameImage } from './artworkResolver';

interface GameCarouselProps {
  games: GameEntry[];
  selectedIndex: number;
  isCarouselFocused: boolean;
  onSelectIndex: (index: number) => void;
  onActivateSelected: (game: GameEntry) => void;
  onOpenFullLibrary: () => void;
}

// Fixed GPU-only layout geometry (zero DOM width/margin reflow during selection!)
// Selected tile scaled right edge = 114 * 1.34 = 152.8px.
// Adjacent label starts at x=166px with width=238px -> ends at x=404px.
// Next tile (clampedIdx + 1) sits at SLOT_STEP (130) + ACTIVE_LABEL_RESERVE (290) = 420px,
// leaving a clean 16px non-overlapping buffer so the next tile NEVER clips the active title!
const BASE_TILE_SIZE = 114;
const TILE_GAP = 16;
const SLOT_STEP = BASE_TILE_SIZE + TILE_GAP; // 130px per slot
const ACTIVE_LABEL_OFFSET_X = 166;
const ACTIVE_LABEL_WIDTH = 238;
const ACTIVE_LABEL_RESERVE = 290;
const FOCAL_ANCHOR_X = 104;
const VIRTUAL_BEHIND = 5;
const VIRTUAL_AHEAD = 13;

interface CarouselTileItemProps {
  game: GameEntry;
  index: number;
  offsetX: number;
  isSelected: boolean;
  isCarouselFocused: boolean;
  onSelectIndex: (index: number) => void;
  onActivateSelected: (game: GameEntry) => void;
}

const CarouselTileItem: React.FC<CarouselTileItemProps> = React.memo(
  ({
    game,
    index,
    offsetX,
    isSelected,
    isCarouselFocused,
    onSelectIndex,
    onActivateSelected,
  }) => {
    const primaryPlat = game.sources[0]?.platformId || 'steam';

    return (
      <div
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          width: `${BASE_TILE_SIZE}px`,
          height: `${BASE_TILE_SIZE}px`,
        }}
        className={`absolute top-5 left-0 will-change-transform transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isSelected ? 'z-30' : 'z-10'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            if (isSelected) {
              onActivateSelected(game);
            } else {
              onSelectIndex(index);
            }
          }}
          aria-label={game.title}
          title={game.title}
          style={{
            transform: isSelected ? 'scale(1.34)' : 'scale(1)',
            transformOrigin: 'left center',
          }}
          className={`group relative w-full h-full rounded-[22px] overflow-hidden bg-[#0D182C] will-change-transform transition-[transform,box-shadow,opacity] duration-[210ms] ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
            isSelected
              ? isCarouselFocused
                ? 'opacity-100 ring-[3px] ring-white shadow-[0_22px_50px_rgba(0,0,0,0.88),0_0_32px_rgba(56,189,248,0.45)]'
                : 'opacity-100 ring-2 ring-white/80 shadow-[0_18px_40px_rgba(0,0,0,0.82)]'
              : 'opacity-85 hover:opacity-100 ring-1 ring-white/20 shadow-[0_10px_24px_rgba(0,0,0,0.65)]'
          }`}
        >
          <SmartGameImage
            game={game}
            alt={game.title}
            className="w-full h-full object-cover object-top"
          />

          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-white/[0.04]" />

          {/* Clean Storefront Icon Badge */}
          <div className="absolute bottom-2 left-2 p-1 rounded-lg bg-black/65 backdrop-blur-md border border-white/15">
            <PlatformIcon platformId={primaryPlat} size="xs" />
          </div>

          {/* Installed Ready Dot */}
          {game.installationStatus === 'installed' && (
            <span
              className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-black/50 shadow-[0_0_8px_#10b981]"
              title="Installed & Ready"
            />
          )}
        </button>

        {/* PS5-Signature Title Label Positioned Cleanly Beside the Expanded Tile (Non-overlapping 238px box + 2-line support) */}
        <div
          style={{
            transform: `translate3d(${ACTIVE_LABEL_OFFSET_X}px, 0, 0)`,
            width: `${ACTIVE_LABEL_WIDTH}px`,
          }}
          className={`absolute -bottom-3 left-0 pr-2 pb-0.5 pointer-events-none transition-opacity duration-150 ${
            isSelected ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div
            data-testid={isSelected ? 'carousel-selected-game-label' : undefined}
            className="text-sm sm:text-[15px] font-bold text-white leading-[1.24] tracking-normal line-clamp-2 break-words pr-1 pb-0.5 drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)]"
          >
            {game.title}
          </div>
          <div className="text-[11px] font-medium text-sky-200/85 truncate pr-1 mt-0.5">
            {game.installationStatus === 'installed'
              ? 'Installed • Ready to Play'
              : game.sources[0]?.platformName || 'In Library'}
          </div>
        </div>
      </div>
    );
  }
);

export const GameCarousel: React.FC<GameCarouselProps> = React.memo(
  ({
    games,
    selectedIndex,
    isCarouselFocused,
    onSelectIndex,
    onActivateSelected,
    onOpenFullLibrary,
  }) => {
    const totalSlots = games.length + 1; // +1 for trailing "Game Library" tile
    const clampedIdx = Math.max(0, Math.min(totalSlots - 1, selectedIndex));

    const { startIdx, endIdx } = useMemo(() => {
      const start = Math.max(0, clampedIdx - VIRTUAL_BEHIND);
      const end = Math.min(totalSlots, clampedIdx + VIRTUAL_AHEAD + 1);
      return { startIdx: start, endIdx: end };
    }, [clampedIdx, totalSlots]);

    const computeSlotX = (idx: number): number => {
      const base = FOCAL_ANCHOR_X + (idx - clampedIdx) * SLOT_STEP;
      if (idx > clampedIdx) {
        return base + ACTIVE_LABEL_RESERVE;
      }
      return base;
    };

    return (
      <section
        aria-label="Console Game Carousel"
        className="relative z-20 w-full h-[186px] sm:h-[196px] overflow-hidden select-none shrink-0"
      >
        <div className="relative w-full h-full">
          {Array.from({ length: Math.max(0, endIdx - startIdx) }, (_, k) => {
            const idx = startIdx + k;
            const offsetX = computeSlotX(idx);

            if (idx === games.length) {
              const isSelected = idx === clampedIdx;
              return (
                <div
                  key="console_library_launcher_slot"
                  style={{
                    transform: `translate3d(${offsetX}px, 0, 0)`,
                    width: `${BASE_TILE_SIZE}px`,
                    height: `${BASE_TILE_SIZE}px`,
                  }}
                  className={`absolute top-5 left-0 will-change-transform transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isSelected ? 'z-30' : 'z-10'
                  }`}
                >
                  <button
                    type="button"
                    title={`Open Game Library (${games.length} Games)`}
                    onClick={() => {
                      if (isSelected) onOpenFullLibrary();
                      else onSelectIndex(idx);
                    }}
                    style={{
                      transform: isSelected ? 'scale(1.34)' : 'scale(1)',
                      transformOrigin: 'left center',
                    }}
                    className={`w-full h-full rounded-[22px] bg-[#0E1C36]/90 backdrop-blur-xl flex flex-col items-center justify-center transition-[transform,box-shadow,opacity] duration-[210ms] cursor-pointer ${
                      isSelected
                        ? isCarouselFocused
                          ? 'ring-[3px] ring-white shadow-[0_22px_50px_rgba(0,0,0,0.9),0_0_30px_rgba(56,189,248,0.45)] opacity-100'
                          : 'ring-2 ring-white/80 opacity-100'
                        : 'ring-1 ring-white/20 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <LayoutGrid className="w-8 h-8 text-sky-300 mb-1.5" />
                    <span className="text-xs font-bold text-white">Game Library</span>
                    <span className="text-[10px] text-slate-300 font-mono">
                      {games.length} Games
                    </span>
                  </button>
                </div>
              );
            }

            const game = games[idx];
            if (!game) return null;

            return (
              <CarouselTileItem
                key={game.id}
                game={game}
                index={idx}
                offsetX={offsetX}
                isSelected={idx === clampedIdx}
                isCarouselFocused={isCarouselFocused}
                onSelectIndex={onSelectIndex}
                onActivateSelected={onActivateSelected}
              />
            );
          })}
        </div>
      </section>
    );
  }
);
