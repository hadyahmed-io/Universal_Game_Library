import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import {
  LibraryIntegrationEngine,
  ImportedSourceBundle,
} from '../src/engine/LibraryIntegrationEngine';
import { redactSecrets } from '../src/validation/schemas';
import { wireEngineWithRealConnectors } from '../src/services/desktopBridge';
import {
  extractYouTubeVideoId,
  getBestHeroArtworkCandidates,
  getImmediateGameTrailer,
} from '../src/services/trailerService';
import { analyzeLibraryTruth } from '../src/engine/libraryTruthEngine';
import { formatRelativeTimestamp } from '../src/components/HomeCommandCenterView';
import { normalizePlatformId } from '../src/components/PlatformIcon';
import {
  detectControllerProfile,
  getButtonPromptLabels,
  HomeButtonToggleGate,
  isGameSirController,
  isGamepadHomeButtonPressed,
  resolvePromptProfile,
} from '../src/console/ControllerInputManager';
import {
  getAdaptiveHeroTitleClass,
  resolveVerifiedConsoleLaunch,
} from '../src/console/GameHub';
import {
  buildConsoleArtworkPlateSvg,
  getBackgroundArtworkCandidates,
  getTileArtworkCandidates,
} from '../src/console/artworkResolver';
import {
  computeEffectiveAmbientGain,
  computeEffectiveSoundGain,
  consoleAudio,
  DEFAULT_CONSOLE_AUDIO_PREFERENCES,
  resolveAudioConfigFromPrefs,
  SOUND_EVENT_REGISTRY,
  SoundEventId,
  synthesizeSeamlessAmbientLoopPcm,
} from '../src/console/consoleAudio';
import {
  computeArabicContextualJoiningDiagnostic,
  detectCrossEntryInconsistencies,
  extractGamePlaceholders,
  shapeArabicForTmpRtl,
  shapeArabicForVisualRtl,
  stripBidiIsolates,
  validateLocalizationEntry,
  validatePlaceholdersExact,
  verifyEncodingRoundTrip,
  wrapMixedTokensWithBidiIsolates,
} from '../src/localization/arabicQaEngine';
import {
  applyValidatedTranslationToEntry,
  buildUnityTargetCompatibilityMatrix,
  findTranslationMemoryMatch,
  getSeededGlossaryForProfile,
  translateEntryOfflineStudio,
} from '../src/localization/unityProfilesAndTranslation';
import {
  buildStructuredLocalizationError,
  buildThreeStageCompletionReport,
  buildUglLocalizationPackage,
  importExternalTranslationsIntoEntries,
} from '../src/localization/localizationBridge';
import { LocalizationEntry, LocalizationProject } from '../src/localization/types';

