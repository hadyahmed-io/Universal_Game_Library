import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileWarning,
  HardDrive,
  KeyRound,
  Languages,
  Loader2,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { GameEntry } from '../types/models';
import {
  buildFallbackCoverSvg,
  InstallationBadge,
  PlatformPill,
} from './PlatformBadge';
import {
  detectCrossEntryInconsistencies,
  validateLocalizationEntry,
} from '../localization/arabicQaEngine';
import {
  analyzeGameCompatibilityBridge,
  buildStructuredLocalizationError,
  buildThreeStageCompletionReport,
  buildUglLocalizationPackage,
  executeLocalizationInstallBridge,
  extractGameLocalizationBridge,
  fetchLocalizationStudioOverview,
  loadLocalizationProjectBridge,
  planLocalizationInstallBridge,
  restoreLocalizationBackupBridge,
  saveLocalizationProjectEntriesBridge,
  saveProviderSecretBridge,
  translateBatchViaExternalProviderBridge,
  upsertTranslationMemoryBridge,
  verifyGeminiApiKeyBridge,
} from '../localization/localizationBridge';
import {
  GameCompatibilityAnalysis,
  GeminiKeyVerificationStatus,
  GlossaryTerm,
  IndependentStageResult,
  LocalizationDeploymentRecord,
  LocalizationEntry,
  LocalizationProject,
  OneClickStepId,
  StructuredLocalizationError,
  ThreeStageCompletionReport,
  TranslationMemoryEntry,
} from '../localization/types';
import {
  applyValidatedTranslationToEntry,
  buildContextAwareBatchPrompt,
  buildGeminiPlaceholderRepairPrompt,
  findTranslationMemoryMatch,
} from '../localization/unityProfilesAndTranslation';
import { redactSecrets } from '../validation/schemas';

interface LocalizationStudioViewProps {
  games: GameEntry[];
  onOpenExternal: (target: string) => void;
  onShowToast: (type: 'info' | 'success' | 'error', text: string) => void;
}

const WORKFLOW_STEPS: Array<{
  id: OneClickStepId;
  label: string;
  description: string;
}> = [
  {
    id: 'analyzing_game',
    label: 'Analyzing Game',
    description: 'Inspecting engine architecture, localization resources, Arabic font support, and RTL capability.',
  },
  {
    id: 'extracting_text',
    label: 'Extracting Text',
    description: 'Reading supported dialogue, UI, and game strings while preserving context and placeholders.',
  },
  {
    id: 'translating_gemini',
    label: 'Translating with Gemini',
    description: 'Translating batches into natural, context-aware Arabic with Google Gemini, glossary, and translation memory.',
  },
  {
    id: 'validating_arabic',
    label: 'Validating Arabic',
    description: 'Verifying placeholders, formatting tags, Unicode UTF-8 encoding, grammar, and terminology consistency.',
  },
  {
    id: 'preparing_localization',
    label: 'Preparing Localization',
    description: 'Assembling validated Arabic localization files and pre-flight safety checks.',
  },
  {
    id: 'installing_localization',
    label: 'Installing Localization',
    description: 'Creating a verified SHA-256 backup before staging non-destructive localization files when safe.',
  },
  {
    id: 'verifying_result',
    label: 'Verifying Result',
    description: 'Confirming file integrity, encoding round-trip, and independent 3-stage compatibility results.',
  },
];

const PRIORITY_TARGET_IDS = new Set([
  'canon_deaths_door',
  'canon_ori_and_will_of_wisps',
  'canon_hollow_knight',
  'canon_ori_and_blind_forest',
]);

interface ActiveWorkflowProgress {
  running: boolean;
  cancelling: boolean;
  gameId: string;
  gameTitle: string;
  currentStep: OneClickStepId;
  completedSteps: OneClickStepId[];
  detailMessage: string;
  measurableCurrent: number | null;
  measurableTotal: number | null;
}

