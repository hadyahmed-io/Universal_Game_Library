import React, { useEffect, useState } from 'react';
import {
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  Copy,
  Edit3,
  ExternalLink,
  Film,
  FolderHeart,
  FolderOpen,
  GitMerge,
  Heart,
  Layers,
  ListTodo,
  Monitor,
  Play,
  Scissors,
  ShieldCheck,
  Star,
  Terminal,
  X,
} from 'lucide-react';
import {
  AppSettings,
  BacklogPriority,
  BacklogStatus,
  GameCollection,
  GameEntry,
  GameSource,
  GameTrailerMetadata,
} from '../types/models';
import {
  buildFallbackCoverSvg,
  CloudBadge,
  InstallationBadge,
  OwnershipBadge,
  PlatformIcon,
  PlatformPill,
} from './PlatformBadge';
import {
  extractYouTubeVideoId,
  getImmediateGameTrailer,
  resolveGameTrailer,
} from '../services/trailerService';

interface GameDetailModalProps {
  game: GameEntry;
  allGames: GameEntry[];
  collections: GameCollection[];
  settings: AppSettings;
  onClose: () => void;
  onSelectGame?: (gameId: string) => void;
  onLaunchSource: (source: GameSource) => void;
  onOpenExternal: (target: string) => void;
  onUpdateGame: (
    gameId: string,
    updates: {
      isFavorite?: boolean;
      backlogStatus?: BacklogStatus;
      backlogPriority?: BacklogPriority;
      personalRating?: number;
      personalNotes?: string;
      collectionIds?: string[];
      customTitle?: string;
      customDeveloper?: string;
      customPublisher?: string;
      customDescription?: string;
      customCoverImage?: string;
      customGenres?: string[];
    }
  ) => void;
  onMergeGames: (primaryId: string, secondaryId: string) => void;
  onSplitSource: (gameId: string, sourceId: string) => void;
}

