import React, { useEffect, useMemo, useState } from 'react';
import { GameEntry, PlatformId } from '../types/models';
import { PLATFORM_COLORS } from '../components/PlatformBadge';
import { getImmediateGameTrailer } from '../services/trailerService';

const MAX_PRELOAD_CACHE = 32;
const decodedImageCache = new Map<string, HTMLImageElement>();
const inFlightPreloads = new Map<string, Promise<boolean>>();
const failedArtworkUrls = new Set<string>();

export function isArtworkUrlFailed(url: string): boolean {
  return failedArtworkUrls.has(url);
}

export function markArtworkUrlFailed(url: string): void {
  if (!url || url.startsWith('data:')) return;
  failedArtworkUrls.add(url);
  decodedImageCache.delete(url);
}

export function isArtworkUrlCached(url: string): boolean {
  return decodedImageCache.has(url);
}

function touchCacheEntry(url: string, img: HTMLImageElement): void {
  if (decodedImageCache.has(url)) {
    decodedImageCache.delete(url);
  }
  decodedImageCache.set(url, img);
  if (decodedImageCache.size > MAX_PRELOAD_CACHE) {
    const oldestKey = decodedImageCache.keys().next().value;
    if (oldestKey) decodedImageCache.delete(oldestKey);
  }
}

/**
 * Preloads and decodes an image URL once, storing it in a bounded 32-entry LRU cache.
 * Never re-requests URLs known to have failed.
 */
export function preloadArtworkUrl(url: string): Promise<boolean> {
  if (!url) return Promise.resolve(false);
  if (url.startsWith('data:')) return Promise.resolve(true);
  if (failedArtworkUrls.has(url)) return Promise.resolve(false);
  if (decodedImageCache.has(url)) {
    const existing = decodedImageCache.get(url)!;
    touchCacheEntry(url, existing);
    return Promise.resolve(true);
  }

  const inflight = inFlightPreloads.get(url);
  if (inflight) return inflight;

  const promise = new Promise<boolean>((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(true);
      return;
    }
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.onload = () => {
      inFlightPreloads.delete(url);
      if (img.naturalWidth > 0) {
        touchCacheEntry(url, img);
        resolve(true);
      } else {
        markArtworkUrlFailed(url);
        resolve(false);
      }
    };
    img.onerror = () => {
      inFlightPreloads.delete(url);
      markArtworkUrlFailed(url);
      resolve(false);
    };
    img.src = url;
  });

  inFlightPreloads.set(url, promise);
  return promise;
}

/**
 * Ordered multi-source candidate URLs for square/portrait Console Game Tiles.
 * Checks coverImage, alternate Steam CDNs, verified trailer metadata (e.g. Dragon Age: Inquisition), and hero art.
 */