export const LocalizationStudioView: React.FC<LocalizationStudioViewProps> = ({
  games,
  onOpenExternal,
  onShowToast,
}) => {
  // Persisted overview state
  const [projectsByCanonId, setProjectsByCanonId] = useState<Record<string, LocalizationProject>>(
    {}
  );
  const [analysesByCanonId, setAnalysesByCanonId] = useState<
    Record<string, GameCompatibilityAnalysis>
  >({});
  const [translationMemory, setTranslationMemory] = useState<TranslationMemoryEntry[]>([]);
  const [geminiStatus, setGeminiStatus] = useState<GeminiKeyVerificationStatus | null>(null);
  const [isCheckingGeminiKey, setIsCheckingGeminiKey] = useState(false);

  // Game selection & search
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGameId, setSelectedGameId] = useState<string>(() => {
    const dd = games.find((g) => g.canonicalGameId === 'canon_deaths_door');
    if (dd) return dd.id;
    const inst = games.find((g) => g.installationStatus === 'installed');
    return inst?.id || games[0]?.id || '';
  });

  // Active selected game's loaded project data
  const [activeEntries, setActiveEntries] = useState<LocalizationEntry[]>([]);
  const [activeGlossary, setActiveGlossary] = useState<GlossaryTerm[]>([]);
  const [activeDeployments, setActiveDeployments] = useState<LocalizationDeploymentRecord[]>([]);

  // One-click workflow state, structured error & 3-stage completion report
  const [workflowProgress, setWorkflowProgress] = useState<ActiveWorkflowProgress | null>(null);
  const [structuredError, setStructuredError] = useState<StructuredLocalizationError | null>(null);
  const [completionReport, setCompletionReport] = useState<ThreeStageCompletionReport | null>(null);
  const [pausedNotice, setPausedNotice] = useState<string | null>(null);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);

  // Separate modals (kept completely out of the main UI unless requested)
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [showDiagnosticsDrawer, setShowDiagnosticsDrawer] = useState(false);
  const [diagnosticTrace, setDiagnosticTrace] = useState<string[]>([]);

  const cancelRef = useRef(false);
  const prevCanonIdRef = useRef<string | null>(null);
  const isWorkflowRunningRef = useRef(false);

  const appendDiagnostic = useCallback((line: string) => {
    const safeLine = redactSecrets(line);
    const ts = new Date().toISOString().slice(11, 19);
    setDiagnosticTrace((prev) => [`[${ts}] ${safeLine}`, ...prev].slice(0, 80));
  }, []);

  // Load studio overview & check Gemini key configuration on mount
  const refreshOverviewAndKeyStatus = useCallback(async () => {
    try {
      const res = await fetchLocalizationStudioOverview();
      const map: Record<string, LocalizationProject> = {};
      for (const p of res.projects) {
        map[p.canonicalGameId] = p;
      }
      setProjectsByCanonId(map);
      setTranslationMemory(res.translationMemory || []);

      const hasStoredGeminiKey = Boolean(res.providerSecrets?.gemini_api?.hasApiKey);
      if (hasStoredGeminiKey) {
        setIsCheckingGeminiKey(true);
        const verified = await verifyGeminiApiKeyBridge();
        setGeminiStatus(verified);
        setIsCheckingGeminiKey(false);
      } else {
        setGeminiStatus({
          configured: false,
          valid: false,
          endpointType: null,
          model: null,
          errorCode: 'GEMINI_KEY_MISSING',
          message: 'Gemini API key is not configured yet.',
        });
      }
    } catch (err: any) {
      setIsCheckingGeminiKey(false);
      appendDiagnostic(`Studio overview init warning: ${err?.message || String(err)}`);
    }
  }, [appendDiagnostic]);

  useEffect(() => {
    void refreshOverviewAndKeyStatus();
  }, [refreshOverviewAndKeyStatus]);

  const selectedGame = useMemo(
    () => games.find((g) => g.id === selectedGameId) || games[0] || null,
    [games, selectedGameId]
  );

  const selectedInstallPath = useMemo(() => {
    if (!selectedGame) return null;
    const instSrc = selectedGame.sources.find(
      (s) => s.installationStatus === 'installed' && s.installPath
    );
    return instSrc?.installPath || selectedGame.sources.find((s) => s.installPath)?.installPath || null;
  }, [selectedGame]);

  const activeProject = useMemo(() => {
    if (!selectedGame) return null;
    return projectsByCanonId[selectedGame.canonicalGameId] || null;
  }, [selectedGame, projectsByCanonId]);

  const activeAnalysis = useMemo(() => {
    if (!selectedGame) return null;
    return activeProject || analysesByCanonId[selectedGame.canonicalGameId] || null;
  }, [selectedGame, activeProject, analysesByCanonId]);

  // Automatically inspect compatibility when switching games (NEVER reset banners mid-run or on project save!)
  useEffect(() => {
    if (!selectedGame) return;
    const canonId = selectedGame.canonicalGameId;

    if (prevCanonIdRef.current !== canonId) {
      prevCanonIdRef.current = canonId;
      if (!isWorkflowRunningRef.current) {
        setStructuredError(null);
        setCompletionReport(null);
        setPausedNotice(null);
      }
    }

    if (isWorkflowRunningRef.current) return;

    if (!projectsByCanonId[canonId] && !analysesByCanonId[canonId]) {
      let ignore = false;
      analyzeGameCompatibilityBridge(
        canonId,
        selectedGame.title,
        selectedGame.installationStatus,
        selectedInstallPath
      )
        .then((ana) => {
          if (!ignore) {
            setAnalysesByCanonId((prev) => ({ ...prev, [canonId]: ana }));
          }
        })
        .catch(() => {
          // Handled explicitly during Start Arabic Localization if clicked
        });
      return () => {
        ignore = true;
      };
    }
  }, [selectedGame?.canonicalGameId, selectedInstallPath, projectsByCanonId]);

  // Load persisted entries/deployments when selecting a game that already has a project
  useEffect(() => {
    if (isWorkflowRunningRef.current) return;
    if (!selectedGame) {
      setActiveEntries([]);
      setActiveGlossary([]);
      setActiveDeployments([]);
      return;
    }
    const proj = projectsByCanonId[selectedGame.canonicalGameId];
    if (!proj) {
      setActiveEntries([]);
      setActiveGlossary([]);
      setActiveDeployments([]);
      return;
    }
    let cancelled = false;
    loadLocalizationProjectBridge(proj.projectId)
      .then((bundle) => {
        if (cancelled || isWorkflowRunningRef.current) return;
        setActiveEntries(bundle.entries);
        setActiveGlossary(bundle.glossary);
        setActiveDeployments(bundle.deployments);
      })
      .catch((err) => appendDiagnostic(`Load project warning: ${err?.message || String(err)}`));
    return () => {
      cancelled = true;
    };
  }, [selectedGame?.canonicalGameId, projectsByCanonId[selectedGame?.canonicalGameId || '']?.projectId, appendDiagnostic]);

  // Filtered & sorted game list (Installed & Unity priority targets first, then alphabetical)
  const sortedGamesList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return games
      .filter(
        (g) =>
          !q ||
          g.title.toLowerCase().includes(q) ||
          (g.developer || '').toLowerCase().includes(q)
      )
      .sort((a, b) => {
        const iA = a.installationStatus === 'installed' ? 1 : 0;
        const iB = b.installationStatus === 'installed' ? 1 : 0;
        if (iB !== iA) return iB - iA;

        const pA = PRIORITY_TARGET_IDS.has(a.canonicalGameId) ? 1 : 0;
        const pB = PRIORITY_TARGET_IDS.has(b.canonicalGameId) ? 1 : 0;
        if (pB !== pA) return pB - pA;

        return a.title.localeCompare(b.title);
      });
  }, [games, searchQuery]);

  const activeInstalledDeployment = useMemo(
    () => activeDeployments.find((d) => d.status === 'installed') || null,
    [activeDeployments]
  );

  const activeExportOnlyDeployment = useMemo(
    () => activeDeployments.find((d) => d.status === 'staged_export_only') || null,
    [activeDeployments]
  );

  const hasSavedPartialProgress = useMemo(() => {
    if (!activeProject) return false;
    return (
      activeProject.extractedCount > 0 &&
      activeProject.translatedCount > 0 &&
      activeProject.translatedCount < activeProject.extractedCount
    );
  }, [activeProject]);

  // Save Gemini API Key securely to Windows DPAPI Vault
  const handleSaveGeminiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = apiKeyDraft.trim();
    if (!trimmed) return;
    setIsSavingKey(true);
    try {
      await saveProviderSecretBridge('gemini_api', trimmed);
      // Immediately wipe draft from React state!
      setApiKeyDraft('');
      const verified = await verifyGeminiApiKeyBridge();
      setGeminiStatus(verified);
      if (verified.valid) {
        setShowKeyModal(false);
        setStructuredError(null);
        onShowToast('success', 'Gemini API key securely stored and verified.');
      } else {
        onShowToast('error', verified.message);
      }
    } catch (err: any) {
      onShowToast('error', redactSecrets(err?.message || String(err)));
    } finally {
      setIsSavingKey(false);
    }
  };

  // =========================================================================
  // THE SINGLE-BUTTON AUTOMATED ARABIC LOCALIZATION PIPELINE (SECTIONS 4–7)
  // =========================================================================
  const handleStartOneClickLocalization = async () => {
    if (!selectedGame || isWorkflowRunningRef.current || workflowProgress?.running) return;

    isWorkflowRunningRef.current = true;
    cancelRef.current = false;
    setStructuredError(null);
    setCompletionReport(null);
    setPausedNotice(null);

    const gameTitle = selectedGame.title;
    const canonId = selectedGame.canonicalGameId;
    let currentStepLabel = 'Analyzing Game';

    const advanceStep = (
      step: OneClickStepId,
      completed: OneClickStepId[],
      detailMessage: string,
      measurableCurrent: number | null = null,
      measurableTotal: number | null = null
    ) => {
      currentStepLabel =
        WORKFLOW_STEPS.find((w) => w.id === step)?.label || step;
      setWorkflowProgress({
        running: true,
        cancelling: cancelRef.current,
        gameId: selectedGame.id,
        gameTitle,
        currentStep: step,
        completedSteps: completed,
        detailMessage,
        measurableCurrent,
        measurableTotal,
      });
      appendDiagnostic(`${step}: ${detailMessage}`);
    };

    const completed: OneClickStepId[] = [];
    let savedTranslatedSoFar = activeProject?.translatedCount || 0;

    try {
      // ---------------------------------------------------------------------
      // STEP 1: ANALYZING GAME & VERIFYING GEMINI CONFIGURATION
      // ---------------------------------------------------------------------
      advanceStep(
        'analyzing_game',
        completed,
        `Inspecting "${gameTitle}" installation, engine architecture, fonts, and RTL rendering...`
      );

      const analysis = await analyzeGameCompatibilityBridge(
        canonId,
        gameTitle,
        selectedGame.installationStatus,
        selectedInstallPath
      );
      setAnalysesByCanonId((prev) => ({ ...prev, [canonId]: analysis }));

      // 1A. Check local installation
      if (!analysis.installedVerified || !selectedInstallPath) {
        setWorkflowProgress(null);
        setStructuredError({
          title: 'Game Is Not Installed on This PC',
          operationStage: 'Analyzing Game',
          affectedTarget: `${gameTitle} (Account Library Entry)`,
          category: 'compatibility',
          categoryLabel: 'Game Installation & File Access',
          technicalReason: `"${gameTitle}" is listed in your library, but its game files are not currently installed on a local drive, so localization resources cannot be inspected or extracted.`,
          canRecoverAutomatically: false,
          recoverySummary: 'No game files were changed.',
          requiredAction: `Install "${gameTitle}" through its storefront launcher (${selectedGame.sources[0]?.platformName || 'Steam / Epic / GOG'}), verify local files, and click "Start Arabic Localization" again.`,
        });
        return;
      }

      // 1B. Check anti-cheat / unsupported packed archive
      if (
        analysis.compatibilityState === 'Not Supported' ||
        analysis.compatibilityState === 'Analysis Failed'
      ) {
        setWorkflowProgress(null);
        const isAntiCheat = analysis.profileId === 'protected_online';
        setStructuredError({
          title: isAntiCheat
            ? 'Protected Online / Anti-Cheat Game Cannot Be Modified'
            : 'Unsupported Game Format',
          operationStage: 'Analyzing Game',
          affectedTarget: `${gameTitle} (${selectedInstallPath})`,
          category: 'compatibility',
          categoryLabel: 'Game Engine & Format Compatibility',
          technicalReason:
            analysis.limitations[0] ||
            `The selected game (${analysis.engineFamily}) uses packed binary archives that the current Unity-first localization engine cannot safely extract or modify.`,
          canRecoverAutomatically: false,
          recoverySummary: 'No game files were changed.',
          requiredAction: isAntiCheat
            ? 'Localization Studio never modifies anti-cheat or live-service multiplayer titles in order to protect your gaming account.'
            : 'Select a supported Unity game or a game with documented localization resource tables.',
        });
        return;
      }

      // 1C. Check Gemini API key validity BEFORE starting translation (never fake fallback!)
      advanceStep(
        'analyzing_game',
        completed,
        'Verifying Google Gemini connection and secure API key configuration...'
      );
      const keyCheck = await verifyGeminiApiKeyBridge();
      setGeminiStatus(keyCheck);
      if (!keyCheck.valid) {
        setWorkflowProgress(null);
        setStructuredError(
          buildStructuredLocalizationError({
            rawError: `[${keyCheck.errorCode || 'GEMINI_KEY_INVALID'}] ${keyCheck.message}`,
            operationStage: 'Analyzing Game (Gemini Verification)',
            affectedTarget: `${gameTitle} — Google Gemini API`,
            defaultCategory: 'gemini_api',
            savedTranslatedCount: savedTranslatedSoFar,
            gameFilesModified: false,
          })
        );
        return;
      }
      const resolvedGeminiModel = keyCheck.model || 'gemini-3.8-flash';

      if (cancelRef.current) {
        setWorkflowProgress(null);
        setPausedNotice('Localization cancelled safely before modifying any files.');
        return;
      }
      completed.push('analyzing_game');

      // ---------------------------------------------------------------------
      // STEP 2: EXTRACTING TEXT (READ-ONLY, PRESERVING CONTEXT & RESUME STATE)
      // ---------------------------------------------------------------------
      const isResumeOrUpdate = Boolean(projectsByCanonId[canonId]);
      advanceStep(
        'extracting_text',
        [...completed],
        `Extracting translatable dialogue, UI, and gameplay strings from "${gameTitle}"...`
      );

      const extractedBundle = await extractGameLocalizationBridge(
        canonId,
        gameTitle,
        selectedInstallPath,
        isResumeOrUpdate
      );

      let currentProject = extractedBundle.project;
      let workingEntries = [...extractedBundle.entries];
      const workingGlossary = extractedBundle.glossary;
      let workingDeployments = extractedBundle.deployments;

      setProjectsByCanonId((prev) => ({ ...prev, [canonId]: currentProject }));
      setActiveEntries(workingEntries);
      setActiveGlossary(workingGlossary);
      setActiveDeployments(workingDeployments);

      if (workingEntries.length === 0) {
        setWorkflowProgress(null);
        setStructuredError({
          title: 'Extraction Error — No Supported Text Resources Found',
          operationStage: 'Extracting Text',
          affectedTarget: `${gameTitle} (${selectedInstallPath})`,
          category: 'extraction',
          categoryLabel: 'Game Text Resource Extraction',
          technicalReason:
            'Text extraction completed without finding exposed localization tables or supported Unity text assets in this build.',
          canRecoverAutomatically: false,
          recoverySummary: 'No game files were changed.',
          requiredAction:
            'This game packages its text inside unsupported compiled binary bundles that cannot be safely extracted yet.',
        });
        return;
      }

      if (cancelRef.current) {
        setWorkflowProgress(null);
        setPausedNotice(
          `Cancelled safely after extracting ${workingEntries.length} text entries. No game files were changed.`
        );
        return;
      }
      completed.push('extracting_text');

      // ---------------------------------------------------------------------
      // STEP 3: TRANSLATING WITH GEMINI (CONTEXTUAL BATCHES + RESUME + TM)
      // ---------------------------------------------------------------------
      const byId = new Map<string, number>();
      workingEntries.forEach((e, idx) => byId.set(e.entryId, idx));

      let tmReusedCount = 0;
      const workingTm = [...translationMemory];

      // Reuse already-approved Translation Memory matches from this user's database first
      for (let i = 0; i < workingEntries.length; i++) {
        const entry = workingEntries[i];
        if (entry.translatedText.trim() && entry.status !== 'untranslated' && entry.status !== 'rejected') {
          continue;
        }
        const tmHit = findTranslationMemoryMatch(entry, workingTm);
        if (tmHit) {
          workingEntries[i] = applyValidatedTranslationToEntry(
            entry,
            tmHit.targetText,
            'gemini_tm',
            workingGlossary,
            true
          );
          tmReusedCount += 1;
        }
      }

      const pendingForGemini = workingEntries.filter(
        (e) =>
          !e.translatedText.trim() ||
          e.status === 'untranslated' ||
          e.status === 'rejected'
      );

      const alreadyDoneCount = workingEntries.length - pendingForGemini.length;
      savedTranslatedSoFar = alreadyDoneCount;

      advanceStep(
        'translating_gemini',
        [...completed],
        pendingForGemini.length === 0
          ? `All ${workingEntries.length} strings are already translated in your saved project.`
          : `Translating ${pendingForGemini.length} strings with Google Gemini (${alreadyDoneCount} already saved)...`,
        alreadyDoneCount,
        workingEntries.length
      );

      // Build character-budgeted batches (max 10 items OR max 2,200 chars) so long lore logs never stall or truncate!
      const batches: LocalizationEntry[][] = [];
      let curBatch: LocalizationEntry[] = [];
      let curChars = 0;
      for (const item of pendingForGemini) {
        const len = item.sourceText.length;
        if (curBatch.length > 0 && (curBatch.length >= 10 || curChars + len > 2200)) {
          batches.push(curBatch);
          curBatch = [];
          curChars = 0;
        }
        curBatch.push(item);
        curChars += len;
      }
      if (curBatch.length > 0) batches.push(curBatch);

      let completedInThisRun = 0;

      // Helper to translate a slice with auto-retry AND adaptive bisection if Gemini output truncates or times out
      const translateSliceWithAutoRecovery = async (
        slice: LocalizationEntry[],
        batchNum: number,
        totalBatches: number
      ): Promise<Array<{ stableKey: string; arabicText: string }>> => {
        const { systemPrompt, userPayload } = buildContextAwareBatchPrompt(
          currentProject,
          slice,
          workingEntries,
          workingGlossary,
          workingTm
        );

        const MAX_ATTEMPTS = 5;
        let attempt = 0;
        for (;;) {
          attempt += 1;
          try {
            return await translateBatchViaExternalProviderBridge(
              'gemini_api',
              systemPrompt,
              userPayload
            );
          } catch (retryErr: any) {
            const msg = String(retryErr?.message || retryErr || '');
            const isFatalAuthOrDaily =
              /GEMINI_KEY_MISSING|GEMINI_KEY_INVALID|GEMINI_DESKTOP_REQUIRED|per day|limit: 0/i.test(
                msg
              );
            if (isFatalAuthOrDaily || cancelRef.current) {
              throw retryErr;
            }

            // If a multi-item batch truncated JSON or timed out, bisect it into smaller halves!
            const isSizeOrTimeout =
              slice.length > 3 &&
              /GEMINI_NETWORK_ERROR|GEMINI_RESPONSE_INVALID|GEMINI_EMPTY_OUTPUT|Unexpected token|JSON/i.test(
                msg
              );
            if (isSizeOrTimeout && attempt >= 2) {
              const mid = Math.ceil(slice.length / 2);
              appendDiagnostic(
                `Batch ${batchNum} (${slice.length} items) split cleanly into ${mid} + ${slice.length - mid} after: ${msg}`
              );
              const left = await translateSliceWithAutoRecovery(
                slice.slice(0, mid),
                batchNum,
                totalBatches
              );
              const right = await translateSliceWithAutoRecovery(
                slice.slice(mid),
                batchNum,
                totalBatches
              );
              return [...left, ...right];
            }

            if (attempt >= MAX_ATTEMPTS) {
              throw retryErr;
            }
            const waitSec = /RATE_LIMIT/.test(msg) ? 20 : Math.min(4 * attempt, 16);
            advanceStep(
              'translating_gemini',
              [...completed],
              `Gemini busy on batch ${batchNum} of ${totalBatches} — retrying automatically in ${waitSec}s (attempt ${attempt + 1} of ${MAX_ATTEMPTS})...`,
              alreadyDoneCount + completedInThisRun,
              workingEntries.length
            );
            appendDiagnostic(`Batch ${batchNum} retry: ${msg}`);
            await new Promise((r) => setTimeout(r, waitSec * 1000));
          }
        }
      };

      for (let bIdx = 0; bIdx < batches.length; bIdx += 1) {
        if (cancelRef.current) {
          currentProject = await saveLocalizationProjectEntriesBridge(
            currentProject,
            workingEntries
          );
          setProjectsByCanonId((prev) => ({ ...prev, [canonId]: currentProject }));
          setActiveEntries([...workingEntries]);
          setWorkflowProgress(null);
          const totalSavedNow = workingEntries.filter((e) => Boolean(e.translatedText.trim())).length;
          setPausedNotice(
            `Localization paused safely at ${totalSavedNow} / ${workingEntries.length} translated strings. Click "Start Arabic Localization" anytime to resume from where you stopped.`
          );
          return;
        }

        const slice = batches[bIdx];
        const batchNum = bIdx + 1;
        const totalBatches = batches.length;

        advanceStep(
          'translating_gemini',
          [...completed],
          `Translating batch ${batchNum} of ${totalBatches} with Google Gemini (${resolvedGeminiModel})...`,
          alreadyDoneCount + completedInThisRun,
          workingEntries.length
        );

        let geminiTranslations: Array<{ stableKey: string; arabicText: string }> = [];
        try {
          geminiTranslations = await translateSliceWithAutoRecovery(
            slice,
            batchNum,
            totalBatches
          );
        } catch (geminiErr: any) {
          // Persist every previously completed batch before reporting the exact Gemini error!
          currentProject = await saveLocalizationProjectEntriesBridge(
            currentProject,
            workingEntries
          );
          setProjectsByCanonId((prev) => ({ ...prev, [canonId]: currentProject }));
          setActiveEntries([...workingEntries]);
          const savedCount = workingEntries.filter((e) => Boolean(e.translatedText.trim())).length;
          setWorkflowProgress(null);
          setStructuredError(
            buildStructuredLocalizationError({
              rawError: geminiErr,
              operationStage: `Translating with Gemini (Batch ${batchNum} of ${totalBatches})`,
              affectedTarget: `${gameTitle} (${slice[0]?.resourceFile || 'Localization Table'})`,
              defaultCategory: 'gemini_api',
              savedTranslatedCount: savedCount,
              gameFilesModified: false,
            })
          );
          return;
        }

        const outByKey = new Map(geminiTranslations.map((o) => [o.stableKey, o.arabicText]));
        const newTmRecords: TranslationMemoryEntry[] = [];

        for (const item of slice) {
          const ar = outByKey.get(item.stableKey);
          if (ar && ar.trim()) {
            const idx = byId.get(item.entryId);
            if (idx !== undefined) {
              const validated = applyValidatedTranslationToEntry(
                workingEntries[idx],
                ar,
                'gemini_api',
                workingGlossary,
                false
              );
              workingEntries[idx] = validated;
              completedInThisRun += 1;

              if (validated.status !== 'validation_failed') {
                const tmEntry: TranslationMemoryEntry = {
                  tmId: `tm_${canonId}_${validated.stableKey}`,
                  sourceText: validated.sourceText,
                  normalizedSource: validated.sourceText.trim().toLowerCase(),
                  targetText: validated.translatedText,
                  contextCategory: validated.category,
                  speakerArchetype: validated.speaker,
                  canonicalGameId: canonId,
                  status: 'reviewed',
                  versionTag: currentProject.gameVersionSignature,
                  updatedAt: new Date().toISOString(),
                };
                newTmRecords.push(tmEntry);
                workingTm.unshift(tmEntry);
              }
            }
          }
        }

        // Save incrementally after every Gemini batch so progress is never lost
        currentProject = await saveLocalizationProjectEntriesBridge(
          currentProject,
          workingEntries
        );
        if (newTmRecords.length > 0) {
          await upsertTranslationMemoryBridge(newTmRecords);
          setTranslationMemory([...workingTm]);
        }
        setProjectsByCanonId((prev) => ({ ...prev, [canonId]: currentProject }));
        setActiveEntries([...workingEntries]);
        savedTranslatedSoFar = currentProject.translatedCount;
      }

      completed.push('translating_gemini');

      // ---------------------------------------------------------------------
      // STEP 4: VALIDATING ARABIC (PLACEHOLDERS, ENCODING, RTL & REPAIR PASS)
      // ---------------------------------------------------------------------
      advanceStep(
        'validating_arabic',
        [...completed],
        'Validating placeholders, formatting tags, UTF-8 round-trip integrity, and Arabic phrasing...'
      );

      // Automatically repair any entries with missing placeholders/tags in safe small sub-batches of 6
      for (let pass = 0; pass < 2 && !cancelRef.current; pass++) {
        const failedEntries = workingEntries.filter((e) => e.status === 'validation_failed');
        if (failedEntries.length === 0) break;
        advanceStep(
          'validating_arabic',
          [...completed],
          `Repairing ${failedEntries.length} placeholder/formatting issue(s) with Google Gemini...`
        );
        for (let rs = 0; rs < failedEntries.length; rs += 6) {
          if (cancelRef.current) break;
          const repairSlice = failedEntries.slice(rs, rs + 6);
          try {
            const repairPrompt = buildGeminiPlaceholderRepairPrompt(gameTitle, repairSlice);
            const repairedOut = await translateBatchViaExternalProviderBridge(
              'gemini_api',
              repairPrompt.systemPrompt,
              repairPrompt.userPayload
            );
            const repMap = new Map(repairedOut.map((r) => [r.stableKey, r.arabicText]));
            for (const broken of repairSlice) {
              const fixedText = repMap.get(broken.stableKey);
              if (fixedText && fixedText.trim()) {
                const idx = byId.get(broken.entryId);
                if (idx !== undefined) {
                  workingEntries[idx] = applyValidatedTranslationToEntry(
                    workingEntries[idx],
                    fixedText,
                    'gemini_api_repaired',
                    workingGlossary,
                    false
                  );
                }
              }
            }
          } catch (repErr: any) {
            appendDiagnostic(`Placeholder auto-repair warning: ${repErr?.message || String(repErr)}`);
          }
        }
      }

      // Final full QA sweep across all entries
      workingEntries = workingEntries.map((e) => {
        if (!e.translatedText.trim()) return e;
        const outcome = validateLocalizationEntry(e, workingGlossary);
        return {
          ...e,
          translatedText: outcome.normalizedArabic,
          status: outcome.recommendedStatus,
          validationIssues: outcome.issues.map((i) => `[${i.severity.toUpperCase()}] ${i.message}`),
        };
      });
      const consistencyConflicts = detectCrossEntryInconsistencies(workingEntries);
      if (consistencyConflicts.length > 0) {
        appendDiagnostic(
          `Detected ${consistencyConflicts.length} cross-entry terminology variation(s) during QA.`
        );
      }

      currentProject = await saveLocalizationProjectEntriesBridge(currentProject, workingEntries);
      setProjectsByCanonId((prev) => ({ ...prev, [canonId]: currentProject }));
      setActiveEntries([...workingEntries]);
      completed.push('validating_arabic');

      // ---------------------------------------------------------------------
      // STEP 5: PREPARING LOCALIZATION
      // ---------------------------------------------------------------------
      advanceStep(
        'preparing_localization',
        [...completed],
        'Preparing localization package and checking safe file installation eligibility...'
      );

      const installPlan = await planLocalizationInstallBridge(currentProject, workingEntries);
      completed.push('preparing_localization');

      // ---------------------------------------------------------------------
      // STEP 6: INSTALLING LOCALIZATION (ONLY WHEN VERIFIED SAFE + BACKUP FIRST)
      // ---------------------------------------------------------------------
      let installedNow = false;
      let backupLocation: string | null = null;
      let installSkipReason: string | null = null;

      if (
        installPlan.canInstall &&
        currentProject.safeInstallMethod !== 'package_export_only' &&
        currentProject.safeInstallMethod !== 'none' &&
        installPlan.blockedFailedValidationCount === 0
      ) {
        advanceStep(
          'installing_localization',
          [...completed],
          `Creating SHA-256 backup and staging safe localization files for "${gameTitle}"...`
        );
        const installRes = await executeLocalizationInstallBridge(
          currentProject.projectId,
          'Noto Sans Arabic / System Arabic Fallback'
        );
        installedNow = true;
        backupLocation = installPlan.backupDirectory;
        appendDiagnostic(`Install summary: ${installRes.summary}`);
      } else if (installPlan.blockedFailedValidationCount > 0) {
        installSkipReason = `Skipped modifying "${gameTitle}" on disk because ${installPlan.blockedFailedValidationCount} entry/entries still contain placeholder or formatting mismatches. Keeping game files untouched prevents in-game crashes or broken tags.`;
        appendDiagnostic(installSkipReason);
      } else {
        installSkipReason = `Prepared complete Gemini Arabic translation, but kept "${gameTitle}" game files untouched because ${currentProject.safeInstallDescription}`;
        appendDiagnostic(installSkipReason);
      }
      completed.push('installing_localization');

      // ---------------------------------------------------------------------
      // STEP 7: VERIFYING RESULT & PRESENTING INDEPENDENT 3-STAGE REPORT
      // ---------------------------------------------------------------------
      advanceStep(
        'verifying_result',
        [...completed],
        'Verifying post-process file integrity and compiling 3-stage compatibility report...'
      );

      const reloaded = await loadLocalizationProjectBridge(currentProject.projectId);
      currentProject = reloaded.project;
      workingEntries = reloaded.entries;
      workingDeployments = reloaded.deployments;

      setProjectsByCanonId((prev) => ({ ...prev, [canonId]: currentProject }));
      setActiveEntries(workingEntries);
      setActiveDeployments(workingDeployments);

      const report = buildThreeStageCompletionReport({
        project: currentProject,
        entries: workingEntries,
        deployments: workingDeployments,
        geminiModelUsed: resolvedGeminiModel,
        tmReusedCount,
        installedNow,
        backupLocation,
        installSkipReason,
      });

      setWorkflowProgress(null);
      setCompletionReport(report);
    } catch (unexpectedErr: any) {
      setWorkflowProgress(null);
      setStructuredError(
        buildStructuredLocalizationError({
          rawError: unexpectedErr,
          operationStage: currentStepLabel,
          affectedTarget: `${gameTitle}${selectedInstallPath ? ` (${selectedInstallPath})` : ''}`,
          defaultCategory: 'installation',
          savedTranslatedCount: savedTranslatedSoFar,
          gameFilesModified: false,
        })
      );
    } finally {
      isWorkflowRunningRef.current = false;
    }
  };

  const handleRequestCancel = () => {
    cancelRef.current = true;
    setWorkflowProgress((prev) =>
      prev
        ? {
            ...prev,
            cancelling: true,
            detailMessage: 'Finishing active step and saving completed batches safely...',
          }
        : null
    );
  };

  // Restore Original Game Files (1-click rollback)
  const handleRestoreOriginalFiles = async () => {
    if (!activeProject || isRestoringBackup) return;
    setIsRestoringBackup(true);
    try {
      const res = await restoreLocalizationBackupBridge(activeProject.projectId);
      const reloaded = await loadLocalizationProjectBridge(activeProject.projectId);
      setProjectsByCanonId((prev) => ({
        ...prev,
        [reloaded.project.canonicalGameId]: reloaded.project,
      }));
      setActiveDeployments(reloaded.deployments);
      setCompletionReport(null);
      onShowToast('success', res.summary);
      appendDiagnostic(`Rollback completed: ${res.summary}`);
    } catch (err: any) {
      setStructuredError(
        buildStructuredLocalizationError({
          rawError: err,
          operationStage: 'Restoring Original Game Files',
          affectedTarget: activeProject.gameTitle,
          defaultCategory: 'installation',
        })
      );
    } finally {
      setIsRestoringBackup(false);
    }
  };

  // Download clean .uglloc backup package
  const handleDownloadPackage = () => {
    if (!activeProject) return;
    const pkg = buildUglLocalizationPackage(activeProject, activeEntries, activeGlossary);
    const blob = new Blob([JSON.stringify(pkg, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.canonicalGameId}_ar.uglloc.json`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast('success', `Saved Arabic localization package for "${activeProject.gameTitle}".`);
  };

  // Compute human-friendly compatibility badge for the selected game
  const statusDisplay = useMemo(() => {
    if (!selectedGame) {
      return {
        badge: 'Select a Game',
        tone: 'slate' as const,
        summary: 'Choose a game from your library to begin.',
      };
    }
    if (
      activeAnalysis?.safeInstallMethod === 'shaping_staged_override' ||
      (activeExportOnlyDeployment &&
        activeAnalysis?.safeInstallMethod !== 'unity_il2cpp_ori_hook')
    ) {
      return {
        badge: 'Engine Limitation • Data Exported Only (In-Game Stays English)',
        tone: 'amber' as const,
        summary: `Gemini translates & shapes all ${activeAnalysis?.extractableEntriesCount ?? activeEntries.length} extractable strings into UGL_Arabic_Localization/, while in-game text remains English because Ori uses AOT IL2CPP pre-baked BitmapFont/CCFont atlases (0/28 Arabic glyphs).`,
      };
    }
    if (activeInstalledDeployment) {
      return {
        badge: 'Arabic Localization Active (Backup Protected)',
        tone: 'emerald' as const,
        summary:
          activeAnalysis?.arabicFontStatus.includes('Requires') ||
          activeAnalysis?.arabicFontStatus.includes('Missing')
            ? `Arabic translation files are active with a verified SHA-256 backup. Note: ${activeAnalysis.arabicFontStatus}.`
            : 'Arabic localization runtime and fallback font hook are active with a verified SHA-256 restore point.',
      };
    }
    if (selectedGame.installationStatus !== 'installed') {
      return {
        badge: 'Not Installed Locally',
        tone: 'slate' as const,
        summary: 'Install this game on your PC first so its localization files can be inspected and translated.',
      };
    }
    if (!activeAnalysis) {
      return {
        badge: 'Checking Compatibility…',
        tone: 'sky' as const,
        summary: 'Inspecting game engine and localization files…',
      };
    }
    if (activeAnalysis.compatibilityState === 'Not Supported') {
      return {
        badge:
          activeAnalysis.profileId === 'protected_online'
            ? 'Unsupported • Anti-Cheat Protected'
            : 'Unsupported Game Format',
        tone: 'rose' as const,
        summary:
          activeAnalysis.limitations[0] ||
          'This game uses a protected or packed format that cannot be safely modified.',
      };
    }
    if (
      activeAnalysis.safeInstallMethod === 'unity_mono_runtime_hook' ||
      activeAnalysis.safeInstallMethod === 'unity_il2cpp_ori_hook'
    ) {
      return {
        badge: 'Supported • Arabic Fallback Font & RTL Ready',
        tone: 'emerald' as const,
        summary: `Built-in fonts contain 0/28 Arabic glyphs — UGL automatically adds a verified 28/28 Arabic fallback font and RTL shaping hook (${activeAnalysis.extractableEntriesCount} strings) while keeping all original game files untouched.`,
      };
    }
    if (activeAnalysis.safeInstallMethod === 'package_export_only') {
      return {
        badge: 'Package Export Only • Manual Integration Required',
        tone: 'amber' as const,
        summary: `Gemini translates and shapes all ${activeAnalysis.extractableEntriesCount} extractable strings safely, while preserving original game archives.`,
      };
    }
    if (
      activeAnalysis.arabicFontStatus.includes('Requires') ||
      activeAnalysis.arabicFontStatus.includes('Missing')
    ) {
      return {
        badge: 'Partially Supported • Font / RTL Limitation',
        tone: 'amber' as const,
        summary: `Text extraction and safe localization staging are supported (${activeAnalysis.extractableEntriesCount} strings), but the game's built-in fonts lack verified Arabic glyphs.`,
      };
    }
    return {
      badge: 'Ready for Arabic Localization',
      tone: 'emerald' as const,
      summary: `${activeAnalysis.extractableEntriesCount} translatable strings detected (${activeAnalysis.engineFamily}).`,
    };
  }, [selectedGame, activeAnalysis, activeInstalledDeployment, activeExportOnlyDeployment, activeEntries.length]);

  const renderStageCard = (stage: IndependentStageResult) => {
    const toneStyles: Record<IndependentStageResult['tone'], string> = {
      emerald: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35',
      sky: 'bg-sky-500/15 text-sky-200 border-sky-400/35',
      amber: 'bg-amber-500/15 text-amber-200 border-amber-400/35',
      rose: 'bg-rose-500/15 text-rose-200 border-rose-400/35',
      slate: 'bg-slate-700/40 text-slate-200 border-white/15',
    };

    return (
      <div
        key={stage.stageNumber}
        className="rounded-2xl bg-[#061120]/90 border border-white/10 p-4 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold text-white tracking-tight">{stage.stageTitle}</h4>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${toneStyles[stage.tone]}`}
          >
            {stage.statusBadge}
          </span>
        </div>
        <p className="text-xs text-slate-200 leading-relaxed">{stage.summary}</p>
        <ul className="space-y-1 text-[11px] text-slate-400">
          {stage.details.map((d, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="text-sky-400 mt-0.5">•</span>
              <span>{d}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  return (
    <div
      data-testid="ugl-localization-studio"
      className="flex-1 flex overflow-hidden min-h-0 bg-[#050D1A]"
    >
      {/* =====================================================================
          LEFT SIDEBAR: CLEAN GAME SELECTOR
         ===================================================================== */}
      <aside className="w-[300px] xl:w-[330px] shrink-0 border-r border-sky-400/15 bg-[#071322]/90 flex flex-col overflow-hidden">
        <div className="p-4 border-b border-white/[0.08] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#087BFF] to-[#10B981] flex items-center justify-center shadow-lg">
                <Languages className="w-5 h-5 text-white" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold text-white tracking-tight">
                  التعريب • Localization
                </h2>
                <p className="text-[11px] text-slate-400">Select a game from your library</p>
              </div>
            </div>
          </div>

          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search your games..."
              className="w-full bg-[#050E1A] border border-white/10 focus:border-[#087BFF] rounded-xl pl-8.5 pr-7 py-2 text-xs text-white placeholder:text-slate-500 outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
          {sortedGamesList.map((game) => {
            const p0 = game.sources[0]?.platformId || 'steam';
            const fallback = buildFallbackCoverSvg(game.title, p0);
            const isSelected = selectedGame?.id === game.id;
            const proj = projectsByCanonId[game.canonicalGameId];
            const isLockedDuringRun = Boolean(
              workflowProgress?.running && workflowProgress.gameId !== game.id
            );

            return (
              <button
                key={game.id}
                type="button"
                disabled={isLockedDuringRun}
                onClick={() => setSelectedGameId(game.id)}
                className={`w-full text-left p-2.5 rounded-2xl border transition flex items-center gap-3 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isSelected
                    ? 'bg-gradient-to-r from-[#087BFF]/25 to-[#10B981]/10 border-[#38BDF8]/55 shadow-lg'
                    : 'bg-[#09182B]/65 hover:bg-[#0D213B] border-white/[0.05]'
                }`}
              >
                <img
                  src={game.coverImage || fallback}
                  alt={game.title}
                  loading="lazy"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = fallback;
                  }}
                  className="w-10 h-14 rounded-lg object-cover shrink-0 bg-[#050E1A] ring-1 ring-white/15"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-xs font-bold text-white truncate">{game.title}</div>
                  <div className="flex flex-wrap items-center gap-1">
                    <PlatformPill platformId={p0} showDot={false} />
                    <InstallationBadge status={game.installationStatus} compact />
                    {proj?.projectStatus === 'installed' && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/20 text-emerald-200 border border-emerald-400/35">
                        مُعرَّبة
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* =====================================================================
          MAIN STAGE: ONE-BUTTON SCREEN / LIVE PROGRESS / CLEAR REPORT
         ===================================================================== */}
      <section className="flex-1 flex flex-col overflow-y-auto min-w-0 p-6 lg:p-10">
        {/* Top Utility Bar: Subtle Gemini Connection Indicator & Optional Diagnostics */}
        <div className="max-w-3xl w-full mx-auto flex items-center justify-between gap-3 mb-6">
          <div className="inline-flex items-center gap-2 text-xs text-slate-400">
            <Sparkles className="w-4 h-4 text-sky-400" />
            <span>Powered by Google Gemini</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="loc-gemini-key-status-btn"
              onClick={() => setShowKeyModal(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                isCheckingGeminiKey
                  ? 'bg-sky-500/10 text-sky-200 border-sky-400/30'
                  : geminiStatus?.valid
                    ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35 hover:bg-emerald-500/25'
                    : 'bg-amber-500/15 text-amber-200 border-amber-400/40 hover:bg-amber-500/25'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>
                {isCheckingGeminiKey
                  ? 'Checking Gemini Key…'
                  : geminiStatus?.valid
                    ? 'Gemini Connected'
                    : 'Configure Gemini Key'}
              </span>
            </button>

            {diagnosticTrace.length > 0 && (
              <button
                type="button"
                onClick={() => setShowDiagnosticsDrawer(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-semibold bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 border border-white/10 cursor-pointer"
                title="View separate troubleshooting diagnostics"
              >
                <Wrench className="w-3.5 h-3.5 text-slate-400" />
                <span>Diagnostics</span>
              </button>
            )}
          </div>
        </div>

        {/* ===================================================================
            VIEW 1: ACTIVE PROGRESS INTERFACE (REPLACES INITIAL SCREEN ON CLICK)
           =================================================================== */}
        {workflowProgress?.running ? (
          <div
            data-testid="loc-progress-screen"
            className="max-w-3xl w-full mx-auto my-auto rounded-3xl bg-[#09182B]/95 border border-sky-400/25 p-8 shadow-[0_24px_70px_rgba(0,0,0,0.65)] space-y-6"
          >
            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-5">
              <div className="flex items-center gap-4 min-w-0">
                {selectedGame && (
                  <img
                    src={
                      selectedGame.coverImage ||
                      buildFallbackCoverSvg(
                        selectedGame.title,
                        selectedGame.sources[0]?.platformId || 'steam'
                      )
                    }
                    alt={selectedGame.title}
                    className="w-14 h-20 rounded-xl object-cover shrink-0 ring-1 ring-white/20 shadow-md"
                  />
                )}
                <div className="min-w-0 space-y-1">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-sky-300">
                    Arabic Localization in Progress
                  </div>
                  <h2 className="text-xl font-black text-white truncate">
                    {workflowProgress.gameTitle}
                  </h2>
                  <p className="text-xs text-slate-300">{workflowProgress.detailMessage}</p>
                </div>
              </div>

              <button
                type="button"
                data-testid="loc-cancel-workflow-btn"
                disabled={workflowProgress.cancelling}
                onClick={handleRequestCancel}
                className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-400/35 text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
                <span>{workflowProgress.cancelling ? 'Stopping Safely…' : 'Cancel'}</span>
              </button>
            </div>

            {/* Measurable Progress Bar (Only rendered when exact entry counts exist — never fabricated!) */}
            {workflowProgress.measurableTotal !== null &&
              workflowProgress.measurableTotal > 0 &&
              workflowProgress.measurableCurrent !== null && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-300">
                      Translated Strings Saved
                    </span>
                    <span className="font-mono font-bold text-sky-300">
                      {workflowProgress.measurableCurrent} / {workflowProgress.measurableTotal} (
                      {Math.floor(
                        (workflowProgress.measurableCurrent / workflowProgress.measurableTotal) *
                          100
                      )}
                      %)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#050E1A] overflow-hidden border border-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#087BFF] to-[#10B981] transition-all duration-300"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.floor(
                            (workflowProgress.measurableCurrent /
                              workflowProgress.measurableTotal) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

            {/* Understandable 7-Step Checklist */}
            <div className="space-y-2">
              {WORKFLOW_STEPS.map((step) => {
                const isDone = workflowProgress.completedSteps.includes(step.id);
                const isCurrent = workflowProgress.currentStep === step.id && !isDone;
                return (
                  <div
                    key={step.id}
                    className={`flex items-center gap-3.5 px-4 py-3 rounded-2xl border transition ${
                      isCurrent
                        ? 'bg-[#0D2544]/90 border-sky-400/50 text-white shadow-md'
                        : isDone
                          ? 'bg-emerald-500/[0.08] border-emerald-400/25 text-emerald-100'
                          : 'bg-[#050E1A]/50 border-white/[0.05] text-slate-500'
                    }`}
                  >
                    <div className="shrink-0">
                      {isDone ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                      ) : isCurrent ? (
                        <Loader2 className="w-5 h-5 text-sky-400 animate-spin" />
                      ) : (
                        <div className="w-5 h-5 rounded-full border border-slate-600" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-extrabold">{step.label}</div>
                      {isCurrent && (
                        <div className="text-[11px] text-slate-300 mt-0.5">{step.description}</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* ===================================================================
             VIEW 2: CLEAN HERO CARD + ONE PRIMARY BUTTON + ERROR / 3-STAGE REPORT
             =================================================================== */
          selectedGame && (
            <div className="max-w-3xl w-full mx-auto my-auto space-y-6">
              {/* Primary Game Card with ONE Prominent Button */}
              <div
                data-testid="loc-main-hero-card"
                className="rounded-3xl bg-gradient-to-br from-[#09182B] via-[#0B1E36] to-[#071526] border border-sky-400/25 p-8 shadow-[0_24px_70px_rgba(0,0,0,0.65)]"
              >
                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-7">
                  <img
                    src={
                      selectedGame.coverImage ||
                      buildFallbackCoverSvg(
                        selectedGame.title,
                        selectedGame.sources[0]?.platformId || 'steam'
                      )
                    }
                    alt={selectedGame.title}
                    className="w-36 h-48 rounded-2xl object-cover shrink-0 ring-1 ring-white/20 shadow-[0_16px_40px_rgba(0,0,0,0.7)] bg-[#050E1A]"
                  />

                  <div className="flex-1 text-center sm:text-left space-y-4 min-w-0">
                    <div className="space-y-2">
                      {/* Clear Compatibility / Status Indicator */}
                      <div className="inline-flex items-center gap-2">
                        <span
                          data-testid="loc-compatibility-indicator"
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold border ${
                            statusDisplay.tone === 'emerald'
                              ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                              : statusDisplay.tone === 'amber'
                                ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                                : statusDisplay.tone === 'rose'
                                  ? 'bg-rose-500/20 text-rose-200 border-rose-400/40'
                                  : statusDisplay.tone === 'sky'
                                    ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                                    : 'bg-white/[0.08] text-slate-300 border-white/15'
                          }`}
                        >
                          {statusDisplay.tone === 'emerald' ? (
                            <ShieldCheck className="w-3.5 h-3.5" />
                          ) : statusDisplay.tone === 'rose' ? (
                            <ShieldAlert className="w-3.5 h-3.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          )}
                          <span>{statusDisplay.badge}</span>
                        </span>
                      </div>

                      <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                        {selectedGame.title}
                      </h1>

                      <p className="text-xs text-slate-300 leading-relaxed max-w-xl">
                        {statusDisplay.summary}
                      </p>
                    </div>

                    {hasSavedPartialProgress && activeProject && (
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-sky-500/10 border border-sky-400/25 text-xs text-sky-200">
                        <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span>
                          Saved progress found ({activeProject.translatedCount} of{' '}
                          {activeProject.extractedCount} strings translated) — will resume
                          automatically.
                        </span>
                      </div>
                    )}

                    {/* THE SINGLE PROMINENT PRIMARY BUTTON */}
                    <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-3">
                      <button
                        type="button"
                        data-testid="loc-start-arabic-btn"
                        onClick={() => void handleStartOneClickLocalization()}
                        className="inline-flex items-center justify-center gap-2.5 px-7 py-4 rounded-2xl bg-gradient-to-r from-[#087BFF] to-[#10B981] hover:brightness-110 text-white text-sm font-black tracking-wide shadow-[0_12px_32px_rgba(8,123,255,0.45)] transition transform active:scale-[0.99] cursor-pointer"
                      >
                        <Languages className="w-5 h-5" />
                        <span>Start Arabic Localization</span>
                      </button>

                      {(activeInstalledDeployment || activeExportOnlyDeployment) && (
                        <button
                          type="button"
                          data-testid="loc-restore-original-btn"
                          disabled={isRestoringBackup}
                          onClick={() => void handleRestoreOriginalFiles()}
                          className="inline-flex items-center gap-2 px-4 py-3.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/15 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-4 h-4 text-amber-300" />
                          <span>
                            {isRestoringBackup
                              ? 'Restoring Original Files…'
                              : 'Restore Original Files'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Safe Cancellation / Resume Notice */}
              {pausedNotice && (
                <div className="rounded-2xl bg-sky-500/10 border border-sky-400/35 p-4 flex items-start gap-3 text-xs text-sky-100">
                  <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-extrabold text-white">Progress Saved Safely</div>
                    <p className="text-sky-100/90 leading-relaxed">{pausedNotice}</p>
                  </div>
                </div>
              )}

              {/* ===============================================================
                  SPECIFIC, STRUCTURED ERROR REPORT (SECTION 5)
                 =============================================================== */}
              {structuredError && (
                <div
                  data-testid="loc-structured-error-card"
                  className="rounded-3xl bg-[#160B14]/95 border border-rose-400/40 p-6 shadow-xl space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-400/35 flex items-center justify-center shrink-0">
                        <FileWarning className="w-5 h-5 text-rose-300" />
                      </div>
                      <div>
                        <div className="text-[11px] font-extrabold uppercase tracking-wider text-rose-300">
                          {structuredError.categoryLabel}
                        </div>
                        <h3 className="text-base font-black text-white mt-0.5">
                          {structuredError.title}
                        </h3>
                      </div>
                    </div>

                    {structuredError.category === 'gemini_api' && (
                      <button
                        type="button"
                        onClick={() => setShowKeyModal(true)}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/40 text-xs font-extrabold cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Configure Gemini Key</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-black/30 border border-white/10">
                      <div className="text-[10px] font-bold uppercase text-slate-400">
                        Failed Operation
                      </div>
                      <div className="font-bold text-white mt-0.5">
                        {structuredError.operationStage}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-black/30 border border-white/10">
                      <div className="text-[10px] font-bold uppercase text-slate-400">
                        Affected Game / Resource
                      </div>
                      <div className="font-bold text-white mt-0.5 truncate">
                        {structuredError.affectedTarget}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="p-3.5 rounded-xl bg-black/30 border border-rose-400/20 space-y-1">
                      <div className="text-[10px] font-bold uppercase text-rose-300">
                        Exact Reason
                      </div>
                      <p className="text-slate-100 leading-relaxed">
                        {structuredError.technicalReason}
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-black/30 border border-white/10 space-y-1">
                      <div className="text-[10px] font-bold uppercase text-emerald-300">
                        Recovery &amp; File Safety
                      </div>
                      <p className="text-slate-200 leading-relaxed">
                        {structuredError.recoverySummary}
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-400/25 space-y-1">
                      <div className="text-[10px] font-bold uppercase text-sky-300">
                        How to Continue
                      </div>
                      <p className="text-sky-100 leading-relaxed">
                        {structuredError.requiredAction}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* ===============================================================
                  HONEST 3-STAGE COMPLETION REPORT (SECTION 7)
                 =============================================================== */}
              {completionReport && (
                <div
                  data-testid="loc-completion-report"
                  className="rounded-3xl bg-[#09182B]/95 border border-sky-400/30 p-6 shadow-xl space-y-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-10 h-10 rounded-2xl flex items-center justify-center border ${
                          completionReport.stage3InGameRenderingVerification.tone === 'amber'
                            ? 'bg-amber-500/20 border-amber-400/35'
                            : 'bg-emerald-500/20 border-emerald-400/35'
                        }`}
                      >
                        {completionReport.stage3InGameRenderingVerification.tone === 'amber' ? (
                          <AlertTriangle className="w-5 h-5 text-amber-300" />
                        ) : (
                          <Check className="w-5 h-5 text-emerald-300" />
                        )}
                      </div>
                      <div>
                        <div
                          className={`text-[11px] font-extrabold uppercase tracking-wider ${
                            completionReport.stage3InGameRenderingVerification.tone === 'amber'
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                          }`}
                        >
                          {completionReport.stage3InGameRenderingVerification.tone === 'amber'
                            ? 'Arabic Translation Exported — In-Game Runtime Not Supported'
                            : 'Localization Workflow Complete'}
                        </div>
                        <h3 className="text-base font-black text-white">
                          {completionReport.gameTitle} — Independent 3-Stage Report
                        </h3>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {activeEntries.length > 0 && (
                        <button
                          type="button"
                          onClick={handleDownloadPackage}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] text-slate-200 border border-white/15 text-xs font-bold cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-sky-300" />
                          <span>Save .uglloc Backup</span>
                        </button>
                      )}
                      {selectedInstallPath && (
                        <button
                          type="button"
                          onClick={() => onOpenExternal(selectedInstallPath)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 border border-white/10 text-xs font-semibold cursor-pointer"
                        >
                          <HardDrive className="w-3.5 h-3.5 text-slate-400" />
                          <span>Game Folder</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-3">
                    {renderStageCard(completionReport.stage1ExtractionAndTranslation)}
                    {renderStageCard(completionReport.stage2PreparationAndApplication)}
                    {renderStageCard(completionReport.stage3InGameRenderingVerification)}
                  </div>
                </div>
              )}
            </div>
          )
        )}
      </section>

      {/* =====================================================================
          SECURE GEMINI API KEY MODAL (WINDOWS DPAPI VAULT — NEVER EXPOSED)
         ===================================================================== */}
      {showKeyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020710]/85 backdrop-blur-md p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#09182B] border border-sky-400/30 p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-5 h-5 text-sky-400" />
                <h3 className="text-base font-extrabold text-white">
                  Configure Google Gemini API Key
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setApiKeyDraft('');
                  setShowKeyModal(false);
                }}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Your API key is encrypted directly inside Windows Credential Storage (DPAPI) via the
              native Rust backend. It is never stored in source files, logs, diagnostic reports, or
              browser state.
            </p>

            {geminiStatus && (
              <div
                className={`p-3 rounded-xl text-xs border ${
                  geminiStatus.valid
                    ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                    : 'bg-amber-500/10 border-amber-400/30 text-amber-200'
                }`}
              >
                {geminiStatus.message}
              </div>
            )}

            <form onSubmit={handleSaveGeminiKey} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Gemini API Key
                </label>
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  placeholder="Paste your Gemini API key..."
                  className="w-full bg-[#050E1A] border border-white/15 focus:border-[#087BFF] rounded-xl px-3.5 py-2.5 text-xs text-white outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setApiKeyDraft('');
                    setShowKeyModal(false);
                  }}
                  className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingKey || !apiKeyDraft.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#087BFF] hover:bg-[#0B8FFF] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                >
                  {isSavingKey && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isSavingKey ? 'Verifying…' : 'Save & Verify Key'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          SEPARATE TROUBLESHOOTING DIAGNOSTICS DRAWER (HIDDEN BY DEFAULT)
         ===================================================================== */}
      {showDiagnosticsDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#020710]/80 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-[#081526] border-l border-sky-400/25 h-full flex flex-col p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-sky-400" />
                <h3 className="text-sm font-extrabold text-white">
                  Troubleshooting Diagnostics (Secrets Redacted)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowDiagnosticsDrawer(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeAnalysis && (
              <div className="p-3.5 rounded-xl bg-[#050E1A] border border-white/10 text-xs space-y-1">
                <div className="font-bold text-white">{activeAnalysis.profileName}</div>
                <div className="text-slate-400">
                  Engine: {activeAnalysis.engineFamily}{' '}
                  {activeAnalysis.unityVersion || ''} ({activeAnalysis.unityBackend || 'N/A'})
                </div>
                <div className="text-slate-400">
                  Arabic Font Check: {activeAnalysis.arabicFontStatus}
                </div>
                <div className="text-slate-400">
                  RTL Check: {activeAnalysis.rtlRenderingStatus}
                </div>
              </div>
            )}

            {activeEntries.some((e) => Boolean(e.translatedText.trim())) && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Sample Translated Strings ({activeEntries.filter((e) => Boolean(e.translatedText.trim())).length} total)
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                  {activeEntries
                    .filter((e) => Boolean(e.translatedText.trim()))
                    .slice(0, 6)
                    .map((sample) => (
                      <div
                        key={sample.entryId}
                        className="p-2.5 rounded-xl bg-[#050E1A] border border-white/10 text-[11px] space-y-1"
                      >
                        <div className="font-mono text-[10px] text-sky-300 truncate">
                          {sample.stableKey}
                        </div>
                        <div className="text-slate-400 line-clamp-1">{sample.sourceText}</div>
                        <div dir="rtl" className="text-emerald-200 font-semibold">
                          {sample.translatedText}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            <div className="flex-1 min-h-0 flex flex-col space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Session Event Trace
              </div>
              <div className="flex-1 overflow-y-auto rounded-xl bg-[#040B14] border border-white/10 p-3 font-mono text-[11px] text-slate-300 space-y-1">
                {diagnosticTrace.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
