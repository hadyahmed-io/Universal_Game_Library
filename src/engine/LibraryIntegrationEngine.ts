import {
  AppSettings,
  AuditOperationType,
  AuditTrailEntry,
  BacklogPriority,
  BacklogStatus,
  CloudAvailability,
  DiagnosticLog,
  FilesystemEntryCheck,
  GameCollection,
  GameEntry,
  GameSource,
  InstallationStatus,
  LibraryStatePayload,
  OwnershipStatus,
  PlatformCapabilityReport,
  PlatformId,
  PortableCurationBundle,
  PortableCurationPreview,
  ReleaseType,
  RestoreConflictItem,
  ReviewDecisionRecord,
  ReviewQueueItem,
  SyncReport,
} from '../types/models';
import {
  cleanDisplayTitle,
  detectReleaseType,
  normalizeGameTitle,
  resolveCanonicalGameId,
  upsertSourcesIntoLibrary,
  aggregateOwnershipStatus,
  aggregateInstallationStatus,
} from './deduplication';
import { enrichGameWithCloudCompatibility } from './cloudCatalog';
import { DEFAULT_PLATFORM_CAPABILITIES } from './platformCapabilities';
import {
  ManualImportRecordSchema,
  PortableCurationBundleSchema,
  redactSecrets,
} from '../validation/schemas';

export interface ImportedSourceBundle {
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
}

export interface ConnectorSyncResult {
  platformId: PlatformId;
  accountId: string;
  accountDisplayName?: string;
  isCompleteData: boolean;
  items: ImportedSourceBundle[];
  warnings?: string[];
}

export interface PlatformConnector {
  readonly platformId: PlatformId;
  readonly platformName: string;
  readonly supportsAutomatedImport: boolean;
  readonly supportsUninstalledGames: boolean;

  authenticate(credentials?: Record<string, string>): Promise<{
    authenticated: boolean;
    accountId: string;
    accountDisplayName?: string;
    message: string;
  }>;

  synchronizeLibrary(options?: {
    credentials?: Record<string, string>;
    signal?: AbortSignal;
  }): Promise<ConnectorSyncResult>;

  buildLaunchCommand(source: GameSource, preferredBehavior: AppSettings['preferredLaunchBehavior']): {
    canLaunch: boolean;
    method: 'uri' | 'executable' | 'launcher' | 'cloud' | 'none';
    target: string;
    fallbackStoreUrl?: string;
    explanation: string;
  };
}

/**
 * Base abstract connector providing common launch & validation helpers.
 */
abstract class BasePlatformConnector implements PlatformConnector {
  abstract readonly platformId: PlatformId;
  abstract readonly platformName: string;
  abstract readonly supportsAutomatedImport: boolean;
  abstract readonly supportsUninstalledGames: boolean;

  protected customProvider?: () => Promise<ConnectorSyncResult>;

  public setSyncProvider(provider: () => Promise<ConnectorSyncResult>) {
    this.customProvider = provider;
  }

  async authenticate(credentials?: Record<string, string>) {
    if (credentials?.simulateAuthError) {
      throw new Error(`Authentication rejected by ${this.platformName}: Invalid or expired token`);
    }
    const accountId = credentials?.accountId || `${this.platformId}_local_account`;
    return {
      authenticated: true,
      accountId,
      accountDisplayName: credentials?.accountDisplayName || accountId,
      message: `Connected to ${this.platformName}`,
    };
  }

  async synchronizeLibrary(options?: {
    credentials?: Record<string, string>;
    signal?: AbortSignal;
  }): Promise<ConnectorSyncResult> {
    if (options?.signal?.aborted) {
      throw new Error(`Synchronization cancelled for ${this.platformName}`);
    }
    if (options?.credentials?.simulateNetworkError) {
      throw new Error(`Network failure while contacting ${this.platformName} API endpoint`);
    }
    if (options?.credentials?.simulateAuthExpired) {
      const err = new Error(`Authentication session expired for ${this.platformName}`);
      (err as any).code = 'AUTH_EXPIRED';
      throw err;
    }
    if (this.customProvider) {
      return await this.customProvider();
    }
    return {
      platformId: this.platformId,
      accountId: options?.credentials?.accountId || `${this.platformId}_default`,
      isCompleteData: this.supportsUninstalledGames,
      items: [],
    };
  }

  buildLaunchCommand(
    source: GameSource,
    preferredBehavior: AppSettings['preferredLaunchBehavior']
  ): {
    canLaunch: boolean;
    method: 'uri' | 'executable' | 'launcher' | 'cloud' | 'none';
    target: string;
    fallbackStoreUrl?: string;
    explanation: string;
  } {
    if (source.installationStatus !== 'installed') {
      return {
        canLaunch: false,
        method: 'none',
        target: '',
        fallbackStoreUrl: source.storePageUrl || source.launchUri,
        explanation: `${source.title} is not currently installed on this computer (${this.platformName}). Use the platform launcher to install it first.`,
      };
    }

    if (
      preferredBehavior === 'prefer_installed_exe' &&
      source.executablePath &&
      source.executablePath.trim().length > 0
    ) {
      return {
        canLaunch: true,
        method: 'executable',
        target: source.executablePath,
        fallbackStoreUrl: source.storePageUrl,
        explanation: `Launching verified executable: ${source.executablePath}`,
      };
    }

    if (source.launchUri) {
      return {
        canLaunch: true,
        method: 'uri',
        target: source.launchUri,
        fallbackStoreUrl: source.storePageUrl,
        explanation: `Launching via ${this.platformName} protocol URI: ${source.launchUri}`,
      };
    }

    if (source.executablePath) {
      return {
        canLaunch: true,
        method: 'executable',
        target: source.executablePath,
        fallbackStoreUrl: source.storePageUrl,
        explanation: `Launching executable: ${source.executablePath}`,
      };
    }

    return {
      canLaunch: false,
      method: 'none',
      target: '',
      fallbackStoreUrl: source.storePageUrl,
      explanation: `No verified executable or launch URI found for ${source.title} on ${this.platformName}.`,
    };
  }
}

export class SteamConnector extends BasePlatformConnector {
  readonly platformId = 'steam' as const;
  readonly platformName = 'Steam';
  readonly supportsAutomatedImport = true;
  readonly supportsUninstalledGames = true;
}

export class GOGConnector extends BasePlatformConnector {
  readonly platformId = 'gog' as const;
  readonly platformName = 'GOG.com & GOG Galaxy';
  readonly supportsAutomatedImport = true;
  readonly supportsUninstalledGames = true;
}

export class EpicGamesConnector extends BasePlatformConnector {
  readonly platformId = 'epic' as const;
  readonly platformName = 'Epic Games Store';
  readonly supportsAutomatedImport = true;
  readonly supportsUninstalledGames = true;
}

export class AmazonGamesConnector extends BasePlatformConnector {
  readonly platformId = 'amazon' as const;
  readonly platformName = 'Amazon Games';
  readonly supportsAutomatedImport = true;
  readonly supportsUninstalledGames = true;
}

export class PrimeGamingConnector extends BasePlatformConnector {
  readonly platformId = 'prime_gaming' as const;
  readonly platformName = 'Amazon Prime Gaming';
  readonly supportsAutomatedImport = true;
  readonly supportsUninstalledGames = true;
}

export class UbisoftConnector extends BasePlatformConnector {
  readonly platformId = 'ubisoft' as const;
  readonly platformName = 'Ubisoft Connect';
  readonly supportsAutomatedImport = true;
  readonly supportsUninstalledGames = true;
}

export class EAConnector extends BasePlatformConnector {
  readonly platformId = 'ea' as const;
  readonly platformName = 'EA app';
  readonly supportsAutomatedImport = true;
  readonly supportsUninstalledGames = false;
}

export class BattleNetConnector extends BasePlatformConnector {
  readonly platformId = 'battlenet' as const;
  readonly platformName = 'Battle.net';
  readonly supportsAutomatedImport = true;
  readonly supportsUninstalledGames = false;
}

export class XboxConnector extends BasePlatformConnector {
  readonly platformId = 'xbox' as const;
  readonly platformName = 'Xbox App & Microsoft Store';
  readonly supportsAutomatedImport = true;
  readonly supportsUninstalledGames = false;
}

