import { invoke } from '@tauri-apps/api/core';
import { GameEntry, GameTrailerMetadata } from '../types/models';
import { isTauriEnvironment } from './desktopBridge';
import verifiedTrailersJson from '../data/verifiedGameTrailers.json';

const TRAILER_STORAGE_KEY = 'ugl_verified_trailers_cache_v1';

const memoryTrailerCache = new Map<string, GameTrailerMetadata>();
const inFlightRequests = new Map<string, Promise<GameTrailerMetadata | null>>();

// Seed in-memory cache with pre-verified official storefront trailers
const rawSeed = verifiedTrailersJson as Record<string, GameTrailerMetadata>;
for (const [canonId, meta] of Object.entries(rawSeed)) {
  if (meta && meta.canonicalGameId) {
    memoryTrailerCache.set(canonId, meta);
  }
}

// Load any previously resolved trailers from localStorage cache
if (typeof window !== 'undefined' && window.localStorage) {
  try {
    const raw = window.localStorage.getItem(TRAILER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, GameTrailerMetadata>;
      for (const [canonId, meta] of Object.entries(parsed)) {
        if (meta && meta.canonicalGameId && !memoryTrailerCache.has(canonId)) {
          memoryTrailerCache.set(canonId, meta);
        }
      }
    }
  } catch {
    // ignore storage read errors
  }
}

function persistMemoryCacheToLocalStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const obj: Record<string, GameTrailerMetadata> = {};
    for (const [k, v] of memoryTrailerCache.entries()) {
      obj[k] = v;
    }
    window.localStorage.setItem(TRAILER_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore quota errors
  }
}

/**
 * Synchronously returns cached or embedded verified trailer metadata for a game if available.
 * Never blocks or triggers network calls.
 */
export function getImmediateGameTrailer(game: GameEntry | null | undefined): GameTrailerMetadata | null {
  if (!game) return null;
  if (game.trailer && game.trailer.canonicalGameId === game.canonicalGameId) {
    memoryTrailerCache.set(game.canonicalGameId, game.trailer);
    return game.trailer;
  }
  return memoryTrailerCache.get(game.canonicalGameId) || null;
}

/**
 * Resolves official trailer metadata for a canonical game record.
 * Checks memory/pre-verified cache first, then queries the Tauri Rust SQLite + official storefront resolver.
 */
export async function resolveGameTrailer(
  game: GameEntry,
  offlineMode = false
): Promise<GameTrailerMetadata | null> {
  if (!game || !game.canonicalGameId) return null;

  const immediate = getImmediateGameTrailer(game);
  if (immediate) {
    // Ensure pre-verified seed is also persisted in SQLite when running in Tauri
    if (isTauriEnvironment() && immediate.verificationStatus !== 'unavailable') {
      invoke('save_game_trailer_cmd', {
        canonicalGameId: game.canonicalGameId,
        trailer: immediate,
      }).catch(() => {});
    }
    return immediate.verificationStatus === 'unavailable' ? null : immediate;
  }

  if (offlineMode) {
    return null;
  }

  const existingFlight = inFlightRequests.get(game.canonicalGameId);
  if (existingFlight) {
    return existingFlight;
  }

  const promise = (async (): Promise<GameTrailerMetadata | null> => {
    try {
      const steamSource = game.sources.find(
        (s) => s.platformId === 'steam' && /^\d+$/.test(s.platformGameId)
      );
      const steamAppId = steamSource?.platformGameId;

      if (isTauriEnvironment()) {
        const resolved = await invoke<GameTrailerMetadata | null>('resolve_game_trailer_cmd', {
          canonicalGameId: game.canonicalGameId,
          title: game.title,
          normalizedTitle: game.normalizedTitle,
          steamAppId: steamAppId || null,
          offlineMode,
        });

        if (resolved && resolved.canonicalGameId === game.canonicalGameId) {
          memoryTrailerCache.set(game.canonicalGameId, resolved);
          persistMemoryCacheToLocalStorage();
          if (resolved.verificationStatus === 'unavailable' || !resolved.videoUrl) {
            return null;
          }
          return resolved;
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightRequests.delete(game.canonicalGameId);
    }
  })();

  inFlightRequests.set(game.canonicalGameId, promise);
  return promise;
}

/**
 * Selects the highest quality landscape/widescreen hero artwork for Stage A of the Hero showcase.
 * Prioritizes 16:9 widescreen backdrops over vertical box covers so the enlarged hero looks cinematic.
 */
export function getBestHeroArtworkCandidates(
  game: GameEntry,
  trailer: GameTrailerMetadata | null
): string[] {
  const candidates: string[] = [];
  const pushUnique = (url?: string) => {
    if (url && url.trim().length > 0 && !candidates.includes(url)) {
      candidates.push(url);
    }
  };

  pushUnique(trailer?.heroBackgroundUrl);
  pushUnique(game.backgroundImage);
  pushUnique(trailer?.posterUrl);
  pushUnique(trailer?.headerImageUrl);

  const steamSrc = game.sources.find(
    (s) => s.platformId === 'steam' && /^\d+$/.test(s.platformGameId)
  );
  if (steamSrc) {
    pushUnique(
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${steamSrc.platformGameId}/header.jpg`
    );
  }

  pushUnique(game.coverImage);
  return candidates;
}

/**
 * Extracts an 11-character YouTube video ID from an embed or watch URL when sourceType === 'youtube_embed'.
 */
export function extractYouTubeVideoId(url: string): string | null {
  if (!url) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(url.trim())) {
    return url.trim();
  }
  const match = url.match(
    /(?:youtube(?:-nocookie)?\.com\/(?:watch\?v=|embed\/|v\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return match ? match[1] : null;
}
