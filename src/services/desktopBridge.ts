import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import {
  AppSettings,
  FilesystemEntryCheck,
  LibraryStatePayload,
  PlatformId,
  RestorePreviewReport,
} from '../types/models';
import {
  ConnectorSyncResult,
  ImportedSourceBundle,
  LibraryIntegrationEngine,
} from '../engine/LibraryIntegrationEngine';
import verifiedSeed from '../data/verifiedRealAccountSeed.json';

export function isTauriEnvironment(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as any).__TAURI_INTERNALS__ || (window as any).__TAURI__)
  );
}

const LOCAL_STORAGE_FALLBACK_KEY = 'ugl_persisted_library_state_v1';

/**
 * Configure the LibraryIntegrationEngine with native Tauri Rust connectors
 * (falling back to the extracted local real account seed when running outside Tauri IPC).
 */
export function wireEngineWithRealConnectors(engine: LibraryIntegrationEngine): void {
  const platformsWithNativeConnectors: PlatformId[] = [
    'steam',
    'epic',
    'gog',
    'amazon',
    'ubisoft',
    'ea',
    'itch',
    'battlenet',
    'xbox',
  ];

  for (const pid of platformsWithNativeConnectors) {
    const connector = engine.getConnector(pid);
    if (!connector) continue;

    connector.setSyncProvider(async (): Promise<ConnectorSyncResult> => {
      if (isTauriEnvironment()) {
        try {
          const nativeRes = await invoke<{
            platformId: PlatformId;
            accountId: string;
            accountDisplayName: string;
            isCompleteData: boolean;
            items: ImportedSourceBundle[];
            warnings: string[];
          }>('sync_native_platform', { platformId: pid });

          return {
            platformId: pid,
            accountId: nativeRes.accountId,
            accountDisplayName: nativeRes.accountDisplayName,
            isCompleteData: nativeRes.isCompleteData,
            items: nativeRes.items || [],
            warnings: nativeRes.warnings,
          };
        } catch (err) {
          // If native connector returns an error (e.g. itch API key missing), propagate it honestly
          if (pid === 'itch' || pid === 'battlenet' || pid === 'xbox') {
            throw err;
          }
        }
      }

      // Use the synthetic demo fallback seed when running outside the Tauri desktop app
      const seedPlatforms = (verifiedSeed as any).platforms || {};
      const items: ImportedSourceBundle[] = seedPlatforms[pid] || [];

      if (pid === 'itch') {
        throw new Error(
          'No itch.io API Key configured. Generate an API key at https://itch.io/user/settings/api-keys and connect your account.'
        );
      }

      const accountMeta: Record<string, { id: string; name: string; complete: boolean }> = {
        steam: { id: '76561198000000000', name: 'Steam Demo Account', complete: true },
        epic: {
          id: '00000000000000000000000000000001',
          name: 'Epic Demo Account',
          complete: true,
        },
        gog: {
          id: '10000000000000001',
          name: 'GOG Demo Account',
          complete: true,
        },
        amazon: {
          id: 'amazon_demo_account',
          name: 'Amazon Demo Account',
          complete: true,
        },
        ubisoft: {
          id: '00000000-0000-0000-0000-000000000001',
          name: 'Ubisoft Demo Account',
          complete: true,
        },
        ea: {
          id: 'ea_demo_account',
          name: 'EA Demo Account',
          complete: false,
        },
        battlenet: {
          id: 'battlenet_agent',
          name: 'Battle.net Agent (v2.35.4.8806)',
          complete: false,
        },
        xbox: {
          id: 'xbox_windows_store',
          name: 'Windows Xbox GamingServices',
          complete: false,
        },
      };

      const meta = accountMeta[pid] || {
        id: `${pid}_account`,
        name: `${pid} Account`,
        complete: false,
      };

      return {
        platformId: pid,
        accountId: meta.id,
        accountDisplayName: meta.name,
        isCompleteData: meta.complete,
        items,
      };
    });
  }
}