export const GameDetailModal: React.FC<GameDetailModalProps> = ({
  game,
  allGames,
  collections,
  settings,
  onClose,
  onSelectGame,
  onLaunchSource,
  onOpenExternal,
  onUpdateGame,
  onMergeGames,
  onSplitSource,
}) => {
  const [activeTab, setActiveTab] = useState<
    'copies' | 'achievements' | 'backlog' | 'metadata'
  >('copies');

  const [editTitle, setEditTitle] = useState(game.title);
  const [editDev, setEditDev] = useState(game.developer || '');
  const [editPub, setEditPub] = useState(game.publisher || '');
  const [editDesc, setEditDesc] = useState(game.description || '');
  const [editCover, setEditCover] = useState(game.coverImage || '');
  const [editGenres, setEditGenres] = useState(game.genres.join(', '));
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [mergeSearchQuery, setMergeSearchQuery] = useState('');
  const [notesDraft, setNotesDraft] = useState(game.personalNotes || '');
  const [savedNotice, setSavedNotice] = useState('');
  const [copiedSourceId, setCopiedSourceId] = useState<string | null>(null);

  // Inline Trailer Preview State
  const [trailerMeta, setTrailerMeta] = useState<GameTrailerMetadata | null>(() =>
    getImmediateGameTrailer(game)
  );
  const [showInlineTrailer, setShowInlineTrailer] = useState(false);

  const currentIndex = allGames.findIndex((g) => g.id === game.id);
  const prevGame = currentIndex > 0 ? allGames[currentIndex - 1] : null;
  const nextGame =
    currentIndex >= 0 && currentIndex < allGames.length - 1
      ? allGames[currentIndex + 1]
      : null;

  // Sync local form state & resolve trailer when switching games inside the modal
  useEffect(() => {
    setEditTitle(game.title);
    setEditDev(game.developer || '');
    setEditPub(game.publisher || '');
    setEditDesc(game.description || '');
    setEditCover(game.coverImage || '');
    setEditGenres(game.genres.join(', '));
    setNotesDraft(game.personalNotes || '');
    setMergeTargetId('');
    setShowInlineTrailer(false);

    const immediate = getImmediateGameTrailer(game);
    setTrailerMeta(immediate && immediate.verificationStatus !== 'unavailable' ? immediate : null);

    let cancelled = false;
    resolveGameTrailer(game, Boolean(settings.offlineMode)).then((res) => {
      if (cancelled) return;
      if (res && res.verificationStatus !== 'unavailable' && res.videoUrl) {
        setTrailerMeta(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [game, settings.offlineMode]);

  // Keyboard Escape to close + Left/Right arrows to navigate games
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      const isEditingField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (e.key === 'Escape') {
        onClose();
      } else if (!isEditingField && e.key === 'ArrowLeft' && prevGame && onSelectGame) {
        e.preventDefault();
        onSelectGame(prevGame.id);
      } else if (!isEditingField && e.key === 'ArrowRight' && nextGame && onSelectGame) {
        e.preventDefault();
        onSelectGame(nextGame.id);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, prevGame, nextGame, onSelectGame]);

  const primaryPlatform = game.sources[0]?.platformId || 'steam';
  const fallbackCover = buildFallbackCoverSvg(game.title, primaryPlatform);

  const installedSource =
    game.sources.find((s) => s.installationStatus === 'installed') || null;
  const primaryLaunchableUriSource =
    game.sources.find((s) => Boolean(s.launchUri)) || game.sources[0] || null;
  const primaryStoreSource =
    game.sources.find((s) => Boolean(s.storePageUrl)) || game.sources[0] || null;
  const primaryCloudStream =
    game.cloudAvailability.find((c) => Boolean(c.launchUrl)) || null;

  const allAchievements = game.sources.flatMap((s) => s.achievementsList || []);
  const totalAchUnlocked = game.sources.reduce(
    (sum, s) => sum + (s.achievementsUnlocked ?? 0),
    0
  );
  const totalAchCount = game.sources.reduce((sum, s) => sum + (s.achievementsTotal ?? 0), 0);

  const maskAccount = (acc?: string) => {
    if (!acc) return 'Unknown Account';
    if (!settings.privacyHideAccountIds) return acc;
    if (acc.length <= 6) return '•••';
    return `${acc.slice(0, 3)}••••${acc.slice(-3)}`;
  };

  const formatPlaytime = (mins: number) => {
    if (!mins || mins <= 0) return 'Unplayed';
    if (mins < 60) return `${mins}m`;
    return `${(mins / 60).toFixed(1)} hrs`;
  };

  const handleCopyPath = async (sourceId: string, pathText: string) => {
    try {
      await navigator.clipboard?.writeText(pathText);
      setCopiedSourceId(sourceId);
      setTimeout(() => setCopiedSourceId(null), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSaveMetadata = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateGame(game.id, {
      customTitle: editTitle.trim() || game.title,
      customDeveloper: editDev.trim() || undefined,
      customPublisher: editPub.trim() || undefined,
      customDescription: editDesc.trim() || undefined,
      customCoverImage: editCover.trim() || undefined,
      customGenres: editGenres
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean),
    });
    setSavedNotice('Metadata updated and persisted to local SQLite database.');
    setTimeout(() => setSavedNotice(''), 2800);
  };

  const toggleCollection = (colId: string) => {
    const exists = game.collectionIds.includes(colId);
    const next = exists
      ? game.collectionIds.filter((c) => c !== colId)
      : [...game.collectionIds, colId];
    onUpdateGame(game.id, { collectionIds: next });
  };

  const otherGames = allGames
    .filter((g) => g.id !== game.id)
    .filter((g) =>
      mergeSearchQuery.trim()
        ? g.title.toLowerCase().includes(mergeSearchQuery.toLowerCase())
        : true
    );

  const youtubeTrailerId =
    trailerMeta?.sourceType === 'youtube_embed'
      ? extractYouTubeVideoId(trailerMeta.videoUrl)
      : null;

  const directVideoUrl =
    trailerMeta && trailerMeta.sourceType !== 'youtube_embed'
      ? trailerMeta.fallbackMp4Url || trailerMeta.fallbackWebmUrl || (!trailerMeta.videoUrl.includes('.m3u8') ? trailerMeta.videoUrl : '')
      : '';

  const canWatchInlineTrailer = Boolean(youtubeTrailerId || directVideoUrl);

  const backlogStatusOptions: Array<{
    value: BacklogStatus;
    label: string;
    desc: string;
    activeCls: string;
  }> = [
    {
      value: 'none',
      label: 'Unassigned',
      desc: 'Not in active planner',
      activeCls: 'border-slate-400/50 bg-slate-800/70 text-white',
    },
    {
      value: 'want_to_play',
      label: 'Up Next / Queue',
      desc: 'Queued to play soon',
      activeCls: 'border-sky-400/60 bg-sky-500/20 text-sky-200',
    },
    {
      value: 'playing',
      label: 'Currently Playing',
      desc: 'In active rotation',
      activeCls: 'border-[#38BDF8]/70 bg-[#087BFF]/25 text-white',
    },
    {
      value: 'on_hold',
      label: 'On Hold',
      desc: 'Paused temporarily',
      activeCls: 'border-amber-400/60 bg-amber-500/15 text-amber-200',
    },
    {
      value: 'completed',
      label: 'Completed',
      desc: 'Finished main experience',
      activeCls: 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200',
    },
    {
      value: 'abandoned',
      label: 'Retired / Dropped',
      desc: 'No longer playing',
      activeCls: 'border-rose-400/60 bg-rose-500/15 text-rose-200',
    },
  ];

  const bannerArt =
    game.backgroundImage ||
    trailerMeta?.heroBackgroundUrl ||
    game.trailer?.heroBackgroundUrl ||
    game.coverImage;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020710]/85 backdrop-blur-md p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ugl-animate-modal relative w-full max-w-6xl bg-[#071322] border border-sky-400/25 rounded-2xl shadow-[0_32px_90px_-12px_rgba(0,0,0,0.96),0_0_45px_-12px_rgba(8,123,255,0.3)] overflow-hidden my-auto max-h-[92vh] flex flex-col"
      >
        {/* Top Atmospheric Showcase Banner */}
        <div className="relative min-h-[275px] sm:min-h-[300px] bg-[#050E1A] shrink-0 overflow-hidden flex flex-col justify-between">
          {/* Background Artwork or Inline Trailer Layer */}
          <div className="absolute inset-0 overflow-hidden">
            {showInlineTrailer && youtubeTrailerId ? (
              <iframe
                title={`${game.title} Trailer`}
                src={`https://www.youtube-nocookie.com/embed/${youtubeTrailerId}?autoplay=1&rel=0&modestbranding=1`}
                allow="autoplay; encrypted-media; fullscreen"
                className="w-full h-full object-cover"
              />
            ) : showInlineTrailer && directVideoUrl ? (
              <video
                src={directVideoUrl}
                controls
                autoPlay
                playsInline
                className="w-full h-full object-cover bg-black"
              />
            ) : bannerArt ? (
              <>
                <img
                  src={bannerArt}
                  alt={game.title}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = fallbackCover;
                  }}
                  className="w-full h-full object-cover opacity-45 scale-105 pointer-events-none"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#071322] via-[#071322]/72 to-[#050E1A]/40 pointer-events-none" />
                <div className="absolute inset-0 bg-gradient-to-r from-[#071322] via-[#071322]/45 to-[#071322]/80 pointer-events-none" />
              </>
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#0E2647] via-[#071322] to-[#1B1845] pointer-events-none" />
            )}
          </div>

          {/* Top Navigation Bar Inside Hero */}
          <div className="relative z-10 flex items-center justify-between px-6 pt-4">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-widest text-sky-300/90">
                Canonical Archive Record
              </span>
              <span className="text-slate-600">•</span>
              <code className="text-[11px] text-sky-200 font-mono bg-[#050E1A]/80 px-2 py-0.5 rounded border border-sky-400/20 backdrop-blur-md">
                {game.canonicalGameId}
              </code>
            </div>

            <div className="flex items-center gap-2">
              {canWatchInlineTrailer && (
                <button
                  type="button"
                  onClick={() => setShowInlineTrailer((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border backdrop-blur-md transition cursor-pointer ${
                    showInlineTrailer
                      ? 'bg-[#087BFF] text-white border-sky-300/50 shadow-lg'
                      : 'bg-[#050E1A]/75 hover:bg-[#0D1D31] text-sky-200 border-sky-400/25'
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>{showInlineTrailer ? 'Exit Trailer' : 'Watch Trailer'}</span>
                </button>
              )}

              {onSelectGame && (
                <div className="inline-flex items-center rounded-lg bg-[#050E1A]/80 border border-white/15 p-0.5 backdrop-blur-md">
                  <button
                    disabled={!prevGame}
                    onClick={() => prevGame && onSelectGame(prevGame.id)}
                    className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer"
                    title={prevGame ? `Previous (←): ${prevGame.title}` : 'First game in list'}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="px-2 text-[11px] text-slate-300 font-mono">
                    {currentIndex + 1} / {allGames.length}
                  </span>
                  <button
                    disabled={!nextGame}
                    onClick={() => nextGame && onSelectGame(nextGame.id)}
                    className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer"
                    title={nextGame ? `Next (→): ${nextGame.title}` : 'Last game in list'}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              <button
                onClick={onClose}
                className="p-2 rounded-lg bg-[#050E1A]/80 hover:bg-rose-500/80 text-slate-300 hover:text-white border border-white/15 transition cursor-pointer"
                title="Close (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Main Hero Content Row (hidden when watching full inline video so video isn't covered) */}
          {!showInlineTrailer && (
            <div className="relative z-10 px-6 pb-6 pt-4 flex flex-col sm:flex-row items-start sm:items-end gap-6">
              {/* Framed 2:3 Cover Art */}
              <div className="relative group shrink-0">
                <img
                  src={game.coverImage || fallbackCover}
                  alt={game.title}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = fallbackCover;
                  }}
                  className="w-32 h-48 sm:w-36 sm:h-52 object-cover rounded-xl shadow-[0_22px_45px_rgba(0,0,0,0.9)] ring-1 ring-sky-300/25 bg-[#050E1A]"
                />
                {game.sources.length > 1 && (
                  <span className="absolute -top-2 -right-2 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#087BFF] text-white shadow-lg border border-sky-300/40">
                    {game.sources.length} Stores
                  </span>
                )}
              </div>

              {/* Editorial Typography & Smart Primary Action Bar */}
              <div className="flex-1 min-w-0 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {game.sources.map((s) => (
                    <PlatformPill key={s.sourceId} platformId={s.platformId} size="sm" />
                  ))}
                  <OwnershipBadge status={game.ownershipStatus} />
                  <InstallationBadge status={game.installationStatus} />
                  {game.releaseType !== 'base_game' && (
                    <span className="px-2 py-0.5 text-[10px] uppercase tracking-wider font-bold rounded-md bg-violet-500/20 text-violet-200 border border-violet-400/35">
                      {game.releaseType.replace('_', ' ')}
                    </span>
                  )}
                  {game.cloudAvailability.map((ca) => (
                    <CloudBadge key={ca.serviceId} serviceId={ca.serviceId} status={ca.status} />
                  ))}
                </div>

                <div>
                  <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white leading-tight drop-shadow">
                    {game.title}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold text-slate-100">
                      {game.developer || game.sources[0]?.platformName || 'Independent Studio'}
                    </span>
                    {game.publisher && game.publisher !== game.developer && (
                      <>
                        <span className="text-slate-500">•</span>
                        <span className="text-slate-300">Published by {game.publisher}</span>
                      </>
                    )}
                    {game.releaseYear && (
                      <>
                        <span className="text-slate-500">•</span>
                        <span className="text-slate-300 font-mono">{game.releaseYear}</span>
                      </>
                    )}
                  </p>
                </div>

                {/* Telemetry & Interactive Star Rating Strip */}
                <div className="flex flex-wrap items-center gap-5 pt-1 text-xs">
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span className="text-slate-400">Playtime:</span>
                    <strong className="text-white font-semibold">
                      {formatPlaytime(game.playtimeMinutes)}
                    </strong>
                  </div>
                  <div className="flex items-center gap-2">
                    <Layers className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-slate-400">Copies:</span>
                    <strong className="text-white font-semibold">{game.sources.length}</strong>
                  </div>
                  {game.supportedOs?.length > 0 && (
                    <div className="flex items-center gap-2">
                      <Monitor className="w-3.5 h-3.5 text-sky-400" />
                      <strong className="text-slate-200 font-medium">
                        {game.supportedOs.join(', ')}
                      </strong>
                    </div>
                  )}

                  {/* Quick 5-Star / 10-Point Interactive Rating */}
                  <div className="flex items-center gap-1 bg-[#050E1A]/75 px-2.5 py-1 rounded-full border border-white/10">
                    {[2, 4, 6, 8, 10].map((val) => {
                      const active = (game.personalRating || 0) >= val;
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() =>
                            onUpdateGame(game.id, {
                              personalRating: game.personalRating === val ? undefined : val,
                            })
                          }
                          title={`Rate ${val}/10`}
                          className="p-0.5 transition hover:scale-110 cursor-pointer"
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              active
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-slate-500 hover:text-amber-300'
                            }`}
                          />
                        </button>
                      );
                    })}
                    <span className="text-[11px] font-mono text-amber-200 ml-1">
                      {game.personalRating ? `${game.personalRating}/10` : 'Rate'}
                    </span>
                  </div>
                </div>

                {/* Intelligent Primary Action Bar */}
                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  {installedSource ? (
                    <button
                      onClick={() => onLaunchSource(installedSource)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 text-xs font-extrabold tracking-wide shadow-[0_8px_24px_-4px_rgba(16,185,129,0.55)] transition cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-slate-950" />
                      Play Now ({installedSource.platformName})
                    </button>
                  ) : primaryLaunchableUriSource?.launchUri ? (
                    <button
                      onClick={() => onLaunchSource(primaryLaunchableUriSource)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl ugl-btn-primary text-white text-xs font-bold transition cursor-pointer"
                    >
                      <Terminal className="w-4 h-4" />
                      Open in {primaryLaunchableUriSource.platformName}
                    </button>
                  ) : primaryStoreSource?.storePageUrl ? (
                    <button
                      onClick={() => onOpenExternal(primaryStoreSource.storePageUrl!)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl ugl-btn-primary text-white text-xs font-bold transition cursor-pointer"
                    >
                      <ExternalLink className="w-4 h-4" />
                      View on {primaryStoreSource.platformName} Store
                    </button>
                  ) : null}

                  {primaryCloudStream?.launchUrl && (
                    <button
                      onClick={() => onOpenExternal(primaryCloudStream.launchUrl!)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-400/35 text-xs font-semibold transition cursor-pointer"
                    >
                      <Cloud className="w-4 h-4 text-cyan-300" />
                      Stream on {primaryCloudStream.serviceName}
                    </button>
                  )}

                  {installedSource?.installPath && (
                    <button
                      onClick={() => onOpenExternal(installedSource.installPath!)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#0D1D31]/80 hover:bg-[#142B47] text-slate-200 border border-white/15 text-xs font-semibold transition cursor-pointer"
                      title={installedSource.installPath}
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                      Browse Files
                    </button>
                  )}

                  <button
                    onClick={() => onUpdateGame(game.id, { isFavorite: !game.isFavorite })}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                      game.isFavorite
                        ? 'bg-rose-500/20 text-rose-200 border-rose-400/40'
                        : 'bg-[#0D1D31]/75 text-slate-200 border-white/15 hover:bg-[#142B47] hover:text-white'
                    }`}
                  >
                    <Heart
                      className={`w-3.5 h-3.5 ${
                        game.isFavorite ? 'fill-rose-400 text-rose-400' : ''
                      }`}
                    />
                    {game.isFavorite ? 'Favorited' : 'Favorite'}
                  </button>

                  <select
                    value={game.backlogStatus}
                    onChange={(e) =>
                      onUpdateGame(game.id, {
                        backlogStatus: e.target.value as BacklogStatus,
                      })
                    }
                    className="bg-[#0D1D31]/85 hover:bg-[#142B47] border border-sky-400/25 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-100 outline-none cursor-pointer"
                  >
                    <option value="none" className="bg-[#071322]">
                      Planner: Unassigned
                    </option>
                    <option value="want_to_play" className="bg-[#071322]">
                      Planner: Want to Play
                    </option>
                    <option value="playing" className="bg-[#071322]">
                      Planner: Playing Now
                    </option>
                    <option value="on_hold" className="bg-[#071322]">
                      Planner: On Hold
                    </option>
                    <option value="completed" className="bg-[#071322]">
                      Planner: Completed
                    </option>
                    <option value="abandoned" className="bg-[#071322]">
                      Planner: Retired
                    </option>
                  </select>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Section Tabs Bar */}
        <div className="flex items-center gap-1 px-6 border-b border-sky-400/15 bg-[#081526] shrink-0 overflow-x-auto">
          {[
            {
              id: 'copies' as const,
              label: `Storefront Editions & Overview (${game.sources.length})`,
              icon: Layers,
            },
            {
              id: 'backlog' as const,
              label: 'Backlog Planner & Collections',
              icon: ListTodo,
            },
            {
              id: 'achievements' as const,
              label: `Achievements ${
                totalAchCount > 0 ? `(${totalAchUnlocked}/${totalAchCount})` : ''
              }`,
              icon: Award,
            },
            {
              id: 'metadata' as const,
              label: 'Curation & Duplicate Merger',
              icon: Edit3,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-[#38BDF8] text-white bg-[#087BFF]/10'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#38BDF8]' : ''}`} />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Content Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 bg-[#06111F]">
          {savedNotice && (
            <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-xs font-semibold">
              <Check className="w-4 h-4 text-emerald-400" />
              {savedNotice}
            </div>
          )}

          {activeTab === 'copies' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left 5 Cols: Editorial Synopsis, Genres & Cloud Matrix */}
              <div className="lg:col-span-5 space-y-5">
                <div className="ugl-surface-elevated rounded-2xl p-5 space-y-3">
                  <h3 className="text-[11px] font-bold uppercase tracking-widest text-sky-300/80">
                    Editorial Synopsis
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-200/95 leading-relaxed whitespace-pre-line">
                    {game.description ||
                      `${game.title} is cataloged in your Universal Game Library across ${game.sources
                        .map((s) => s.platformName)
                        .join(', ')}.`}
                  </p>
                  {game.genres.length > 0 && (
                    <div className="pt-2 border-t border-white/[0.06]">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                        Classified Genres
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {game.genres.map((g) => (
                          <span
                            key={g}
                            className="px-2.5 py-0.5 text-[11px] font-medium rounded-md bg-[#087BFF]/15 text-sky-200 border border-sky-400/20"
                          >
                            {g}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Cloud Streaming Matrix */}
                <div className="ugl-surface-elevated rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[11px] font-bold uppercase tracking-widest text-sky-300/80 flex items-center gap-1.5">
                      <Cloud className="w-3.5 h-3.5 text-cyan-400" />
                      Cloud Gaming Compatibility
                    </h3>
                    <span className="text-[10px] text-slate-400">Independent of ownership</span>
                  </div>

                  {game.cloudAvailability && game.cloudAvailability.length > 0 ? (
                    <div className="space-y-2.5">
                      {game.cloudAvailability.map((ca) => (
                        <div
                          key={ca.serviceId}
                          className="flex items-center justify-between p-3 rounded-xl bg-[#050E1A]/80 border border-white/10"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <CloudBadge serviceId={ca.serviceId} status={ca.status} />
                              <span className="text-xs font-semibold text-white">
                                {ca.status === 'account_entitled'
                                  ? 'Account Cloud Entitlement'
                                  : 'Supported Cloud Catalog'}
                              </span>
                            </div>
                            {ca.notes && (
                              <p className="text-[11px] text-slate-400">{ca.notes}</p>
                            )}
                          </div>
                          {ca.launchUrl && (
                            <button
                              onClick={() => onOpenExternal(ca.launchUrl!)}
                              className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-400/30 text-xs font-semibold transition cursor-pointer"
                            >
                              Launch Cloud
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 leading-relaxed">
                      No cloud streaming entitlements or catalog matches recorded across GeForce
                      NOW, Amazon Luna, Xbox Cloud Gaming, or Boosteroid.
                    </p>
                  )}
                </div>
              </div>

              {/* Right 7 Cols: Storefront Editions Breakdown */}
              <div className="lg:col-span-7 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#38BDF8]" />
                    Verified Storefront Copies ({game.sources.length})
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Independent ownership &amp; install provenance
                  </span>
                </div>

                <div className="space-y-3">
                  {game.sources.map((src) => {
                    const isInstalled = src.installationStatus === 'installed';
                    return (
                      <div
                        key={src.sourceId}
                        className="ugl-surface-elevated rounded-2xl p-4 space-y-3.5 transition hover:border-sky-400/35"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <PlatformIcon platformId={src.platformId} size="sm" />
                            <span className="text-sm font-bold text-white">
                              {src.platformName}
                            </span>
                            <OwnershipBadge status={src.ownershipStatus} />
                            <InstallationBadge status={src.installationStatus} />
                            {src.originalRedeemedFrom && (
                              <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-cyan-500/15 text-cyan-200 border border-cyan-400/30">
                                Claimed via Prime Gaming
                              </span>
                            )}
                          </div>

                          <span className="text-[11px] font-mono text-slate-300 bg-[#050E1A]/80 px-2 py-0.5 rounded border border-white/10">
                            ID: {src.platformGameId}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs bg-[#050E1A]/75 p-3 rounded-xl border border-white/[0.07]">
                          <div>
                            <span className="text-slate-400 block text-[10px] uppercase tracking-wider">
                              Linked Account
                            </span>
                            <span className="text-slate-100 font-medium">
                              {maskAccount(src.accountDisplayName || src.accountId)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 block text-[10px] uppercase tracking-wider">
                              Recorded Playtime
                            </span>
                            <span className="text-slate-100 font-medium">
                              {formatPlaytime(src.playtimeMinutes || 0)}
                            </span>
                          </div>
                          <div className="sm:col-span-2">
                            <span className="text-slate-400 block text-[10px] uppercase tracking-wider">
                              Ownership Provenance
                            </span>
                            <span className="text-slate-200">{src.ownershipEvidence}</span>
                          </div>
                          {src.installPath && (
                            <div className="sm:col-span-2 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <span className="text-slate-400 block text-[10px] uppercase tracking-wider">
                                  Local Installation Directory
                                </span>
                                <code className="text-sky-300 text-[11px] break-all">
                                  {src.installPath}
                                </code>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleCopyPath(src.sourceId, src.installPath!)}
                                className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-slate-300 hover:text-white shrink-0 transition cursor-pointer"
                                title="Copy folder path"
                              >
                                {copiedSourceId === src.sourceId ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                          {src.subscriptionInfo && (
                            <div className="sm:col-span-2 text-amber-300">
                              <strong>Subscription Plan:</strong> {src.subscriptionInfo.planName} (
                              {src.subscriptionInfo.status})
                            </div>
                          )}
                        </div>

                        {/* Per-Copy Action Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {isInstalled ? (
                              <button
                                onClick={() => onLaunchSource(src)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold shadow transition cursor-pointer"
                              >
                                <Play className="w-3.5 h-3.5 fill-slate-950" />
                                Launch {src.platformName} Copy
                              </button>
                            ) : src.launchUri ? (
                              <button
                                onClick={() => onLaunchSource(src)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#087BFF]/25 hover:bg-[#087BFF]/40 text-sky-200 border border-[#38BDF8]/35 text-xs font-semibold transition cursor-pointer"
                              >
                                <Terminal className="w-3.5 h-3.5 text-sky-300" />
                                Install in {src.platformName}
                              </button>
                            ) : null}

                            {src.installPath && (
                              <button
                                onClick={() => onOpenExternal(src.installPath!)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/10 text-xs font-medium transition cursor-pointer"
                              >
                                <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                                Open Folder
                              </button>
                            )}

                            {src.storePageUrl && (
                              <button
                                onClick={() => onOpenExternal(src.storePageUrl!)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/10 text-xs font-medium transition cursor-pointer"
                              >
                                <ExternalLink className="w-3.5 h-3.5 text-sky-400" />
                                Store Page
                              </button>
                            )}
                          </div>

                          {game.sources.length > 1 && (
                            <button
                              onClick={() => {
                                onSplitSource(game.id, src.sourceId);
                                onClose();
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs font-medium transition cursor-pointer"
                              title="Separate this storefront copy into its own standalone game card"
                            >
                              <Scissors className="w-3.5 h-3.5" />
                              Split Copy
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'backlog' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-5">
                <div className="ugl-surface-elevated rounded-2xl p-5 space-y-4">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Play Status &amp; Completion Stage
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Choose where this title sits in your personal gaming rotation.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {backlogStatusOptions.map((opt) => {
                      const active = game.backlogStatus === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            onUpdateGame(game.id, { backlogStatus: opt.value })
                          }
                          className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                            active
                              ? opt.activeCls
                              : 'bg-[#050E1A]/75 border-white/10 text-slate-300 hover:border-sky-400/35'
                          }`}
                        >
                          <div className="text-xs font-bold">{opt.label}</div>
                          <div className="text-[10px] opacity-75 mt-0.5">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.06]">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-2">
                        Queue Priority
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: 'none', label: 'None' },
                            { id: 'low', label: 'Low' },
                            { id: 'medium', label: 'Medium' },
                            { id: 'high', label: 'High' },
                            { id: 'critical', label: 'Play Next ★' },
                          ] as Array<{ id: BacklogPriority; label: string }>
                        ).map((p) => {
                          const active = game.backlogPriority === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() =>
                                onUpdateGame(game.id, { backlogPriority: p.id })
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                                active
                                  ? 'bg-[#087BFF] text-white border-sky-300/60 shadow'
                                  : 'bg-[#050E1A] text-slate-400 border-white/10 hover:text-white'
                              }`}
                            >
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-2">
                        Personal Rating ({game.personalRating ? `${game.personalRating}/10` : 'Unrated'})
                      </label>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => {
                          const active = (game.personalRating || 0) >= num;
                          return (
                            <button
                              key={num}
                              type="button"
                              onClick={() =>
                                onUpdateGame(game.id, {
                                  personalRating:
                                    game.personalRating === num ? undefined : num,
                                })
                              }
                              className={`w-6 h-7 rounded text-[11px] font-bold border transition cursor-pointer ${
                                active
                                  ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                                  : 'bg-[#050E1A] border-white/10 text-slate-400 hover:text-slate-100'
                              }`}
                            >
                              {num}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-white/[0.06]">
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Personal Curator Notes &amp; Play Journal
                    </label>
                    <textarea
                      rows={3}
                      value={notesDraft}
                      onChange={(e) => setNotesDraft(e.target.value)}
                      placeholder="Record your thoughts, character builds, mod loadouts, or next milestone..."
                      className="w-full bg-[#050E1A] border border-white/10 focus:border-[#087BFF] rounded-xl p-3 text-xs text-white outline-none"
                    />
                    <div className="flex justify-end mt-2">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateGame(game.id, { personalNotes: notesDraft });
                          setSavedNotice('Personal journal notes saved.');
                          setTimeout(() => setSavedNotice(''), 2200);
                        }}
                        className="px-4 py-1.5 rounded-lg ugl-btn-primary text-white text-xs font-semibold cursor-pointer"
                      >
                        Save Journal Notes
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5">
                <div className="ugl-surface-elevated rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <FolderHeart className="w-4 h-4 text-[#38BDF8]" />
                      Custom Collections
                    </h3>
                    <span className="text-[11px] text-slate-400">
                      {game.collectionIds.length} assigned
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Organize this title into curated collections without duplicating its archive
                    record.
                  </p>

                  <div className="space-y-2 pt-1">
                    {collections.map((col) => {
                      const checked = game.collectionIds.includes(col.id);
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => toggleCollection(col.id)}
                          className={`w-full flex items-center justify-between p-3.5 rounded-xl border text-left transition cursor-pointer ${
                            checked
                              ? 'bg-[#087BFF]/20 border-[#38BDF8]/50 text-white'
                              : 'bg-[#050E1A]/75 border-white/10 text-slate-300 hover:border-sky-400/30'
                          }`}
                        >
                          <div>
                            <div className="text-xs font-bold">{col.name}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {col.description}
                            </div>
                          </div>
                          <div
                            className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                              checked
                                ? 'bg-[#087BFF] border-sky-300 text-white'
                                : 'border-slate-600 bg-black/40'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'achievements' && (
            <div className="space-y-4">
              {totalAchCount > 0 ? (
                <>
                  <div className="ugl-surface-elevated rounded-2xl p-5">
                    <div className="flex items-center justify-between text-sm mb-2">
                      <span className="font-bold text-white">
                        Achievement Completion: {totalAchUnlocked} of {totalAchCount} Unlocked
                      </span>
                      <span className="text-[#38BDF8] font-extrabold">
                        {Math.round((totalAchUnlocked / totalAchCount) * 100)}%
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-[#050E1A] rounded-full overflow-hidden border border-white/10">
                      <div
                        className="h-full bg-gradient-to-r from-[#087BFF] via-[#22D3EE] to-emerald-400"
                        style={{
                          width: `${Math.min(100, (totalAchUnlocked / totalAchCount) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  {allAchievements.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {allAchievements.map((ach, i) => (
                        <div
                          key={`${ach.id}_${i}`}
                          className={`flex items-start gap-3 p-3.5 rounded-xl border ${
                            ach.unlocked
                              ? 'bg-[#0D1D31]/80 border-sky-400/30'
                              : 'bg-[#050E1A]/70 border-white/[0.06] opacity-75'
                          }`}
                        >
                          <div className="w-10 h-10 rounded-lg bg-white/[0.06] flex items-center justify-center shrink-0">
                            <Award
                              className={`w-5 h-5 ${
                                ach.unlocked ? 'text-amber-400' : 'text-slate-600'
                              }`}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <h4 className="text-xs font-bold text-white truncate">
                                {ach.name}
                              </h4>
                              <span
                                className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                                  ach.unlocked
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {ach.unlocked ? 'Unlocked' : 'Locked'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">
                              {ach.description || 'Platform achievement milestone'}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="ugl-surface-elevated rounded-2xl p-10 text-center max-w-lg mx-auto">
                  <Award className="w-9 h-9 text-slate-500 mx-auto mb-2.5" />
                  <p className="text-sm font-bold text-white">
                    No Cached Achievement Telemetry Yet
                  </p>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Achievement unlock records are imported when exposed by the local launcher
                    cache (such as Steam librarycache or GOG Galaxy UserAchievements) or Web API.
                  </p>
                </div>
              )}
            </div>
          )}

          {activeTab === 'metadata' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <form
                onSubmit={handleSaveMetadata}
                className="ugl-surface-elevated rounded-2xl p-5 space-y-3.5"
              >
                <h3 className="text-sm font-bold text-white">Curate Game Metadata</h3>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Display Title</label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-[#087BFF]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Developer</label>
                    <input
                      type="text"
                      value={editDev}
                      onChange={(e) => setEditDev(e.target.value)}
                      className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-[#087BFF]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Publisher</label>
                    <input
                      type="text"
                      value={editPub}
                      onChange={(e) => setEditPub(e.target.value)}
                      className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-[#087BFF]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Genres (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={editGenres}
                    onChange={(e) => setEditGenres(e.target.value)}
                    className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-[#087BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Cover Artwork URL</label>
                  <input
                    type="text"
                    value={editCover}
                    onChange={(e) => setEditCover(e.target.value)}
                    className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-[#087BFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Description</label>
                  <textarea
                    rows={3}
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    className="w-full bg-[#050E1A] border border-white/10 rounded-xl p-2.5 text-xs text-white outline-none focus:border-[#087BFF]"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl ugl-btn-primary text-white text-xs font-bold cursor-pointer"
                >
                  Save Curated Metadata
                </button>
              </form>

              <div className="ugl-surface-elevated rounded-2xl p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <GitMerge className="w-4 h-4 text-[#38BDF8]" />
                    Cross-Store Identity &amp; Duplicate Merger
                  </h3>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    If another library entry represents the exact same game on a different
                    storefront, merge its sources into <strong className="text-white">{game.title}</strong>.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <input
                    type="text"
                    value={mergeSearchQuery}
                    onChange={(e) => setMergeSearchQuery(e.target.value)}
                    placeholder="Filter library titles to merge..."
                    className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-[#087BFF]"
                  />

                  <select
                    value={mergeTargetId}
                    onChange={(e) => setMergeTargetId(e.target.value)}
                    className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  >
                    <option value="">
                      -- Select game entry ({otherGames.length} matches) --
                    </option>
                    {otherGames.slice(0, 120).map((og) => (
                      <option key={og.id} value={og.id}>
                        {og.title} ({og.sources.map((s) => s.platformName).join(', ')})
                      </option>
                    ))}
                  </select>

                  <button
                    disabled={!mergeTargetId}
                    onClick={() => {
                      if (!mergeTargetId) return;
                      onMergeGames(game.id, mergeTargetId);
                      setMergeTargetId('');
                      setSavedNotice('Merged storefront sources into this canonical entry.');
                      setTimeout(() => setSavedNotice(''), 2500);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl ugl-btn-primary disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                  >
                    <GitMerge className="w-3.5 h-3.5" />
                    Merge Selected Entry Into This Game
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
