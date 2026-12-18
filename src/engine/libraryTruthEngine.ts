import {
  FilesystemEntryCheck,
  GameEntry,
  GameTrailerMetadata,
  LibraryStatePayload,
  ReviewDecisionRecord,
  ReviewQueueItem,
} from '../types/models';
import { getImmediateGameTrailer } from '../services/trailerService';

export interface LibraryTruthMetrics {
  totalCanonicalGames: number;
  totalPlatformSources: number;
  verifiedAccountSourcesCount: number;
  localManifestOnlySourcesCount: number;
  manualSourcesCount: number;
  uncertainOwnershipGamesCount: number;
  activeSubscriptionsCount: number;
  expiredSubscriptionsCount: number;
  installedSourcesTotalCount: number;
  installedSourcesVerifiedCount: number;
  missingInstallDirCount: number;
  directExeVerifiedCount: number;
  launcherUriVerifiedCount: number;
  potentialDuplicatePairsCount: number;
  encodingArtifactGamesCount: number;
  missingCoverCount: number;
  missingDeveloperCount: number;
  missingDescriptionCount: number;
  backfillableMetadataGamesCount: number;
  overallTrustScorePercent: number;
}

export interface LibraryTruthSummary {
  metrics: LibraryTruthMetrics;
  reviewQueue: ReviewQueueItem[];
  unresolvedCount: number;
  resolvedCount: number;
  deferredCount: number;
}

/**
 * Strip edition suffixes (GOTY, Special Edition, Remastered, etc.) to identify
 * cross-store edition pairs without touching demos, test servers, or DLCs.
 */
export function computeEditionClusterKey(game: GameEntry): string | null {
  if (game.releaseType === 'demo' || game.releaseType === 'dlc') {
    return null;
  }
  const lower = game.title.toLowerCase();
  if (/\b(test server|playtest|beta|demo|trial|soundtrack|artbook)\b/i.test(lower)) {
    return null;
  }
  const stripped = lower
    .replace(/\?/g, ' ')
    .replace(
      /\b(game of the year edition|game of the year|goty edition|goty|special edition|definitive edition|complete edition|directors cut|director's cut|spacers choice edition|spacer's choice edition)\b/gi,
      ' '
    )
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return stripped.length >= 3 ? stripped : null;
}

/**
 * Detect corrupted punctuation replacement artifacts in storefront titles
 * (e.g. "Dragon Age: Inquisition ? Game of the Year Edition").
 */
export function suggestCleanedEncodingTitle(title: string): string | null {
  if (!title) return null;
  if (/\s+\?\s+/g.test(title)) {
    return title.replace(/\s+\?\s+/g, ' – ').replace(/\s+/g, ' ').trim();
  }
  if (/\uFFFD/.test(title)) {
    return title.replace(/\uFFFD+/g, '').replace(/\s+/g, ' ').trim();
  }
  return null;
}

/**
 * Known verified storefront cover/developer fallbacks for local EA/GOG/Amazon games
 * that lack remote cover URLs or developer strings in local manifests.
 */
export const VERIFIED_STOREFRONT_METADATA_SUPPLEMENT: Record<
  string,
  {
    developer?: string;
    publisher?: string;
    coverImage?: string;
    description?: string;
    sourceAttribution: string;
  }
> = {
  canon_dragon_age_inquisition: {
    developer: 'BioWare',
    publisher: 'Electronic Arts',
    coverImage:
      'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1222690/library_600x900.jpg',
    description:
      'When the sky opens up and rains down chaos, the world needs heroes. Become the savior of Thedas in Dragon Age: Inquisition.',
    sourceAttribution: 'Verified Official Storefront Metadata (AppID 1222690)',
  },
  canon_xcom_chimera_squad: {
    developer: 'Firaxis Games',
    publisher: '2K',
    coverImage:
      'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/882100/library_600x900.jpg',
    description:
      'XCOM: Chimera Squad delivers an all-new story and turn-based tactical combat experience in the XCOM universe.',
    sourceAttribution: 'Verified Official Storefront Metadata (AppID 882100)',
  },
  canon_in_sound_mind: {
    developer: 'We Create Stuff',
    publisher: 'Modus Games',
    description:
      'In Sound Mind is an imaginative first-person psychological horror with frenetic puzzles, unique boss fights, and original music by The Living Tombstone.',
    sourceAttribution: 'Verified Official Storefront Metadata (AppID 1119980)',
  },
  canon_onikura: {
    developer: 'Too Much Tomato',
    publisher: 'Too Much Tomato',
    description:
      'Onikura is a 2D action-platformer boss rush set in a dark fantasy Japanese world where you battle ancient spirits and gods.',
    sourceAttribution: 'Verified Official Storefront Metadata (AppID 2964200)',
  },
};