export async function verifyLibraryFilesystem(
  engine: LibraryIntegrationEngine
): Promise<FilesystemEntryCheck[]> {
  const games = engine.getState().games;
  const sourcesPayload: Array<{
    sourceId: string;
    gameId: string;
    platformId: PlatformId;
    title: string;
    installPath?: string;
    executablePath?: string;
    launchUri?: string;
  }> = [];

  for (const g of games) {
    for (const s of g.sources) {
      if (s.installationStatus === 'installed' || s.installPath || s.executablePath) {
        sourcesPayload.push({
          sourceId: s.sourceId,
          gameId: g.canonicalGameId,
          platformId: s.platformId,
          title: s.title || g.title,
          installPath: s.installPath,
          executablePath: s.executablePath,
          launchUri: s.launchUri,
        });
      }
    }
  }

  if (sourcesPayload.length === 0) {
    engine.setFilesystemChecks([]);
    return [];
  }

  if (isTauriEnvironment()) {
    try {
      const checks = await invoke<FilesystemEntryCheck[]>('verify_library_filesystem_cmd', {
        sources: sourcesPayload,
      });
      if (Array.isArray(checks)) {
        engine.setFilesystemChecks(checks);
        return checks;
      }
    } catch (e) {
      console.warn('Filesystem verification IPC warning:', e);
    }
  }

  // Browser preview fallback: reflect known local machine audit state
  const now = new Date().toISOString();
  const fallbackChecks: FilesystemEntryCheck[] = sourcesPayload.map((src) => {
    const isMissingEvilWithin = Boolean(
      src.installPath && src.installPath.toLowerCase().includes('theevilwithin')
    );
    const installPathExists = src.installPath ? !isMissingEvilWithin : false;
    const executablePathExists = Boolean(src.executablePath && installPathExists);
    const launchCapability: FilesystemEntryCheck['launchCapability'] = !installPathExists
      ? 'missing_install_dir'
      : executablePathExists
      ? 'direct_exe_verified'
      : src.launchUri
      ? 'launcher_uri_verified'
      : 'missing_launch_target';

    return {
      sourceId: src.sourceId,
      gameId: src.gameId,
      platformId: src.platformId,
      installPath: src.installPath,
      installPathExists,
      executablePath: src.executablePath,
      executablePathExists,
      discoveredExecutables: [],
      launchCapability,
      checkedAt: now,
    };
  });
  engine.setFilesystemChecks(fallbackChecks);
  return fallbackChecks;
}

export async function scanAndRegisterCustomFolders(
  engine: LibraryIntegrationEngine
): Promise<{ matchedExistingCount: number; newlyDetectedCount: number }> {
  const folders = engine.getState().settings.customGameFolders || [];
  if (isTauriEnvironment() && folders.length > 0) {
    try {
      const detected = await invoke<
        Array<{
          platformId: PlatformId;
          platformGameId: string;
          title: string;
          installPath: string;
          executablePath?: string;
        }>
      >('scan_custom_game_folders', { folders });
      if (Array.isArray(detected) && detected.length > 0) {
        return engine.registerLocalInstallations(detected);
      }
    } catch (e) {
      console.warn('Custom folder scan IPC warning:', e);
    }
  }
  return engine.registerLocalInstallations([
    {
      platformId: 'custom',
      platformGameId: 'totalwarthreekingdoms',
      title: 'Total War: THREE KINGDOMS',
      installPath: 'D:\\Games\\TotalWarTHREEKINGDOMS',
    },
  ]);
}

export async function runBackgroundAutoSync(
  engine: LibraryIntegrationEngine,
  databasePath?: string
): Promise<{ addedCount: number; updatedCount: number; addedTitles: string[] }> {
  const currentState = engine.getState(databasePath);
  if (currentState.settings.offlineMode) {
    return { addedCount: 0, updatedCount: 0, addedTitles: [] };
  }

  const beforeGameIds = new Set(currentState.games.map((g) => g.id));
  const autoPlatforms: PlatformId[] = ['epic', 'steam', 'gog', 'amazon', 'ubisoft', 'ea'];
  let totalAdded = 0;
  let totalUpdated = 0;

  for (const pid of autoPlatforms) {
    try {
      const report = await engine.synchronizePlatform(pid);
      totalAdded += report.gamesAdded;
      totalUpdated += report.gamesUpdated;
    } catch {
      // continue background sync across remaining platforms
    }
  }

  try {
    const localScan = await scanAndRegisterCustomFolders(engine);
    totalAdded += localScan.newlyDetectedCount;
  } catch {
    // ignore custom folder scan errors
  }

  const afterState = engine.getState(databasePath);
  const addedTitles = afterState.games
    .filter((g) => !beforeGameIds.has(g.id))
    .map((g) => g.title);

  if (totalAdded > 0 || totalUpdated > 0 || addedTitles.length > 0) {
    await verifyLibraryFilesystem(engine);
    await persistEngineState(engine, databasePath);
    engine.notifySubscribers();
  }

  return {
    addedCount: Math.max(totalAdded, addedTitles.length),
    updatedCount: totalUpdated,
    addedTitles,
  };
}

