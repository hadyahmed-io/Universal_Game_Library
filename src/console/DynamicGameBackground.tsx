import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ConsoleModePreferences, GameEntry } from '../types/models';
import {
  buildConsoleArtworkPlateSvg,
  getBackgroundArtworkCandidates,
  isArtworkUrlCached,
  preloadArtworkUrl,
} from './artworkResolver';

interface DynamicGameBackgroundProps {
  game: GameEntry | null;
  dynamicTransitions: boolean;
  backgroundBlur: ConsoleModePreferences['backgroundBlur'];
  animationIntensity: ConsoleModePreferences['animationIntensity'];
}

interface ResolvedBackdropLayer {
  url: string;
  isPortraitCover: boolean;
  gameId: string;
}

export const DynamicGameBackground: React.FC<DynamicGameBackgroundProps> = React.memo(
  ({ game, dynamicTransitions, backgroundBlur, animationIntensity }) => {
    const fallbackHeroSvg = useMemo(
      () =>
        buildConsoleArtworkPlateSvg(
          game?.title || 'Universal Game Library',
          game?.sources[0]?.platformId || 'steam',
          'hero',
          game?.genres[0]
        ),
      [game?.id, game?.title, game?.sources, game?.genres]
    );

    const [baseLayer, setBaseLayer] = useState<ResolvedBackdropLayer>(() => ({
      url: fallbackHeroSvg,
      isPortraitCover: false,
      gameId: game?.id || 'init',
    }));

    const [fadeLayer, setFadeLayer] = useState<ResolvedBackdropLayer | null>(null);
    const [fadeVisible, setFadeVisible] = useState(false);
    const seqRef = useRef(0);

    const reducedMotion =
      animationIntensity === 'off' ||
      (typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    // Resolve and validate the best widescreen or portrait artwork for the selected game
    useEffect(() => {
      if (!game) return;

      seqRef.current += 1;
      const currentSeq = seqRef.current;

      const candidates = getBackgroundArtworkCandidates(game);
      const designedFallback: ResolvedBackdropLayer = {
        url: buildConsoleArtworkPlateSvg(
          game.title,
          game.sources[0]?.platformId || 'steam',
          'hero',
          game.genres[0]
        ),
        isPortraitCover: false,
        gameId: game.id,
      };

      const applyLayer = (nextLayer: ResolvedBackdropLayer, instant: boolean) => {
        if (seqRef.current !== currentSeq) return;
        if (baseLayer.url === nextLayer.url && baseLayer.isPortraitCover === nextLayer.isPortraitCover) {
          setFadeLayer(null);
          setFadeVisible(false);
          return;
        }

        if (instant || !dynamicTransitions || reducedMotion) {
          setBaseLayer(nextLayer);
          setFadeLayer(null);
          setFadeVisible(false);
          return;
        }

        setFadeLayer(nextLayer);
        setFadeVisible(false);
        requestAnimationFrame(() => {
          if (seqRef.current !== currentSeq) return;
          setFadeVisible(true);
        });
      };

      // Fast path: if top candidate is already decoded in our LRU cache, transition immediately!
      if (candidates.length > 0 && isArtworkUrlCached(candidates[0].url)) {
        applyLayer(
          {
            url: candidates[0].url,
            isPortraitCover: candidates[0].isPortraitCover,
            gameId: game.id,
          },
          false
        );
        return;
      }

      // Otherwise asynchronously find first valid candidate without ever blanking baseLayer
      (async () => {
        for (const cand of candidates) {
          if (seqRef.current !== currentSeq) return;
          const ok = await preloadArtworkUrl(cand.url);
          if (seqRef.current !== currentSeq) return;
          if (ok) {
            applyLayer(
              {
                url: cand.url,
                isPortraitCover: cand.isPortraitCover,
                gameId: game.id,
              },
              false
            );
            return;
          }
        }
        if (seqRef.current === currentSeq) {
          applyLayer(designedFallback, false);
        }
      })();
    }, [game?.id, dynamicTransitions, reducedMotion]);

    // Promote fadeLayer to baseLayer once CSS opacity transition completes
    useEffect(() => {
      if (!fadeLayer || !fadeVisible) return;
      const durationMs = animationIntensity === 'reduced' ? 180 : 320;
      const timer = window.setTimeout(() => {
        setBaseLayer(fadeLayer);
        setFadeLayer(null);
        setFadeVisible(false);
      }, durationMs);
      return () => window.clearTimeout(timer);
    }, [fadeLayer, fadeVisible, animationIntensity]);

    const blurFilterClass =
      backgroundBlur === 'cinematic'
        ? 'blur-[4px] scale-[1.03]'
        : backgroundBlur === 'subtle'
          ? 'scale-[1.01]'
          : 'scale-100';

    const transitionDurationClass =
      animationIntensity === 'reduced' ? 'duration-150' : 'duration-300';

    const renderBackdropStage = (layer: ResolvedBackdropLayer) => {
      if (layer.isPortraitCover) {
        // Non-stretched portrait cover showcase: soft atmospheric wash + crisp framed right-side key art
        return (
          <div className="absolute inset-0 overflow-hidden">
            <img
              src={layer.url}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover object-center opacity-45 blur-2xl scale-110"
            />
            <div className="absolute inset-y-0 right-[6%] w-[48%] flex items-center justify-center">
              <img
                src={layer.url}
                alt=""
                referrerPolicy="no-referrer"
                className="max-h-[82%] w-auto rounded-3xl object-contain opacity-90 shadow-[0_30px_90px_rgba(0,0,0,0.85)] mask-image-fade"
              />
            </div>
          </div>
        );
      }

      return (
        <img
          src={layer.url}
          alt=""
          referrerPolicy="no-referrer"
          className={`absolute inset-0 w-full h-full object-cover object-[62%_24%] ${blurFilterClass}`}
        />
      );
    };

    return (
      <div
        aria-hidden="true"
        className="fixed inset-0 z-0 overflow-hidden bg-[#060B16] pointer-events-none select-none"
      >
        {/* Base Artwork Layer (Full Viewport) */}
        <div className="absolute inset-0">{renderBackdropStage(baseLayer)}</div>

        {/* Crossfading Incoming Artwork Layer (GPU Opacity Only) */}
        {fadeLayer && (
          <div
            className={`absolute inset-0 will-change-[opacity] transition-opacity ease-out ${transitionDurationClass} ${
              fadeVisible ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {renderBackdropStage(fadeLayer)}
          </div>
        )}

        {/* Calibrated PS5 Cinema Gradients: Preserves Vivid Recognizable Artwork While Protecting Left/Bottom Text */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(5, 9, 18, 0.90) 0%, rgba(5, 9, 18, 0.72) 24%, rgba(5, 9, 18, 0.30) 48%, rgba(5, 9, 18, 0.08) 74%, rgba(5, 9, 18, 0.24) 100%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(0deg, rgba(5, 9, 18, 0.94) 0%, rgba(5, 9, 18, 0.62) 20%, rgba(5, 9, 18, 0.14) 48%, rgba(5, 9, 18, 0.12) 78%, rgba(5, 9, 18, 0.56) 100%)',
          }}
        />

        {/* Subtle Console Top Ambient Rim */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 70% 45% at 68% 18%, rgba(56, 189, 248, 0.10), transparent 65%)',
          }}
        />
      </div>
    );
  }
);
