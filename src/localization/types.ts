export type LocalizationCompatibilityState =
  | 'Supported'
  | 'Partially Supported'
  | 'Requires Manual Configuration'
  | 'Not Supported'
  | 'Analysis Failed';

export type MatrixVerificationStatus =
  | 'Fully Tested'
  | 'Extraction Verified'
  | 'Translation Verified'
  | 'RTL Verified'
  | 'Installation Verified'
  | 'Partially Supported'
  | 'Not Installed Locally'
  | 'Not Supported';

export type LocalizationEntryStatus =
  | 'untranslated'
  | 'draft'
  | 'translated'
  | 'needs_review'
  | 'approved'
  | 'rejected'
  | 'validation_failed';

export type LocalizationEntryCategory =
  | 'ui'
  | 'menu'
  | 'dialogue'
  | 'quest'
  | 'item'
  | 'ability'
  | 'boss'
  | 'story'
  | 'journal'
  | 'tutorial'
  | 'achievement'
  | 'system';

export type LocalizationProjectStatus =
  | 'analyzed'
  | 'extracted'
  | 'in_progress'
  | 'needs_attention'
  | 'ready_to_install'
  | 'installed';

export type SafeInstallMethod =
  | 'unity_mono_runtime_hook'
  | 'unity_il2cpp_ori_hook'
  | 'shaping_staged_override'
  | 'override_directory'
  | 'bepinex_translation_override'
  | 'package_export_only'
  | 'none';

export interface FontGlyphCoverageReport {
  fontName: string;
  sourceAsset: string;
  embeddedSfntFound: boolean;
  hasCmapTable: boolean;
  basicArabicCovered: number;
  basicArabicTotal: number;
  presentationFormsCovered: number;
  presentationFormsTotal: number;
  arabicPunctuationSupported: boolean;
  arabicDigitsSupported: boolean;
  isArabicReady: boolean;
  notes: string;
}

export interface DetectedResourceSummary {
  relativePath: string;
  format: string;
  encoding: string;
  estimatedEntries: number;
  sha256: string;
}

export interface GameCompatibilityAnalysis {
  canonicalGameId: string;
  gameTitle: string;
  installedVerified: boolean;
  installPath: string | null;
  engineFamily: string;
  unityVersion: string | null;
  unityBackend: string | null;
  gameVersionSignature: string | null;
  profileId: string;
  profileName: string;
  compatibilityState: LocalizationCompatibilityState;
  matrixVerificationStatus: MatrixVerificationStatus;
  detectedFormats: string[];
  sourceResources: DetectedResourceSummary[];
  extractableEntriesCount: number;
  versionUnderstood: boolean;
  arabicFontStatus: string;
  rtlRenderingStatus: string;
  safeInstallMethod: SafeInstallMethod;
  safeInstallDescription: string;
  existingCommunityModDetected: boolean;
  fontsInspected: FontGlyphCoverageReport[];
  limitations: string[];
  recommendations: string[];
  analyzedAt: string;
}

