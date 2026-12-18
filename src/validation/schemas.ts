import { z } from 'zod';

export const PlatformIdSchema = z.enum([
  'steam',
  'epic',
  'gog',
  'amazon',
  'prime_gaming',
  'ubisoft',
  'ea',
  'battlenet',
  'xbox',
  'gamepass',
  'itch',
  'humble',
  'rockstar',
  'riot',
  'bethesda',
  'psn',
  'nintendo',
  'custom',
]);

export const CloudServiceIdSchema = z.enum([
  'geforce_now',
  'xbox_cloud',
  'amazon_luna',
  'boosteroid',
]);

export const OwnershipStatusSchema = z.enum([
  'owned',
  'free_claimed',
  'subscription',
  'subscription_expired',
  'limited_offer',
  'demo',
  'unknown',
]);

export const InstallationStatusSchema = z.enum([
  'installed',
  'not_installed',
  'partially_installed',
  'unknown',
]);

export const ReleaseTypeSchema = z.enum([
  'base_game',
  'expansion',
  'dlc',
  'remaster',
  'edition',
  'demo',
]);

export const AchievementItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  unlocked: z.boolean(),
  unlockedAt: z.string().optional(),
  iconUrl: z.string().optional(),
  globalRarityPercent: z.number().optional(),
});

export const SubscriptionEntitlementSchema = z.object({
  provider: z.string(),
  planName: z.string(),
  status: z.enum(['active', 'expired', 'limited_time', 'removed_from_catalog']),
  expiresAt: z.string().optional(),
  verifiedAt: z.string(),
});

export const CloudAvailabilitySchema = z.object({
  serviceId: CloudServiceIdSchema,
  serviceName: z.string(),
  status: z.enum(['available', 'account_entitled', 'requires_subscription']),
  compatibleStorefronts: z.array(PlatformIdSchema),
  launchUrl: z.string().optional(),
  notes: z.string().optional(),
});

export const TrailerSourceTypeSchema = z.enum([
  'hls_stream',
  'direct_mp4',
  'direct_webm',
  'local_file',
  'youtube_embed',
]);

export const GameTrailerMetadataSchema = z.object({
  canonicalGameId: z.string().min(1),
  sourceType: TrailerSourceTypeSchema,
  videoUrl: z.string(),
  fallbackMp4Url: z.string().optional(),
  fallbackWebmUrl: z.string().optional(),
  posterUrl: z.string().optional(),
  heroBackgroundUrl: z.string().optional(),
  headerImageUrl: z.string().optional(),
  trailerTitle: z.string().optional(),
  sourceAttribution: z.string(),
  matchedPlatformGameId: z.string().optional(),
  verificationStatus: z.enum([
    'verified_official',
    'verified_storefront',
    'user_configured',
    'unavailable',
  ]),
  verifiedAt: z.string(),
  loop: z.boolean().optional(),
  startOffsetSeconds: z.number().optional(),
  shortDescription: z.string().optional(),
  developer: z.string().optional(),
  publisher: z.string().optional(),
  genres: z.array(z.string()).optional(),
});

export const GameSourceSchema = z.object({
  sourceId: z.string().min(1),
  platformId: PlatformIdSchema,
  platformName: z.string().min(1),
  accountId: z.string().min(1),
  accountDisplayName: z.string().optional(),
  platformGameId: z.string().min(1),
  title: z.string().min(1),
  ownershipStatus: OwnershipStatusSchema,
  ownershipEvidence: z.string().min(1),
  installationStatus: InstallationStatusSchema,
  installPath: z.string().optional(),
  executablePath: z.string().optional(),
  installSizeBytes: z.number().nonnegative().optional(),
  storePageUrl: z.string().optional(),
  launchUri: z.string().optional(),
  launchMethod: z.enum(['uri', 'executable', 'launcher', 'cloud', 'none']),
  subscriptionInfo: SubscriptionEntitlementSchema.optional(),
  playtimeMinutes: z.number().nonnegative().optional(),
  lastPlayedAt: z.string().optional(),
  achievementsUnlocked: z.number().nonnegative().optional(),
  achievementsTotal: z.number().nonnegative().optional(),
  achievementsList: z.array(AchievementItemSchema).optional(),
  lastSyncedAt: z.string(),
  confidence: z.enum([
    'verified_account',
    'verified_local_cache',
    'local_manifest_only',
    'user_manual',
  ]),
  provenance: z.string(),
  releaseType: ReleaseTypeSchema,
  originalRedeemedFrom: PlatformIdSchema.optional(),
});