export class ItchIoConnector extends BasePlatformConnector {
  readonly platformId = 'itch' as const;
  readonly platformName = 'itch.io';
  readonly supportsAutomatedImport = true;
  readonly supportsUninstalledGames = true;
}

export class HumbleBundleConnector extends BasePlatformConnector {
  readonly platformId = 'humble' as const;
  readonly platformName = 'Humble Bundle';
  readonly supportsAutomatedImport = false;
  readonly supportsUninstalledGames = true;
}

export class PlayStationConnector extends BasePlatformConnector {
  readonly platformId = 'psn' as const;
  readonly platformName = 'PlayStation Network';
  readonly supportsAutomatedImport = false;
  readonly supportsUninstalledGames = true;
}

export class NintendoConnector extends BasePlatformConnector {
  readonly platformId = 'nintendo' as const;
  readonly platformName = 'Nintendo Account';
  readonly supportsAutomatedImport = false;
  readonly supportsUninstalledGames = false;
}

export class CloudGamingConnector {
  public enrichLibraryWithCloudServices(games: GameEntry[]): GameEntry[] {
    return games.map((game) => ({
      ...game,
      cloudAvailability: enrichGameWithCloudCompatibility(game),
    }));
  }
}

export const DEFAULT_COLLECTIONS: GameCollection[] = [
  {
    id: 'col_play_next',
    name: 'Games to Play Next',
    description: 'High-priority titles queued up for my next gaming sessions.',
    iconName: 'Flame',
    gameIds: [],
    createdAt: '2026-10-17T08:00:00.000Z',
    updatedAt: '2026-10-17T08:00:00.000Z',
    isSystemPreset: true,
  },
  {
    id: 'col_rpgs',
    name: 'RPGs & Story Campaigns',
    description: 'Deep role-playing games and narrative-driven single-player adventures.',
    iconName: 'Swords',
    gameIds: [],
    createdAt: '2026-10-17T08:00:00.000Z',
    updatedAt: '2026-10-17T08:00:00.000Z',
    isSystemPreset: true,
  },
  {
    id: 'col_multiplayer',
    name: 'Multiplayer & Co-op',
    description: 'Competitive shooters, co-op survival, and online party games.',
    iconName: 'Users',
    gameIds: [],
    createdAt: '2026-10-17T08:00:00.000Z',
    updatedAt: '2026-10-17T08:00:00.000Z',
    isSystemPreset: true,
  },
  {
    id: 'col_survival',
    name: 'Survival & Crafting',
    description: 'Open-world survival, base-building, and exploration titles.',
    iconName: 'Compass',
    gameIds: [],
    createdAt: '2026-10-17T08:00:00.000Z',
    updatedAt: '2026-10-17T08:00:00.000Z',
    isSystemPreset: true,
  },
];

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'dark',
  accentColor: 'indigo',
  defaultLibraryView: 'grid_large',
  cardSize: 'medium',
  defaultSortBy: 'title_asc',
  preferredLaunchBehavior: 'prefer_launcher_uri',
  autoSyncOnStartup: true,
  autoSyncIntervalMinutes: 60,
  enableLocalGameDetection: true,
  customGameFolders: ['D:\\Games', 'C:\\Games'],
  excludedFolders: ['C:\\Windows', 'C:\\Program Files\\Common Files'],
  enabledPlatforms: {
    steam: true,
    epic: true,
    gog: true,
    amazon: true,
    prime_gaming: true,
    ubisoft: true,
    ea: true,
    battlenet: true,
    xbox: true,
    gamepass: true,
    itch: true,
    humble: true,
    rockstar: false,
    riot: false,
    bethesda: false,
    psn: true,
    nintendo: false,
    custom: true,
  },
  metadataProvider: 'steam_gog_builtin',
  launchAtWindowsStartup: false,
  minimizeToSystemTray: false,
  offlineMode: false,
  privacyHideAccountIds: false,
  dataDirectoryPath: '%APPDATA%\\com.universalgamelibrary.desktop',
  consoleMode: {
    autoFullscreen: true,
    dynamicBackgroundTransitions: true,
    backgroundBlur: 'subtle',
    animationIntensity: 'standard',
    defaultSection: 'home',
    entryShortcut: 'Ctrl+Shift+P',
    exitShortcut: 'Escape',
    buttonPromptStyle: 'auto',
    soundEffectsEnabled: true,
    soundVolume: 60,
    navigationSoundVolume: 55,
    ambientAudioEnabled: true,
    ambientSoundVolume: 45,
    homeButtonToggleEnabled: true,
  },
};

/**
 * Core LibraryIntegrationEngine responsible for orchestrating platform connectors,
 * account synchronization, local installation matching, duplicate resolution,
 * metadata enrichment, backlog planning, and error diagnostics.
 */
export class LibraryIntegrationEngine {
  private connectors = new Map<PlatformId, BasePlatformConnector>();
  private cloudConnector = new CloudGamingConnector();

  private games: GameEntry[] = [];
  private platforms: PlatformCapabilityReport[] = [];
  private collections: GameCollection[] = [];
  private syncHistory: SyncReport[] = [];
  private diagnosticLogs: DiagnosticLog[] = [];
  private settings: AppSettings = { ...DEFAULT_APP_SETTINGS };
  private credentialsStore = new Map<PlatformId, Record<string, string>>();
  private reviewDecisions: ReviewDecisionRecord[] = [];
  private auditTrail: AuditTrailEntry[] = [];
  private filesystemChecks: Record<string, FilesystemEntryCheck> = {};
  private databasePath = 'universal_game_library.db';
  private subscribers: Array<(state: LibraryStatePayload) => void> = [];

  public subscribe(callback: (state: LibraryStatePayload) => void): () => void {
    this.subscribers.push(callback);
    return () => {
      this.subscribers = this.subscribers.filter((s) => s !== callback);
    };
  }

  public notifySubscribers(): void {
    const s = this.getState(this.databasePath);
    for (const sub of this.subscribers) {
      try {
        sub(s);
      } catch (err) {
        console.warn('Engine subscriber notification error:', err);
      }
    }
  }

  constructor(initialState?: Partial<LibraryStatePayload>) {
    this.registerConnector(new SteamConnector());
    this.registerConnector(new GOGConnector());
    this.registerConnector(new EpicGamesConnector());
    this.registerConnector(new AmazonGamesConnector());
    this.registerConnector(new PrimeGamingConnector());
    this.registerConnector(new UbisoftConnector());
    this.registerConnector(new EAConnector());
    this.registerConnector(new BattleNetConnector());
    this.registerConnector(new XboxConnector());
    this.registerConnector(new ItchIoConnector());
    this.registerConnector(new HumbleBundleConnector());
    this.registerConnector(new PlayStationConnector());
    this.registerConnector(new NintendoConnector());

    if (initialState?.databasePath) {
      this.databasePath = initialState.databasePath;
    }
    this.platforms = initialState?.platforms
      ? initialState.platforms.map((p) => ({ ...p }))
      : DEFAULT_PLATFORM_CAPABILITIES.map((p) => ({ ...p }));
    this.games = initialState?.games ? [...initialState.games] : [];
    this.collections = initialState?.collections
      ? [...initialState.collections]
      : DEFAULT_COLLECTIONS.map((c) => ({ ...c, gameIds: [...c.gameIds] }));
    this.syncHistory = initialState?.syncHistory ? [...initialState.syncHistory] : [];
    this.diagnosticLogs = initialState?.diagnosticLogs ? [...initialState.diagnosticLogs] : [];
    this.reviewDecisions = initialState?.reviewDecisions ? [...initialState.reviewDecisions] : [];
    this.auditTrail = initialState?.auditTrail ? [...initialState.auditTrail] : [];
    this.filesystemChecks = initialState?.filesystemChecks
      ? { ...initialState.filesystemChecks }
      : {};
    if (initialState?.settings) {
      this.settings = {
        ...DEFAULT_APP_SETTINGS,
        ...initialState.settings,
        consoleMode: {
          ...DEFAULT_APP_SETTINGS.consoleMode!,
          ...(initialState.settings.consoleMode || {}),
        },
      };
    }
  }

