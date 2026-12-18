export type PlatformId =
  | 'steam'
  | 'epic'
  | 'gog'
  | 'amazon'
  | 'prime_gaming'
  | 'ubisoft'
  | 'ea'
  | 'battlenet'
  | 'xbox'
  | 'gamepass'
  | 'itch'
  | 'humble'
  | 'rockstar'
  | 'riot'
  | 'bethesda'
  | 'psn'
  | 'nintendo'
  | 'custom';

export type CloudServiceId =
  | 'geforce_now'
  | 'xbox_cloud'
  | 'amazon_luna'
  | 'boosteroid';

export type OwnershipStatus =
  | 'owned'
  | 'free_claimed'
  | 'subscription'
  | 'subscription_expired'
  | 'limited_offer'
  | 'demo'
  | 'unknown';

export type InstallationStatus =
  | 'installed'
  | 'not_installed'
  | 'partially_installed'
  | 'unknown';

export type PlatformSyncStatus =
  | 'not_connected'
  | 'connected'
  | 'syncing'
  | 'synchronized'
  | 'partially_synchronized'
  | 'auth_expired'
  | 'temporarily_unavailable'
  | 'unsupported'
  | 'failed';

export type IntegrationCapabilityLabel =
  | 'Full supported import'
  | 'Partial import'
  | 'Local detection only'
  | 'Manual import'
  | 'Unsupported';

export type BacklogStatus =
  | 'none'
  | 'want_to_play'
  | 'playing'
  | 'on_hold'
  | 'completed'
  | 'abandoned';

export type BacklogPriority = 'critical' | 'high' | 'medium' | 'low' | 'none';

export type ReleaseType =
  | 'base_game'
  | 'expansion'
  | 'dlc'
  | 'remaster'
  | 'edition'
  | 'demo';

export interface AchievementItem {
  id: string;
  name: string;
  description: string;
  unlocked: boolean;
  unlockedAt?: string;
  iconUrl?: string;
  globalRarityPercent?: number;
}

export interface SubscriptionEntitlement {
  provider: string;
  planName: string;
  status: 'active' | 'expired' | 'limited_time' | 'removed_from_catalog';
  expiresAt?: string;
  verifiedAt: string;
}

export interface CloudAvailability {
  serviceId: CloudServiceId;
  serviceName: string;
  status: 'available' | 'account_entitled' | 'requires_subscription';
  compatibleStorefronts: PlatformId[];
  launchUrl?: string;
  notes?: string;
}

export type TrailerSourceType =
  | 'hls_stream'
  | 'direct_mp4'
  | 'direct_webm'
  | 'local_file'
  | 'youtube_embed';

export interface GameTrailerMetadata {
  canonicalGameId: string;
  sourceType: TrailerSourceType;
  videoUrl: string;
  fallbackMp4Url?: string;
  fallbackWebmUrl?: string;
  posterUrl?: string;
  heroBackgroundUrl?: string;
  headerImageUrl?: string;
  trailerTitle?: string;
  sourceAttribution: string;
  matchedPlatformGameId?: string;
  verificationStatus:
    | 'verified_official'
    | 'verified_storefront'
    | 'user_configured'
    | 'unavailable';
  verifiedAt: string;
  loop?: boolean;
  startOffsetSeconds?: number;
  shortDescription?: string;
  developer?: string;
  publisher?: string;
  genres?: string[];
}

export interface GameSource {
  sourceId: string;
  platformId: PlatformId;
  platformName: string;
  accountId: string;
  accountDisplayName?: string;
  platformGameId: string;
  title: string;

  ownershipStatus: OwnershipStatus;
  ownershipEvidence: string;

  installationStatus: InstallationStatus;
  installPath?: string;
  executablePath?: string;
  installSizeBytes?: number;

  storePageUrl?: string;
  launchUri?: string;
  launchMethod: 'uri' | 'executable' | 'launcher' | 'cloud' | 'none';

  subscriptionInfo?: SubscriptionEntitlement;

  playtimeMinutes?: number;
  lastPlayedAt?: string;

  achievementsUnlocked?: number;
  achievementsTotal?: number;
  achievementsList?: AchievementItem[];

  lastSyncedAt: string;
  confidence:
    | 'verified_account'
    | 'verified_local_cache'
    | 'local_manifest_only'
    | 'user_manual';
  provenance: string;
  releaseType: ReleaseType;
  originalRedeemedFrom?: PlatformId;
}

export interface GameEntry {
  id: string;
  canonicalGameId: string;

  title: string;
  normalizedTitle: string;
  alternativeTitles?: string[];
  edition?: string;
  releaseType: ReleaseType;

  developer?: string;
  publisher?: string;
  releaseDate?: string;
  releaseYear?: number;
  description?: string;

  coverImage?: string;
  backgroundImage?: string;
  iconUrl?: string;
  trailer?: GameTrailerMetadata;

  genres: string[];
  tags: string[];
  gameModes: string[]; // e.g., ["Single-player", "Multiplayer", "Co-op"]
  supportedOs: string[]; // e.g., ["Windows", "macOS", "Linux"]
  controllerSupport?: 'full' | 'partial' | 'none' | 'unknown';
  officialWebsite?: string;

