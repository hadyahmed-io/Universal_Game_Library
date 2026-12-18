import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Compass,
  FileText,
  Flame,
  FolderHeart,
  Gamepad2,
  HardDrive,
  Heart,
  Hourglass,
  Info,
  Layers,
  Play,
  Plus,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  AuditTrailEntry,
  FilesystemEntryCheck,
  GameCollection,
  GameEntry,
  GameSource,
  PlatformId,
  SyncReport,
} from '../types/models';
import { LibraryTruthSummary } from '../engine/libraryTruthEngine';
import { CinematicHeroStage } from './CinematicHeroStage';
import { buildFallbackCoverSvg, PLATFORM_COLORS, PlatformIcon } from './PlatformBadge';

interface HomeCommandCenterViewProps {
  games: GameEntry[];
  collections: GameCollection[];
  truthSummary: LibraryTruthSummary;
  syncHistory: SyncReport[];
  auditTrail: AuditTrailEntry[];
  filesystemChecks: FilesystemEntryCheck[];
  activeSpotlightGame: GameEntry | null;
  spotlightCandidates: GameEntry[];
  spotlightIndex: number;
  pinnedSpotlightGameId: string | null;
  offlineMode: boolean;
  isModalOpen: boolean;
  onSelectCandidateIndex: (idx: number) => void;
  onPrevCandidate: () => void;
  onNextCandidate: () => void;
  onTogglePin: (gameId: string) => void;
  onToggleFavorite: (gameId: string) => void;
  onInspectGame: (gameId: string) => void;
  onLaunchSource: (source: GameSource) => void;
  onOpenExternal: (url: string) => void;
  onNavigateLibrary: (options?: {
    section?:
      | 'all_games'
      | 'recently_played'
      | 'recently_added'
      | 'installed_games'
      | 'favorites'
      | 'never_played'
      | 'collections'
      | 'genres'
      | 'platforms';
    genre?: string;
    collectionId?: string;
    platformId?: PlatformId;
  }) => void;
  onOpenTruthCenter: () => void;
  onOpenPlayDirectorView: () => void;
  onCreateCollectionModal: () => void;
}

export function formatRelativeTimestamp(isoString?: string): string {
  if (!isoString) return 'Recently';
  const parsed = Date.parse(isoString);
  if (Number.isNaN(parsed)) return 'Recently';
  const diffMs = Date.now() - parsed;
  if (diffMs < 0) return 'Just now';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins} min${mins === 1 ? '' : 's'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks} week${weeks === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  return `${Math.max(1, months)} mo ago`;
}

const PLATFORM_BAR_ACCENTS: Record<string, string> = {
  epic: '#38BDF8',
  steam: '#087BFF',
  gog: '#A855F7',
  ubisoft: '#6366F1',
  amazon: '#F59E0B',
  ea: '#F43F5E',
  custom: '#10B981',
  xbox: '#22C55E',
};

