import React, { useMemo } from 'react';
import {
  Award,
  CheckCircle2,
  Clock,
  Cloud,
  ExternalLink,
  HardDrive,
  Heart,
  Layers,
  MoreHorizontal,
  Play,
  Sparkles,
  Star,
  Terminal,
} from 'lucide-react';
import { AppSettings, GameEntry, GameSource } from '../types/models';
import { LibraryIntegrationEngine } from '../engine/LibraryIntegrationEngine';
import { PlatformIcon } from '../components/PlatformBadge';
import { SmartGameImage } from './artworkResolver';

export type HubActionButtonId = 'primary' | 'options' | 'favorite' | 'details';

interface GameHubProps {
  game: GameEntry;
  engine: LibraryIntegrationEngine | null;
  preferredLaunchBehavior: AppSettings['preferredLaunchBehavior'];
  isHubFocused: boolean;
  focusedButtonIndex: number;
  onFocusButtonIndex: (idx: number) => void;
  onLaunchSource: (source: GameSource) => void;
  onOpenExternal: (url: string) => void;
  onOpenGameOptions: () => void;
  onToggleFavorite: () => void;
  onOpenDetails: () => void;
}

function cleanDescriptionText(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .trim();
}

const NOISY_GENRE_RE =
  /^(steam|steam library|epic|epic games|epic games store|gog|gog galaxy|ea|ea app|origin|ubisoft|ubisoft connect|amazon|amazon games|xbox|installed|owned|pc|windows)$/i;

function filterDisplayGenres(genres: string[]): string[] {
  return genres.filter((g) => g && !NOISY_GENRE_RE.test(g.trim()));
}

/**
 * Selects responsive typography classes for the main selected-game hero title
 * so short/medium titles remain monumental while multi-word / edition titles wrap cleanly
 * across balanced lines with zero clipping or horizontal overflow.
 */
export function getAdaptiveHeroTitleClass(title: string): string {
  const len = (title || '').trim().length;
  if (len <= 22) {
    return 'text-3xl sm:text-5xl xl:text-[54px] leading-[1.12]';
  }
  if (len <= 38) {
    return 'text-2xl sm:text-4xl xl:text-[44px] leading-[1.14]';
  }
  return 'text-xl sm:text-3xl xl:text-[36px] leading-[1.16]';
}

export function resolveVerifiedConsoleLaunch(
  game: GameEntry,
  engine: LibraryIntegrationEngine | null,
  preferredBehavior: AppSettings['preferredLaunchBehavior']
): {
  kind: 'play_installed' | 'open_launcher' | 'open_store' | 'unavailable';
  label: string;
  sublabel: string;
  source?: GameSource;
  launcherUri?: string;
  storeUrl?: string;
} {
  const installedSrc = game.sources.find((s) => s.installationStatus === 'installed');
  if (installedSrc && engine) {
    const connector = engine.getConnector(installedSrc.platformId);
    const cmd = connector?.buildLaunchCommand(installedSrc, preferredBehavior);
    if (cmd?.canLaunch) {
      return {
        kind: 'play_installed',
        label: 'Play Game',
        sublabel: `Installed via ${installedSrc.platformName}`,
        source: installedSrc,
      };
    }
  } else if (installedSrc && (installedSrc.executablePath || installedSrc.launchUri)) {
    return {
      kind: 'play_installed',
      label: 'Play Game',
      sublabel: `Installed via ${installedSrc.platformName}`,
      source: installedSrc,
    };
  }

  const launcherUriSrc = game.sources.find(
    (s) => Boolean(s.launchUri && s.launchUri.trim().length > 0)
  );
  if (launcherUriSrc && launcherUriSrc.launchUri) {
    return {
      kind: 'open_launcher',
      label: `Open in ${launcherUriSrc.platformName}`,
      sublabel: 'Not Installed Locally • Open Launcher to Install',
      source: launcherUriSrc,
      launcherUri: launcherUriSrc.launchUri,
    };
  }

  const storeSrc = game.sources.find((s) => Boolean(s.storePageUrl));
  if (storeSrc?.storePageUrl) {
    return {
      kind: 'open_store',
      label: `View on ${storeSrc.platformName}`,
      sublabel: 'Not Installed • External Storefront Listing',
      source: storeSrc,
      storeUrl: storeSrc.storePageUrl,
    };
  }

  return {
    kind: 'unavailable',
    label: 'Launch Unavailable',
    sublabel: 'No verified local executable or launcher URI configured',
  };
}