  public registerConnector(connector: BasePlatformConnector): void {
    this.connectors.set(connector.platformId, connector);
  }

  public getConnector(platformId: PlatformId): BasePlatformConnector | undefined {
    return this.connectors.get(platformId);
  }

  public getState(databasePath?: string, isNativeDesktop = true): LibraryStatePayload {
    if (databasePath) {
      this.databasePath = databasePath;
    }
    this.recalculatePlatformCounts();
    return {
      games: [...this.games],
      platforms: [...this.platforms],
      collections: [...this.collections],
      syncHistory: [...this.syncHistory],
      diagnosticLogs: [...this.diagnosticLogs],
      settings: { ...this.settings },
      databasePath: this.databasePath,
      isNativeDesktop,
      reviewDecisions: [...this.reviewDecisions],
      auditTrail: [...this.auditTrail],
      filesystemChecks: { ...this.filesystemChecks },
    };
  }

  public recordAuditEntry(params: {
    actor?: 'user' | 'system';
    operation: AuditOperationType;
    targetGameIds: string[];
    summary: string;
    evidence: string;
    beforeSnapshot?: Record<string, any>;
    afterSnapshot?: Record<string, any>;
    isReversible?: boolean;
  }): AuditTrailEntry {
    const entry: AuditTrailEntry = {
      id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      actor: params.actor || 'user',
      operation: params.operation,
      targetGameIds: params.targetGameIds,
      summary: params.summary,
      evidence: params.evidence,
      beforeSnapshot: params.beforeSnapshot,
      afterSnapshot: params.afterSnapshot,
      isReversible: params.isReversible,
    };
    this.auditTrail.unshift(entry);
    if (this.auditTrail.length > 500) {
      this.auditTrail.length = 500;
    }
    return entry;
  }

  public setFilesystemChecks(checks: FilesystemEntryCheck[]): void {
    const next: Record<string, FilesystemEntryCheck> = { ...this.filesystemChecks };
    for (const c of checks) {
      next[c.sourceId] = c;
    }
    this.filesystemChecks = next;
    this.notifySubscribers();
  }

