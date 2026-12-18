import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  FileCheck2,
  FolderSearch,
  GitMerge,
  HardDrive,
  History,
  Info,
  Layers,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Terminal,
  XCircle,
} from 'lucide-react';
import {
  AuditTrailEntry,
  FilesystemEntryCheck,
  GameEntry,
  PlatformCapabilityReport,
  ReviewQueueItem,
  SyncReport,
} from '../types/models';
import { LibraryTruthSummary } from '../engine/libraryTruthEngine';
import { PLATFORM_COLORS } from './PlatformBadge';

interface LibraryTruthCenterViewProps {
  truthSummary: LibraryTruthSummary;
  games: GameEntry[];
  platforms: PlatformCapabilityReport[];
  syncHistory: SyncReport[];
  auditTrail: AuditTrailEntry[];
  filesystemChecks: FilesystemEntryCheck[];
  isCheckingFilesystem: boolean;
  onRecheckFilesystem: () => void;
  onResolveReviewItem: (
    item: ReviewQueueItem,
    decision: 'approved' | 'rejected' | 'deferred',
    note?: string
  ) => void;
  onUndoMerge: (auditEntryId: string) => void;
  onInspectGame: (gameId: string) => void;
}

type QueueFilterTab =
  | 'unresolved'
  | 'missing_install_directory'
  | 'potential_duplicate_edition'
  | 'missing_executable_path'
  | 'metadata_encoding'
  | 'resolved';

const CATEGORY_LABELS: Record<string, string> = {
  missing_install_directory: 'Missing Install Folder',
  missing_executable_path: 'Discovered Executable (.exe)',
  potential_duplicate_edition: 'Cross-Store Edition / Duplicate',
  uncertain_local_ownership: 'Unverified Local Folder Ownership',
  subscription_expiration_check: 'Subscription Access Check',
  title_encoding_artifact: 'Title Encoding Artifact',
  missing_core_metadata: 'Metadata Enrichment',
  stale_platform_sync: 'Stale Platform Sync',
};