  sources: GameSource[];

  ownershipStatus: OwnershipStatus;
  installationStatus: InstallationStatus;

  cloudAvailability: CloudAvailability[];

  playtimeMinutes: number;
  lastPlayedAt?: string;
  addedAt: string;

  isFavorite: boolean;
  collectionIds: string[];

  backlogStatus: BacklogStatus;
  backlogPriority: BacklogPriority;
  personalRating?: number; // 1 to 10
  personalNotes?: string;

  metadataSource?: string;
  metadataUpdatedAt?: string;
  libraryUpdatedAt: string;
  manuallyMergedIds?: string[];
  manuallySeparatedFrom?: string[];
}

export interface PlatformCapabilityReport {
  platformId: PlatformId;
  platformName: string;
  priorityTier: 1 | 2 | 3;
  category: 'pc_store' | 'subscription' | 'console' | 'cloud';
  capabilityLabel: IntegrationCapabilityLabel;
  syncStatus: PlatformSyncStatus;
  authStatus: 'authenticated' | 'not_connected' | 'expired' | 'local_session_detected' | 'not_supported';
  accountId?: string;
  accountDisplayName?: string;
  supportsUninstalledGames: boolean;
  supportsOwnershipVerification: boolean;
  supportsSubscriptionDistinction: boolean;
  supportsPlaytimeAndAchievements: boolean;
  supportsDirectLaunch: boolean;
  authMethodDescription: string;
  retrievalMethodDescription: string;
  knownLimitations: string[];
  setupInstructions: string[];
  lastSuccessfulSyncAt?: string;
  lastAttemptedSyncAt?: string;
  importedGamesCount: number;
  installedGamesCount: number;
  uninstalledGamesCount: number;
  lastErrorMessage?: string;
  isCompleteData: boolean;
}

export interface SyncReport {
  id: string;
  platformId: PlatformId | 'all';
  platformName: string;
  operation: 'account_sync' | 'local_detection' | 'metadata_enrichment' | 'manual_import' | 'oauth_connect';
  startedAt: string;
  completedAt: string;
  status: 'success' | 'partial' | 'failed';
  isCompleteData: boolean;
  gamesFound: number;
  gamesAdded: number;
  gamesUpdated: number;
  gamesSkipped?: number;
  errorsCount?: number;
  provenanceSummary?: string;
  uninstalledGamesCount: number;
  installedGamesCount: number;
  message: string;
  errorDetails?: string;
}

export type ReviewIssueCategory =
  | 'potential_duplicate_edition'
  | 'missing_install_directory'
  | 'missing_executable_path'
  | 'uncertain_local_ownership'
  | 'subscription_expiration_check'
  | 'title_encoding_artifact'
  | 'missing_core_metadata'
  | 'stale_platform_sync';

export type ReviewResolutionStatus = 'unresolved' | 'approved' | 'rejected' | 'deferred';

export type ReviewProposedActionType =
  | 'merge_games'
  | 'mark_source_not_installed'
  | 'assign_discovered_executable'
  | 'confirm_local_ownership_status'
  | 'clean_corrupted_title'
  | 'backfill_metadata_from_cache'
  | 'retry_platform_sync'
  | 'manual_inspect';

export interface ReviewQueueItem {
  issueId: string;
  category: ReviewIssueCategory;
  severity: 'high' | 'medium' | 'low';
  title: string;
  summary: string;
  evidence: string[];
  affectedGameIds: string[];
  affectedSourceIds: string[];
  evidenceSignature: string;
  proposedActionLabel: string;
  proposedActionType: ReviewProposedActionType;
  proposedPayload?: Record<string, any>;
  resolutionStatus: ReviewResolutionStatus;
  resolvedAt?: string;
  resolutionNote?: string;
  evidenceChangedSinceDecision?: boolean;
}

export interface ReviewDecisionRecord {
  issueId: string;
  category: ReviewIssueCategory;
  decision: 'approved' | 'rejected' | 'deferred';
  evidenceSignature: string;
  affectedGameIds: string[];
  affectedSourceIds: string[];
  decidedAt: string;
  note?: string;
}

export type AuditOperationType =
  | 'merge_games'
  | 'undo_merge_games'
  | 'split_game'
  | 'review_approved'
  | 'review_rejected'
  | 'review_deferred'
  | 'status_correction'
  | 'metadata_update'
  | 'curation_import'
  | 'database_restore';

export interface AuditTrailEntry {
  id: string;
  timestamp: string;
  actor: 'user' | 'system';
  operation: AuditOperationType;
  targetGameIds: string[];
  summary: string;
  evidence: string;
  beforeSnapshot?: Record<string, any>;
  afterSnapshot?: Record<string, any>;
  isReversible?: boolean;
  reversedAt?: string;
}