  public logDiagnostic(
    level: 'info' | 'warn' | 'error',
    platformId: PlatformId | 'system',
    operation: string,
    message: string,
    context?: string
  ): DiagnosticLog {
    const entry: DiagnosticLog = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      level,
      platformId,
      operation,
      message: redactSecrets(message),
      redactedContext: context ? redactSecrets(context) : undefined,
    };
    this.diagnosticLogs.unshift(entry);
    if (this.diagnosticLogs.length > 500) {
      this.diagnosticLogs.length = 500;
    }
    return entry;
  }

  public async connectAccount(
    platformId: PlatformId,
    credentials: Record<string, string>
  ): Promise<PlatformCapabilityReport> {
    const connector = this.connectors.get(platformId);
    const platformReport = this.platforms.find((p) => p.platformId === platformId);
    if (!platformReport) {
      throw new Error(`Unknown platform: ${platformId}`);
    }
    if (platformReport.capabilityLabel === 'Unsupported') {
      platformReport.syncStatus = 'unsupported';
      this.logDiagnostic(
        'warn',
        platformId,
        'connect_account',
        `${platformReport.platformName} does not support automated account connections.`
      );
      return { ...platformReport };
    }

    try {
      if (connector) {
        const res = await connector.authenticate(credentials);
        // Never store plaintext passwords in memory or logs
        const sanitizedCreds: Record<string, string> = {};
        for (const [k, v] of Object.entries(credentials)) {
          if (k.toLowerCase() !== 'password') {
            sanitizedCreds[k] = v;
          }
        }
        this.credentialsStore.set(platformId, sanitizedCreds);
        platformReport.authStatus = 'authenticated';
        platformReport.syncStatus = 'connected';
        platformReport.accountId = res.accountId;
        platformReport.accountDisplayName = res.accountDisplayName || res.accountId;
        platformReport.lastErrorMessage = undefined;
        this.logDiagnostic(
          'info',
          platformId,
          'connect_account',
          `Authenticated account ${platformReport.accountDisplayName} on ${platformReport.platformName}`
        );
      }
      return { ...platformReport };
    } catch (err: any) {
      const safeMsg = redactSecrets(err?.message || String(err));
      platformReport.syncStatus = 'failed';
      platformReport.lastErrorMessage = safeMsg;
      this.logDiagnostic('error', platformId, 'connect_account', safeMsg);
      throw new Error(safeMsg);
    }
  }

  /**
   * Synchronize a specific platform connector.
   * Retains previously imported library data if synchronization fails or is offline.
   */
  public async synchronizePlatform(
    platformId: PlatformId,
    options?: {
      credentials?: Record<string, string>;
      signal?: AbortSignal;
    }
  ): Promise<SyncReport> {
    const startedAt = new Date().toISOString();
    const platformReport = this.platforms.find((p) => p.platformId === platformId);
    const connector = this.connectors.get(platformId);

    if (!platformReport || !connector) {
      throw new Error(`Platform connector ${platformId} is not registered.`);
    }

    if (this.settings.offlineMode) {
      const msg = `Offline mode is active. Retaining cached library for ${platformReport.platformName} without network requests.`;
      this.logDiagnostic('info', platformId, 'account_sync', msg);
      return {
        id: `sync_${Date.now()}`,
        platformId,
        platformName: platformReport.platformName,
        operation: 'account_sync',
        startedAt,
        completedAt: new Date().toISOString(),
        status: 'partial',
        isCompleteData: false,
        gamesFound: platformReport.importedGamesCount,
        gamesAdded: 0,
        gamesUpdated: 0,
        installedGamesCount: platformReport.installedGamesCount,
        uninstalledGamesCount: platformReport.uninstalledGamesCount,
        message: msg,
      };
    }

    platformReport.syncStatus = 'syncing';
    platformReport.lastAttemptedSyncAt = startedAt;
    const mergedCreds = {
      ...(this.credentialsStore.get(platformId) || {}),
      ...(options?.credentials || {}),
    };

    try {
      const result = await connector.synchronizeLibrary({
        credentials: mergedCreds,
        signal: options?.signal,
      });

      const { updatedGames, addedCount, updatedCount } = upsertSourcesIntoLibrary(
        this.games,
        result.items
      );

      this.games = this.cloudConnector.enrichLibraryWithCloudServices(updatedGames);

      const completedAt = new Date().toISOString();
      platformReport.accountId = result.accountId || platformReport.accountId;
      platformReport.accountDisplayName =
        result.accountDisplayName || platformReport.accountDisplayName || result.accountId;
      platformReport.lastSuccessfulSyncAt = completedAt;
      platformReport.lastAttemptedSyncAt = completedAt;
      platformReport.isCompleteData = result.isCompleteData;
      platformReport.lastErrorMessage = undefined;
      platformReport.syncStatus = result.isCompleteData
        ? 'synchronized'
        : 'partially_synchronized';
      platformReport.authStatus = 'authenticated';

      this.recalculatePlatformCounts();

      const skippedCount = Math.max(0, result.items.length - (addedCount + updatedCount));
      const provenanceSet = Array.from(
        new Set(result.items.map((i) => i.source.provenance).filter(Boolean))
      );

      const syncReport: SyncReport = {
        id: `sync_${Date.now()}_${platformId}`,
        platformId,
        platformName: platformReport.platformName,
        operation: 'account_sync',
        startedAt,
        completedAt,
        status: result.isCompleteData ? 'success' : 'partial',
        isCompleteData: result.isCompleteData,
        gamesFound: result.items.length,
        gamesAdded: addedCount,
        gamesUpdated: updatedCount,
        gamesSkipped: skippedCount,
        errorsCount: 0,
        provenanceSummary:
          provenanceSet.join(' + ') || platformReport.retrievalMethodDescription,
        installedGamesCount: platformReport.installedGamesCount,
        uninstalledGamesCount: platformReport.uninstalledGamesCount,
        message: result.isCompleteData
          ? `Successfully synchronized ${result.items.length} games from ${platformReport.platformName} (${platformReport.uninstalledGamesCount} uninstalled, ${platformReport.installedGamesCount} installed).`
          : `Partially synchronized ${result.items.length} games from ${platformReport.platformName}. Note: ${platformReport.knownLimitations[0] || 'Partial library scope.'}`,
      };

      this.syncHistory.unshift(syncReport);
      this.logDiagnostic('info', platformId, 'account_sync', syncReport.message);
      this.notifySubscribers();
      return syncReport;
    } catch (err: any) {
      const completedAt = new Date().toISOString();
      const safeError = redactSecrets(err?.message || String(err));
      platformReport.lastAttemptedSyncAt = completedAt;

      if (err?.code === 'AUTH_EXPIRED' || /expired/i.test(safeError)) {
        platformReport.syncStatus = 'auth_expired';
        platformReport.authStatus = 'expired';
      } else {
        platformReport.syncStatus = 'failed';
      }
      platformReport.lastErrorMessage = safeError;

      // CRITICAL RULE: Retain the last successfully imported library rather than clearing it!
      this.recalculatePlatformCounts();

      const failedReport: SyncReport = {
        id: `sync_${Date.now()}_${platformId}_err`,
        platformId,
        platformName: platformReport.platformName,
        operation: 'account_sync',
        startedAt,
        completedAt,
        status: 'failed',
        isCompleteData: false,
        gamesFound: 0,
        gamesAdded: 0,
        gamesUpdated: 0,
        gamesSkipped: 0,
        errorsCount: 1,
        provenanceSummary: platformReport.retrievalMethodDescription,
        installedGamesCount: platformReport.installedGamesCount,
        uninstalledGamesCount: platformReport.uninstalledGamesCount,
        message: `Synchronization failed for ${platformReport.platformName}. Previously imported library (${platformReport.importedGamesCount} games) was preserved.`,
        errorDetails: safeError,
      };
      this.syncHistory.unshift(failedReport);
      this.logDiagnostic('error', platformId, 'account_sync', failedReport.message, safeError);
      this.notifySubscribers();
      return failedReport;
    }
  }

  /**
   * Detect locally installed games and associate them with existing account entries
   * or create local-only entries with ownershipStatus = 'unknown' if no account record exists.
   */
  public registerLocalInstallations(
    detectedInstalls: Array<{
      platformId: PlatformId;
      platformGameId: string;
      title: string;
      installPath: string;
      executablePath?: string;
      installSizeBytes?: number;
      launchUri?: string;
    }>
  ): { matchedExistingCount: number; newlyDetectedCount: number } {
    if (!this.settings.enableLocalGameDetection) {
      return { matchedExistingCount: 0, newlyDetectedCount: 0 };
    }

    let matchedExistingCount = 0;
    let newlyDetectedCount = 0;
    const now = new Date().toISOString();

    for (const inst of detectedInstalls) {
      // Skip excluded folders
      if (
        this.settings.excludedFolders.some((ex) =>
          inst.installPath.toLowerCase().startsWith(ex.toLowerCase())
        )
      ) {
        continue;
      }

      const cleanTitle = cleanDisplayTitle(inst.title);
      const releaseType = detectReleaseType(cleanTitle);
      const canonicalId = resolveCanonicalGameId(
        inst.platformId,
        inst.platformGameId,
        cleanTitle,
        releaseType
      );

      // Find matching game by platformId+platformGameId OR canonicalId
      let targetGame = this.games.find((g) =>
        g.sources.some(
          (s) => s.platformId === inst.platformId && s.platformGameId === inst.platformGameId
        )
      );
      if (!targetGame) {
        targetGame = this.games.find((g) => g.canonicalGameId === canonicalId);
      }

      if (targetGame) {
        const sourceIdx = targetGame.sources.findIndex((s) => s.platformId === inst.platformId);
        if (sourceIdx >= 0) {
          targetGame.sources[sourceIdx] = {
            ...targetGame.sources[sourceIdx],
            installationStatus: 'installed',
            installPath: inst.installPath,
            executablePath: inst.executablePath || targetGame.sources[sourceIdx].executablePath,
            installSizeBytes:
              inst.installSizeBytes ?? targetGame.sources[sourceIdx].installSizeBytes,
            launchUri: inst.launchUri || targetGame.sources[sourceIdx].launchUri,
            launchMethod: inst.launchUri ? 'uri' : inst.executablePath ? 'executable' : 'launcher',
          };
        } else {
          // Game exists on another platform, or is a newly detected local copy.
          // Remember Rule: "A game being installed does not prove that the user owns it."
          targetGame.sources.push({
            sourceId: `${inst.platformId}_local_${inst.platformGameId}`,
            platformId: inst.platformId,
            platformName:
              this.platforms.find((p) => p.platformId === inst.platformId)?.platformName ||
              inst.platformId,
            accountId: 'local_pc',
            platformGameId: inst.platformGameId,
            title: cleanTitle,
            ownershipStatus: 'unknown',
            ownershipEvidence: `Local installation manifest detected at ${inst.installPath} (ownership unverified without account sync)`,
            installationStatus: 'installed',
            installPath: inst.installPath,
            executablePath: inst.executablePath,
            installSizeBytes: inst.installSizeBytes,
            launchUri: inst.launchUri,
            launchMethod: inst.launchUri ? 'uri' : inst.executablePath ? 'executable' : 'none',
            lastSyncedAt: now,
            confidence: 'local_manifest_only',
            provenance: 'Local Game Detection Service',
            releaseType,
          });
        }
        targetGame.installationStatus = aggregateInstallationStatus(targetGame.sources);
        targetGame.ownershipStatus = aggregateOwnershipStatus(targetGame.sources);
        targetGame.libraryUpdatedAt = now;
        matchedExistingCount++;
      } else {
        // Brand new local game not in any account library -> ownershipStatus MUST be 'unknown'
        const newSource: GameSource = {
          sourceId: `${inst.platformId}_local_${inst.platformGameId}`,
          platformId: inst.platformId,
          platformName:
            this.platforms.find((p) => p.platformId)?.platformName || inst.platformId,
          accountId: 'local_pc',
          platformGameId: inst.platformGameId,
          title: cleanTitle,
          ownershipStatus: 'unknown',
          ownershipEvidence: `Local installation folder detected at ${inst.installPath} (account ownership not confirmed)`,
          installationStatus: 'installed',
          installPath: inst.installPath,
          executablePath: inst.executablePath,
          installSizeBytes: inst.installSizeBytes,
          launchUri: inst.launchUri,
          launchMethod: inst.launchUri ? 'uri' : inst.executablePath ? 'executable' : 'none',
          lastSyncedAt: now,
          confidence: 'local_manifest_only',
          provenance: 'Local Game Detection Service',
          releaseType,
        };
        const { updatedGames } = upsertSourcesIntoLibrary(this.games, [{ source: newSource }]);
        this.games = updatedGames;
        newlyDetectedCount++;
      }
    }

    this.recalculatePlatformCounts();
    this.notifySubscribers();
    return { matchedExistingCount, newlyDetectedCount };
  }

  /**
   * Disconnect a platform account, revoking stored credentials and optionally erasing imported games.
   */
  public disconnectAccount(
    platformId: PlatformId,
    options: { removeImportedGames: boolean }
  ): { removedGamesCount: number; remainingGamesCount: number } {
    this.credentialsStore.delete(platformId);

    const platformReport = this.platforms.find((p) => p.platformId === platformId);
    if (platformReport) {
      platformReport.syncStatus = 'not_connected';
      platformReport.authStatus = 'not_connected';
      platformReport.accountId = undefined;
      platformReport.accountDisplayName = undefined;
      platformReport.lastErrorMessage = undefined;
    }

    let removedGamesCount = 0;
    if (options.removeImportedGames) {
      const nextGames: GameEntry[] = [];
      for (const game of this.games) {
        const remainingSources = game.sources.filter((s) => s.platformId !== platformId);
        if (remainingSources.length === 0) {
          removedGamesCount++;
        } else if (remainingSources.length !== game.sources.length) {
          nextGames.push({
            ...game,
            sources: remainingSources,
            ownershipStatus: aggregateOwnershipStatus(remainingSources),
            installationStatus: aggregateInstallationStatus(remainingSources),
            playtimeMinutes: remainingSources.reduce(
              (sum, s) => sum + (s.playtimeMinutes ?? 0),
              0
            ),
          });
        } else {
          nextGames.push(game);
        }
      }
      this.games = nextGames;
    }

    this.recalculatePlatformCounts();
    this.logDiagnostic(
      'info',
      platformId,
      'disconnect_account',
      `Disconnected ${platformId} (removeImportedGames=${options.removeImportedGames}, removed=${removedGamesCount}).`
    );
    this.notifySubscribers();

    return {
      removedGamesCount,
      remainingGamesCount: this.games.length,
    };
  }

  /**
   * Manually merge two game entries into a single unified GameEntry while preserving all platform copies,
   * installation paths, favorites, notes, collections, trailers, and metadata, with a reversible audit record.
   */
  public mergeGames(primaryGameId: string, secondaryGameId: string): GameEntry {
    if (primaryGameId === secondaryGameId) {
      throw new Error('Cannot merge a game with itself.');
    }
    const primary = this.games.find((g) => g.id === primaryGameId);
    const secondary = this.games.find((g) => g.id === secondaryGameId);
    if (!primary || !secondary) {
      throw new Error('One or both games to merge could not be found.');
    }

    const beforePrimary = JSON.parse(JSON.stringify(primary)) as GameEntry;
    const beforeSecondary = JSON.parse(JSON.stringify(secondary)) as GameEntry;

    const mergedSources = [...primary.sources];
    for (const s of secondary.sources) {
      if (!mergedSources.some((ms) => ms.sourceId === s.sourceId)) {
        mergedSources.push(s);
      }
    }

    const mergedCloud = [...primary.cloudAvailability];
    for (const c of secondary.cloudAvailability) {
      if (!mergedCloud.some((mc) => mc.serviceId === c.serviceId)) {
        mergedCloud.push(c);
      }
    }

    const combinedNotes =
      primary.personalNotes && secondary.personalNotes && primary.personalNotes !== secondary.personalNotes
        ? `${primary.personalNotes}\n\n[Merged from ${secondary.title}]: ${secondary.personalNotes}`
        : primary.personalNotes || secondary.personalNotes;

    const mergedCollectionIds = Array.from(
      new Set([...primary.collectionIds, ...secondary.collectionIds])
    );

    // Also update collections.gameIds so any collection pointing to secondaryGameId now points to primaryGameId
    this.collections = this.collections.map((col) => {
      if (!col.gameIds.includes(secondaryGameId)) return col;
      const nextIds = Array.from(
        new Set(col.gameIds.map((gid) => (gid === secondaryGameId ? primaryGameId : gid)))
      );
      return { ...col, gameIds: nextIds };
    });

    const latestPlayed = mergedSources
      .map((s) => s.lastPlayedAt)
      .filter((d): d is string => Boolean(d))
      .sort()
      .pop();

    const updatedPrimary: GameEntry = {
      ...primary,
      developer: primary.developer || secondary.developer,
      publisher: primary.publisher || secondary.publisher,
      releaseDate: primary.releaseDate || secondary.releaseDate,
      releaseYear: primary.releaseYear || secondary.releaseYear,
      description: primary.description || secondary.description,
      coverImage: primary.coverImage || secondary.coverImage,
      backgroundImage: primary.backgroundImage || secondary.backgroundImage,
      iconUrl: primary.iconUrl || secondary.iconUrl,
      trailer: primary.trailer || secondary.trailer,
      sources: mergedSources,
      ownershipStatus: aggregateOwnershipStatus(mergedSources),
      installationStatus: aggregateInstallationStatus(mergedSources),
      cloudAvailability: mergedCloud,
      playtimeMinutes: mergedSources.reduce((sum, s) => sum + (s.playtimeMinutes ?? 0), 0),
      lastPlayedAt: latestPlayed || primary.lastPlayedAt || secondary.lastPlayedAt,
      genres: Array.from(new Set([...primary.genres, ...secondary.genres])),
      tags: Array.from(new Set([...primary.tags, ...secondary.tags])),
      gameModes: Array.from(new Set([...primary.gameModes, ...secondary.gameModes])),
      supportedOs: Array.from(new Set([...primary.supportedOs, ...secondary.supportedOs])),
      collectionIds: mergedCollectionIds,
      isFavorite: primary.isFavorite || secondary.isFavorite,
      backlogStatus:
        primary.backlogStatus !== 'none' ? primary.backlogStatus : secondary.backlogStatus,
      backlogPriority:
        primary.backlogPriority !== 'none' ? primary.backlogPriority : secondary.backlogPriority,
      personalRating: primary.personalRating ?? secondary.personalRating,
      personalNotes: combinedNotes,
      manuallyMergedIds: Array.from(
        new Set([...(primary.manuallyMergedIds || []), secondary.id, secondary.canonicalGameId])
      ),
      libraryUpdatedAt: new Date().toISOString(),
    };

    this.games = this.games
      .filter((g) => g.id !== secondaryGameId)
      .map((g) => (g.id === primaryGameId ? updatedPrimary : g));

    this.recordAuditEntry({
      actor: 'user',
      operation: 'merge_games',
      targetGameIds: [primaryGameId, secondaryGameId],
      summary: `Merged "${secondary.title}" into "${primary.title}" (${mergedSources.length} total platform copies).`,
      evidence: `Primary: ${primary.canonicalGameId} (${primary.sources
        .map((s) => s.platformName)
        .join(', ')}) + Secondary: ${secondary.canonicalGameId} (${secondary.sources
        .map((s) => s.platformName)
        .join(', ')})`,
      beforeSnapshot: {
        primaryGame: beforePrimary,
        secondaryGame: beforeSecondary,
      },
      afterSnapshot: {
        mergedGameId: updatedPrimary.id,
        mergedSourcesCount: mergedSources.length,
      },
      isReversible: true,
    });

    this.logDiagnostic(
      'info',
      'system',
      'merge_games',
      `Merged "${secondary.title}" into "${primary.title}" (${mergedSources.length} total copies).`
    );
    this.notifySubscribers();

    return updatedPrimary;
  }

  /**
   * Reverse a previously executed merge operation using its AuditTrailEntry snapshot.
   */
  public undoMergeFromAudit(auditId: string): {
    restoredPrimary: GameEntry;
    restoredSecondary: GameEntry;
  } {
    const auditIdx = this.auditTrail.findIndex((a) => a.id === auditId);
    if (auditIdx < 0) {
      throw new Error(`Audit entry ${auditId} not found.`);
    }
    const entry = this.auditTrail[auditIdx];
    if (entry.operation !== 'merge_games' || !entry.isReversible || entry.reversedAt) {
      throw new Error('This audit entry cannot be undone or has already been reversed.');
    }
    const beforePrimary = entry.beforeSnapshot?.primaryGame as GameEntry | undefined;
    const beforeSecondary = entry.beforeSnapshot?.secondaryGame as GameEntry | undefined;
    if (!beforePrimary || !beforeSecondary) {
      throw new Error('Audit entry does not contain a complete pre-merge snapshot.');
    }

    const now = new Date().toISOString();
    const restoredPrimary: GameEntry = {
      ...beforePrimary,
      manuallySeparatedFrom: Array.from(
        new Set([...(beforePrimary.manuallySeparatedFrom || []), beforeSecondary.canonicalGameId])
      ),
      libraryUpdatedAt: now,
    };
    const restoredSecondary: GameEntry = {
      ...beforeSecondary,
      manuallySeparatedFrom: Array.from(
        new Set([...(beforeSecondary.manuallySeparatedFrom || []), beforePrimary.canonicalGameId])
      ),
      libraryUpdatedAt: now,
    };

    const nextGames = this.games.filter(
      (g) => g.id !== restoredPrimary.id && g.id !== restoredSecondary.id
    );
    nextGames.push(restoredPrimary, restoredSecondary);
    this.games = nextGames;

    this.auditTrail[auditIdx] = {
      ...entry,
      reversedAt: now,
    };

    this.recordAuditEntry({
      actor: 'user',
      operation: 'undo_merge_games',
      targetGameIds: [restoredPrimary.id, restoredSecondary.id],
      summary: `Reversed merge of "${restoredSecondary.title}" and "${restoredPrimary.title}". Both entries restored.`,
      evidence: `Restored from audit snapshot ${auditId}`,
    });

    this.recalculatePlatformCounts();
    this.notifySubscribers();
    return { restoredPrimary, restoredSecondary };
  }

  /**
   * Manually separate a specific platform copy (GameSource) out of a multi-copy GameEntry into its own GameEntry.
   */
  public splitGameSource(gameId: string, sourceId: string): {
    updatedOriginalGame: GameEntry;
    separatedGame: GameEntry;
  } {
    const game = this.games.find((g) => g.id === gameId);
    if (!game) {
      throw new Error(`Game ${gameId} not found.`);
    }
    if (game.sources.length <= 1) {
      throw new Error('Cannot split a game that only has one platform source.');
    }
    const sourceToSplit = game.sources.find((s) => s.sourceId === sourceId);
    if (!sourceToSplit) {
      throw new Error(`Source ${sourceId} not found in game ${game.title}.`);
    }

    const remainingSources = game.sources.filter((s) => s.sourceId !== sourceId);
    const now = new Date().toISOString();

    const updatedOriginalGame: GameEntry = {
      ...game,
      sources: remainingSources,
      ownershipStatus: aggregateOwnershipStatus(remainingSources),
      installationStatus: aggregateInstallationStatus(remainingSources),
      playtimeMinutes: remainingSources.reduce((sum, s) => sum + (s.playtimeMinutes ?? 0), 0),
      libraryUpdatedAt: now,
    };

    const newCanonicalId = `${game.canonicalGameId}_split_${sourceToSplit.platformId}_${sourceToSplit.platformGameId}`;
    const separatedGame: GameEntry = {
      ...game,
      id: newCanonicalId,
      canonicalGameId: newCanonicalId,
      title: `${sourceToSplit.title} (${sourceToSplit.platformName})`,
      sources: [sourceToSplit],
      ownershipStatus: aggregateOwnershipStatus([sourceToSplit]),
      installationStatus: aggregateInstallationStatus([sourceToSplit]),
      playtimeMinutes: sourceToSplit.playtimeMinutes ?? 0,
      lastPlayedAt: sourceToSplit.lastPlayedAt,
      manuallySeparatedFrom: [game.canonicalGameId],
      libraryUpdatedAt: now,
    };

    this.games = this.games.map((g) => (g.id === gameId ? updatedOriginalGame : g));
    this.games.push(separatedGame);

    this.recordAuditEntry({
      actor: 'user',
      operation: 'split_game',
      targetGameIds: [gameId, newCanonicalId],
      summary: `Split ${sourceToSplit.platformName} copy (${sourceToSplit.sourceId}) out of "${game.title}" into "${separatedGame.title}".`,
      evidence: `Source ID: ${sourceToSplit.sourceId} (${sourceToSplit.platformName})`,
    });

    this.logDiagnostic(
      'info',
      sourceToSplit.platformId,
      'split_game',
      `Separated ${sourceToSplit.platformName} copy of "${sourceToSplit.title}" into its own entry.`
    );
    this.notifySubscribers();

    return { updatedOriginalGame, separatedGame };
  }

  /**
   * Resolve a Review Queue item with an explicit user decision ('approved' | 'rejected' | 'deferred').
   * Persists the decision and its evidenceSignature so resolved items survive restarts and syncs.
   */
  public resolveReviewQueueItem(
    item: ReviewQueueItem,
    decision: 'approved' | 'rejected' | 'deferred',
    note?: string
  ): {
    decisionRecord: ReviewDecisionRecord;
    auditEntry: AuditTrailEntry;
  } {
    const now = new Date().toISOString();
    const payload = item.proposedPayload || {};
    let actionSummary = `Marked "${item.title}" as ${decision}.`;

    if (decision === 'approved') {
      switch (item.proposedActionType) {
        case 'merge_games': {
          if (payload.primaryGameId && payload.secondaryGameId) {
            this.mergeGames(payload.primaryGameId, payload.secondaryGameId);
            actionSummary = `Approved merge of related editions into "${payload.primaryGameId}".`;
          }
          break;
        }
        case 'mark_source_not_installed': {
          const targetGame = this.games.find((g) => g.id === payload.gameId);
          if (targetGame) {
            const updatedSources = targetGame.sources.map((s) =>
              s.sourceId === payload.sourceId
                ? { ...s, installationStatus: 'not_installed' as const }
                : s
            );
            const updatedGame: GameEntry = {
              ...targetGame,
              sources: updatedSources,
              installationStatus: aggregateInstallationStatus(updatedSources),
              libraryUpdatedAt: now,
            };
            this.games = this.games.map((g) => (g.id === targetGame.id ? updatedGame : g));
            this.recalculatePlatformCounts();
            actionSummary = `Updated missing installation directory (${payload.previousInstallPath || payload.sourceId}) to Not Installed while preserving ownership record.`;
          }
          break;
        }
        case 'assign_discovered_executable': {
          const targetGame = this.games.find((g) => g.id === payload.gameId);
          if (targetGame && payload.executablePath) {
            const updatedSources = targetGame.sources.map((s) =>
              s.sourceId === payload.sourceId
                ? {
                    ...s,
                    executablePath: String(payload.executablePath),
                    launchMethod: s.launchUri ? s.launchMethod : ('executable' as const),
                  }
                : s
            );
            this.games = this.games.map((g) =>
              g.id === targetGame.id ? { ...g, sources: updatedSources, libraryUpdatedAt: now } : g
            );
            actionSummary = `Linked verified executable "${payload.executablePath}" to "${targetGame.title}".`;
          }
          break;
        }
        case 'confirm_local_ownership_status': {
          const targetGame = this.games.find((g) => g.id === payload.gameId);
          if (targetGame) {
            const newStatus: OwnershipStatus = payload.confirmedStatus || 'owned';
            const updatedSources = targetGame.sources.map((s) => ({
              ...s,
              ownershipStatus: newStatus,
              confidence: 'user_manual' as const,
            }));
            this.games = this.games.map((g) =>
              g.id === targetGame.id
                ? {
                    ...g,
                    sources: updatedSources,
                    ownershipStatus: aggregateOwnershipStatus(updatedSources),
                    libraryUpdatedAt: now,
                  }
                : g
            );
            actionSummary = `User confirmed ownership status "${newStatus}" for "${targetGame.title}".`;
          }
          break;
        }
        case 'clean_corrupted_title': {
          const targetGame = this.games.find((g) => g.id === payload.gameId);
          if (targetGame && payload.cleanedTitle) {
            const clean = String(payload.cleanedTitle);
            const updatedSources = targetGame.sources.map((s) => ({
              ...s,
              title: s.title === targetGame.title ? clean : s.title,
            }));
            this.games = this.games.map((g) =>
              g.id === targetGame.id
                ? { ...g, title: clean, sources: updatedSources, libraryUpdatedAt: now }
                : g
            );
            actionSummary = `Cleaned corrupted title encoding on "${clean}".`;
          }
          break;
        }
        case 'backfill_metadata_from_cache': {
          const targetGame = this.games.find((g) => g.id === payload.gameId);
          if (targetGame) {
            this.games = this.games.map((g) =>
              g.id === targetGame.id
                ? {
                    ...g,
                    coverImage: g.coverImage || payload.coverImage,
                    developer: g.developer || payload.developer,
                    publisher: g.publisher || payload.publisher,
                    description: g.description || payload.description,
                    metadataSource: payload.sourceAttribution || g.metadataSource,
                    metadataUpdatedAt: now,
                    libraryUpdatedAt: now,
                  }
                : g
            );
            actionSummary = `Backfilled missing metadata for "${targetGame.title}" from ${payload.sourceAttribution || 'Verified Cache'}.`;
          }
          break;
        }
        default:
          break;
      }
    } else if (decision === 'rejected') {
      if (item.category === 'potential_duplicate_edition' && item.affectedGameIds.length >= 2) {
        const [idA, idB] = item.affectedGameIds;
        this.games = this.games.map((g) => {
          if (g.id === idA) {
            return {
              ...g,
              manuallySeparatedFrom: Array.from(new Set([...(g.manuallySeparatedFrom || []), idB])),
            };
          }
          if (g.id === idB) {
            return {
              ...g,
              manuallySeparatedFrom: Array.from(new Set([...(g.manuallySeparatedFrom || []), idA])),
            };
          }
          return g;
        });
        actionSummary = `Confirmed Keep Separate for "${item.title}". Entries will never be merged automatically.`;
      }
    }

    const decisionRecord: ReviewDecisionRecord = {
      issueId: item.issueId,
      category: item.category,
      decision,
      evidenceSignature: item.evidenceSignature,
      affectedGameIds: item.affectedGameIds,
      affectedSourceIds: item.affectedSourceIds,
      decidedAt: now,
      note: note || actionSummary,
    };

    const existingIdx = this.reviewDecisions.findIndex((d) => d.issueId === item.issueId);
    if (existingIdx >= 0) {
      this.reviewDecisions[existingIdx] = decisionRecord;
    } else {
      this.reviewDecisions.unshift(decisionRecord);
    }

    const opMap: Record<'approved' | 'rejected' | 'deferred', AuditOperationType> = {
      approved: 'review_approved',
      rejected: 'review_rejected',
      deferred: 'review_deferred',
    };

    const auditEntry = this.recordAuditEntry({
      actor: 'user',
      operation: opMap[decision],
      targetGameIds: item.affectedGameIds,
      summary: actionSummary,
      evidence: item.evidence.join(' | '),
      afterSnapshot: {
        issueId: item.issueId,
        decision,
        evidenceSignature: item.evidenceSignature,
      },
    });
    this.notifySubscribers();

    return { decisionRecord, auditEntry };
  }

  /**
   * Export non-sensitive user curation data (collections, favorites, backlog statuses, ratings, notes, review decisions).
   * Explicitly excludes any credentials, tokens, or secrets.
   */
  public exportPortableCurationBundle(): PortableCurationBundle {
    const gameCuration = this.games
      .filter(
        (g) =>
          g.isFavorite ||
          g.backlogStatus !== 'none' ||
          g.backlogPriority !== 'none' ||
          g.personalRating !== undefined ||
          (g.personalNotes && g.personalNotes.trim().length > 0) ||
          g.collectionIds.length > 0
      )
      .map((g) => ({
        canonicalGameId: g.canonicalGameId,
        title: g.title,
        isFavorite: g.isFavorite,
        backlogStatus: g.backlogStatus,
        backlogPriority: g.backlogPriority,
        personalRating: g.personalRating,
        personalNotes: g.personalNotes,
        collectionIds: [...g.collectionIds],
        customTags: [...g.tags],
        updatedAt: g.libraryUpdatedAt,
      }));

    return {
      format: 'ugl_portable_curation_v1',
      exportedAt: new Date().toISOString(),
      schemaVersion: 5,
      collections: this.collections.map((c) => ({ ...c, gameIds: [...c.gameIds] })),
      gameCuration,
      reviewDecisions: [...this.reviewDecisions],
    };
  }

  /**
   * Validate and preview a Portable Curation JSON bundle without mutating the library.
   */
  public previewPortableCurationImport(rawJson: unknown): PortableCurationPreview {
    const parsedResult = PortableCurationBundleSchema.safeParse(rawJson);
    if (!parsedResult.success) {
      return {
        valid: false,
        collectionsToAdd: 0,
        collectionsToUpdate: 0,
        gamesMatchedInLibrary: 0,
        gamesUnmatchedInLibrary: 0,
        curationUpdatesCount: 0,
        conflicts: [],
        warnings: parsedResult.error.issues.map(
          (iss) => `${iss.path.join('.') || 'root'}: ${iss.message}`
        ),
      };
    }

    const bundle = parsedResult.data;
    let collectionsToAdd = 0;
    let collectionsToUpdate = 0;
    for (const col of bundle.collections) {
      if (this.collections.some((c) => c.id === col.id)) {
        collectionsToUpdate++;
      } else {
        collectionsToAdd++;
      }
    }

    let gamesMatchedInLibrary = 0;
    let gamesUnmatchedInLibrary = 0;
    let curationUpdatesCount = 0;
    const conflicts: RestoreConflictItem[] = [];

    for (const item of bundle.gameCuration) {
      const liveGame = this.games.find((g) => g.canonicalGameId === item.canonicalGameId);
      if (!liveGame) {
        gamesUnmatchedInLibrary++;
        continue;
      }
      gamesMatchedInLibrary++;
      const hasDiff =
        liveGame.isFavorite !== item.isFavorite ||
        liveGame.backlogStatus !== item.backlogStatus ||
        liveGame.personalRating !== item.personalRating ||
        (liveGame.personalNotes || '') !== (item.personalNotes || '');

      if (hasDiff) {
        curationUpdatesCount++;
        if (
          liveGame.backlogStatus !== 'none' &&
          item.backlogStatus !== liveGame.backlogStatus
        ) {
          conflicts.push({
            gameId: liveGame.id,
            title: liveGame.title,
            field: 'backlogStatus',
            liveValue: liveGame.backlogStatus,
            backupValue: item.backlogStatus,
            liveUpdatedAt: liveGame.libraryUpdatedAt,
            backupUpdatedAt: item.updatedAt,
          });
        }
        if (
          liveGame.personalNotes &&
          item.personalNotes &&
          liveGame.personalNotes !== item.personalNotes
        ) {
          conflicts.push({
            gameId: liveGame.id,
            title: liveGame.title,
            field: 'personalNotes',
            liveValue: liveGame.personalNotes,
            backupValue: item.personalNotes,
            liveUpdatedAt: liveGame.libraryUpdatedAt,
            backupUpdatedAt: item.updatedAt,
          });
        }
      }
    }

    const warnings: string[] = [];
    if (gamesUnmatchedInLibrary > 0) {
      warnings.push(
        `${gamesUnmatchedInLibrary} game curation record(s) in the import file do not match any canonical game currently in your library and will be skipped.`
      );
    }

    return {
      valid: true,
      exportedAt: bundle.exportedAt,
      collectionsToAdd,
      collectionsToUpdate,
      gamesMatchedInLibrary,
      gamesUnmatchedInLibrary,
      curationUpdatesCount,
      conflicts,
      warnings,
    };
  }

  /**
   * Apply a validated Portable Curation JSON bundle after explicit user confirmation.
   */
  public applyPortableCurationImport(
    rawJson: unknown,
    options: { overwriteConflicts: boolean }
  ): { appliedGamesCount: number; appliedCollectionsCount: number } {
    const bundle = PortableCurationBundleSchema.parse(rawJson);
    const now = new Date().toISOString();

    let appliedCollectionsCount = 0;
    for (const incomingCol of bundle.collections) {
      const idx = this.collections.findIndex((c) => c.id === incomingCol.id);
      if (idx >= 0) {
        const mergedGameIds = Array.from(
          new Set([...this.collections[idx].gameIds, ...incomingCol.gameIds])
        );
        this.collections[idx] = {
          ...this.collections[idx],
          name: incomingCol.name,
          description: incomingCol.description,
          gameIds: mergedGameIds,
          updatedAt: now,
        };
      } else {
        this.collections.push({
          ...incomingCol,
          updatedAt: now,
        });
      }
      appliedCollectionsCount++;
    }

    let appliedGamesCount = 0;
    for (const item of bundle.gameCuration) {
      const gIdx = this.games.findIndex((g) => g.canonicalGameId === item.canonicalGameId);
      if (gIdx < 0) continue;
      const live = this.games[gIdx];

      const hasConflict =
        (live.backlogStatus !== 'none' && live.backlogStatus !== item.backlogStatus) ||
        (Boolean(live.personalNotes) &&
          Boolean(item.personalNotes) &&
          live.personalNotes !== item.personalNotes);

      if (hasConflict && !options.overwriteConflicts) {
        // Merge collections and favorite non-destructively without overwriting conflicting status/notes
        this.games[gIdx] = {
          ...live,
          isFavorite: live.isFavorite || item.isFavorite,
          collectionIds: Array.from(new Set([...live.collectionIds, ...item.collectionIds])),
        };
        continue;
      }

      this.games[gIdx] = {
        ...live,
        isFavorite: item.isFavorite,
        backlogStatus: item.backlogStatus,
        backlogPriority: item.backlogPriority,
        personalRating: item.personalRating ?? live.personalRating,
        personalNotes: item.personalNotes ?? live.personalNotes,
        collectionIds: Array.from(new Set([...live.collectionIds, ...item.collectionIds])),
        libraryUpdatedAt: now,
      };
      appliedGamesCount++;
    }

    for (const dec of bundle.reviewDecisions) {
      if (!this.reviewDecisions.some((d) => d.issueId === dec.issueId)) {
        this.reviewDecisions.push(dec);
      }
    }

    this.recordAuditEntry({
      actor: 'user',
      operation: 'curation_import',
      targetGameIds: bundle.gameCuration.map((c) => c.canonicalGameId),
      summary: `Imported portable curation bundle (${appliedGamesCount} games updated, ${appliedCollectionsCount} collections merged).`,
      evidence: `Bundle exportedAt=${bundle.exportedAt}, overwriteConflicts=${options.overwriteConflicts}`,
    });
    this.notifySubscribers();

    return { appliedGamesCount, appliedCollectionsCount };
  }

  /**
   * Import user-provided JSON records or manual game entries with strict Zod schema validation.
   */
  public importManualRecords(rawRecords: unknown[]): { importedCount: number } {
    const bundles: ImportedSourceBundle[] = [];
    const now = new Date().toISOString();

    for (const raw of rawRecords) {
      const parsed = ManualImportRecordSchema.parse(raw);
      const cleanTitle = cleanDisplayTitle(parsed.title);
      const releaseType = detectReleaseType(cleanTitle);
      const platformGameId =
        parsed.platformGameId ||
        `manual_${normalizeGameTitle(cleanTitle).replace(/[^a-z0-9]+/g, '_')}`;
      const platformName =
        this.platforms.find((p) => p.platformId === parsed.platformId)?.platformName ||
        parsed.platformId;

      const source: GameSource = {
        sourceId: `${parsed.platformId}_${platformGameId}`,
        platformId: parsed.platformId,
        platformName,
        accountId: parsed.accountId || `${parsed.platformId}_manual_import`,
        platformGameId,
        title: cleanTitle,
        ownershipStatus: parsed.ownershipStatus,
        ownershipEvidence:
          parsed.ownershipStatus === 'subscription' ||
          parsed.ownershipStatus === 'subscription_expired'
            ? `Subscription entitlement (${parsed.subscriptionProvider || platformName}: ${parsed.subscriptionStatus || 'active'})`
            : `User-verified import for ${platformName}`,
        installationStatus: parsed.installationStatus,
        installPath: parsed.installPath,
        executablePath: parsed.executablePath,
        launchMethod: parsed.executablePath ? 'executable' : 'none',
        subscriptionInfo:
          parsed.ownershipStatus === 'subscription' ||
          parsed.ownershipStatus === 'subscription_expired'
            ? {
                provider: parsed.subscriptionProvider || platformName,
                planName: parsed.subscriptionProvider || `${platformName} Subscription`,
                status:
                  parsed.ownershipStatus === 'subscription_expired'
                    ? 'expired'
                    : parsed.subscriptionStatus || 'active',
                verifiedAt: now,
              }
            : undefined,
        playtimeMinutes: parsed.playtimeMinutes,
        lastSyncedAt: now,
        confidence: 'user_manual',
        provenance: 'Manual / JSON Library Import',
        releaseType,
      };

      bundles.push({
        source,
        metadata: {
          developer: parsed.developer,
          publisher: parsed.publisher,
          releaseDate: parsed.releaseDate,
          genres: parsed.genres,
          coverImage: parsed.coverImage,
          description: parsed.description,
        },
      });
    }

    const { updatedGames, addedCount, updatedCount } = upsertSourcesIntoLibrary(
      this.games,
      bundles
    );
    this.games = this.cloudConnector.enrichLibraryWithCloudServices(updatedGames);
    this.recalculatePlatformCounts();
    this.notifySubscribers();

    return { importedCount: addedCount + updatedCount };
  }

  public updateBacklogAndOrganization(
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
  ): GameEntry {
    const idx = this.games.findIndex((g) => g.id === gameId);
    if (idx < 0) {
      throw new Error(`Game ${gameId} not found.`);
    }
    const existing = this.games[idx];
    const updated: GameEntry = {
      ...existing,
      title: updates.customTitle !== undefined ? updates.customTitle : existing.title,
      developer:
        updates.customDeveloper !== undefined ? updates.customDeveloper : existing.developer,
      publisher:
        updates.customPublisher !== undefined ? updates.customPublisher : existing.publisher,
      description:
        updates.customDescription !== undefined ? updates.customDescription : existing.description,
      coverImage:
        updates.customCoverImage !== undefined ? updates.customCoverImage : existing.coverImage,
      genres: updates.customGenres !== undefined ? updates.customGenres : existing.genres,
      isFavorite: updates.isFavorite !== undefined ? updates.isFavorite : existing.isFavorite,
      backlogStatus:
        updates.backlogStatus !== undefined ? updates.backlogStatus : existing.backlogStatus,
      backlogPriority:
        updates.backlogPriority !== undefined ? updates.backlogPriority : existing.backlogPriority,
      personalRating:
        updates.personalRating !== undefined ? updates.personalRating : existing.personalRating,
      personalNotes:
        updates.personalNotes !== undefined ? updates.personalNotes : existing.personalNotes,
      collectionIds:
        updates.collectionIds !== undefined ? updates.collectionIds : existing.collectionIds,
      libraryUpdatedAt: new Date().toISOString(),
    };
    this.games[idx] = updated;
    this.notifySubscribers();
    return updated;
  }

  public saveCollection(
    collection: Omit<GameCollection, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ): GameCollection {
    const now = new Date().toISOString();
    const existingIdx = collection.id
      ? this.collections.findIndex((c) => c.id === collection.id)
      : -1;

    if (existingIdx >= 0) {
      const updated: GameCollection = {
        ...this.collections[existingIdx],
        name: collection.name,
        description: collection.description,
        coverImage: collection.coverImage,
        iconName: collection.iconName,
        gameIds: collection.gameIds,
        updatedAt: now,
      };
      this.collections[existingIdx] = updated;
      this.notifySubscribers();
      return updated;
    }

    const created: GameCollection = {
      id: collection.id || `col_${Date.now()}`,
      name: collection.name,
      description: collection.description,
      coverImage: collection.coverImage,
      iconName: collection.iconName || 'FolderHeart',
      gameIds: collection.gameIds || [],
      createdAt: now,
      updatedAt: now,
    };
    this.collections.push(created);
    this.notifySubscribers();
    return created;
  }

  public deleteCollection(collectionId: string): void {
    this.collections = this.collections.filter((c) => c.id !== collectionId);
    this.games = this.games.map((g) => ({
      ...g,
      collectionIds: g.collectionIds.filter((id) => id !== collectionId),
    }));
    this.notifySubscribers();
  }

  public updateSettings(partial: Partial<AppSettings>): AppSettings {
    this.settings = {
      ...this.settings,
      ...partial,
      consoleMode: partial.consoleMode
        ? {
            ...DEFAULT_APP_SETTINGS.consoleMode!,
            ...(this.settings.consoleMode || {}),
            ...partial.consoleMode,
          }
        : this.settings.consoleMode,
    };
    this.notifySubscribers();
    return { ...this.settings };
  }

  private recalculatePlatformCounts(): void {
    for (const p of this.platforms) {
      let total = 0;
      let installed = 0;
      let uninstalled = 0;

      for (const g of this.games) {
        const matchingSources = g.sources.filter((s) => s.platformId === p.platformId);
        if (matchingSources.length > 0) {
          total += 1;
          if (matchingSources.some((s) => s.installationStatus === 'installed')) {
            installed += 1;
          } else {
            uninstalled += 1;
          }
        }
      }

      p.importedGamesCount = total;
      p.installedGamesCount = installed;
      p.uninstalledGamesCount = uninstalled;
    }
  }
}
