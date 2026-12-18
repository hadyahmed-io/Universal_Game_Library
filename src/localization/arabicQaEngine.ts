import {
  EntryValidationOutcome,
  GlossaryTerm,
  LocalizationEntry,
  LocalizationEntryStatus,
  QaIssueDetail,
} from './types';

// ============================================================================
// 1. PLACEHOLDER & ENGINE TAG VALIDATOR (SECTION 8.2)
// ============================================================================

/**
 * Extracts all structural game placeholders, rich-text tags, printf specifiers,
 * Death's Door dialogue tags ([speed10], [pause], [beat], [/]), and Moon-ity tokens ([Bash], #...#).
 */
export function extractGamePlaceholders(text: string): string[] {
  if (!text) return [];
  const tokens: string[] = [];
  const len = text.length;
  let i = 0;

  while (i < len) {
    const ch = text[i];

    // 1. Braced variables: {player_name}, {item_name}, {0}
    if (ch === '{') {
      const end = text.indexOf('}', i + 1);
      if (end !== -1 && end - i <= 44 && !text.slice(i, end + 1).includes('\n')) {
        tokens.push(text.slice(i, end + 1));
        i = end + 1;
        continue;
      }
    }

    // 2. Bracket commands / controller bindings: [speed10], [/], [pause], [beat], [COLOR=RED], [Bash], [Jump]
    if (ch === '[') {
      const end = text.indexOf(']', i + 1);
      if (end !== -1 && end - i <= 44 && !text.slice(i, end + 1).includes('\n')) {
        tokens.push(text.slice(i, end + 1));
        i = end + 1;
        continue;
      }
    }

    // 3. Rich-text / XML tags: <i>, </i>, <b>, </b>, <size=50>, <color=#ff0000>, <br>, <page>
    if (ch === '<') {
      const end = text.indexOf('>', i + 1);
      if (end !== -1 && end - i >= 2 && end - i <= 50) {
        const slice = text.slice(i, end + 1);
        if (!slice.includes('\n') && /^<\/?[A-Za-z]/.test(slice)) {
          tokens.push(slice);
          i = end + 1;
          continue;
        }
      }
    }

    // 4. Printf variables: %s, %d, %i, %f, %u, %1$s
    if (ch === '%' && i + 1 < len) {
      const m = text.slice(i).match(/^%(?:\d+\$)?[sdifu]/);
      if (m) {
        tokens.push(m[0]);
        i += m[0].length;
        continue;
      }
    }

    // 5. Moon-ity #...# highlight spans (track balanced pairs)
    if (ch === '#') {
      const end = text.indexOf('#', i + 1);
      if (end !== -1 && end > i + 1 && end - i <= 52 && !text.slice(i + 1, end).includes('\n')) {
        tokens.push('#...#');
        i = end + 1;
        continue;
      }
    }

    i += 1;
  }

  return tokens;
}