export const GameEntrySchema = z.object({
  id: z.string().min(1),
  canonicalGameId: z.string().min(1),
  title: z.string().min(1),
  normalizedTitle: z.string().min(1),
  alternativeTitles: z.array(z.string()).optional(),
  edition: z.string().optional(),
  releaseType: ReleaseTypeSchema,
  developer: z.string().optional(),
  publisher: z.string().optional(),
  releaseDate: z.string().optional(),
  releaseYear: z.number().optional(),
  description: z.string().optional(),
  coverImage: z.string().optional(),
  backgroundImage: z.string().optional(),
  iconUrl: z.string().optional(),
  trailer: GameTrailerMetadataSchema.optional(),
  genres: z.array(z.string()),
  tags: z.array(z.string()),
  gameModes: z.array(z.string()),
  supportedOs: z.array(z.string()),
  controllerSupport: z.enum(['full', 'partial', 'none', 'unknown']).optional(),
  officialWebsite: z.string().optional(),
  sources: z.array(GameSourceSchema).min(1),
  ownershipStatus: OwnershipStatusSchema,
  installationStatus: InstallationStatusSchema,
  cloudAvailability: z.array(CloudAvailabilitySchema),
  playtimeMinutes: z.number().nonnegative(),
  lastPlayedAt: z.string().optional(),
  addedAt: z.string(),
  isFavorite: z.boolean(),
  collectionIds: z.array(z.string()),
  backlogStatus: z.enum([
    'none',
    'want_to_play',
    'playing',
    'on_hold',
    'completed',
    'abandoned',
  ]),
  backlogPriority: z.enum(['critical', 'high', 'medium', 'low', 'none']),
  personalRating: z.number().min(1).max(10).optional(),
  personalNotes: z.string().optional(),
  metadataSource: z.string().optional(),
  metadataUpdatedAt: z.string().optional(),
  libraryUpdatedAt: z.string(),
  manuallyMergedIds: z.array(z.string()).optional(),
  manuallySeparatedFrom: z.array(z.string()).optional(),
});

export const ManualImportRecordSchema = z.object({
  title: z.string().min(1),
  platformId: PlatformIdSchema,
  platformGameId: z.string().optional(),
  accountId: z.string().optional(),
  ownershipStatus: OwnershipStatusSchema.default('owned'),
  installationStatus: InstallationStatusSchema.default('not_installed'),
  installPath: z.string().optional(),
  executablePath: z.string().optional(),
  developer: z.string().optional(),
  publisher: z.string().optional(),
  releaseDate: z.string().optional(),
  genres: z.array(z.string()).optional(),
  coverImage: z.string().optional(),
  description: z.string().optional(),
  playtimeMinutes: z.number().nonnegative().optional(),
  subscriptionProvider: z.string().optional(),
  subscriptionStatus: z.enum(['active', 'expired', 'limited_time', 'removed_from_catalog']).optional(),
});

export const ReviewIssueCategorySchema = z.enum([
  'potential_duplicate_edition',
  'missing_install_directory',
  'missing_executable_path',
  'uncertain_local_ownership',
  'subscription_expiration_check',
  'title_encoding_artifact',
  'missing_core_metadata',
  'stale_platform_sync',
]);

export const ReviewDecisionRecordSchema = z.object({
  issueId: z.string().min(1),
  category: ReviewIssueCategorySchema,
  decision: z.enum(['approved', 'rejected', 'deferred']),
  evidenceSignature: z.string().min(1),
  affectedGameIds: z.array(z.string()),
  affectedSourceIds: z.array(z.string()),
  decidedAt: z.string().min(1),
  note: z.string().optional(),
});

export const PortableCurationBundleSchema = z.object({
  format: z.literal('ugl_portable_curation_v1'),
  exportedAt: z.string().min(1),
  schemaVersion: z.number().int().positive(),
  collections: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      description: z.string().default(''),
      coverImage: z.string().optional(),
      iconName: z.string().optional(),
      gameIds: z.array(z.string()),
      createdAt: z.string().min(1),
      updatedAt: z.string().min(1),
      isSystemPreset: z.boolean().optional(),
    })
  ),
  gameCuration: z.array(
    z.object({
      canonicalGameId: z.string().min(1),
      title: z.string().min(1),
      isFavorite: z.boolean(),
      backlogStatus: z.enum([
        'none',
        'want_to_play',
        'playing',
        'on_hold',
        'completed',
        'abandoned',
      ]),
      backlogPriority: z.enum(['critical', 'high', 'medium', 'low', 'none']),
      personalRating: z.number().min(1).max(10).optional(),
      personalNotes: z.string().optional(),
      collectionIds: z.array(z.string()),
      customTags: z.array(z.string()).optional(),
      updatedAt: z.string().min(1),
    })
  ),
  reviewDecisions: z.array(ReviewDecisionRecordSchema).default([]),
});

/**
 * Redacts tokens, API keys, passwords, cookies, and session secrets from any diagnostic string.
 */
export function redactSecrets(input: string): string {
  if (!input) return '';
  return input
    .replace(/([?&](?:key|api_key|apikey|access_token|refresh_token|token|code|secret|password|auth)=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/("(?:access_token|refresh_token|id_token|api_key|apikey|password|client_secret|secret|cookie)"\s*:\s*")[^"]+"/gi, '$1[REDACTED]"')
    .replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, '$1[REDACTED]')
    .replace(/\bAQ\.[A-Za-z0-9\-._~+/]{20,}\b/g, '[REDACTED_GEMINI_KEY]')
    .replace(/\bAIza[A-Za-z0-9\-_]{20,}\b/g, '[REDACTED_GEMINI_KEY]');
}