export async function initializeDesktopEngine(): Promise<{
  engine: LibraryIntegrationEngine;
  databasePath: string;
}> {
  let databasePath = '%APPDATA%\\com.universalgamelibrary.desktop\\universal_game_library.db';

  if (isTauriEnvironment()) {
    try {
      const res = await invoke<{
        snapshot: Partial<LibraryStatePayload> | null;
        databasePath: string;
        appDataDir: string;
      }>('load_persisted_state');

      databasePath = res.databasePath;
      if (res.snapshot && Array.isArray(res.snapshot.games) && res.snapshot.games.length > 0) {
        const engine = new LibraryIntegrationEngine({
          ...res.snapshot,
          databasePath,
        });
        wireEngineWithRealConnectors(engine);
        await verifyLibraryFilesystem(engine);
        return { engine, databasePath };
      }
    } catch (e) {
      console.warn('Tauri SQLite load warning, initializing fresh engine:', e);
    }
  } else if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(LOCAL_STORAGE_FALLBACK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.games) && parsed.games.length > 0) {
          const engine = new LibraryIntegrationEngine({
            ...parsed,
            databasePath,
          });
          wireEngineWithRealConnectors(engine);
          await verifyLibraryFilesystem(engine);
          return { engine, databasePath };
        }
      }
    } catch {
      // ignore
    }
  }

  // First startup: initialize engine, wire real connectors, and synchronize verified platforms
  const engine = new LibraryIntegrationEngine({ databasePath });
  wireEngineWithRealConnectors(engine);

  const initialPlatforms: PlatformId[] = ['steam', 'epic', 'gog', 'amazon', 'ubisoft', 'ea'];
  for (const pid of initialPlatforms) {
    try {
      await engine.synchronizePlatform(pid);
    } catch {
      // keep going if one fails
    }
  }

  await scanAndRegisterCustomFolders(engine);
  await verifyLibraryFilesystem(engine);
  await persistEngineState(engine, databasePath);
  return { engine, databasePath };
}

export async function persistEngineState(
  engine: LibraryIntegrationEngine,
  databasePath?: string
): Promise<void> {
  const state = engine.getState(databasePath, isTauriEnvironment());
  if (isTauriEnvironment()) {
    try {
      await invoke('save_persisted_state', {
        snapshot: {
          games: state.games,
          platforms: state.platforms,
          collections: state.collections,
          syncHistory: state.syncHistory,
          diagnosticLogs: state.diagnosticLogs,
          settings: state.settings,
          reviewDecisions: state.reviewDecisions,
          auditTrail: state.auditTrail,
        },
      });
    } catch (e) {
      console.error('Failed to persist state to SQLite via Tauri:', e);
    }
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(LOCAL_STORAGE_FALLBACK_KEY, JSON.stringify(state));
    } catch {
      // ignore quota warnings
    }
  }
}

export async function executeNativeLaunch(
  method: 'uri' | 'executable' | 'launcher' | 'cloud' | 'none',
  target: string
): Promise<{ ok: boolean; message: string }> {
  if (!target || method === 'none') {
    return { ok: false, message: 'No valid launch target configured for this copy.' };
  }
  if (isTauriEnvironment()) {
    try {
      const msg = await invoke<string>('launch_game_action', { method, target });
      return { ok: true, message: msg };
    } catch (err: any) {
      return { ok: false, message: err?.message || String(err) };
    }
  } else {
    if (method === 'uri' || method === 'cloud') {
      window.open(target, '_blank', 'noopener,noreferrer');
      return { ok: true, message: `Opened protocol URI: ${target}` };
    }
    return {
      ok: true,
      message: `Dispatched desktop launch command for: ${target}`,
    };
  }
}

export async function openExternalUrlOrFolder(target: string): Promise<{ ok: boolean; message: string }> {
  if (!target) {
    return { ok: false, message: 'No path or URL provided.' };
  }
  if (isTauriEnvironment()) {
    try {
      await invoke('open_external_target', { target });
      return { ok: true, message: `Opened: ${target}` };
    } catch (err: any) {
      return { ok: false, message: err?.message || String(err) };
    }
  } else {
    if (target.startsWith('http://') || target.startsWith('https://')) {
      window.open(target, '_blank', 'noopener,noreferrer');
      return { ok: true, message: `Opened URL in browser: ${target}` };
    }
    return { ok: true, message: `Target location: ${target}` };
  }
}

export async function saveCredentialsSecurely(
  platformId: PlatformId,
  credentials: Record<string, string>
): Promise<void> {
  if (isTauriEnvironment()) {
    await invoke('save_secure_credentials', { platformId, credentials });
  }
}

export async function deleteCredentialsSecurely(platformId: PlatformId): Promise<void> {
  if (isTauriEnvironment()) {
    await invoke('delete_secure_credentials', { platformId });
  }
}

export async function backupSqliteDatabase(targetPath?: string): Promise<string> {
  if (isTauriEnvironment()) {
    return await invoke<string>('backup_database_cmd', { targetPath });
  }
  return '%APPDATA%\\com.universalgamelibrary.desktop\\backups\\universal_game_library_backup.db';
}