export const LibraryTruthCenterView: React.FC<LibraryTruthCenterViewProps> = ({
  truthSummary,
  games,
  platforms,
  syncHistory,
  auditTrail,
  filesystemChecks,
  isCheckingFilesystem,
  onRecheckFilesystem,
  onResolveReviewItem,
  onUndoMerge,
  onInspectGame,
}) => {
  const [activeQueueTab, setActiveQueueTab] = useState<QueueFilterTab>('unresolved');
  const [expandedEvidenceIds, setExpandedEvidenceIds] = useState<Record<string, boolean>>({});
  const [activeSubSection, setActiveSubSection] = useState<'queue' | 'provenance' | 'audit'>(
    'queue'
  );

  const gameMap = useMemo(() => {
    const map = new Map<string, GameEntry>();
    for (const g of games) {
      map.set(g.id, g);
      map.set(g.canonicalGameId, g);
    }
    return map;
  }, [games]);

  const counts = useMemo(() => {
    const all = truthSummary.reviewQueue;
    const unresolved = all.filter((i) => i.resolutionStatus === 'unresolved');
    return {
      unresolved: unresolved.length,
      missing_install_directory: unresolved.filter(
        (i) => i.category === 'missing_install_directory'
      ).length,
      potential_duplicate_edition: unresolved.filter(
        (i) =>
          i.category === 'potential_duplicate_edition' ||
          i.category === 'uncertain_local_ownership'
      ).length,
      missing_executable_path: unresolved.filter(
        (i) => i.category === 'missing_executable_path'
      ).length,
      metadata_encoding: unresolved.filter(
        (i) =>
          i.category === 'title_encoding_artifact' || i.category === 'missing_core_metadata'
      ).length,
      resolved: all.filter((i) => i.resolutionStatus !== 'unresolved').length,
    };
  }, [truthSummary.reviewQueue]);

  const filteredQueue = useMemo(() => {
    const items = truthSummary.reviewQueue;
    switch (activeQueueTab) {
      case 'unresolved':
        return items.filter((i) => i.resolutionStatus === 'unresolved');
      case 'missing_install_directory':
        return items.filter(
          (i) => i.resolutionStatus === 'unresolved' && i.category === 'missing_install_directory'
        );
      case 'potential_duplicate_edition':
        return items.filter(
          (i) =>
            i.resolutionStatus === 'unresolved' &&
            (i.category === 'potential_duplicate_edition' ||
              i.category === 'uncertain_local_ownership')
        );
      case 'missing_executable_path':
        return items.filter(
          (i) => i.resolutionStatus === 'unresolved' && i.category === 'missing_executable_path'
        );
      case 'metadata_encoding':
        return items.filter(
          (i) =>
            i.resolutionStatus === 'unresolved' &&
            (i.category === 'title_encoding_artifact' || i.category === 'missing_core_metadata')
        );
      case 'resolved':
        return items.filter((i) => i.resolutionStatus !== 'unresolved');
      default:
        return items;
    }
  }, [truthSummary.reviewQueue, activeQueueTab]);

  const toggleEvidence = (id: string) => {
    setExpandedEvidenceIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const getPrimaryActionLabel = (item: ReviewQueueItem): string => {
    switch (item.proposedActionType) {
      case 'mark_source_not_installed':
        return 'Approve: Mark Not Installed (Preserve Ownership)';
      case 'merge_games':
        return 'Approve Merge (Reversible)';
      case 'assign_discovered_executable':
        return 'Link Verified Executable (.exe)';
      case 'clean_corrupted_title':
        return 'Approve Clean Title';
      case 'backfill_metadata_from_cache':
        return 'Apply Verified Metadata';
      default:
        return 'Approve Suggestion';
    }
  };

  const getRejectActionLabel = (item: ReviewQueueItem): string => {
    if (item.category === 'potential_duplicate_edition') {
      return 'Keep Separate';
    }
    return 'Dismiss / Keep As-Is';
  };

  const { metrics } = truthSummary;
  const completeMetadataGames = Math.max(
    0,
    metrics.totalCanonicalGames -
      Math.max(metrics.missingCoverCount, metrics.missingDeveloperCount)
  );

  return (
    <div className="space-y-6 pb-10">
      {/* Top Command Banner */}
      <div className="ugl-panel rounded-2xl p-6 relative overflow-hidden">
        <div
          className="absolute inset-0 pointer-events-none opacity-30"
          style={{
            background:
              'radial-gradient(circle at 88% 20%, rgba(16, 185, 129, 0.16), transparent 45%), radial-gradient(circle at 12% 80%, rgba(56, 189, 248, 0.12), transparent 50%)',
          }}
        />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="space-y-2 max-w-3xl">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                <ShieldCheck className="w-3.5 h-3.5" />
                Library Truth & Provenance Center
              </span>
              <span className="text-xs text-slate-400 ugl-mono">
                {truthSummary.unresolvedCount} Unresolved · {truthSummary.resolvedCount} Resolved
              </span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white ugl-display tracking-tight">
              Deterministic Data Integrity & Non-Destructive Review Queue
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Every game, ownership record, installation directory, and executable launch target is
              verified against local storefront databases and Windows filesystem checks. Potential
              duplicates, edition pairs, and missing folders are surfaced as{' '}
              <span className="text-white font-medium">explicit review suggestions</span>—never
              merged or deleted automatically.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onRecheckFilesystem}
              disabled={isCheckingFilesystem}
              className="ugl-btn-primary px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 shadow-lg cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${isCheckingFilesystem ? 'animate-spin' : ''}`}
              />
              {isCheckingFilesystem ? 'Scanning Disk Paths...' : 'Recheck All Disk Paths'}
            </button>
          </div>
        </div>

        {/* Scorecard Grid */}
        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3.5 mt-6">
          {/* Card 1: Overall Trust Score */}
          <div className="ugl-card rounded-xl p-4 border border-white/10">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Overall Library Trust</span>
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white ugl-mono">
                {metrics.overallTrustScorePercent}%
              </span>
              <span className="text-[11px] text-emerald-400 font-medium">Verified</span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              {metrics.totalCanonicalGames} canonical games · {metrics.totalPlatformSources} store
              records
            </p>
          </div>

          {/* Card 2: Account Entitlements */}
          <div className="ugl-card rounded-xl p-4 border border-white/10">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Account Entitlements</span>
              <Database className="w-4 h-4 text-sky-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white ugl-mono">
                {metrics.verifiedAccountSourcesCount}
                <span className="text-sm text-slate-400 font-normal">
                  /{metrics.totalPlatformSources}
                </span>
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              {metrics.localManifestOnlySourcesCount} local folder · {metrics.manualSourcesCount}{' '}
              manual
            </p>
          </div>

          {/* Card 3: Filesystem Install Verification */}
          <div className="ugl-card rounded-xl p-4 border border-white/10">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Disk Install Paths</span>
              <HardDrive
                className={`w-4 h-4 ${
                  metrics.missingInstallDirCount > 0 ? 'text-amber-400' : 'text-emerald-400'
                }`}
              />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white ugl-mono">
                {metrics.installedSourcesVerifiedCount}
                <span className="text-sm text-slate-400 font-normal">
                  /{metrics.installedSourcesTotalCount}
                </span>
              </span>
              {metrics.missingInstallDirCount > 0 ? (
                <span className="text-[11px] text-amber-300 font-medium">
                  {metrics.missingInstallDirCount} missing on disk
                </span>
              ) : (
                <span className="text-[11px] text-emerald-400 font-medium">All verified</span>
              )}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              {filesystemChecks.length} installation paths inspected
            </p>
          </div>

          {/* Card 4: Launch Target Breakdown */}
          <div className="ugl-card rounded-xl p-4 border border-white/10">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Launch Target Modes</span>
              <Terminal className="w-4 h-4 text-indigo-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white ugl-mono">
                {metrics.directExeVerifiedCount}
              </span>
              <span className="text-[11px] text-indigo-300 font-medium">Direct .exe</span>
              <span className="text-slate-500">·</span>
              <span className="text-sm font-semibold text-sky-300 ugl-mono">
                {metrics.launcherUriVerifiedCount}
              </span>
              <span className="text-[11px] text-sky-300">Launcher URI</span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              Clearly separates direct binaries vs protocol URIs
            </p>
          </div>

          {/* Card 5: Metadata & Curation */}
          <div className="ugl-card rounded-xl p-4 border border-white/10">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Core Metadata Coverage</span>
              <Sparkles className="w-4 h-4 text-violet-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white ugl-mono">
                {completeMetadataGames}
                <span className="text-sm text-slate-400 font-normal">
                  /{metrics.totalCanonicalGames}
                </span>
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              {metrics.missingCoverCount} missing cover · {metrics.missingDeveloperCount} missing
              studio
            </p>
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSubSection('queue')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
              activeSubSection === 'queue'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40 shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Layers className="w-4 h-4" />
            Review Queue
            <span className="px-2 py-0.5 rounded-full text-[11px] bg-amber-500/20 text-amber-300 border border-amber-500/30 ugl-mono">
              {counts.unresolved}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubSection('provenance')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
              activeSubSection === 'provenance'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40 shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <FolderSearch className="w-4 h-4" />
            Storefront Sync & Disk Provenance
          </button>

          <button
            type="button"
            onClick={() => setActiveSubSection('audit')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
              activeSubSection === 'audit'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40 shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <History className="w-4 h-4" />
            Audit Trail & Reversible Merges
            <span className="px-2 py-0.5 rounded-full text-[11px] bg-white/10 text-slate-300 ugl-mono">
              {auditTrail.length}
            </span>
          </button>
        </div>
      </div>

      {/* SECTION 1: INTERACTIVE REVIEW QUEUE */}
      {activeSubSection === 'queue' && (
        <div className="space-y-4">
          {/* Category Filter Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                {
                  id: 'unresolved',
                  label: 'All Unresolved',
                  count: counts.unresolved,
                },
                {
                  id: 'missing_install_directory',
                  label: 'Missing Install Paths',
                  count: counts.missing_install_directory,
                },
                {
                  id: 'potential_duplicate_edition',
                  label: 'Duplicates & Editions',
                  count: counts.potential_duplicate_edition,
                },
                {
                  id: 'missing_executable_path',
                  label: 'Discovered Executables (.exe)',
                  count: counts.missing_executable_path,
                },
                {
                  id: 'metadata_encoding',
                  label: 'Title & Metadata Fixes',
                  count: counts.metadata_encoding,
                },
                {
                  id: 'resolved',
                  label: 'Resolved & Deferred',
                  count: counts.resolved,
                },
              ] as Array<{ id: QueueFilterTab; label: string; count: number }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveQueueTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-2 transition-all cursor-pointer ${
                  activeQueueTab === tab.id
                    ? 'bg-white/15 text-white border border-white/25'
                    : 'bg-white/5 text-slate-400 hover:text-slate-200 border border-white/5'
                }`}
              >
                <span>{tab.label}</span>
                <span className="px-1.5 py-0.2 rounded text-[11px] bg-black/40 text-slate-300 ugl-mono">
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {filteredQueue.length === 0 ? (
            <div className="ugl-panel rounded-2xl p-10 text-center space-y-3">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
              <h3 className="text-lg font-semibold text-white">
                No Review Items in This Category
              </h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                All items in this view have been resolved or verified against your local disk and
                storefront databases. Decisions persist across restarts and syncs unless the
                underlying disk or entitlement evidence changes.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {filteredQueue.map((item) => {
                const isExpanded = Boolean(expandedEvidenceIds[item.issueId]);
                const affectedGames = item.affectedGameIds
                  .map((id) => gameMap.get(id))
                  .filter((g): g is GameEntry => Boolean(g));

                return (
                  <div
                    key={item.issueId}
                    className="ugl-panel rounded-2xl p-5 border border-white/10 hover:border-white/20 transition-all"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                      <div className="space-y-2 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {/* Severity Badge */}
                          {item.severity === 'high' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              <AlertTriangle className="w-3 h-3" />
                              High Priority
                            </span>
                          ) : item.severity === 'medium' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                              <GitMerge className="w-3 h-3" />
                              Review Suggestion
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                              <Info className="w-3 h-3" />
                              Verified Discovery
                            </span>
                          )}

                          {/* Category Chip */}
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-white/8 text-slate-200 border border-white/10">
                            {CATEGORY_LABELS[item.category] || item.category}
                          </span>

                          {item.evidenceChangedSinceDecision && (
                            <span className="px-2 py-0.5 rounded text-[10px] uppercase tracking-wider ugl-mono bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              Re-evaluated (Evidence Changed)
                            </span>
                          )}

                          {/* Status Chip if resolved/deferred */}
                          {item.resolutionStatus !== 'unresolved' && (
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wider ${
                                item.resolutionStatus === 'approved'
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                  : item.resolutionStatus === 'rejected'
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              }`}
                            >
                              {item.resolutionStatus === 'rejected'
                                ? 'Kept Separate / Dismissed'
                                : item.resolutionStatus}
                            </span>
                          )}
                        </div>

                        <h3 className="text-base font-bold text-white">{item.title}</h3>
                        <p className="text-xs text-slate-300 leading-relaxed">{item.summary}</p>

                        {/* Proposed Action Box */}
                        <div className="mt-2 p-3 rounded-xl bg-black/35 border border-white/8 flex items-start gap-2.5">
                          <FileCheck2 className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                          <div className="text-xs text-slate-300">
                            <span className="font-semibold text-sky-300">Proposed Action: </span>
                            {item.proposedActionLabel}
                          </div>
                        </div>

                        {/* Affected Games Quick Links */}
                        {affectedGames.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <span className="text-[11px] text-slate-400">Affected entries:</span>
                            {affectedGames.map((g) => (
                              <button
                                key={g.id}
                                type="button"
                                onClick={() => onInspectGame(g.id)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 transition-colors cursor-pointer"
                              >
                                <Eye className="w-3 h-3 text-sky-400" />
                                <span>{g.title}</span>
                                <span className="text-[10px] text-slate-400 ugl-mono">
                                  ({g.sources.map((s) => PLATFORM_COLORS[s.platformId]?.short || s.platformId).join(', ')})
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Action Buttons Column */}
                      <div className="flex flex-wrap lg:flex-col items-stretch gap-2 shrink-0 min-w-[240px]">
                        {item.resolutionStatus === 'unresolved' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onResolveReviewItem(item, 'approved')}
                              className="ugl-btn-primary px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {getPrimaryActionLabel(item)}
                            </button>

                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => onResolveReviewItem(item, 'rejected')}
                                className="ugl-btn-ghost px-3 py-1.5 rounded-xl text-xs font-medium text-rose-200 hover:bg-rose-500/15 border border-rose-500/25 flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                {getRejectActionLabel(item)}
                              </button>

                              <button
                                type="button"
                                onClick={() => onResolveReviewItem(item, 'deferred')}
                                className="ugl-btn-ghost px-3 py-1.5 rounded-xl text-xs font-medium text-amber-200 hover:bg-amber-500/15 border border-amber-500/25 flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <Clock className="w-3.5 h-3.5" />
                                Defer
                              </button>
                            </div>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onResolveReviewItem(item, 'approved')}
                            className="ugl-btn-ghost px-3.5 py-2 rounded-xl text-xs font-medium text-slate-200 border border-white/15 flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            Apply Proposed Fix Now
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => toggleEvidence(item.issueId)}
                          className="px-3 py-1.5 rounded-xl text-[11px] font-medium text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 transition-colors text-center cursor-pointer"
                        >
                          {isExpanded ? 'Hide Provenance Evidence' : 'Inspect Provenance Evidence'}
                        </button>
                      </div>
                    </div>

                    {/* Collapsible Evidence Drawer */}
                    {isExpanded && (
                      <div className="mt-4 pt-4 border-t border-white/10 space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span className="font-semibold uppercase tracking-wider text-slate-300">
                            Deterministic Evidence & Provenance
                          </span>
                          <span className="ugl-mono">
                            Signature: {item.evidenceSignature.slice(0, 64)}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {item.evidence.map((evLine, idx) => (
                            <div
                              key={idx}
                              className="p-2.5 rounded-lg bg-black/40 border border-white/8 text-xs font-mono text-slate-200 break-all"
                            >
                              • {evLine}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: STOREFRONT SYNC & DISK PROVENANCE MATRIX */}
      {activeSubSection === 'provenance' && (
        <div className="space-y-6">
          <div className="ugl-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">
                  Platform Connector Provenance & Completeness
                </h3>
                <p className="text-xs text-slate-400">
                  Distinguishes complete account libraries (owned + uninstalled) from local
                  installation-only connectors.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400 uppercase text-[11px]">
                    <th className="py-2.5 px-3">Storefront</th>
                    <th className="py-2.5 px-3">Account / Identity</th>
                    <th className="py-2.5 px-3">Completeness</th>
                    <th className="py-2.5 px-3">Imported Copies</th>
                    <th className="py-2.5 px-3">Last Successful Sync</th>
                    <th className="py-2.5 px-3">Latest Sync Metrics</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {platforms
                    .filter((p) => p.importedGamesCount > 0 || p.authStatus === 'authenticated')
                    .map((p) => {
                      const latestSync = syncHistory.find((s) => s.platformId === p.platformId);
                      const isComplete =
                        p.isCompleteData ||
                        latestSync?.isCompleteData ||
                        p.capabilityLabel === 'Full supported import';
                      return (
                        <tr key={p.platformId} className="hover:bg-white/5">
                          <td className="py-3 px-3 font-semibold text-white">
                            {p.platformName}
                          </td>
                          <td className="py-3 px-3 text-slate-300 ugl-mono">
                            {p.accountDisplayName || p.accountId || 'Local Scanner'}
                          </td>
                          <td className="py-3 px-3">
                            {isComplete ? (
                              <span className="px-2 py-0.5 rounded-full text-[11px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                Complete (Owned + Installed)
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[11px] bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                Partial (Installed Manifests Only)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 font-bold text-white ugl-mono">
                            {p.importedGamesCount}
                          </td>
                          <td className="py-3 px-3 text-slate-400 ugl-mono">
                            {p.lastSuccessfulSyncAt
                              ? new Date(p.lastSuccessfulSyncAt).toLocaleString()
                              : 'Loaded from SQLite'}
                          </td>
                          <td className="py-3 px-3 text-slate-300 ugl-mono">
                            {latestSync
                              ? `Found ${latestSync.gamesFound} · +${latestSync.gamesAdded} new · ~${latestSync.gamesUpdated} upd · ${latestSync.gamesSkipped ?? 0} unch`
                              : p.retrievalMethodDescription}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Live Filesystem Verification Table */}
          <div className="ugl-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">
                  Live Windows Filesystem Verification ({filesystemChecks.length} Installed Copies)
                </h3>
                <p className="text-xs text-slate-400">
                  Verifies every installation directory and distinguishes direct executable (.exe)
                  launch from launcher protocol URI launch.
                </p>
              </div>
              <button
                type="button"
                onClick={onRecheckFilesystem}
                className="ugl-btn-ghost px-3 py-1.5 rounded-lg text-xs font-medium border border-white/15 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Recheck Now
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400 uppercase text-[11px]">
                    <th className="py-2.5 px-3">Game</th>
                    <th className="py-2.5 px-3">Platform</th>
                    <th className="py-2.5 px-3">Install Folder Status</th>
                    <th className="py-2.5 px-3">Launch Mechanism</th>
                    <th className="py-2.5 px-3">Verified Path / Discovered Binary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filesystemChecks.map((chk) => {
                    const game = gameMap.get(chk.gameId);
                    const source = game?.sources.find((s) => s.sourceId === chk.sourceId);
                    return (
                      <tr key={chk.sourceId} className="hover:bg-white/5">
                        <td className="py-3 px-3 font-semibold text-white">
                          <button
                            type="button"
                            onClick={() => onInspectGame(game?.id || chk.gameId)}
                            className="hover:text-sky-300 text-left cursor-pointer"
                          >
                            {game?.title || chk.gameId}
                          </button>
                        </td>
                        <td className="py-3 px-3 text-slate-300">
                          {PLATFORM_COLORS[chk.platformId]?.short || chk.platformId}
                        </td>
                        <td className="py-3 px-3">
                          {chk.installPathExists ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              <CheckCircle2 className="w-3 h-3" />
                              Directory Exists
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-amber-500/20 text-amber-300 border border-amber-500/40">
                              <AlertTriangle className="w-3 h-3" />
                              Missing on Disk
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          {chk.executablePathExists ? (
                            <span className="px-2 py-0.5 rounded text-[11px] bg-indigo-500/20 text-indigo-200 border border-indigo-500/30">
                              Direct Executable (.exe)
                            </span>
                          ) : source?.launchUri ? (
                            <span className="px-2 py-0.5 rounded text-[11px] bg-sky-500/15 text-sky-200 border border-sky-500/30">
                              Launcher Protocol URI
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded text-[11px] bg-white/10 text-slate-300">
                              Folder Only
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-300 ugl-mono text-[11px] break-all">
                          {chk.executablePathExists
                            ? chk.executablePath
                            : chk.discoveredExecutables.length > 0
                            ? `Discovered: ${chk.discoveredExecutables[0]}`
                            : chk.installPath || 'None'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: AUDIT TRAIL & REVERSIBLE MERGE LOG */}
      {activeSubSection === 'audit' && (
        <div className="ugl-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-white">
                Audit Trail & Reversible Operations Log
              </h3>
              <p className="text-xs text-slate-400">
                Every review decision, merge, split, status correction, and portable import is
                recorded with full provenance. Merges include a pre-merge snapshot for 1-click
                reversal.
              </p>
            </div>
          </div>

          {auditTrail.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No manual review or merge operations have been recorded yet. Approve, reject, or
              defer an item in the Review Queue to see its audit record here.
            </div>
          ) : (
            <div className="space-y-3">
              {auditTrail.map((entry) => {
                const canUndo =
                  entry.operation === 'merge_games' &&
                  entry.isReversible &&
                  !entry.reversedAt &&
                  Boolean(entry.beforeSnapshot);

                return (
                  <div
                    key={entry.id}
                    className="p-4 rounded-xl bg-black/35 border border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded text-[10px] uppercase font-semibold tracking-wider bg-sky-500/15 text-sky-300 border border-sky-500/30 ugl-mono">
                          {entry.operation}
                        </span>
                        <span className="text-[11px] text-slate-400 ugl-mono">
                          {new Date(entry.timestamp).toLocaleString()}
                        </span>
                        {entry.reversedAt && (
                          <span className="px-2 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            Reverted at {new Date(entry.reversedAt).toLocaleTimeString()}
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-medium text-white">{entry.summary}</div>
                      {entry.targetGameIds && entry.targetGameIds.length > 0 && (
                        <div className="text-[11px] text-slate-400 ugl-mono">
                          Target IDs: {entry.targetGameIds.join(', ')}
                        </div>
                      )}
                    </div>

                    {canUndo && (
                      <button
                        type="button"
                        onClick={() => onUndoMerge(entry.id)}
                        className="ugl-btn-ghost px-3.5 py-2 rounded-xl text-xs font-semibold text-amber-200 hover:bg-amber-500/20 border border-amber-500/35 flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Undo Merge & Restore Entries
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
