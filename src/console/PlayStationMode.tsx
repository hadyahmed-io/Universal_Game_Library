import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Gamepad2, Layers, PlusCircle } from 'lucide-react';
import {
  AppSettings,
  BacklogPriority,
  BacklogStatus,
  ConsoleModePreferences,
  GameCollection,
  GameEntry,
  GameSource,
  PlatformId,
} from '../types/models';
import {
  LibraryIntegrationEngine,
  DEFAULT_APP_SETTINGS,
} from '../engine/LibraryIntegrationEngine';
import { LibraryTruthSummary } from '../engine/libraryTruthEngine';
import { GameDetailModal } from '../components/GameDetailModal';
import { ConsoleAction, useConsoleInput } from './ControllerInputManager';
import { ControllerButtonHints } from './ControllerButtonHints';
import { DynamicGameBackground } from './DynamicGameBackground';
import { ConsoleNavTab, ConsoleTopNavigation } from './ConsoleTopNavigation';
import { GameCarousel } from './GameCarousel';
import { GameHub, resolveVerifiedConsoleLaunch } from './GameHub';
import { ConsoleLibrary } from './ConsoleLibrary';
import { ControlCenter } from './ControlCenter';
import { ConsoleSearch } from './ConsoleSearch';
import { ConsoleGameOptions } from './ConsoleGameOptions';
import { ConsoleModeSettings } from './ConsoleModeSettings';
import { preloadCarouselNeighbors } from './artworkResolver';
import { consoleAudio } from './consoleAudio';

const LAST_CONSOLE_GAME_STORAGE_KEY = 'ugl_console_last_game_id';

interface PlayStationModeProps {
  games: GameEntry[];
  collections: GameCollection[];
  settings: AppSettings;
  engine: LibraryIntegrationEngine | null;
  truthSummary: LibraryTruthSummary | null;
  personaName: string;
  isSyncing: boolean;
  isCheckingFilesystem: boolean;
  onExitConsoleMode: (targetDesktopSection?: 'connected_accounts' | 'truth_center') => void;
  onLaunchSource: (source: GameSource) => void;
  onOpenExternal: (target: string) => void;
  onSyncAll: () => void;
  onSyncPlatform: (platformId: PlatformId) => void;
  onRecheckFilesystem: () => void;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onUpdateGame: (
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
  ) => void;
  onMergeGames: (primaryId: string, secondaryId: string) => void;
  onSplitSource: (gameId: string, sourceId: string) => void;
}