function applyDecisionState(
  item: Omit<
    ReviewQueueItem,
    'resolutionStatus' | 'resolvedAt' | 'resolutionNote' | 'evidenceChangedSinceDecision'
  >,
  decisionsMap: Map<string, ReviewDecisionRecord>
): ReviewQueueItem {
  const existingDecision = decisionsMap.get(item.issueId);
  if (!existingDecision) {
    return {
      ...item,
      resolutionStatus: 'unresolved',
    };
  }

  // Safeguard 4: Re-evaluate an item if the underlying evidence materially changes
  if (existingDecision.evidenceSignature !== item.evidenceSignature) {
    return {
      ...item,
      resolutionStatus: 'unresolved',
      evidenceChangedSinceDecision: true,
      resolutionNote: `Re-opened because underlying evidence changed since ${existingDecision.decision} decision on ${existingDecision.decidedAt.slice(0, 10)}.`,
    };
  }

  return {
    ...item,
    resolutionStatus: existingDecision.decision,
    resolvedAt: existingDecision.decidedAt,
    resolutionNote: existingDecision.note,
    evidenceChangedSinceDecision: false,
  };
}

/**
 * Pure, non-destructive analyzer that computes the Library Truth Summary and Review Queue.
 * Never mutates games, merges entries, or changes statuses automatically.
 */