export function validatePlaceholdersExact(
  sourceText: string,
  translatedText: string
): QaIssueDetail[] {
  const issues: QaIssueDetail[] = [];
  const srcTokens = extractGamePlaceholders(sourceText);
  const dstTokens = extractGamePlaceholders(translatedText);

  const countMap = (arr: string[]) => {
    const m = new Map<string, number>();
    for (const t of arr) {
      m.set(t, (m.get(t) ?? 0) + 1);
    }
    return m;
  };

  const srcCounts = countMap(srcTokens);
  const dstCounts = countMap(dstTokens);

  for (const [tok, expected] of srcCounts.entries()) {
    if (tok === '#...#') continue;
    const actual = dstCounts.get(tok) ?? 0;
    if (actual < expected) {
      issues.push({
        code: 'MISSING_PLACEHOLDER',
        severity: 'critical',
        blocksInstallation: true,
        message: `Missing required game placeholder/tag '${tok}' (expected ${expected}, found ${actual}).`,
      });
    } else if (actual > expected) {
      issues.push({
        code: 'EXTRA_PLACEHOLDER',
        severity: 'critical',
        blocksInstallation: true,
        message: `Duplicated game placeholder/tag '${tok}' (expected ${expected}, found ${actual}).`,
      });
    }
  }

  for (const [tok, actual] of dstCounts.entries()) {
    if (tok === '#...#') continue;
    if (!srcCounts.has(tok) && actual > 0) {
      issues.push({
        code: 'EXTRA_PLACEHOLDER',
        severity: 'critical',
        blocksInstallation: true,
        message: `Unexpected or translated placeholder/tag '${tok}' not present in original string.`,
      });
    }
  }

  // Check balanced Moon-ity '#' highlight markers if source uses them
  const srcHashCount = (sourceText.match(/#/g) || []).length;
  if (srcHashCount >= 2 && srcHashCount % 2 === 0) {
    const dstHashCount = (translatedText.match(/#/g) || []).length;
    if (dstHashCount !== srcHashCount) {
      issues.push({
        code: 'UNBALANCED_HIGHLIGHT_TAGS',
        severity: 'critical',
        blocksInstallation: true,
        message: `Unbalanced '#' highlight markers (source has ${srcHashCount}, Arabic translation has ${dstHashCount}).`,
      });
    }
  }

  return issues;
}

// ============================================================================
// 2. UNICODE NORMALIZATION & ENCODING VALIDATOR (SECTION 9.4)
// ============================================================================

export function normalizeArabicNfc(input: string): string {
  if (!input) return '';
  return input.normalize('NFC');
}

const WINDOWS_1256_MAP = new Set<string>([
  '،', '؛', '؟', 'ء', 'آ', 'أ', 'ؤ', 'إ', 'ئ', 'ا', 'ب', 'ة', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ',
  'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ع', 'غ', 'ـ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و',
  'ى', 'ي', 'ً', 'ٌ', 'ٍ', 'َ', 'ُ', 'ِ', 'ّ', 'ْ',
]);

export function verifyEncodingRoundTrip(
  text: string,
  targetEncoding: string = 'UTF-8'
): { ok: boolean; reason?: string } {
  const normalized = normalizeArabicNfc(text);
  if (normalized.includes('\uFFFD') || normalized.includes('\u0000')) {
    return {
      ok: false,
      reason: 'Contains Unicode replacement character (U+FFFD) or NUL byte corruption.',
    };
  }

  if (targetEncoding === 'Windows-1256') {
    for (const ch of normalized) {
      const code = ch.codePointAt(0) ?? 0;
      if (code >= 0x80 && !WINDOWS_1256_MAP.has(ch)) {
        return {
          ok: false,
          reason: `Character '${ch}' (U+${code.toString(16).toUpperCase()}) cannot survive Windows-1256 round-trip without mojibake; use UTF-8.`,
        };
      }
    }
  }

  // UTF-8 byte round-trip check
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  try {
    const encoded = encoder.encode(normalized);
    const decoded = decoder.decode(encoded);
    if (decoded !== normalized) {
      return { ok: false, reason: 'UTF-8 encode/decode round-trip altered string content.' };
    }
  } catch {
    return { ok: false, reason: 'Invalid UTF-8 surrogate sequence detected.' };
  }

  return { ok: true };
}

export function validateUnicodeIntegrity(
  translatedText: string,
  targetEncoding = 'UTF-8'
): QaIssueDetail[] {
  const issues: QaIssueDetail[] = [];

  if (translatedText.includes('\uFFFD') || /\?{3,}/.test(translatedText) || /Ã.|Ø.|Ù./.test(translatedText)) {
    issues.push({
      code: 'MOJIBAKE_DETECTED',
      severity: 'critical',
      blocksInstallation: true,
      message: 'Detected replacement symbols (), question-mark loss (???), or UTF-8/Latin-1 mojibake.',
    });
  }

  const rt = verifyEncodingRoundTrip(translatedText, targetEncoding);
  if (!rt.ok) {
    issues.push({
      code: 'ENCODING_CORRUPTION',
      severity: 'critical',
      blocksInstallation: true,
      message: rt.reason || 'Failed Unicode serialization round-trip check.',
    });
  }

  // Never store pre-shaped Arabic Presentation Forms-B (U+FE70..U+FEFC) as canonical source truth!
  if (/[\uFB50-\uFDFF\uFE70-\uFEFC]/.test(translatedText)) {
    issues.push({
      code: 'PRESENTATION_FORMS_IN_SOURCE',
      severity: 'warning',
      blocksInstallation: false,
      message:
        'Contains hardcoded Arabic Presentation Forms (U+FE70..U+FEFC). Keep canonical translations in logical Unicode (U+0600..U+06FF) and apply shaping only at target export if needed.',
    });
  }

  // Detect stray legacy BiDi overrides (LRO/RLO U+202D/U+202E)
  if (/[\u202A-\u202E]/.test(translatedText)) {
    issues.push({
      code: 'STRAY_BIDI_CONTROL',
      severity: 'warning',
      blocksInstallation: false,
      message:
        'Contains legacy directional override characters (U+202A..U+202E). Prefer logical Unicode order or explicit BiDi isolates (U+2067..U+2069).',
    });
  }

  return issues;
}

// ============================================================================
// 3. ADVANCED ARABIC RTL, MIXED-DIRECTION & CONTEXTUAL SHAPING ENGINE (SEC 9)
// ============================================================================

export function containsArabicScript(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(text);
}

/**
 * Strips game placeholders and tags so linguistic checks inspect only human prose.
 */
export function stripPlaceholdersAndTags(text: string): string {
  let out = text;
  const phs = extractGamePlaceholders(text);
  for (const ph of phs) {
    if (ph !== '#...#') {
      out = out.split(ph).join(' ');
    }
  }
  return out.replace(/#/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Deliberately wraps LTR technical tokens/placeholders ([Bash], {0}, %s, 4k 60fps) in
 * Unicode First-Strong / LTR Isolates (U+2066 LRI ... U+2069 PDI) ONLY when generating
 * an explicit BiDi-isolated preview or export for engines whose BiDi resolver misorders brackets.
 * Never reverses Arabic character order!
 */
export function wrapMixedTokensWithBidiIsolates(logicalArabic: string): string {
  const LRI = '\u2066';
  const PDI = '\u2069';
  return logicalArabic.replace(
    /(\{[^{}\n]{1,40}\}|\[[^[\]\n]{1,40}\]|%(?:\d+\$)?[sdifu])/g,
    `${LRI}$1${PDI}`
  );
}

export function stripBidiIsolates(text: string): string {
  return text.replace(/[\u2066-\u2069\u200E\u200F]/g, '');
}

/**
 * Contextual Arabic letter-joining table (Isolated, Final, Initial, Medial) for the Visual
 * Font-Shaping Inspector & reversible legacy-engine export preview.
 * NOTE: Canonical translations in UGL are ALWAYS stored in unreversed logical UTF-8 (U+0600..U+06FF)!
 */
const ARABIC_FORMS: Record<
  number,
  [isolated: number, finalForm: number, initial: number | null, medial: number | null]
> = {
  0x0621: [0xfe80, 0xfe80, null, null], // ء
  0x0622: [0xfe81, 0xfe82, null, null], // آ
  0x0623: [0xfe83, 0xfe84, null, null], // أ
  0x0624: [0xfe85, 0xfe86, null, null], // ؤ
  0x0625: [0xfe87, 0xfe88, null, null], // إ
  0x0626: [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c], // ئ
  0x0627: [0xfe8d, 0xfe8e, null, null], // ا
  0x0628: [0xfe8f, 0xfe90, 0xfe91, 0xfe92], // ب
  0x0629: [0xfe93, 0xfe94, null, null], // ة
  0x062a: [0xfe95, 0xfe96, 0xfe97, 0xfe98], // ت
  0x062b: [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c], // ث
  0x062c: [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0], // ج
  0x062d: [0xfea1, 0xfea2, 0xfea3, 0xfea4], // ح
  0x062e: [0xfea5, 0xfea6, 0xfea7, 0xfea8], // خ
  0x062f: [0xfea9, 0xfeaa, null, null], // د
  0x0630: [0xfeab, 0xfeac, null, null], // ذ
  0x0631: [0xfead, 0xfeae, null, null], // ر
  0x0632: [0xfeaf, 0xfeb0, null, null], // ز
  0x0633: [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4], // س
  0x0634: [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8], // ش
  0x0635: [0xfeb9, 0xfeba, 0xfebb, 0xfebc], // ص
  0x0636: [0xfebd, 0xfebe, 0xfebf, 0xfec0], // ض
  0x0637: [0xfec1, 0xfec2, 0xfec3, 0xfec4], // ط
  0x0638: [0xfec5, 0xfec6, 0xfec7, 0xfec8], // ظ
  0x0639: [0xfec9, 0xfeca, 0xfecb, 0xfecc], // ع
  0x063a: [0xfecd, 0xfece, 0xfecf, 0xfed0], // غ
  0x0641: [0xfed1, 0xfed2, 0xfed3, 0xfed4], // ف
  0x0642: [0xfed5, 0xfed6, 0xfed7, 0xfed8], // ق
  0x0643: [0xfed9, 0xfeda, 0xfedb, 0xfedc], // ك
  0x0644: [0xfedd, 0xfede, 0xfedf, 0xfee0], // ل
  0x0645: [0xfee1, 0xfee2, 0xfee3, 0xfee4], // م
  0x0646: [0xfee5, 0xfee6, 0xfee7, 0xfee8], // ن
  0x0647: [0xfee9, 0xfeea, 0xfeeb, 0xfeec], // ه
  0x0648: [0xfeed, 0xfeee, null, null], // و
  0x0649: [0xfeef, 0xfef0, null, null], // ى
  0x064a: [0xfef1, 0xfef2, 0xfef3, 0xfef4], // ي
};

const LAM_ALEF_LIGATURES: Record<number, [isolated: number, finalForm: number]> = {
  0x0622: [0xfef5, 0xfef6], // لآ
  0x0623: [0xfef7, 0xfef8], // لأ
  0x0625: [0xfef9, 0xfefa], // لإ
  0x0627: [0xfefb, 0xfefc], // لا
};

function isArabicDiacritic(cp: number): boolean {
  return cp >= 0x064b && cp <= 0x065f;
}

function canConnectAfter(cp: number): boolean {
  if (cp === 0x0640) return true; // Tatweel
  const entry = ARABIC_FORMS[cp];
  return Boolean(entry && entry[2] !== null);
}

function canConnectBefore(cp: number): boolean {
  if (cp === 0x0640) return true;
  return Boolean(ARABIC_FORMS[cp]);
}

/**
 * Computes contextual shaped glyphs (logical reading order, preserving all diacritics,
 * Lam-Alef ligatures, English words, numbers, and placeholders untouched) for diagnostic verification.
 */
export function computeArabicContextualJoiningDiagnostic(logicalText: string): {
  shapedLogicalPreview: string;
  joinedLettersCount: number;
  lamAlefLigaturesCount: number;
} {
  const cps = Array.from(logicalText).map((c) => c.codePointAt(0) ?? 0);
  const out: number[] = [];
  let joinedCount = 0;
  let ligatureCount = 0;

  const findPrevBase = (idx: number): number | null => {
    for (let k = idx - 1; k >= 0; k--) {
      if (!isArabicDiacritic(cps[k])) return cps[k];
    }
    return null;
  };

  const findNextBase = (idx: number): { cp: number; index: number } | null => {
    for (let k = idx + 1; k < cps.length; k++) {
      if (!isArabicDiacritic(cps[k])) return { cp: cps[k], index: k };
    }
    return null;
  };

  let i = 0;
  while (i < cps.length) {
    const cp = cps[i];
    if (cp === 0x0644) {
      const next = findNextBase(i);
      if (next && LAM_ALEF_LIGATURES[next.cp]) {
        const prev = findPrevBase(i);
        const joinPrev = prev !== null && canConnectAfter(prev);
        const lig = LAM_ALEF_LIGATURES[next.cp][joinPrev ? 1 : 0];
        out.push(lig);
        ligatureCount += 1;
        joinedCount += 2;
        // Preserve any diacritics between Lam and Alef
        for (let d = i + 1; d < next.index; d++) {
          out.push(cps[d]);
        }
        i = next.index + 1;
        continue;
      }
    }

    const forms = ARABIC_FORMS[cp];
    if (!forms) {
      out.push(cp);
      i += 1;
      continue;
    }

    const prev = findPrevBase(i);
    const next = findNextBase(i);
    const joinPrev = prev !== null && canConnectAfter(prev);
    const joinNext = next !== null && forms[2] !== null && canConnectBefore(next.cp);

    if (joinPrev && joinNext && forms[3] !== null) {
      out.push(forms[3]);
      joinedCount += 1;
    } else if (!joinPrev && joinNext && forms[2] !== null) {
      out.push(forms[2]);
      joinedCount += 1;
    } else if (joinPrev && !joinNext) {
      out.push(forms[1]);
      joinedCount += 1;
    } else {
      out.push(forms[0]);
    }
    i += 1;
  }

  return {
    shapedLogicalPreview: String.fromCodePoint(...out),
    joinedLettersCount: joinedCount,
    lamAlefLigaturesCount: ligatureCount,
  };
}

function splitProtectedEngineTagsForShaping(
  line: string
): Array<{ isTag: boolean; value: string }> {
  const out: Array<{ isTag: boolean; value: string }> = [];
  let plain = '';
  let i = 0;
  const len = line.length;

  while (i < len) {
    const ch = line[i];
    if (ch === '<') {
      const end = line.indexOf('>', i + 1);
      if (end !== -1 && end - i <= 50 && /^<\/?[A-Za-z]/.test(line.slice(i, end + 1))) {
        if (plain) {
          out.push({ isTag: false, value: plain });
          plain = '';
        }
        out.push({ isTag: true, value: line.slice(i, end + 1) });
        i = end + 1;
        continue;
      }
    }
    if (ch === '[') {
      const end = line.indexOf(']', i + 1);
      if (end !== -1 && end - i <= 42) {
        if (plain) {
          out.push({ isTag: false, value: plain });
          plain = '';
        }
        out.push({ isTag: true, value: line.slice(i, end + 1) });
        i = end + 1;
        continue;
      }
    }
    if (ch === '{') {
      const end = line.indexOf('}', i + 1);
      if (end !== -1 && end - i <= 42) {
        if (plain) {
          out.push({ isTag: false, value: plain });
          plain = '';
        }
        out.push({ isTag: true, value: line.slice(i, end + 1) });
        i = end + 1;
        continue;
      }
    }
    plain += ch;
    i += 1;
  }
  if (plain) out.push({ isTag: false, value: plain });
  return out;
}

function preReverseEmbeddedLtrForTmpRtl(shapedSegment: string): string {
  const chars = Array.from(shapedSegment);
  const n = chars.length;
  let out = '';
  let i = 0;
  const isAlnum = (c: string) => /^[A-Za-z0-9]$/.test(c);
  const isBridge = (c: string) =>
    c === ' ' || c === '.' || c === ':' || c === '%' || c === '/' || c === '-' || c === '+';

  while (i < n) {
    if (!isAlnum(chars[i])) {
      out += chars[i];
      i += 1;
      continue;
    }
    const start = i;
    let lastEnd = i + 1;
    let cur = i + 1;
    while (cur < n) {
      if (isAlnum(chars[cur]) || chars[cur] === '%') {
        cur += 1;
        lastEnd = cur;
      } else if (isBridge(chars[cur]) && cur + 1 < n && isAlnum(chars[cur + 1])) {
        cur += 1;
      } else {
        break;
      }
    }
    for (let k = lastEnd - 1; k >= start; k--) {
      out += chars[k];
    }
    i = lastEnd;
  }
  return out;
}

/**
 * Shapes logical UTF-8 Arabic for Unity TextMeshPro (`isRightToLeftText = true`):
 * connects Arabic letters into Presentation Forms-B, forms Lam-Alef ligatures (لا لأ لإ لآ),
 * preserves engine tags ([speed10], [pause], {0}, <i>), and pre-stabilizes embedded English/numbers
 * (e.g. "120 FPS", "25%", "Steam") so TMP displays them upright left-to-right inside RTL sentences!
 */
export function shapeArabicForTmpRtl(logicalText: string): string {
  if (!logicalText || !containsArabicScript(logicalText)) return logicalText;
  return logicalText
    .split('\n')
    .map((rawLine) => {
      const hadCr = rawLine.endsWith('\r');
      const body = hadCr ? rawLine.slice(0, -1) : rawLine;
      const built = splitProtectedEngineTagsForShaping(body)
        .map((sl) =>
          sl.isTag
            ? sl.value
            : preReverseEmbeddedLtrForTmpRtl(
                computeArabicContextualJoiningDiagnostic(sl.value).shapedLogicalPreview
              )
        )
        .join('');
      return hadCr ? `${built}\r` : built;
    })
    .join('\n');
}

/**
 * Shapes logical UTF-8 Arabic into visual Right-to-Left line order for renderers without `isRightToLeftText`,
 * preserving connected letters, Lam-Alef ligatures, mirrored brackets, upright English/numbers, and tags.
 */
export function shapeArabicForVisualRtl(logicalText: string): string {
  if (!logicalText || !containsArabicScript(logicalText)) return logicalText;
  const mirror = (c: string) =>
    c === '(' ? ')' : c === ')' ? '(' : c === '«' ? '»' : c === '»' ? '«' : c;

  return logicalText
    .split('\n')
    .map((rawLine) => {
      const hadCr = rawLine.endsWith('\r');
      const body = hadCr ? rawLine.slice(0, -1) : rawLine;
      const chunks = splitProtectedEngineTagsForShaping(body).map((sl) => {
        if (sl.isTag) return sl.value;
        const stabilized = preReverseEmbeddedLtrForTmpRtl(
          computeArabicContextualJoiningDiagnostic(sl.value).shapedLogicalPreview
        );
        return Array.from(stabilized).reverse().map(mirror).join('');
      });
      chunks.reverse();
      return hadCr ? `${chunks.join('')}\r` : chunks.join('');
    })
    .join('\n');
}

// ============================================================================
// 4. LINGUISTIC, GLOSSARY, CONSISTENCY & SUBTITLE TIMING QA (SEC 8 & 11)
// ============================================================================

export function validateSubtitleReadability(
  sourceText: string,
  translatedText: string,
  category: string
): { issues: QaIssueDetail[]; estimatedCps?: number } {
  const issues: QaIssueDetail[] = [];
  const isDialogueOrSub =
    category === 'dialogue' || category === 'boss' || category === 'story' || category === 'subtitle';
  if (!isDialogueOrSub) return { issues };

  const cleanArabic = stripPlaceholdersAndTags(translatedText);
  if (!cleanArabic) return { issues };

  const lines = cleanArabic.split(/\r?\n/);
  const longestLine = lines.reduce((m, l) => Math.max(m, l.trim().length), 0);
  if (longestLine > 92) {
    issues.push({
      code: 'SUBTITLE_LINE_TOO_LONG',
      severity: 'warning',
      blocksInstallation: false,
      message: `Dialogue/subtitle line is ${longestLine} characters long (recommended <= 85 chars per line to avoid textbox clipping).`,
    });
  }

  // Estimate available display window from source word count + engine pause tags
  const cleanSrc = stripPlaceholdersAndTags(sourceText);
  const srcWords = cleanSrc.split(/\s+/).filter(Boolean).length;
  const pauseBonusSec =
    (sourceText.match(/\[longpause\]/gi)?.length ?? 0) * 1.1 +
    (sourceText.match(/\[pause\]|\[beat\]/gi)?.length ?? 0) * 0.5;
  const estimatedDurationSec = Math.max(2.2, srcWords / 2.6 + pauseBonusSec);
  const cps = Number((cleanArabic.length / estimatedDurationSec).toFixed(1));

  if (cps > 23 && cleanArabic.length > 48) {
    issues.push({
      code: 'SUBTITLE_HIGH_CPS',
      severity: 'info',
      blocksInstallation: false,
      message: `Estimated subtitle reading speed is ${cps} chars/sec across ~${estimatedDurationSec.toFixed(1)}s; verify comfortable reading pace in-game.`,
    });
  }

  return { issues, estimatedCps: cps };
}

/**
 * Full multi-stage QA check for a single localization entry.
 * Enforces placeholder parity, Unicode round-trip integrity, Arabic punctuation,
 * glossary compliance, Do-Not-Translate locks, and subtitle readability.
 */
export function validateLocalizationEntry(
  entry: Pick<
    LocalizationEntry,
    | 'stableKey'
    | 'category'
    | 'sourceText'
    | 'translatedText'
    | 'encoding'
    | 'speaker'
    | 'status'
  >,
  glossary: GlossaryTerm[] = []
): EntryValidationOutcome {
  const normalizedArabic = normalizeArabicNfc(entry.translatedText || '');
  if (!normalizedArabic.trim()) {
    return {
      normalizedArabic: '',
      issues: [],
      recommendedStatus: 'untranslated',
      hasCriticalFailure: false,
      requiresHumanReview: false,
    };
  }

  const issues: QaIssueDetail[] = [];

  // 1. Critical structural placeholder check
  issues.push(...validatePlaceholdersExact(entry.sourceText, normalizedArabic));

  // 2. Unicode & round-trip encoding check
  issues.push(...validateUnicodeIntegrity(normalizedArabic, entry.encoding || 'UTF-8'));

  // 3. Linguistic & Arabic script checks on prose outside placeholders
  const proseArabic = stripPlaceholdersAndTags(normalizedArabic);
  const proseSource = stripPlaceholdersAndTags(entry.sourceText);

  if (proseSource.length >= 3 && /[A-Za-z]{2,}/.test(proseSource) && !containsArabicScript(proseArabic)) {
    // Allow only if the entire source string is a Do-Not-Translate proper noun
    const isWhitelistedProperNoun = glossary.some(
      (g) =>
        g.doNotTranslate &&
        g.sourceTerm.trim().toLowerCase() === proseSource.trim().toLowerCase()
    );
    if (!isWhitelistedProperNoun) {
      issues.push({
        code: 'UNTRANSLATED_SEGMENT',
        severity: 'warning',
        blocksInstallation: false,
        message: 'Translation contains no Arabic script characters.',
      });
    }
  }

  // Check Latin comma/semicolon/question-mark adjacent to Arabic letters
  if (/[\u0600-\u06FF]\s*[,;?]/.test(proseArabic)) {
    issues.push({
      code: 'LATIN_PUNCTUATION_IN_ARABIC',
      severity: 'info',
      blocksInstallation: false,
      message: 'Uses Latin punctuation (, ; ?) after Arabic text; prefer Arabic punctuation (، ؛ ؟).',
    });
  }

  // 4. Glossary enforcement (Preferred terms, Do-Not-Translate locks, and Ambiguous terms)
  const srcLower = proseSource.toLowerCase();
  for (const term of glossary) {
    const needle = term.sourceTerm.trim();
    if (needle.length < 2) continue;
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordRe = new RegExp(`\\b${escaped}\\b`, 'i');
    if (!wordRe.test(srcLower)) continue;

    if (term.doNotTranslate) {
      if (!normalizedArabic.includes(needle)) {
        issues.push({
          code: 'DO_NOT_TRANSLATE_VIOLATION',
          severity: 'warning',
          blocksInstallation: false,
          message: `Glossary lock: '${needle}' is marked Do-Not-Translate and must remain unchanged.`,
        });
      }
    } else if (term.alternativeCandidates && term.alternativeCandidates.length > 1) {
      issues.push({
        code: 'AMBIGUOUS_GLOSSARY_TERM',
        severity: 'info',
        blocksInstallation: false,
        message: `Term '${needle}' has multiple candidate translations (${term.alternativeCandidates.join(' / ')}); verify context.`,
      });
    } else if (term.targetTerm.trim().length >= 2) {
      // Check root/stem or exact Arabic glossary target presence (ignoring leading 'ال' variations)
      const bareTarget = term.targetTerm.trim().replace(/^ال/, '');
      if (bareTarget.length >= 2 && !normalizedArabic.includes(bareTarget)) {
        issues.push({
          code: 'GLOSSARY_MISMATCH',
          severity: 'warning',
          blocksInstallation: false,
          message: `Source contains glossary term '${needle}' — expected preferred Arabic term '${term.targetTerm}'.`,
        });
      }
    }
  }

  // 5. Subtitle & dialogue readability check
  const subCheck = validateSubtitleReadability(
    entry.sourceText,
    normalizedArabic,
    entry.category
  );
  issues.push(...subCheck.issues);

  const hasCriticalFailure = issues.some((i) => i.blocksInstallation || i.severity === 'critical');
  const hasWarnings = issues.some((i) => i.severity === 'warning');
  const isHighStakesNarrative =
    entry.category === 'boss' ||
    entry.category === 'tutorial' ||
    entry.category === 'story';

  const requiresHumanReview = hasWarnings || isHighStakesNarrative;

  let recommendedStatus: LocalizationEntryStatus;
  if (hasCriticalFailure) {
    // Critical validation failure ALWAYS overrides approval or provider confidence!
    recommendedStatus = 'validation_failed';
  } else if (entry.status === 'approved' && !hasWarnings) {
    recommendedStatus = 'approved';
  } else if (entry.status === 'rejected') {
    recommendedStatus = 'rejected';
  } else if (requiresHumanReview) {
    recommendedStatus = 'needs_review';
  } else {
    recommendedStatus = 'translated';
  }

  return {
    normalizedArabic,
    issues,
    recommendedStatus,
    hasCriticalFailure,
    requiresHumanReview,
    estimatedSubtitleCps: subCheck.estimatedCps,
  };
}

/**
 * Project-wide cross-entry consistency check: detects identical source phrases translated inconsistently
 * within the same category.
 */
export function detectCrossEntryInconsistencies(
  entries: LocalizationEntry[]
): Array<{ sourceText: string; category: string; variants: string[]; entryKeys: string[] }> {
  const groups = new Map<string, { sourceText: string; category: string; map: Map<string, string[]> }>();

  for (const e of entries) {
    const tr = (e.translatedText || '').trim();
    if (!tr || e.status === 'rejected') continue;
    const normKey = `${e.category}::${e.sourceText.trim().toLowerCase()}`;
    let g = groups.get(normKey);
    if (!g) {
      g = { sourceText: e.sourceText, category: e.category, map: new Map() };
      groups.set(normKey, g);
    }
    const list = g.map.get(tr) ?? [];
    list.push(e.stableKey);
    g.map.set(tr, list);
  }

  const conflicts: Array<{
    sourceText: string;
    category: string;
    variants: string[];
    entryKeys: string[];
  }> = [];
  for (const g of groups.values()) {
    if (g.map.size > 1) {
      conflicts.push({
        sourceText: g.sourceText,
        category: g.category,
        variants: Array.from(g.map.keys()),
        entryKeys: Array.from(g.map.values()).flat(),
      });
    }
  }
  return conflicts;
}
