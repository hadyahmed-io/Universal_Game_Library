import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  HardDrive,
  Info,
  KeyRound,
  Layers,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AppSettings,
  InstallationStatus,
  OwnershipStatus,
  PlatformCapabilityReport,
  PlatformId,
} from '../types/models';
import {
  CapabilityBadge,
  PLATFORM_COLORS,
  PlatformPill,
  PlatformIcon,
  SyncStatusBadge,
} from './PlatformBadge';

interface ConnectedPlatformsViewProps {
  platforms: PlatformCapabilityReport[];
  settings: AppSettings;
  syncingPlatformId: PlatformId | 'all' | null;
  onSyncPlatform: (platformId: PlatformId) => void;
  onSyncAll: () => void;
  onConnectAccount: (platformId: PlatformId, creds: Record<string, string>) => Promise<void>;
  onDisconnectAccount: (platformId: PlatformId, removeImportedGames: boolean) => void;
  onImportManualRecords: (records: unknown[]) => void;
  onOpenExternal: (url: string) => void;
}

export const ConnectedPlatformsView: React.FC<ConnectedPlatformsViewProps> = ({
  platforms,
  settings,
  syncingPlatformId,
  onSyncPlatform,
  onSyncAll,
  onConnectAccount,
  onDisconnectAccount,
  onImportManualRecords,
  onOpenExternal,
}) => {
  const [viewMode, setViewMode] = useState<'cards' | 'matrix'>('cards');
  const [filterTier, setFilterTier] = useState<'all' | 'active' | 'supported'>('all');
  const [expandedLimitations, setExpandedLimitations] = useState<Record<string, boolean>>({});

  const [connectModalPlatform, setConnectModalPlatform] =
    useState<PlatformCapabilityReport | null>(null);
  const [disconnectModalPlatform, setDisconnectModalPlatform] =
    useState<PlatformCapabilityReport | null>(null);
  const [removeOnDisconnect, setRemoveOnDisconnect] = useState(false);

  // Connect Account inputs
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [accountIdInput, setAccountIdInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [connectError, setConnectError] = useState('');

  // Manual / JSON Import Modal
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualPlatform, setManualPlatform] = useState<PlatformId>('xbox');
  const [manualOwnership, setManualOwnership] = useState<OwnershipStatus>('subscription');
  const [manualInstall, setManualInstall] = useState<InstallationStatus>('not_installed');
  const [manualSubProvider, setManualSubProvider] = useState('Xbox Game Pass for PC');
  const [manualSubStatus, setManualSubStatus] = useState<'active' | 'expired'>('active');
  const [manualDev, setManualDev] = useState('');
  const [manualGenres, setManualGenres] = useState('RPG, Action');
  const [jsonPasteText, setJsonPasteText] = useState('');
  const [importNotice, setImportNotice] = useState('');

  const maskAccount = (acc?: string) => {
    if (!acc) return 'Not linked';
    if (!settings.privacyHideAccountIds) return acc;
    if (acc.length <= 6) return '•••';
    return `${acc.slice(0, 3)}••••${acc.slice(-3)}`;
  };

  const totalImportedCopies = platforms.reduce((s, p) => s + p.importedGamesCount, 0);
  const totalUninstalledCopies = platforms.reduce((s, p) => s + p.uninstalledGamesCount, 0);
  const totalInstalledCopies = platforms.reduce((s, p) => s + p.installedGamesCount, 0);
  const livePlatformsCount = platforms.filter((p) => p.importedGamesCount > 0).length;

  const filteredPlatforms = platforms.filter((p) => {
    if (filterTier === 'active') return p.importedGamesCount > 0 || Boolean(p.accountId);
    if (filterTier === 'supported') return p.capabilityLabel !== 'Unsupported';
    return true;
  });

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connectModalPlatform) return;
    setConnectError('');
    try {
      await onConnectAccount(connectModalPlatform.platformId, {
        apiKey: apiKeyInput.trim(),
        accountId: accountIdInput.trim() || `${connectModalPlatform.platformId}_connected`,
        accountDisplayName:
          displayNameInput.trim() ||
          accountIdInput.trim() ||
          `${connectModalPlatform.platformName} Account`,
      });
      setConnectModalPlatform(null);
      setApiKeyInput('');
      setAccountIdInput('');
      setDisplayNameInput('');
    } catch (err: any) {
      setConnectError(err?.message || String(err));
    }
  };

  const handleManualAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (jsonPasteText.trim()) {
      try {
        const parsed = JSON.parse(jsonPasteText);
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        onImportManualRecords(arr);
        setImportNotice(`Imported ${arr.length} record(s) into local SQLite database.`);
        setJsonPasteText('');
        setTimeout(() => {
          setImportNotice('');
          setShowManualModal(false);
        }, 1200);
        return;
      } catch (err: any) {
        setImportNotice(`JSON Parse Error: ${err?.message}`);
        return;
      }
    }

    if (!manualTitle.trim()) return;
    onImportManualRecords([
      {
        title: manualTitle.trim(),
        platformId: manualPlatform,
        ownershipStatus: manualOwnership,
        installationStatus: manualInstall,
        developer: manualDev.trim() || undefined,
        genres: manualGenres
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean),
        subscriptionProvider:
          manualOwnership === 'subscription' || manualOwnership === 'subscription_expired'
            ? manualSubProvider
            : undefined,
        subscriptionStatus:
          manualOwnership === 'subscription_expired' ? 'expired' : manualSubStatus,
      },
    ]);
    setManualTitle('');
    setImportNotice('Added game entry to unified library.');
    setTimeout(() => {
      setImportNotice('');
      setShowManualModal(false);
    }, 1000);
  };

  const oauthHelperUrls: Partial<Record<PlatformId, { label: string; url: string }>> = {
    steam: {
      label: 'Get Steam Web API Key (steamcommunity.com/dev/apikey)',
      url: 'https://steamcommunity.com/dev/apikey',
    },
    epic: {
      label: 'Sign in with Epic Games OAuth2 Browser Redirect',
      url: 'https://www.epicgames.com/id/login?redirectUrl=https%3A%2F%2Fwww.epicgames.com%2Fid%2Fapi%2Fredirect%3FclientId%3D34a02cf8f4414e29b15921876da36f9a%26responseType%3Dcode',
    },
    gog: {
      label: 'Sign in with GOG OAuth2 Browser Redirect',
      url: 'https://auth.gog.com/auth?client_id=46899977096215655&redirect_uri=https%3A%2F%2Fembed.gog.com%2Fon_login_success%3Forigin%3Dclient&response_type=code&layout=client2',
    },
    itch: {
      label: 'Generate itch.io API Key (itch.io/user/settings/api-keys)',
      url: 'https://itch.io/user/settings/api-keys',
    },
  };

  return (
    <div className="space-y-6">
      {/* Executive Header & Storefront Distribution Telemetry */}
      <div className="ugl-surface-elevated rounded-2xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-widest text-indigo-400">
                LibraryIntegrationEngine • Storefront Connectors
              </span>
            </div>
            <h2 className="text-2xl font-extrabold text-white tracking-tight">
              Connected Platforms & Integration Command Center
            </h2>
            <p className="text-xs text-slate-400 mt-1 max-w-3xl">
              Manage authenticated gaming accounts, inspect local launcher cache discovery, and
              synchronize both installed and uninstalled titles across all supported ecosystems.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-xl bg-[#050E1A] p-1 border border-white/[0.07]">
              <button
                onClick={() => setViewMode('cards')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-[#087BFF] text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Connector Modules
              </button>
              <button
                onClick={() => setViewMode('matrix')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  viewMode === 'matrix'
                    ? 'bg-[#087BFF] text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Capability Matrix
              </button>
            </div>

            <button
              onClick={() => setShowManualModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 border border-white/10 text-xs font-semibold transition cursor-pointer"
            >
              <PlusCircle className="w-4 h-4 text-emerald-400" />
              Import JSON / Manual Entry
            </button>

            <button
              onClick={onSyncAll}
              disabled={syncingPlatformId !== null}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#087BFF] hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold shadow-[0_8px_20px_-4px_rgba(99,102,241,0.5)] transition cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${syncingPlatformId === 'all' ? 'animate-spin' : ''}`}
              />
              Sync All Connected Accounts
            </button>
          </div>
        </div>

        {/* Telemetry Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="bg-[#050E1A]/80 border border-white/[0.06] rounded-xl p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Active Connectors
            </div>
            <div className="text-2xl font-extrabold text-white mt-0.5">
              {livePlatformsCount}{' '}
              <span className="text-xs font-medium text-emerald-400">/ {platforms.length}</span>
            </div>
          </div>
          <div className="bg-[#050E1A]/80 border border-white/[0.06] rounded-xl p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Total Store Copies
            </div>
            <div className="text-2xl font-extrabold text-white mt-0.5">{totalImportedCopies}</div>
          </div>
          <div className="bg-[#050E1A]/80 border border-white/[0.06] rounded-xl p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Owned (Not Installed)
            </div>
            <div className="text-2xl font-extrabold text-emerald-400 mt-0.5">
              {totalUninstalledCopies}
            </div>
          </div>
          <div className="bg-[#050E1A]/80 border border-white/[0.06] rounded-xl p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Installed on Disk
            </div>
            <div className="text-2xl font-extrabold text-indigo-400 mt-0.5">
              {totalInstalledCopies}
            </div>
          </div>
        </div>

        {/* Storefront Proportional Share Bar */}
        {totalImportedCopies > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="font-semibold text-slate-300">
                Storefront Library Share Across Connected Accounts
              </span>
              <div className="flex flex-wrap items-center gap-3">
                {platforms
                  .filter((p) => p.importedGamesCount > 0)
                  .map((p) => (
                    <span key={p.platformId} className="inline-flex items-center gap-1.5">
                      <PlatformIcon
                        platformId={p.platformId}
                        size="xs"
                        className="shrink-0"
                      />
                      <span className="text-slate-300 font-medium">{p.platformName}:</span>
                      <strong className="text-white">{p.importedGamesCount}</strong>
                    </span>
                  ))}
              </div>
            </div>
            <div className="w-full h-2.5 rounded-full bg-[#050E1A] overflow-hidden flex border border-white/[0.07]">
              {platforms
                .filter((p) => p.importedGamesCount > 0)
                .map((p) => {
                  const pct = (p.importedGamesCount / totalImportedCopies) * 100;
                  return (
                    <div
                      key={p.platformId}
                      style={{
                        width: `${pct}%`,
                        backgroundColor: PLATFORM_COLORS[p.platformId]?.hex || '#6366f1',
                      }}
                      title={`${p.platformName}: ${p.importedGamesCount} games (${pct.toFixed(1)}%)`}
                      className="h-full first:rounded-l-full last:rounded-r-full transition-all"
                    />
                  );
                })}
            </div>
          </div>
        )}

        {/* Filter Pills for Connector Cards */}
        {viewMode === 'cards' && (
          <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
            <div className="flex items-center gap-1.5">
              {[
                { id: 'all' as const, label: `All Connectors (${platforms.length})` },
                {
                  id: 'active' as const,
                  label: `Active / Populated (${livePlatformsCount})`,
                },
                {
                  id: 'supported' as const,
                  label: `Supported Integrations (${
                    platforms.filter((p) => p.capabilityLabel !== 'Unsupported').length
                  })`,
                },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setFilterTier(tab.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    filterTier === tab.id
                      ? 'bg-white/10 text-white border border-white/15'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* View Mode: Connector Cards */}
      {viewMode === 'cards' ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filteredPlatforms.map((p) => {
            const isSyncing =
              syncingPlatformId === p.platformId || syncingPlatformId === 'all';
            const isUnsupported = p.capabilityLabel === 'Unsupported';
            const isExpanded = Boolean(expandedLimitations[p.platformId]);
            const accentHex = PLATFORM_COLORS[p.platformId]?.hex || '#6366f1';

            return (
              <div
                key={p.platformId}
                className="ugl-surface-elevated rounded-2xl p-5 flex flex-col justify-between space-y-4 relative overflow-hidden"
              >
                {/* Top Accent Line */}
                <div
                  className="absolute top-0 left-0 right-0 h-[2px] opacity-75"
                  style={{ backgroundColor: accentHex }}
                />

                <div className="space-y-4">
                  {/* Card Header */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <PlatformPill platformId={p.platformId} size="sm" />
                      <div>
                        <h3 className="text-base font-bold text-white flex items-center gap-2">
                          {p.platformName}
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/[0.05] text-slate-400 border border-white/[0.06]">
                            Tier {p.priorityTier}
                          </span>
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Identity:{' '}
                          <strong className="text-slate-200 font-mono">
                            {maskAccount(p.accountDisplayName || p.accountId)}
                          </strong>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <CapabilityBadge label={p.capabilityLabel} />
                      <SyncStatusBadge status={isSyncing ? 'syncing' : p.syncStatus} />
                    </div>
                  </div>

                  {/* Imported Games Counter Row */}
                  <div className="grid grid-cols-3 gap-2.5 bg-[#050E1A]/85 border border-white/[0.06] rounded-xl p-3 text-center">
                    <div>
                      <div className="text-lg font-extrabold text-white">
                        {p.importedGamesCount}
                      </div>
                      <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                        Total Imported
                      </div>
                    </div>
                    <div className="border-x border-white/[0.06]">
                      <div className="text-lg font-extrabold text-emerald-400">
                        {p.uninstalledGamesCount}
                      </div>
                      <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                        Uninstalled Owned
                      </div>
                    </div>
                    <div>
                      <div className="text-lg font-extrabold text-indigo-400">
                        {p.installedGamesCount}
                      </div>
                      <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                        Installed Locally
                      </div>
                    </div>
                  </div>

                  {/* Retrieval & Sync Summary */}
                  <div className="text-xs text-slate-300 space-y-1.5 bg-[#050E1A]/55 p-3.5 rounded-xl border border-white/[0.05]">
                    <div className="flex items-start gap-2">
                      <span className="text-slate-500 font-semibold shrink-0 w-24">
                        Auth Mechanism:
                      </span>
                      <span className="text-slate-200">{p.authMethodDescription}</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-slate-500 font-semibold shrink-0 w-24">
                        Discovery Source:
                      </span>
                      <span className="text-slate-300">{p.retrievalMethodDescription}</span>
                    </div>
                    {p.lastSuccessfulSyncAt && (
                      <div className="text-emerald-400 flex items-center gap-1.5 pt-1 text-[11px] font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Last verified sync: {new Date(p.lastSuccessfulSyncAt).toLocaleString()}
                      </div>
                    )}
                    {p.lastErrorMessage && (
                      <div className="text-rose-400 flex items-start gap-1.5 pt-1 text-[11px]">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{p.lastErrorMessage}</span>
                      </div>
                    )}
                  </div>

                  {/* Collapsible Known Limitations */}
                  {p.knownLimitations.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedLimitations((prev) => ({
                            ...prev,
                            [p.platformId]: !prev[p.platformId],
                          }))
                        }
                        className="w-full flex items-center justify-between text-[11px] font-semibold text-slate-400 hover:text-slate-200 py-1 transition cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5">
                          <Info className="w-3.5 h-3.5 text-amber-400" />
                          Connector Notes & Scope ({p.knownLimitations.length})
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {isExpanded && (
                        <ul className="mt-1.5 space-y-1 text-[11px] text-slate-400 bg-[#050E1A]/70 p-3 rounded-xl border border-white/[0.05] list-disc list-inside">
                          {p.knownLimitations.map((lim, i) => (
                            <li key={i}>{lim}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>

                {/* Bottom Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/[0.06]">
                  <div className="flex flex-wrap items-center gap-2">
                    {!isUnsupported && p.capabilityLabel !== 'Manual import' && (
                      <button
                        onClick={() => onSyncPlatform(p.platformId)}
                        disabled={isSyncing}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#087BFF] hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold shadow transition cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                        />
                        {p.syncStatus === 'failed' ? 'Retry Sync' : 'Sync Now'}
                      </button>
                    )}

                    {!isUnsupported && (
                      <button
                        onClick={() => {
                          setConnectModalPlatform(p);
                          setAccountIdInput(p.accountId || '');
                          setDisplayNameInput(p.accountDisplayName || '');
                          setConnectError('');
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-slate-200 border border-white/10 text-xs font-semibold transition cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
                        {p.accountId ? 'Credentials / API' : 'Connect Account'}
                      </button>
                    )}

                    <button
                      onClick={() => {
                        setManualPlatform(p.platformId);
                        setShowManualModal(true);
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-slate-200 border border-white/10 text-xs font-semibold transition cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-emerald-400" />
                      Import / Add
                    </button>
                  </div>

                  {(p.accountId || p.importedGamesCount > 0) && (
                    <button
                      onClick={() => {
                        setDisconnectModalPlatform(p);
                        setRemoveOnDisconnect(false);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 text-xs font-medium transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Disconnect
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* View Mode: Full Platform Integration Status Matrix Table */
        <div className="ugl-surface-elevated rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#050E1A] text-slate-400 border-b border-white/[0.07] uppercase tracking-wider text-[10px] font-bold">
                  <th className="py-3.5 px-4">Platform</th>
                  <th className="py-3.5 px-4">Capability Label</th>
                  <th className="py-3.5 px-4">Sync Status</th>
                  <th className="py-3.5 px-4">Uninstalled Games</th>
                  <th className="py-3.5 px-4">Ownership Verified</th>
                  <th className="py-3.5 px-4">Subscription Distinction</th>
                  <th className="py-3.5 px-4">Imported (Uninst / Inst)</th>
                  <th className="py-3.5 px-4">Last Sync</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-slate-200">
                {platforms.map((p) => (
                  <tr key={p.platformId} className="hover:bg-white/[0.03] transition">
                    <td className="py-3 px-4 font-semibold">
                      <div className="flex items-center gap-2">
                        <PlatformPill platformId={p.platformId} />
                        <span>{p.platformName}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <CapabilityBadge label={p.capabilityLabel} />
                    </td>
                    <td className="py-3 px-4">
                      <SyncStatusBadge status={p.syncStatus} />
                    </td>
                    <td className="py-3 px-4">
                      {p.supportsUninstalledGames ? (
                        <span className="text-emerald-400 font-semibold">✓ Supported</span>
                      ) : (
                        <span className="text-slate-500">Local Only</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {p.supportsOwnershipVerification ? (
                        <span className="text-emerald-400 font-semibold">✓ Verified</span>
                      ) : (
                        <span className="text-amber-400">Partial / Local</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {p.supportsSubscriptionDistinction ? (
                        <span className="text-emerald-400 font-semibold">✓ Yes</span>
                      ) : (
                        <span className="text-slate-500">N/A</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono">
                      <strong>{p.importedGamesCount}</strong> ({p.uninstalledGamesCount} uninst /{' '}
                      {p.installedGamesCount} inst)
                    </td>
                    <td className="py-3 px-4 text-slate-400">
                      {p.lastSuccessfulSyncAt
                        ? new Date(p.lastSuccessfulSyncAt).toLocaleTimeString()
                        : 'Never'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Connect Account Modal */}
      {connectModalPlatform && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg bg-[#081526] border border-white/10 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PlatformPill platformId={connectModalPlatform.platformId} size="sm" />
                <h3 className="text-base font-bold text-white">
                  Connect {connectModalPlatform.platformName}
                </h3>
              </div>
              <button
                onClick={() => setConnectModalPlatform(null)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              {connectModalPlatform.authMethodDescription}. Credentials are encrypted locally using
              Windows DPAPI (<code className="text-indigo-300">CryptProtectData</code>) and never
              logged in plaintext.
            </p>

            {oauthHelperUrls[connectModalPlatform.platformId] && (
              <button
                type="button"
                onClick={() =>
                  onOpenExternal(oauthHelperUrls[connectModalPlatform.platformId]!.url)
                }
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-200 text-xs font-semibold transition cursor-pointer"
              >
                <span>{oauthHelperUrls[connectModalPlatform.platformId]!.label}</span>
                <ExternalLink className="w-4 h-4" />
              </button>
            )}

            <form onSubmit={handleConnectSubmit} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Account ID / SteamID64 / Profile Identifier
                </label>
                <input
                  type="text"
                  value={accountIdInput}
                  onChange={(e) => setAccountIdInput(e.target.value)}
                  placeholder="e.g., 76561198000000000"
                  className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Account Display Name (Optional)
                </label>
                <input
                  type="text"
                  value={displayNameInput}
                  onChange={(e) => setDisplayNameInput(e.target.value)}
                  placeholder="e.g., PlayerOne"
                  className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Web API Key or OAuth Authorization Token (Protected via Windows DPAPI)
                </label>
                <input
                  type="password"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder="Leave blank to use local authenticated launcher cache..."
                  className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
                />
              </div>

              {connectError && (
                <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
                  {connectError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConnectModalPlatform(null)}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.06] text-slate-300 text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#087BFF] hover:bg-indigo-500 text-white text-xs font-bold transition cursor-pointer"
                >
                  Save & Synchronize Now
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Disconnect Account Modal */}
      {disconnectModalPlatform && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-[#081526] border border-white/10 rounded-2xl p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-white">
              Disconnect {disconnectModalPlatform.platformName}?
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Stored credentials and tokens for {disconnectModalPlatform.platformName} will be
              deleted immediately from the Windows DPAPI vault.
            </p>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#050E1A] border border-white/10 cursor-pointer">
              <input
                type="checkbox"
                checked={removeOnDisconnect}
                onChange={(e) => setRemoveOnDisconnect(e.target.checked)}
                className="mt-0.5 rounded border-slate-600 text-rose-600"
              />
              <div className="text-xs">
                <div className="font-semibold text-white">
                  Also remove {disconnectModalPlatform.importedGamesCount} imported game records
                </div>
                <div className="text-[11px] text-slate-400">
                  Leave unchecked to retain your cached library offline.
                </div>
              </div>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setDisconnectModalPlatform(null)}
                className="px-3.5 py-2 rounded-xl bg-white/[0.06] text-slate-300 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onDisconnectAccount(disconnectModalPlatform.platformId, removeOnDisconnect);
                  setDisconnectModalPlatform(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition cursor-pointer"
              >
                Confirm Disconnect
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual / JSON Import Modal */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-xl bg-[#081526] border border-white/10 rounded-2xl p-6 space-y-4 shadow-2xl my-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                Import Library JSON or Add Game Record
              </h3>
              <button
                onClick={() => setShowManualModal(false)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {importNotice && (
              <div className="p-3 rounded-xl bg-indigo-500/20 border border-indigo-500/40 text-indigo-200 text-xs font-medium">
                {importNotice}
              </div>
            )}

            <form onSubmit={handleManualAddSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Game Title</label>
                  <input
                    type="text"
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                    placeholder="e.g., Halo Infinite"
                    className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">Platform / Service</label>
                  <select
                    value={manualPlatform}
                    onChange={(e) => setManualPlatform(e.target.value as PlatformId)}
                    className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  >
                    <option value="xbox">Xbox App / Microsoft Store</option>
                    <option value="gamepass">Xbox Game Pass</option>
                    <option value="steam">Steam</option>
                    <option value="epic">Epic Games Store</option>
                    <option value="gog">GOG.com</option>
                    <option value="amazon">Amazon Games / Prime Gaming</option>
                    <option value="ubisoft">Ubisoft Connect</option>
                    <option value="ea">EA app</option>
                    <option value="battlenet">Battle.net</option>
                    <option value="itch">itch.io</option>
                    <option value="humble">Humble Bundle</option>
                    <option value="psn">PlayStation Network</option>
                    <option value="nintendo">Nintendo Account</option>
                    <option value="custom">Custom Local Game</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Ownership / Access Type
                  </label>
                  <select
                    value={manualOwnership}
                    onChange={(e) => setManualOwnership(e.target.value as OwnershipStatus)}
                    className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  >
                    <option value="owned">Permanently Owned</option>
                    <option value="free_claimed">Free Claimed Promotion (Owned)</option>
                    <option value="subscription">Active Subscription Catalog</option>
                    <option value="subscription_expired">Expired Subscription</option>
                    <option value="limited_offer">Limited-Time Trial / Offer</option>
                    <option value="demo">Demo / Test Server</option>
                    <option value="unknown">Unknown Ownership</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">Installation Status</label>
                  <select
                    value={manualInstall}
                    onChange={(e) => setManualInstall(e.target.value as InstallationStatus)}
                    className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  >
                    <option value="not_installed">Not Installed</option>
                    <option value="installed">Installed Locally</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>
              </div>

              {(manualOwnership === 'subscription' ||
                manualOwnership === 'subscription_expired') && (
                <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
                  <div>
                    <label className="block text-xs text-amber-200 mb-1">
                      Subscription Plan Name
                    </label>
                    <input
                      type="text"
                      value={manualSubProvider}
                      onChange={(e) => setManualSubProvider(e.target.value)}
                      className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-amber-200 mb-1">
                      Subscription Status
                    </label>
                    <select
                      value={manualSubStatus}
                      onChange={(e) =>
                        setManualSubStatus(e.target.value as 'active' | 'expired')
                      }
                      className="w-full bg-[#050E1A] border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="active">Active Subscription</option>
                      <option value="expired">Expired Subscription</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-white/[0.07]">
                <label className="block text-xs text-slate-300 mb-1">
                  Or Paste Bulk JSON Array of Game Records (Zod Schema Validated)
                </label>
                <textarea
                  rows={4}
                  value={jsonPasteText}
                  onChange={(e) => setJsonPasteText(e.target.value)}
                  placeholder='[{"title": "Forza Horizon 5", "platformId": "xbox", "ownershipStatus": "subscription", "installationStatus": "not_installed"}]'
                  className="w-full bg-[#050E1A] border border-white/10 rounded-xl p-2.5 text-xs text-white font-mono outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.06] text-slate-300 text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#087BFF] hover:bg-indigo-500 text-white text-xs font-bold transition cursor-pointer"
                >
                  Import Into Library
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