export function analyzeLibraryTruth(
  state: LibraryStatePayload,
  filesystemChecksInput?: Record<string, FilesystemEntryCheck>
): LibraryTruthSummary {
  const games = state.games || [];
  const decisions = state.reviewDecisions || [];
  const fsChecks = filesystemChecksInput || state.filesystemChecks || {};

  const decisionsMap = new Map<string, ReviewDecisionRecord>();
  for (const d of decisions) {
    decisionsMap.set(d.issueId, d);
  }

  let totalPlatformSources = 0;
  let verifiedAccountSourcesCount = 0;
  let localManifestOnlySourcesCount = 0;
  let manualSourcesCount = 0;
  let uncertainOwnershipGamesCount = 0;
  let activeSubscriptionsCount = 0;
  let expiredSubscriptionsCount = 0;
  let installedSourcesTotalCount = 0;
  let installedSourcesVerifiedCount = 0;
  let missingInstallDirCount = 0;
  let directExeVerifiedCount = 0;
  let launcherUriVerifiedCount = 0;
  let encodingArtifactGamesCount = 0;
  let missingCoverCount = 0;
  let missingDeveloperCount = 0;
  let missingDescriptionCount = 0;
  let backfillableMetadataGamesCount = 0;

  const rawItems: Array<
    Omit<
      ReviewQueueItem,
      'resolutionStatus' | 'resolvedAt' | 'resolutionNote' | 'evidenceChangedSinceDecision'
    >
  > = [];

  for (const game of games) {
    if (game.ownershipStatus === 'unknown') {
      uncertainOwnershipGamesCount++;
    }
    if (!game.coverImage) missingCoverCount++;
    if (!game.developer) missingDeveloperCount++;
    if (!game.description) missingDescriptionCount++;

    // 1. Check for corrupted title encoding artifacts (e.g., "Dragon Age: Inquisition ? Game of the Year Edition")
    const cleanedTitleSuggestion = suggestCleanedEncodingTitle(game.title);
    if (cleanedTitleSuggestion && cleanedTitleSuggestion !== game.title) {
      encodingArtifactGamesCount++;
      const issueId = `rev_title_encoding_${game.canonicalGameId}`;
      const sig = `encoding:${game.canonicalGameId}:${game.title}->${cleanedTitleSuggestion}`;
      rawItems.push({
        issueId,
        category: 'title_encoding_artifact',
        severity: 'low',
        title: `Corrupted Character Artifact in "${game.title}"`,
        summary: `The imported storefront title contains a character encoding replacement artifact ("?"). You can clean the display title to "${cleanedTitleSuggestion}" while preserving its canonical ID and platform sources.`,
        evidence: [
          `Current display title: "${game.title}"`,
          `Proposed clean title: "${cleanedTitleSuggestion}"`,
          `Storefront source: ${game.sources.map((s) => `${s.platformName} (${s.platformGameId})`).join(', ')}`,
        ],
        affectedGameIds: [game.id],
        affectedSourceIds: game.sources.map((s) => s.sourceId),
        evidenceSignature: sig,
        proposedActionLabel: `Clean Title to "${cleanedTitleSuggestion}"`,
        proposedActionType: 'clean_corrupted_title',
        proposedPayload: {
          gameId: game.id,
          cleanedTitle: cleanedTitleSuggestion,
        },
      });
    }

    // 2. Check for uncertain local-only ownership
    const allLocalManifestOnly =
      game.sources.length > 0 &&
      game.sources.every((s) => s.confidence === 'local_manifest_only');
    if (game.ownershipStatus === 'unknown' || allLocalManifestOnly) {
      const issueId = `rev_uncertain_ownership_${game.canonicalGameId}`;
      const sig = `ownership:${game.canonicalGameId}:${game.ownershipStatus}:${game.sources
        .map((s) => `${s.sourceId}:${s.confidence}`)
        .join(',')}`;
      rawItems.push({
        issueId,
        category: 'uncertain_local_ownership',
        severity: 'medium',
        title: `Unverified Account Ownership for "${game.title}"`,
        summary: `This game was discovered via local installation manifests without a matching online storefront entitlement record. UGL does not assume permanent ownership from local files alone.`,
        evidence: game.sources.map(
          (s) =>
            `${s.platformName}: confidence="${s.confidence}", status="${s.ownershipStatus}", evidence="${s.ownershipEvidence}"`
        ),
        affectedGameIds: [game.id],
        affectedSourceIds: game.sources.map((s) => s.sourceId),
        evidenceSignature: sig,
        proposedActionLabel: 'Confirm Owned Entitlement',
        proposedActionType: 'confirm_local_ownership_status',
        proposedPayload: {
          gameId: game.id,
          confirmedStatus: 'owned',
        },
      });
    }

    // 3. Check if missing metadata can be safely backfilled from verified local trailer/storefront cache
    const trailerMeta: GameTrailerMetadata | null = getImmediateGameTrailer(game);
    const supp = VERIFIED_STOREFRONT_METADATA_SUPPLEMENT[game.canonicalGameId];
    const backfillCover = !game.coverImage
      ? supp?.coverImage || trailerMeta?.headerImageUrl || trailerMeta?.posterUrl
      : undefined;
    const backfillDev = !game.developer
      ? supp?.developer || trailerMeta?.developer
      : undefined;
    const backfillPub = !game.publisher
      ? supp?.publisher || trailerMeta?.publisher
      : undefined;
    const backfillDesc = !game.description
      ? supp?.description || trailerMeta?.shortDescription
      : undefined;

    if (backfillCover || backfillDev || backfillDesc) {
      backfillableMetadataGamesCount++;
      const missingFields: string[] = [];
      if (backfillCover) missingFields.push('Cover Image');
      if (backfillDev) missingFields.push(`Developer (${backfillDev})`);
      if (backfillDesc) missingFields.push('Synopsis Description');

      const attribution =
        supp?.sourceAttribution ||
        trailerMeta?.sourceAttribution ||
        'Verified Storefront Cache';
      const issueId = `rev_metadata_backfill_${game.canonicalGameId}`;
      const sig = `meta:${game.canonicalGameId}:cover=${Boolean(backfillCover)}:dev=${Boolean(
        backfillDev
      )}:desc=${Boolean(backfillDesc)}`;

      rawItems.push({
        issueId,
        category: 'missing_core_metadata',
        severity: 'low',
        title: `Missing ${missingFields.join(' & ')} for "${game.title}"`,
        summary: `Local launcher manifest for "${game.title}" omitted ${missingFields.join(
          ', '
        )}, but verified storefront metadata is available in cache.`,
        evidence: [
          `Missing fields in local record: ${missingFields.join(', ')}`,
          `Verified cache source: ${attribution}`,
        ],
        affectedGameIds: [game.id],
        affectedSourceIds: game.sources.map((s) => s.sourceId),
        evidenceSignature: sig,
        proposedActionLabel: `Backfill ${missingFields.join(' & ')}`,
        proposedActionType: 'backfill_metadata_from_cache',
        proposedPayload: {
          gameId: game.id,
          coverImage: backfillCover,
          developer: backfillDev,
          publisher: backfillPub,
          description: backfillDesc,
          sourceAttribution: attribution,
        },
      });
    }

    // 4. Inspect each platform source for confidence, subscriptions, and filesystem verification
    for (const s of game.sources) {
      totalPlatformSources++;
      if (s.confidence === 'verified_account' || s.confidence === 'verified_local_cache') {
        verifiedAccountSourcesCount++;
      } else if (s.confidence === 'local_manifest_only') {
        localManifestOnlySourcesCount++;
      } else if (s.confidence === 'user_manual') {
        manualSourcesCount++;
      }

      if (s.ownershipStatus === 'subscription' || s.subscriptionInfo?.status === 'active') {
        activeSubscriptionsCount++;
      }
      if (
        s.ownershipStatus === 'subscription_expired' ||
        s.subscriptionInfo?.status === 'expired' ||
        s.subscriptionInfo?.status === 'removed_from_catalog'
      ) {
        expiredSubscriptionsCount++;
        const issueId = `rev_sub_expired_${s.sourceId}`;
        const sig = `sub_exp:${s.sourceId}:${s.ownershipStatus}:${s.subscriptionInfo?.status}`;
        rawItems.push({
          issueId,
          category: 'subscription_expiration_check',
          severity: 'medium',
          title: `Expired Subscription Entitlement for "${game.title}" (${s.platformName})`,
          summary: `Subscription access through ${
            s.subscriptionInfo?.planName || s.platformName
          } is marked expired. The game remains in your catalog history but cannot be launched unless renewed or purchased.`,
          evidence: [
            `Platform: ${s.platformName} (${s.platformGameId})`,
            `Subscription status: ${s.subscriptionInfo?.status || s.ownershipStatus}`,
            `Evidence: ${s.ownershipEvidence}`,
          ],
          affectedGameIds: [game.id],
          affectedSourceIds: [s.sourceId],
          evidenceSignature: sig,
          proposedActionLabel: 'Acknowledge Expired Subscription',
          proposedActionType: 'manual_inspect',
          proposedPayload: { gameId: game.id, sourceId: s.sourceId },
        });
      }

      if (s.installationStatus === 'installed') {
        installedSourcesTotalCount++;
        const fsCheck = fsChecks[s.sourceId];

        if (fsCheck) {
          if (!fsCheck.installPathExists) {
            missingInstallDirCount++;
            const issueId = `rev_missing_dir_${s.sourceId}`;
            const sig = `missing_dir:${s.sourceId}:${s.installPath || 'none'}:exists=false`;
            rawItems.push({
              issueId,
              category: 'missing_install_directory',
              severity: 'high',
              title: `Missing Installation Directory for "${game.title}" (${s.platformName})`,
              summary: `${s.platformName} manifest reports "${game.title}" as installed at "${
                s.installPath || 'Unknown path'
              }", but that folder does not exist on disk. Its ownership record (${
                s.ownershipStatus
              }) is unaffected.`,
              evidence: [
                `Platform source: ${s.platformName} (${s.sourceId})`,
                `Recorded installPath: "${s.installPath || 'None'}"`,
                `Filesystem verification at ${fsCheck.checkedAt.slice(0, 19)}Z: Directory not found on disk`,
                `Provenance: ${s.provenance} (${s.ownershipEvidence})`,
              ],
              affectedGameIds: [game.id],
              affectedSourceIds: [s.sourceId],
              evidenceSignature: sig,
              proposedActionLabel: 'Mark as Not Installed (Keep Owned Record)',
              proposedActionType: 'mark_source_not_installed',
              proposedPayload: {
                gameId: game.id,
                sourceId: s.sourceId,
                previousInstallPath: s.installPath,
              },
            });
          } else {
            installedSourcesVerifiedCount++;
            if (fsCheck.executablePathExists) {
              directExeVerifiedCount++;
            } else {
              if (s.launchUri) {
                launcherUriVerifiedCount++;
              }
              // If Rust discovered a real .exe inside the install directory, offer to link it!
              if (fsCheck.discoveredExecutables && fsCheck.discoveredExecutables.length > 0) {
                const bestExe = fsCheck.discoveredExecutables[0];
                const issueId = `rev_discovered_exe_${s.sourceId}`;
                const sig = `disc_exe:${s.sourceId}:current=${s.executablePath || 'none'}:found=${bestExe}`;
                rawItems.push({
                  issueId,
                  category: 'missing_executable_path',
                  severity: s.launchUri ? 'low' : 'medium',
                  title: `Verified Executable Discovered for "${game.title}" (${s.platformName})`,
                  summary: s.launchUri
                    ? `"${game.title}" launches via ${s.platformName} protocol URI (${s.launchUri}), and a verified local executable was also located on disk for direct launching.`
                    : `Recorded executable path was missing or outdated, but a verified executable was found inside "${s.installPath}".`,
                  evidence: [
                    `Verified install directory: "${s.installPath}"`,
                    `Current recorded executablePath: "${s.executablePath || 'None'}"`,
                    `Verified executable on disk: "${bestExe}"`,
                    s.launchUri
                      ? `Launcher URI fallback: "${s.launchUri}" (Available)`
                      : `Launcher URI fallback: None (Requires direct executable)`,
                  ],
                  affectedGameIds: [game.id],
                  affectedSourceIds: [s.sourceId],
                  evidenceSignature: sig,
                  proposedActionLabel: `Link Verified Executable (${bestExe.split('\\').pop()})`,
                  proposedActionType: 'assign_discovered_executable',
                  proposedPayload: {
                    gameId: game.id,
                    sourceId: s.sourceId,
                    executablePath: bestExe,
                  },
                });
              }
            }
          }
        } else {
          // Before native filesystem check runs, count protocol URI vs exe from source metadata
          if (s.executablePath) {
            directExeVerifiedCount++;
          } else if (s.launchUri) {
            launcherUriVerifiedCount++;
          }
        }
      }
    }
  }

  // 5. Detect Cross-Store Potential Duplicate / Edition Clusters (Never auto-merged!)
  const clusters = new Map<string, GameEntry[]>();
  for (const game of games) {
    const key = computeEditionClusterKey(game);
    if (!key) continue;
    const arr = clusters.get(key) || [];
    arr.push(game);
    clusters.set(key, arr);
  }

  let potentialDuplicatePairsCount = 0;
  for (const [clusterKey, group] of clusters.entries()) {
    if (group.length < 2) continue;
    const sortedGroup = [...group].sort((a, b) => {
      // Prefer installed or base_game as primary candidate
      const aScore = (a.installationStatus === 'installed' ? 2 : 0) + (a.releaseType === 'base_game' ? 1 : 0);
      const bScore = (b.installationStatus === 'installed' ? 2 : 0) + (b.releaseType === 'base_game' ? 1 : 0);
      return bScore - aScore || a.title.localeCompare(b.title);
    });

    const primary = sortedGroup[0];
    for (let i = 1; i < sortedGroup.length; i++) {
      const secondary = sortedGroup[i];
      // Skip if user previously split these exact games manually
      if (
        primary.manuallySeparatedFrom?.includes(secondary.canonicalGameId) ||
        secondary.manuallySeparatedFrom?.includes(primary.canonicalGameId)
      ) {
        continue;
      }

      potentialDuplicatePairsCount++;
      const pairIds = [primary.canonicalGameId, secondary.canonicalGameId].sort();
      const issueId = `rev_dup_edition_${pairIds[0]}__${pairIds[1]}`;
      const sig = `dup:${pairIds[0]}:${pairIds[1]}:${primary.sources
        .map((s) => s.sourceId)
        .sort()
        .join(',')}:${secondary.sources
        .map((s) => s.sourceId)
        .sort()
        .join(',')}`;

      rawItems.push({
        issueId,
        category: 'potential_duplicate_edition',
        severity: 'medium',
        title: `Related Editions Across Storefronts: "${primary.title}" & "${secondary.title}"`,
        summary: `These two catalog entries share the base title "${clusterKey}" across different storefronts (${primary.sources
          .map((s) => s.platformName)
          .join(', ')} vs. ${secondary.sources
          .map((s) => s.platformName)
          .join(
            ', '
          )}). Because their edition classifications differ (${primary.releaseType} vs. ${secondary.releaseType}), UGL kept them separate. You can keep them separate permanently or merge them into one unified entry.`,
        evidence: [
          `Primary Entry: "${primary.title}" [${primary.releaseType}] — ${primary.sources
            .map((s) => `${s.platformName} (${s.installationStatus}, ${s.ownershipStatus})`)
            .join(', ')}`,
          `Secondary Entry: "${secondary.title}" [${secondary.releaseType}] — ${secondary.sources
            .map((s) => `${s.platformName} (${s.installationStatus}, ${s.ownershipStatus})`)
            .join(', ')}`,
          `Safety Guarantee: Merging preserves all platform sources, install paths, notes, favorites, collections, and trailers, and can be undone from the Audit Trail.`,
        ],
        affectedGameIds: [primary.id, secondary.id],
        affectedSourceIds: [
          ...primary.sources.map((s) => s.sourceId),
          ...secondary.sources.map((s) => s.sourceId),
        ],
        evidenceSignature: sig,
        proposedActionLabel: `Merge into "${primary.title}"`,
        proposedActionType: 'merge_games',
        proposedPayload: {
          primaryGameId: primary.id,
          secondaryGameId: secondary.id,
        },
      });
    }
  }

  // Apply persisted user decisions and sort unresolved high-severity items first
  const severityRank: Record<ReviewQueueItem['severity'], number> = {
    high: 0,
    medium: 1,
    low: 2,
  };
  const statusRank: Record<ReviewQueueItem['resolutionStatus'], number> = {
    unresolved: 0,
    deferred: 1,
    approved: 2,
    rejected: 3,
  };

  const reviewQueue = rawItems
    .map((item) => applyDecisionState(item, decisionsMap))
    .sort(
      (a, b) =>
        statusRank[a.resolutionStatus] - statusRank[b.resolutionStatus] ||
        severityRank[a.severity] - severityRank[b.severity] ||
        a.title.localeCompare(b.title)
    );

  const unresolvedCount = reviewQueue.filter((i) => i.resolutionStatus === 'unresolved').length;
  const resolvedCount = reviewQueue.filter(
    (i) => i.resolutionStatus === 'approved' || i.resolutionStatus === 'rejected'
  ).length;
  const deferredCount = reviewQueue.filter((i) => i.resolutionStatus === 'deferred').length;

  // Compute transparent trust score
  const ownershipRatio =
    totalPlatformSources > 0 ? verifiedAccountSourcesCount / totalPlatformSources : 1;
  const installVerifyRatio =
    installedSourcesTotalCount > 0
      ? (installedSourcesTotalCount - missingInstallDirCount) / installedSourcesTotalCount
      : 1;
  const highSeverityUnresolved = reviewQueue.filter(
    (i) => i.resolutionStatus === 'unresolved' && i.severity === 'high'
  ).length;

  const rawScore =
    ownershipRatio * 60 +
    installVerifyRatio * 30 +
    Math.max(0, 10 - highSeverityUnresolved * 5 - Math.min(5, unresolvedCount * 0.5));
  const overallTrustScorePercent = Math.max(0, Math.min(100, Math.round(rawScore)));

  return {
    metrics: {
      totalCanonicalGames: games.length,
      totalPlatformSources,
      verifiedAccountSourcesCount,
      localManifestOnlySourcesCount,
      manualSourcesCount,
      uncertainOwnershipGamesCount,
      activeSubscriptionsCount,
      expiredSubscriptionsCount,
      installedSourcesTotalCount,
      installedSourcesVerifiedCount,
      missingInstallDirCount,
      directExeVerifiedCount,
      launcherUriVerifiedCount,
      potentialDuplicatePairsCount,
      encodingArtifactGamesCount,
      missingCoverCount,
      missingDeveloperCount,
      missingDescriptionCount,
      backfillableMetadataGamesCount,
      overallTrustScorePercent,
    },
    reviewQueue,
    unresolvedCount,
    resolvedCount,
    deferredCount,
  };
}