export interface LocalizationProject extends GameCompatibilityAnalysis {
  projectId: string;
  sourceLanguage: 'en';
  targetLanguage: 'ar';
  projectStatus: LocalizationProjectStatus;
  extractedCount: number;
  translatedCount: number;
  approvedCount: number;
  reviewCount: number;
  failedValidationCount: number;
  selectedFallbackFont?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LocalizationEntry {
  entryId: string;
  projectId: string;
  stableKey: string;
  resourceFile: string;
  resourcePath: string;
  category: LocalizationEntryCategory | string;
  sourceText: string;
  speaker: string | null;
  contextNotes: string | null;
  placeholders: string[];
  encoding: string;
  translatedText: string;
  status: LocalizationEntryStatus;
  providerId: string | null;
  providerConfidence: number | null;
  reviewerNotes: string | null;
  validationIssues: string[];
  sourceHash: string;
  updatedAt: string;
}

export type GlossaryTermCategory =
  | 'character'
  | 'location'
  | 'organization'
  | 'weapon'
  | 'item'
  | 'skill'
  | 'ability'
  | 'proper_noun'
  | 'terminology';

export interface GlossaryTerm {
  termId: string;
  projectId: string; // '__global__' or projectId
  scope: 'global' | 'game' | 'character';
  termCategory: GlossaryTermCategory;
  sourceTerm: string;
  targetTerm: string;
  doNotTranslate: boolean;
  characterContext?: string | null;
  notes?: string | null;
  alternativeCandidates?: string[];
  updatedAt: string;
}

export interface TranslationMemoryEntry {
  tmId: string;
  sourceText: string;
  normalizedSource: string;
  targetText: string;
  contextCategory: string;
  speakerArchetype?: string | null;
  canonicalGameId: string;
  genre?: string | null;
  status: 'approved' | 'reviewed';
  reviewerNotes?: string | null;
  versionTag?: string | null;
  updatedAt: string;
}

export interface QaIssueDetail {
  code:
    | 'MISSING_PLACEHOLDER'
    | 'EXTRA_PLACEHOLDER'
    | 'UNBALANCED_HIGHLIGHT_TAGS'
    | 'ENCODING_CORRUPTION'
    | 'MOJIBAKE_DETECTED'
    | 'PRESENTATION_FORMS_IN_SOURCE'
    | 'STRAY_BIDI_CONTROL'
    | 'UNTRANSLATED_SEGMENT'
    | 'LATIN_PUNCTUATION_IN_ARABIC'
    | 'GLOSSARY_MISMATCH'
    | 'DO_NOT_TRANSLATE_VIOLATION'
    | 'AMBIGUOUS_GLOSSARY_TERM'
    | 'TERMINOLOGY_INCONSISTENCY'
    | 'SUBTITLE_LINE_TOO_LONG'
    | 'SUBTITLE_HIGH_CPS'
    | 'BIDI_MIXED_TOKEN_HAZARD';
  severity: 'critical' | 'warning' | 'info';
  blocksInstallation: boolean;
  message: string;
}

export interface EntryValidationOutcome {
  normalizedArabic: string;
  issues: QaIssueDetail[];
  recommendedStatus: LocalizationEntryStatus;
  hasCriticalFailure: boolean;
  requiresHumanReview: boolean;
  estimatedSubtitleCps?: number;
}

export interface DeploymentFileAction {
  relativePath: string;
  absolutePath: string;
  action: 'create' | 'override_existing';
  conflictDetected: boolean;
  existingSha256: string | null;
  encoding: string;
}

export interface LocalizationInstallPlan {
  projectId: string;
  canonicalGameId: string;
  gameTitle: string;
  gameVersionSignature: string;
  versionDriftDetected: boolean;
  versionDriftMessage: string | null;
  canInstall: boolean;
  deploymentMethod: SafeInstallMethod | string;
  destinationRoot: string;
  backupDirectory: string;
  readyEntriesCount: number;
  blockedFailedValidationCount: number;
  filesToWrite: DeploymentFileAction[];
  warnings: string[];
}

export interface LocalizationDeploymentRecord {
  deploymentId: string;
  projectId: string;
  canonicalGameId: string;
  actionType: 'install' | 'restore';
  deploymentMethod: string;
  targetPath: string;
  backupDir: string | null;
  gameVersionSignature: string | null;
  filesManifest: Array<{
    relativePath: string;
    absolutePath: string;
    existedBefore: boolean;
    backupFilePath: string | null;
    originalSha256: string | null;
    installedSha256: string;
  }>;
  status: 'installed' | 'staged_export_only' | 'restored' | 'completed';
  createdAt: string;
  restoredAt: string | null;
  summary: string;
}

export type TranslationProviderId =
  | 'studio_glossary_assisted'
  | 'local_ollama'
  | 'gemini_api'
  | 'openai_compatible'
  | 'manual_only';

export interface ProviderSecretStatus {
  configured: boolean;
  hasApiKey: boolean;
  maskedKey: string | null;
  endpoint: string | null;
  model: string | null;
}

export interface UglLocalizationPackage {
  format: 'ugl_localization_package_v1';
  exportedAt: string;
  canonicalGameId: string;
  gameTitle: string;
  compatibleGameVersion: string;
  profileId: string;
  sourceLanguage: 'en';
  targetLanguage: 'ar';
  supportedResourceFormats: string[];
  recommendedFallbackFont: string;
  validationSummary: {
    totalEntries: number;
    translatedEntries: number;
    approvedEntries: number;
    criticalValidationFailures: number;
    rtlVerified: boolean;
  };
  installationInstructions: string[];
  compatibilityNotes: string[];
  glossary: Array<{
    sourceTerm: string;
    targetTerm: string;
    termCategory: GlossaryTermCategory;
    doNotTranslate: boolean;
  }>;
  translations: Array<{
    stableKey: string;
    resourcePath: string;
    category: string;
    arabicText: string;
    status: LocalizationEntryStatus;
    placeholders: string[];
    sourceHash: string;
  }>;
}

export interface UnityTargetCompatibilityRow {
  profileId: 'hollow_knight' | 'deaths_door' | 'ori_blind_forest' | 'ori_will_of_wisps';
  gameTitle: string;
  studio: string;
  installedOnThisPc: boolean;
  gameVersionTested: string;
  unityBuildType: string;
  resourceFormatsIdentified: string;
  textExtractionCapability: string;
  translationImportExport: string;
  arabicFontSupport: string;
  rtlRenderingCapability: string;
  safeInstallationMethod: string;
  rollbackCapability: string;
  inGameVerificationStatus: MatrixVerificationStatus;
}

// ============================================================================
// ONE-CLICK GEMINI LOCALIZATION WORKFLOW, PROGRESS, ERROR & 3-STAGE REPORT TYPES
// ============================================================================

export type OneClickStepId =
  | 'analyzing_game'
  | 'extracting_text'
  | 'translating_gemini'
  | 'validating_arabic'
  | 'preparing_localization'
  | 'installing_localization'
  | 'verifying_result';

export type LocalizationErrorCategory =
  | 'gemini_api'
  | 'extraction'
  | 'encoding'
  | 'arabic_font'
  | 'rtl_rendering'
  | 'compatibility'
  | 'validation'
  | 'installation';

export interface StructuredLocalizationError {
  title: string;
  operationStage: string;
  affectedTarget: string;
  category: LocalizationErrorCategory;
  categoryLabel: string;
  technicalReason: string;
  canRecoverAutomatically: boolean;
  recoverySummary: string;
  requiredAction: string;
}

export interface GeminiKeyVerificationStatus {
  configured: boolean;
  valid: boolean;
  endpointType: string | null;
  model: string | null;
  errorCode: string | null;
  message: string;
}

export type IndependentStageTone = 'emerald' | 'sky' | 'amber' | 'rose' | 'slate';

export interface IndependentStageResult {
  stageNumber: 1 | 2 | 3;
  stageTitle: string;
  statusBadge: string;
  tone: IndependentStageTone;
  summary: string;
  details: string[];
}

export interface ThreeStageCompletionReport {
  completedAt: string;
  gameTitle: string;
  canonicalGameId: string;
  geminiModelUsed: string;
  totalExtracted: number;
  totalTranslated: number;
  totalValidatedClean: number;
  validationErrorsCount: number;
  tmReusedCount: number;
  filesInstalled: boolean;
  backupCreated: boolean;
  backupLocation: string | null;
  inGameRenderingVerified: boolean;
  stage1ExtractionAndTranslation: IndependentStageResult;
  stage2PreparationAndApplication: IndependentStageResult;
  stage3InGameRenderingVerification: IndependentStageResult;
}