export const HomeCommandCenterView: React.FC<HomeCommandCenterViewProps> = ({
  games,
  collections,
  truthSummary,
  syncHistory,
  auditTrail,
  filesystemChecks,
  activeSpotlightGame,
  spotlightCandidates,
  spotlightIndex,
  pinnedSpotlightGameId,
  offlineMode,
  isModalOpen,
  onSelectCandidateIndex,
  onPrevCandidate,
  onNextCandidate,
  onTogglePin,
  onToggleFavorite,
  onInspectGame,
  onLaunchSource,
  onOpenExternal,
  onNavigateLibrary,
  onOpenTruthCenter,
  onOpenPlayDirectorView,
  onCreateCollectionModal,
}) => {
  // Shelf mode toggle: Ready & Recently Played vs Newly Synchronized Additions
  const [activeShelfTab, setActiveShelfTab] = useState<'ready' | 'newly_added'>('ready');

  // Play Director interactive state (grounded strictly in existing library fields)
  const [directorRequireInstalled, setDirectorRequireInstalled] = useState(false);
  const [directorPreferUnplayed, setDirectorPreferUnplayed] = useState(true);
  const [directorPreferCurated, setDirectorPreferCurated] = useState(false);
  const [directorGenre, setDirectorGenre] = useState<string>('all');
  const [suggestedGameId, setSuggestedGameId] = useState<string | null>(null);

  const topGenres = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of games) {
      for (const gen of g.genres) {
        if (gen) counts.set(gen, (counts.get(gen) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name]) => name);
  }, [games]);

  const suggestedGame = useMemo(
    () => (suggestedGameId ? games.find((g) => g.id === suggestedGameId) || null : null),
    [games, suggestedGameId]
  );

  const handleGetSuggestion = () => {
    if (games.length === 0) return;

    let pool = [...games];
    if (directorGenre !== 'all') {
      const genrePool = pool.filter((g) => g.genres.includes(directorGenre));
      if (genrePool.length > 0) pool = genrePool;
    }
    if (directorRequireInstalled) {
      const installedPool = pool.filter((g) => g.installationStatus === 'installed');
      if (installedPool.length > 0) pool = installedPool;
    }
    if (directorPreferCurated) {
      const curatedPool = pool.filter(
        (g) =>
          g.isFavorite ||
          g.backlogStatus === 'want_to_play' ||
          g.backlogStatus === 'playing' ||
          g.collectionIds.length > 0
      );
      if (curatedPool.length > 0) pool = curatedPool;
    }
    if (directorPreferUnplayed) {
      const unplayedPool = pool.filter((g) => (g.playtimeMinutes || 0) < 120);
      if (unplayedPool.length > 0) pool = unplayedPool;
    }

    const filteredPool =
      pool.length > 1 && suggestedGameId ? pool.filter((g) => g.id !== suggestedGameId) : pool;
    const pick = filteredPool[Math.floor(Math.random() * filteredPool.length)] || games[0];
    if (pick) {
      setSuggestedGameId(pick.id);
    }
  };

  // Storefront Ecosystem Distribution Telemetry
  const ecosystemDistribution = useMemo(() => {
    const counts = new Map<PlatformId, { count: number; installed: number; name: string }>();
    for (const g of games) {
      for (const s of g.sources) {
        const cur = counts.get(s.platformId) || {
          count: 0,
          installed: 0,
          name: s.platformName || PLATFORM_COLORS[s.platformId]?.short || s.platformId,
        };
        cur.count += 1;
        if (s.installationStatus === 'installed') cur.installed += 1;
        counts.set(s.platformId, cur);
      }
    }
    const totalCopies = Array.from(counts.values()).reduce((sum, x) => sum + x.count, 0) || 1;
    return Array.from(counts.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .map(([platformId, info]) => ({
        platformId,
        name: PLATFORM_COLORS[platformId]?.short || info.name,
        fullName: info.name,
        count: info.count,
        installed: info.installed,
        sharePercent: Math.max(2, Math.round((info.count / totalCopies) * 100)),
        barColor: PLATFORM_BAR_ACCENTS[platformId] || '#38BDF8',
      }));
  }, [games]);

  // 1a. Ready & Recently Played Row (5 Cards)
  const { recentRowGames, hasRealPlayHistory } = useMemo(() => {
    const withActivity = games
      .filter((g) => Boolean(g.lastPlayedAt) || g.playtimeMinutes > 0)
      .sort((a, b) => {
        const tA = a.lastPlayedAt ? Date.parse(a.lastPlayedAt) : 0;
        const tB = b.lastPlayedAt ? Date.parse(b.lastPlayedAt) : 0;
        if (tB !== tA) return tB - tA;
        return (b.playtimeMinutes || 0) - (a.playtimeMinutes || 0);
      });

    if (withActivity.length >= 5) {
      return {
        recentRowGames: withActivity.slice(0, 5),
        hasRealPlayHistory: true,
      };
    }

    const seen = new Set(withActivity.map((g) => g.id));
    const supplemental = games
      .filter((g) => !seen.has(g.id))
      .sort((a, b) => {
        const instA = a.installationStatus === 'installed' ? 1 : 0;
        const instB = b.installationStatus === 'installed' ? 1 : 0;
        if (instB !== instA) return instB - instA;
        const favA = a.isFavorite ? 1 : 0;
        const favB = b.isFavorite ? 1 : 0;
        if (favB !== favA) return favB - favA;
        return a.title.localeCompare(b.title);
      });

    return {
      recentRowGames: [...withActivity, ...supplemental].slice(0, 5),
      hasRealPlayHistory: withActivity.length > 0,
    };
  }, [games]);

  // 1b. Newly Synchronized / Recently Added Row (5 Cards)
  const newlyAddedGames = useMemo(() => {
    return [...games]
      .sort(
        (a, b) =>
          (b.addedAt || '').localeCompare(a.addedAt || '') || a.title.localeCompare(b.title)
      )
      .slice(0, 5);
  }, [games]);

  const activeShelfGames = activeShelfTab === 'ready' ? recentRowGames : newlyAddedGames;

  // 2. Your Collections Row (5 Rich Cards)
  const collectionCards = useMemo(() => {
    const findRepresentativeArtwork = (subset: GameEntry[], fallbackTitle: string): string => {
      const withHero = subset.find((g) => g.trailer?.heroBackgroundUrl || g.backgroundImage);
      if (withHero && (withHero.trailer?.heroBackgroundUrl || withHero.backgroundImage)) {
        return (withHero.trailer?.heroBackgroundUrl || withHero.backgroundImage)!;
      }
      const withCover = subset.find((g) => g.coverImage);
      if (withCover && withCover.coverImage) {
        return withCover.coverImage;
      }
      return buildFallbackCoverSvg(fallbackTitle, 'steam');
    };

    const rpgGames = games.filter((g) =>
      g.genres.some((gen) => /rpg|role-playing|role playing/i.test(gen))
    );
    const actionGames = games.filter((g) =>
      g.genres.some((gen) => /action|shooter|fighting|adventure/i.test(gen))
    );
    const indieGames = games.filter((g) =>
      g.genres.some((gen) => /indie|strategy|simulation/i.test(gen))
    );
    const favoriteGames = games.filter((g) => g.isFavorite);
    const unplayedGames = games.filter((g) => !g.playtimeMinutes || g.playtimeMinutes === 0);

    const rpgGenreName =
      games.flatMap((g) => g.genres).find((gen) => /rpg|role-playing|role playing/i.test(gen)) ||
      'RPG';
    const actionGenreName =
      games.flatMap((g) => g.genres).find((gen) => /^action$/i.test(gen)) || 'Action';
    const indieGenreName =
      games.flatMap((g) => g.genres).find((gen) => /^indie$/i.test(gen)) || 'Indie';

    return [
      {
        id: 'smart_rpg',
        title: 'RPG Worlds',
        count: rpgGames.length,
        artwork: findRepresentativeArtwork(rpgGames, 'RPGs'),
        badgeColor: 'bg-purple-600/90 border-purple-400/40 text-white',
        icon: Gamepad2,
        onClick: () => onNavigateLibrary({ section: 'genres', genre: rpgGenreName }),
      },
      {
        id: 'smart_action',
        title: 'Action & Adventure',
        count: actionGames.length,
        artwork: findRepresentativeArtwork(actionGames, 'Action'),
        badgeColor: 'bg-orange-600/90 border-orange-400/40 text-white',
        icon: Flame,
        onClick: () => onNavigateLibrary({ section: 'genres', genre: actionGenreName }),
      },
      {
        id: 'smart_indie',
        title: 'Indie & Strategy',
        count: indieGames.length,
        artwork: findRepresentativeArtwork(indieGames, 'Indie'),
        badgeColor: 'bg-emerald-600/90 border-emerald-400/40 text-white',
        icon: Compass,
        onClick: () => onNavigateLibrary({ section: 'genres', genre: indieGenreName }),
      },
      {
        id: 'smart_favorites',
        title: 'Favorites Vault',
        count: favoriteGames.length,
        artwork: findRepresentativeArtwork(
          favoriteGames.length > 0 ? favoriteGames : games,
          'Favorites'
        ),
        badgeColor: 'bg-rose-600/90 border-rose-400/40 text-white',
        icon: Heart,
        onClick: () => onNavigateLibrary({ section: 'favorites' }),
      },
      {
        id: 'smart_unplayed',
        title: 'Unplayed Backlog',
        count: unplayedGames.length,
        artwork: findRepresentativeArtwork(unplayedGames, 'Unplayed'),
        badgeColor: 'bg-[#087BFF]/90 border-sky-300/40 text-white',
        icon: Hourglass,
        onClick: () => onNavigateLibrary({ section: 'never_played' }),
      },
    ];
  }, [games, onNavigateLibrary]);

  // 3. Real Activity Feed
  const activityFeed = useMemo(() => {
    const items: Array<{
      id: string;
      iconType: 'add' | 'check' | 'shield' | 'note';
      text: string;
      timestamp: string;
      sortTime: number;
      onClick?: () => void;
    }> = [];

    for (const entry of auditTrail.slice(0, 6)) {
      items.push({
        id: `audit_${entry.id}`,
        iconType:
          entry.operation.includes('review') || entry.operation.includes('status')
            ? 'shield'
            : 'check',
        text: entry.summary,
        timestamp: formatRelativeTimestamp(entry.timestamp),
        sortTime: Date.parse(entry.timestamp) || 0,
        onClick: onOpenTruthCenter,
      });
    }

    for (const sync of syncHistory.slice(0, 6)) {
      const verb =
        sync.gamesAdded > 0
          ? `Added ${sync.gamesAdded} new game(s) from ${sync.platformName}`
          : `Verified ${sync.gamesFound} games in ${sync.platformName}`;
      items.push({
        id: `sync_${sync.id}`,
        iconType: sync.gamesAdded > 0 ? 'add' : 'check',
        text: verb,
        timestamp: formatRelativeTimestamp(sync.completedAt),
        sortTime: Date.parse(sync.completedAt) || 0,
        onClick: () =>
          sync.platformId === 'all'
            ? onNavigateLibrary({ section: 'all_games' })
            : onNavigateLibrary({ section: 'platforms', platformId: sync.platformId }),
      });
    }

    const notedGames = games.filter((g) => Boolean(g.personalNotes && g.personalNotes.trim()));
    for (const g of notedGames.slice(0, 3)) {
      items.push({
        id: `note_${g.id}`,
        iconType: 'note',
        text: `Personal note saved on ${g.title}`,
        timestamp: formatRelativeTimestamp(g.libraryUpdatedAt),
        sortTime: Date.parse(g.libraryUpdatedAt) || 0,
        onClick: () => onInspectGame(g.id),
      });
    }

    if (filesystemChecks.length > 0) {
      const latestCheck = filesystemChecks[0];
      const verifiedCount = filesystemChecks.filter((c) => c.installPathExists).length;
      items.push({
        id: 'fs_check_latest',
        iconType: 'shield',
        text: `Verified ${verifiedCount} of ${filesystemChecks.length} local installation paths`,
        timestamp: formatRelativeTimestamp(latestCheck.checkedAt),
        sortTime: Date.parse(latestCheck.checkedAt) || 0,
        onClick: onOpenTruthCenter,
      });
    }

    return items.sort((a, b) => b.sortTime - a.sortTime).slice(0, 5);
  }, [auditTrail, syncHistory, games, filesystemChecks, onOpenTruthCenter, onNavigateLibrary, onInspectGame]);

  // Circular Health Gauge Math
  const healthScore = truthSummary.metrics.overallTrustScorePercent;
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset =
    circumference - (Math.max(0, Math.min(100, healthScore)) / 100) * circumference;

  const highSeverityIssuesCount = truthSummary.reviewQueue.filter(
    (i) => i.resolutionStatus === 'unresolved' && i.severity === 'high'
  ).length;
  const unresolvedCount = truthSummary.unresolvedCount;
  const resolvedOrVerifiedCount =
    truthSummary.resolvedCount > 0
      ? truthSummary.resolvedCount
      : truthSummary.metrics.installedSourcesVerifiedCount;
  const resolvedOrVerifiedLabel =
    truthSummary.resolvedCount > 0 ? 'Resolved Items' : 'Verified Installs';

  const installedTotalCount = useMemo(
    () => games.filter((g) => g.installationStatus === 'installed').length,
    [games]
  );

  return (
    <div className="p-5 lg:p-6 space-y-6 max-w-[1720px] mx-auto select-none">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* ===================================================================
            LEFT / CENTER MAIN COLUMN (HERO + ECOSYSTEM BAR + SHELVES)
           =================================================================== */}
        <div className="xl:col-span-8 space-y-5 min-w-0">
          {/* 1. Cinematic Featured Game Hero */}
          {activeSpotlightGame && (
            <CinematicHeroStage
              game={activeSpotlightGame}
              candidates={spotlightCandidates}
              activeIndex={
                pinnedSpotlightGameId
                  ? Math.max(
                      0,
                      spotlightCandidates.findIndex((c) => c.id === pinnedSpotlightGameId)
                    )
                  : spotlightIndex
              }
              isPinned={pinnedSpotlightGameId === activeSpotlightGame.id}
              isHeroVisible={!isModalOpen}
              offlineMode={offlineMode}
              compactDashboard
              onSelectCandidateIndex={onSelectCandidateIndex}
              onPrevCandidate={onPrevCandidate}
              onNextCandidate={onNextCandidate}
              onTogglePin={onTogglePin}
              onToggleFavorite={onToggleFavorite}
              onInspectGame={onInspectGame}
              onLaunchSource={onLaunchSource}
              onOpenExternal={onOpenExternal}
            />
          )}

          {/* 2. Storefront Ecosystem Telemetry & Quick-Jump Bar */}
          {ecosystemDistribution.length > 0 && (
            <section
              aria-label="Storefront Ecosystem Breakdown"
              className="ugl-surface-elevated rounded-2xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#38BDF8]" />
                  <span className="font-bold text-white tracking-tight">
                    Unified Storefront Ecosystem
                  </span>
                  <span className="text-[11px] text-slate-400">
                    • {games.length} canonical titles ({installedTotalCount} installed on disk)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateLibrary({ section: 'installed_games' })}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300 hover:text-emerald-200 transition cursor-pointer"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>Ready to Launch ({installedTotalCount}) →</span>
                </button>
              </div>

              {/* Proportional Segmented Spectrum Bar */}
              <div className="h-2 w-full rounded-full bg-[#050E1A] overflow-hidden flex gap-0.5 p-0.5 border border-white/[0.06]">
                {ecosystemDistribution.map((seg) => (
                  <div
                    key={seg.platformId}
                    style={{
                      width: `${seg.sharePercent}%`,
                      backgroundColor: seg.barColor,
                    }}
                    title={`${seg.fullName}: ${seg.count} games (${seg.installed} installed)`}
                    className="h-full rounded-full transition-all duration-500 opacity-90 hover:opacity-100"
                  />
                ))}
              </div>

              {/* Interactive Storefront Filter Pills */}
              <div className="flex flex-wrap items-center gap-2">
                {ecosystemDistribution.map((seg) => (
                  <button
                    key={seg.platformId}
                    type="button"
                    onClick={() =>
                      onNavigateLibrary({ section: 'platforms', platformId: seg.platformId })
                    }
                    className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#071322]/90 hover:bg-[#112642] border border-white/10 hover:border-[#38BDF8]/45 text-xs transition cursor-pointer group"
                  >
                    <PlatformIcon platformId={seg.platformId} size="xs" />
                    <span className="font-semibold text-slate-200 group-hover:text-white">
                      {seg.name}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-sky-300 bg-[#087BFF]/15 px-1.5 py-0.2 rounded">
                      {seg.count}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* 3. Dual-Mode Quick Launch & Newly Synchronized Shelf */}
          <section aria-label="Featured Library Shelf">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3.5">
              <div className="inline-flex items-center p-1 rounded-xl bg-[#081526] border border-sky-400/15">
                <button
                  type="button"
                  onClick={() => setActiveShelfTab('ready')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    activeShelfTab === 'ready'
                      ? 'bg-[#087BFF] text-white shadow-[0_4px_14px_rgba(8,123,255,0.45)]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {hasRealPlayHistory ? 'Recently Played & Ready' : 'Installed & Highlighted'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveShelfTab('newly_added')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    activeShelfTab === 'newly_added'
                      ? 'bg-[#087BFF] text-white shadow-[0_4px_14px_rgba(8,123,255,0.45)]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Newly Synchronized</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  onNavigateLibrary({
                    section:
                      activeShelfTab === 'newly_added'
                        ? 'recently_added'
                        : hasRealPlayHistory
                          ? 'recently_played'
                          : 'all_games',
                  })
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#38BDF8] hover:text-white transition cursor-pointer"
              >
                <span>Explore Shelf</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3.5">
              {activeShelfGames.map((game) => {
                const primarySource =
                  game.sources.find((s) => s.installationStatus === 'installed') ||
                  game.sources[0];
                const platMeta =
                  PLATFORM_COLORS[primarySource?.platformId || 'steam'] || PLATFORM_COLORS.steam;
                const fallbackCover = buildFallbackCoverSvg(
                  game.title,
                  primarySource?.platformId || 'steam'
                );

                let statusLabel = `Owned on ${platMeta.short}`;
                let dotColor = 'bg-[#22D3EE]';
                if (activeShelfTab === 'newly_added' && game.addedAt) {
                  statusLabel = `Synced ${formatRelativeTimestamp(game.addedAt)}`;
                  dotColor = 'bg-[#38BDF8]';
                } else if (game.lastPlayedAt) {
                  statusLabel = `Played ${formatRelativeTimestamp(game.lastPlayedAt)}`;
                  dotColor = 'bg-[#10B981]';
                } else if (game.playtimeMinutes > 0) {
                  statusLabel = `Played ${(game.playtimeMinutes / 60).toFixed(1)}h`;
                  dotColor = 'bg-[#10B981]';
                } else if (game.installationStatus === 'installed') {
                  statusLabel = 'Installed • Ready';
                  dotColor = 'bg-[#10B981]';
                }

                return (
                  <div
                    key={game.id}
                    onClick={() => onInspectGame(game.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onInspectGame(game.id);
                      }
                    }}
                    tabIndex={0}
                    role="button"
                    aria-label={`${game.title} - ${statusLabel}`}
                    className="ugl-card-case group relative rounded-2xl overflow-hidden flex flex-col cursor-pointer"
                  >
                    <div className="relative aspect-[3/3.8] w-full bg-[#050E1A] overflow-hidden">
                      <img
                        src={game.coverImage || fallbackCover}
                        alt={game.title}
                        loading="lazy"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = fallbackCover;
                        }}
                        className="w-full h-full object-cover group-hover:scale-[1.05] transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#081526] via-transparent to-black/25 opacity-90" />

                      {activeShelfTab === 'newly_added' && (
                        <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider bg-[#087BFF]/90 text-white border border-sky-300/40 shadow">
                          New
                        </span>
                      )}

                      <div className="absolute left-2.5 bottom-2.5 flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#050E1A]/90 backdrop-blur-md text-slate-100 border border-white/15 shadow">
                          <PlatformIcon
                            platformId={primarySource?.platformId || 'steam'}
                            size="xs"
                            className="shrink-0"
                          />
                          {platMeta.short}
                        </span>
                      </div>

                      {(game.installationStatus === 'installed' || primarySource?.launchUri) &&
                        primarySource && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onLaunchSource(primarySource);
                            }}
                            title={`Launch ${game.title}`}
                            className="opacity-0 group-hover:opacity-100 absolute right-2.5 bottom-2 w-8 h-8 rounded-full bg-gradient-to-br from-emerald-400 to-teal-500 text-slate-950 flex items-center justify-center shadow-[0_4px_16px_rgba(16,185,129,0.65)] hover:scale-105 transition cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5 fill-slate-950 ml-0.5" />
                          </button>
                        )}
                    </div>

                    <div className="p-3 bg-[#091729] flex-1 flex flex-col justify-between">
                      <div className="text-xs font-bold text-white truncate group-hover:text-sky-200 transition">
                        {game.title}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 text-[11px] text-slate-400">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} />
                        <span className="truncate">{statusLabel}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 4. Curated Smart Shelves & Custom Collections */}
          <section aria-label="Your Collections">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <h2 className="text-base sm:text-lg font-bold text-white tracking-tight">
                  Smart Shelves &amp; Collections
                </h2>
                <button
                  type="button"
                  onClick={onCreateCollectionModal}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D1D31] hover:bg-[#142B47] text-slate-200 hover:text-white border border-sky-400/20 text-[11px] font-semibold transition cursor-pointer"
                  title="Create a custom collection"
                >
                  <Plus className="w-3 h-3 text-[#38BDF8]" />
                  <span>New Shelf</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  onNavigateLibrary({
                    section: 'collections',
                    collectionId: collections[0]?.id,
                  })
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#38BDF8] hover:text-white transition cursor-pointer"
              >
                <span>View All</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3.5">
              {collectionCards.map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={card.onClick}
                    className="ugl-card-case group text-left rounded-2xl overflow-hidden flex flex-col cursor-pointer"
                  >
                    <div className="relative h-24 w-full bg-[#050E1A] overflow-hidden">
                      <img
                        src={card.artwork}
                        alt={card.title}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#091729] via-[#091729]/35 to-transparent" />
                    </div>

                    <div className="px-3.5 pb-3.5 pt-1 relative flex-1 flex flex-col justify-between bg-[#091729]">
                      <div
                        className={`-mt-5 mb-2 w-8 h-8 rounded-xl border flex items-center justify-center shadow-lg ${card.badgeColor}`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="flex items-end justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white group-hover:text-sky-200 transition truncate">
                            {card.title}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {card.count} {card.count === 1 ? 'game' : 'games'}
                          </div>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-sky-300 group-hover:translate-x-0.5 transition shrink-0" />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {collections.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 mt-3 pt-2.5 border-t border-white/[0.07]">
                <span className="text-[11px] text-slate-400 font-medium flex items-center gap-1">
                  <FolderHeart className="w-3.5 h-3.5 text-[#38BDF8]" />
                  Custom Shelves:
                </span>
                {collections.map((col) => {
                  const count = games.filter((g) => g.collectionIds.includes(col.id)).length;
                  return (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() =>
                        onNavigateLibrary({ section: 'collections', collectionId: col.id })
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0D1D31] hover:bg-[#152E4D] text-slate-200 hover:text-white border border-sky-400/15 text-[11px] font-medium transition cursor-pointer"
                    >
                      <span>{col.name}</span>
                      <span className="text-[10px] font-mono text-sky-300 bg-[#087BFF]/20 px-1.5 rounded">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* ===================================================================
            RIGHT INFORMATION COLUMN (TRUTH CENTER + PLAY DIRECTOR + ACTIVITY)
           =================================================================== */}
        <div className="xl:col-span-4 space-y-5 min-w-0">
          {/* 1. Library Truth Center — The Trust Panel */}
          <section
            aria-label="Library Truth Center Summary"
            className="ugl-surface-elevated rounded-2xl p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#087BFF] to-[#22D3EE] flex items-center justify-center shadow-[0_0_20px_rgba(8,123,255,0.45)] shrink-0">
                  <ShieldCheck className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-white tracking-tight">
                      Library Truth Center
                    </h2>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/35">
                      Verified
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Deterministic provenance &amp; disk verification
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-12 gap-4 items-center">
              <div className="col-span-5 flex flex-col items-center justify-center">
                <div className="relative w-28 h-28 flex items-center justify-center">
                  <svg className="w-full h-full -rotate-90" viewBox="0 0 108 108">
                    <defs>
                      <linearGradient id="uglTruthGaugeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#087BFF" />
                        <stop offset="50%" stopColor="#22D3EE" />
                        <stop offset="100%" stopColor="#10B981" />
                      </linearGradient>
                    </defs>
                    <circle
                      cx="54"
                      cy="54"
                      r={radius}
                      fill="transparent"
                      stroke="rgba(148, 163, 184, 0.14)"
                      strokeWidth="9"
                    />
                    <circle
                      cx="54"
                      cy="54"
                      r={radius}
                      fill="transparent"
                      stroke="url(#uglTruthGaugeGrad)"
                      strokeWidth="9"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeDashoffset}
                      className="transition-all duration-700 ease-out"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-2xl font-extrabold text-white tracking-tight">
                      {healthScore}%
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-300">
                      {healthScore >= 85 ? 'Trusted' : healthScore >= 70 ? 'Good' : 'Review'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="col-span-7 space-y-2.5 text-xs">
                <div className="flex items-center justify-between py-1 border-b border-white/[0.06]">
                  <span className="flex items-center gap-2 text-slate-300">
                    <Gamepad2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Canonical Titles</span>
                  </span>
                  <span className="font-bold text-white font-mono">
                    {truthSummary.metrics.totalCanonicalGames}
                  </span>
                </div>

                <div className="flex items-center justify-between py-1 border-b border-white/[0.06]">
                  <span className="flex items-center gap-2 text-slate-300">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                    <span>Review Queue</span>
                  </span>
                  <span
                    className={`font-bold font-mono ${
                      highSeverityIssuesCount > 0 ? 'text-rose-400' : 'text-amber-300'
                    }`}
                  >
                    {unresolvedCount}
                  </span>
                </div>

                <div className="flex items-center justify-between py-1 border-b border-white/[0.06]">
                  <span className="flex items-center gap-2 text-slate-300">
                    <Info className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Store Copies</span>
                  </span>
                  <span className="font-bold text-[#38BDF8] font-mono">
                    {truthSummary.metrics.totalPlatformSources}
                  </span>
                </div>

                <div className="flex items-center justify-between py-1">
                  <span className="flex items-center gap-2 text-slate-300">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{resolvedOrVerifiedLabel}</span>
                  </span>
                  <span className="font-bold text-emerald-400 font-mono">
                    {resolvedOrVerifiedCount}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-3.5 pt-3 border-t border-white/[0.07] flex items-center justify-between">
              <span className="text-[11px] text-slate-400">
                {truthSummary.metrics.verifiedAccountSourcesCount} verified account entitlements
              </span>
              <button
                type="button"
                onClick={onOpenTruthCenter}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#087BFF]/15 hover:bg-[#087BFF]/30 border border-[#38BDF8]/30 text-xs font-semibold text-sky-200 hover:text-white transition cursor-pointer"
              >
                <span>Inspect Queue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </section>

          {/* 2. Play Director — Interactive Discovery Engine Card */}
          <section
            aria-label="Play Director"
            className="relative rounded-2xl overflow-hidden border border-indigo-400/25 p-5 shadow-[0_16px_38px_-10px_rgba(2,8,18,0.88)]"
            style={{
              background:
                'linear-gradient(135deg, #17163B 0%, #0E1F3F 52%, #081526 100%)',
            }}
          >
            <div
              className="absolute -right-8 -top-8 w-48 h-48 rounded-full pointer-events-none opacity-35 blur-2xl"
              style={{
                background: 'radial-gradient(circle, #8B5CF6 0%, #087BFF 60%, transparent 100%)',
              }}
            />

            <div className="relative z-10 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-purple-300" />
                  <h2 className="text-base font-bold text-white tracking-tight">Play Director</h2>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-purple-500/25 text-purple-200 border border-purple-400/35">
                    Curator
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onOpenPlayDirectorView}
                  className="text-[11px] font-semibold text-sky-300 hover:text-white transition cursor-pointer"
                >
                  Kanban Board →
                </button>
              </div>

              <div className="text-xs text-slate-200">
                <p className="font-semibold text-white">Deciding what to launch tonight?</p>
                <p className="text-slate-300 mt-0.5">
                  Filter your mood and let UGL pick an instant recommendation from your real archive.
                </p>
              </div>

              {/* Genre & Criteria Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleGetSuggestion}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full ugl-btn-primary text-white text-xs font-bold cursor-pointer"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>{suggestedGame ? 'Spin Another' : 'Pick a Game for Me'}</span>
                </button>

                <select
                  value={directorGenre}
                  onChange={(e) => setDirectorGenre(e.target.value)}
                  className="bg-[#06111F]/85 border border-white/15 rounded-full px-3 py-2 text-xs text-slate-200 outline-none cursor-pointer"
                  aria-label="Filter Play Director by genre"
                >
                  <option value="all">Genre: Any</option>
                  {topGenres.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              {/* Active Suggestion Reveal Card */}
              {suggestedGame && (
                <div className="ugl-animate-modal p-3.5 rounded-2xl bg-[#06111F]/90 border border-sky-400/35 flex items-center gap-3.5 shadow-xl">
                  <img
                    src={
                      suggestedGame.coverImage ||
                      buildFallbackCoverSvg(
                        suggestedGame.title,
                        suggestedGame.sources[0]?.platformId || 'steam'
                      )
                    }
                    alt={suggestedGame.title}
                    className="w-13 h-18 rounded-xl object-cover shrink-0 border border-white/15"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5">
                      {suggestedGame.sources.slice(0, 2).map((s) => (
                        <PlatformIcon key={s.sourceId} platformId={s.platformId} size="xs" />
                      ))}
                      <span className="text-xs font-bold text-white truncate">
                        {suggestedGame.title}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-300 truncate">
                      {suggestedGame.installationStatus === 'installed'
                        ? 'Installed & Ready on Disk'
                        : `Owned on ${suggestedGame.sources[0]?.platformName || 'Library'}`}{' '}
                      • {(suggestedGame.playtimeMinutes / 60).toFixed(1)}h played
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {(suggestedGame.installationStatus === 'installed' ||
                        suggestedGame.sources[0]?.launchUri) && (
                        <button
                          type="button"
                          onClick={() => {
                            const src =
                              suggestedGame.sources.find(
                                (s) => s.installationStatus === 'installed'
                              ) || suggestedGame.sources[0];
                            if (src) onLaunchSource(src);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold transition cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-slate-950" />
                          <span>Launch</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onInspectGame(suggestedGame.id)}
                        className="px-2.5 py-1 rounded-lg bg-[#087BFF]/25 hover:bg-[#087BFF]/40 border border-[#38BDF8]/35 text-sky-100 text-[11px] font-semibold transition cursor-pointer"
                      >
                        Showcase
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Criteria Toggles */}
              <div className="pt-2.5 border-t border-white/10">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDirectorPreferCurated((p) => !p)}
                    className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-semibold border transition cursor-pointer ${
                      directorPreferCurated
                        ? 'bg-[#087BFF]/30 text-white border-[#38BDF8]/60'
                        : 'bg-[#06111F]/65 text-slate-300 border-white/10 hover:text-white'
                    }`}
                  >
                    <Compass className="w-3 h-3 text-sky-300 shrink-0" />
                    <span className="truncate">Curated</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDirectorPreferUnplayed((p) => !p)}
                    className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-semibold border transition cursor-pointer ${
                      directorPreferUnplayed
                        ? 'bg-[#087BFF]/30 text-white border-[#38BDF8]/60'
                        : 'bg-[#06111F]/65 text-slate-300 border-white/10 hover:text-white'
                    }`}
                  >
                    <Clock className="w-3 h-3 text-sky-300 shrink-0" />
                    <span className="truncate">Unplayed</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDirectorRequireInstalled((p) => !p)}
                    className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-semibold border transition cursor-pointer ${
                      directorRequireInstalled
                        ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50'
                        : 'bg-[#06111F]/65 text-slate-300 border-white/10 hover:text-white'
                    }`}
                  >
                    <Layers className="w-3 h-3 text-sky-300 shrink-0" />
                    <span className="truncate">
                      {directorRequireInstalled ? 'Installed' : 'All Copies'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenPlayDirectorView}
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-semibold bg-[#06111F]/65 text-slate-300 border border-white/10 hover:text-white transition cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3 h-3 text-sky-300 shrink-0" />
                    <span className="truncate">Planner</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* 3. Live Interactive Activity Timeline */}
          <section
            aria-label="Recent Activity"
            className="ugl-surface-elevated rounded-2xl p-5"
          >
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="text-base font-bold text-white tracking-tight">Live Activity Feed</h2>
              <span className="text-[10px] font-mono text-emerald-400 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Auto-Sync Active
              </span>
            </div>

            {activityFeed.length === 0 ? (
              <div className="text-xs text-slate-400 py-4 text-center">
                No recent synchronization or review activity recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {activityFeed.map((act) => {
                  let badgeStyle = 'bg-cyan-500/20 text-cyan-300 border-cyan-400/30';
                  let IconComp = Plus;
                  if (act.iconType === 'check') {
                    badgeStyle = 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30';
                    IconComp = CheckCircle2;
                  } else if (act.iconType === 'shield') {
                    badgeStyle = 'bg-[#087BFF]/20 text-sky-300 border-[#087BFF]/35';
                    IconComp = ShieldCheck;
                  } else if (act.iconType === 'note') {
                    badgeStyle = 'bg-amber-500/20 text-amber-300 border-amber-400/30';
                    IconComp = FileText;
                  }

                  return (
                    <button
                      key={act.id}
                      type="button"
                      onClick={act.onClick}
                      className="w-full py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-left hover:bg-white/[0.03] rounded-lg px-1 -mx-1 transition cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 ${badgeStyle}`}
                        >
                          <IconComp className="w-3.5 h-3.5" />
                        </div>
                        <span className="text-xs text-slate-200 truncate">{act.text}</span>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0 font-mono">
                        {act.timestamp}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
