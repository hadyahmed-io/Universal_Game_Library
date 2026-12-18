import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  Film,
  Heart,
  Pause,
  Pin,
  Play,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GameEntry, GameSource, GameTrailerMetadata } from '../types/models';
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
  getBestHeroArtworkCandidates,
  getImmediateGameTrailer,
  resolveGameTrailer,
} from '../services/trailerService';

const STAGE_A_ARTWORK_DURATION_MS = 5000;

interface CinematicHeroStageProps {
  game: GameEntry;
  candidates: GameEntry[];
  activeIndex: number;
  isPinned: boolean;
  isHeroVisible: boolean;
  offlineMode: boolean;
  compactDashboard?: boolean;
  onSelectCandidateIndex: (index: number) => void;
  onPrevCandidate: () => void;
  onNextCandidate: () => void;
  onTogglePin: (gameId: string) => void;
  onToggleFavorite: (gameId: string) => void;
  onInspectGame: (gameId: string) => void;
  onLaunchSource: (source: GameSource) => void;
  onOpenExternal: (url: string) => void;
  onHideSpotlight?: () => void;
}

function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]*>/g, '');
}

export const CinematicHeroStage: React.FC<CinematicHeroStageProps> = ({
  game,
  candidates,
  activeIndex,
  isPinned,
  isHeroVisible,
  offlineMode,
  compactDashboard = false,
  onSelectCandidateIndex,
  onPrevCandidate,
  onNextCandidate,
  onTogglePin,
  onToggleFavorite,
  onInspectGame,
  onLaunchSource,
  onOpenExternal,
  onHideSpotlight,
}) => {
  // Trailer metadata state keyed to the current canonicalGameId
  const [trailerMeta, setTrailerMeta] = useState<GameTrailerMetadata | null>(() =>
    getImmediateGameTrailer(game)
  );
  const [artworkCandidateIdx, setArtworkCandidateIdx] = useState(0);
  const [artworkLoaded, setArtworkLoaded] = useState(false);
  const [timerElapsed, setTimerElapsed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [isPlayingVideo, setIsPlayingVideo] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [userPausedTrailer, setUserPausedTrailer] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [isHeroHovered, setIsHeroHovered] = useState(false);
  const [usingFallbackStream, setUsingFallbackStream] = useState(false);
  const [isDocumentVisible, setIsDocumentVisible] = useState(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'visible' : true
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const artworkImgRef = useRef<HTMLImageElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const timerRef = useRef<number | null>(null);
  const sequenceIdRef = useRef<number>(0);

  // Track OS reduced-motion preference and window/tab visibility
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const handleVisibilityChange = () => {
      setIsDocumentVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    let mql: MediaQueryList | null = null;
    const handleMotionChange = (e: MediaQueryListEvent) => {
      setPrefersReducedMotion(e.matches);
    };
    if (typeof window.matchMedia === 'function') {
      mql = window.matchMedia('(prefers-reduced-motion: reduce)');
      mql.addEventListener?.('change', handleMotionChange);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      mql?.removeEventListener?.('change', handleMotionChange);
    };
  }, []);

  // Helper to tear down active video / HLS instance and clear timers
  const cleanupActiveMedia = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (hlsRef.current) {
      try {
        hlsRef.current.destroy();
      } catch {
        // ignore destroy errors
      }
      hlsRef.current = null;
    }
    const vid = videoRef.current;
    if (vid) {
      try {
        vid.pause();
        vid.removeAttribute('src');
        vid.load();
      } catch {
        // ignore media reset errors
      }
    }
  };

  // 1. Whenever the featured game changes (or hero visibility changes), reset the 5-second Stage A -> Stage B sequence
  useEffect(() => {
    sequenceIdRef.current += 1;
    const currentSeq = sequenceIdRef.current;
    const targetCanonicalId = game.canonicalGameId;

    cleanupActiveMedia();

    const immediate = getImmediateGameTrailer(game);
    setTrailerMeta(
      immediate && immediate.verificationStatus !== 'unavailable' ? immediate : null
    );
    setArtworkCandidateIdx(0);
    setArtworkLoaded(false);
    setTimerElapsed(false);
    setVideoReady(false);
    setIsPlayingVideo(false);
    setVideoFailed(false);
    setUserPausedTrailer(false);
    setUsingFallbackStream(false);

    // If the hero is already cached in the DOM and complete, mark artworkLoaded immediately
    requestAnimationFrame(() => {
      if (sequenceIdRef.current !== currentSeq) return;
      if (artworkImgRef.current && artworkImgRef.current.complete && artworkImgRef.current.naturalWidth > 0) {
        setArtworkLoaded(true);
      }
    });

    // Resolve trailer asynchronously if not already cached
    let cancelled = false;
    resolveGameTrailer(game, offlineMode).then((resolved) => {
      if (cancelled || sequenceIdRef.current !== currentSeq) return;
      if (resolved && resolved.canonicalGameId === targetCanonicalId && resolved.verificationStatus !== 'unavailable' && resolved.videoUrl) {
        setTrailerMeta(resolved);
      } else if (!immediate) {
        setTrailerMeta(null);
      }
    });

    return () => {
      cancelled = true;
      cleanupActiveMedia();
    };
  }, [game.id, game.canonicalGameId, offlineMode]);

  // 2. Start the exact 5,000ms timer ONLY after the featured game's artwork is loaded & visible
  useEffect(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (!isHeroVisible || !isDocumentVisible) {
      setTimerElapsed(false);
      setIsPlayingVideo(false);
      const vid = videoRef.current;
      if (vid && !vid.paused) {
        try {
          vid.pause();
        } catch {
          // ignore
        }
      }
      return;
    }

    if (!artworkLoaded) {
      return;
    }

    const activeSeq = sequenceIdRef.current;
    timerRef.current = window.setTimeout(() => {
      if (sequenceIdRef.current === activeSeq) {
        setTimerElapsed(true);
      }
    }, STAGE_A_ARTWORK_DURATION_MS);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [artworkLoaded, isHeroVisible, isDocumentVisible, game.id]);

  // 3. Prepare the video stream (HLS or direct MP4/WebM) for the active game without playing it until timerElapsed === true
  useEffect(() => {
    const currentSeq = sequenceIdRef.current;
    const vid = videoRef.current;

    if (hlsRef.current) {
      try {
        hlsRef.current.destroy();
      } catch {
        // ignore
      }
      hlsRef.current = null;
    }

    if (
      !vid ||
      !isHeroVisible ||
      !isDocumentVisible ||
      !trailerMeta ||
      trailerMeta.canonicalGameId !== game.canonicalGameId ||
      trailerMeta.verificationStatus === 'unavailable' ||
      !trailerMeta.videoUrl ||
      trailerMeta.sourceType === 'youtube_embed' ||
      videoFailed
    ) {
      return;
    }

    setVideoReady(false);
    setIsPlayingVideo(false);

    const streamUrl = usingFallbackStream
      ? trailerMeta.fallbackMp4Url || trailerMeta.fallbackWebmUrl || ''
      : trailerMeta.videoUrl;

    if (!streamUrl) {
      setVideoFailed(true);
      return;
    }

    const isHlsStream =
      !usingFallbackStream &&
      (trailerMeta.sourceType === 'hls_stream' || streamUrl.includes('.m3u8'));

    const handleCanPlay = () => {
      if (sequenceIdRef.current !== currentSeq) return;
      setVideoReady(true);
    };

    const handlePlaying = () => {
      if (sequenceIdRef.current !== currentSeq) return;
      setIsPlayingVideo(true);
    };

    const handleError = () => {
      if (sequenceIdRef.current !== currentSeq) return;
      if (!usingFallbackStream && (trailerMeta.fallbackMp4Url || trailerMeta.fallbackWebmUrl)) {
        setUsingFallbackStream(true);
      } else {
        setVideoFailed(true);
        setIsPlayingVideo(false);
      }
    };

    vid.addEventListener('canplay', handleCanPlay);
    vid.addEventListener('loadeddata', handleCanPlay);
    vid.addEventListener('playing', handlePlaying);
    vid.addEventListener('error', handleError);

    vid.muted = isMuted;
    vid.playsInline = true;
    vid.loop = trailerMeta.loop !== false;

    if (isHlsStream && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 30,
        maxBufferLength: 20,
        startLevel: -1,
      });
      hlsRef.current = hls;

      hls.loadSource(streamUrl);
      hls.attachMedia(vid);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (sequenceIdRef.current !== currentSeq) return;
        setVideoReady(true);
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (sequenceIdRef.current !== currentSeq) return;
        if (data.fatal) {
          if (
            !usingFallbackStream &&
            (trailerMeta.fallbackMp4Url || trailerMeta.fallbackWebmUrl)
          ) {
            try {
              hls.destroy();
            } catch {
              // ignore
            }
            hlsRef.current = null;
            setUsingFallbackStream(true);
          } else {
            try {
              hls.destroy();
            } catch {
              // ignore
            }
            hlsRef.current = null;
            setVideoFailed(true);
            setIsPlayingVideo(false);
          }
        }
      });
    } else {
      vid.src = streamUrl;
      vid.load();
    }

    return () => {
      vid.removeEventListener('canplay', handleCanPlay);
      vid.removeEventListener('loadeddata', handleCanPlay);
      vid.removeEventListener('playing', handlePlaying);
      vid.removeEventListener('error', handleError);
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch {
          // ignore
        }
        hlsRef.current = null;
      }
    };
  }, [
    game.id,
    game.canonicalGameId,
    trailerMeta,
    usingFallbackStream,
    videoFailed,
    isHeroVisible,
    isDocumentVisible,
  ]);

  // 4. Trigger actual video playback ONLY when the 5-second Stage A timer has elapsed AND videoReady === true
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;

    const shouldPlay =
      isHeroVisible &&
      isDocumentVisible &&
      timerElapsed &&
      videoReady &&
      !videoFailed &&
      !userPausedTrailer &&
      !prefersReducedMotion &&
      Boolean(trailerMeta && trailerMeta.canonicalGameId === game.canonicalGameId);

    if (shouldPlay) {
      vid.muted = isMuted;
      const playPromise = vid.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            setIsPlayingVideo(true);
          })
          .catch(() => {
            // If unmuted autoplay was blocked by WebView policy, retry muted
            if (!vid.muted) {
              vid.muted = true;
              setIsMuted(true);
              vid.play().then(() => setIsPlayingVideo(true)).catch(() => {
                setVideoFailed(true);
                setIsPlayingVideo(false);
              });
            } else {
              setVideoFailed(true);
              setIsPlayingVideo(false);
            }
          });
      }
    } else {
      if (!vid.paused) {
        try {
          vid.pause();
        } catch {
          // ignore
        }
      }
      setIsPlayingVideo(false);
    }
  }, [
    timerElapsed,
    videoReady,
    videoFailed,
    userPausedTrailer,
    prefersReducedMotion,
    isHeroVisible,
    isDocumentVisible,
    trailerMeta,
    game.canonicalGameId,
  ]);

  // Sync mute state on the active video element without restarting playback
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isMuted;
    }
  }, [isMuted]);

  // Compute ordered hero artwork candidates (16:9 widescreen prioritized)
  const artworkCandidates = useMemo(
    () => getBestHeroArtworkCandidates(game, trailerMeta),
    [game, trailerMeta]
  );

  const fallbackSvg = useMemo(
    () => buildFallbackCoverSvg(game.title, game.sources[0]?.platformId || 'steam'),
    [game.title, game.sources]
  );

  const activeArtworkSrc =
    artworkCandidateIdx < artworkCandidates.length
      ? artworkCandidates[artworkCandidateIdx]
      : fallbackSvg;

  const youtubeVideoId =
    trailerMeta?.sourceType === 'youtube_embed'
      ? extractYouTubeVideoId(trailerMeta.videoUrl)
      : null;

  const isYoutubePlaying =
    Boolean(youtubeVideoId) &&
    timerElapsed &&
    !videoFailed &&
    !userPausedTrailer &&
    !prefersReducedMotion &&
    isHeroVisible &&
    isDocumentVisible;

  const showVideoLayer = (isPlayingVideo || isYoutubePlaying) && !videoFailed;

  // Resolve primary action & metadata display
  const installedSource =
    game.sources.find((s) => s.installationStatus === 'installed') || null;
  const primarySource = installedSource || game.sources[0];
  const storeSource = game.sources.find((s) => Boolean(s.storePageUrl)) || null;

  const displayDeveloper =
    game.developer || trailerMeta?.developer || primarySource?.platformName || 'PC Studio';
  const displayPublisher = game.publisher || trailerMeta?.publisher;
  const displayGenres =
    game.genres && game.genres.length > 0
      ? game.genres
      : trailerMeta?.genres && trailerMeta.genres.length > 0
        ? trailerMeta.genres
        : [];
  const rawDescription =
    game.description ||
    trailerMeta?.shortDescription ||
    `Verified in your ${game.sources.map((s) => s.platformName).join(' & ')} collection.`;
  const cleanDescription = useMemo(() => decodeHtmlEntities(rawDescription), [rawDescription]);

  const hasPlayableTrailer =
    Boolean(trailerMeta && trailerMeta.videoUrl && trailerMeta.verificationStatus !== 'unavailable') &&
    !videoFailed;

  // Gentle auto-advance when idle, unpinned, not hovered, and not actively playing trailer video
  useEffect(() => {
    if (
      isPinned ||
      isHeroHovered ||
      showVideoLayer ||
      !isHeroVisible ||
      !isDocumentVisible ||
      prefersReducedMotion ||
      candidates.length <= 1
    ) {
      return;
    }
    const autoId = window.setTimeout(() => {
      onNextCandidate();
    }, 11500);
    return () => window.clearTimeout(autoId);
  }, [
    activeIndex,
    isPinned,
    isHeroHovered,
    showVideoLayer,
    isHeroVisible,
    isDocumentVisible,
    prefersReducedMotion,
    candidates.length,
    onNextCandidate,
  ]);

  return (
    <section
      aria-label="Featured Game Hero Stage"
      className={compactDashboard ? 'select-none' : 'px-6 pt-5 pb-2 select-none'}
    >
      <div
        onMouseEnter={() => setIsHeroHovered(true)}
        onMouseLeave={() => setIsHeroHovered(false)}
        className={`relative w-full ${
          compactDashboard
            ? 'min-h-[320px] h-[36vh] max-h-[375px] rounded-2xl'
            : 'min-h-[370px] h-[42vh] max-h-[450px] rounded-2xl'
        } overflow-hidden border border-sky-400/20 bg-[#050E1A] shadow-[0_24px_60px_-12px_rgba(2,8,18,0.95),0_0_40px_-14px_rgba(8,123,255,0.22)] group/hero`}
      >
        {/* =====================================================================
            BACKGROUND MEDIA STAGE (STAGE A ARTWORK -> STAGE B TRAILER VIDEO)
           ===================================================================== */}
        <div className="absolute inset-0 overflow-hidden bg-[#06111F]">
          {/* Ambient Blurred Color Glow Underneath */}
          <img
            src={activeArtworkSrc}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover opacity-30 blur-2xl scale-110 pointer-events-none"
          />

          {/* Stage A: High-Resolution Widescreen Hero Artwork (Immediate Display) */}
          <img
            ref={artworkImgRef}
            key={`${game.id}-${activeArtworkSrc}`}
            src={activeArtworkSrc}
            alt={game.title}
            onLoad={() => setArtworkLoaded(true)}
            onError={() => {
              if (artworkCandidateIdx + 1 < artworkCandidates.length) {
                setArtworkCandidateIdx((prev) => prev + 1);
              } else {
                setArtworkLoaded(true);
              }
            }}
            className={`absolute inset-0 w-full h-full object-cover object-center transition-all duration-[900ms] ease-out pointer-events-none ${
              showVideoLayer
                ? 'opacity-0 scale-[1.03]'
                : 'opacity-100 scale-[1.01] group-hover/hero:scale-[1.02]'
            }`}
          />

          {/* Stage B (Option 1): Native HTML5 / HLS.js Background Video Stream */}
          {trailerMeta && trailerMeta.sourceType !== 'youtube_embed' && !videoFailed && (
            <video
              ref={videoRef}
              muted={isMuted}
              playsInline
              loop={trailerMeta.loop !== false}
              controls={false}
              preload="auto"
              poster={activeArtworkSrc}
              aria-label={`${game.title} official trailer`}
              className={`absolute inset-0 w-full h-full object-cover object-center pointer-events-none transition-opacity duration-[850ms] ease-out ${
                showVideoLayer ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}

          {/* Stage B (Option 2): Official YouTube No-Cookie Background Embed (when sourceType === 'youtube_embed') */}
          {youtubeVideoId && isYoutubePlaying && (
            <iframe
              title={`${game.title} official trailer`}
              src={`https://www.youtube-nocookie.com/embed/${youtubeVideoId}?autoplay=1&mute=${
                isMuted ? 1 : 0
              }&controls=0&loop=1&playlist=${youtubeVideoId}&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3&disablekb=1`}
              allow="autoplay; encrypted-media"
              className="absolute inset-0 w-full h-full object-cover scale-[1.18] pointer-events-none transition-opacity duration-[850ms] ease-out opacity-100"
            />
          )}

          {/* Multi-Layer Midnight Navy Vignettes for Guaranteed Foreground Contrast */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(90deg, rgba(6, 17, 31, 0.96) 0%, rgba(6, 17, 31, 0.85) 32%, rgba(6, 17, 31, 0.42) 62%, rgba(6, 17, 31, 0.14) 85%, rgba(6, 17, 31, 0.35) 100%)',
            }}
          />
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(0deg, rgba(6, 17, 31, 0.94) 0%, rgba(6, 17, 31, 0.52) 25%, rgba(6, 17, 31, 0.08) 60%, rgba(6, 17, 31, 0.38) 100%)',
            }}
          />
          {/* Subtle top specular border highlight */}
          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-white/15 via-sky-400/30 to-white/10 pointer-events-none" />
        </div>

        {/* =====================================================================
            TOP BAR: FEATURED BADGE (LEFT) & TRAILER TELEMETRY / AUDIO CONTROLS (RIGHT)
           ===================================================================== */}
        <div className="relative z-20 px-6 pt-4 flex items-center justify-between gap-4">
          {/* Left: Featured Pill & Storefront Provenance */}
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold tracking-wide border backdrop-blur-md ${
                isPinned
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                  : 'bg-[#06111F]/80 text-slate-100 border-white/15'
              }`}
            >
              {isPinned ? 'Pinned Featured' : 'Featured'}
            </span>

            {!compactDashboard &&
              game.sources.map((s) => (
                <PlatformPill key={s.sourceId} platformId={s.platformId} />
              ))}
            {!compactDashboard && <OwnershipBadge status={game.ownershipStatus} />}
            {!compactDashboard && <InstallationBadge status={game.installationStatus} />}
            {!compactDashboard &&
              game.cloudAvailability.slice(0, 2).map((ca) => (
                <CloudBadge
                  key={ca.serviceId}
                  serviceId={ca.serviceId}
                  status={ca.status}
                  compact
                />
              ))}
          </div>

          {/* Right: Live Stage A / Stage B Media Controls & Optional Hide Button */}
          <div className="flex items-center gap-2 shrink-0">
            {/* 5-Second Countdown Indicator during Stage A when a verified trailer is ready/available */}
            {hasPlayableTrailer && !showVideoLayer && !userPausedTrailer && !prefersReducedMotion && (
              <div
                className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full bg-[#06111F]/75 backdrop-blur-md border border-white/15 text-[11px] text-slate-300"
                title={trailerMeta?.sourceAttribution}
              >
                <Film className="w-3.5 h-3.5 text-[#22D3EE] animate-pulse" />
                <span className="font-medium">
                  {timerElapsed ? 'Buffering Trailer...' : 'Preview in 5s'}
                </span>
                {artworkLoaded && !timerElapsed && (
                  <span className="w-10 h-1 rounded-full bg-white/15 overflow-hidden">
                    <span
                      key={`bar-${game.id}`}
                      className="block h-full bg-[#087BFF] rounded-full"
                      style={{
                        animation: `uglHeroCountdown ${STAGE_A_ARTWORK_DURATION_MS}ms linear forwards`,
                      }}
                    />
                  </span>
                )}
              </div>
            )}

            {/* Active Trailer Controls (Mute/Unmute & Pause/Resume) */}
            {hasPlayableTrailer && (showVideoLayer || userPausedTrailer || prefersReducedMotion) && (
              <div className="flex items-center gap-1 bg-[#06111F]/80 backdrop-blur-md p-1 rounded-full border border-white/15">
                <button
                  type="button"
                  onClick={() => {
                    if (prefersReducedMotion && !userPausedTrailer) {
                      setPrefersReducedMotion(false);
                      setTimerElapsed(true);
                    } else {
                      setUserPausedTrailer((prev) => !prev);
                      if (!timerElapsed) setTimerElapsed(true);
                    }
                  }}
                  className="p-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.15] text-slate-200 hover:text-white transition cursor-pointer"
                  title={showVideoLayer ? 'Pause trailer and show artwork' : 'Play official trailer'}
                >
                  {showVideoLayer ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setIsMuted((prev) => !prev)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                    !isMuted
                      ? 'bg-[#087BFF]/30 text-sky-200 border border-[#087BFF]/50'
                      : 'bg-white/[0.06] hover:bg-white/[0.15] text-slate-300 hover:text-white'
                  }`}
                  title={isMuted ? 'Unmute trailer audio' : 'Mute trailer audio'}
                >
                  {isMuted ? (
                    <>
                      <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                      <span className="hidden md:inline">Muted</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5 text-sky-300" />
                      <span className="hidden md:inline">Sound On</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {!compactDashboard && onHideSpotlight && (
              <button
                type="button"
                onClick={onHideSpotlight}
                className="text-[11px] text-slate-300 hover:text-white px-2.5 py-1 rounded-full bg-[#06111F]/70 hover:bg-[#06111F]/90 backdrop-blur-md border border-white/15 transition cursor-pointer"
                title="Collapse hero stage"
              >
                Hide Stage
              </button>
            )}
          </div>
        </div>

        {/* =====================================================================
            FOREGROUND CONTENT LAYER (PANORAMIC HERO COMPOSITION)
           ===================================================================== */}
        <div className="relative z-20 h-[calc(100%-48px)] px-6 pb-5 flex flex-col justify-end">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            {/* Left: Editorial Title Emblem, Telemetry Strip, Synopsis & Action Pills */}
            <div className="space-y-2.5 max-w-2xl min-w-0 flex-1">
              {/* Compact Storefront & Telemetry Micro-Pills */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#06111F]/80 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-slate-100">
                  {game.sources.slice(0, 3).map((s) => (
                    <PlatformIcon key={s.sourceId} platformId={s.platformId} size="xs" />
                  ))}
                  <span>{game.sources.map((s) => s.platformName).join(' • ')}</span>
                </div>

                {installedSource && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold backdrop-blur-md">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Ready on Disk
                  </span>
                )}

                {game.playtimeMinutes > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#06111F]/75 border border-white/10 text-slate-200 text-[11px] font-mono backdrop-blur-md">
                    <Clock className="w-3 h-3 text-sky-400" />
                    {(game.playtimeMinutes / 60).toFixed(1)}h
                  </span>
                )}

                {game.personalRating && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[11px] font-bold backdrop-blur-md">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    {game.personalRating}/10
                  </span>
                )}
              </div>

              <div>
                <h2
                  onClick={() => onInspectGame(game.id)}
                  className="text-2xl sm:text-3xl lg:text-[40px] font-black uppercase text-white tracking-tight leading-[1.04] drop-shadow-[0_4px_24px_rgba(0,0,0,0.95)] hover:text-sky-200 cursor-pointer transition line-clamp-2"
                >
                  {game.title}
                </h2>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-slate-300/95 mt-1.5">
                  <span className="font-semibold text-white">{displayDeveloper}</span>
                  {!compactDashboard && displayPublisher && displayPublisher !== displayDeveloper && (
                    <>
                      <span className="text-slate-500">•</span>
                      <span className="text-slate-300">{displayPublisher}</span>
                    </>
                  )}
                  {game.releaseYear && (
                    <>
                      <span className="text-slate-500">•</span>
                      <span className="font-mono text-slate-300">{game.releaseYear}</span>
                    </>
                  )}
                  {displayGenres.length > 0 && (
                    <>
                      <span className="text-slate-500">•</span>
                      <span className="text-sky-300 font-semibold">
                        {displayGenres.slice(0, 3).join(' / ')}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <p className="text-xs sm:text-[13px] text-slate-200/95 line-clamp-2 max-w-xl leading-relaxed drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                &ldquo;{cleanDescription}&rdquo;
              </p>

              {/* Primary & Secondary Action Pills */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {installedSource ? (
                  <button
                    type="button"
                    onClick={() => onLaunchSource(installedSource)}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 text-xs sm:text-sm font-extrabold shadow-[0_8px_26px_rgba(16,185,129,0.5)] hover:scale-[1.02] transition cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-slate-950" />
                    <span>Play Now</span>
                  </button>
                ) : primarySource?.launchUri ? (
                  <button
                    type="button"
                    onClick={() => onLaunchSource(primarySource)}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full ugl-btn-primary text-white text-xs sm:text-sm font-bold hover:scale-[1.02] transition cursor-pointer"
                    title={`Open in ${primarySource.platformName} Launcher`}
                  >
                    <Play className="w-4 h-4 fill-white" />
                    <span>Launch Launcher</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onInspectGame(game.id)}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full ugl-btn-primary text-white text-xs sm:text-sm font-bold hover:scale-[1.02] transition cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    <span>View &amp; Install</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onInspectGame(game.id)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#06111F]/80 hover:bg-[#0D1D31]/95 backdrop-blur-md text-slate-100 border border-white/20 hover:border-sky-400/45 text-xs sm:text-sm font-semibold transition cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-sky-300" />
                  <span>Showcase</span>
                </button>

                {!compactDashboard && storeSource?.storePageUrl && (
                  <button
                    type="button"
                    onClick={() => onOpenExternal(storeSource.storePageUrl!)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#06111F]/75 hover:bg-white/[0.12] backdrop-blur-md text-slate-200 hover:text-white border border-white/15 text-xs font-semibold transition cursor-pointer"
                    title={`Open official ${storeSource.platformName} store page`}
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                    <span>Store Page</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleFavorite(game.id)}
                  className={`p-2.5 rounded-full border backdrop-blur-md transition cursor-pointer ${
                    game.isFavorite
                      ? 'bg-rose-500/25 border-rose-400/50 text-rose-300 shadow-[0_0_16px_rgba(244,63,94,0.3)]'
                      : 'bg-[#06111F]/70 border-white/15 text-slate-300 hover:text-white hover:bg-white/10'
                  }`}
                  title={game.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
                >
                  <Heart className={`w-4 h-4 ${game.isFavorite ? 'fill-rose-400' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => onTogglePin(game.id)}
                  className={`p-2.5 rounded-full border backdrop-blur-md transition cursor-pointer ${
                    isPinned
                      ? 'bg-amber-500/25 border-amber-400/50 text-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.3)]'
                      : 'bg-[#06111F]/70 border-white/15 text-slate-300 hover:text-white hover:bg-white/10'
                  }`}
                  title={isPinned ? 'Unpin from Hero Stage' : 'Pin this game to Hero Stage'}
                >
                  <Pin className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Right: Interactive Thumbnail Carousel Strip Dock */}
            {candidates.length > 1 && (
              <div className="flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onPrevCandidate}
                  className="p-2 rounded-full bg-[#06111F]/80 hover:bg-[#0D1D31] text-slate-300 hover:text-white border border-white/15 backdrop-blur-md transition cursor-pointer"
                  title="Previous featured game"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <div className="hidden md:flex items-center gap-2 bg-[#050E1A]/80 backdrop-blur-xl p-1.5 rounded-2xl border border-white/15 shadow-2xl">
                  {candidates.slice(0, 5).map((cand, idx) => {
                    const active = !isPinned
                      ? idx === activeIndex % candidates.length
                      : cand.id === game.id;
                    const candPlat = cand.sources[0]?.platformId || 'steam';
                    const candThumb =
                      cand.backgroundImage ||
                      cand.trailer?.heroBackgroundUrl ||
                      cand.coverImage ||
                      buildFallbackCoverSvg(cand.title, candPlat);

                    return (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => onSelectCandidateIndex(idx)}
                        title={cand.title}
                        className={`group/thumb relative rounded-xl overflow-hidden transition-all duration-200 cursor-pointer ${
                          active
                            ? 'w-24 h-13 ring-2 ring-[#38BDF8] shadow-[0_0_18px_rgba(8,123,255,0.65)] scale-[1.03]'
                            : 'w-14 h-12 opacity-60 hover:opacity-100 ring-1 ring-white/15'
                        }`}
                      >
                        <img
                          src={candThumb}
                          alt={cand.title}
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = buildFallbackCoverSvg(
                              cand.title,
                              candPlat
                            );
                          }}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
                        <div className="absolute left-1.5 right-1.5 bottom-1 flex items-center justify-between gap-1">
                          <PlatformIcon platformId={candPlat} size="xs" />
                          {active && (
                            <span className="text-[9px] font-bold text-white truncate">
                              {cand.title}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Compact Mobile Dots Fallback */}
                <div className="flex md:hidden items-center gap-1.5 bg-[#06111F]/75 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/15">
                  {candidates.slice(0, 6).map((cand, idx) => {
                    const active = !isPinned
                      ? idx === activeIndex % candidates.length
                      : cand.id === game.id;
                    return (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => onSelectCandidateIndex(idx)}
                        title={cand.title}
                        className={`h-2 rounded-full transition-all cursor-pointer ${
                          active
                            ? 'w-5 bg-[#087BFF] shadow-[0_0_10px_rgba(8,123,255,0.9)]'
                            : 'w-2 bg-white/30 hover:bg-white/60'
                        }`}
                      />
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={onNextCandidate}
                  className="p-2 rounded-full bg-[#06111F]/80 hover:bg-[#0D1D31] text-slate-300 hover:text-white border border-white/15 backdrop-blur-md transition cursor-pointer"
                  title="Next featured game"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