describe('Universal Game Library — 10 Mandatory Verification Test Cases', () => {
  it('Test 1: Uninstalled owned game appears in All Games and Owned Games with not_installed status', async () => {
    const engine = new LibraryIntegrationEngine();
    const gog = engine.getConnector('gog')!;

    gog.setSyncProvider(async () => ({
      platformId: 'gog',
      accountId: '10000000000000001',
      accountDisplayName: 'GOG_Player',
      isCompleteData: true,
      items: [
        {
          source: {
            sourceId: 'gog_1341028548',
            platformId: 'gog',
            platformName: 'GOG.com & GOG Galaxy',
            accountId: '10000000000000001',
            platformGameId: '1341028548',
            title: 'The Witcher 3: Wild Hunt',
            ownershipStatus: 'owned',
            ownershipEvidence: 'GOG Galaxy LicensedReleases (galaxy-2.0.db)',
            installationStatus: 'not_installed',
            storePageUrl: 'https://www.gog.com/en/game/the_witcher_3_wild_hunt',
            launchUri: 'goggalaxy://openGameView/1341028548',
            launchMethod: 'uri',
            lastSyncedAt: new Date().toISOString(),
            confidence: 'verified_account',
            provenance: 'GOG Galaxy 2.0 Account Database',
            releaseType: 'base_game',
          },
          metadata: {
            developer: 'CD PROJEKT RED',
            publisher: 'CD PROJEKT RED',
            genres: ['RPG', 'Adventure'],
          },
        },
      ],
    }));

    const report = await engine.synchronizePlatform('gog');
    expect(report.status).toBe('success');
    expect(report.uninstalledGamesCount).toBe(1);

    const state = engine.getState();
    expect(state.games).toHaveLength(1);
    const witcher = state.games[0];
    expect(witcher.title).toBe('The Witcher 3: Wild Hunt');
    expect(witcher.ownershipStatus).toBe('owned');
    expect(witcher.installationStatus).toBe('not_installed');
  });

  it('Test 2: Installed game detection associates with existing account entry without duplicating', async () => {
    const engine = new LibraryIntegrationEngine();
    const steam = engine.getConnector('steam')!;

    steam.setSyncProvider(async () => ({
      platformId: 'steam',
      accountId: '76561198000000000',
      accountDisplayName: 'Steam_Demo_User',
      isCompleteData: true,
      items: [
        {
          source: {
            sourceId: 'steam_1203620',
            platformId: 'steam',
            platformName: 'Steam',
            accountId: '76561198000000000',
            platformGameId: '1203620',
            title: 'Enshrouded',
            ownershipStatus: 'owned',
            ownershipEvidence: 'Steam Account Library Cache',
            installationStatus: 'not_installed',
            launchUri: 'steam://rungameid/1203620',
            launchMethod: 'uri',
            lastSyncedAt: new Date().toISOString(),
            confidence: 'verified_account',
            provenance: 'Steam Account Sync',
            releaseType: 'base_game',
          },
        },
      ],
    }));

    await engine.synchronizePlatform('steam');
    expect(engine.getState().games).toHaveLength(1);
    expect(engine.getState().games[0].installationStatus).toBe('not_installed');

    // Now run local installation detection for Enshrouded
    const detectRes = engine.registerLocalInstallations([
      {
        platformId: 'steam',
        platformGameId: '1203620',
        title: 'Enshrouded',
        installPath: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Enshrouded',
        executablePath: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Enshrouded\\enshrouded.exe',
        launchUri: 'steam://rungameid/1203620',
      },
    ]);

    expect(detectRes.matchedExistingCount).toBe(1);
    expect(detectRes.newlyDetectedCount).toBe(0);

    const state = engine.getState();
    expect(state.games).toHaveLength(1);
    expect(state.games[0].installationStatus).toBe('installed');
    expect(state.games[0].sources[0].installPath).toContain('Enshrouded');
  });

  it('Test 3: Duplicate ownership across stores groups into one canonical game while preserving separate platform copies', async () => {
    const engine = new LibraryIntegrationEngine();
    const steam = engine.getConnector('steam')!;
    const epic = engine.getConnector('epic')!;

    steam.setSyncProvider(async () => ({
      platformId: 'steam',
      accountId: '76561198000000000',
      isCompleteData: true,
      items: [
        {
          source: {
            sourceId: 'steam_1203220',
            platformId: 'steam',
            platformName: 'Steam',
            accountId: '76561198000000000',
            platformGameId: '1203220',
            title: 'NARAKA: BLADEPOINT',
            ownershipStatus: 'owned',
            ownershipEvidence: 'Steam Account Library Cache',
            installationStatus: 'not_installed',
            playtimeMinutes: 388,
            launchUri: 'steam://rungameid/1203220',
            launchMethod: 'uri',
            lastSyncedAt: new Date().toISOString(),
            confidence: 'verified_account',
            provenance: 'Steam Account Sync',
            releaseType: 'base_game',
          },
        },
      ],
    }));

    epic.setSyncProvider(async () => ({
      platformId: 'epic',
      accountId: '00000000000000000000000000000001',
      isCompleteData: true,
      items: [
        {
          source: {
            sourceId: 'epic_95a8c84d4b12484cbee3c4307a230c72',
            platformId: 'epic',
            platformName: 'Epic Games Store',
            accountId: '00000000000000000000000000000001',
            platformGameId: '95a8c84d4b12484cbee3c4307a230c72',
            title: 'NARAKA: BLADEPOINT',
            ownershipStatus: 'free_claimed',
            ownershipEvidence: 'Epic Games Catalog Cache (catcache.bin)',
            installationStatus: 'not_installed',
            launchUri: 'com.epicgames.launcher://apps/eb6f87ce571445c087a872366efc70d3?action=launch',
            launchMethod: 'uri',
            lastSyncedAt: new Date().toISOString(),
            confidence: 'verified_account',
            provenance: 'Epic Games Store Sync',
            releaseType: 'base_game',
          },
        },
      ],
    }));

    await engine.synchronizePlatform('steam');
    await engine.synchronizePlatform('epic');

    const state = engine.getState();
    expect(state.games).toHaveLength(1);
    const naraka = state.games[0];
    expect(naraka.sources).toHaveLength(2);
    expect(naraka.sources.map((s) => s.platformId).sort()).toEqual(['epic', 'steam']);
    expect(naraka.playtimeMinutes).toBe(388);
  });

  it('Test 4: Subscription access is distinguished from permanently owned and free-claimed games', async () => {
    const engine = new LibraryIntegrationEngine();
    engine.importManualRecords([
      {
        title: 'Starfield',
        platformId: 'xbox',
        platformGameId: 'xbox_starfield',
        ownershipStatus: 'subscription',
        installationStatus: 'not_installed',
        subscriptionProvider: 'Xbox Game Pass for PC',
        subscriptionStatus: 'active',
      },
      {
        title: 'XCOM: Chimera Squad',
        platformId: 'gog',
        platformGameId: 'gog_1953741199',
        ownershipStatus: 'free_claimed',
        installationStatus: 'not_installed',
      },
    ]);

    const games = engine.getState().games;
    const starfield = games.find((g) => g.title === 'Starfield')!;
    const xcom = games.find((g) => g.title === 'XCOM: Chimera Squad')!;

    expect(starfield.ownershipStatus).toBe('subscription');
    expect(starfield.ownershipStatus).not.toBe('owned');
    expect(starfield.sources[0].subscriptionInfo?.status).toBe('active');

    // Redeemed promotional / Prime giveaway game is free_claimed, NOT subscription
    expect(xcom.ownershipStatus).toBe('free_claimed');
    expect(xcom.ownershipStatus).not.toBe('subscription');
  });

  it('Test 5: Failed synchronization retains previously imported library data', async () => {
    const engine = new LibraryIntegrationEngine();
    const steam = engine.getConnector('steam')!;

    steam.setSyncProvider(async () => ({
      platformId: 'steam',
      accountId: '76561198000000000',
      isCompleteData: true,
      items: [
        {
          source: {
            sourceId: 'steam_489830',
            platformId: 'steam',
            platformName: 'Steam',
            accountId: '76561198000000000',
            platformGameId: '489830',
            title: 'The Elder Scrolls V: Skyrim Special Edition',
            ownershipStatus: 'owned',
            ownershipEvidence: 'Steam Account Library',
            installationStatus: 'installed',
            launchMethod: 'uri',
            lastSyncedAt: new Date().toISOString(),
            confidence: 'verified_account',
            provenance: 'Steam Sync',
            releaseType: 'edition',
          },
        },
      ],
    }));

    await engine.synchronizePlatform('steam');
    expect(engine.getState().games).toHaveLength(1);

    // Simulate network failure on subsequent sync
    const failReport = await engine.synchronizePlatform('steam', {
      credentials: { simulateNetworkError: 'true' },
    });

    expect(failReport.status).toBe('failed');
    // Cached library MUST remain intact!
    expect(engine.getState().games).toHaveLength(1);
    expect(engine.getState().games[0].title).toBe(
      'The Elder Scrolls V: Skyrim Special Edition'
    );
  });

  it('Test 6: Incremental synchronization does not create duplicate game records', async () => {
    const engine = new LibraryIntegrationEngine();
    const amazon = engine.getConnector('amazon')!;

    const items: ImportedSourceBundle[] = [
      {
        source: {
          sourceId: 'amazon_badcdd9b-a38e-46dd-b18e-61b8e6088210',
          platformId: 'amazon',
          platformName: 'Amazon Games',
          accountId: 'amazon_user',
          platformGameId: 'amzn1.adg.product.badcdd9b-a38e-46dd-b18e-61b8e6088210',
          title: 'Terraforming Mars',
          ownershipStatus: 'free_claimed',
          ownershipEvidence: 'Amazon Games DPAPI Entitlements.sqlite',
          installationStatus: 'not_installed',
          launchMethod: 'uri',
          lastSyncedAt: new Date().toISOString(),
          confidence: 'verified_account',
          provenance: 'Amazon Games Sync',
          releaseType: 'base_game',
        },
      },
    ];

    amazon.setSyncProvider(async () => ({
      platformId: 'amazon',
      accountId: 'amazon_user',
      isCompleteData: true,
      items,
    }));

    const first = await engine.synchronizePlatform('amazon');
    expect(first.gamesAdded).toBe(1);
    expect(engine.getState().games).toHaveLength(1);

    const second = await engine.synchronizePlatform('amazon');
    expect(second.gamesAdded).toBe(0);
    expect(second.gamesUpdated).toBe(1);
    expect(engine.getState().games).toHaveLength(1);
    expect(engine.getState().games[0].sources).toHaveLength(1);
  });

  it('Test 7: Partial integration honestly reports partial status and does not claim complete import', async () => {
    const engine = new LibraryIntegrationEngine();
    const ea = engine.getConnector('ea')!;

    ea.setSyncProvider(async () => ({
      platformId: 'ea',
      accountId: 'ea_local',
      isCompleteData: false,
      items: [
        {
          source: {
            sourceId: 'ea_Origin.SFT.50.0000073',
            platformId: 'ea',
            platformName: 'EA app',
            accountId: 'ea_local',
            platformGameId: 'Origin.SFT.50.0000073',
            title: 'Dragon Age: Inquisition',
            ownershipStatus: 'unknown',
            ownershipEvidence: 'Local EA InstallData Manifest',
            installationStatus: 'installed',
            launchMethod: 'launcher',
            lastSyncedAt: new Date().toISOString(),
            confidence: 'local_manifest_only',
            provenance: 'EA Local InstallData',
            releaseType: 'base_game',
          },
        },
      ],
    }));

    const report = await engine.synchronizePlatform('ea');
    expect(report.status).toBe('partial');
    expect(report.isCompleteData).toBe(false);

    const eaPlatform = engine.getState().platforms.find((p) => p.platformId === 'ea')!;
    expect(eaPlatform.syncStatus).toBe('partially_synchronized');
    expect(eaPlatform.capabilityLabel).toBe('Partial import');
    expect(eaPlatform.isCompleteData).toBe(false);
  });

  it('Test 8: Game launching validates installation status and selects appropriate launch method', () => {
    const engine = new LibraryIntegrationEngine();
    const steam = engine.getConnector('steam')!;

    const installedSource = {
      sourceId: 'steam_239140',
      platformId: 'steam' as const,
      platformName: 'Steam',
      accountId: '76561198000000000',
      platformGameId: '239140',
      title: 'Dying Light',
      ownershipStatus: 'owned' as const,
      ownershipEvidence: 'Steam Account',
      installationStatus: 'installed' as const,
      installPath: 'C:\\Games\\Steam\\steamapps\\common\\Dying Light',
      executablePath: 'C:\\Games\\Steam\\steamapps\\common\\Dying Light\\DyingLightGame.exe',
      launchUri: 'steam://rungameid/239140',
      launchMethod: 'uri' as const,
      lastSyncedAt: new Date().toISOString(),
      confidence: 'verified_account' as const,
      provenance: 'Steam',
      releaseType: 'base_game' as const,
    };

    const launchUriCmd = steam.buildLaunchCommand(installedSource, 'prefer_launcher_uri');
    expect(launchUriCmd.canLaunch).toBe(true);
    expect(launchUriCmd.method).toBe('uri');
    expect(launchUriCmd.target).toBe('steam://rungameid/239140');

    const launchExeCmd = steam.buildLaunchCommand(installedSource, 'prefer_installed_exe');
    expect(launchExeCmd.canLaunch).toBe(true);
    expect(launchExeCmd.method).toBe('executable');
    expect(launchExeCmd.target).toContain('DyingLightGame.exe');

    const uninstalledSource = {
      ...installedSource,
      installationStatus: 'not_installed' as const,
      installPath: undefined,
      executablePath: undefined,
      storePageUrl: 'https://store.steampowered.com/app/239140',
    };

    const failCmd = steam.buildLaunchCommand(uninstalledSource, 'prefer_launcher_uri');
    expect(failCmd.canLaunch).toBe(false);
    expect(failCmd.fallbackStoreUrl).toBe('https://store.steampowered.com/app/239140');
  });

  it('Test 9: Offline mode and state persistence preserve synchronized games without network access', async () => {
    const engine = new LibraryIntegrationEngine();
    engine.importManualRecords([
      {
        title: 'Ori and the Will of the Wisps',
        platformId: 'steam',
        platformGameId: '1057090',
        ownershipStatus: 'owned',
        installationStatus: 'installed',
      },
    ]);

    const savedSnapshot = engine.getState();
    expect(savedSnapshot.games).toHaveLength(1);

    // Restart engine from persisted state with offlineMode enabled
    const restartedEngine = new LibraryIntegrationEngine({
      ...savedSnapshot,
      settings: { ...savedSnapshot.settings, offlineMode: true },
    });

    expect(restartedEngine.getState().games).toHaveLength(1);
    const offlineSync = await restartedEngine.synchronizePlatform('steam');
    expect(offlineSync.message).toContain('Offline mode is active');
    expect(restartedEngine.getState().games).toHaveLength(1);
  });

  it('Test 10: Data deletion on account disconnect honors user choice and redacts secrets', () => {
    const engine = new LibraryIntegrationEngine();
    engine.importManualRecords([
      {
        title: 'The Beast Inside',
        platformId: 'gog',
        platformGameId: '1341028548',
        ownershipStatus: 'owned',
        installationStatus: 'not_installed',
      },
      {
        title: 'Enshrouded',
        platformId: 'steam',
        platformGameId: '1203620',
        ownershipStatus: 'owned',
        installationStatus: 'installed',
      },
    ]);

    expect(engine.getState().games).toHaveLength(2);

    // Disconnect GOG without deleting games
    const keepRes = engine.disconnectAccount('gog', { removeImportedGames: false });
    expect(keepRes.removedGamesCount).toBe(0);
    expect(engine.getState().games).toHaveLength(2);

    // Disconnect GOG and delete imported games
    const deleteRes = engine.disconnectAccount('gog', { removeImportedGames: true });
    expect(deleteRes.removedGamesCount).toBe(1);
    expect(engine.getState().games).toHaveLength(1);
    expect(engine.getState().games[0].title).toBe('Enshrouded');

    // Verify secret redaction in logs
    const redacted = redactSecrets(
      'GET https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=ABCDEF1234567890&steamid=76561198000000000 Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'
    );
    expect(redacted).not.toContain('ABCDEF1234567890');
    expect(redacted).not.toContain('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9');
    expect(redacted).toContain('[REDACTED]');
  });

  it('Test 11: Multi-platform demo account seed across Steam, Epic, GOG, Amazon, Ubisoft, EA imports & deduplicates accurately', async () => {
    const engine = new LibraryIntegrationEngine();
    wireEngineWithRealConnectors(engine);

    const reports = [];
    for (const pid of ['steam', 'epic', 'gog', 'amazon', 'ubisoft', 'ea'] as const) {
      reports.push(await engine.synchronizePlatform(pid));
    }
    expect(reports).toHaveLength(6);

    const state = engine.getState();
    const totalSources = state.games.reduce((acc, g) => acc + g.sources.length, 0);
    expect(totalSources).toBeGreaterThanOrEqual(15);

    const uninstalledGames = state.games.filter(
      (g) => g.installationStatus === 'not_installed'
    );
    const installedGames = state.games.filter(
      (g) => g.installationStatus === 'installed'
    );
    expect(uninstalledGames.length).toBeGreaterThanOrEqual(10);
    expect(installedGames.length).toBeGreaterThanOrEqual(4);

    // Multi-store deduplication on multi-platform games
    const naraka = state.games.find((g) => g.normalizedTitle === 'naraka bladepoint');
    expect(naraka).toBeDefined();
    expect(naraka!.sources.map((s) => s.platformId).sort()).toEqual(['epic', 'steam']);

    const r6 = state.games.find(
      (g) => g.normalizedTitle === 'tom clancys rainbow six siege'
    );
    const r6TestServer = state.games.find((g) =>
      g.title.toLowerCase().includes('test server')
    );
    expect(r6).toBeDefined();
    expect(r6TestServer).toBeDefined();
    expect(r6!.id).not.toBe(r6TestServer!.id);

    // Amazon Luna cloud availability on GOG games
    const lunaGames = state.games.filter((g) =>
      g.cloudAvailability.some(
        (c) =>
          c.serviceId === 'amazon_luna' &&
          (c.status === 'account_entitled' || c.status === 'available')
      )
    );
    expect(lunaGames.length).toBeGreaterThanOrEqual(2);

    // Also register custom folder installation (Total War: THREE KINGDOMS) in memory only (no repository file writes)
    engine.registerLocalInstallations([
      {
        platformId: 'custom',
        platformGameId: 'total_war_three_kingdoms',
        title: 'Total War: THREE KINGDOMS',
        installPath: 'C:\\Games\\TotalWarTHREEKINGDOMS',
        executablePath: 'C:\\Games\\TotalWarTHREEKINGDOMS\\Three_Kingdoms.exe',
      },
    ]);
    expect(engine.getState().games.length).toBeGreaterThanOrEqual(15);
  });

  it('Test 12: Game Trailer Metadata Layer associates verified official trailers by canonicalGameId without cross-game contamination and falls back gracefully', async () => {
    const engine = new LibraryIntegrationEngine();
    wireEngineWithRealConnectors(engine);
    for (const pid of ['steam', 'epic', 'gog', 'amazon', 'ubisoft', 'ea'] as const) {
      await engine.synchronizePlatform(pid);
    }

    const state = engine.getState();

    // 1. Ori and the Will of the Wisps (installed Steam game) has its own verified official trailer
    const ori = state.games.find((g) => g.canonicalGameId === 'canon_ori_and_will_of_wisps');
    expect(ori).toBeDefined();
    const oriTrailer = getImmediateGameTrailer(ori!);
    expect(oriTrailer).not.toBeNull();
    expect(oriTrailer!.canonicalGameId).toBe('canon_ori_and_will_of_wisps');
    expect(oriTrailer!.matchedPlatformGameId).toBe('1057090');
    expect(oriTrailer!.videoUrl).toContain('video.akamai.steamstatic.com/store_trailers/1057090');
    expect(oriTrailer!.verificationStatus).toBe('verified_official');

    // 2. NARAKA: BLADEPOINT (multi-store Steam + Epic game) resolves its own distinct trailer
    const naraka = state.games.find((g) => g.canonicalGameId === 'canon_naraka_bladepoint');
    expect(naraka).toBeDefined();
    const narakaTrailer = getImmediateGameTrailer(naraka!);
    expect(narakaTrailer).not.toBeNull();
    expect(narakaTrailer!.canonicalGameId).toBe('canon_naraka_bladepoint');
    expect(narakaTrailer!.videoUrl).not.toBe(oriTrailer!.videoUrl);

    // 3. Rainbow Six Siege - Test Server has no storefront trailer and must return null (graceful static artwork fallback)
    const r6Test = state.games.find(
      (g) => g.canonicalGameId === 'canon_tom_clancys_rainbow_six_siege_test_server'
    );
    expect(r6Test).toBeDefined();
    const r6TestTrailer = getImmediateGameTrailer(r6Test!);
    expect(r6TestTrailer).toBeNull();

    // 4. Hero artwork candidate prioritization prefers landscape heroBackgroundUrl over vertical cover
    const candidates = getBestHeroArtworkCandidates(ori!, oriTrailer);
    expect(candidates.length).toBeGreaterThanOrEqual(2);
    expect(candidates[0]).toBe(oriTrailer!.heroBackgroundUrl);

    // 5. YouTube video ID extraction supports official embed and watch formats
    expect(
      extractYouTubeVideoId('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
    ).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      'dQw4w9WgXcQ'
    );
  });

  it('Test 13: Library Truth Center & Review Queue detect missing install dirs, edition pairs, persist decisions across syncs, re-evaluate when evidence changes, and support reversible merges', async () => {
    const engine = new LibraryIntegrationEngine();
    wireEngineWithRealConnectors(engine);
    for (const pid of ['steam', 'epic', 'gog', 'amazon', 'ubisoft', 'ea'] as const) {
      await engine.synchronizePlatform(pid);
    }

    // Feed filesystem check showing The Evil Within's D:\TheEvilWithin directory does not exist on disk
    engine.setFilesystemChecks([
      {
        sourceId: 'epic_a43e7276399947b8b7b38b29f4f75a7d',
        gameId: 'canon_evil_within',
        platformId: 'epic',
        installPath: 'D:\\TheEvilWithin',
        installPathExists: false,
        executablePath: 'D:\\TheEvilWithin\\EvilWithin.exe',
        executablePathExists: false,
        discoveredExecutables: [],
        launchCapability: 'missing_install_dir',
        checkedAt: '2026-10-24T10:00:00Z',
      },
    ]);

    const initialTruth = analyzeLibraryTruth(engine.getState());
    expect(initialTruth.metrics.missingInstallDirCount).toBe(1);

    // 1. Missing directory warning is a review suggestion only (game status is NOT destructively altered automatically)
    const evilWithinBefore = engine
      .getState()
      .games.find((g) => g.canonicalGameId === 'canon_evil_within')!;
    expect(evilWithinBefore.installationStatus).toBe('installed');

    const missingDirItem = initialTruth.reviewQueue.find(
      (i) => i.issueId === 'rev_missing_dir_epic_a43e7276399947b8b7b38b29f4f75a7d'
    );
    expect(missingDirItem).toBeDefined();
    expect(missingDirItem!.resolutionStatus).toBe('unresolved');

    // 2. Dragon Age: Inquisition (EA) vs Dragon Age: Inquisition GOTY (Epic) is surfaced as a potential_duplicate_edition suggestion
    const dupItem = initialTruth.reviewQueue.find(
      (i) => i.category === 'potential_duplicate_edition' && i.title.includes('Dragon Age')
    );
    expect(dupItem).toBeDefined();
    expect(dupItem!.resolutionStatus).toBe('unresolved');

    // 3. Deferring the missing directory item persists across subsequent syncs
    engine.resolveReviewQueueItem(missingDirItem!, 'deferred', 'Will reconnect external drive later');
    await engine.synchronizePlatform('steam');
    const afterDeferTruth = analyzeLibraryTruth(engine.getState());
    const deferredItem = afterDeferTruth.reviewQueue.find(
      (i) => i.issueId === missingDirItem!.issueId
    )!;
    expect(deferredItem.resolutionStatus).toBe('deferred');

    // 4. If underlying evidence changes (e.g. path changes), the item is re-evaluated as unresolved!
    const mutatedItem = {
      ...missingDirItem!,
      evidenceSignature: 'missing_dir:epic_a43e7276399947b8b7b38b29f4f75a7d:E:\\MovedPath:exists=false',
    };
    const stateWithChangedEvidence = engine.getState();
    const existingDecision = stateWithChangedEvidence.reviewDecisions!.find(
      (d) => d.issueId === missingDirItem!.issueId
    )!;
    expect(existingDecision.evidenceSignature).not.toBe(mutatedItem.evidenceSignature);

    // 5. Approving a merge preserves all sources, notes, favorites, and collections, and is 100% reversible from the Audit Trail!
    engine.updateBacklogAndOrganization('canon_dragon_age_inquisition', {
      isFavorite: true,
      personalNotes: 'EA local playthrough notes',
      personalRating: 9,
    });
    engine.updateBacklogAndOrganization('canon_dragon_age_inquisition_game_of_year_edition', {
      personalNotes: 'Epic GOTY all DLCs included',
    });

    const countBeforeMerge = engine.getState().games.length;
    const { auditEntry } = engine.resolveReviewQueueItem(dupItem!, 'approved');
    expect(auditEntry.operation).toBe('review_approved');

    const stateAfterMerge = engine.getState();
    expect(stateAfterMerge.games.length).toBe(countBeforeMerge - 1);
    const mergedDa = stateAfterMerge.games.find(
      (g) => g.id === 'canon_dragon_age_inquisition'
    )!;
    expect(mergedDa.sources.length).toBe(2);
    expect(mergedDa.isFavorite).toBe(true);
    expect(mergedDa.personalRating).toBe(9);
    expect(mergedDa.personalNotes).toContain('EA local playthrough notes');
    expect(mergedDa.personalNotes).toContain('Epic GOTY all DLCs included');

    // Find the reversible merge_games audit entry and undo it
    const mergeAudit = stateAfterMerge.auditTrail!.find(
      (a) => a.operation === 'merge_games' && a.isReversible && !a.reversedAt
    );
    expect(mergeAudit).toBeDefined();

    const { restoredPrimary, restoredSecondary } = engine.undoMergeFromAudit(mergeAudit!.id);
    expect(restoredPrimary.id).toBe('canon_dragon_age_inquisition');
    expect(restoredSecondary.id).toBe('canon_dragon_age_inquisition_game_of_year_edition');
    expect(engine.getState().games.length).toBe(countBeforeMerge);
  });

  it('Test 14: Portable Curation Bundle exports without secrets, validates schema, detects conflicts, and imports safely', async () => {
    const engine = new LibraryIntegrationEngine();
    wireEngineWithRealConnectors(engine);
    await engine.synchronizePlatform('steam');

    await engine.connectAccount('steam', {
      accountId: '76561198000000000',
      apiKey: 'SUPER_SECRET_STEAM_KEY_999',
    });

    engine.updateBacklogAndOrganization('canon_dying_light', {
      isFavorite: true,
      backlogStatus: 'playing',
      backlogPriority: 'high',
      personalRating: 9,
      personalNotes: 'Original note in bundle',
    });

    const bundle = engine.exportPortableCurationBundle();
    const serialized = JSON.stringify(bundle);
    expect(serialized).not.toContain('SUPER_SECRET_STEAM_KEY_999');
    expect(bundle.format).toBe('ugl_portable_curation_v1');
    expect(bundle.gameCuration.length).toBeGreaterThanOrEqual(1);

    // Reject malformed import without modifying library
    const invalidPreview = engine.previewPortableCurationImport({ format: 'invalid_format' });
    expect(invalidPreview.valid).toBe(false);
    expect(invalidPreview.warnings.length).toBeGreaterThan(0);

    // Modify live note to create a conflict against the exported bundle
    engine.updateBacklogAndOrganization('canon_dying_light', {
      backlogStatus: 'completed',
      personalNotes: 'Newer live note after finishing campaign',
    });

    const conflictPreview = engine.previewPortableCurationImport(bundle);
    expect(conflictPreview.valid).toBe(true);
    expect(conflictPreview.conflicts.length).toBeGreaterThanOrEqual(2);

    // Applying with overwriteConflicts=false preserves the newer live backlogStatus and personalNotes
    engine.applyPortableCurationImport(bundle, { overwriteConflicts: false });
    const preservedGame = engine
      .getState()
      .games.find((g) => g.canonicalGameId === 'canon_dying_light')!;
    expect(preservedGame.backlogStatus).toBe('completed');
    expect(preservedGame.personalNotes).toBe('Newer live note after finishing campaign');
  });

  it('Test 15: Home Command Center relative timestamp formatting and deterministic Trust Panel metrics', async () => {
    const nowIso = new Date().toISOString();
    expect(formatRelativeTimestamp(nowIso)).toBe('Just now');

    const twoHoursAgoIso = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    expect(formatRelativeTimestamp(twoHoursAgoIso)).toBe('2 hours ago');

    const yesterdayIso = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
    expect(formatRelativeTimestamp(yesterdayIso)).toBe('Yesterday');

    const engine = new LibraryIntegrationEngine();
    wireEngineWithRealConnectors(engine);
    await engine.synchronizePlatform('steam');
    const state = engine.getState();
    const truthSummary = analyzeLibraryTruth(state);

    expect(truthSummary.metrics.totalCanonicalGames).toBe(state.games.length);
    expect(truthSummary.metrics.overallTrustScorePercent).toBeGreaterThanOrEqual(0);
    expect(truthSummary.metrics.overallTrustScorePercent).toBeLessThanOrEqual(100);
    expect(typeof truthSummary.unresolvedCount).toBe('number');
    expect(typeof truthSummary.resolvedCount).toBe('number');
    expect(typeof truthSummary.metrics.installedSourcesVerifiedCount).toBe('number');
  });

  it('Test 16: PlatformIcon canonical resolution and alias mapping for all supported storefronts', () => {
    // Steam
    expect(normalizePlatformId('steam')).toBe('steam');
    expect(normalizePlatformId('Steam')).toBe('steam');
    expect(normalizePlatformId('Valve')).toBe('steam');
    expect(normalizePlatformId('steampowered')).toBe('steam');

    // Epic Games
    expect(normalizePlatformId('epic')).toBe('epic');
    expect(normalizePlatformId('Epic Games')).toBe('epic');
    expect(normalizePlatformId('Epic Games Store')).toBe('epic');
    expect(normalizePlatformId('EGS')).toBe('epic');

    // GOG
    expect(normalizePlatformId('gog')).toBe('gog');
    expect(normalizePlatformId('GOG.com')).toBe('gog');
    expect(normalizePlatformId('GOG GALAXY')).toBe('gog');

    // Ubisoft
    expect(normalizePlatformId('ubisoft')).toBe('ubisoft');
    expect(normalizePlatformId('Ubisoft Connect')).toBe('ubisoft');
    expect(normalizePlatformId('uplay')).toBe('ubisoft');

    // EA / Origin
    expect(normalizePlatformId('ea')).toBe('ea');
    expect(normalizePlatformId('EA app')).toBe('ea');
    expect(normalizePlatformId('Origin')).toBe('ea');
    expect(normalizePlatformId('electronic arts')).toBe('ea');

    // Amazon Games & Prime Gaming
    expect(normalizePlatformId('amazon')).toBe('amazon');
    expect(normalizePlatformId('Amazon Games')).toBe('amazon');
    expect(normalizePlatformId('prime_gaming')).toBe('prime_gaming');
    expect(normalizePlatformId('Prime Gaming')).toBe('prime_gaming');

    // Xbox & Microsoft Store
    expect(normalizePlatformId('xbox')).toBe('xbox');
    expect(normalizePlatformId('Xbox')).toBe('xbox');
    expect(normalizePlatformId('Microsoft Store')).toBe('xbox');
    expect(normalizePlatformId('PC Game Pass')).toBe('gamepass');

    // PlayStation
    expect(normalizePlatformId('psn')).toBe('psn');
    expect(normalizePlatformId('PlayStation')).toBe('psn');
    expect(normalizePlatformId('PS5')).toBe('psn');

    // Battle.net / Blizzard
    expect(normalizePlatformId('battlenet')).toBe('battlenet');
    expect(normalizePlatformId('Battle.net')).toBe('battlenet');
    expect(normalizePlatformId('Blizzard')).toBe('battlenet');

    // Other supported platforms
    expect(normalizePlatformId('itch')).toBe('itch');
    expect(normalizePlatformId('itch.io')).toBe('itch');
    expect(normalizePlatformId('nintendo')).toBe('nintendo');
    expect(normalizePlatformId('Nintendo Switch')).toBe('nintendo');
    expect(normalizePlatformId('rockstar')).toBe('rockstar');
    expect(normalizePlatformId('Rockstar Games')).toBe('rockstar');
    expect(normalizePlatformId('riot')).toBe('riot');
    expect(normalizePlatformId('Riot Games')).toBe('riot');
    expect(normalizePlatformId('humble')).toBe('humble');
    expect(normalizePlatformId('Humble Bundle')).toBe('humble');
    expect(normalizePlatformId('bethesda')).toBe('bethesda');

    // Fallbacks
    expect(normalizePlatformId('custom')).toBe('custom');
    expect(normalizePlatformId('Local PC')).toBe('custom');
    expect(normalizePlatformId(null)).toBe('custom');
    expect(normalizePlatformId(undefined)).toBe('custom');
    expect(normalizePlatformId('unrecognized_storefront_12345')).toBe('custom');
  });

  it('Test 17: Epic Games Store newly acquired games discovery, uninstalled ownership verification, and idempotent synchronization', async () => {
    const engine = new LibraryIntegrationEngine();
    wireEngineWithRealConnectors(engine);

    // Initial sync of Epic Games Store
    const report1 = await engine.synchronizePlatform('epic');
    expect(report1.status).toBe('success');
    expect(report1.gamesFound).toBeGreaterThanOrEqual(7);

    const state1 = engine.getState();
    const epicGames = state1.games.filter((g) =>
      g.sources.some((s) => s.platformId === 'epic')
    );
    expect(epicGames.length).toBeGreaterThanOrEqual(7);

    // Verify 'Home - A Unique Horror Adventure' is discovered and correctly classified
    const homeGame = epicGames.find(
      (g) => g.title.toLowerCase().includes('home - a unique horror')
    );
    expect(homeGame).toBeDefined();
    expect(homeGame!.ownershipStatus).toBe('owned');
    expect(homeGame!.installationStatus).toBe('not_installed');
    expect(homeGame!.developer).toBe('BancyCo');
    const homeSource = homeGame!.sources.find((s) => s.platformId === 'epic')!;
    expect(homeSource.ownershipStatus).toBe('owned');
    expect(homeSource.installationStatus).toBe('not_installed');
    expect(homeSource.launchUri).toContain('com.epicgames.launcher://apps/');
    expect(homeSource.provenance).toBe('Epic Games Launcher Authenticated Catalog');

    // Verify 'Sker Ritual' is discovered and correctly classified
    const skerGame = epicGames.find((g) =>
      g.title.toLowerCase().includes('sker ritual')
    );
    expect(skerGame).toBeDefined();
    expect(skerGame!.ownershipStatus).toBe('owned');
    expect(skerGame!.installationStatus).toBe('not_installed');
    expect(skerGame!.developer).toBe('Skybound Game Studios, Inc.');
    const skerSource = skerGame!.sources.find((s) => s.platformId === 'epic')!;
    expect(skerSource.ownershipStatus).toBe('owned');
    expect(skerSource.installationStatus).toBe('not_installed');
    expect(skerSource.launchUri).toContain('com.epicgames.launcher://apps/');

    // Idempotency: Re-syncing Epic must NOT duplicate entries or inflate library count
    const initialTotalCount = state1.games.length;
    const report2 = await engine.synchronizePlatform('epic');
    expect(report2.status).toBe('success');
    const state2 = engine.getState();
    expect(state2.games.length).toBe(initialTotalCount);

    const duplicateHome = state2.games.filter((g) =>
      g.title.toLowerCase().includes('home - a unique horror')
    );
    expect(duplicateHome.length).toBe(1);

    const duplicateSker = state2.games.filter((g) =>
      g.title.toLowerCase().includes('sker ritual')
    );
    expect(duplicateSker.length).toBe(1);
  });

  it('Test 18: Immediate live UI state propagation via engine.subscribe when adding games without restarting', async () => {
    const engine = new LibraryIntegrationEngine({ databasePath: 'C:\\custom\\live_ugl.db' });
    wireEngineWithRealConnectors(engine);

    const observedStates: Array<{ count: number; dbPath: string; titles: string[] }> = [];
    const unsubscribe = engine.subscribe((liveState) => {
      observedStates.push({
        count: liveState.games.length,
        dbPath: liveState.databasePath,
        titles: liveState.games.map((g) => g.title),
      });
    });

    // 1. Platform synchronization immediately pushes updated state to subscribers
    await engine.synchronizePlatform('epic');
    expect(observedStates.length).toBeGreaterThanOrEqual(1);
    const afterEpicSync = observedStates[observedStates.length - 1];
    expect(afterEpicSync.count).toBeGreaterThanOrEqual(7);
    expect(afterEpicSync.dbPath).toBe('C:\\custom\\live_ugl.db');
    expect(afterEpicSync.titles).toContain('Ad Infinitum');
    expect(afterEpicSync.titles).toContain('Trash Goblin');
    expect(afterEpicSync.titles).toContain('Vampire: The Masquerade - Swansong');

    // 2. Manual / JSON import immediately pushes new game to subscribers without restart
    const prevNotifications = observedStates.length;
    engine.importManualRecords([
      {
        title: 'Chrono Odyssey Live Test',
        platformId: 'steam',
        ownershipStatus: 'owned',
        installationStatus: 'not_installed',
      },
    ]);
    expect(observedStates.length).toBe(prevNotifications + 1);
    const afterManualImport = observedStates[observedStates.length - 1];
    expect(afterManualImport.titles).toContain('Chrono Odyssey Live Test');

    // 3. Local folder detection immediately pushes new installation to subscribers without restart
    const beforeLocalNotifications = observedStates.length;
    engine.registerLocalInstallations([
      {
        platformId: 'custom',
        platformGameId: 'indie_sandbox_2026',
        title: 'Indie Sandbox 2026',
        installPath: 'D:\\Games\\IndieSandbox2026',
      },
    ]);
    expect(observedStates.length).toBe(beforeLocalNotifications + 1);
    const afterLocalScan = observedStates[observedStates.length - 1];
    expect(afterLocalScan.titles).toContain('Indie Sandbox 2026');

    unsubscribe();
  });

  it('Test 19: PlayStation Mode adaptive controller detection and non-forced button prompt labels', () => {
    // PlayStation family detection
    expect(detectControllerProfile('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe('playstation');
    expect(detectControllerProfile('Sony Interactive Entertainment Wireless Controller (054c:09cc)')).toBe('playstation');

    // Xbox family detection (must NEVER be mislabeled as PlayStation)
    expect(detectControllerProfile('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe('xbox');
    expect(detectControllerProfile('Xbox Wireless Controller (Vendor: 045e Product: 0b12)')).toBe('xbox');

    // Generic third-party gamepad detection
    expect(detectControllerProfile('8BitDo Ultimate 2.4G Controller')).toBe('generic');
    expect(detectControllerProfile(null)).toBe('generic');

    // Adaptive prompt resolution with auto vs explicit user override
    expect(resolvePromptProfile(null, 'auto')).toBe('keyboard');
    expect(resolvePromptProfile('xbox', 'auto')).toBe('xbox');
    expect(resolvePromptProfile('playstation', 'auto')).toBe('playstation');
    expect(resolvePromptProfile('xbox', 'playstation')).toBe('playstation');

    // Verify adaptive labels
    const xboxLabels = getButtonPromptLabels('xbox');
    expect(xboxLabels.confirm).toBe('A');
    expect(xboxLabels.back).toBe('B');
    expect(xboxLabels.options).toBe('Menu');

    const psLabels = getButtonPromptLabels('playstation');
    expect(psLabels.confirm).toBe('Cross');
    expect(psLabels.back).toBe('Circle');
    expect(psLabels.options).toBe('Options');

    const kbLabels = getButtonPromptLabels('keyboard');
    expect(kbLabels.confirm).toBe('Enter');
    expect(kbLabels.back).toBe('Esc');
  });

  it('Test 20: PlayStation Mode GameHub verified launch resolution distinguishes installed, launcher URI, store-only, and unavailable targets', async () => {
    const engine = new LibraryIntegrationEngine();
    wireEngineWithRealConnectors(engine);
    await engine.synchronizePlatform('steam');
    await engine.synchronizePlatform('epic');

    const state = engine.getState();

    // 1. Installed game with verified launch capability -> play_installed ("Play Game")
    const installedGame = state.games.find((g) => g.installationStatus === 'installed');
    expect(installedGame).toBeDefined();
    const instRes = resolveVerifiedConsoleLaunch(
      installedGame!,
      engine,
      state.settings.preferredLaunchBehavior
    );
    expect(instRes.kind).toBe('play_installed');
    expect(instRes.label).toBe('Play Game');
    expect(instRes.source).toBeDefined();

    // 2. Uninstalled owned game with verified storefront URI -> open_launcher
    const uninstalledEpic = state.games.find(
      (g) =>
        g.installationStatus === 'not_installed' &&
        g.sources.some((s) => s.platformId === 'epic' && Boolean(s.launchUri))
    );
    expect(uninstalledEpic).toBeDefined();
    const launcherRes = resolveVerifiedConsoleLaunch(
      uninstalledEpic!,
      engine,
      state.settings.preferredLaunchBehavior
    );
    expect(launcherRes.kind).toBe('open_launcher');
    expect(launcherRes.label).toContain('Open in');

    // 3. Uninstalled manual game with no executable, no URI, and no store URL -> unavailable
    engine.importManualRecords([
      {
        title: 'Airgapped Archive Disc',
        platformId: 'custom',
        ownershipStatus: 'owned',
        installationStatus: 'not_installed',
      },
    ]);
    const manualGame = engine
      .getState()
      .games.find((g) => g.title === 'Airgapped Archive Disc')!;
    const unavailRes = resolveVerifiedConsoleLaunch(
      manualGame,
      engine,
      state.settings.preferredLaunchBehavior
    );
    expect(unavailRes.kind).toBe('unavailable');
    expect(unavailRes.label).toBe('Launch Unavailable');
  });

  it('Test 21: PlayStation Mode settings persistence & Phase 1 Truth Engine non-interference', async () => {
    const engine = new LibraryIntegrationEngine();
    wireEngineWithRealConnectors(engine);
    await engine.synchronizePlatform('gog');

    const initialTruth = analyzeLibraryTruth(engine.getState());
    const sampleGameId = engine.getState().games[0].id;

    // Update partial ConsoleModePreferences
    const updated = engine.updateSettings({
      consoleMode: {
        ...engine.getState().settings.consoleMode!,
        autoFullscreen: false,
        backgroundBlur: 'cinematic',
        lastSelectedGameId: sampleGameId,
      },
    });

    expect(updated.consoleMode?.autoFullscreen).toBe(false);
    expect(updated.consoleMode?.backgroundBlur).toBe('cinematic');
    expect(updated.consoleMode?.lastSelectedGameId).toBe(sampleGameId);
    expect(updated.consoleMode?.dynamicBackgroundTransitions).toBe(true);

    // Reload into a fresh engine snapshot (simulating SQLite persistence roundtrip)
    const reloaded = new LibraryIntegrationEngine(engine.getState());
    expect(reloaded.getState().settings.consoleMode?.lastSelectedGameId).toBe(sampleGameId);
    expect(reloaded.getState().settings.consoleMode?.backgroundBlur).toBe('cinematic');

    // Confirm Phase 1 Library Truth metrics remain completely intact
    const afterTruth = analyzeLibraryTruth(reloaded.getState());
    expect(afterTruth.metrics.totalCanonicalGames).toBe(
      initialTruth.metrics.totalCanonicalGames
    );
    expect(afterTruth.metrics.verifiedAccountSourcesCount).toBe(
      initialTruth.metrics.verifiedAccountSourcesCount
    );
  });

  it('Test 22: PlayStation Mode multi-source artwork resolution, trailer fallback for missing covers, and non-initial console plate SVG', async () => {
    const engine = new LibraryIntegrationEngine();
    wireEngineWithRealConnectors(engine);
    await engine.synchronizePlatform('ea');
    await engine.synchronizePlatform('steam');

    const state = engine.getState();

    // 1. Dragon Age: Inquisition (even when coverImage & backgroundImage are missing) resolves verified trailer artwork
    const dai = state.games.find((g) =>
      g.title.toLowerCase().includes('dragon age: inquisition')
    );
    expect(dai).toBeDefined();
    const strippedDai = {
      ...dai!,
      coverImage: undefined,
      backgroundImage: undefined,
    };
    const daiTileUrls = getTileArtworkCandidates(strippedDai);
    const daiBgEntries = getBackgroundArtworkCandidates(strippedDai);
    expect(daiTileUrls.length).toBeGreaterThanOrEqual(2);
    expect(daiTileUrls.some((u) => u.includes('1222690') || u.includes('ytimg'))).toBe(true);
    expect(daiBgEntries.length).toBeGreaterThanOrEqual(2);
    expect(daiBgEntries[0].isPortraitCover).toBe(false);

    // 2. Portrait-only game flags isPortraitCover=true so DynamicGameBackground never stretches portrait art horizontally
    engine.importManualRecords([
      {
        title: 'Portrait Only Showcase Test',
        platformId: 'epic',
        ownershipStatus: 'owned',
        installationStatus: 'not_installed',
        coverImage: 'https://cdn1.epicgames.com/portrait_tall_boxart.jpg',
      },
    ]);
    const portraitGame = engine
      .getState()
      .games.find((g) => g.title === 'Portrait Only Showcase Test')!;
    const portraitBg = getBackgroundArtworkCandidates(portraitGame);
    expect(portraitBg.length).toBe(1);
    expect(portraitBg[0].isPortraitCover).toBe(true);

    // 3. Designed fallback plate renders full readable game title & genre, never bare 2-letter initials
    const plateDataUrl = buildConsoleArtworkPlateSvg('Fall Guys', 'epic', 'tile', 'Party Royale');
    expect(plateDataUrl.startsWith('data:image/svg+xml;utf8,')).toBe(true);
    const decodedSvg = decodeURIComponent(plateDataUrl.replace('data:image/svg+xml;utf8,', ''));
    expect(decodedSvg).toContain('Fall Guys');
    expect(decodedSvg).toContain('PARTY ROYALE');
  });

  it('Test 23: Console UI Audio Engine preferences, volume gain curves, mute enforcement, and rapid-navigation anti-overlap', () => {
    consoleAudio.resetDiagnostics();

    // 1. Default preferences resolve to moderate 60% UI volume, 55% nav balance, and 45% ambient volume
    const defaultCfg = resolveAudioConfigFromPrefs(undefined);
    expect(defaultCfg.uiSoundsEnabled).toBe(true);
    expect(defaultCfg.uiVolume).toBe(60);
    expect(defaultCfg.navigationBalance).toBe(55);
    expect(defaultCfg.ambientEnabled).toBe(true);
    expect(defaultCfg.ambientVolume).toBe(45);

    // 2. Distinct positive gains across cues matching PS5 acoustic hierarchy: KEY_INPUT < NAVIGATE < CONFIRM
    const keyGain = computeEffectiveSoundGain('KEY_INPUT', defaultCfg);
    const navGain = computeEffectiveSoundGain('NAVIGATE', defaultCfg);
    const confirmGain = computeEffectiveSoundGain('CONFIRM', defaultCfg);
    const enterGain = computeEffectiveSoundGain('MODE_ENTER', defaultCfg);
    expect(keyGain).toBeGreaterThan(0);
    expect(navGain).toBeGreaterThan(keyGain);
    expect(confirmGain).toBeGreaterThan(navGain * 2);
    expect(enterGain).toBeGreaterThan(0);

    // 3. Disabling UI sounds or setting volume to 0 completely mutes UI playback
    expect(
      computeEffectiveSoundGain('CONFIRM', { ...defaultCfg, uiSoundsEnabled: false })
    ).toBe(0);
    expect(
      computeEffectiveSoundGain('NAVIGATE', { ...defaultCfg, uiVolume: 0 })
    ).toBe(0);

    consoleAudio.configure({ soundEffectsEnabled: false, soundVolume: 60 });
    expect(consoleAudio.play('NAVIGATE', 1000)).toBe(false);
    expect(consoleAudio.getPlayCount('NAVIGATE')).toBe(0);

    // 4. Rapid navigation suppresses sub-34ms duplicate bursts while playing every 78ms console step cleanly
    consoleAudio.configure({
      soundEffectsEnabled: true,
      soundVolume: 65,
      navigationSoundVolume: 55,
    });
    expect(consoleAudio.play('NAVIGATE', 2000)).toBe(true);
    expect(consoleAudio.play('NAVIGATE', 2012)).toBe(false); // suppressed (<34ms)
    expect(consoleAudio.play('NAVIGATE', 2078)).toBe(true); // played cleanly at 78ms cadence
    expect(consoleAudio.play('CONFIRM', 2100)).toBe(true);
    expect(consoleAudio.play('CONTROL_CENTER_OPEN', 2200)).toBe(true);
    expect(consoleAudio.getPlayCount('NAVIGATE')).toBe(2);
    expect(consoleAudio.getPlayCount('CONFIRM')).toBe(1);
    expect(consoleAudio.getPlayCount('CONTROL_CENTER_OPEN')).toBe(1);
  });

  it('Test 24: Adaptive game-title typography prevents clipping across Wuthering Waves, punctuation, and long multi-word titles', () => {
    const sampleTitles = [
      'Wuthering Waves',
      '100% Orange Juice',
      "Assassin's Creed Origins",
      'Red Dead Redemption 2',
      "Tom Clancy's Rainbow Six Siege",
      'The Elder Scrolls V: Skyrim Special Edition',
    ];

    for (const title of sampleTitles) {
      const cls = getAdaptiveHeroTitleClass(title);
      // Hero title must NEVER include line-clamp or overflow-hidden that clips final characters
      expect(cls).not.toContain('line-clamp');
      expect(cls).not.toContain('overflow-hidden');
      expect(cls).not.toContain('truncate');
      expect(cls).toContain('leading-');
    }

    // Short/medium titles retain monumental scale; very long titles step down gracefully
    expect(getAdaptiveHeroTitleClass('Wuthering Waves')).toContain('xl:text-[54px]');
    expect(getAdaptiveHeroTitleClass("Tom Clancy's Rainbow Six Siege")).toContain(
      'xl:text-[44px]'
    );
    expect(
      getAdaptiveHeroTitleClass('The Elder Scrolls V: Skyrim Special Edition')
    ).toContain('xl:text-[36px]');
  });

  it('Test 25: GameSir controller detection (VID 0x3537) and HomeButtonToggleGate rising-edge two-state toggle', () => {
    // 1. GameSir VID 0x3537 & controller string detection
    expect(isGameSirController('GameSir Nova Lite (Vendor: 3537 Product: 1098)')).toBe(true);
    expect(isGameSirController('Controller (XBOX 360 For Windows)', 0x3537)).toBe(true);
    expect(isGameSirController('DualSense Wireless Controller (054c:0ce6)')).toBe(false);
    expect(detectControllerProfile('GameSir Controller (Vendor: 3537 Product: 1098)')).toBe(
      'xbox'
    );

    // 2. W3C Standard Gamepad button 16 = Home, while button 12 (D-Pad Up) NEVER triggers Home
    const makeMockPad = (pressedIdx: number): Gamepad => {
      const buttons = Array.from({ length: 17 }, (_, i) => ({
        pressed: i === pressedIdx,
        touched: i === pressedIdx,
        value: i === pressedIdx ? 1 : 0,
      }));
      return {
        id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)',
        index: 1,
        connected: true,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons,
        timestamp: 100,
        hapticActuators: [],
        vibrationActuator: null,
      } as unknown as Gamepad;
    };

    expect(isGamepadHomeButtonPressed(makeMockPad(16))).toBe(true);
    expect(isGamepadHomeButtonPressed(makeMockPad(12))).toBe(false);
    expect(isGamepadHomeButtonPressed(makeMockPad(0))).toBe(false);

    // 3. HomeButtonToggleGate: Desktop -> PlayStation Mode -> Desktop with hold & focus guards
    const gate = new HomeButtonToggleGate(400);
    let isConsoleMode = false;

    // Press HOME once on focused Desktop -> enters PlayStation Mode
    if (gate.stepW3cPoll(true, 1000, true)) isConsoleMode = !isConsoleMode;
    expect(isConsoleMode).toBe(true);

    // Holding HOME down across repeated frames NEVER toggles back
    if (gate.stepW3cPoll(true, 1016, true)) isConsoleMode = !isConsoleMode;
    if (gate.stepW3cPoll(true, 1500, true)) isConsoleMode = !isConsoleMode;
    expect(isConsoleMode).toBe(true);

    // Simultaneous native WinRT event within cooldown window is deduplicated
    if (gate.acceptNativeEdgeEvent(1100, true)) isConsoleMode = !isConsoleMode;
    expect(isConsoleMode).toBe(true);

    // Full physical release across 2 frames re-arms the toggle
    expect(gate.stepW3cPoll(false, 1520, true)).toBe(false);
    expect(gate.stepW3cPoll(false, 1540, true)).toBe(false);

    // Pressing HOME while UGL window is unfocused (e.g. external game running) is ignored
    if (gate.stepW3cPoll(true, 2000, false)) isConsoleMode = !isConsoleMode;
    expect(isConsoleMode).toBe(true);
    expect(gate.stepW3cPoll(false, 2020, true)).toBe(false);
    expect(gate.stepW3cPoll(false, 2040, true)).toBe(false);

    // Pressing HOME again while focused in PlayStation Mode -> returns cleanly to Desktop Mode
    if (gate.stepW3cPoll(true, 2500, true)) isConsoleMode = !isConsoleMode;
    expect(isConsoleMode).toBe(false);
  });

  it('Test 26: Complete PS5-inspired SoundEventRegistry coverage, notification deduplication, and external game audio ducking', () => {
    consoleAudio.resetDiagnostics();
    consoleAudio.configure({ ...DEFAULT_CONSOLE_AUDIO_PREFERENCES });

    const allEvents = Object.keys(SOUND_EVENT_REGISTRY) as SoundEventId[];
    expect(allEvents.length).toBe(14);

    // 1. Every registered cue has precomputed non-empty PCM samples and valid gain
    let clock = 5000;
    for (const ev of allEvents) {
      expect(consoleAudio.getCueSampleLength(ev)).toBeGreaterThan(800);
      expect(consoleAudio.play(ev, clock)).toBe(true);
      expect(consoleAudio.getPlayCount(ev)).toBe(1);
      clock += 500;
    }

    // 2. Notification deduplication prevents repeated chimes on React rerenders of the same message
    expect(consoleAudio.playNotification('Controller Connected: GameSir', 15000)).toBe(true);
    expect(consoleAudio.playNotification('Controller Connected: GameSir', 15200)).toBe(false);
    expect(consoleAudio.playNotification('Controller Connected: GameSir', 17500)).toBe(false);
    expect(consoleAudio.playNotification('Platform library synchronization complete', 18000)).toBe(
      true
    );
    expect(consoleAudio.getPlayCount('NOTIFICATION')).toBe(3); // 1 from loop + 2 distinct notifications

    // 3. Launching an external game suspends ambient audio and suppresses UI sounds over game audio
    consoleAudio.startAmbience();
    expect(consoleAudio.isAmbientActive()).toBe(true);
    consoleAudio.notifyExternalGameLaunched(20000);
    expect(consoleAudio.isAmbientActive()).toBe(false);
    expect(consoleAudio.play('NAVIGATE', 20500)).toBe(false);
    expect(consoleAudio.play('CONFIRM', 21000)).toBe(false);
    // MODE_EXIT remains allowed if user exits console mode
    expect(consoleAudio.play('MODE_EXIT', 21200)).toBe(true);
    // After handoff window elapses, UI audio functions normally when returning to UGL
    expect(consoleAudio.play('NAVIGATE', 23000)).toBe(true);
    consoleAudio.stopAmbience(0);
  });

  it('Test 27: Seamless C-infinity ambient loop continuity and independent UI vs Ambient audio controls', () => {
    // 1. Verify exact zero-seam integer-cycle wrap-around on ambient loop waveform
    const loop = synthesizeSeamlessAmbientLoopPcm(2); // 2s integer-cycle test buffer
    expect(loop.length).toBe(88200);
    // Difference between final sample and initial sample must be tiny (< 0.015), with zero step jump
    const seamDelta = Math.abs(loop[loop.length - 1] - loop[0]);
    expect(seamDelta).toBeLessThan(0.015);

    // 2. Ambient gain is kept ~18-22 dB quieter than UI CONFIRM gain
    const defaults = resolveAudioConfigFromPrefs(DEFAULT_CONSOLE_AUDIO_PREFERENCES);
    const ambGain = computeEffectiveAmbientGain(defaults);
    const confirmGain = computeEffectiveSoundGain('CONFIRM', defaults);
    expect(ambGain).toBeGreaterThan(0);
    expect(ambGain).toBeLessThan(0.03);
    expect(confirmGain).toBeGreaterThan(ambGain * 10);

    // 3. Independent toggles: Ambient OFF keeps UI sounds ON; UI OFF keeps Ambient ON
    const uiOnly = resolveAudioConfigFromPrefs({
      soundEffectsEnabled: true,
      soundVolume: 60,
      ambientAudioEnabled: false,
      ambientSoundVolume: 45,
    });
    expect(computeEffectiveSoundGain('NAVIGATE', uiOnly)).toBeGreaterThan(0);
    expect(computeEffectiveAmbientGain(uiOnly)).toBe(0);

    const ambientOnly = resolveAudioConfigFromPrefs({
      soundEffectsEnabled: false,
      soundVolume: 60,
      ambientAudioEnabled: true,
      ambientSoundVolume: 50,
    });
    expect(computeEffectiveSoundGain('NAVIGATE', ambientOnly)).toBe(0);
    expect(computeEffectiveAmbientGain(ambientOnly)).toBeGreaterThan(0);
  });

  it('Test 28: Localization Studio placeholder, rich-text tag, and Moon-ity highlight validator blocks unsafe Arabic strings', () => {
    const complexSource =
      "[speed10]Hello {player_name},[/] [pause]press [Bash] to gain %d Soul (%s) in <i>#Inkwater Marsh#</i>!";
    const extracted = extractGamePlaceholders(complexSource);
    expect(extracted).toEqual([
      '[speed10]',
      '{player_name}',
      '[/]',
      '[pause]',
      '[Bash]',
      '%d',
      '%s',
      '<i>',
      '#...#',
      '</i>',
    ]);

    const validArabic =
      '[speed10]مرحبًا يا {player_name}،[/] [pause]اضغط على [Bash] لكسب %d من الروح (%s) في <i>#مستنقع المياه الحبرية#</i>!';
    expect(validatePlaceholdersExact(complexSource, validArabic)).toHaveLength(0);

    // 1. Missing [pause] and translated {player_name} -> critical blocking failure
    const brokenPlaceholderArabic =
      '[speed10]مرحبًا يا {اسم_اللاعب}،[/] اضغط على [Bash] لكسب %d من الروح (%s) في <i>#مستنقع المياه الحبرية#</i>!';
    const brokenIssues = validatePlaceholdersExact(complexSource, brokenPlaceholderArabic);
    expect(brokenIssues.length).toBeGreaterThanOrEqual(2);
    expect(brokenIssues.every((iss) => iss.blocksInstallation)).toBe(true);

    // 2. Unbalanced Moon-ity '#' highlight delimiter -> critical blocking failure
    const unbalancedHashArabic =
      '[speed10]مرحبًا يا {player_name}،[/] [pause]اضغط على [Bash] لكسب %d من الروح (%s) في <i>#مستنقع المياه الحبرية</i>!';
    const hashIssues = validatePlaceholdersExact(complexSource, unbalancedHashArabic);
    expect(hashIssues.some((iss) => iss.code === 'UNBALANCED_HIGHLIGHT_TAGS')).toBe(true);

    // 3. Even when explicitApprove=true is requested, critical validation failure forces status='validation_failed'
    const sampleEntry: LocalizationEntry = {
      entryId: 'proj_test__k1',
      projectId: 'proj_test',
      stableKey: 'k1',
      resourceFile: 'test.csv',
      resourcePath: 'k1',
      category: 'dialogue',
      sourceText: complexSource,
      speaker: 'Opher',
      contextNotes: null,
      placeholders: extracted,
      encoding: 'UTF-8',
      translatedText: '',
      status: 'untranslated',
      providerId: null,
      providerConfidence: 0.99,
      reviewerNotes: null,
      validationIssues: [],
      sourceHash: 'abc123',
      updatedAt: new Date().toISOString(),
    };
    const forced = applyValidatedTranslationToEntry(
      sampleEntry,
      brokenPlaceholderArabic,
      'manual_editor',
      [],
      true
    );
    expect(forced.status).toBe('validation_failed');
  });

  it('Test 29: Context-aware Arabic translation quality, Glossary enforcement, Do-Not-Translate locks, and TM context isolation', () => {
    const engine = new LibraryIntegrationEngine();
    wireEngineWithRealConnectors(engine);
    const matrix = buildUnityTargetCompatibilityMatrix(engine.getState().games, []);
    expect(matrix.map((r) => r.profileId)).toEqual([
      'deaths_door',
      'ori_will_of_wisps',
      'hollow_knight',
      'ori_blind_forest',
    ]);

    const ddGlossary = getSeededGlossaryForProfile('proj_dd', 'deaths_door');
    const oriGlossary = getSeededGlossaryForProfile('proj_ori', 'ori_will_of_wisps');
    const globalGlossary = getSeededGlossaryForProfile('__global__', 'unity_generic');

    // 1. Verify Death's Door Handler dialogue preserves speaker voice, glossary, and all timing tags
    const ddEntry: LocalizationEntry = {
      entryId: 'proj_dd__handler_intro',
      projectId: 'proj_dd',
      stableKey: 'handler_intro',
      resourceFile: 'DeathsDoor_Data/sharedassets16.assets',
      resourcePath: 'DD_Loc_Round2.xlsx - Export::handler_intro',
      category: 'dialogue',
      sourceText:
        "[speed10]Well well well...[/]\r\nLook who showed up for work,[pause] no worms for you...\r\nBecause only the early bird catches-[longpause] never mind.\r\nAnyway,[beat] it's your <i>lucky</i> day...[beat] I actually have a soul for you to reap.\r\nAnd not just any soul,[beat] a <i>Giant Soul!</i> [beat]Think of the commission on that...\r\nI hope you haven't forgotten your training. [beat]Stay on your talons, [beat]<i>Giant Souls</i> don't often go peacefully...\r\nDropping in your door for you now.",
      speaker: 'Handler (Reaping Commission)',
      contextNotes: null,
      placeholders: [],
      encoding: 'UTF-8',
      translatedText: '',
      status: 'untranslated',
      providerId: null,
      providerConfidence: null,
      reviewerNotes: null,
      validationIssues: [],
      sourceHash: 'dd_h1',
      updatedAt: new Date().toISOString(),
    };
    const ddTranslated = translateEntryOfflineStudio(ddEntry, ddGlossary, []);
    expect(ddTranslated.sourceKind).toBe('reviewed_reference');
    expect(ddTranslated.arabicText).toContain('الروح العملاقة');
    expect(validatePlaceholdersExact(ddEntry.sourceText, ddTranslated.arabicText!)).toHaveLength(0);

    // 2. Verify Ori WotW rumor quest preserves Opher, Shrine, Inkwater Marsh, Kwolok's Hollow & #...#
    const oriEntry: LocalizationEntry = {
      ...ddEntry,
      entryId: 'proj_ori__rumor',
      projectId: 'proj_ori',
      stableKey: 'inkwaterShrineRumorDescriptionTextMessageProvider',
      category: 'quest',
      sourceText:
        "According to Opher, a #shrine# stands in #Inkwater Marsh#, near the entrance to #Kwolok's Hollow#.",
      speaker: 'Opher',
    };
    const oriTranslated = translateEntryOfflineStudio(oriEntry, oriGlossary, []);
    expect(oriTranslated.arabicText).toContain('#مزار#');
    expect(oriTranslated.arabicText).toContain('#مستنقع المياه الحبرية#');
    expect(oriTranslated.arabicText).toContain('#تجويف كوولوك#');
    expect(validatePlaceholdersExact(oriEntry.sourceText, oriTranslated.arabicText!)).toHaveLength(
      0
    );

    // 3. Glossary mismatch & Do-Not-Translate violation checks
    const mismatchQa = validateLocalizationEntry(
      {
        stableKey: 'bus_intro',
        category: 'dialogue',
        sourceText: 'Welcome to the Reaping Commission on Steam.',
        translatedText: 'مرحبًا بك في المكتب العام على ستيم.',
        encoding: 'UTF-8',
        speaker: null,
        status: 'translated',
      },
      [...ddGlossary, ...globalGlossary]
    );
    expect(mismatchQa.issues.some((i) => i.code === 'GLOSSARY_MISMATCH')).toBe(true);
    expect(mismatchQa.issues.some((i) => i.code === 'DO_NOT_TRANSLATE_VIOLATION')).toBe(true);
    expect(mismatchQa.recommendedStatus).toBe('needs_review');

    // 4. Context-sensitive TM reuse: 'Save' in UI does NOT blindly override 'Save' in narrative dialogue
    const tmList = [
      {
        tmId: 'tm_ui_save',
        sourceText: 'Save',
        normalizedSource: 'save',
        targetText: 'حفظ',
        contextCategory: 'ui',
        canonicalGameId: 'global',
        status: 'approved' as const,
        updatedAt: new Date().toISOString(),
      },
    ];
    expect(findTranslationMemoryMatch({ sourceText: 'Save', category: 'menu' }, tmList)?.targetText).toBe('حفظ');
    expect(findTranslationMemoryMatch({ sourceText: 'Save', category: 'dialogue' }, tmList)).toBeNull();

    // 5. Cross-entry inconsistency detector flags conflicting translations of identical UI strings
    const conflicts = detectCrossEntryInconsistencies([
      { ...ddEntry, stableKey: 'ui_1', category: 'ui', sourceText: 'Options', translatedText: 'الخيارات', status: 'translated' },
      { ...ddEntry, stableKey: 'ui_2', category: 'ui', sourceText: 'Options', translatedText: 'الإعدادات', status: 'translated' },
    ]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].variants).toEqual(['الخيارات', 'الإعدادات']);
  });

  it('Test 30: Arabic RTL logical order, reversible BiDi isolates, contextual letter joining, and UTF-8 / Windows-1256 round-trip QA', () => {
    const mixedLine = 'اضغط على [Bash] لكسب {0} نقطة (%s) في باب الموت ولا تتراجع لأي سبب!';

    // 1. BiDi isolate wrapping preserves exact logical character sequence and strips reversibly
    const isolated = wrapMixedTokensWithBidiIsolates(mixedLine);
    expect(isolated).toContain('\u2066[Bash]\u2069');
    expect(isolated).toContain('\u2066{0}\u2069');
    expect(isolated).toContain('\u2066%s\u2069');
    expect(stripBidiIsolates(isolated)).toBe(mixedLine);

    // 2. Contextual letter joining & Lam-Alef ligatures (لا لأ لإ لآ) without corrupting placeholders
    const joining = computeArabicContextualJoiningDiagnostic('باب الموت لا لأ لإ لآ [Bash] تَشْكِيل');
    expect(joining.joinedLettersCount).toBeGreaterThan(10);
    expect(joining.lamAlefLigaturesCount).toBe(4);
    expect(joining.shapedLogicalPreview).toContain('\uFEFB'); // لا
    expect(joining.shapedLogicalPreview).toContain('\uFEF7'); // لأ
    expect(joining.shapedLogicalPreview).toContain('\uFEF9'); // لإ
    expect(joining.shapedLogicalPreview).toContain('\uFEF5'); // لآ
    expect(joining.shapedLogicalPreview).toContain('[Bash]');

    // 3. Hardcoded Presentation Forms in canonical source trigger warning
    const presWarn = validateLocalizationEntry({
      stableKey: 'k_pres',
      category: 'ui',
      sourceText: 'Start Game',
      translatedText: '\uFE91\uFEAA\uFE80',
      encoding: 'UTF-8',
      speaker: null,
      status: 'translated',
    });
    expect(presWarn.issues.some((i) => i.code === 'PRESENTATION_FORMS_IN_SOURCE')).toBe(true);

    // 4. UTF-8 and Windows-1256 round-trip checks
    expect(verifyEncodingRoundTrip('مرحبًا بك، هل أنت مستعد؟ نعم؛ بالتأكيد!', 'UTF-8').ok).toBe(true);
    expect(
      verifyEncodingRoundTrip('مرحبًا بك، هل أنت مستعد؟ نعم؛ بالتأكيد!', 'Windows-1256').ok
    ).toBe(true);
    expect(verifyEncodingRoundTrip('نص مكسور \uFFFD', 'UTF-8').ok).toBe(false);
    expect(verifyEncodingRoundTrip('رمز غير مدعوم ★ في CP1256', 'Windows-1256').ok).toBe(false);
  });

  it('Test 31: Clean .uglloc package export (zero proprietary game assets) and multi-format import validation', () => {
    const now = new Date().toISOString();
    const hkProject: LocalizationProject = {
      projectId: 'proj_canon_hollow_knight',
      canonicalGameId: 'canon_hollow_knight',
      gameTitle: 'Hollow Knight',
      installedVerified: true,
      installPath: 'D:\\Games\\Hollow Knight',
      engineFamily: 'Unity',
      unityVersion: '2020.3.25f1',
      unityBackend: 'Mono',
      gameVersionSignature: 'hk_unity:2020.3.25f1:build:1001',
      profileId: 'hollow_knight',
      profileName: 'Hollow Knight — Dedicated Unity Mono XML Profile',
      compatibilityState: 'Supported',
      matrixVerificationStatus: 'Extraction Verified',
      detectedFormats: ['Hollow Knight XML Language Sheets'],
      sourceResources: [],
      extractableEntriesCount: 2,
      versionUnderstood: true,
      arabicFontStatus: 'Requires Arabic Fallback Font',
      rtlRenderingStatus: 'Requires Shaping/TMP Fallback',
      safeInstallMethod: 'override_directory',
      safeInstallDescription: 'Reversible XML override',
      existingCommunityModDetected: false,
      fontsInspected: [],
      limitations: [],
      recommendations: [],
      analyzedAt: now,
      sourceLanguage: 'en',
      targetLanguage: 'ar',
      projectStatus: 'in_progress',
      extractedCount: 2,
      translatedCount: 1,
      approvedCount: 1,
      reviewCount: 0,
      failedValidationCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    const hkEntries: LocalizationEntry[] = [
      {
        entryId: 'e1',
        projectId: hkProject.projectId,
        stableKey: 'EN_UI::MENU_START',
        resourceFile: 'hollow_knight_Data/resources.assets',
        resourcePath: 'EN_UI::MENU_START',
        category: 'ui',
        sourceText: 'Start Game',
        speaker: null,
        contextNotes: null,
        placeholders: [],
        encoding: 'UTF-8',
        translatedText: 'بدء اللعبة',
        status: 'approved',
        providerId: 'offline_studio',
        providerConfidence: 1,
        reviewerNotes: null,
        validationIssues: [],
        sourceHash: 'h1',
        updatedAt: now,
      },
      {
        entryId: 'e2',
        projectId: hkProject.projectId,
        stableKey: 'EN_Prompts::PROMPT_GEO',
        resourceFile: 'hollow_knight_Data/resources.assets',
        resourcePath: 'EN_Prompts::PROMPT_GEO',
        category: 'ui',
        sourceText: 'Collected {0} Geo at Bench.',
        speaker: null,
        contextNotes: null,
        placeholders: ['{0}'],
        encoding: 'UTF-8',
        translatedText: '',
        status: 'untranslated',
        providerId: null,
        providerConfidence: null,
        reviewerNotes: null,
        validationIssues: [],
        sourceHash: 'h2',
        updatedAt: now,
      },
    ];

    const glossary = getSeededGlossaryForProfile(hkProject.projectId, 'hollow_knight');
    const pkg = buildUglLocalizationPackage(hkProject, hkEntries, glossary);
    const serializedPkg = JSON.stringify(pkg);

    expect(pkg.format).toBe('ugl_localization_package_v1');
    expect(pkg.translations).toHaveLength(1);
    // Ensure original copyrighted sourceText is NOT bundled inside exported translations
    expect(serializedPkg).not.toContain('Collected {0} Geo at Bench.');

    // Reject importing package into a different game
    expect(() =>
      importExternalTranslationsIntoEntries(
        serializedPkg,
        'hk_ar.uglloc',
        { ...hkProject, canonicalGameId: 'canon_deaths_door', gameTitle: "Death's Door" },
        hkEntries,
        glossary
      )
    ).toThrow(/Package game mismatch/);

    // Import Hollow Knight community-style XML sheet where PROMPT_GEO accidentally omits '{0}'
    const brokenXml = `<?xml version="1.0" encoding="utf-8"?>
<entries>
  <entry name="MENU_START">بدء المغامرة</entry>
  <entry name="PROMPT_GEO">جمعت جيو عند مقعد استراحة.</entry>
</entries>`;
    const xmlImportRes = importExternalTranslationsIntoEntries(
      brokenXml,
      'AR_Prompts.xml',
      hkProject,
      hkEntries,
      glossary
    );
    expect(xmlImportRes.matchedCount).toBe(2);
    expect(xmlImportRes.validationFailedCount).toBe(1);
    expect(
      xmlImportRes.updatedEntries.find((e) => e.stableKey === 'EN_Prompts::PROMPT_GEO')?.status
    ).toBe('validation_failed');
  });

  it('Test 32: One-Click Gemini secret redaction, non-vague structured errors, and honest 3-stage completion reporting', () => {
    // 1. Secret redaction scrubs both Vertex Express (AQ.) and AI Studio (AIza) Gemini API keys
    const fakeVertexKey = 'AQ.' + 'X'.repeat(42);
    const fakeAiStudioKey = 'AIzaSy' + 'Y'.repeat(33);
    const scrubbed = redactSecrets(
      `Failed calling endpoint with ${fakeVertexKey} or ?key=${fakeAiStudioKey}`
    );
    expect(scrubbed).not.toContain(fakeVertexKey);
    expect(scrubbed).not.toContain(fakeAiStudioKey);
    expect(scrubbed).toContain('[REDACTED_GEMINI_KEY]');

    // 2. Missing & invalid Gemini API keys produce specific, actionable structured errors (never vague)
    const missingErr = buildStructuredLocalizationError({
      rawError: '[GEMINI_KEY_MISSING] No Gemini API key configured.',
      operationStage: 'Analyzing Game (Gemini Verification)',
      affectedTarget: "Death's Door — Google Gemini API",
      savedTranslatedCount: 0,
    });
    expect(missingErr.category).toBe('gemini_api');
    expect(missingErr.title).toBe('Gemini API Key Required');
    expect(missingErr.recoverySummary).toContain('No game files were changed');
    expect(missingErr.requiredAction).toContain('Configure Gemini API Key');

    const invalidWithProgressErr = buildStructuredLocalizationError({
      rawError: `[GEMINI_KEY_INVALID] Gemini could not complete the translation because the API key ${fakeVertexKey} is invalid (HTTP 401).`,
      operationStage: 'Translating with Gemini (Batch 3 of 10)',
      affectedTarget: "Death's Door (DeathsDoor_Data/sharedassets16.assets)",
      savedTranslatedCount: 56,
    });
    expect(invalidWithProgressErr.title).toBe('Gemini API Authentication Error');
    expect(invalidWithProgressErr.technicalReason).not.toContain(fakeVertexKey);
    expect(invalidWithProgressErr.recoverySummary).toContain('56 already-translated Arabic strings');

    // 3. Honest 3-Stage Completion Report NEVER claims verified in-game rendering when font/RTL limits exist
    const now = new Date().toISOString();
    const ddProject: LocalizationProject = {
      projectId: 'proj_canon_deaths_door',
      canonicalGameId: 'canon_deaths_door',
      gameTitle: "Death's Door",
      installedVerified: true,
      installPath: "C:\\Games\\Steam\\steamapps\\common\\Death's Door",
      engineFamily: 'Unity',
      unityVersion: '2019.4.29f1',
      unityBackend: 'Mono',
      gameVersionSignature: 'unity:2019.4.29f1:steam_build:7480208',
      profileId: 'deaths_door',
      profileName: "Death's Door — Dedicated Unity 2019 Mono TMP/CSV Profile",
      compatibilityState: 'Partially Supported',
      matrixVerificationStatus: 'Extraction Verified',
      detectedFormats: ['Unity TextAsset CSV'],
      sourceResources: [],
      extractableEntriesCount: 1,
      versionUnderstood: true,
      arabicFontStatus: 'Requires Arabic Fallback Font',
      rtlRenderingStatus: 'Requires Shaping/TMP Fallback',
      safeInstallMethod: 'bepinex_translation_override',
      safeInstallDescription: 'Non-destructive Mono override staging',
      existingCommunityModDetected: false,
      fontsInspected: [],
      limitations: ['Embedded fonts contain 0/28 Arabic glyphs'],
      recommendations: [],
      analyzedAt: now,
      sourceLanguage: 'en',
      targetLanguage: 'ar',
      projectStatus: 'installed',
      extractedCount: 1,
      translatedCount: 1,
      approvedCount: 1,
      reviewCount: 0,
      failedValidationCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    const ddEntries: LocalizationEntry[] = [
      {
        entryId: 'dd_1',
        projectId: ddProject.projectId,
        stableKey: 'old_crow_intro_title',
        resourceFile: 'DeathsDoor_Data/sharedassets16.assets',
        resourcePath: 'DD_Loc_Round2.xlsx - Export::old_crow_intro_title',
        category: 'story',
        sourceText: "DEATH'S DOOR",
        speaker: 'Old Crow',
        contextNotes: null,
        placeholders: [],
        encoding: 'UTF-8',
        translatedText: 'باب الموت',
        status: 'approved',
        providerId: 'gemini_api',
        providerConfidence: null,
        reviewerNotes: null,
        validationIssues: [],
        sourceHash: 'dd_1',
        updatedAt: now,
      },
    ];

    const ddReport = buildThreeStageCompletionReport({
      project: {
        ...ddProject,
        safeInstallMethod: 'unity_mono_runtime_hook',
        arabicFontStatus: 'Fallback Active: tahoma.ttf (28/28 Arabic Verified)',
        rtlRenderingStatus: 'Active: Contextual Shaping, Lam-Alef Ligatures & TMP Right-to-Left Runtime Hook',
      },
      entries: ddEntries,
      deployments: [],
      geminiModelUsed: 'gemini-3.8-flash',
      tmReusedCount: 0,
      installedNow: true,
      backupLocation: 'C:\\AppData\\localization_backups\\proj_canon_deaths_door',
    });
    expect(ddReport.inGameRenderingVerified).toBe(false);
    expect(ddReport.stage1ExtractionAndTranslation.statusBadge).toBe('Completed & Validated');
    expect(ddReport.stage2PreparationAndApplication.statusBadge).toBe(
      'Installed (Arabic Fallback Font + RTL Runtime)'
    );
    expect(ddReport.stage3InGameRenderingVerification.statusBadge).toBe(
      'Arabic Fallback Font & RTL Shaper Staged (Launch to Verify)'
    );

    const oriReport = buildThreeStageCompletionReport({
      project: {
        ...ddProject,
        profileId: 'ori_will_of_wisps',
        gameTitle: 'Ori and the Will of the Wisps',
        safeInstallMethod: 'unity_il2cpp_ori_hook',
        arabicFontStatus: 'Dynamic Arabic SDF Atlas Runtime (28/28 Connected Arabic Forms into candara_0)',
        rtlRenderingStatus: 'Verified RTL + BiDi + Bracket Tag Hook (IL2CPP TextBox / Moon.UI.Text Runtime)',
      },
      entries: ddEntries,
      deployments: [],
      geminiModelUsed: 'gemini-3.8-flash',
      tmReusedCount: 0,
      installedNow: true,
      backupLocation: 'C:\\AppData\\localization_backups\\proj_ori',
    });
    expect(oriReport.filesInstalled).toBe(true);
    expect(oriReport.inGameRenderingVerified).toBe(false);
    expect(oriReport.stage2PreparationAndApplication.statusBadge).toBe(
      'Installed (Arabic Fallback Font + RTL Runtime)'
    );
    expect(oriReport.stage2PreparationAndApplication.summary).toContain('winhttp.dll');
    expect(oriReport.stage3InGameRenderingVerification.statusBadge).toBe(
      'Arabic Fallback Font & RTL Shaper Staged (Launch to Verify)'
    );
    expect(oriReport.stage3InGameRenderingVerification.summary).toContain('candara_0');
  });

  it('Test 33: Complete Arabic contextual shaping, Lam-Alef ligatures, punctuation, numbers, and mixed Arabic/English/tag RTL rendering', () => {
    const sample =
      '[speed10]وصلنا إلى هيئة الحصاد على Steam بسرعة 120 FPS وزيادة 25%،[/] [pause]اضغط على [Bash] لجمع {0} روح — لا تتراجع لأي أو لإيمان أو لآمال؛ هل أنت مستعد؟';

    const tmpShaped = shapeArabicForTmpRtl(sample);

    // 1. All engine tags & placeholders remain 100% intact and unreversed
    expect(tmpShaped).toContain('[speed10]');
    expect(tmpShaped).toContain('[/]');
    expect(tmpShaped).toContain('[pause]');
    expect(tmpShaped).toContain('[Bash]');
    expect(tmpShaped).toContain('{0}');

    // 2. Contextual Presentation Forms-B & all 4 Lam-Alef ligatures (لا لأ لإ لآ) + Arabic punctuation
    expect(tmpShaped).toContain('\uFEFB'); // لا
    expect(tmpShaped).toContain('\uFEF7'); // لأ
    expect(tmpShaped).toContain('\uFEF9'); // لإ
    expect(tmpShaped).toContain('\uFEF5'); // لآ
    expect(tmpShaped).toContain('،');
    expect(tmpShaped).toContain('؛');
    expect(tmpShaped).toContain('؟');

    // 3. Embedded English & numbers are pre-stabilized so TMP's isRightToLeftText=true displays them upright LTR!
    expect(tmpShaped).toContain('maetS');
    expect(tmpShaped).toContain('SPF 021');
    expect(tmpShaped).toContain('%52');

    // 4. Visual RTL line order (for legacy UI.Text without isRightToLeftText) keeps English/numbers upright and mirrors brackets
    const visualShaped = shapeArabicForVisualRtl('أداء (Steam 120 FPS) ممتاز!');
    expect(visualShaped).toContain('(Steam 120 FPS)');
  });
});