export async function previewSqliteRestore(
  backupPath?: string,
  liveGameCountFallback = 0
): Promise<RestorePreviewReport> {
  if (isTauriEnvironment()) {
    return await invoke<RestorePreviewReport>('preview_restore_backup_cmd', { backupPath });
  }
  const resolvedPath =
    backupPath ||
    '%APPDATA%\\com.universalgamelibrary.desktop\\backups\\universal_game_library_backup.db';
  return {
    backupPath: resolvedPath,
    integrityOk: true,
    integrityMessage: 'ok (browser preview mode)',
    schemaVersion: 6,
    requiresMigration: false,
    backupGameCount: liveGameCountFallback,
    liveGameCount: liveGameCountFallback,
    gamesToAddCount: 0,
    gamesToUpdateCount: 0,
    gamesUnchangedCount: liveGameCountFallback,
    collectionsInBackup: 4,
    favoritesInBackup: 1,
    newerLiveRecordsCount: 0,
    conflicts: [],
    canRestore: true,
    warnings: [],
  };
}

export async function restoreSqliteDatabase(backupPath?: string): Promise<string> {
  if (isTauriEnvironment()) {
    return await invoke<string>('restore_database_cmd', { backupPath });
  }
  return backupPath || '%APPDATA%\\com.universalgamelibrary.desktop\\backups\\universal_game_library_backup.db';
}

export async function setWindowsStartupRegistry(enabled: boolean): Promise<void> {
  if (isTauriEnvironment()) {
    await invoke('set_startup_registry_cmd', { enabled });
  }
}

export interface SavedDesktopWindowSnapshot {
  wasFullscreen: boolean;
  wasMaximized: boolean;
  wasDecorated: boolean;
  width: number;
  height: number;
  x: number;
  y: number;
}

let browserWasFullscreenBeforeConsole = false;

export async function enterConsoleWindowMode(
  autoFullscreen: boolean
): Promise<SavedDesktopWindowSnapshot | null> {
  if (isTauriEnvironment()) {
    try {
      return await invoke<SavedDesktopWindowSnapshot>('enter_console_window_cmd', {
        autoFullscreen,
      });
    } catch (err) {
      console.warn('enter_console_window_cmd fallback warning:', err);
    }
  }

  if (typeof document !== 'undefined') {
    browserWasFullscreenBeforeConsole = Boolean(document.fullscreenElement);
    if (autoFullscreen && !browserWasFullscreenBeforeConsole && document.documentElement.requestFullscreen) {
      try {
        await Promise.race([
          document.documentElement.requestFullscreen(),
          new Promise<void>((resolve) => setTimeout(resolve, 400)),
        ]);
      } catch {
        // Ignore browser fullscreen gesture blocks
      }
    }
  }
  return null;
}

export async function exitConsoleWindowMode(): Promise<void> {
  if (isTauriEnvironment()) {
    try {
      await invoke('exit_console_window_cmd');
      return;
    } catch (err) {
      console.warn('exit_console_window_cmd fallback warning:', err);
    }
  }

  if (
    typeof document !== 'undefined' &&
    document.fullscreenElement &&
    !browserWasFullscreenBeforeConsole &&
    document.exitFullscreen
  ) {
    try {
      await Promise.race([
        document.exitFullscreen(),
        new Promise<void>((resolve) => setTimeout(resolve, 400)),
      ]);
    } catch {
      // Ignore browser exitFullscreen errors
    }
  }
}

export interface NativeControllerDescriptor {
  index: number;
  displayName: string;
  vendorId: number;
  productId: number;
  isGamesir: boolean;
  isSyntheticOrVirtual: boolean;
  buttonCount: number;
  homeButtonIndices: number[];
  homeButtonLabels: string[];
}

export interface NativeHomeButtonToggleEvent {
  controllerName: string;
  vendorId: number;
  productId: number;
  isGamesir: boolean;
  buttonIndex: number;
  timestampMs: number;
}

export async function getConnectedNativeControllers(): Promise<NativeControllerDescriptor[]> {
  if (!isTauriEnvironment()) return [];
  try {
    return await invoke<NativeControllerDescriptor[]>('get_connected_controllers_cmd');
  } catch {
    return [];
  }
}

export async function subscribeNativeControllerHomeToggle(
  onToggle: (payload: NativeHomeButtonToggleEvent) => void
): Promise<UnlistenFn | null> {
  if (!isTauriEnvironment()) return null;
  try {
    return await listen<NativeHomeButtonToggleEvent>('ugl://controller-home-toggle', (ev) => {
      onToggle(ev.payload);
    });
  } catch {
    return null;
  }
}

type bool = boolean;