export function getTileArtworkCandidates(game: GameEntry): string[] {
  const urls: string[] = [];
  const push = (u?: string | null) => {
    const clean = u?.trim();
    if (clean && !urls.includes(clean) && !failedArtworkUrls.has(clean)) {
      urls.push(clean);
    }
  };

  const trailer = getImmediateGameTrailer(game);
  const steamSource = game.sources.find(
    (s) => s.platformId === 'steam' && /^\d+$/.test(s.platformGameId)
  );
  const steamAppId = steamSource?.platformGameId || trailer?.matchedPlatformGameId;

  push(game.coverImage);

  if (steamAppId && /^\d+$/.test(steamAppId)) {
    push(`https://cdn.akamai.steamstatic.com/steam/apps/${steamAppId}/library_600x900.jpg`);
    push(`https://cdn.akamai.steamstatic.com/steam/apps/${steamAppId}/header.jpg`);
    push(
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${steamAppId}/header.jpg`
    );
  }

  push(trailer?.posterUrl);
  push(trailer?.headerImageUrl);
  push(trailer?.heroBackgroundUrl);
  push(game.backgroundImage);

  return urls;
}

export interface BackgroundCandidateEntry {
  url: string;
  isPortraitCover: boolean;
}

/**
 * Ordered multi-source candidate URLs for the Full-Screen Dynamic Console Environment.
 * Prioritizes genuine 16:9 widescreen hero & screenshot artwork, falling back to non-stretched portrait framing.
 */
export function getBackgroundArtworkCandidates(game: GameEntry): BackgroundCandidateEntry[] {
  const entries: BackgroundCandidateEntry[] = [];
  const seen = new Set<string>();

  const push = (u: string | null | undefined, isPortraitCover: boolean) => {
    const clean = u?.trim();
    if (clean && !seen.has(clean) && !failedArtworkUrls.has(clean)) {
      seen.add(clean);
      entries.push({ url: clean, isPortraitCover });
    }
  };

  const trailer = getImmediateGameTrailer(game);
  const steamSource = game.sources.find(
    (s) => s.platformId === 'steam' && /^\d+$/.test(s.platformGameId)
  );
  const steamAppId = steamSource?.platformGameId || trailer?.matchedPlatformGameId;

  // 1. Widescreen 16:9 / Hero candidates first
  push(trailer?.heroBackgroundUrl, false);
  push(game.backgroundImage, false);

  if (steamAppId && /^\d+$/.test(steamAppId)) {
    push(`https://cdn.akamai.steamstatic.com/steam/apps/${steamAppId}/library_hero.jpg`, false);
    push(
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${steamAppId}/library_hero.jpg`,
      false
    );
    push(`https://cdn.akamai.steamstatic.com/steam/apps/${steamAppId}/header.jpg`, false);
  }

  push(trailer?.posterUrl, false);
  push(trailer?.headerImageUrl, false);

  // 2. Portrait cover candidate (flagged so DynamicGameBackground never stretches it horizontally)
  push(game.coverImage, true);

  return entries;
}

/**
 * Preloads the immediate neighboring games around `centerIndex` in the background
 * without blocking input or saturating network bandwidth during rapid scrolling.
 */
export function preloadCarouselNeighbors(games: GameEntry[], centerIndex: number): void {
  const neighborIndices = [
    centerIndex,
    centerIndex + 1,
    centerIndex - 1,
    centerIndex + 2,
    centerIndex - 2,
  ];

  for (const idx of neighborIndices) {
    if (idx >= 0 && idx < games.length) {
      const g = games[idx];
      const tileCandidates = getTileArtworkCandidates(g);
      if (tileCandidates[0]) {
        void preloadArtworkUrl(tileCandidates[0]);
      }
      const bgCandidates = getBackgroundArtworkCandidates(g);
      if (bgCandidates[0]) {
        void preloadArtworkUrl(bgCandidates[0].url);
      }
    }
  }
}

/**
 * Generates a designed, high-craft Console Key-Art Plate SVG (never showing bare 2-letter initials)
 * for the rare case where a game has no reachable artwork URLs at all.
 */
export function buildConsoleArtworkPlateSvg(
  title: string,
  platformId: PlatformId = 'steam',
  variant: 'tile' | 'hero' = 'tile',
  genre?: string
): string {
  const accent = PLATFORM_COLORS[platformId]?.hex || '#38bdf8';
  const safeTitle = (title || 'Untitled Game')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const safeGenre = (genre || PLATFORM_COLORS[platformId]?.short || 'Game Edition')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Hash title into deterministic atmospheric secondary hue
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    hash = (hash * 31 + title.charCodeAt(i)) | 0;
  }
  const palettes = [
    ['#0c2448', '#1e3a8a', '#0ea5e9'],
    ['#1e1b4b', '#312e81', '#8b5cf6'],
    ['#082f49', '#0f766e', '#22d3ee'],
    ['#271238', '#581c87', '#ec4899'],
    ['#1c1917', '#431407', '#f59e0b'],
  ];
  const [c1, c2, c3] = palettes[Math.abs(hash) % palettes.length];

  if (variant === 'hero') {
    const svgHero = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080">
      <defs>
        <linearGradient id="hbg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#060b16"/>
          <stop offset="48%" stop-color="${c1}"/>
          <stop offset="100%" stop-color="${c2}"/>
        </linearGradient>
        <radialGradient id="hglow1" cx="72%" cy="38%" r="48%">
          <stop offset="0%" stop-color="${c3}" stop-opacity="0.38"/>
          <stop offset="55%" stop-color="${accent}" stop-opacity="0.14"/>
          <stop offset="100%" stop-color="#060b16" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="hglow2" cx="84%" cy="68%" r="36%">
          <stop offset="0%" stop-color="${accent}" stop-opacity="0.26"/>
          <stop offset="100%" stop-color="#060b16" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#hbg)"/>
      <rect width="1920" height="1080" fill="url(#hglow1)"/>
      <rect width="1920" height="1080" fill="url(#hglow2)"/>
      <circle cx="1380" cy="430" r="310" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="2"/>
      <circle cx="1380" cy="430" r="215" fill="none" stroke="${c3}" stroke-opacity="0.18" stroke-width="1.5"/>
      <path d="M980,0 L1640,1080 M1260,0 L1920,860" stroke="rgba(255,255,255,0.04)" stroke-width="1.5"/>
    </svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svgHero)}`;
  }

  // Split title cleanly across up to 3 readable lines for square/portrait tile
  const words = safeTitle.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if ((current + ' ' + w).trim().length <= 15 || current.length === 0) {
      current = (current + ' ' + w).trim();
    } else {
      lines.push(current);
      current = w;
      if (lines.length === 2) break;
    }
  }
  if (current && lines.length < 3) {
    lines.push(current.length > 17 ? `${current.slice(0, 15)}…` : current);
  }

  const startY = lines.length === 1 ? 235 : lines.length === 2 ? 215 : 196;

  const svgTile = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
    <defs>
      <linearGradient id="tbg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="55%" stop-color="${c2}"/>
        <stop offset="100%" stop-color="#070d1a"/>
      </linearGradient>
      <radialGradient id="tglow" cx="72%" cy="24%" r="65%">
        <stop offset="0%" stop-color="${c3}" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="${c1}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="400" height="400" fill="url(#tbg)"/>
    <rect width="400" height="400" fill="url(#tglow)"/>
    <circle cx="310" cy="90" r="120" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="1.5"/>
    <rect x="28" y="28" width="344" height="344" rx="26" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="1.5"/>
    <text x="42" y="68" fill="${c3}" font-family="Segoe UI, system-ui, sans-serif" font-size="15" font-weight="800" letter-spacing="2.5">${safeGenre.toUpperCase().slice(0, 18)}</text>
    ${lines
      .map(
        (ln, i) =>
          `<text x="42" y="${startY + i * 38}" fill="#ffffff" font-family="Segoe UI, system-ui, sans-serif" font-size="30" font-weight="800" letter-spacing="-0.4">${ln}</text>`
      )
      .join('')}
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svgTile)}`;
}