export const GameHub: React.FC<GameHubProps> = React.memo(
  ({
    game,
    engine,
    preferredLaunchBehavior,
    isHubFocused,
    focusedButtonIndex,
    onFocusButtonIndex,
    onLaunchSource,
    onOpenExternal,
    onOpenGameOptions,
    onToggleFavorite,
    onOpenDetails,
  }) => {
    const launchAction = useMemo(
      () => resolveVerifiedConsoleLaunch(game, engine, preferredLaunchBehavior),
      [game, engine, preferredLaunchBehavior]
    );

    const synopsis = useMemo(() => cleanDescriptionText(game.description), [game.description]);
    const cleanGenres = useMemo(() => filterDisplayGenres(game.genres), [game.genres]);
    const titleSizeClass = useMemo(() => getAdaptiveHeroTitleClass(game.title), [game.title]);

    const totalAchUnlocked = game.sources.reduce((s, x) => s + (x.achievementsUnlocked ?? 0), 0);
    const totalAchCount = game.sources.reduce((s, x) => s + (x.achievementsTotal ?? 0), 0);

    const ownershipText =
      game.ownershipStatus === 'owned'
        ? 'Owned'
        : game.ownershipStatus === 'free_claimed'
          ? 'Claimed'
          : game.ownershipStatus === 'subscription'
            ? 'Subscription'
            : game.ownershipStatus === 'demo'
              ? 'Demo'
              : 'Local / Unverified';

    const handleTriggerPrimary = () => {
      if (launchAction.kind === 'play_installed' && launchAction.source) {
        onLaunchSource(launchAction.source);
      } else if (launchAction.kind === 'open_launcher' && launchAction.launcherUri) {
        onOpenExternal(launchAction.launcherUri);
      } else if (launchAction.kind === 'open_store' && launchAction.storeUrl) {
        onOpenExternal(launchAction.storeUrl);
      } else {
        onOpenDetails();
      }
    };

    const lastPlayedLabel = useMemo(() => {
      if (!game.lastPlayedAt) return null;
      const parsed = Date.parse(game.lastPlayedAt);
      if (Number.isNaN(parsed)) return null;
      return new Date(parsed).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }, [game.lastPlayedAt]);

    return (
      <section
        aria-label="Selected Game Hub"
        className="relative z-20 flex-1 min-h-0 px-6 lg:px-14 xl:px-[104px] pb-2 flex flex-col justify-between select-none"
      >
        {/* 1. Mid-Left PS5 Hero Focal Block (explicit w-full min-w-0 & zero overflow:hidden on h1 so glyphs never clip!) */}
        <div className="my-auto py-2 w-full min-w-0 max-w-[min(44rem,100%)] space-y-3 sm:space-y-4">
          {/* Eyebrow: Storefront Identity + Ownership + Installation Status */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.1] backdrop-blur-md border border-white/15 font-semibold text-white shadow-sm">
              {game.sources.slice(0, 3).map((s) => (
                <PlatformIcon key={s.sourceId} platformId={s.platformId} size="xs" />
              ))}
              <span>{game.sources.map((s) => s.platformName).join(' • ')}</span>
            </span>

            <span className="px-2.5 py-1 rounded-full bg-white/[0.08] backdrop-blur-md border border-white/12 text-slate-100 font-medium">
              {ownershipText}
            </span>

            {game.installationStatus === 'installed' ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 backdrop-blur-md border border-emerald-400/45 text-emerald-200 font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />
                Installed
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full bg-black/35 backdrop-blur-md border border-white/12 text-slate-300">
                Not Installed
              </span>
            )}
          </div>

          {/* Monumental Console Title — Complete, Unclipped, Adaptive Multi-Line Balance */}
          <div className="w-full min-w-0">
            <h1
              data-testid="console-selected-game-title"
              className={`${titleSizeClass} w-full min-w-0 pr-3 pb-1 font-black text-white tracking-[-0.01em] [text-wrap:balance] break-words drop-shadow-[0_8px_32px_rgba(0,0,0,0.92)]`}
            >
              {game.title}
            </h1>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-slate-200/95 mt-1.5 drop-shadow">
              {game.developer && <span className="font-semibold text-white">{game.developer}</span>}
              {game.developer && (game.releaseYear || cleanGenres.length > 0) && (
                <span className="text-slate-400">•</span>
              )}
              {game.releaseYear && <span className="font-mono">{game.releaseYear}</span>}
              {game.releaseYear && cleanGenres.length > 0 && (
                <span className="text-slate-400">•</span>
              )}
              {cleanGenres.length > 0 && (
                <span className="text-sky-200 font-medium">
                  {cleanGenres.slice(0, 3).join(' / ')}
                </span>
              )}
            </div>
          </div>

          {/* Crisp Console Tagline / Synopsis */}
          {synopsis ? (
            <p className="text-xs sm:text-[15px] text-slate-100/90 max-w-xl line-clamp-2 pr-2 pb-0.5 leading-relaxed drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
              {synopsis}
            </p>
          ) : (
            <p className="text-xs sm:text-sm text-slate-300/85 max-w-lg leading-relaxed drop-shadow">
              {launchAction.sublabel}
            </p>
          )}

          {/* PS5 Action Row: Prominent Pill Button + Circular Console Controls */}
          <div className="flex flex-wrap items-center gap-3 pt-1 sm:pt-2">
            <button
              type="button"
              disabled={launchAction.kind === 'unavailable'}
              onMouseEnter={() => onFocusButtonIndex(0)}
              onClick={handleTriggerPrimary}
              className={`inline-flex items-center justify-center gap-3 px-9 sm:px-11 py-3.5 rounded-full text-sm sm:text-base font-extrabold tracking-tight transition-all duration-150 ${
                launchAction.kind === 'unavailable'
                  ? 'bg-white/10 text-slate-400 border border-white/15 cursor-not-allowed'
                  : launchAction.kind === 'play_installed'
                    ? 'bg-white text-slate-950 hover:bg-sky-50 cursor-pointer shadow-[0_12px_36px_rgba(255,255,255,0.28)]'
                    : 'bg-white/[0.16] hover:bg-white/[0.25] backdrop-blur-xl border border-white/30 text-white cursor-pointer shadow-[0_12px_32px_rgba(0,0,0,0.55)]'
              } ${
                isHubFocused && focusedButtonIndex === 0
                  ? 'ring-[3px] ring-sky-400 ring-offset-2 ring-offset-[#050811] scale-[1.03]'
                  : ''
              }`}
            >
              {launchAction.kind === 'play_installed' ? (
                <Play className="w-4 h-4 fill-slate-950" />
              ) : launchAction.kind === 'open_launcher' ? (
                <Terminal className="w-4 h-4 text-sky-300" />
              ) : launchAction.kind === 'open_store' ? (
                <ExternalLink className="w-4 h-4 text-sky-300" />
              ) : null}
              <span>{launchAction.label}</span>
            </button>

            {/* Secondary Button 1: Game Options (•••) */}
            <button
              type="button"
              onMouseEnter={() => onFocusButtonIndex(1)}
              onClick={onOpenGameOptions}
              title="Game Options"
              className={`w-12 h-12 rounded-full bg-white/[0.13] hover:bg-white/[0.22] backdrop-blur-xl border border-white/25 flex items-center justify-center text-white transition cursor-pointer shadow-lg ${
                isHubFocused && focusedButtonIndex === 1
                  ? 'ring-[3px] ring-white scale-[1.06] bg-white/[0.24]'
                  : ''
              }`}
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>

            {/* Secondary Button 2: Favorite Toggle */}
            <button
              type="button"
              onMouseEnter={() => onFocusButtonIndex(2)}
              onClick={onToggleFavorite}
              title={game.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
              className={`w-12 h-12 rounded-full backdrop-blur-xl border flex items-center justify-center transition cursor-pointer shadow-lg ${
                game.isFavorite
                  ? 'bg-rose-500/25 border-rose-400/55 text-rose-300'
                  : 'bg-white/[0.13] hover:bg-white/[0.22] border-white/25 text-white'
              } ${
                isHubFocused && focusedButtonIndex === 2 ? 'ring-[3px] ring-white scale-[1.06]' : ''
              }`}
            >
              <Heart className={`w-5 h-5 ${game.isFavorite ? 'fill-rose-400 text-rose-400' : ''}`} />
            </button>

            {/* Secondary Button 3: Full Details Pill */}
            <button
              type="button"
              onMouseEnter={() => onFocusButtonIndex(3)}
              onClick={onOpenDetails}
              className={`px-5 py-3 rounded-full bg-white/[0.1] hover:bg-white/[0.2] backdrop-blur-xl border border-white/20 text-xs sm:text-sm font-bold text-white transition cursor-pointer shadow-lg ${
                isHubFocused && focusedButtonIndex === 3
                  ? 'ring-[3px] ring-white scale-[1.03] bg-white/[0.22]'
                  : ''
              }`}
            >
              More Details
            </button>
          </div>
        </div>

        {/* 2. Bottom Horizontal PS5 Activity & Telemetry Shelf */}
        <div className="pt-2">
          <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-300/85 mb-2.5 drop-shadow">
            Game Hub
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 max-w-5xl">
            {/* Card 1: Game Edition & Verified Storefront Provenance */}
            <button
              type="button"
              title={game.title}
              onClick={onOpenDetails}
              className="group text-left rounded-2xl bg-[#0A1324]/78 hover:bg-[#0F1B33]/88 backdrop-blur-2xl border border-white/15 hover:border-white/30 p-3.5 flex items-center gap-3.5 shadow-[0_16px_40px_rgba(0,0,0,0.65)] transition cursor-pointer min-w-0"
            >
              <div className="w-13 h-16 sm:w-14 sm:h-[70px] rounded-xl overflow-hidden shrink-0 ring-1 ring-white/20 bg-[#050811]">
                <SmartGameImage
                  game={game}
                  alt={game.title}
                  className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-300"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  <span>Verified Edition</span>
                </div>
                <div className="text-xs sm:text-sm font-bold text-white leading-snug tracking-normal truncate pr-1 pb-0.5">
                  {game.title}
                </div>
                <div className="text-[11px] text-slate-300 flex items-center gap-1.5 truncate pr-1">
                  <HardDrive className="w-3 h-3 text-slate-400 shrink-0" />
                  <span className="truncate">
                    {game.sources.length}{' '}
                    {game.sources.length === 1 ? 'Store Entitlement' : 'Store Entitlements'}
                  </span>
                </div>
              </div>
            </button>

            {/* Card 2: Play Progress & Local Readiness */}
            <div className="rounded-2xl bg-[#0A1324]/78 backdrop-blur-2xl border border-white/15 p-3.5 flex flex-col justify-between shadow-[0_16px_40px_rgba(0,0,0,0.65)] min-w-0">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  Play Activity
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    game.installationStatus === 'installed'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                      : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {game.installationStatus === 'installed' ? 'Ready' : 'Cloud / Store'}
                </span>
              </div>

              <div className="text-base sm:text-lg font-extrabold text-white tracking-tight my-1 pr-1">
                {game.playtimeMinutes > 0
                  ? `${(game.playtimeMinutes / 60).toFixed(1)} hrs played`
                  : 'Ready for First Launch'}
              </div>

              <div className="text-[11px] text-slate-300 truncate pr-1">
                {lastPlayedLabel ? `Last played ${lastPlayedLabel}` : launchAction.sublabel}
              </div>
            </div>

            {/* Card 3: Achievements Progress OR Curation & Cloud Status */}
            <div className="rounded-2xl bg-[#0A1324]/78 backdrop-blur-2xl border border-white/15 p-3.5 flex flex-col justify-between shadow-[0_16px_40px_rgba(0,0,0,0.65)] min-w-0">
              {totalAchCount > 0 ? (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <Award className="w-3.5 h-3.5 text-amber-400" />
                      Achievements
                    </span>
                    <span className="font-mono font-extrabold text-white text-xs">
                      {Math.round((totalAchUnlocked / totalAchCount) * 100)}%
                    </span>
                  </div>
                  <div className="text-sm sm:text-base font-extrabold text-white my-1">
                    {totalAchUnlocked} / {totalAchCount} Unlocked
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-400 to-cyan-300"
                      style={{
                        width: `${Math.min(100, (totalAchUnlocked / totalAchCount) * 100)}%`,
                      }}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-sky-400" />
                      Collection Status
                    </span>
                    {game.personalRating ? (
                      <span className="inline-flex items-center gap-1 text-amber-300 font-bold text-xs">
                        <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                        {game.personalRating}/10
                      </span>
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-sky-300/70" />
                    )}
                  </div>
                  <div className="text-sm sm:text-base font-extrabold text-white capitalize my-1 pr-1">
                    {game.backlogStatus === 'none'
                      ? 'In Unified Library'
                      : game.backlogStatus.replace(/_/g, ' ')}
                  </div>
                  <div className="text-[11px] text-slate-300 flex items-center gap-1.5 truncate pr-1">
                    {game.cloudAvailability.length > 0 ? (
                      <>
                        <Cloud className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span className="truncate">
                          Cloud Ready • {game.cloudAvailability[0].serviceName}
                        </span>
                      </>
                    ) : (
                      <span className="text-slate-300 truncate">
                        Verified via {game.sources[0]?.platformName || 'UGL'}
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  }
);
