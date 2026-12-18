import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Eye,
  FolderHeart,
  FolderOpen,
  HardDrive,
  Heart,
  Info,
  Play,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  AppSettings,
  GameCollection,
  GameEntry,
  GameSource,
  PlatformId,
} from '../types/models';
import { LibraryIntegrationEngine } from '../engine/LibraryIntegrationEngine';
import { PlatformIcon } from '../components/PlatformBadge';
import { resolveVerifiedConsoleLaunch } from './GameHub';
import { consoleAudio } from './consoleAudio';

interface ConsoleGameOptionsProps {
  isOpen: boolean;
  game: GameEntry | null;
  collections: GameCollection[];
  engine: LibraryIntegrationEngine | null;
  preferredLaunchBehavior: AppSettings['preferredLaunchBehavior'];
  externalNavSignal: { id: number; dir: 'left' | 'right' | 'up' | 'down' | 'confirm' } | null;
  onClose: (silent?: boolean) => void;
  onLaunchSource: (source: GameSource) => void;
  onOpenExternal: (target: string) => void;
  onOpenFullDetails: (gameId: string) => void;
  onToggleFavorite: (gameId: string) => void;
  onToggleCollectionMembership: (gameId: string, collectionId: string) => void;
  onSyncPlatform: (platformId: PlatformId) => void;
}