export const PlayStationMode: React.FC<PlayStationModeProps> = ({
  games,
  collections,
  settings,
  engine,
  truthSummary,
  personaName,
  isSyncing,
  isCheckingFilesystem,
  onExitConsoleMode,
  onLaunchSource,
  onOpenExternal,
  onSyncAll,
  onSyncPlatform,
  onRecheckFilesystem,
  onUpdateSettings,
  onUpdateGame,
  onMergeGames,
  onSplitSource,
}) => {
  const prefs: ConsoleModePreferences = useMemo(
    () => ({
      ...DEFAULT_APP_SETTINGS.consoleMode!,
      ...(settings.consoleMode || {}),
    }),
    [settings.consoleMode]
  );

  // Keep console audio configuration synchronized with user preferences
  useEffect(() => {
    consoleAudio.configure(prefs);
  }, [prefs]);

  // Continuous, non-restarting PlayStation Mode ambient background layer + window focus/blur handling
  useEffect(() => {
    consoleAudio.configure(prefs);
    consoleAudio.startAmbience();

    const onFocus = () => consoleAudio.setWindowFocusState(true);
    const onBlur = () => consoleAudio.setWindowFocusState(false);
    const onVisibility = () => {
      consoleAudio.setWindowFocusState(document.visibilityState === 'visible');
    };

    // Resume/start ambient pad on first user gesture inside PlayStation Mode if WebView initially suspended AudioContext
    const onFirstGesture = () => {
      consoleAudio.startAmbience();
    };

    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pointerdown', onFirstGesture, { once: true });
    window.addEventListener('keydown', onFirstGesture, { once: true });

    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      consoleAudio.stopAmbience(0.42);
    };
  }, []);

  // Entrance transition animation state
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, []);

  // Prioritized Home Carousel order: Installed & Recently Played first, then Favorites, then rest
  const homeCarouselGames = useMemo(() => {
    return [...games].sort((a, b) => {
      const instDiff =
        (b.installationStatus === 'installed' ? 1 : 0) -
        (a.installationStatus === 'installed' ? 1 : 0);
      if (instDiff !== 0) return instDiff;

      const tA = a.lastPlayedAt ? Date.parse(a.lastPlayedAt) : 0;
      const tB = b.lastPlayedAt ? Date.parse(b.lastPlayedAt) : 0;
      if (tB !== tA) return tB - tA;

      if (b.playtimeMinutes !== a.playtimeMinutes) {
        return b.playtimeMinutes - a.playtimeMinutes;
      }

      const favDiff = (b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0);
      if (favDiff !== 0) return favDiff;

      return a.title.localeCompare(b.title);
    });
  }, [games]);

  const [activeTab, setActiveTab] = useState<ConsoleNavTab>(() => prefs.defaultSection || 'home');
  const [carouselIndex, setCarouselIndex] = useState<number>(() => {
    let savedId = prefs.lastSelectedGameId;
    try {
      const localSaved = window.localStorage.getItem(LAST_CONSOLE_GAME_STORAGE_KEY);
      if (localSaved) savedId = localSaved;
    } catch {
      // Ignore storage access errors
    }
    if (savedId) {
      const foundIdx = homeCarouselGames.findIndex((g) => g.id === savedId);
      if (foundIdx >= 0) return foundIdx;
    }
    return 0;
  });

  // Home vertical focus zone: 'carousel' vs 'hub'
  const [homeFocusZone, setHomeFocusZone] = useState<'carousel' | 'hub'>('carousel');
  const [hubButtonIndex, setHubButtonIndex] = useState(0);

  // Active game highlighted across either Home Carousel or Library Grid
  const [libraryHighlightedGameId, setLibraryHighlightedGameId] = useState<string | null>(null);

  // Overlays state
  const [showControlCenter, setShowControlCenter] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showGameOptions, setShowGameOptions] = useState(false);
  const [showConsoleSettings, setShowConsoleSettings] = useState(false);
  const [detailModalGameId, setDetailModalGameId] = useState<string | null>(null);

  // Single-source overlay open/close coordinators (prevents duplicate parent + child sound triggers!)
  const openControlCenter = useCallback(() => {
    setShowSearch(false);
    setShowGameOptions(false);
    setShowConsoleSettings(false);
    setShowControlCenter((prev) => {
      if (!prev) consoleAudio.play('CONTROL_CENTER_OPEN');
      return true;
    });
  }, []);

  const closeControlCenter = useCallback((silent = false) => {
    setShowControlCenter((prev) => {
      if (prev && !silent) consoleAudio.play('CONTROL_CENTER_CLOSE');
      return false;
    });
  }, []);

  const toggleControlCenter = useCallback(() => {
    setShowSearch(false);
    setShowGameOptions(false);
    setShowConsoleSettings(false);
    setShowControlCenter((prev) => {
      const next = !prev;
      consoleAudio.play(next ? 'CONTROL_CENTER_OPEN' : 'CONTROL_CENTER_CLOSE');
      return next;
    });
  }, []);

  const openSearch = useCallback(() => {
    setShowSearch((prev) => {
      if (!prev) consoleAudio.play('MENU_OPEN');
      return true;
    });
  }, []);

  const closeSearch = useCallback((silent = false) => {
    setShowSearch((prev) => {
      if (prev && !silent) consoleAudio.play('MENU_CLOSE');
      return false;
    });
  }, []);

  const openGameOptions = useCallback(() => {
    setShowGameOptions((prev) => {
      if (!prev) consoleAudio.play('MENU_OPEN');
      return true;
    });
  }, []);

  const closeGameOptions = useCallback((silent = false) => {
    setShowGameOptions((prev) => {
      if (prev && !silent) consoleAudio.play('MENU_CLOSE');
      return false;
    });
  }, []);

  const openConsoleSettings = useCallback(() => {
    setShowConsoleSettings((prev) => {
      if (!prev) consoleAudio.play('MENU_OPEN');
      return true;
    });
  }, []);

  const closeConsoleSettings = useCallback((silent = false) => {
    setShowConsoleSettings((prev) => {
      if (prev && !silent) consoleAudio.play('MENU_CLOSE');
      return false;
    });
  }, []);

  // Unobtrusive console notification pill (synchronized with deduplicated NOTIFICATION chime when requested)
  const [consoleNotice, setConsoleNotice] = useState<string | null>(null);
  const flashNotice = useCallback((msg: string, playNotificationChime = false) => {
    if (playNotificationChime) {
      consoleAudio.playNotification(msg);
    }
    setConsoleNotice(msg);
    window.setTimeout(() => {
      setConsoleNotice((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Surface a real notification chime when a background sync finishes inside PlayStation Mode
  const wasSyncingRef = useRef(isSyncing);
  useEffect(() => {
    if (wasSyncingRef.current && !isSyncing) {
      flashNotice('Platform library synchronization complete', true);
    }
    wasSyncingRef.current = isSyncing;
  }, [isSyncing, flashNotice]);

  // Directional signal bus for child overlays / library grid
  const signalSeqRef = useRef(0);
  const [navSignal, setNavSignal] = useState<{
    id: number;
    dir: 'left' | 'right' | 'up' | 'down' | 'confirm';
  } | null>(null);

  const emitNavSignal = (dir: 'left' | 'right' | 'up' | 'down' | 'confirm') => {
    signalSeqRef.current += 1;
    setNavSignal({ id: signalSeqRef.current, dir });
  };

  // Resolve active game cleanly
  const selectedHomeGame =
    carouselIndex < homeCarouselGames.length
      ? homeCarouselGames[carouselIndex]
      : homeCarouselGames[homeCarouselGames.length - 1] || null;

  const activeGame = useMemo(() => {
    if (activeTab === 'home') return selectedHomeGame;
    if (libraryHighlightedGameId) {
      return games.find((g) => g.id === libraryHighlightedGameId) || selectedHomeGame;
    }
    return selectedHomeGame;
  }, [activeTab, selectedHomeGame, libraryHighlightedGameId, games]);

  // Preload initial neighbors on mount, and debounce neighbor preloading during rapid navigation
  useEffect(() => {
    preloadCarouselNeighbors(homeCarouselGames, carouselIndex);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      preloadCarouselNeighbors(homeCarouselGames, carouselIndex);
    }, 35);
    return () => window.clearTimeout(timer);
  }, [homeCarouselGames, carouselIndex]);

  // Lightweight idle persistence of lastSelectedGameId
  useEffect(() => {
    if (!selectedHomeGame) return;
    const targetId = selectedHomeGame.id;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(LAST_CONSOLE_GAME_STORAGE_KEY, targetId);
      } catch {
        // Ignore storage quota errors
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [selectedHomeGame?.id]);

  const handleExitConsole = useCallback(
    (targetDesktopSection?: 'connected_accounts' | 'truth_center') => {
      if (selectedHomeGame && selectedHomeGame.id !== prefs.lastSelectedGameId) {
        onUpdateSettings({
          consoleMode: {
            ...prefs,
            lastSelectedGameId: selectedHomeGame.id,
          },
        });
      }
      onExitConsoleMode(targetDesktopSection);
    },
    [selectedHomeGame, prefs, onUpdateSettings, onExitConsoleMode]
  );

  // Recent games list for Control Center switcher
  const recentSwitcherGames = useMemo(() => {
    return homeCarouselGames.slice(0, 8);
  }, [homeCarouselGames]);

  const updateConsolePreferences = useCallback(
    (partial: Partial<ConsoleModePreferences>) => {
      onUpdateSettings({
        consoleMode: {
          ...prefs,
          ...partial,
        },
      });
    },
    [prefs, onUpdateSettings]
  );

  const toggleGameCollection = useCallback(
    (gameId: string, colId: string) => {
      const target = games.find((g) => g.id === gameId);
      if (!target) return;
      const exists = target.collectionIds.includes(colId);
      const nextIds = exists
        ? target.collectionIds.filter((c) => c !== colId)
        : [...target.collectionIds, colId];
      onUpdateGame(gameId, { collectionIds: nextIds });
      consoleAudio.play('ACTION_SUCCESS');
    },
    [games, onUpdateGame]
  );

  const toggleGameFavorite = useCallback(
    (game: GameEntry) => {
      const nextFav = !game.isFavorite;
      onUpdateGame(game.id, { isFavorite: nextFav });
      consoleAudio.play('ACTION_SUCCESS');
      flashNotice(
        nextFav
          ? `Added "${game.title}" to Favorites`
          : `Removed "${game.title}" from Favorites`,
        false
      );
    },
    [onUpdateGame, flashNotice]
  );

  const focusGameInHomeHub = useCallback(
    (game: GameEntry) => {
      const idx = homeCarouselGames.findIndex((g) => g.id === game.id);
      if (idx >= 0) {
        setCarouselIndex(idx);
      }
      setActiveTab('home');
      setHomeFocusZone('hub');
      setHubButtonIndex(0);
    },
    [homeCarouselGames]
  );

  const triggerActiveGamePrimaryAction = useCallback(
    (game: GameEntry) => {
      const launch = resolveVerifiedConsoleLaunch(
        game,
        engine,
        settings.preferredLaunchBehavior
      );
      if (launch.kind === 'play_installed' && launch.source) {
        onLaunchSource(launch.source);
      } else if (launch.kind === 'open_launcher' && launch.launcherUri) {
        onOpenExternal(launch.launcherUri);
      } else if (launch.kind === 'open_store' && launch.storeUrl) {
        onOpenExternal(launch.storeUrl);
      } else {
        consoleAudio.play('MENU_OPEN');
        setDetailModalGameId(game.id);
      }
    },
    [engine, settings.preferredLaunchBehavior, onLaunchSource, onOpenExternal]
  );

  const handleSelectCarouselIndex = useCallback((idx: number) => {
    setCarouselIndex((prev) => {
      if (prev !== idx) {
        consoleAudio.play('NAVIGATE');
      }
      return idx;
    });
    setHomeFocusZone('carousel');
  }, []);

  const handleActivateCarouselGame = useCallback(
    (game: GameEntry) => {
      setHomeFocusZone('hub');
      setHubButtonIndex(0);
      triggerActiveGamePrimaryAction(game);
    },
    [triggerActiveGamePrimaryAction]
  );

  const handleOpenFullLibrary = useCallback(() => {
    consoleAudio.play('CONFIRM');
    setActiveTab('library');
  }, []);

  const handleFocusHubButton = useCallback((idx: number) => {
    setHomeFocusZone('hub');
    setHubButtonIndex(idx);
  }, []);

  const handleToggleSelectedFavorite = useCallback(() => {
    if (!selectedHomeGame) return;
    toggleGameFavorite(selectedHomeGame);
  }, [selectedHomeGame, toggleGameFavorite]);

  const handleOpenSelectedDetails = useCallback(() => {
    if (!selectedHomeGame) return;
    consoleAudio.play('MENU_OPEN');
    setDetailModalGameId(selectedHomeGame.id);
  }, [selectedHomeGame]);

  const handleHighlightLibraryGame = useCallback((g: GameEntry) => {
    setLibraryHighlightedGameId(g.id);
  }, []);

  const handleSelectTopTab = useCallback(
    (tab: ConsoleNavTab) => {
      if (tab !== activeTab) {
        consoleAudio.play('TAB_SWITCH');
        setActiveTab(tab);
      }
    },
    [activeTab]
  );

  const anyOverlayOpen =
    showControlCenter ||
    showSearch ||
    showGameOptions ||
    showConsoleSettings ||
    Boolean(detailModalGameId);

  const cycleTab = (delta: -1 | 1) => {
    const order: ConsoleNavTab[] = ['home', 'games', 'library', 'collections'];
    const cur = order.indexOf(activeTab);
    const next = order[(cur + delta + order.length) % order.length];
    if (next !== activeTab) {
      consoleAudio.play('TAB_SWITCH');
      setActiveTab(next);
    }
  };

  // Unified Controller + Keyboard Action Router
  const handleConsoleAction = (action: ConsoleAction) => {
    if (detailModalGameId) {
      if (action === 'back') {
        consoleAudio.play('MENU_CLOSE');
        setDetailModalGameId(null);
      }
      return;
    }

    if (action === 'control_center') {
      toggleControlCenter();
      return;
    }

    if (showConsoleSettings) {
      if (action === 'back') {
        closeConsoleSettings(false);
      } else if (
        action === 'up' ||
        action === 'down' ||
        action === 'left' ||
        action === 'right' ||
        action === 'confirm'
      ) {
        emitNavSignal(action);
      }
      return;
    }

    if (showGameOptions) {
      if (action === 'back' || action === 'options') {
        closeGameOptions(false);
      } else if (action === 'up' || action === 'down' || action === 'confirm') {
        emitNavSignal(action);
      }
      return;
    }

    if (showSearch) {
      if (action === 'back') {
        closeSearch(false);
      } else if (
        action === 'up' ||
        action === 'down' ||
        action === 'left' ||
        action === 'right' ||
        action === 'confirm'
      ) {
        emitNavSignal(action);
      }
      return;
    }

    if (showControlCenter) {
      if (action === 'back') {
        closeControlCenter(false);
      } else if (
        action === 'up' ||
        action === 'down' ||
        action === 'left' ||
        action === 'right' ||
        action === 'confirm'
      ) {
        emitNavSignal(action);
      }
      return;
    }

    // No overlay open: top-level Console Shell actions
    if (action === 'search') {
      openSearch();
      return;
    }

    if (action === 'options' && activeGame) {
      openGameOptions();
      return;
    }

    if (action === 'secondary' && activeGame) {
      toggleGameFavorite(activeGame);
      return;
    }

    if (action === 'tab_prev') {
      cycleTab(-1);
      return;
    }

    if (action === 'tab_next') {
      cycleTab(1);
      return;
    }

    // Tab-specific navigation
    if (activeTab === 'home') {
      const totalSlots = homeCarouselGames.length + 1;

      if (action === 'back') {
        if (homeFocusZone === 'hub') {
          consoleAudio.play('BACK');
          setHomeFocusZone('carousel');
        } else {
          handleExitConsole();
        }
        return;
      }

      if (homeFocusZone === 'carousel') {
        if (action === 'left') {
          setCarouselIndex((i) => {
            const next = Math.max(0, i - 1);
            if (next !== i) consoleAudio.play('NAVIGATE');
            return next;
          });
        } else if (action === 'right') {
          setCarouselIndex((i) => {
            const next = Math.min(totalSlots - 1, i + 1);
            if (next !== i) consoleAudio.play('NAVIGATE');
            return next;
          });
        } else if (action === 'down') {
          if (carouselIndex < homeCarouselGames.length) {
            consoleAudio.play('NAVIGATE');
            setHomeFocusZone('hub');
            setHubButtonIndex(0);
          }
        } else if (action === 'confirm') {
          if (carouselIndex === homeCarouselGames.length) {
            consoleAudio.play('CONFIRM');
            setActiveTab('library');
          } else if (selectedHomeGame) {
            consoleAudio.play('CONFIRM');
            setHomeFocusZone('hub');
            setHubButtonIndex(0);
          }
        }
      } else {
        // Inside GameHub button row (0: Primary Play, 1: Options, 2: Favorite, 3: Details)
        if (action === 'up') {
          consoleAudio.play('NAVIGATE');
          setHomeFocusZone('carousel');
        } else if (action === 'left') {
          setHubButtonIndex((b) => {
            const next = Math.max(0, b - 1);
            if (next !== b) consoleAudio.play('NAVIGATE');
            return next;
          });
        } else if (action === 'right') {
          setHubButtonIndex((b) => {
            const next = Math.min(3, b + 1);
            if (next !== b) consoleAudio.play('NAVIGATE');
            return next;
          });
        } else if (action === 'confirm' && selectedHomeGame) {
          if (hubButtonIndex === 0) {
            triggerActiveGamePrimaryAction(selectedHomeGame);
          } else if (hubButtonIndex === 1) {
            openGameOptions();
          } else if (hubButtonIndex === 2) {
            toggleGameFavorite(selectedHomeGame);
          } else if (hubButtonIndex === 3) {
            consoleAudio.play('MENU_OPEN');
            setDetailModalGameId(selectedHomeGame.id);
          }
        }
      }
      return;
    }

    // Non-Home tabs ('games', 'library', 'collections')
    if (action === 'back') {
      consoleAudio.play('BACK');
      setActiveTab('home');
      setHomeFocusZone('carousel');
      return;
    }

    if (
      action === 'left' ||
      action === 'right' ||
      action === 'up' ||
      action === 'down' ||
      action === 'confirm'
    ) {
      emitNavSignal(action);
    }
  };

  const inputState = useConsoleInput({
    enabled: !detailModalGameId,
    promptStylePreference: prefs.buttonPromptStyle,
    exitShortcut: prefs.exitShortcut,
    onAction: handleConsoleAction,
    onControllerStatusChange: (connected, name) => {
      const clean = name ? name.replace(/\s*\([^)]*\)\s*/g, '').trim() : 'Controller';
      flashNotice(
        connected
          ? `Controller Connected: ${clean}`
          : 'Controller Disconnected — Keyboard & Mouse Active',
        true
      );
    },
  });

  const detailGame = detailModalGameId
    ? games.find((g) => g.id === detailModalGameId) || null
    : null;

  return (
    <div
      data-testid="ugl-playstation-mode"
      className={`fixed inset-0 z-50 flex flex-col justify-between overflow-hidden bg-[#050811] text-white transition-opacity duration-300 ${
        entered ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {/* 1. Dynamic Full-Screen Game Artwork Atmosphere */}
      <DynamicGameBackground
        game={activeGame}
        dynamicTransitions={prefs.dynamicBackgroundTransitions}
        backgroundBlur={prefs.backgroundBlur}
        animationIntensity={prefs.animationIntensity}
      />

      {/* 2. Minimalist Top Navigation Row */}
      <ConsoleTopNavigation
        activeTab={activeTab}
        promptProfile={inputState.promptProfile}
        personaName={personaName}
        unresolvedReviewCount={truthSummary?.unresolvedCount || 0}
        isSyncing={isSyncing}
        onSelectTab={handleSelectTopTab}
        onOpenSearch={openSearch}
        onOpenControlCenter={openControlCenter}
        onOpenTruthSummary={openControlCenter}
        onOpenSettings={openConsoleSettings}
        onExitConsoleMode={() => handleExitConsole()}
      />

      {/* Unobtrusive Console Status Pill (Controller Connect/Disconnect / Sync / Favorite) */}
      {consoleNotice && (
        <div className="fixed top-20 right-8 z-50 px-4 py-2.5 rounded-full bg-[#0C172B]/95 backdrop-blur-xl border border-sky-400/35 shadow-2xl flex items-center gap-2.5 text-xs font-semibold text-slate-100 ugl-animate-modal">
          <Gamepad2 className="w-4 h-4 text-sky-400" />
          <span>{consoleNotice}</span>
        </div>
      )}

      {/* 3. Main Console Stage */}
      {games.length === 0 ? (
        <main className="relative z-20 flex-1 flex items-center justify-center px-6">
          <div className="max-w-lg w-full rounded-3xl bg-[#0B1526]/90 backdrop-blur-2xl border border-white/15 p-10 text-center space-y-4 shadow-2xl">
            <div className="w-14 h-14 rounded-full bg-[#0070D1]/25 border border-sky-400/35 flex items-center justify-center mx-auto">
              <Layers className="w-7 h-7 text-sky-300" />
            </div>
            <h1 className="text-2xl font-extrabold text-white tracking-tight">
              Your Console Library Is Empty
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              No games have been imported into Universal Game Library yet. Connect your gaming
              storefront accounts or scan local folders to populate PlayStation Mode.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => handleExitConsole('connected_accounts')}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-white text-slate-950 text-xs sm:text-sm font-extrabold shadow-lg cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Connect Platforms &amp; Import</span>
              </button>
              <button
                type="button"
                onClick={() => handleExitConsole()}
                className="px-5 py-3 rounded-full bg-white/[0.1] hover:bg-white/[0.18] text-slate-200 text-xs sm:text-sm font-semibold border border-white/15 cursor-pointer"
              >
                Return to Desktop
              </button>
            </div>
          </div>
        </main>
      ) : activeTab === 'home' ? (
        <main className="relative z-20 flex-1 flex flex-col justify-between min-h-0">
          <GameCarousel
            games={homeCarouselGames}
            selectedIndex={carouselIndex}
            isCarouselFocused={!anyOverlayOpen && homeFocusZone === 'carousel'}
            onSelectIndex={handleSelectCarouselIndex}
            onActivateSelected={handleActivateCarouselGame}
            onOpenFullLibrary={handleOpenFullLibrary}
          />

          {selectedHomeGame && carouselIndex < homeCarouselGames.length ? (
            <GameHub
              game={selectedHomeGame}
              engine={engine}
              preferredLaunchBehavior={settings.preferredLaunchBehavior}
              isHubFocused={!anyOverlayOpen && homeFocusZone === 'hub'}
              focusedButtonIndex={hubButtonIndex}
              onFocusButtonIndex={handleFocusHubButton}
              onLaunchSource={onLaunchSource}
              onOpenExternal={onOpenExternal}
              onOpenGameOptions={openGameOptions}
              onToggleFavorite={handleToggleSelectedFavorite}
              onOpenDetails={handleOpenSelectedDetails}
            />
          ) : (
            <section className="relative z-20 flex-1 px-6 lg:px-14 xl:px-[104px] pb-8 flex flex-col justify-center">
              <div className="max-w-xl space-y-4">
                <h1 className="text-4xl sm:text-5xl font-black text-white tracking-tight">
                  Your Full Game Library
                </h1>
                <p className="text-sm sm:text-base text-slate-200">
                  Browse all {games.length} unified titles across your connected platforms, filter
                  by installation readiness, or explore curated shelves.
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleOpenFullLibrary}
                    className="px-8 py-3.5 rounded-full bg-white text-slate-950 font-extrabold text-sm shadow-xl cursor-pointer"
                  >
                    Open Game Library ({games.length})
                  </button>
                </div>
              </div>
            </section>
          )}
        </main>
      ) : (
        <ConsoleLibrary
          mode={activeTab}
          games={games}
          collections={collections}
          isActiveArea={!anyOverlayOpen}
          externalNavSignal={navSignal}
          onHighlightGame={handleHighlightLibraryGame}
          onSelectGameForHub={focusGameInHomeHub}
        />
      )}

      {/* 4. Adaptive Bottom Controller / Keyboard Button Hints Bar */}
      <ControllerButtonHints
        promptProfile={inputState.promptProfile}
        connectedControllerName={inputState.connectedControllerName}
        hints={[
          {
            keyType: 'confirm',
            actionLabel: activeTab === 'home' && homeFocusZone === 'hub' ? 'Activate' : 'Select',
            onClick: () => handleConsoleAction('confirm'),
          },
          {
            keyType: 'options',
            actionLabel: 'Options',
            onClick: () => {
              if (activeGame) openGameOptions();
            },
          },
          {
            keyType: 'secondary',
            actionLabel: activeGame?.isFavorite ? 'Unfavorite' : 'Favorite',
            onClick: () => {
              if (activeGame) toggleGameFavorite(activeGame);
            },
          },
          {
            keyType: 'search',
            actionLabel: 'Search',
            onClick: openSearch,
          },
          {
            keyType: 'controlCenter',
            actionLabel: 'Control Center',
            onClick: toggleControlCenter,
          },
          {
            keyType: 'back',
            actionLabel: anyOverlayOpen
              ? 'Close'
              : activeTab !== 'home' || homeFocusZone === 'hub'
                ? 'Back'
                : 'Exit Console',
            onClick: () => handleConsoleAction('back'),
          },
        ]}
      />

      {/* 5. Quick-Access Control Center Overlay */}
      <ControlCenter
        isOpen={showControlCenter}
        recentGames={recentSwitcherGames}
        truthSummary={truthSummary}
        isSyncing={isSyncing}
        isCheckingFilesystem={isCheckingFilesystem}
        externalNavSignal={navSignal}
        onClose={(silent) => closeControlCenter(Boolean(silent))}
        onGoHome={() => {
          setActiveTab('home');
          setHomeFocusZone('carousel');
        }}
        onSelectRecentGame={focusGameInHomeHub}
        onOpenSearch={openSearch}
        onOpenCollections={() => {
          consoleAudio.play('MENU_OPEN');
          setActiveTab('collections');
        }}
        onSyncAll={onSyncAll}
        onRecheckDisk={onRecheckFilesystem}
        onOpenDesktopTruthCenter={() => handleExitConsole('truth_center')}
        onOpenSettings={openConsoleSettings}
        onExitConsoleMode={() => handleExitConsole()}
      />

      {/* 6. Console Search Overlay */}
      <ConsoleSearch
        isOpen={showSearch}
        games={games}
        externalNavSignal={navSignal}
        onClose={(silent) => closeSearch(Boolean(silent))}
        onSelectGame={focusGameInHomeHub}
      />

      {/* 7. Contextual Game Options Overlay */}
      <ConsoleGameOptions
        isOpen={showGameOptions}
        game={activeGame}
        collections={collections}
        engine={engine}
        preferredLaunchBehavior={settings.preferredLaunchBehavior}
        externalNavSignal={navSignal}
        onClose={(silent) => closeGameOptions(Boolean(silent))}
        onLaunchSource={onLaunchSource}
        onOpenExternal={onOpenExternal}
        onOpenFullDetails={(gid) => setDetailModalGameId(gid)}
        onToggleFavorite={(gid) => {
          const g = games.find((x) => x.id === gid);
          if (g) toggleGameFavorite(g);
        }}
        onToggleCollectionMembership={toggleGameCollection}
        onSyncPlatform={onSyncPlatform}
      />

      {/* 8. PlayStation Mode Preferences Overlay */}
      <ConsoleModeSettings
        isOpen={showConsoleSettings}
        preferences={prefs}
        externalNavSignal={navSignal}
        onClose={() => closeConsoleSettings(false)}
        onUpdatePreferences={updateConsolePreferences}
      />

      {/* 9. Full Game Details Showcase Modal */}
      {detailGame && (
        <GameDetailModal
          game={detailGame}
          allGames={homeCarouselGames}
          collections={collections}
          settings={settings}
          onClose={() => {
            consoleAudio.play('MENU_CLOSE');
            setDetailModalGameId(null);
          }}
          onSelectGame={(gid) => {
            consoleAudio.play('NAVIGATE');
            setDetailModalGameId(gid);
          }}
          onLaunchSource={onLaunchSource}
          onOpenExternal={onOpenExternal}
          onUpdateGame={onUpdateGame}
          onMergeGames={onMergeGames}
          onSplitSource={onSplitSource}
        />
      )}
    </div>
  );
};