interface SmartGameImageProps {
  game: GameEntry;
  alt: string;
  className?: string;
}

/**
 * Eager, multi-candidate game tile image component.
 * Never uses `loading="lazy"` inside CSS-transformed carousels, sets `referrerPolicy="no-referrer"`,
 * automatically steps through alternate CDN / trailer artwork candidates on error,
 * and renders a rich designed console plate if every remote URL fails.
 */
export const SmartGameImage: React.FC<SmartGameImageProps> = React.memo(
  ({ game, alt, className = 'w-full h-full object-cover' }) => {
    const candidates = useMemo(() => getTileArtworkCandidates(game), [game]);
    const fallbackSvg = useMemo(
      () =>
        buildConsoleArtworkPlateSvg(
          game.title,
          game.sources[0]?.platformId || 'steam',
          'tile',
          game.genres[0]
        ),
      [game.title, game.sources, game.genres]
    );

    const [candidateIdx, setCandidateIdx] = useState(0);

    useEffect(() => {
      setCandidateIdx(0);
    }, [game.id]);

    const activeSrc =
      candidateIdx < candidates.length ? candidates[candidateIdx] : fallbackSvg;

    return React.createElement('img', {
      src: activeSrc,
      alt,
      loading: 'eager',
      decoding: 'async',
      referrerPolicy: 'no-referrer',
      style:
        activeSrc !== fallbackSvg
          ? {
              backgroundImage: `url("${fallbackSvg}")`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }
          : undefined,
      onError: () => {
        if (candidateIdx < candidates.length) {
          markArtworkUrlFailed(candidates[candidateIdx]);
          setCandidateIdx((prev) => prev + 1);
        }
      },
      className,
    });
  }
);