export const ConsoleGameOptions: React.FC<ConsoleGameOptionsProps> = ({
  isOpen,
  game,
  collections,
  engine,
  preferredLaunchBehavior,
  externalNavSignal,
  onClose,
  onLaunchSource,
  onOpenExternal,
  onOpenFullDetails,
  onToggleFavorite,
  onToggleCollectionMembership,
  onSyncPlatform,
}) => {
  const [subView, setSubView] = useState<'main' | 'collections' | 'platform_info' | 'install_info'>(
    'main'
  );
  const [focusedIdx, setFocusedIdx] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setSubView('main');
      setFocusedIdx(0);
    }
  }, [isOpen, game?.id]);

  const launchInfo = useMemo(
    () =>
      game
        ? resolveVerifiedConsoleLaunch(game, engine, preferredLaunchBehavior)
        : { kind: 'unavailable' as const, label: '', sublabel: '' },
    [game, engine, preferredLaunchBehavior]
  );

  const primaryPlatformId: PlatformId = game?.sources[0]?.platformId || 'steam';

  const menuActions = useMemo(() => {
    if (!game) return [];
    return [
      ...(launchInfo.kind !== 'unavailable'
        ? [
            {
              id: 'launch',
              label: launchInfo.label,
              icon: Play,
              run: () => {
                onClose(true);
                if (launchInfo.kind === 'play_installed' && launchInfo.source) {
                  onLaunchSource(launchInfo.source);
                } else if (launchInfo.kind === 'open_launcher' && launchInfo.launcherUri) {
                  onOpenExternal(launchInfo.launcherUri);
                } else if (launchInfo.storeUrl) {
                  onOpenExternal(launchInfo.storeUrl);
                }
              },
            },
          ]
        : []),
      {
        id: 'details',
        label: 'View Game Details',
        icon: Eye,
        run: () => {
          consoleAudio.play('CONFIRM');
          onClose(true);
          onOpenFullDetails(game.id);
        },
      },
      {
        id: 'favorite',
        label: game.isFavorite ? 'Remove from Favorites' : 'Add to Favorites',
        icon: Heart,
        run: () => {
          onToggleFavorite(game.id);
          onClose(true);
        },
      },
      {
        id: 'collections',
        label: `Add to Collection (${game.collectionIds.length})`,
        icon: FolderHeart,
        run: () => {
          consoleAudio.play('MENU_OPEN');
          setSubView('collections');
          setFocusedIdx(0);
        },
      },
      {
        id: 'platform',
        label: 'View Platform Information',
        icon: Info,
        run: () => {
          consoleAudio.play('MENU_OPEN');
          setSubView('platform_info');
          setFocusedIdx(0);
        },
      },
      {
        id: 'install',
        label: 'View Installation Information',
        icon: HardDrive,
        run: () => {
          consoleAudio.play('MENU_OPEN');
          setSubView('install_info');
          setFocusedIdx(0);
        },
      },
      {
        id: 'sync_platform',
        label: `Refresh ${game.sources[0]?.platformName || 'Platform'} Metadata`,
        icon: RefreshCw,
        run: () => {
          consoleAudio.play('CONFIRM');
          onClose(true);
          onSyncPlatform(primaryPlatformId);
        },
      },
    ];
  }, [
    game,
    launchInfo,
    primaryPlatformId,
    onClose,
    onLaunchSource,
    onOpenExternal,
    onOpenFullDetails,
    onToggleFavorite,
    onSyncPlatform,
  ]);

  useEffect(() => {
    if (!isOpen || !game || !externalNavSignal) return;
    const { dir } = externalNavSignal;

    if (subView === 'main' && menuActions.length > 0) {
      if (dir === 'up') {
        setFocusedIdx((i) => {
          const next = (i - 1 + menuActions.length) % menuActions.length;
          if (next !== i) consoleAudio.play('NAVIGATE');
          return next;
        });
      } else if (dir === 'down') {
        setFocusedIdx((i) => {
          const next = (i + 1) % menuActions.length;
          if (next !== i) consoleAudio.play('NAVIGATE');
          return next;
        });
      } else if (dir === 'confirm') {
        menuActions[focusedIdx]?.run();
      }
    } else if (subView === 'collections' && collections.length > 0) {
      if (dir === 'up') {
        setFocusedIdx((i) => {
          const next = (i - 1 + collections.length) % collections.length;
          if (next !== i) consoleAudio.play('NAVIGATE');
          return next;
        });
      } else if (dir === 'down') {
        setFocusedIdx((i) => {
          const next = (i + 1) % collections.length;
          if (next !== i) consoleAudio.play('NAVIGATE');
          return next;
        });
      } else if (dir === 'confirm') {
        const col = collections[focusedIdx];
        if (col) {
          onToggleCollectionMembership(game.id, col.id);
        }
      }
    }
  }, [externalNavSignal, isOpen, game, subView, menuActions, collections, focusedIdx, onToggleCollectionMembership]);

  if (!isOpen || !game) return null;

  const installedSource = game.sources.find((s) => Boolean(s.installPath)) || null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-md p-4 select-none"
      onClick={() => onClose(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Game Options"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ugl-animate-modal w-full max-w-md rounded-3xl bg-[#0C1628]/96 backdrop-blur-2xl border border-white/20 shadow-[0_28px_70px_rgba(0,0,0,0.95)] overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-widest text-sky-300">
              Game Options
            </div>
            <div
              title={game.title}
              className="text-base font-extrabold text-white leading-snug pr-2 pb-0.5 break-words line-clamp-2"
            >
              {game.title}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (subView === 'main') {
                onClose(false);
              } else {
                consoleAudio.play('BACK');
                setSubView('main');
              }
            }}
            className="p-2 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {subView === 'main' && (
          <div className="p-3 space-y-1">
            {menuActions.map((act, idx) => {
              const Icon = act.icon;
              const focused = idx === focusedIdx;
              return (
                <button
                  key={act.id}
                  type="button"
                  onMouseEnter={() => setFocusedIdx(idx)}
                  onClick={act.run}
                  className={`w-full flex items-center gap-3.5 px-4 py-3 rounded-2xl text-sm font-semibold text-left transition cursor-pointer ${
                    focused
                      ? 'bg-white text-slate-950 shadow-lg'
                      : 'text-slate-200 hover:bg-white/[0.08]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{act.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {subView === 'collections' && (
          <div className="p-4 space-y-2">
            <div className="text-xs text-slate-400 px-1 mb-2">
              Toggle curated collections for this game:
            </div>
            {collections.map((col, idx) => {
              const assigned = game.collectionIds.includes(col.id);
              const focused = idx === focusedIdx;
              return (
                <button
                  key={col.id}
                  type="button"
                  onMouseEnter={() => setFocusedIdx(idx)}
                  onClick={() => onToggleCollectionMembership(game.id, col.id)}
                  className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl text-xs font-bold transition cursor-pointer ${
                    focused
                      ? 'bg-white text-slate-950'
                      : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]'
                  }`}
                >
                  <span>{col.name}</span>
                  {assigned && <Check className="w-4 h-4 text-emerald-500" />}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setSubView('main')}
              className="w-full mt-2 py-2.5 rounded-xl bg-white/[0.08] text-xs font-semibold text-slate-200 cursor-pointer"
            >
              Back to Options
            </button>
          </div>
        )}

        {subView === 'platform_info' && (
          <div className="p-5 space-y-3 text-xs">
            {game.sources.map((src) => (
              <div
                key={src.sourceId}
                className="p-3.5 rounded-2xl bg-white/[0.06] border border-white/10 space-y-1.5"
              >
                <div className="flex items-center gap-2 font-bold text-white text-sm">
                  <PlatformIcon platformId={src.platformId} size="xs" />
                  <span>{src.platformName}</span>
                </div>
                <div className="text-slate-300">
                  <strong>Status:</strong> {src.ownershipStatus} • {src.installationStatus}
                </div>
                <div className="text-slate-400">
                  <strong>Provenance:</strong> {src.ownershipEvidence}
                </div>
                <div className="text-slate-400 font-mono text-[11px]">
                  Platform ID: {src.platformGameId}
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setSubView('main')}
              className="w-full py-2.5 rounded-xl bg-white/[0.1] text-white font-semibold cursor-pointer"
            >
              Back
            </button>
          </div>
        )}

        {subView === 'install_info' && (
          <div className="p-5 space-y-3 text-xs">
            {installedSource?.installPath ? (
              <div className="p-4 rounded-2xl bg-white/[0.06] border border-white/10 space-y-2.5">
                <div className="text-emerald-300 font-bold">Verified Local Installation</div>
                <div className="text-slate-400">Directory:</div>
                <code className="block text-[11px] text-sky-200 break-all bg-black/40 p-2.5 rounded-xl">
                  {installedSource.installPath}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenExternal(installedSource.installPath!);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-slate-950 font-bold cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Browse Local Files</span>
                </button>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-white/[0.06] border border-white/10 text-slate-300 leading-relaxed">
                This game is currently <strong>Not Installed</strong> on local drives. You can
                install it through its official storefront launcher ({game.sources[0]?.platformName || 'Storefront'}).
              </div>
            )}
            <button
              type="button"
              onClick={() => setSubView('main')}
              className="w-full py-2.5 rounded-xl bg-white/[0.1] text-white font-semibold cursor-pointer"
            >
              Back
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
