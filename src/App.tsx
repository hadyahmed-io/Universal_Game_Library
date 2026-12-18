import React, { useEffect, useMemo, useRef, useState } from 'react';
import Fuse from 'fuse.js';
import {
  Activity,
  AlertTriangle,
  Award,
  Bell,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  Command,
  Compass,
  CreditCard,
  ExternalLink,
  Eye,
  Film,
  Filter,
  FolderHeart,
  FolderOpen,
  Gamepad2,
  Grid,
  HardDrive,
  Heart,
  Home,
  Languages,
  Layers,
  LayoutGrid,
  List,
  ListTodo,
  Minus,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Sun,
  Terminal,
  Trash2,
  Trophy,
  User,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import {
  AppSettings,
  BacklogStatus,
  CloudServiceId,
  GameEntry,
  GameSource,
  InstallationStatus,
  LibraryStatePayload,
  OwnershipStatus,
  PlatformId,
} from './types/models';
import { LibraryIntegrationEngine } from './engine/LibraryIntegrationEngine';
import { analyzeLibraryTruth } from './engine/libraryTruthEngine';
import {
  backupSqliteDatabase,
  deleteCredentialsSecurely,
  enterConsoleWindowMode,
  executeNativeLaunch,
  exitConsoleWindowMode,
  initializeDesktopEngine,
  openExternalUrlOrFolder,
  persistEngineState,
  previewSqliteRestore,
  restoreSqliteDatabase,
  runBackgroundAutoSync,
  saveCredentialsSecurely,
  scanAndRegisterCustomFolders,
  setWindowsStartupRegistry,
  verifyLibraryFilesystem,
} from './services/desktopBridge';
import { PlayStationMode } from './console/PlayStationMode';
import { consoleAudio } from './console/consoleAudio';
import {
  markExternalGameLaunched,
  useGlobalControllerHomeToggle,
} from './console/ControllerInputManager';
import {
  buildFallbackCoverSvg,
  CloudBadge,
  InstallationBadge,
  OwnershipBadge,
  PLATFORM_COLORS,
  PlatformPill,
  PlatformIcon,
  PlatformBadgeIcon,
} from './components/PlatformBadge';
import { GameDetailModal } from './components/GameDetailModal';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { CinematicHeroStage } from './components/CinematicHeroStage';
import { HomeCommandCenterView } from './components/HomeCommandCenterView';
import { ConnectedPlatformsView } from './components/ConnectedPlatformsView';
import { LibraryTruthCenterView } from './components/LibraryTruthCenterView';
import { LocalizationStudioView } from './components/LocalizationStudioView';
import {
  BacklogPlannerView,
  DiagnosticsLogsView,
  SettingsView,
} from './components/SettingsAndDiagnosticsView';

type SidebarSection =
  | 'home'
  | 'all_games'
  | 'owned_games'
  | 'installed_games'
  | 'not_installed'
  | 'subscription_games'
  | 'cloud_gaming'
  | 'favorites'
  | 'recently_played'
  | 'never_played'
  | 'recently_added'
  | 'genres'
  | 'platforms'
  | 'collections'
  | 'backlog'
  | 'truth_center'
  | 'localization_studio'
  | 'achievements'
  | 'games_store'
  | 'connected_accounts'
  | 'diagnostics'
  | 'settings';

interface ContextMenuState {
  x: number;
  y: number;
  game: GameEntry;
}

export const App: React.FC = () => {
  const engineRef = useRef<LibraryIntegrationEngine | null>(null);
  const syncAbortRef = useRef<AbortController | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [state, setState] = useState<LibraryStatePayload | null>(null);
  const [activeSection, setActiveSection] = useState<SidebarSection>('home');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [selectedGenreSidebar, setSelectedGenreSidebar] = useState<string | null>(null);
  const [selectedPlatformSidebar, setSelectedPlatformSidebar] = useState<PlatformId | null>(null);
  const [showNotificationsPopover, setShowNotificationsPopover] = useState(false);

  // Navigation Sidebar Polish State
  const [sidebarCompact, setSidebarCompact] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Search & Combinable Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>([
    'Rainbow Six',
    'NARAKA',
    'Total War',
    'Dragon Age',
  ]);
  const [searchFocused, setSearchFocused] = useState(false);
  const [ownershipFilter, setOwnershipFilter] = useState<
    OwnershipStatus | 'all' | 'multi_platform'
  >('all');
  const [installationFilter, setInstallationFilter] = useState<InstallationStatus | 'all'>('all');
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformId[]>([]);
  const [cloudFilter, setCloudFilter] = useState<CloudServiceId | 'all' | 'any_cloud'>('all');
  const [genreFilter, setGenreFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<AppSettings['defaultSortBy']>('title_asc');
  const [layoutMode, setLayoutMode] = useState<
    AppSettings['defaultLibraryView'] | 'grid_widescreen'
  >('grid_large');
  const [showFiltersBar, setShowFiltersBar] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [isConsoleMode, setIsConsoleMode] = useState(false);
  const [isTransitioningConsole, setIsTransitioningConsole] = useState(false);

  useEffect(() => {
    consoleAudio.configure(state?.settings.consoleMode);
  }, [state?.settings.consoleMode]);

  const handleEnterConsoleMode = async () => {
    if (isConsoleMode) return;
    consoleAudio.configure(state?.settings.consoleMode);
    consoleAudio.play('MODE_ENTER');
    setShowCommandPalette(false);
    setShowNotificationsPopover(false);
    setContextMenu(null);
    setSelectedGameId(null);
    setIsTransitioningConsole(true);
    setIsConsoleMode(true);
    window.setTimeout(() => setIsTransitioningConsole(false), 220);

    const autoFs = state?.settings.consoleMode?.autoFullscreen !== false;
    void enterConsoleWindowMode(autoFs);
  };

  const handleExitConsoleMode = async (
    targetDesktopSection?: 'connected_accounts' | 'truth_center'
  ) => {
    consoleAudio.configure(state?.settings.consoleMode);
    consoleAudio.stopAmbience(0.42);
    consoleAudio.play('MODE_EXIT');
    setIsTransitioningConsole(true);
    setIsConsoleMode(false);
    if (targetDesktopSection) {
      navigateSection(targetDesktopSection);
    }
    window.setTimeout(() => setIsTransitioningConsole(false), 200);
    void exitConsoleWindowMode();
  };

  // Global GameSir / Controller physical HOME button direct two-state mode toggle
  useGlobalControllerHomeToggle({
    enabled: Boolean(state) && state?.settings.consoleMode?.homeButtonToggleEnabled !== false,
    onToggleMode: () => {
      if (isConsoleMode) {
        void handleExitConsoleMode();
      } else {
        void handleEnterConsoleMode();
      }
    },
  });

  // Desktop Section Navigation History (Back / Forward)
  const [navHistory, setNavHistory] = useState<SidebarSection[]>(['home']);
  const [navCursor, setNavCursor] = useState(0);

  const navigateSection = (nextSection: SidebarSection) => {
    setActiveSection(nextSection);
    setNavHistory((prev) => {
      const sliced = prev.slice(0, navCursor + 1);
      if (sliced[sliced.length - 1] === nextSection) return sliced;
      const updated = [...sliced, nextSection].slice(-25);
      setNavCursor(updated.length - 1);
      return updated;
    });
  };

  const canGoBack = navCursor > 0;
  const canGoForward = navCursor < navHistory.length - 1;

  const handleNavBack = () => {
    if (!canGoBack) return;
    const nextIdx = navCursor - 1;
    setNavCursor(nextIdx);
    setActiveSection(navHistory[nextIdx]);
  };

  const handleNavForward = () => {
    if (!canGoForward) return;
    const nextIdx = navCursor + 1;
    setNavCursor(nextIdx);
    setActiveSection(navHistory[nextIdx]);
  };

  // Featured Spotlight Stage
  const [showSpotlight, setShowSpotlight] = useState(true);
  const [spotlightIndex, setSpotlightIndex] = useState(0);
  const [pinnedSpotlightGameId, setPinnedSpotlightGameId] = useState<string | null>(null);

  // Windowed Rendering Limit
  const [visibleLimit, setVisibleLimit] = useState(500);

  // Active Game Details Modal & Context Menu
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  // Sync Status & Toast Banner
  const [syncingPlatformId, setSyncingPlatformId] = useState<PlatformId | 'all' | null>(null);
  const [isCheckingFilesystem, setIsCheckingFilesystem] = useState(false);
  const isBackgroundSyncingRef = useRef(false);
  const [toastMessage, setToastMessage] = useState<{
    type: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);

  // New Collection Modal
  const [showNewCollectionModal, setShowNewCollectionModal] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [newCollectionDesc, setNewCollectionDesc] = useState('');

  const showToast = (type: 'info' | 'success' | 'error', text: string) => {
    setToastMessage({ type, text });
    setTimeout(() => {
      setToastMessage((prev) => (prev?.text === text ? null : prev));
    }, 4200);
  };

  useEffect(() => {
    let mounted = true;
    let unsubscribe: (() => void) | undefined;

    initializeDesktopEngine().then(({ engine, databasePath }) => {
      if (!mounted) return;
      engineRef.current = engine;

      // Subscribe BEFORE triggering any background sync so state updates are never missed
      unsubscribe = engine.subscribe((next) => {
        if (!mounted) return;
        setState(next);
      });

      const initialState = engine.getState(databasePath);
      setState(initialState);
      setLayoutMode(initialState.settings.defaultLibraryView);
      setSortBy(initialState.settings.defaultSortBy);

      // Run immediate non-blocking background discovery for newly added games
      if (initialState.settings.autoSyncOnStartup !== false) {
        isBackgroundSyncingRef.current = true;
        runBackgroundAutoSync(engine, databasePath)
          .then((res) => {
            if (!mounted) return;
            setState(engine.getState(databasePath));
            if (res.addedCount > 0) {
              const preview = res.addedTitles.slice(0, 3).join(', ');
              showToast(
                'success',
                `Discovered ${res.addedCount} new game(s): ${preview}${res.addedTitles.length > 3 ? '...' : ''}`
              );
            }
          })
          .catch((err) => console.warn('Initial background auto-sync warning:', err))
          .finally(() => {
            isBackgroundSyncingRef.current = false;
          });
      }
    });

    return () => {
      mounted = false;
      if (unsubscribe) unsubscribe();
    };
  }, []);

  // Live Auto-Discovery on Window Focus, Visibility Change, and Periodic Interval
  useEffect(() => {
    let mounted = true;

    const triggerLiveDiscovery = async () => {
      const engine = engineRef.current;
      if (!engine || isBackgroundSyncingRef.current || syncingPlatformId !== null) {
        return;
      }
      const current = engine.getState();
      if (current.settings.offlineMode) return;

      isBackgroundSyncingRef.current = true;
      try {
        const res = await runBackgroundAutoSync(engine, current.databasePath);
        if (!mounted) return;
        if (res.addedCount > 0 || res.updatedCount > 0) {
          setState(engine.getState(current.databasePath));
        }
        if (res.addedCount > 0) {
          const preview = res.addedTitles.slice(0, 3).join(', ');
          showToast(
            'success',
            `Added ${res.addedCount} new game(s) to library: ${preview}${res.addedTitles.length > 3 ? '...' : ''}`
          );
        }
      } catch (err) {
        console.warn('Live background sync check warning:', err);
      } finally {
        isBackgroundSyncingRef.current = false;
      }
    };

    const onWindowFocus = () => {
      void triggerLiveDiscovery();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void triggerLiveDiscovery();
      }
    };

    window.addEventListener('focus', onWindowFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const intervalId = window.setInterval(() => {
      void triggerLiveDiscovery();
    }, 15000);

    return () => {
      mounted = false;
      window.removeEventListener('focus', onWindowFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [syncingPlatformId]);

  // Global Keyboard Shortcuts (Ctrl+K for Command Palette, '/' for inline search, Alt+Arrows for history, Console entry)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isConsoleMode) return;

      const entryShortcut = state?.settings.consoleMode?.entryShortcut || 'Ctrl+Shift+P';
      if (
        entryShortcut === 'Ctrl+Shift+P' &&
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === 'p'
      ) {
        e.preventDefault();
        void handleEnterConsoleMode();
        return;
      }
      if (entryShortcut === 'F11' && e.key === 'F11') {
        e.preventDefault();
        void handleEnterConsoleMode();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette((prev) => !prev);
      } else if (
        e.key === '/' &&
        !showCommandPalette &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        handleNavBack();
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        handleNavForward();
      } else if (e.key === 'Escape') {
        setContextMenu(null);
      }
    };
    const onGlobalClick = () => setContextMenu(null);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('click', onGlobalClick);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('click', onGlobalClick);
    };
  }, [isConsoleMode, state?.settings.consoleMode?.entryShortcut, showCommandPalette, navCursor, navHistory]);

  const refreshAndPersist = async () => {
    if (!engineRef.current) return;
    const next = engineRef.current.getState(state?.databasePath);
    setState(next);
    await persistEngineState(engineRef.current, state?.databasePath);
  };

  const handleRecheckFilesystem = async () => {
    if (!engineRef.current) return;
    setIsCheckingFilesystem(true);
    try {
      const checks = await verifyLibraryFilesystem(engineRef.current);
      await refreshAndPersist();
      const missingCount = checks.filter((c) => c.installPath && !c.installPathExists).length;
      showToast(
        missingCount > 0 ? 'info' : 'success',
        `Verified ${checks.length} local installation paths (${missingCount} missing folder(s) flagged in Review Queue).`
      );
    } finally {
      setIsCheckingFilesystem(false);
    }
  };

  const handleSyncPlatform = async (platformId: PlatformId) => {
    if (!engineRef.current) return;
    const ctrl = new AbortController();
    syncAbortRef.current = ctrl;
    setSyncingPlatformId(platformId);
    try {
      const report = await engineRef.current.synchronizePlatform(platformId, {
        signal: ctrl.signal,
      });
      await verifyLibraryFilesystem(engineRef.current);
      await refreshAndPersist();
      showToast(report.status === 'failed' ? 'error' : 'success', report.message);
    } catch (err: any) {
      showToast('error', err?.message || String(err));
    } finally {
      setSyncingPlatformId(null);
      syncAbortRef.current = null;
    }
  };

  const handleSyncAll = async () => {
    if (!engineRef.current) return;
    const ctrl = new AbortController();
    syncAbortRef.current = ctrl;
    setSyncingPlatformId('all');
    const targets: PlatformId[] = ['steam', 'epic', 'gog', 'amazon', 'ubisoft', 'ea'];
    let totalFound = 0;
    for (const pid of targets) {
      if (ctrl.signal.aborted) break;
      const rep = await engineRef.current.synchronizePlatform(pid, { signal: ctrl.signal });
      totalFound += rep.gamesFound;
    }
    await verifyLibraryFilesystem(engineRef.current);
    await refreshAndPersist();
    setSyncingPlatformId(null);
    syncAbortRef.current = null;
    showToast(
      'success',
      `Synchronized all connected platforms (${totalFound} platform records verified).`
    );
  };

  const handleCancelSync = () => {
    if (syncAbortRef.current) {
      syncAbortRef.current.abort();
      setSyncingPlatformId(null);
      showToast('info', 'Synchronization cancelled safely. Cached library retained.');
    }
  };

  const handleLaunchSource = async (source: GameSource) => {
    if (!engineRef.current || !state) return;
    const connector = engineRef.current.getConnector(source.platformId);
    if (!connector) {
      showToast('error', `No launch adapter registered for ${source.platformName}.`);
      return;
    }
    const cmd = connector.buildLaunchCommand(source, state.settings.preferredLaunchBehavior);
    if (!cmd.canLaunch) {
      if (isConsoleMode) consoleAudio.play('ACTION_ERROR');
      showToast('error', cmd.explanation);
      if (cmd.fallbackStoreUrl) {
        await openExternalUrlOrFolder(cmd.fallbackStoreUrl);
      }
      return;
    }
    const res = await executeNativeLaunch(cmd.method, cmd.target);
    if (res.ok) {
      markExternalGameLaunched();
      if (isConsoleMode) {
        consoleAudio.play('ACTION_SUCCESS');
        consoleAudio.notifyExternalGameLaunched();
      }
      showToast('success', `${cmd.explanation}`);
    } else {
      if (isConsoleMode) consoleAudio.play('ACTION_ERROR');
      showToast('error', res.message);
    }
  };

  useEffect(() => {
    setVisibleLimit(500);
  }, [
    activeSection,
    searchQuery,
    ownershipFilter,
    installationFilter,
    selectedPlatforms,
    cloudFilter,
    genreFilter,
    sortBy,
    selectedCollectionId,
    selectedGenreSidebar,
    selectedPlatformSidebar,
  ]);

  const allGenres = useMemo(() => {
    if (!state) return [];
    const map = new Map<string, number>();
    for (const g of state.games) {
      for (const gen of g.genres) {
        if (gen) map.set(gen, (map.get(gen) || 0) + 1);
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [state]);

  const fuseInstance = useMemo(() => {
    if (!state) return null;
    return new Fuse(state.games, {
      keys: [
        { name: 'title', weight: 0.45 },
        { name: 'normalizedTitle', weight: 0.2 },
        { name: 'developer', weight: 0.15 },
        { name: 'publisher', weight: 0.1 },
        { name: 'genres', weight: 0.05 },
        { name: 'sources.platformName', weight: 0.05 },
      ],
      threshold: 0.34,
      ignoreLocation: true,
    });
  }, [state]);

  const filteredAndSortedGames = useMemo(() => {
    if (!state) return [];

    let list: GameEntry[] = state.games;
    const q = searchQuery.trim();
    if (q.length > 0 && fuseInstance) {
      const fuseHits = fuseInstance.search(q).map((r) => r.item);
      const lowerQ = q.toLowerCase();
      const exactHits = state.games.filter(
        (g) =>
          g.title.toLowerCase().includes(lowerQ) ||
          (g.developer && g.developer.toLowerCase().includes(lowerQ)) ||
          (g.publisher && g.publisher.toLowerCase().includes(lowerQ))
      );
      const mergedMap = new Map<string, GameEntry>();
      for (const g of [...exactHits, ...fuseHits]) {
        mergedMap.set(g.id, g);
      }
      list = Array.from(mergedMap.values());
    }

    // Apply Sidebar Section Scope
    list = list.filter((g) => {
      switch (activeSection) {
        case 'owned_games':
          return g.ownershipStatus === 'owned' || g.ownershipStatus === 'free_claimed';
        case 'installed_games':
          return g.installationStatus === 'installed';
        case 'not_installed':
          return g.installationStatus === 'not_installed';
        case 'subscription_games':
          return (
            g.ownershipStatus === 'subscription' ||
            g.ownershipStatus === 'subscription_expired' ||
            g.sources.some(
              (s) =>
                s.ownershipStatus === 'subscription' ||
                s.ownershipStatus === 'subscription_expired'
            )
          );
        case 'cloud_gaming':
          return g.cloudAvailability && g.cloudAvailability.length > 0;
        case 'favorites':
          return g.isFavorite;
        case 'recently_played':
          return g.playtimeMinutes > 0;
        case 'never_played':
          return !g.playtimeMinutes || g.playtimeMinutes === 0;
        case 'recently_added':
          return true;
        case 'genres':
          return selectedGenreSidebar ? g.genres.includes(selectedGenreSidebar) : true;
        case 'platforms':
          return selectedPlatformSidebar
            ? g.sources.some((s) => s.platformId === selectedPlatformSidebar)
            : true;
        case 'collections':
          return selectedCollectionId ? g.collectionIds.includes(selectedCollectionId) : true;
        default:
          return true;
      }
    });

    // Apply Combinable Filters
    if (ownershipFilter !== 'all') {
      if (ownershipFilter === 'multi_platform') {
        list = list.filter((g) => g.sources.length > 1);
      } else {
        list = list.filter(
          (g) =>
            g.ownershipStatus === ownershipFilter ||
            g.sources.some((s) => s.ownershipStatus === ownershipFilter)
        );
      }
    }

    if (installationFilter !== 'all') {
      list = list.filter((g) => g.installationStatus === installationFilter);
    }

    if (selectedPlatforms.length > 0) {
      list = list.filter((g) =>
        g.sources.some((s) => selectedPlatforms.includes(s.platformId))
      );
    }

    if (cloudFilter !== 'all') {
      if (cloudFilter === 'any_cloud') {
        list = list.filter((g) => g.cloudAvailability.length > 0);
      } else {
        list = list.filter((g) =>
          g.cloudAvailability.some((c) => c.serviceId === cloudFilter)
        );
      }
    }

    if (genreFilter !== 'all') {
      list = list.filter((g) => g.genres.includes(genreFilter));
    }

    // Sort
    const sorted = [...list];
    const effectiveSort =
      activeSection === 'recently_played'
        ? 'playtime_desc'
        : activeSection === 'recently_added'
          ? 'recently_added'
          : sortBy;

    sorted.sort((a, b) => {
      switch (effectiveSort) {
        case 'playtime_desc':
          return b.playtimeMinutes - a.playtimeMinutes || a.title.localeCompare(b.title);
        case 'recently_played':
          return (
            (b.lastPlayedAt || '').localeCompare(a.lastPlayedAt || '') ||
            b.playtimeMinutes - a.playtimeMinutes
          );
        case 'recently_added':
          return (
            (b.addedAt || '').localeCompare(a.addedAt || '') ||
            a.title.localeCompare(b.title)
          );
        case 'release_date_desc':
          return (
            (b.releaseDate || '').localeCompare(a.releaseDate || '') ||
            a.title.localeCompare(b.title)
          );
        case 'platform':
          return (
            (a.sources[0]?.platformName || '').localeCompare(b.sources[0]?.platformName || '') ||
            a.title.localeCompare(b.title)
          );
        case 'installation_status':
          return (
            (a.installationStatus === 'installed' ? 0 : 1) -
              (b.installationStatus === 'installed' ? 0 : 1) ||
            a.title.localeCompare(b.title)
          );
        case 'title_asc':
        default:
          return a.title.localeCompare(b.title);
      }
    });

    return sorted;
  }, [
    state,
    searchQuery,
    fuseInstance,
    activeSection,
    selectedGenreSidebar,
    selectedPlatformSidebar,
    selectedCollectionId,
    ownershipFilter,
    installationFilter,
    selectedPlatforms,
    cloudFilter,
    genreFilter,
    sortBy,
  ]);

  // Curated candidates for the top Cinematic Spotlight
  const spotlightCandidates = useMemo(() => {
    if (!state) return [];
    const pool = filteredAndSortedGames.length > 0 ? filteredAndSortedGames : state.games;
    const favorites = pool.filter((g) => g.isFavorite && g.coverImage);
    const installedWithArt = pool.filter(
      (g) => g.installationStatus === 'installed' && g.coverImage
    );
    const multiStoreWithArt = pool.filter((g) => g.sources.length > 1 && g.coverImage);
    const combined = Array.from(
      new Map(
        [...favorites, ...installedWithArt, ...multiStoreWithArt, ...pool.slice(0, 12)].map((g) => [
          g.id,
          g,
        ])
      ).values()
    );
    return combined.slice(0, 10);
  }, [state, filteredAndSortedGames]);

  const activeSpotlightGame = useMemo(() => {
    if (!state) return null;
    if (pinnedSpotlightGameId) {
      const found = state.games.find((g) => g.id === pinnedSpotlightGameId);
      if (found) return found;
    }
    if (spotlightCandidates.length === 0) return null;
    return spotlightCandidates[spotlightIndex % spotlightCandidates.length] || null;
  }, [state, pinnedSpotlightGameId, spotlightCandidates, spotlightIndex]);

  const truthSummary = useMemo(() => (state ? analyzeLibraryTruth(state) : null), [state]);

  if (!state) {
    return (
      <div className="h-screen w-screen bg-[#07080d] text-slate-100 flex flex-col items-center justify-center gap-4">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-[0_0_32px_rgba(99,102,241,0.45)] animate-pulse">
          <Gamepad2 className="w-6 h-6 text-white" />
        </div>
        <div className="text-center space-y-1">
          <div className="text-sm font-bold tracking-wide text-white">
            UNIVERSAL GAME LIBRARY
          </div>
          <div className="text-xs text-slate-400">
            Initializing Local SQLite Engine & Storefront Connectors...
          </div>
        </div>
      </div>
    );
  }

  const totalGames = state.games.length;
  const ownedGamesCount = state.games.filter(
    (g) => g.ownershipStatus === 'owned' || g.ownershipStatus === 'free_claimed'
  ).length;
  const installedGamesCount = state.games.filter(
    (g) => g.installationStatus === 'installed'
  ).length;
  const uninstalledGamesCount = state.games.filter(
    (g) => g.installationStatus === 'not_installed'
  ).length;
  const subscriptionGamesCount = state.games.filter(
    (g) =>
      g.ownershipStatus === 'subscription' ||
      g.ownershipStatus === 'subscription_expired'
  ).length;
  const cloudGamesCount = state.games.filter((g) => g.cloudAvailability.length > 0).length;
  const multiCopyGamesCount = state.games.filter((g) => g.sources.length > 1).length;

  const selectedGame = selectedGameId
    ? state.games.find((g) => g.id === selectedGameId) || null
    : null;

  const togglePlatformFilter = (pid: PlatformId) => {
    setSelectedPlatforms((prev) =>
      prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid]
    );
  };

  const clearAllFilters = () => {
    setSearchQuery('');
    setOwnershipFilter('all');
    setInstallationFilter('all');
    setSelectedPlatforms([]);
    setCloudFilter('all');
    setGenreFilter('all');
  };

  const hasActiveFilters =
    ownershipFilter !== 'all' ||
    installationFilter !== 'all' ||
    selectedPlatforms.length > 0 ||
    cloudFilter !== 'all' ||
    genreFilter !== 'all' ||
    searchQuery.trim().length > 0;

  const isLibrarySection = ![
    'home',
    'connected_accounts',
    'diagnostics',
    'settings',
    'backlog',
    'truth_center',
    'achievements',
    'games_store',
  ].includes(activeSection);

  const unresolvedReviewCount = truthSummary?.unresolvedCount || 0;

  const gridColsClass =
    layoutMode === 'grid_widescreen'
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4'
      : layoutMode === 'grid_compact'
        ? 'grid-cols-3 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-9 gap-3'
        : state.settings.cardSize === 'small'
          ? 'grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-3.5'
          : state.settings.cardSize === 'large'
            ? 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5'
            : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4';

  // Available starting letters for the interactive A-Z scrubber bar
  const availableInitials = new Set<string>();
  const firstGameIdByInitial = new Map<string, string>();
  for (const g of filteredAndSortedGames) {
    const ch = (g.title.trim()[0] || '#').toUpperCase();
    const bucket = ch >= 'A' && ch <= 'Z' ? ch : '#';
    availableInitials.add(bucket);
    if (!firstGameIdByInitial.has(bucket)) {
      firstGameIdByInitial.set(bucket, g.id);
    }
  }
  const alphabetBuckets = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')];

  const scrollToLetter = (letter: string) => {
    const targetId = firstGameIdByInitial.get(letter);
    if (!targetId) return;
    const el = document.getElementById(`ugl-card-${targetId}`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const isLightTheme = state.settings.theme === 'light';

  const toggleGroupCollapse = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSurpriseMe = () => {
    const pool = filteredAndSortedGames.length > 0 ? filteredAndSortedGames : state.games;
    if (pool.length === 0) return;
    const randomGame = pool[Math.floor(Math.random() * pool.length)];
    setPinnedSpotlightGameId(randomGame.id);
    setSelectedGameId(randomGame.id);
  };

  // Contextual metadata for the current library view header
  const getSectionHeaderMeta = () => {
    switch (activeSection) {
      case 'all_games':
        return {
          eyebrow: 'UNIFIED ARCHIVE',
          title: 'All Games in Collection',
          subtitle: `Complete cross-platform index across ${
            state.platforms.filter((p) => p.importedGamesCount > 0).length
          } connected storefronts — including owned titles not currently installed on disk.`,
        };
      case 'owned_games':
        return {
          eyebrow: 'PERMANENT ENTITLEMENTS',
          title: 'Owned & Claimed Library',
          subtitle:
            'Purchased titles and permanently claimed promotional giveaways across your accounts.',
        };
      case 'not_installed':
        return {
          eyebrow: 'CLOUD & ACCOUNT VAULT',
          title: 'Owned — Not Installed Locally',
          subtitle:
            'Games verified in your online storefront libraries that are ready to download whenever you choose.',
        };
      case 'installed_games':
        return {
          eyebrow: 'LOCAL STORAGE DRIVES',
          title: 'Installed & Ready to Launch',
          subtitle:
            'Games detected across your local storage drives with verified launch protocols.',
        };
      case 'subscription_games':
        return {
          eyebrow: 'CATALOG ROTATION',
          title: 'Subscription Access Titles',
          subtitle:
            'Games accessible through active or historical gaming subscriptions (tracked separately from permanent ownership).',
        };
      case 'cloud_gaming':
        return {
          eyebrow: 'INSTANT STREAMING',
          title: 'Cloud Gaming Compatible',
          subtitle:
            'Library titles verified with Amazon Luna, NVIDIA GeForce NOW, Xbox Cloud Gaming, or Boosteroid.',
        };
      case 'favorites':
        return {
          eyebrow: 'PERSONAL CURATION',
          title: 'Favorited Masterpieces',
          subtitle: 'Your hand-picked collection of standout titles.',
        };
      case 'recently_played':
        return {
          eyebrow: 'ACTIVITY TELEMETRY',
          title: 'Played Titles & History',
          subtitle: 'Games with recorded playtime across your connected platforms.',
        };
      case 'never_played':
        return {
          eyebrow: 'UNEXPLORED ARCHIVE',
          title: 'Unplayed Library Discoveries',
          subtitle: 'Owned and claimed games with zero recorded playtime waiting to be experienced.',
        };
      case 'recently_added':
        return {
          eyebrow: 'SYNCHRONIZATION FEED',
          title: 'Recently Synchronized Titles',
          subtitle: 'Latest additions discovered by the LibraryIntegrationEngine.',
        };
      case 'genres':
        return {
          eyebrow: 'GENRE TAXONOMY',
          title: selectedGenreSidebar || 'All Genres',
          subtitle: `Browsing titles classified under ${selectedGenreSidebar || 'all genres'}.`,
        };
      case 'platforms': {
        const plat = state.platforms.find((p) => p.platformId === selectedPlatformSidebar);
        return {
          eyebrow: `STOREFRONT ARCHIVE • ${plat?.capabilityLabel.toUpperCase() || 'CONNECTOR'}`,
          title: plat?.platformName || 'Platform Library',
          subtitle: plat?.retrievalMethodDescription || 'Storefront-specific library view.',
        };
      }
      case 'collections': {
        const col = state.collections.find((c) => c.id === selectedCollectionId);
        return {
          eyebrow: 'CUSTOM COLLECTION',
          title: col?.name || 'Curated Collection',
          subtitle: col?.description || 'Personal curated game grouping.',
        };
      }
      default:
        return {
          eyebrow: 'ARCHIVE',
          title: 'Universal Game Library',
          subtitle: 'Unified multi-platform game collection.',
        };
    }
  };

  const headerMeta = getSectionHeaderMeta();

  const connectedPlatformsList = state.platforms
    .filter(
      (p) =>
        p.importedGamesCount > 0 ||
        p.authStatus === 'authenticated' ||
        p.authStatus === 'local_session_detected'
    )
    .sort((a, b) => b.importedGamesCount - a.importedGamesCount);

  const primaryAccountPersona =
    state.platforms.find((p) => p.accountDisplayName && p.accountDisplayName !== 'Not Connected')
      ?.accountDisplayName || 'Commander';

  const handleWindowControl = async (action: 'minimize' | 'maximize' | 'close') => {
    try {
      const w = window as unknown as { __TAURI_INTERNALS__?: unknown };
      if (!w.__TAURI_INTERNALS__) return;
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const appWindow = getCurrentWindow();
      if (action === 'minimize') {
        await appWindow.minimize();
      } else if (action === 'maximize') {
        await appWindow.toggleMaximize();
      } else if (action === 'close') {
        await appWindow.close();
      }
    } catch {
      // Ignore in browser/test mode
    }
  };

  return (
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden select-none ugl-ambient-canvas text-slate-100 ${
        isLightTheme ? 'ugl-theme-light' : ''
      }`}
    >
      {/* Upper Shell: Persistent Left Sidebar + Right Main Column (Top Bar + Workspace) */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* =====================================================================
            REGION 1: PERSISTENT LEFT SIDEBAR — THE NAVIGATION IDENTITY
           ===================================================================== */}
        <aside
          aria-label="Primary Navigation Sidebar"
          className={`${
            sidebarCompact ? 'w-[74px]' : 'w-[254px]'
          } bg-[#071322]/95 backdrop-blur-xl border-r border-sky-400/15 flex flex-col overflow-y-auto shrink-0 transition-all duration-200`}
        >
          {/* Top Brand Identity */}
          <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2">
            <div
              onClick={() => {
                navigateSection('home');
                clearAllFilters();
              }}
              className="flex items-center gap-3 cursor-pointer group min-w-0"
            >
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#087BFF] via-[#0B8FFF] to-[#22D3EE] flex items-center justify-center shadow-[0_0_26px_rgba(8,123,255,0.55)] ring-1 ring-white/25 shrink-0 group-hover:scale-105 transition">
                <ShieldCheck className="w-5 h-5 text-white" />
              </div>
              {!sidebarCompact && (
                <div className="leading-tight min-w-0">
                  <div className="text-[15px] font-extrabold tracking-tight text-white truncate">
                    Universal
                  </div>
                  <div className="text-[13px] font-bold tracking-tight text-sky-300/95 truncate">
                    Game Library
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSidebarCompact(!sidebarCompact)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] transition cursor-pointer shrink-0"
              title={sidebarCompact ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {sidebarCompact ? (
                <PanelLeftOpen className="w-4 h-4 text-[#38BDF8]" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Primary Navigation Items */}
          <div className="px-3 py-2 space-y-1 flex-1">
            {[
              {
                id: 'home' as const,
                label: 'Home',
                icon: Home,
                isActive: activeSection === 'home',
                onClick: () => navigateSection('home'),
              },
              {
                id: 'all_games' as const,
                label: 'Library',
                icon: LayoutGrid,
                count: totalGames,
                isActive:
                  isLibrarySection &&
                  activeSection !== 'collections' &&
                  activeSection !== 'favorites',
                onClick: () => navigateSection('all_games'),
              },
              {
                id: 'backlog' as const,
                label: 'Play Director',
                icon: Sparkles,
                isActive: activeSection === 'backlog',
                onClick: () => navigateSection('backlog'),
              },
              {
                id: 'truth_center' as const,
                label: 'Library Truth Center',
                icon: ShieldCheck,
                alertCount: unresolvedReviewCount,
                isActive: activeSection === 'truth_center',
                onClick: () => navigateSection('truth_center'),
              },
              {
                id: 'localization_studio' as const,
                label: 'التعريب',
                icon: Languages,
                subBadge: 'AR',
                isActive: activeSection === 'localization_studio',
                onClick: () => navigateSection('localization_studio'),
              },
              {
                id: 'achievements' as const,
                label: 'Achievements',
                icon: Trophy,
                isActive: activeSection === 'achievements',
                onClick: () => navigateSection('achievements'),
              },
              {
                id: 'collections' as const,
                label: 'Collections',
                icon: Layers,
                isActive: activeSection === 'collections' || activeSection === 'favorites',
                onClick: () => {
                  if (!selectedCollectionId && state.collections[0]) {
                    setSelectedCollectionId(state.collections[0].id);
                  }
                  navigateSection('collections');
                },
              },
              {
                id: 'games_store' as const,
                label: 'Games Store',
                icon: ShoppingBag,
                subBadge: 'Hub',
                isActive: activeSection === 'games_store',
                onClick: () => navigateSection('games_store'),
              },
              {
                id: 'diagnostics' as const,
                label: 'Tools & Logs',
                icon: Wrench,
                isActive: activeSection === 'diagnostics',
                onClick: () => navigateSection('diagnostics'),
              },
              {
                id: 'settings' as const,
                label: 'Settings',
                icon: Settings,
                isActive: activeSection === 'settings',
                onClick: () => navigateSection('settings'),
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  title={item.label}
                  className={`relative w-full flex items-center ${
                    sidebarCompact ? 'justify-center py-2.5' : 'justify-between px-3 py-2.5'
                  } rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    item.isActive
                      ? 'bg-gradient-to-r from-[#087BFF]/85 via-[#087BFF]/40 to-[#087BFF]/10 text-white border border-[#38BDF8]/45 shadow-[0_4px_18px_rgba(8,123,255,0.3)]'
                      : 'text-slate-300 hover:bg-white/[0.05] hover:text-white border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-3 truncate">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        item.isActive ? 'text-white' : 'text-slate-400'
                      }`}
                    />
                    {!sidebarCompact && <span className="truncate">{item.label}</span>}
                  </span>

                  {!sidebarCompact && item.alertCount !== undefined && item.alertCount > 0 && (
                    <span className="px-2 py-0.5 text-[10px] font-bold font-mono rounded-full bg-amber-500/25 text-amber-200 border border-amber-400/40">
                      {item.alertCount}
                    </span>
                  )}

                  {!sidebarCompact &&
                    (item.alertCount === undefined || item.alertCount === 0) &&
                    item.subBadge && (
                      <span className="px-1.5 py-0.5 text-[9px] font-medium rounded bg-white/[0.06] text-slate-400">
                        {item.subBadge}
                      </span>
                    )}

                  {!sidebarCompact &&
                    (item.alertCount === undefined || item.alertCount === 0) &&
                    !item.subBadge &&
                    item.count !== undefined && (
                      <span className="text-[10px] font-mono text-sky-300/90 bg-[#087BFF]/15 px-1.5 py-0.5 rounded">
                        {item.count}
                      </span>
                    )}
                </button>
              );
            })}

            {/* Library Quick Sub-Filters when browsing Library */}
            {!sidebarCompact && isLibrarySection && (
              <div className="mt-2 pt-2 border-t border-white/[0.06] pl-2 space-y-0.5">
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Library Scopes
                </div>
                {[
                  { id: 'all_games' as const, label: 'All Titles', count: totalGames },
                  { id: 'owned_games' as const, label: 'Owned & Claimed', count: ownedGamesCount },
                  {
                    id: 'installed_games' as const,
                    label: 'Installed Locally',
                    count: installedGamesCount,
                  },
                  {
                    id: 'not_installed' as const,
                    label: 'Not Installed',
                    count: uninstalledGamesCount,
                  },
                  {
                    id: 'recently_added' as const,
                    label: 'Newly Synced',
                    count: totalGames,
                  },
                  {
                    id: 'favorites' as const,
                    label: 'Favorites',
                    count: state.games.filter((g) => g.isFavorite).length,
                  },
                  { id: 'cloud_gaming' as const, label: 'Cloud Ready', count: cloudGamesCount },
                ].map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => navigateSection(sub.id)}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] transition cursor-pointer ${
                      activeSection === sub.id
                        ? 'bg-[#087BFF]/22 text-sky-200 font-semibold border border-[#38BDF8]/25'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                    }`}
                  >
                    <span>{sub.label}</span>
                    <span className="font-mono text-[10px] opacity-75">{sub.count}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Connected Platforms Section */}
            {!sidebarCompact && (
              <div className="pt-3">
                <div className="rounded-2xl bg-[#09182B]/90 border border-sky-400/15 p-3 space-y-2.5 shadow-inner">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="text-xs font-bold text-slate-200">Connected Platforms</span>
                    <span className="text-[10px] font-mono text-emerald-400">
                      {connectedPlatformsList.length} Active
                    </span>
                  </div>

                  <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-0.5">
                    {connectedPlatformsList.map((plat) => {
                      const isSelected =
                        activeSection === 'platforms' &&
                        selectedPlatformSidebar === plat.platformId;
                      const sharePct = Math.min(
                        100,
                        Math.max(4, Math.round((plat.importedGamesCount / Math.max(1, totalGames)) * 100))
                      );
                      return (
                        <button
                          key={plat.platformId}
                          type="button"
                          onClick={() => {
                            setSelectedPlatformSidebar(plat.platformId);
                            navigateSection('platforms');
                          }}
                          className={`w-full px-2.5 py-2 rounded-xl border text-left transition cursor-pointer space-y-1.5 ${
                            isSelected
                              ? 'bg-[#087BFF]/22 border-[#38BDF8]/55 text-white shadow'
                              : 'bg-[#0D1D31]/70 hover:bg-[#112640] border-white/[0.06] text-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <PlatformBadgeIcon platformId={plat.platformId} size="md" />
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-white truncate">
                                  {plat.platformName}
                                </div>
                                <div className="text-[10px] text-slate-400 truncate">
                                  {plat.importedGamesCount}{' '}
                                  {plat.importedGamesCount === 1 ? 'game' : 'games'}
                                  {plat.installedGamesCount > 0 &&
                                    ` • ${plat.installedGamesCount} ready`}
                                </div>
                              </div>
                            </div>

                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                plat.syncStatus === 'synchronized' || plat.importedGamesCount > 0
                                  ? 'bg-[#10B981] shadow-[0_0_8px_rgba(16,185,129,0.8)]'
                                  : 'bg-amber-400'
                              }`}
                              title={plat.capabilityLabel}
                            />
                          </div>

                          {/* Subtle Storefront Library Share Progress Bar */}
                          <div className="h-1 w-full rounded-full bg-[#050E1A] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#087BFF] to-[#22D3EE]"
                              style={{ width: `${sharePct}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => navigateSection('connected_accounts')}
                    className="w-full py-2 px-3 rounded-xl bg-[#0D1D31] hover:bg-[#152E4D] border border-sky-400/25 text-xs font-semibold text-slate-100 hover:text-white flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Manage Platforms</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Right Side Column: Top Bar + Main Content Area */}
        <div className="flex-1 flex flex-col overflow-hidden min-w-0">
          {/* =====================================================================
              REGION 2: COMPACT TOP COMMAND BAR — NAVIGATION, SEARCH & PALETTE
             ===================================================================== */}
          <header
            data-tauri-drag-region
            className="h-15 px-5 ugl-glass-bar flex items-center justify-between gap-3 shrink-0 z-30"
          >
            {/* Left: History Back/Forward + Search & Command Palette Trigger */}
            <div className="flex items-center gap-2.5 flex-1 max-w-xl">
              {/* History Back / Forward Controls */}
              <div className="hidden sm:inline-flex items-center rounded-xl bg-[#071322] border border-white/10 p-0.5 shrink-0">
                <button
                  type="button"
                  disabled={!canGoBack}
                  onClick={handleNavBack}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer"
                  title="Navigate Back (Alt+Left)"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={!canGoForward}
                  onClick={handleNavForward}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer"
                  title="Navigate Forward (Alt+Right)"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Search Input + Command Palette Button */}
              <div className="flex-1 relative">
                <div className="relative flex items-center">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onFocus={() => setSearchFocused(true)}
                    onBlur={() => setTimeout(() => setSearchFocused(false), 200)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && searchQuery.trim().length > 0) {
                        const q = searchQuery.trim();
                        setRecentSearches((prev) =>
                          [q, ...prev.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(
                            0,
                            5
                          )
                        );
                        if (!isLibrarySection) {
                          navigateSection('all_games');
                        }
                        setSearchFocused(false);
                      }
                    }}
                    placeholder="Filter games, genres, studios (/) or open Command Center..."
                    className="w-full bg-[#09182B] border border-sky-400/20 focus:border-[#087BFF] focus:ring-2 focus:ring-[#087BFF]/25 rounded-full pl-10 pr-28 py-2 text-xs text-white placeholder:text-slate-400 outline-none transition"
                  />
                  {searchQuery ? (
                    <div className="absolute right-2.5 flex items-center gap-1.5">
                      <span className="text-[10px] font-mono text-sky-300 bg-[#087BFF]/20 px-1.5 py-0.5 rounded-full">
                        {filteredAndSortedGames.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="text-slate-400 hover:text-white p-0.5 cursor-pointer"
                        title="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowCommandPalette(true)}
                      className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono font-semibold text-sky-200 bg-[#087BFF]/20 hover:bg-[#087BFF]/35 border border-[#38BDF8]/35 rounded-full absolute right-2 transition cursor-pointer"
                      title="Open Universal Command Palette (Ctrl+K)"
                    >
                      <Command className="w-3 h-3 text-[#38BDF8]" />
                      <span>Ctrl K</span>
                    </button>
                  )}
                </div>

                {/* Live Global Search Results Dropdown when typing on Home or focused */}
                {searchFocused && searchQuery.trim().length > 0 && !isLibrarySection && (
                  <div className="absolute left-0 right-0 top-full mt-2 bg-[#09182B]/98 backdrop-blur-xl border border-sky-400/30 rounded-2xl shadow-2xl p-3 z-50 space-y-2 max-h-[380px] overflow-y-auto">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
                      <span>Matching Titles ({filteredAndSortedGames.length} found)</span>
                      <button
                        type="button"
                        onMouseDown={() => {
                          navigateSection('all_games');
                          setSearchFocused(false);
                        }}
                        className="text-[#38BDF8] hover:underline font-semibold cursor-pointer"
                      >
                        Open in Library →
                      </button>
                    </div>
                    {filteredAndSortedGames.slice(0, 6).map((g) => {
                      const p0 = g.sources[0]?.platformId || 'steam';
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onMouseDown={() => {
                            setSelectedGameId(g.id);
                            setSearchFocused(false);
                          }}
                          className="w-full flex items-center justify-between gap-3 p-2 rounded-xl hover:bg-white/[0.06] text-left transition cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <img
                              src={g.coverImage || buildFallbackCoverSvg(g.title, p0)}
                              alt={g.title}
                              className="w-8 h-10 rounded object-cover shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">{g.title}</div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {g.sources.map((s) => s.platformName).join(' • ')}
                              </div>
                            </div>
                          </div>
                          <span className="text-[10px] text-sky-300 font-semibold shrink-0">
                            Showcase
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Quick Searches Popover when focused and empty */}
                {searchFocused && !searchQuery && recentSearches.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-2 bg-[#09182B]/98 backdrop-blur-xl border border-sky-400/25 rounded-2xl shadow-2xl p-3 z-50">
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1 mb-2">
                      <span>Quick Searches</span>
                      <button
                        type="button"
                        onMouseDown={() => {
                          setSearchFocused(false);
                          setShowCommandPalette(true);
                        }}
                        className="text-sky-300 hover:underline cursor-pointer"
                      >
                        Open Command Palette (Ctrl+K)
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {recentSearches.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onMouseDown={() => {
                            setSearchQuery(term);
                            navigateSection('all_games');
                          }}
                          className="px-2.5 py-1 rounded-full bg-[#050E1A]/80 hover:bg-[#087BFF]/25 text-slate-200 hover:text-white border border-white/10 text-xs transition cursor-pointer"
                        >
                          {term}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Enter PlayStation Mode, Surprise Me, Sync, Trust Badge, Notifications, Theme, Profile & Window Controls */}
            <div className="flex items-center gap-2.5 shrink-0">
              {/* Prominent Enter PlayStation Mode Button */}
              <button
                type="button"
                data-testid="enter-playstation-mode-btn"
                onClick={() => void handleEnterConsoleMode()}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-[#005BB5] via-[#087BFF] to-[#0E94FF] hover:from-[#087BFF] hover:to-[#22D3EE] text-white border border-sky-300/45 shadow-[0_4px_20px_rgba(8,123,255,0.48)] hover:shadow-[0_6px_26px_rgba(34,211,238,0.55)] text-xs font-extrabold tracking-tight transition-all hover:scale-[1.02] cursor-pointer"
                title={`Switch into full-screen PlayStation Mode (${
                  state.settings.consoleMode?.entryShortcut &&
                  state.settings.consoleMode.entryShortcut !== 'none'
                    ? state.settings.consoleMode.entryShortcut
                    : 'Console Experience'
                })`}
              >
                <Gamepad2 className="w-3.5 h-3.5 text-white shrink-0" />
                <span>Enter PlayStation Mode</span>
              </button>

              {/* Surprise Me Random Game Button */}
              <button
                type="button"
                onClick={handleSurpriseMe}
                className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0D1D31] hover:bg-[#152E4D] text-slate-200 hover:text-white border border-purple-400/25 text-xs font-semibold transition cursor-pointer"
                title="Surprise Me — Pick a random game from your archive"
              >
                <Shuffle className="w-3.5 h-3.5 text-purple-300" />
                <span>Surprise Me</span>
              </button>

              {/* Sync Button */}
              {syncingPlatformId ? (
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#087BFF]/20 border border-[#087BFF]/40 text-sky-200 text-xs">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#38BDF8]" />
                  <span className="font-semibold">
                    Syncing {syncingPlatformId === 'all' ? 'All' : syncingPlatformId}...
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelSync}
                    className="ml-1 px-1.5 py-0.5 rounded bg-rose-500/25 hover:bg-rose-500/40 text-rose-200 text-[10px] font-bold cursor-pointer"
                  >
                    Stop
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleSyncAll}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0D1D31] hover:bg-[#152E4D] text-slate-200 hover:text-white border border-sky-400/25 text-xs font-semibold transition cursor-pointer"
                  title="Synchronize all connected gaming accounts"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>Sync</span>
                </button>
              )}

              {/* Library Trust Quick Chip */}
              {truthSummary && (
                <button
                  type="button"
                  onClick={() => navigateSection('truth_center')}
                  className="hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/12 hover:bg-emerald-500/22 border border-emerald-400/30 text-emerald-300 text-xs font-bold transition cursor-pointer"
                  title="Open Library Truth Center"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span className="font-mono">
                    {truthSummary.metrics.overallTrustScorePercent}%
                  </span>
                </button>
              )}

              {/* Notifications Bell */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowNotificationsPopover((prev) => !prev)}
                  className="relative p-2 rounded-full text-slate-300 hover:text-white hover:bg-white/[0.06] transition cursor-pointer"
                  title="Notifications & Library Truth Alerts"
                >
                  <Bell className="w-4 h-4" />
                  {unresolvedReviewCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#087BFF]" />
                  )}
                </button>

                {showNotificationsPopover && (
                  <div className="absolute right-0 top-full mt-2 w-80 bg-[#09182B]/98 backdrop-blur-xl border border-sky-400/25 rounded-2xl shadow-2xl p-3.5 z-50 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <span className="font-bold text-white">Library Notifications</span>
                      <button
                        type="button"
                        onClick={() => setShowNotificationsPopover(false)}
                        className="text-slate-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {unresolvedReviewCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          navigateSection('truth_center');
                          setShowNotificationsPopover(false);
                        }}
                        className="w-full text-left p-2.5 rounded-xl bg-[#087BFF]/15 hover:bg-[#087BFF]/25 border border-[#087BFF]/35 text-slate-200 transition cursor-pointer"
                      >
                        <div className="font-bold text-sky-300">
                          {unresolvedReviewCount} Items Ready for Review
                        </div>
                        <div className="text-[11px] text-slate-300 mt-0.5">
                          Open Library Truth Center to review non-destructive suggestions.
                        </div>
                      </button>
                    )}
                    {state.syncHistory.slice(0, 3).map((s) => (
                      <div
                        key={s.id}
                        className="p-2 rounded-xl bg-[#050E1A]/80 border border-white/[0.06] text-slate-300"
                      >
                        <div className="font-semibold text-white">{s.platformName}</div>
                        <div className="text-[11px] text-slate-400 truncate">{s.message}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Theme Toggle Button */}
              <button
                type="button"
                onClick={async () => {
                  if (!engineRef.current) return;
                  const nextTheme = state.settings.theme === 'light' ? 'dark' : 'light';
                  engineRef.current.updateSettings({ theme: nextTheme });
                  await refreshAndPersist();
                }}
                className="p-2 rounded-full text-slate-300 hover:text-white hover:bg-white/[0.06] transition cursor-pointer"
                title={`Switch to ${state.settings.theme === 'light' ? 'Dark' : 'Light'} Mode`}
              >
                {state.settings.theme === 'light' ? (
                  <Moon className="w-4 h-4" />
                ) : (
                  <Sun className="w-4 h-4" />
                )}
              </button>

              {/* User Profile / Connected Identity Chip */}
              <button
                type="button"
                onClick={() => navigateSection('connected_accounts')}
                className="flex items-center gap-2.5 pl-1.5 pr-3 py-1 rounded-full bg-[#0D1D31] hover:bg-[#152E4D] border border-sky-400/20 transition cursor-pointer"
                title="View Connected Platform Accounts"
              >
                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#087BFF] to-[#22D3EE] flex items-center justify-center text-white font-bold text-xs shadow">
                  <User className="w-3.5 h-3.5" />
                </div>
                <div className="hidden md:block text-left leading-tight">
                  <div className="text-xs font-bold text-white truncate max-w-[110px]">
                    {state.settings.privacyHideAccountIds ? 'Commander' : primaryAccountPersona}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {connectedPlatformsList.length} Platforms
                  </div>
                </div>
              </button>

              {/* Native Window Controls */}
              <div className="hidden sm:flex items-center gap-1 pl-2 border-l border-white/10 text-slate-400">
                <button
                  type="button"
                  onClick={() => handleWindowControl('minimize')}
                  className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition cursor-pointer"
                  title="Minimize window"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleWindowControl('maximize')}
                  className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition cursor-pointer"
                  title="Maximize / Restore window"
                >
                  <Square className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleWindowControl('close')}
                  className="p-1.5 rounded-lg hover:bg-rose-500/80 hover:text-white transition cursor-pointer"
                  title="Close window"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </header>

          {/* =====================================================================
              REGION 3: MAIN CENTRAL WORKSPACE
             ===================================================================== */}
          <main className="flex-1 flex flex-col overflow-hidden">
            {activeSection === 'localization_studio' ? (
              <LocalizationStudioView
                games={state.games}
                onOpenExternal={async (url) => {
                  const res = await openExternalUrlOrFolder(url);
                  showToast(res.ok ? 'info' : 'error', res.message);
                }}
                onShowToast={showToast}
              />
            ) : activeSection === 'home' && truthSummary ? (
              <div className="flex-1 overflow-y-auto">
                <HomeCommandCenterView
                  games={state.games}
                  collections={state.collections}
                  truthSummary={truthSummary}
                  syncHistory={state.syncHistory}
                  auditTrail={state.auditTrail || []}
                  filesystemChecks={Object.values(state.filesystemChecks || {})}
                  activeSpotlightGame={activeSpotlightGame}
                  spotlightCandidates={spotlightCandidates}
                  spotlightIndex={spotlightIndex}
                  pinnedSpotlightGameId={pinnedSpotlightGameId}
                  offlineMode={Boolean(state.settings.offlineMode)}
                  isModalOpen={Boolean(
                    selectedGameId || showNewCollectionModal || showCommandPalette
                  )}
                  onSelectCandidateIndex={(idx) => {
                    setPinnedSpotlightGameId(null);
                    setSpotlightIndex(idx);
                  }}
                  onPrevCandidate={() => {
                    setPinnedSpotlightGameId(null);
                    setSpotlightIndex(
                      (prev) =>
                        (prev - 1 + spotlightCandidates.length) %
                        Math.max(1, spotlightCandidates.length)
                    );
                  }}
                  onNextCandidate={() => {
                    setPinnedSpotlightGameId(null);
                    setSpotlightIndex(
                      (prev) => (prev + 1) % Math.max(1, spotlightCandidates.length)
                    );
                  }}
                  onTogglePin={(gameId) => {
                    setPinnedSpotlightGameId((prev) => (prev === gameId ? null : gameId));
                  }}
                  onToggleFavorite={async (gameId) => {
                    if (!engineRef.current) return;
                    const target = state.games.find((g) => g.id === gameId);
                    if (!target) return;
                    engineRef.current.updateBacklogAndOrganization(gameId, {
                      isFavorite: !target.isFavorite,
                    });
                    await refreshAndPersist();
                  }}
                  onInspectGame={(gameId) => setSelectedGameId(gameId)}
                  onLaunchSource={handleLaunchSource}
                  onOpenExternal={async (url) => {
                    const res = await openExternalUrlOrFolder(url);
                    showToast(res.ok ? 'info' : 'error', res.message);
                  }}
                  onNavigateLibrary={(opts) => {
                    if (opts?.platformId) {
                      setSelectedPlatformSidebar(opts.platformId);
                      navigateSection('platforms');
                    } else if (opts?.genre) {
                      setSelectedGenreSidebar(opts.genre);
                      navigateSection('genres');
                    } else if (opts?.collectionId) {
                      setSelectedCollectionId(opts.collectionId);
                      navigateSection('collections');
                    } else {
                      navigateSection(opts?.section || 'all_games');
                    }
                  }}
                  onOpenTruthCenter={() => navigateSection('truth_center')}
                  onOpenPlayDirectorView={() => navigateSection('backlog')}
                  onCreateCollectionModal={() => setShowNewCollectionModal(true)}
                />
              </div>
            ) : isLibrarySection ? (
              <div className="flex-1 overflow-y-auto">
                {/* Netflix-Inspired Cinematic Featured Game Hero Stage (5s Artwork -> Autoplaying Official Trailer) */}
                {showSpotlight && !searchQuery.trim() && activeSpotlightGame && (
                  <CinematicHeroStage
                  game={activeSpotlightGame}
                  candidates={spotlightCandidates}
                  activeIndex={
                    pinnedSpotlightGameId
                      ? Math.max(
                          0,
                          spotlightCandidates.findIndex((c) => c.id === pinnedSpotlightGameId)
                        )
                      : spotlightIndex
                  }
                  isPinned={pinnedSpotlightGameId === activeSpotlightGame.id}
                  isHeroVisible={
                    Boolean(
                      showSpotlight &&
                        !searchQuery.trim() &&
                        isLibrarySection &&
                        !selectedGameId &&
                        !showNewCollectionModal
                    )
                  }
                  offlineMode={Boolean(state.settings.offlineMode)}
                  onSelectCandidateIndex={(idx) => {
                    setPinnedSpotlightGameId(null);
                    setSpotlightIndex(idx);
                  }}
                  onPrevCandidate={() => {
                    setPinnedSpotlightGameId(null);
                    setSpotlightIndex(
                      (prev) =>
                        (prev - 1 + spotlightCandidates.length) %
                        Math.max(1, spotlightCandidates.length)
                    );
                  }}
                  onNextCandidate={() => {
                    setPinnedSpotlightGameId(null);
                    setSpotlightIndex(
                      (prev) => (prev + 1) % Math.max(1, spotlightCandidates.length)
                    );
                  }}
                  onTogglePin={(gameId) => {
                    setPinnedSpotlightGameId((prev) => (prev === gameId ? null : gameId));
                  }}
                  onToggleFavorite={async (gameId) => {
                    if (!engineRef.current) return;
                    const target = state.games.find((g) => g.id === gameId);
                    if (!target) return;
                    engineRef.current.updateBacklogAndOrganization(gameId, {
                      isFavorite: !target.isFavorite,
                    });
                    await refreshAndPersist();
                  }}
                  onInspectGame={(gameId) => setSelectedGameId(gameId)}
                  onLaunchSource={handleLaunchSource}
                  onOpenExternal={async (url) => {
                    const res = await openExternalUrlOrFolder(url);
                    showToast(res.ok ? 'info' : 'error', res.message);
                  }}
                  onHideSpotlight={() => setShowSpotlight(false)}
                />
              )}

              {/* Contextual Library Header, Quick-Filter Chips, A-Z Scrubber & Toolbar */}
              <div className="sticky top-0 z-10 px-6 py-4 bg-[#071322]/92 backdrop-blur-xl border-b border-sky-400/15 space-y-3 shadow-[0_12px_30px_-10px_rgba(2,8,18,0.8)]">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-widest text-[#38BDF8]">
                      {headerMeta.eyebrow}
                    </div>
                    <div className="flex items-center gap-2.5 mt-0.5">
                      <h2 className="text-xl font-extrabold text-white tracking-tight">
                        {headerMeta.title}
                      </h2>
                      <span className="px-2.5 py-0.5 text-xs font-mono font-bold rounded-full bg-[#087BFF]/20 text-sky-200 border border-[#38BDF8]/30">
                        {filteredAndSortedGames.length}
                      </span>
                      {!showSpotlight && !searchQuery.trim() && (
                        <button
                          type="button"
                          onClick={() => setShowSpotlight(true)}
                          className="text-[11px] font-semibold text-sky-300 hover:text-white px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/10 transition cursor-pointer"
                        >
                          Show Hero Stage
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">{headerMeta.subtitle}</p>
                  </div>

                  {/* Right Toolbar: Filter Drawer Toggle, Sort Menu, 4-Mode View Switcher */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setShowFiltersBar(!showFiltersBar)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        showFiltersBar || hasActiveFilters
                          ? 'bg-[#087BFF]/25 text-white border-[#38BDF8]/50 shadow'
                          : 'bg-[#09182B] text-slate-200 border-white/10 hover:border-sky-400/35'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>Filter Engine</span>
                      {hasActiveFilters && (
                        <span className="w-2 h-2 rounded-full bg-[#22D3EE]" />
                      )}
                    </button>

                    <select
                      value={sortBy}
                      onChange={(e) =>
                        setSortBy(e.target.value as AppSettings['defaultSortBy'])
                      }
                      className="bg-[#09182B] border border-white/10 hover:border-sky-400/35 rounded-xl px-3 py-1.5 text-xs font-medium text-slate-100 outline-none cursor-pointer"
                    >
                      <option value="title_asc">Sort: Alphabetical (A–Z)</option>
                      <option value="playtime_desc">Sort: Most Playtime</option>
                      <option value="recently_played">Sort: Recently Played</option>
                      <option value="recently_added">Sort: Recently Synced</option>
                      <option value="release_date_desc">Sort: Release Year</option>
                      <option value="platform">Sort: Storefront</option>
                      <option value="installation_status">Sort: Installed First</option>
                    </select>

                    {/* 4-Mode View Switcher */}
                    <div className="inline-flex rounded-xl bg-[#050E1A] p-0.5 border border-white/10">
                      <button
                        onClick={() => setLayoutMode('grid_large')}
                        className={`p-1.5 rounded-lg transition cursor-pointer ${
                          layoutMode === 'grid_large'
                            ? 'bg-[#087BFF] text-white shadow'
                            : 'text-slate-400 hover:text-white'
                        }`}
                        title="Poster Case Showcase Grid (2:3)"
                      >
                        <LayoutGrid className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setLayoutMode('grid_widescreen')}
                        className={`p-1.5 rounded-lg transition cursor-pointer ${
                          layoutMode === 'grid_widescreen'
                            ? 'bg-[#087BFF] text-white shadow'
                            : 'text-slate-400 hover:text-white'
                        }`}
                        title="Widescreen Cinema Capsule Grid (16:9)"
                      >
                        <Film className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setLayoutMode('grid_compact')}
                        className={`p-1.5 rounded-lg transition cursor-pointer ${
                          layoutMode === 'grid_compact'
                            ? 'bg-[#087BFF] text-white shadow'
                            : 'text-slate-400 hover:text-white'
                        }`}
                        title="High-Density Compact Shelf"
                      >
                        <Grid className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setLayoutMode('list_detailed')}
                        className={`p-1.5 rounded-lg transition cursor-pointer ${
                          layoutMode === 'list_detailed'
                            ? 'bg-[#087BFF] text-white shadow'
                            : 'text-slate-400 hover:text-white'
                        }`}
                        title="Sortable Telemetry Table"
                      >
                        <List className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* One-Click Smart Filter Preset Chips */}
                <div className="flex items-center justify-between gap-2 pt-0.5 overflow-x-auto">
                  <div className="flex items-center gap-1.5">
                    {[
                      {
                        label: 'All Titles',
                        active:
                          ownershipFilter === 'all' &&
                          installationFilter === 'all' &&
                          cloudFilter === 'all' &&
                          selectedPlatforms.length === 0,
                        onClick: () => {
                          setOwnershipFilter('all');
                          setInstallationFilter('all');
                          setCloudFilter('all');
                          setSelectedPlatforms([]);
                        },
                      },
                      {
                        label: `Ready on Disk (${installedGamesCount})`,
                        active: installationFilter === 'installed',
                        onClick: () =>
                          setInstallationFilter(
                            installationFilter === 'installed' ? 'all' : 'installed'
                          ),
                      },
                      {
                        label: `Owned Uninstalled (${uninstalledGamesCount})`,
                        active: installationFilter === 'not_installed',
                        onClick: () =>
                          setInstallationFilter(
                            installationFilter === 'not_installed' ? 'all' : 'not_installed'
                          ),
                      },
                      {
                        label: `Multi-Store (${multiCopyGamesCount})`,
                        active: ownershipFilter === 'multi_platform',
                        onClick: () =>
                          setOwnershipFilter(
                            ownershipFilter === 'multi_platform' ? 'all' : 'multi_platform'
                          ),
                      },
                      {
                        label: `Cloud Ready (${cloudGamesCount})`,
                        active: cloudFilter === 'any_cloud',
                        onClick: () =>
                          setCloudFilter(cloudFilter === 'any_cloud' ? 'all' : 'any_cloud'),
                      },
                      {
                        label: 'Claimed Freebies',
                        active: ownershipFilter === 'free_claimed',
                        onClick: () =>
                          setOwnershipFilter(
                            ownershipFilter === 'free_claimed' ? 'all' : 'free_claimed'
                          ),
                      },
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        onClick={chip.onClick}
                        className={`px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap border transition cursor-pointer ${
                          chip.active
                            ? 'bg-[#087BFF] text-white border-sky-300/60 shadow-[0_2px_12px_rgba(8,123,255,0.4)]'
                            : 'bg-[#09182B] text-slate-300 border-white/10 hover:text-white hover:border-sky-400/35'
                        }`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>

                  {hasActiveFilters && (
                    <button
                      onClick={clearAllFilters}
                      className="text-[11px] font-semibold text-[#38BDF8] hover:text-white whitespace-nowrap cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  )}
                </div>

                {/* Interactive A-Z Alphabet Quick-Scrubber Bar (shown when sorted A-Z and > 20 titles) */}
                {sortBy === 'title_asc' && filteredAndSortedGames.length > 20 && (
                  <div className="hidden md:flex items-center justify-between gap-0.5 px-2 py-1 rounded-xl bg-[#050E1A]/85 border border-white/[0.07]">
                    {alphabetBuckets.map((letter) => {
                      const exists = availableInitials.has(letter);
                      return (
                        <button
                          key={letter}
                          type="button"
                          disabled={!exists}
                          onClick={() => scrollToLetter(letter)}
                          className={`flex-1 py-0.5 rounded text-[10px] font-mono font-bold transition ${
                            exists
                              ? 'text-slate-200 hover:bg-[#087BFF] hover:text-white cursor-pointer'
                              : 'text-slate-600/50 cursor-default'
                          }`}
                          title={exists ? `Jump to '${letter}'` : `No titles starting with '${letter}'`}
                        >
                          {letter}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Expandable Engineered Filter Drawer */}
                {showFiltersBar && (
                  <div className="p-4 rounded-2xl bg-[#09182B]/98 border border-sky-400/25 space-y-3.5 text-xs shadow-2xl">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                          Ownership &amp; Entitlement
                        </label>
                        <select
                          value={ownershipFilter}
                          onChange={(e) => setOwnershipFilter(e.target.value as any)}
                          className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
                        >
                          <option value="all">All Ownership Types</option>
                          <option value="owned">Permanently Purchased</option>
                          <option value="free_claimed">Claimed Promotions (Prime / Epic)</option>
                          <option value="subscription">Subscription Catalog</option>
                          <option value="demo">Demos &amp; Test Servers</option>
                          <option value="unknown">Unverified Local Folder</option>
                          <option value="multi_platform">Multi-Store Ownership (2+ Stores)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                          Installation State
                        </label>
                        <select
                          value={installationFilter}
                          onChange={(e) => setInstallationFilter(e.target.value as any)}
                          className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
                        >
                          <option value="all">All Installation States</option>
                          <option value="not_installed">Not Installed (Account Library)</option>
                          <option value="installed">Installed on Disk</option>
                          <option value="partially_installed">Partially Installed</option>
                          <option value="unknown">Status Unknown</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                          Cloud Streaming Service
                        </label>
                        <select
                          value={cloudFilter}
                          onChange={(e) => setCloudFilter(e.target.value as any)}
                          className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
                        >
                          <option value="all">Any Cloud Availability</option>
                          <option value="any_cloud">Cloud Compatible (Any Service)</option>
                          <option value="amazon_luna">Amazon Luna</option>
                          <option value="geforce_now">NVIDIA GeForce NOW</option>
                          <option value="xbox_cloud">Xbox Cloud Gaming</option>
                          <option value="boosteroid">Boosteroid</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                          Genre Classification
                        </label>
                        <select
                          value={genreFilter}
                          onChange={(e) => setGenreFilter(e.target.value)}
                          className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
                        >
                          <option value="all">All Genres</option>
                          {allGenres.map(({ name, count }) => (
                            <option key={name} value={name}>
                              {name} ({count})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Storefront Multi-Select Pills with Real SVG Brand Logos */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
                          Storefronts:
                        </span>
                        {(
                          [
                            'epic',
                            'steam',
                            'gog',
                            'amazon',
                            'ubisoft',
                            'ea',
                            'xbox',
                            'custom',
                          ] as PlatformId[]
                        ).map((pid) => {
                          const active = selectedPlatforms.includes(pid);
                          return (
                            <button
                              key={pid}
                              onClick={() => togglePlatformFilter(pid)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                                active
                                  ? 'bg-[#087BFF] text-white border-sky-300/60 shadow'
                                  : 'bg-[#050E1A] text-slate-300 border-white/10 hover:text-white hover:border-sky-400/35'
                              }`}
                            >
                              <PlatformIcon platformId={pid} size="xs" />
                              <span>{PLATFORM_COLORS[pid]?.short || pid.toUpperCase()}</span>
                            </button>
                          );
                        })}
                      </div>

                      <button
                        onClick={clearAllFilters}
                        className="text-xs text-[#38BDF8] hover:text-white font-semibold cursor-pointer"
                      >
                        Clear All Conditions
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Games Collection Area */}
              <div className="p-6">
                {filteredAndSortedGames.length === 0 ? (
                  <div className="ugl-surface-elevated rounded-2xl p-12 text-center max-w-lg mx-auto my-6">
                    <div className="w-12 h-12 rounded-2xl bg-[#087BFF]/15 border border-sky-400/25 flex items-center justify-center mx-auto mb-3">
                      <Gamepad2 className="w-6 h-6 text-[#38BDF8]" />
                    </div>
                    <h3 className="text-base font-bold text-white">
                      No Matching Titles in Current View
                    </h3>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      No games matched your current filter combination or search query. Reset your
                      filters or switch to All Games to browse your full archive.
                    </p>
                    <div className="flex items-center justify-center gap-2 mt-4">
                      <button
                        onClick={clearAllFilters}
                        className="px-4 py-2 rounded-xl ugl-btn-primary text-white text-xs font-bold cursor-pointer"
                      >
                        Reset Search &amp; Filters
                      </button>
                      {activeSection !== 'all_games' && (
                        <button
                          onClick={() => navigateSection('all_games')}
                          className="px-4 py-2 rounded-xl ugl-btn-ghost text-slate-200 text-xs font-semibold cursor-pointer"
                        >
                          View All {totalGames} Games
                        </button>
                      )}
                    </div>
                  </div>
                ) : layoutMode === 'list_detailed' ? (
                  /* View Mode 4: Interactive Sortable Telemetry Table */
                  <div className="ugl-surface-elevated rounded-2xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#050E1A]/90 text-slate-300 border-b border-sky-400/15 uppercase tracking-wider text-[10px] font-bold">
                            <th
                              onClick={() => setSortBy('title_asc')}
                              className="py-3.5 px-4 cursor-pointer hover:text-white transition"
                            >
                              Game Title {sortBy === 'title_asc' && '↑'}
                            </th>
                            <th
                              onClick={() => setSortBy('platform')}
                              className="py-3.5 px-4 cursor-pointer hover:text-white transition"
                            >
                              Storefronts {sortBy === 'platform' && '↑'}
                            </th>
                            <th className="py-3.5 px-4">Ownership</th>
                            <th
                              onClick={() => setSortBy('installation_status')}
                              className="py-3.5 px-4 cursor-pointer hover:text-white transition"
                            >
                              Installation {sortBy === 'installation_status' && '↓'}
                            </th>
                            <th className="py-3.5 px-4">Cloud Ready</th>
                            <th
                              onClick={() => setSortBy('playtime_desc')}
                              className="py-3.5 px-4 cursor-pointer hover:text-white transition"
                            >
                              Playtime {sortBy === 'playtime_desc' && '↓'}
                            </th>
                            <th className="py-3.5 px-4 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {filteredAndSortedGames.slice(0, visibleLimit).map((game) => {
                            const p0 = game.sources[0]?.platformId || 'steam';
                            const fallback = buildFallbackCoverSvg(game.title, p0);
                            const isInstalled = game.installationStatus === 'installed';
                            return (
                              <tr
                                key={game.id}
                                id={`ugl-card-${game.id}`}
                                onClick={() => setSelectedGameId(game.id)}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  setContextMenu({
                                    x: Math.min(e.clientX, window.innerWidth - 250),
                                    y: Math.min(e.clientY, window.innerHeight - 310),
                                    game,
                                  });
                                }}
                                className="hover:bg-[#087BFF]/[0.08] cursor-pointer transition"
                              >
                                <td className="py-2.5 px-4">
                                  <div className="flex items-center gap-3">
                                    <img
                                      src={game.coverImage || fallback}
                                      alt={game.title}
                                      loading="lazy"
                                      onError={(e) => {
                                        (e.currentTarget as HTMLImageElement).src = fallback;
                                      }}
                                      className="w-8 h-12 rounded-md object-cover shrink-0 bg-[#050E1A] ring-1 ring-white/15"
                                    />
                                    <div>
                                      <div className="font-bold text-white flex items-center gap-1.5">
                                        {game.title}
                                        {game.isFavorite && (
                                          <Heart className="w-3 h-3 fill-rose-400 text-rose-400" />
                                        )}
                                        {game.personalRating && (
                                          <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-300 font-mono">
                                            <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                            {game.personalRating}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[11px] text-slate-400">
                                        {game.developer || game.sources[0]?.platformName}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-2.5 px-4">
                                  <div className="flex flex-wrap gap-1">
                                    {game.sources.map((s) => (
                                      <PlatformPill key={s.sourceId} platformId={s.platformId} />
                                    ))}
                                  </div>
                                </td>
                                <td className="py-2.5 px-4">
                                  <OwnershipBadge status={game.ownershipStatus} compact />
                                </td>
                                <td className="py-2.5 px-4">
                                  <InstallationBadge status={game.installationStatus} compact />
                                </td>
                                <td className="py-2.5 px-4">
                                  <div className="flex flex-wrap gap-1">
                                    {game.cloudAvailability.map((c) => (
                                      <CloudBadge
                                        key={c.serviceId}
                                        serviceId={c.serviceId}
                                        status={c.status}
                                        compact
                                      />
                                    ))}
                                  </div>
                                </td>
                                <td className="py-2.5 px-4 text-slate-200 font-mono">
                                  {game.playtimeMinutes > 0
                                    ? `${(game.playtimeMinutes / 60).toFixed(1)}h`
                                    : '—'}
                                </td>
                                <td
                                  className="py-2.5 px-4 text-right"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {isInstalled ? (
                                    <button
                                      onClick={() => {
                                        const instSrc =
                                          game.sources.find(
                                            (s) => s.installationStatus === 'installed'
                                          ) || game.sources[0];
                                        handleLaunchSource(instSrc);
                                      }}
                                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold cursor-pointer"
                                    >
                                      <Play className="w-3 h-3 fill-slate-950" />
                                      Play
                                    </button>
                                  ) : (
                                    <button
                                      onClick={() => setSelectedGameId(game.id)}
                                      className="px-3 py-1 rounded-lg bg-[#087BFF]/20 hover:bg-[#087BFF]/35 text-sky-200 border border-sky-400/30 text-[11px] font-semibold cursor-pointer"
                                    >
                                      Showcase
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : layoutMode === 'grid_widescreen' ? (
                  /* View Mode 2: Widescreen Cinema Capsule Grid (16:9) */
                  <div className={`grid ${gridColsClass}`}>
                    {filteredAndSortedGames.slice(0, visibleLimit).map((game) => {
                      const primaryPlatform = game.sources[0]?.platformId || 'steam';
                      const fallback = buildFallbackCoverSvg(game.title, primaryPlatform);
                      const wideArt =
                        game.backgroundImage ||
                        game.trailer?.heroBackgroundUrl ||
                        game.coverImage ||
                        fallback;
                      const isInstalled = game.installationStatus === 'installed';

                      return (
                        <div
                          key={game.id}
                          id={`ugl-card-${game.id}`}
                          tabIndex={0}
                          onClick={() => setSelectedGameId(game.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedGameId(game.id);
                            }
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setContextMenu({
                              x: Math.min(e.clientX, window.innerWidth - 250),
                              y: Math.min(e.clientY, window.innerHeight - 310),
                              game,
                            });
                          }}
                          className="ugl-card-case group relative rounded-2xl overflow-hidden flex flex-col cursor-pointer"
                        >
                          <div className="relative aspect-[16/9] w-full bg-[#050E1A] overflow-hidden">
                            <img
                              src={wideArt}
                              alt={game.title}
                              loading="lazy"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).src =
                                  game.coverImage || fallback;
                              }}
                              className="w-full h-full object-cover group-hover:scale-[1.05] transition-transform duration-300 ease-out"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-[#081526] via-[#081526]/30 to-black/30" />

                            <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                              {game.sources.slice(0, 3).map((s) => (
                                <span
                                  key={s.sourceId}
                                  className="p-1.5 rounded-lg bg-[#050E1A]/85 backdrop-blur-md border border-white/15"
                                >
                                  <PlatformIcon platformId={s.platformId} size="xs" />
                                </span>
                              ))}
                              <InstallationBadge status={game.installationStatus} compact />
                            </div>

                            <button
                              onClick={async (e) => {
                                e.stopPropagation();
                                if (!engineRef.current) return;
                                engineRef.current.updateBacklogAndOrganization(game.id, {
                                  isFavorite: !game.isFavorite,
                                });
                                await refreshAndPersist();
                              }}
                              className={`absolute top-2.5 right-2.5 p-1.5 rounded-full backdrop-blur-md transition cursor-pointer ${
                                game.isFavorite
                                  ? 'bg-rose-500/25 text-rose-400 border border-rose-400/40'
                                  : 'bg-[#050E1A]/60 text-slate-300 opacity-0 group-hover:opacity-100 hover:text-rose-300 border border-white/15'
                              }`}
                            >
                              <Heart
                                className={`w-3.5 h-3.5 ${
                                  game.isFavorite ? 'fill-rose-400 text-rose-400' : ''
                                }`}
                              />
                            </button>

                            <div className="absolute inset-x-3 bottom-2.5 flex items-end justify-between gap-2">
                              <div className="min-w-0">
                                <h3 className="text-sm font-extrabold text-white truncate drop-shadow group-hover:text-sky-200 transition">
                                  {game.title}
                                </h3>
                                <p className="text-[11px] text-slate-300 truncate">
                                  {game.developer || game.sources[0]?.platformName}
                                  {game.genres.length > 0 &&
                                    ` • ${game.genres.slice(0, 2).join(', ')}`}
                                </p>
                              </div>

                              {isInstalled ? (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const instSrc =
                                      game.sources.find(
                                        (s) => s.installationStatus === 'installed'
                                      ) || game.sources[0];
                                    handleLaunchSource(instSrc);
                                  }}
                                  className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold shadow-lg cursor-pointer"
                                >
                                  <Play className="w-3 h-3 fill-slate-950" />
                                  Play
                                </button>
                              ) : (
                                <span className="shrink-0 text-[10px] font-mono text-slate-300 bg-[#050E1A]/80 px-2 py-1 rounded-lg border border-white/10">
                                  {game.playtimeMinutes > 0
                                    ? `${(game.playtimeMinutes / 60).toFixed(1)}h`
                                    : 'Owned'}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  /* View Mode 1 & 3: Museum-Grade Poster Case Grid & Compact Shelf */
                  <div className={`grid ${gridColsClass}`}>
                    {filteredAndSortedGames.slice(0, visibleLimit).map((game) => {
                      const primaryPlatform = game.sources[0]?.platformId || 'steam';
                      const fallback = buildFallbackCoverSvg(game.title, primaryPlatform);
                      const isInstalled = game.installationStatus === 'installed';
                      const isCompact = layoutMode === 'grid_compact';

                      return (
                        <div
                          key={game.id}
                          id={`ugl-card-${game.id}`}
                          tabIndex={0}
                          onClick={() => setSelectedGameId(game.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedGameId(game.id);
                            }
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setContextMenu({
                              x: Math.min(e.clientX, window.innerWidth - 250),
                              y: Math.min(e.clientY, window.innerHeight - 310),
                              game,
                            });
                          }}
                          className="ugl-card-case group relative rounded-2xl overflow-hidden flex flex-col cursor-pointer"
                        >
                          {/* 2:3 Vertical Artwork Container */}
                          <div className="relative aspect-[2/3] w-full bg-[#050E1A] overflow-hidden">
                            <img
                              src={game.coverImage || fallback}
                              alt={game.title}
                              loading="lazy"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).src = fallback;
                              }}
                              className="w-full h-full object-cover group-hover:scale-[1.05] transition-transform duration-300 ease-out"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-[#081526] via-transparent to-black/35 opacity-85" />

                            {/* Top Left: Storefront Pills */}
                            <div className="absolute top-2 left-2 right-8 flex flex-wrap gap-1">
                              {game.sources.slice(0, 2).map((s) => (
                                <PlatformPill
                                  key={s.sourceId}
                                  platformId={s.platformId}
                                  showDot={!isCompact}
                                />
                              ))}
                              {game.sources.length > 2 && (
                                <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-[#050E1A]/85 text-white border border-white/15">
                                  +{game.sources.length - 2}
                                </span>
                              )}
                            </div>

                            {/* Top Right: Favorite Heart */}
                            <button
                              onClick={async (e) => {
                                e.stopPropagation();
                                if (!engineRef.current) return;
                                engineRef.current.updateBacklogAndOrganization(game.id, {
                                  isFavorite: !game.isFavorite,
                                });
                                await refreshAndPersist();
                              }}
                              className={`absolute top-2 right-2 p-1.5 rounded-full backdrop-blur-md transition cursor-pointer ${
                                game.isFavorite
                                  ? 'bg-rose-500/25 text-rose-400 border border-rose-400/35'
                                  : 'bg-[#050E1A]/60 text-slate-300 opacity-0 group-hover:opacity-100 hover:text-rose-300 border border-white/15'
                              }`}
                              title="Toggle favorite"
                            >
                              <Heart
                                className={`w-3.5 h-3.5 ${
                                  game.isFavorite ? 'fill-rose-400 text-rose-400' : ''
                                }`}
                              />
                            </button>

                            {/* Default Bottom Status Strip inside Cover */}
                            <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-1 group-hover:opacity-0 transition-opacity duration-150">
                              <InstallationBadge status={game.installationStatus} compact />
                              {game.personalRating ? (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#050E1A]/85 border border-amber-400/35 text-[10px] font-bold text-amber-300">
                                  <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                  {game.personalRating}
                                </span>
                              ) : (
                                game.cloudAvailability.length > 0 && (
                                  <CloudBadge
                                    serviceId={game.cloudAvailability[0].serviceId}
                                    status={game.cloudAvailability[0].status}
                                    compact
                                  />
                                )
                              )}
                            </div>

                            {/* Deliberate Hover Quick-Action Dock */}
                            <div className="absolute inset-x-2 bottom-2 opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all duration-150 flex items-center gap-1.5">
                              {isInstalled ? (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const instSrc =
                                      game.sources.find(
                                        (s) => s.installationStatus === 'installed'
                                      ) || game.sources[0];
                                    handleLaunchSource(instSrc);
                                  }}
                                  className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold shadow-lg transition cursor-pointer"
                                >
                                  <Play className="w-3 h-3 fill-slate-950" />
                                  Play
                                </button>
                              ) : (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedGameId(game.id);
                                  }}
                                  className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl ugl-btn-primary text-white text-[11px] font-bold transition cursor-pointer"
                                >
                                  <Eye className="w-3 h-3" />
                                  Showcase
                                </button>
                              )}

                              <button
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  if (!engineRef.current) return;
                                  const nextStatus: BacklogStatus =
                                    game.backlogStatus === 'none'
                                      ? 'want_to_play'
                                      : game.backlogStatus === 'want_to_play'
                                        ? 'playing'
                                        : 'none';
                                  engineRef.current.updateBacklogAndOrganization(game.id, {
                                    backlogStatus: nextStatus,
                                  });
                                  await refreshAndPersist();
                                  showToast(
                                    'info',
                                    nextStatus === 'none'
                                      ? `Removed "${game.title}" from active planner.`
                                      : `Set "${game.title}" to ${nextStatus.replace(/_/g, ' ')}.`
                                  );
                                }}
                                className={`p-1.5 rounded-xl backdrop-blur-md border transition cursor-pointer ${
                                  game.backlogStatus !== 'none'
                                    ? 'bg-amber-500/30 text-amber-200 border-amber-400/45'
                                    : 'bg-[#050E1A]/85 text-slate-300 border-white/15 hover:text-white'
                                }`}
                                title={
                                  game.backlogStatus !== 'none'
                                    ? `Planner: ${game.backlogStatus}`
                                    : 'Quick-add to Backlog Planner'
                                }
                              >
                                <ListTodo className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Card Footer Metadata */}
                          <div
                            className={`${
                              isCompact ? 'p-2' : 'p-3'
                            } flex-1 flex flex-col justify-between bg-[#091729]`}
                          >
                            <div>
                              <h3
                                className="text-xs font-bold text-slate-100 group-hover:text-sky-200 line-clamp-1 transition-colors"
                                title={game.title}
                              >
                                {game.title}
                              </h3>
                              {!isCompact && (
                                <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                  {game.developer || game.sources[0]?.platformName}
                                </p>
                              )}
                            </div>

                            {!isCompact && (
                              <div className="flex items-center justify-between gap-1 mt-2.5 pt-2 border-t border-white/[0.06]">
                                <OwnershipBadge status={game.ownershipStatus} compact />
                                {game.playtimeMinutes > 0 ? (
                                  <span className="text-[10px] font-mono text-sky-200 font-semibold">
                                    {(game.playtimeMinutes / 60).toFixed(1)}h
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-slate-500">Unplayed</span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Windowed Pagination Button */}
                {filteredAndSortedGames.length > visibleLimit && (
                  <div className="mt-8 text-center">
                    <button
                      onClick={() => setVisibleLimit((prev) => prev + 150)}
                      className="px-6 py-2.5 rounded-xl bg-[#09182B] hover:bg-[#112642] text-sky-200 border border-sky-400/25 text-xs font-bold transition cursor-pointer"
                    >
                      Load More Titles ({visibleLimit} of {filteredAndSortedGames.length} shown)
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Non-Grid Sections: Truth Center, Connected Accounts, Backlog, Diagnostics, Settings */
            <div className="flex-1 overflow-y-auto p-6">
              {activeSection === 'truth_center' && truthSummary && (
                <LibraryTruthCenterView
                  truthSummary={truthSummary}
                  games={state.games}
                  platforms={state.platforms}
                  syncHistory={state.syncHistory}
                  auditTrail={state.auditTrail || []}
                  filesystemChecks={Object.values(state.filesystemChecks || {})}
                  isCheckingFilesystem={isCheckingFilesystem}
                  onRecheckFilesystem={handleRecheckFilesystem}
                  onResolveReviewItem={async (item, decision, notes) => {
                    if (!engineRef.current) return;
                    const res = engineRef.current.resolveReviewQueueItem(item, decision, notes);
                    await refreshAndPersist();
                    showToast('success', res.auditEntry.summary);
                  }}
                  onUndoMerge={async (auditEntryId) => {
                    if (!engineRef.current) return;
                    const res = engineRef.current.undoMergeFromAudit(auditEntryId);
                    await refreshAndPersist();
                    showToast(
                      'success',
                      `Restored "${res.restoredPrimary.title}" and "${res.restoredSecondary.title}".`
                    );
                  }}
                  onInspectGame={(gameId) => setSelectedGameId(gameId)}
                />
              )}

              {activeSection === 'connected_accounts' && (
                <ConnectedPlatformsView
                  platforms={state.platforms}
                  settings={state.settings}
                  syncingPlatformId={syncingPlatformId}
                  onSyncPlatform={handleSyncPlatform}
                  onSyncAll={handleSyncAll}
                  onConnectAccount={async (pid, creds) => {
                    if (!engineRef.current) return;
                    await engineRef.current.connectAccount(pid, creds);
                    await saveCredentialsSecurely(pid, creds);
                    await handleSyncPlatform(pid);
                  }}
                  onDisconnectAccount={async (pid, removeGames) => {
                    if (!engineRef.current) return;
                    const res = engineRef.current.disconnectAccount(pid, {
                      removeImportedGames: removeGames,
                    });
                    await deleteCredentialsSecurely(pid);
                    await refreshAndPersist();
                    showToast(
                      'info',
                      `Disconnected ${pid.toUpperCase()}. ${
                        removeGames
                          ? `Removed ${res.removedGamesCount} imported games.`
                          : 'Retained cached library.'
                      }`
                    );
                  }}
                  onImportManualRecords={async (records) => {
                    if (!engineRef.current) return;
                    const res = engineRef.current.importManualRecords(records);
                    await refreshAndPersist();
                    showToast('success', `Imported ${res.importedCount} game record(s).`);
                  }}
                  onOpenExternal={(url) => openExternalUrlOrFolder(url)}
                />
              )}

              {activeSection === 'backlog' && (
                <BacklogPlannerView
                  games={state.games}
                  onSelectGame={(g) => setSelectedGameId(g.id)}
                  onUpdateBacklog={async (gid, updates) => {
                    if (!engineRef.current) return;
                    engineRef.current.updateBacklogAndOrganization(gid, updates);
                    await refreshAndPersist();
                  }}
                />
              )}

              {activeSection === 'diagnostics' && (
                <DiagnosticsLogsView
                  syncHistory={state.syncHistory}
                  diagnosticLogs={state.diagnosticLogs}
                  databasePath={state.databasePath}
                />
              )}

              {activeSection === 'achievements' && (
                <div className="max-w-5xl mx-auto space-y-6">
                  <div className="rounded-2xl bg-[#0D1D31] border border-sky-400/15 p-6">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[#087BFF]/25 border border-[#087BFF]/40 flex items-center justify-center">
                        <Trophy className="w-5 h-5 text-[#38BDF8]" />
                      </div>
                      <div>
                        <h2 className="text-lg font-bold text-white">
                          Achievements &amp; Platform Telemetry
                        </h2>
                        <p className="text-xs text-slate-400">
                          Verified achievement records and platform telemetry capabilities across your connected accounts.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-5">
                      {state.platforms
                        .filter((p) => p.importedGamesCount > 0)
                        .map((p) => (
                          <div
                            key={p.platformId}
                            className="p-4 rounded-xl bg-[#06111F]/70 border border-white/[0.07] space-y-1.5"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-white">{p.platformName}</span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                  p.supportsPlaytimeAndAchievements
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-slate-500/20 text-slate-300'
                                }`}
                              >
                                {p.supportsPlaytimeAndAchievements
                                  ? 'Supported'
                                  : 'Storefront Limited'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400">
                              {p.importedGamesCount} imported titles
                            </p>
                          </div>
                        ))}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#0D1D31] border border-sky-400/15 p-6 space-y-4">
                    <h3 className="text-sm font-bold text-white">
                      Games with Recorded Playtime &amp; Achievement Data
                    </h3>
                    {state.games.filter(
                      (g) =>
                        g.playtimeMinutes > 0 ||
                        g.sources.some((s) => s.achievementsList && s.achievementsList.length > 0)
                    ).length === 0 ? (
                      <p className="text-xs text-slate-400">
                        No unlocked achievement records are cached yet. Connect a Steam Web API key in Connected Platforms or launch a game to populate telemetry.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {state.games
                          .filter(
                            (g) =>
                              g.playtimeMinutes > 0 ||
                              g.sources.some((s) => s.achievementsList && s.achievementsList.length > 0)
                          )
                          .slice(0, 18)
                          .map((g) => {
                            const unlocked = g.sources
                              .flatMap((s) => s.achievementsList || [])
                              .filter((a) => a.unlocked).length;
                            const totalAch = g.sources.flatMap((s) => s.achievementsList || []).length;
                            return (
                              <button
                                key={g.id}
                                type="button"
                                onClick={() => setSelectedGameId(g.id)}
                                className="flex items-center gap-3 p-3 rounded-xl bg-[#06111F]/80 hover:bg-[#132945] border border-white/10 text-left transition cursor-pointer"
                              >
                                <img
                                  src={
                                    g.coverImage ||
                                    buildFallbackCoverSvg(
                                      g.title,
                                      g.sources[0]?.platformId || 'steam'
                                    )
                                  }
                                  alt={g.title}
                                  className="w-10 h-13 rounded-lg object-cover shrink-0"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-bold text-white truncate">
                                    {g.title}
                                  </div>
                                  <div className="text-[11px] text-slate-400 mt-0.5">
                                    {(g.playtimeMinutes / 60).toFixed(1)}h played
                                    {totalAch > 0 && ` • ${unlocked}/${totalAch} unlocked`}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeSection === 'games_store' && (
                <div className="max-w-4xl mx-auto rounded-2xl bg-[#0D1D31] border border-sky-400/15 p-6 space-y-5">
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-[#087BFF]/25 border border-[#087BFF]/40 flex items-center justify-center shrink-0">
                      <ShoppingBag className="w-5 h-5 text-[#38BDF8]" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-lg font-bold text-white">External Storefront Hub</h2>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-400/30">
                          Non-Commercial Command Center
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                        Universal Game Library does not sell games or process payments. It unifies and verifies the games you already own across storefronts. Use the links below to open official storefront clients directly.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {[
                      {
                        name: 'Steam Store',
                        platformId: 'steam',
                        url: 'https://store.steampowered.com/',
                        desc: `${state.platforms.find((p) => p.platformId === 'steam')?.importedGamesCount || 0} owned games in your UGL library`,
                      },
                      {
                        name: 'Epic Games Store',
                        platformId: 'epic',
                        url: 'https://store.epicgames.com/',
                        desc: `${state.platforms.find((p) => p.platformId === 'epic')?.importedGamesCount || 0} owned/claimed games in your UGL library`,
                      },
                      {
                        name: 'GOG.com (DRM-Free)',
                        platformId: 'gog',
                        url: 'https://www.gog.com/',
                        desc: `${state.platforms.find((p) => p.platformId === 'gog')?.importedGamesCount || 0} owned games in your UGL library`,
                      },
                      {
                        name: 'Ubisoft Store',
                        platformId: 'ubisoft',
                        url: 'https://store.ubisoft.com/',
                        desc: `${state.platforms.find((p) => p.platformId === 'ubisoft')?.importedGamesCount || 0} games in your UGL library`,
                      },
                      {
                        name: 'EA App Store',
                        platformId: 'ea',
                        url: 'https://www.ea.com/games',
                        desc: `${state.platforms.find((p) => p.platformId === 'ea')?.importedGamesCount || 0} games in your UGL library`,
                      },
                      {
                        name: 'Prime Gaming',
                        platformId: 'prime_gaming',
                        url: 'https://gaming.amazon.com/',
                        desc: `${state.platforms.find((p) => p.platformId === 'amazon')?.importedGamesCount || 0} games in your UGL library`,
                      },
                    ].map((st) => (
                      <button
                        key={st.name}
                        type="button"
                        onClick={() => openExternalUrlOrFolder(st.url)}
                        className="p-4 rounded-xl bg-[#06111F]/80 hover:bg-[#132945] border border-white/10 hover:border-[#087BFF]/50 text-left transition flex flex-col justify-between gap-3 cursor-pointer"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <PlatformBadgeIcon platformId={st.platformId} size="sm" />
                            <span className="text-xs font-bold text-white">{st.name}</span>
                          </div>
                          <ExternalLink className="w-3.5 h-3.5 text-[#38BDF8]" />
                        </div>
                        <span className="text-[11px] text-slate-400">{st.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {activeSection === 'settings' && (
                <SettingsView
                  settings={state.settings}
                  databasePath={state.databasePath}
                  onUpdateSettings={async (partial) => {
                    if (!engineRef.current) return;
                    engineRef.current.updateSettings(partial);
                    if (partial.defaultLibraryView) {
                      setLayoutMode(partial.defaultLibraryView);
                    }
                    if (partial.defaultSortBy) {
                      setSortBy(partial.defaultSortBy);
                    }
                    if (partial.launchAtWindowsStartup !== undefined) {
                      await setWindowsStartupRegistry(partial.launchAtWindowsStartup);
                    }
                    if (
                      partial.customGameFolders !== undefined ||
                      partial.enableLocalGameDetection === true
                    ) {
                      await scanAndRegisterCustomFolders(engineRef.current);
                      await verifyLibraryFilesystem(engineRef.current);
                    }
                    await refreshAndPersist();
                    showToast('success', 'Settings updated and persisted to SQLite.');
                  }}
                  onBackupDatabase={() => backupSqliteDatabase()}
                  onPreviewRestore={() => previewSqliteRestore(undefined, state.games.length)}
                  onRestoreDatabase={async () => {
                    const p = await restoreSqliteDatabase();
                    const reloaded = await initializeDesktopEngine();
                    engineRef.current = reloaded.engine;
                    reloaded.engine.subscribe((next) => setState(next));
                    setState(reloaded.engine.getState(reloaded.databasePath));
                    return p;
                  }}
                  onExportPortableCuration={() => {
                    if (!engineRef.current) {
                      return {
                        format: 'ugl_portable_curation_v1' as const,
                        exportedAt: new Date().toISOString(),
                        schemaVersion: 5,
                        collections: [],
                        gameCuration: [],
                        reviewDecisions: [],
                      };
                    }
                    return engineRef.current.exportPortableCurationBundle();
                  }}
                  onPreviewPortableCuration={(raw) => {
                    if (!engineRef.current) {
                      return {
                        valid: false,
                        collectionsToAdd: 0,
                        collectionsToUpdate: 0,
                        gamesMatchedInLibrary: 0,
                        gamesUnmatchedInLibrary: 0,
                        curationUpdatesCount: 0,
                        conflicts: [],
                        warnings: ['Engine not initialized'],
                      };
                    }
                    return engineRef.current.previewPortableCurationImport(raw);
                  }}
                  onApplyPortableCuration={(raw, overwrite) => {
                    if (!engineRef.current) {
                      return {
                        appliedGamesCount: 0,
                        appliedCollectionsCount: 0,
                        appliedDecisionsCount: 0,
                        skippedConflictsCount: 0,
                      };
                    }
                    const res = engineRef.current.applyPortableCurationImport(raw, {
                      overwriteConflicts: overwrite,
                    });
                    void refreshAndPersist();
                    return res;
                  }}
                  onScanCustomFolders={async () => {
                    if (!engineRef.current) return;
                    const scanRes = await scanAndRegisterCustomFolders(engineRef.current);
                    await verifyLibraryFilesystem(engineRef.current);
                    await refreshAndPersist();
                    showToast(
                      'success',
                      `Scanned local game folders (${scanRes.newlyDetectedCount} new, ${scanRes.matchedExistingCount} verified).`
                    );
                  }}
                  onEraseAllData={async () => {
                    if (!engineRef.current) return;
                    for (const p of state.platforms) {
                      engineRef.current.disconnectAccount(p.platformId, {
                        removeImportedGames: true,
                      });
                    }
                    await refreshAndPersist();
                  }}
                />
              )}
            </div>
          )}
          </main>
        </div>
      </div>

      {/* =====================================================================
          REGION 4: BOTTOM CINEMATIC IDENTITY STRIP
         ===================================================================== */}
      <footer
        aria-label="Universal Game Library Identity Strip"
        className="relative h-11 shrink-0 overflow-hidden border-t border-sky-400/20 flex items-center justify-between px-5 z-20"
        style={{
          background:
            'linear-gradient(90deg, #06111F 0%, #101E38 22%, #2B1E4A 42%, #6D2E5B 52%, #272048 68%, #0A192A 88%, #06111F 100%)',
        }}
      >
        {/* Atmospheric Dusk-to-Night Mountain Horizon SVG Panorama */}
        <svg
          className="absolute inset-0 w-full h-full object-cover pointer-events-none opacity-85"
          viewBox="0 0 1440 44"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="uglHorizonGlow" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#06111F" stopOpacity="0.95" />
              <stop offset="32%" stopColor="#1E2952" stopOpacity="0.55" />
              <stop offset="48%" stopColor="#F59E0B" stopOpacity="0.45" />
              <stop offset="56%" stopColor="#EC4899" stopOpacity="0.4" />
              <stop offset="72%" stopColor="#1E2952" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#06111F" stopOpacity="0.95" />
            </linearGradient>
          </defs>
          <rect width="1440" height="44" fill="url(#uglHorizonGlow)" />
          {/* Distant Sunset Glow Orb */}
          <circle cx="710" cy="36" r="65" fill="#F97316" fillOpacity="0.32" />
          {/* Back Mountain Range */}
          <polygon
            points="0,44 0,28 110,16 210,27 330,10 450,25 560,14 660,29 760,12 870,26 990,9 1120,24 1250,14 1360,26 1440,18 1440,44"
            fill="#0A172B"
            fillOpacity="0.72"
          />
          {/* Foreground Silhouette Mountain Range */}
          <polygon
            points="0,44 0,34 90,23 185,33 295,18 410,32 520,21 635,35 735,24 835,34 955,17 1075,32 1190,22 1310,33 1440,25 1440,44"
            fill="#050D1A"
            fillOpacity="0.92"
          />
        </svg>

        {/* Left Tagline Pill */}
        <div className="relative z-10 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#06111F]/75 backdrop-blur-md border border-white/15 text-xs text-slate-200">
          <Moon className="w-3.5 h-3.5 text-[#38BDF8]" />
          <span className="font-medium tracking-wide">
            Because every game deserves a great home.
          </span>
        </div>

        {/* Right Telemetry, Quick Palette Hint & Version */}
        <div className="relative z-10 flex items-center gap-3 text-xs font-medium text-slate-200 drop-shadow">
          <button
            type="button"
            onClick={() => setShowCommandPalette(true)}
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#06111F]/75 hover:bg-[#0D1D31] border border-white/15 text-[11px] text-sky-200 transition cursor-pointer"
          >
            <Command className="w-3 h-3 text-[#38BDF8]" />
            <span>Command Palette (Ctrl+K)</span>
          </button>
          <span className="hidden sm:inline text-slate-300/90 font-mono text-[11px]">
            {totalGames} Games • {installedGamesCount} Ready
          </span>
          <span>Universal Game Library</span>
          <span className="text-sky-300 font-mono">v1.0.0</span>
        </div>
      </footer>

      {/* Floating Glassmorphic Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className={`ugl-animate-toast fixed right-5 bottom-14 z-50 max-w-md rounded-2xl border shadow-[0_20px_50px_rgba(0,0,0,0.9)] backdrop-blur-xl overflow-hidden ${
            toastMessage.type === 'error'
              ? 'bg-rose-950/95 border-rose-400/45 text-rose-100'
              : toastMessage.type === 'success'
                ? 'bg-[#08221E]/95 border-emerald-400/45 text-emerald-100'
                : 'bg-[#09182B]/95 border-sky-400/45 text-sky-100'
          }`}
        >
          <div className="px-4 py-3 flex items-start gap-3 text-xs">
            {toastMessage.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  toastMessage.type === 'success' ? 'text-emerald-400' : 'text-[#38BDF8]'
                }`}
              />
            )}
            <span className="font-semibold leading-relaxed flex-1">{toastMessage.text}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="text-slate-400 hover:text-white p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-0.5 w-full bg-white/10">
            <div
              key={toastMessage.text}
              className={`h-full ${
                toastMessage.type === 'error'
                  ? 'bg-rose-400'
                  : toastMessage.type === 'success'
                    ? 'bg-emerald-400'
                    : 'bg-[#38BDF8]'
              }`}
              style={{ animation: 'uglToastProgress 4200ms linear forwards' }}
            />
          </div>
        </div>
      )}

      {/* Universal Ctrl+K Command Palette Modal */}
      <CommandPaletteModal
        isOpen={showCommandPalette && !isConsoleMode}
        games={state.games}
        platforms={state.platforms}
        unresolvedReviewCount={unresolvedReviewCount}
        onClose={() => setShowCommandPalette(false)}
        onInspectGame={(gid) => setSelectedGameId(gid)}
        onLaunchSource={handleLaunchSource}
        onNavigateSection={(sec) => navigateSection(sec)}
        onSelectPlatformLibrary={(pid) => {
          setSelectedPlatformSidebar(pid);
          navigateSection('platforms');
        }}
        onSyncAll={handleSyncAll}
        onRecheckFilesystem={handleRecheckFilesystem}
        onSurpriseMe={handleSurpriseMe}
        onCreateCollection={() => setShowNewCollectionModal(true)}
        onEnterConsoleMode={() => void handleEnterConsoleMode()}
      />

      {/* Full-Screen PlayStation Mode Console Environment */}
      {isConsoleMode && (
        <PlayStationMode
          games={state.games}
          collections={state.collections}
          settings={state.settings}
          engine={engineRef.current}
          truthSummary={truthSummary}
          personaName={state.settings.privacyHideAccountIds ? 'Commander' : primaryAccountPersona}
          isSyncing={syncingPlatformId !== null}
          isCheckingFilesystem={isCheckingFilesystem}
          onExitConsoleMode={(targetSec) => void handleExitConsoleMode(targetSec)}
          onLaunchSource={handleLaunchSource}
          onOpenExternal={async (target) => {
            const res = await openExternalUrlOrFolder(target);
            if (res.ok) {
              markExternalGameLaunched();
              consoleAudio.play('ACTION_SUCCESS');
              consoleAudio.notifyExternalGameLaunched();
            } else {
              consoleAudio.play('ACTION_ERROR');
              showToast('error', res.message);
            }
          }}
          onSyncAll={handleSyncAll}
          onSyncPlatform={handleSyncPlatform}
          onRecheckFilesystem={handleRecheckFilesystem}
          onUpdateSettings={async (partial) => {
            if (!engineRef.current) return;
            engineRef.current.updateSettings(partial);
            await refreshAndPersist();
          }}
          onUpdateGame={async (gameId, updates) => {
            if (!engineRef.current) return;
            engineRef.current.updateBacklogAndOrganization(gameId, updates);
            await refreshAndPersist();
          }}
          onMergeGames={async (primaryId, secondaryId) => {
            if (!engineRef.current) return;
            engineRef.current.mergeGames(primaryId, secondaryId);
            await refreshAndPersist();
          }}
          onSplitSource={async (gameId, sourceId) => {
            if (!engineRef.current) return;
            engineRef.current.splitGameSource(gameId, sourceId);
            await refreshAndPersist();
          }}
        />
      )}

      {/* Smooth Console Mode Curtain Transition */}
      {isTransitioningConsole && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[60] bg-[#04070F] pointer-events-none transition-opacity duration-200 opacity-75"
        />
      )}

      {/* Custom Desktop Right-Click Context Menu */}
      {contextMenu && (
        <div
          style={{ top: contextMenu.y, left: contextMenu.x }}
          onClick={(e) => e.stopPropagation()}
          className="ugl-animate-modal fixed z-50 w-60 bg-[#09182B]/98 backdrop-blur-xl border border-sky-400/30 rounded-2xl shadow-[0_24px_60px_rgba(0,0,0,0.95)] p-1.5 text-xs text-slate-200 space-y-0.5"
        >
          <div className="px-2.5 py-2 border-b border-white/10 mb-1 flex items-center gap-2.5">
            <img
              src={
                contextMenu.game.coverImage ||
                buildFallbackCoverSvg(
                  contextMenu.game.title,
                  contextMenu.game.sources[0]?.platformId || 'steam'
                )
              }
              alt={contextMenu.game.title}
              className="w-7 h-9 rounded object-cover shrink-0 border border-white/15"
            />
            <div className="min-w-0">
              <div className="font-bold text-white truncate">{contextMenu.game.title}</div>
              <div className="text-[10px] text-slate-400 truncate">
                {contextMenu.game.sources.map((s) => s.platformName).join(' • ')}
              </div>
            </div>
          </div>

          {contextMenu.game.installationStatus === 'installed' && (
            <button
              onClick={() => {
                const src =
                  contextMenu.game.sources.find((s) => s.installationStatus === 'installed') ||
                  contextMenu.game.sources[0];
                handleLaunchSource(src);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-emerald-500/20 text-emerald-300 font-semibold cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-emerald-300" />
              Play / Launch Now
            </button>
          )}

          <button
            onClick={() => {
              setSelectedGameId(contextMenu.game.id);
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5 text-[#38BDF8]" />
            Open Game Showcase
          </button>

          <button
            onClick={() => {
              setPinnedSpotlightGameId(contextMenu.game.id);
              setShowSpotlight(true);
              setContextMenu(null);
              showToast('info', `Pinned "${contextMenu.game.title}" to Hero Spotlight.`);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            Pin to Hero Stage
          </button>

          {contextMenu.game.sources.some((s) => Boolean(s.installPath)) && (
            <button
              onClick={async () => {
                const folder = contextMenu.game.sources.find((s) => Boolean(s.installPath))
                  ?.installPath;
                setContextMenu(null);
                if (folder) {
                  await openExternalUrlOrFolder(folder);
                }
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-300" />
              Browse Local Files
            </button>
          )}

          {contextMenu.game.sources.some((s) => Boolean(s.storePageUrl)) && (
            <button
              onClick={async () => {
                const url = contextMenu.game.sources.find((s) => Boolean(s.storePageUrl))
                  ?.storePageUrl;
                setContextMenu(null);
                if (url) {
                  await openExternalUrlOrFolder(url);
                }
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 text-sky-400" />
              Open Store Page
            </button>
          )}

          <button
            onClick={async () => {
              if (!engineRef.current) return;
              engineRef.current.updateBacklogAndOrganization(contextMenu.game.id, {
                isFavorite: !contextMenu.game.isFavorite,
              });
              await refreshAndPersist();
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer"
          >
            <Heart
              className={`w-3.5 h-3.5 ${
                contextMenu.game.isFavorite ? 'fill-rose-400 text-rose-400' : 'text-rose-400'
              }`}
            />
            {contextMenu.game.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
          </button>

          <div className="pt-1 mt-1 border-t border-white/10">
            <div className="px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Backlog Planner
            </div>
            {(
              [
                { id: 'want_to_play', label: 'Queue as Up Next' },
                { id: 'playing', label: 'Mark Currently Playing' },
                { id: 'completed', label: 'Mark Completed' },
              ] as Array<{ id: BacklogStatus; label: string }>
            ).map((st) => (
              <button
                key={st.id}
                onClick={async () => {
                  if (!engineRef.current) return;
                  engineRef.current.updateBacklogAndOrganization(contextMenu.game.id, {
                    backlogStatus: st.id,
                  });
                  await refreshAndPersist();
                  setContextMenu(null);
                }}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] cursor-pointer"
              >
                <span>{st.label}</span>
                {contextMenu.game.backlogStatus === st.id && (
                  <span className="text-[#38BDF8] font-bold">✓</span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Detailed Game Showcase Modal */}
      {selectedGame && (
        <GameDetailModal
          game={selectedGame}
          allGames={filteredAndSortedGames.length > 0 ? filteredAndSortedGames : state.games}
          collections={state.collections}
          settings={state.settings}
          onClose={() => setSelectedGameId(null)}
          onSelectGame={(gid) => setSelectedGameId(gid)}
          onLaunchSource={handleLaunchSource}
          onOpenExternal={async (target) => {
            const res = await openExternalUrlOrFolder(target);
            if (!res.ok) showToast('error', res.message);
          }}
          onUpdateGame={async (gameId, updates) => {
            if (!engineRef.current) return;
            engineRef.current.updateBacklogAndOrganization(gameId, updates);
            await refreshAndPersist();
          }}
          onMergeGames={async (primaryId, secondaryId) => {
            if (!engineRef.current) return;
            engineRef.current.mergeGames(primaryId, secondaryId);
            await refreshAndPersist();
          }}
          onSplitSource={async (gameId, sourceId) => {
            if (!engineRef.current) return;
            engineRef.current.splitGameSource(gameId, sourceId);
            await refreshAndPersist();
            showToast('info', 'Separated platform copy into its own standalone game entry.');
          }}
        />
      )}

      {/* New Collection Modal */}
      {showNewCollectionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020710]/85 backdrop-blur-md p-4">
          <div className="ugl-animate-modal w-full max-w-md bg-[#09182B] border border-sky-400/25 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Create Curated Collection</h3>
              <button
                onClick={() => setShowNewCollectionModal(false)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newCollectionName.trim() || !engineRef.current) return;
                const created = engineRef.current.saveCollection({
                  name: newCollectionName.trim(),
                  description: newCollectionDesc.trim() || 'Custom curated collection',
                  gameIds: [],
                });
                setNewCollectionName('');
                setNewCollectionDesc('');
                setShowNewCollectionModal(false);
                setSelectedCollectionId(created.id);
                navigateSection('collections');
                await refreshAndPersist();
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs text-slate-300 mb-1">Collection Title</label>
                <input
                  type="text"
                  value={newCollectionName}
                  onChange={(e) => setNewCollectionName(e.target.value)}
                  placeholder="e.g., Tactical Shooters & Co-op"
                  className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-[#087BFF]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Curator Description</label>
                <input
                  type="text"
                  value={newCollectionDesc}
                  onChange={(e) => setNewCollectionDesc(e.target.value)}
                  placeholder="Optional description..."
                  className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-[#087BFF]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewCollectionModal(false)}
                  className="px-3.5 py-2 rounded-xl ugl-btn-ghost text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl ugl-btn-primary text-white text-xs font-bold cursor-pointer"
                >
                  Create Collection
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