export interface FilesystemEntryCheck {
  sourceId: string;
  gameId: string;
  platformId: PlatformId;
  installPath?: string;
  installPathExists: boolean;
  executablePath?: string;
  executablePathExists: boolean;
  discoveredExecutables: string[];
  launchCapability:
    | 'direct_exe_verified'
    | 'launcher_uri_verified'
    | 'missing_install_dir'
    | 'missing_launch_target'
    | 'not_installed';
  checkedAt: string;
}

export interface RestoreConflictItem {
  gameId: string;
  title: string;
  field: 'isFavorite' | 'backlogStatus' | 'personalRating' | 'personalNotes' | 'collections';
  liveValue: string;
  backupValue: string;
  liveUpdatedAt?: string;
  backupUpdatedAt?: string;
}

export interface RestorePreviewReport {
  backupPath: string;
  integrityOk: boolean;
  integrityMessage: string;
  schemaVersion: number;
  requiresMigration: boolean;
  backupGameCount: number;
  liveGameCount: number;
  gamesToAddCount: number;
  gamesToUpdateCount: number;
  gamesUnchangedCount: number;
  collectionsInBackup: number;
  favoritesInBackup: number;
  newerLiveRecordsCount: number;
  conflicts: RestoreConflictItem[];
  canRestore: boolean;
  warnings: string[];
}

export interface PortableCurationBundle {
  format: 'ugl_portable_curation_v1';
  exportedAt: string;
  schemaVersion: number;
  collections: GameCollection[];
  gameCuration: Array<{
    canonicalGameId: string;
    title: string;
    isFavorite: boolean;
    backlogStatus: BacklogStatus;
    backlogPriority: BacklogPriority;
    personalRating?: number;
    personalNotes?: string;
    collectionIds: string[];
    customTags?: string[];
    updatedAt: string;
  }>;
  reviewDecisions: ReviewDecisionRecord[];
}

export interface PortableCurationPreview {
  valid: boolean;
  exportedAt?: string;
  collectionsToAdd: number;
  collectionsToUpdate: number;
  gamesMatchedInLibrary: number;
  gamesUnmatchedInLibrary: number;
  curationUpdatesCount: number;
  conflicts: RestoreConflictItem[];
  warnings: string[];
}

export interface DiagnosticLog {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  platformId?: PlatformId | 'system';
  operation: string;
  message: string;
  redactedContext?: string;
}

export interface GameCollection {
  id: string;
  name: string;
  description: string;
  coverImage?: string;
  iconName?: string;
  gameIds: string[];
  createdAt: string;
  updatedAt: string;
  isSystemPreset?: boolean;
}

export interface ConsoleModePreferences {
  autoFullscreen: boolean;
  dynamicBackgroundTransitions: boolean;
  backgroundBlur: 'subtle' | 'cinematic' | 'none';
  animationIntensity: 'standard' | 'reduced' | 'off';
  defaultSection: 'home' | 'games' | 'library' | 'collections';
  entryShortcut: 'Ctrl+Shift+P' | 'F11' | 'none';
  exitShortcut: 'Escape' | 'Backspace' | 'Ctrl+Shift+P';
  buttonPromptStyle: 'auto' | 'playstation' | 'xbox' | 'generic';
  soundEffectsEnabled?: boolean;
  soundVolume?: number; // 0 to 100
  navigationSoundVolume?: number; // 0 to 100
  ambientAudioEnabled?: boolean;
  ambientSoundVolume?: number; // 0 to 100
  homeButtonToggleEnabled?: boolean;
  lastSelectedGameId?: string;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  accentColor: 'indigo' | 'emerald' | 'rose' | 'amber' | 'cyan' | 'violet';
  defaultLibraryView: 'grid_large' | 'grid_compact' | 'list_detailed';
  cardSize: 'small' | 'medium' | 'large';
  defaultSortBy:
    | 'title_asc'
    | 'recently_added'
    | 'recently_played'
    | 'playtime_desc'
    | 'release_date_desc'
    | 'platform'
    | 'installation_status';
  preferredLaunchBehavior: 'ask' | 'prefer_installed_exe' | 'prefer_launcher_uri';
  autoSyncOnStartup: boolean;
  autoSyncIntervalMinutes: number; // 0 = disabled, 30, 60, 180, 360
  enableLocalGameDetection: boolean;
  customGameFolders: string[];
  excludedFolders: string[];
  enabledPlatforms: Record<PlatformId, boolean>;
  metadataProvider: 'steam_gog_builtin' | 'rawg' | 'igdb' | 'steamgriddb';
  launchAtWindowsStartup: boolean;
  minimizeToSystemTray: boolean;
  offlineMode: boolean;
  privacyHideAccountIds: boolean;
  dataDirectoryPath: string;
  consoleMode?: ConsoleModePreferences;
}

export interface LibraryStatePayload {
  games: GameEntry[];
  platforms: PlatformCapabilityReport[];
  collections: GameCollection[];
  syncHistory: SyncReport[];
  diagnosticLogs: DiagnosticLog[];
  settings: AppSettings;
  databasePath: string;
  isNativeDesktop: boolean;
  reviewDecisions?: ReviewDecisionRecord[];
  auditTrail?: AuditTrailEntry[];
  filesystemChecks?: Record<string, FilesystemEntryCheck>;
}
