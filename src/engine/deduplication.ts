import {
  CloudAvailability,
  GameEntry,
  GameSource,
  InstallationStatus,
  OwnershipStatus,
  ReleaseType,
} from '../types/models';

/**
 * Clean display title by removing corrupted replacement characters or trailing launcher artifacts
 * while preserving official punctuation.
 */
export function cleanDisplayTitle(rawTitle: string): string {
  if (!rawTitle) return 'Unknown Game';
  return rawTitle
    .replace(/\uFFFD/g, '')
    .replace(/™|®|©/g, '')
    .replace(/\s+-\s+Amazon Luna$/i, '')
    .replace(/\s+-\s+Prime Giveaway$/i, '')
    .replace(/^Rocket League\?$/i, 'Rocket League')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Detect release type (base_game, demo, dlc, expansion, remaster, edition) from title and source hints.
 */
export function detectReleaseType(title: string, explicitType?: ReleaseType): ReleaseType {
  if (explicitType && explicitType !== 'base_game') {
    return explicitType;
  }
  const lower = title.toLowerCase();
  if (
    /\b(demo|trial|playtest|test server|beta test|free demo|first slice)\b/i.test(lower)
  ) {
    return 'demo';
  }
  if (/\b(season pass|soundtrack|artbook|texture pack|skin pack|starter pack|dlc)\b/i.test(lower)) {
    return 'dlc';
  }
  if (/\b(expansion|awakening)\b/i.test(lower)) {
    return 'expansion';
  }
  if (/\b(remastered|remaster|redux|definitive edition)\b/i.test(lower)) {
    return 'remaster';
  }
  if (
    /\b(game of the year|goty|special edition|spacer's choice edition|complete edition|director's cut)\b/i.test(
      lower
    )
  ) {
    return 'edition';
  }
  return 'base_game';
}

/**
 * Compute normalized title for matching identical games across platforms while
 * keeping distinct release types (e.g., Demo, Test Server, Remaster, Sequels) separate.
 */
export function normalizeGameTitle(rawTitle: string, releaseType?: ReleaseType): string {
  const cleaned = cleanDisplayTitle(rawTitle).toLowerCase();
  const resolvedType = releaseType ?? detectReleaseType(rawTitle);

  const baseNormalized = cleaned
    .replace(/['’`]/g, '')
    .replace(/[:\-–—.,!()/\\]/g, ' ')
    .replace(/\b(the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Ensure demos and test servers never collide with base games
  if (resolvedType === 'demo') {
    return `${baseNormalized}__demo`;
  }
  if (resolvedType === 'dlc') {
    return `${baseNormalized}__dlc`;
  }
  return baseNormalized;
}

/**
 * Compute a deterministic canonical game ID using:
 * 1. Trusted cross-platform mapping dictionary if known
 * 2. Normalized title + release type
 */
const CROSS_PLATFORM_CANONICAL_MAP: Record<string, string> = {
  // Known cross-platform identifiers in user's libraries
  'steam:1203220': 'canon_naraka_bladepoint',
  'epic:95a8c84d4b12484cbee3c4307a230c72': 'canon_naraka_bladepoint',
  'steam:1085660': 'canon_destiny_2',
  'epic:06bd477f9fbe4259a1421fb3f559aa46': 'canon_destiny_2',
  'steam:230410': 'canon_warframe',
  'epic:9b6e3ff688c448f4971a9c752094f286': 'canon_warframe',
  'steam:359550': 'canon_tom_clancys_rainbow_six_siege',
  'ubisoft:0d2ae42d-4c27-4cb7-af6c-2099062302bb': 'canon_tom_clancys_rainbow_six_siege',
  'steam:623990': 'canon_tom_clancys_rainbow_six_siege_test_server',
  'ubisoft:5c22ec5f-d475-4ec1-8c60-0c28ce9affed': 'canon_tom_clancys_rainbow_six_siege_test_server',
};

export function resolveCanonicalGameId(
  platformId: string,
  platformGameId: string,
  title: string,
  releaseType?: ReleaseType,
  crossPlatformKeys?: string[]
): string {
  const directKey = `${platformId}:${platformGameId}`;
  if (CROSS_PLATFORM_CANONICAL_MAP[directKey]) {
    return CROSS_PLATFORM_CANONICAL_MAP[directKey];
  }
  if (crossPlatformKeys) {
    for (const k of crossPlatformKeys) {
      const normalizedKey = k.replace('_', ':');
      if (CROSS_PLATFORM_CANONICAL_MAP[normalizedKey]) {
        return CROSS_PLATFORM_CANONICAL_MAP[normalizedKey];
      }
    }
  }
  const norm = normalizeGameTitle(title, releaseType);
  return `canon_${norm.replace(/[^a-z0-9_]+/g, '_')}`;
}

/**
 * Aggregate ownership status across multiple platform copies without conflating
 * subscription, cloud availability, or local installation with permanent ownership.
 */
export function aggregateOwnershipStatus(sources: GameSource[]): OwnershipStatus {
  if (!sources || sources.length === 0) return 'unknown';

  const statuses = new Set(sources.map((s) => s.ownershipStatus));
  if (statuses.has('owned')) return 'owned';
  if (statuses.has('free_claimed')) return 'free_claimed';
  if (statuses.has('subscription')) return 'subscription';
  if (statuses.has('limited_offer')) return 'limited_offer';
  if (statuses.has('demo')) return 'demo';
  if (statuses.has('subscription_expired')) return 'subscription_expired';
  return 'unknown';
}

/**
 * Aggregate installation status across platform copies.
 */
export function aggregateInstallationStatus(sources: GameSource[]): InstallationStatus {
  if (!sources || sources.length === 0) return 'unknown';

  const statuses = new Set(sources.map((s) => s.installationStatus));
  if (statuses.has('installed')) return 'installed';
  if (statuses.has('partially_installed')) return 'partially_installed';
  if (statuses.has('not_installed')) return 'not_installed';
  return 'unknown';
}

/**
 * Merge incoming GameSource records into existing GameEntry list idempotently
 * without creating duplicates on repeated synchronizations.
 */
export function upsertSourcesIntoLibrary(
  existingGames: GameEntry[],
  incomingSources: Array<{
    source: GameSource;
    metadata?: {
      developer?: string;
      publisher?: string;
      releaseDate?: string;
      description?: string;
      coverImage?: string;
      backgroundImage?: string;
      iconUrl?: string;
      genres?: string[];
      tags?: string[];
      gameModes?: string[];
      supportedOs?: string[];
      controllerSupport?: 'full' | 'partial' | 'none' | 'unknown';
      officialWebsite?: string;
      cloudAvailability?: CloudAvailability[];
      crossPlatformKeys?: string[];
    };
  }>
): {
  updatedGames: GameEntry[];
  addedCount: number;
  updatedCount: number;
} {
  const gamesByCanonicalId = new Map<string, GameEntry>();
  const sourceSeparationMap = new Map<string, string>(); // sourceId -> forced gameId

  for (const game of existingGames) {
    gamesByCanonicalId.set(game.canonicalGameId, {
      ...game,
      sources: [...game.sources],
      cloudAvailability: [...(game.cloudAvailability || [])],
      genres: [...(game.genres || [])],
      tags: [...(game.tags || [])],
      gameModes: [...(game.gameModes || [])],
      supportedOs: [...(game.supportedOs || [])],
    });
    if (game.manuallySeparatedFrom && game.manuallySeparatedFrom.length > 0) {
      for (const s of game.sources) {
        sourceSeparationMap.set(s.sourceId, game.canonicalGameId);
      }
    }
  }

  let addedCount = 0;
  let updatedCount = 0;
  const now = new Date().toISOString();

  for (const item of incomingSources) {
    const { source, metadata } = item;
    const cleanTitle = cleanDisplayTitle(source.title);
    const releaseType = detectReleaseType(source.title, source.releaseType);
    const normalizedSource: GameSource = {
      ...source,
      title: cleanTitle,
      releaseType,
    };

    // Check if this exact source already exists in any game (including manually merged or separated games)
    let targetCanonicalId = sourceSeparationMap.get(normalizedSource.sourceId);
    if (!targetCanonicalId) {
      for (const [canonId, g] of gamesByCanonicalId.entries()) {
        if (
          g.sources.some(
            (s) =>
              s.sourceId === normalizedSource.sourceId ||
              (s.platformId === normalizedSource.platformId &&
                s.platformGameId === normalizedSource.platformGameId &&
                s.accountId === normalizedSource.accountId)
          )
        ) {
          targetCanonicalId = canonId;
          break;
        }
      }
    }

    if (!targetCanonicalId) {
      targetCanonicalId = resolveCanonicalGameId(
        normalizedSource.platformId,
        normalizedSource.platformGameId,
        cleanTitle,
        releaseType,
        metadata?.crossPlatformKeys
      );
    }

    const existing = gamesByCanonicalId.get(targetCanonicalId);

    if (existing) {
      // Update or add source within the existing canonical game
      const idx = existing.sources.findIndex(
        (s) =>
          s.sourceId === normalizedSource.sourceId ||
          (s.platformId === normalizedSource.platformId &&
            s.platformGameId === normalizedSource.platformGameId &&
            s.accountId === normalizedSource.accountId)
      );

      if (idx >= 0) {
        const prev = existing.sources[idx];
        // Preserve local installation path if incoming is account-only and prev had verified install path
        const mergedInstallStatus: InstallationStatus =
          normalizedSource.installationStatus === 'installed' ||
          prev.installationStatus === 'installed'
            ? 'installed'
            : normalizedSource.installationStatus !== 'unknown'
              ? normalizedSource.installationStatus
              : prev.installationStatus;

        existing.sources[idx] = {
          ...prev,
          ...normalizedSource,
          installationStatus: mergedInstallStatus,
          installPath: normalizedSource.installPath || prev.installPath,
          executablePath: normalizedSource.executablePath || prev.executablePath,
          playtimeMinutes: Math.max(
            normalizedSource.playtimeMinutes ?? 0,
            prev.playtimeMinutes ?? 0
          ),
          lastPlayedAt: normalizedSource.lastPlayedAt || prev.lastPlayedAt,
        };
      } else {
        existing.sources.push(normalizedSource);
      }

      // Enrich metadata fields without overwriting custom user edits if incoming is empty
      if (metadata?.developer && !existing.developer) existing.developer = metadata.developer;
      if (metadata?.publisher && !existing.publisher) existing.publisher = metadata.publisher;
      if (metadata?.releaseDate && !existing.releaseDate) {
        existing.releaseDate = metadata.releaseDate;
        const yr = parseInt(metadata.releaseDate.slice(0, 4), 10);
        if (!isNaN(yr)) existing.releaseYear = yr;
      }
      if (metadata?.description && !existing.description) {
        existing.description = metadata.description;
      }
      if (metadata?.coverImage && !existing.coverImage) {
        existing.coverImage = metadata.coverImage;
      }
      if (metadata?.backgroundImage && !existing.backgroundImage) {
        existing.backgroundImage = metadata.backgroundImage;
      }
      if (metadata?.officialWebsite && !existing.officialWebsite) {
        existing.officialWebsite = metadata.officialWebsite;
      }
      if (metadata?.controllerSupport && (!existing.controllerSupport || existing.controllerSupport === 'unknown')) {
        existing.controllerSupport = metadata.controllerSupport;
      }
      if (metadata?.genres) {
        existing.genres = Array.from(new Set([...existing.genres, ...metadata.genres]));
      }
      if (metadata?.tags) {
        existing.tags = Array.from(new Set([...existing.tags, ...metadata.tags]));
      }
      if (metadata?.gameModes) {
        existing.gameModes = Array.from(new Set([...existing.gameModes, ...metadata.gameModes]));
      }
      if (metadata?.supportedOs) {
        existing.supportedOs = Array.from(new Set([...existing.supportedOs, ...metadata.supportedOs]));
      }
      if (metadata?.cloudAvailability) {
        for (const ca of metadata.cloudAvailability) {
          const cIdx = existing.cloudAvailability.findIndex((c) => c.serviceId === ca.serviceId);
          if (cIdx >= 0) {
            existing.cloudAvailability[cIdx] = {
              ...existing.cloudAvailability[cIdx],
              ...ca,
              compatibleStorefronts: Array.from(
                new Set([
                  ...existing.cloudAvailability[cIdx].compatibleStorefronts,
                  ...ca.compatibleStorefronts,
                ])
              ),
            };
          } else {
            existing.cloudAvailability.push(ca);
          }
        }
      }

      existing.ownershipStatus = aggregateOwnershipStatus(existing.sources);
      existing.installationStatus = aggregateInstallationStatus(existing.sources);
      existing.playtimeMinutes = existing.sources.reduce(
        (sum, s) => sum + (s.playtimeMinutes ?? 0),
        0
      );
      const latestPlayed = existing.sources
        .map((s) => s.lastPlayedAt)
        .filter((d): d is string => Boolean(d))
        .sort()
        .pop();
      if (latestPlayed) existing.lastPlayedAt = latestPlayed;
      existing.libraryUpdatedAt = now;
      updatedCount++;
    } else {
      const releaseYear = metadata?.releaseDate
        ? parseInt(metadata.releaseDate.slice(0, 4), 10) || undefined
        : undefined;

      const newEntry: GameEntry = {
        id: targetCanonicalId,
        canonicalGameId: targetCanonicalId,
        title: cleanTitle,
        normalizedTitle: normalizeGameTitle(cleanTitle, releaseType),
        releaseType,
        developer: metadata?.developer,
        publisher: metadata?.publisher,
        releaseDate: metadata?.releaseDate,
        releaseYear,
        description: metadata?.description,
        coverImage: metadata?.coverImage,
        backgroundImage: metadata?.backgroundImage,
        iconUrl: metadata?.iconUrl,
        genres: metadata?.genres ?? [],
        tags: metadata?.tags ?? [],
        gameModes: metadata?.gameModes ?? ['Single-player'],
        supportedOs: metadata?.supportedOs ?? ['Windows'],
        controllerSupport: metadata?.controllerSupport ?? 'unknown',
        officialWebsite: metadata?.officialWebsite,
        sources: [normalizedSource],
        ownershipStatus: aggregateOwnershipStatus([normalizedSource]),
        installationStatus: aggregateInstallationStatus([normalizedSource]),
        cloudAvailability: metadata?.cloudAvailability ?? [],
        playtimeMinutes: normalizedSource.playtimeMinutes ?? 0,
        lastPlayedAt: normalizedSource.lastPlayedAt,
        addedAt: now,
        isFavorite: false,
        collectionIds: [],
        backlogStatus: 'none',
        backlogPriority: 'none',
        libraryUpdatedAt: now,
      };
      gamesByCanonicalId.set(targetCanonicalId, newEntry);
      addedCount++;
    }
  }

  return {
    updatedGames: Array.from(gamesByCanonicalId.values()),
    addedCount,
    updatedCount,
  };
}
