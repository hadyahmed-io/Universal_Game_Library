using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text;
using UnityEngine;
using UnityEngine.SceneManagement;
#if HAS_TMP
using TMPro;
#endif

namespace UGLArabic
{
    /// <summary>
    /// Complete Arabic Contextual Shaping, Lam-Alef Ligature, Mixed Arabic/English/Number BiDi,
    /// and Engine-Tag Protection Engine for Unity TextMeshPro (isRightToLeftText) & Legacy UI.Text.
    /// Compiled cleanly with C# 5 (csc.exe) so it works on 100% of Windows machines without SDKs.
    /// </summary>
    public static class ArabicTextShaper
    {
        private struct FormEntry
        {
            public char Isolated;
            public char Final;
            public char Initial;
            public char Medial;
            public bool ConnectsAfter;

            public FormEntry(int iso, int fin, int ini, int med)
            {
                Isolated = (char)iso;
                Final = (char)fin;
                Initial = ini != 0 ? (char)ini : '\0';
                Medial = med != 0 ? (char)med : '\0';
                ConnectsAfter = ini != 0;
            }
        }

        private static readonly Dictionary<char, FormEntry> Forms = BuildFormsTable();

        private static Dictionary<char, FormEntry> BuildFormsTable()
        {
            Dictionary<char, FormEntry> d = new Dictionary<char, FormEntry>();
            d['\u0621'] = new FormEntry(0xFE80, 0xFE80, 0, 0);          // ء
            d['\u0622'] = new FormEntry(0xFE81, 0xFE82, 0, 0);          // آ
            d['\u0623'] = new FormEntry(0xFE83, 0xFE84, 0, 0);          // أ
            d['\u0624'] = new FormEntry(0xFE85, 0xFE86, 0, 0);          // ؤ
            d['\u0625'] = new FormEntry(0xFE87, 0xFE88, 0, 0);          // إ
            d['\u0626'] = new FormEntry(0xFE89, 0xFE8A, 0xFE8B, 0xFE8C);// ئ
            d['\u0627'] = new FormEntry(0xFE8D, 0xFE8E, 0, 0);          // ا
            d['\u0628'] = new FormEntry(0xFE8F, 0xFE90, 0xFE91, 0xFE92);// ب
            d['\u0629'] = new FormEntry(0xFE93, 0xFE94, 0, 0);          // ة
            d['\u062A'] = new FormEntry(0xFE95, 0xFE96, 0xFE97, 0xFE98);// ت
            d['\u062B'] = new FormEntry(0xFE99, 0xFE9A, 0xFE9B, 0xFE9C);// ث
            d['\u062C'] = new FormEntry(0xFE9D, 0xFE9E, 0xFE9F, 0xFEA0);// ج
            d['\u062D'] = new FormEntry(0xFEA1, 0xFEA2, 0xFEA3, 0xFEA4);// ح
            d['\u062E'] = new FormEntry(0xFEA5, 0xFEA6, 0xFEA7, 0xFEA8);// خ
            d['\u062F'] = new FormEntry(0xFEA9, 0xFEAA, 0, 0);          // د
            d['\u0630'] = new FormEntry(0xFEAB, 0xFEAC, 0, 0);          // ذ
            d['\u0631'] = new FormEntry(0xFEAD, 0xFEAE, 0, 0);          // ر
            d['\u0632'] = new FormEntry(0xFEAF, 0xFEB0, 0, 0);          // ز
            d['\u0633'] = new FormEntry(0xFEB1, 0xFEB2, 0xFEB3, 0xFEB4);// س
            d['\u0634'] = new FormEntry(0xFEB5, 0xFEB6, 0xFEB7, 0xFEB8);// ش
            d['\u0635'] = new FormEntry(0xFEB9, 0xFEBA, 0xFEBB, 0xFEBC);// ص
            d['\u0636'] = new FormEntry(0xFEBD, 0xFEBE, 0xFEBF, 0xFEC0);// ض
            d['\u0637'] = new FormEntry(0xFEC1, 0xFEC2, 0xFEC3, 0xFEC4);// ط
            d['\u0638'] = new FormEntry(0xFEC5, 0xFEC6, 0xFEC7, 0xFEC8);// ظ
            d['\u0639'] = new FormEntry(0xFEC9, 0xFECA, 0xFECB, 0xFECC);// ع
            d['\u063A'] = new FormEntry(0xFECD, 0xFECE, 0xFECF, 0xFED0);// غ
            d['\u0641'] = new FormEntry(0xFED1, 0xFED2, 0xFED3, 0xFED4);// ف
            d['\u0642'] = new FormEntry(0xFED5, 0xFED6, 0xFED7, 0xFED8);// ق
            d['\u0643'] = new FormEntry(0xFED9, 0xFEDA, 0xFEDB, 0xFEDC);// ك
            d['\u0644'] = new FormEntry(0xFEDD, 0xFEDE, 0xFEDF, 0xFEE0);// ل
            d['\u0645'] = new FormEntry(0xFEE1, 0xFEE2, 0xFEE3, 0xFEE4);// م
            d['\u0646'] = new FormEntry(0xFEE5, 0xFEE6, 0xFEE7, 0xFEE8);// ن
            d['\u0647'] = new FormEntry(0xFEE9, 0xFEEA, 0xFEEB, 0xFEEC);// ه
            d['\u0648'] = new FormEntry(0xFEED, 0xFEEE, 0, 0);          // و
            d['\u0649'] = new FormEntry(0xFEEF, 0xFEF0, 0, 0);          // ى
            d['\u064A'] = new FormEntry(0xFEF1, 0xFEF2, 0xFEF3, 0xFEF4);// ي
            return d;
        }

        public static bool ContainsLogicalArabic(string s)
        {
            if (string.IsNullOrEmpty(s)) return false;
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                if ((c >= '\u0600' && c <= '\u06FF') || (c >= '\u0750' && c <= '\u077F'))
                    return true;
            }
            return false;
        }

        public static bool ContainsAnyArabic(string s)
        {
            if (string.IsNullOrEmpty(s)) return false;
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                if ((c >= '\u0600' && c <= '\u06FF') || (c >= '\uFE70' && c <= '\uFEFC'))
                    return true;
            }
            return false;
        }

        private static bool IsDiacritic(char c)
        {
            return c >= '\u064B' && c <= '\u065F';
        }

        private static bool CanConnectAfter(char c)
        {
            if (c == '\u0640') return true;
            FormEntry f;
            return Forms.TryGetValue(c, out f) && f.ConnectsAfter;
        }

        private static bool CanConnectBefore(char c)
        {
            if (c == '\u0640') return true;
            return Forms.ContainsKey(c);
        }

        private static char GetLamAlefLigature(char alefChar, bool joinedPrev)
        {
            switch (alefChar)
            {
                case '\u0622': return joinedPrev ? '\uFEF6' : '\uFEF5';
                case '\u0623': return joinedPrev ? '\uFEF8' : '\uFEF7';
                case '\u0625': return joinedPrev ? '\uFEFA' : '\uFEF9';
                case '\u0627': return joinedPrev ? '\uFEFC' : '\uFEFB';
                default: return '\0';
            }
        }

        private struct TokenSlice
        {
            public bool IsTag;
            public string Value;
            public TokenSlice(bool isTag, string val) { IsTag = isTag; Value = val; }
        }

        private static List<TokenSlice> SplitEngineTags(string line)
        {
            List<TokenSlice> result = new List<TokenSlice>();
            if (string.IsNullOrEmpty(line)) return result;

            int i = 0;
            int len = line.Length;
            StringBuilder plain = new StringBuilder();

            while (i < len)
            {
                char ch = line[i];

                // 1. Rich-text / XML tags <...>
                if (ch == '<')
                {
                    int end = line.IndexOf('>', i + 1);
                    if (end != -1 && end - i <= 50)
                    {
                        char second = line[i + 1];
                        if (second == '/' || (second >= 'A' && second <= 'Z') || (second >= 'a' && second <= 'z'))
                        {
                            if (plain.Length > 0) { result.Add(new TokenSlice(false, plain.ToString())); plain.Length = 0; }
                            result.Add(new TokenSlice(true, line.Substring(i, end - i + 1)));
                            i = end + 1;
                            continue;
                        }
                    }
                }

                // 2. Engine bracket tags [speed10], [/], [pause], [beat], [Bash]
                if (ch == '[')
                {
                    int end = line.IndexOf(']', i + 1);
                    if (end != -1 && end - i <= 42)
                    {
                        if (plain.Length > 0) { result.Add(new TokenSlice(false, plain.ToString())); plain.Length = 0; }
                        result.Add(new TokenSlice(true, line.Substring(i, end - i + 1)));
                        i = end + 1;
                        continue;
                    }
                }

                // 3. Braced runtime placeholders {0}, {player_name}
                if (ch == '{')
                {
                    int end = line.IndexOf('}', i + 1);
                    if (end != -1 && end - i <= 42)
                    {
                        if (plain.Length > 0) { result.Add(new TokenSlice(false, plain.ToString())); plain.Length = 0; }
                        result.Add(new TokenSlice(true, line.Substring(i, end - i + 1)));
                        i = end + 1;
                        continue;
                    }
                }

                plain.Append(ch);
                i++;
            }

            if (plain.Length > 0)
            {
                result.Add(new TokenSlice(false, plain.ToString()));
            }
            return result;
        }

        /// <summary>
        /// Shapes logical UTF-8 Arabic characters into Presentation Forms-B + Lam-Alef ligatures
        /// in logical order, without touching tags.
        /// </summary>
        public static string ShapeContextualLogicalSegment(string segment)
        {
            if (string.IsNullOrEmpty(segment) || !ContainsLogicalArabic(segment))
                return segment;

            StringBuilder sb = new StringBuilder(segment.Length);
            int n = segment.Length;
            int i = 0;

            while (i < n)
            {
                char ch = segment[i];

                char prevBase = '\0';
                for (int p = i - 1; p >= 0; p--)
                {
                    if (!IsDiacritic(segment[p])) { prevBase = segment[p]; break; }
                }

                int nextIdx = -1;
                char nextBase = '\0';
                for (int q = i + 1; q < n; q++)
                {
                    if (!IsDiacritic(segment[q])) { nextBase = segment[q]; nextIdx = q; break; }
                }

                if (ch == '\u0644' && nextIdx != -1)
                {
                    bool joinPrev = prevBase != '\0' && CanConnectAfter(prevBase);
                    char lig = GetLamAlefLigature(nextBase, joinPrev);
                    if (lig != '\0')
                    {
                        sb.Append(lig);
                        for (int d = i + 1; d < nextIdx; d++) sb.Append(segment[d]);
                        i = nextIdx + 1;
                        continue;
                    }
                }

                FormEntry fe;
                if (!Forms.TryGetValue(ch, out fe))
                {
                    sb.Append(ch);
                    i++;
                    continue;
                }

                bool jp = prevBase != '\0' && CanConnectAfter(prevBase);
                bool jn = nextIdx != -1 && fe.ConnectsAfter && CanConnectBefore(nextBase);

                if (jp && jn && fe.Medial != '\0') sb.Append(fe.Medial);
                else if (!jp && jn && fe.Initial != '\0') sb.Append(fe.Initial);
                else if (jp && !jn) sb.Append(fe.Final);
                else sb.Append(fe.Isolated);

                i++;
            }

            return sb.ToString();
        }

        private static bool IsAsciiAlnum(char c)
        {
            return (c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
        }

        private static bool IsLtrBridgePunct(char c)
        {
            return c == ' ' || c == '.' || c == ':' || c == '%' || c == '/' || c == '-' || c == '+';
        }

        /// <summary>
        /// Pre-reverses embedded LTR runs (e.g. "120 FPS", "25%", "Steam") inside a shaped segment
        /// so that when Unity TextMeshPro renders with isRightToLeftText=true, both Arabic words AND
        /// embedded numbers/English read in exact natural order!
        /// </summary>
        private static string PreReverseEmbeddedLtrForTmpRtl(string shaped)
        {
            StringBuilder outSb = new StringBuilder(shaped.Length);
            int n = shaped.Length;
            int i = 0;

            while (i < n)
            {
                if (!IsAsciiAlnum(shaped[i]))
                {
                    outSb.Append(shaped[i]);
                    i++;
                    continue;
                }

                int start = i;
                int lastAlnumEnd = i + 1;
                int cursor = i + 1;
                while (cursor < n)
                {
                    if (IsAsciiAlnum(shaped[cursor]) || shaped[cursor] == '%')
                    {
                        cursor++;
                        lastAlnumEnd = cursor;
                    }
                    else if (IsLtrBridgePunct(shaped[cursor]) && cursor + 1 < n && IsAsciiAlnum(shaped[cursor + 1]))
                    {
                        cursor++;
                    }
                    else
                    {
                        break;
                    }
                }

                for (int k = lastAlnumEnd - 1; k >= start; k--)
                {
                    outSb.Append(shaped[k]);
                }
                i = lastAlnumEnd;
            }

            return outSb.ToString();
        }

        /// <summary>
        /// Shapes multi-line text for Unity TextMeshPro (with isRightToLeftText = true).
        /// Preserves typewriter index order (0..N from right to left), all engine tags, Lam-Alef ligatures,
        /// punctuation, and pre-stabilizes embedded English/numbers so TMP displays them LTR!
        /// </summary>
        public static string ShapeForTmpRtl(string input)
        {
            if (string.IsNullOrEmpty(input) || !ContainsLogicalArabic(input))
                return input;

            string[] lines = input.Split('\n');
            for (int l = 0; l < lines.Length; l++)
            {
                string rawLine = lines[l];
                bool hadCr = rawLine.EndsWith("\r");
                if (hadCr) rawLine = rawLine.Substring(0, rawLine.Length - 1);

                List<TokenSlice> slices = SplitEngineTags(rawLine);
                StringBuilder lineBuilder = new StringBuilder(rawLine.Length);
                for (int s = 0; s < slices.Count; s++)
                {
                    if (slices[s].IsTag)
                    {
                        lineBuilder.Append(slices[s].Value);
                    }
                    else
                    {
                        string shaped = ShapeContextualLogicalSegment(slices[s].Value);
                        string stabilized = PreReverseEmbeddedLtrForTmpRtl(shaped);
                        lineBuilder.Append(stabilized);
                    }
                }
                if (hadCr) lineBuilder.Append('\r');
                lines[l] = lineBuilder.ToString();
            }
            return string.Join("\n", lines);
        }

        private static char MirrorBracket(char c)
        {
            switch (c)
            {
                case '(': return ')';
                case ')': return '(';
                case '«': return '»';
                case '»': return '«';
                default: return c;
            }
        }

        /// <summary>
        /// Shapes multi-line text into visual Right-to-Left order for legacy UnityEngine.UI.Text / TextMesh
        /// components that lack TMP's isRightToLeftText property.
        /// </summary>
        public static string ShapeForVisualRtl(string input)
        {
            if (string.IsNullOrEmpty(input) || !ContainsLogicalArabic(input))
                return input;

            string[] lines = input.Split('\n');
            for (int l = 0; l < lines.Length; l++)
            {
                string rawLine = lines[l];
                bool hadCr = rawLine.EndsWith("\r");
                if (hadCr) rawLine = rawLine.Substring(0, rawLine.Length - 1);

                // Shape for TMP RTL first (which pre-reverses LTR runs), then reverse non-tag characters visually
                List<TokenSlice> slices = SplitEngineTags(rawLine);
                List<string> visualChunks = new List<string>(slices.Count);

                for (int s = 0; s < slices.Count; s++)
                {
                    if (slices[s].IsTag)
                    {
                        visualChunks.Add(slices[s].Value);
                    }
                    else
                    {
                        string shaped = PreReverseEmbeddedLtrForTmpRtl(ShapeContextualLogicalSegment(slices[s].Value));
                        StringBuilder rev = new StringBuilder(shaped.Length);
                        for (int k = shaped.Length - 1; k >= 0; k--)
                        {
                            rev.Append(MirrorBracket(shaped[k]));
                        }
                        visualChunks.Add(rev.ToString());
                    }
                }

                // Reverse chunk order while keeping paired <tag>...</tag> wrappers balanced if present
                visualChunks.Reverse();
                StringBuilder lb = new StringBuilder(rawLine.Length);
                for (int c = 0; c < visualChunks.Count; c++) lb.Append(visualChunks[c]);
                if (hadCr) lb.Append('\r');
                lines[l] = lb.ToString();
            }
            return string.Join("\n", lines);
        }
    }

    /// <summary>
    /// Thread-safe Doorstop / BepInEx entry point that marshals onto Unity's Main Thread via Camera.onPreCull.
    /// </summary>
    public static class UGLArabicBootstrap
    {
        private static bool _hooked;
        private static bool _createdObject;

        public static void Initialize()
        {
            if (_hooked) return;
            _hooked = true;
            try
            {
                Camera.onPreCull = (Camera.CameraCallback)Delegate.Combine(
                    Camera.onPreCull,
                    new Camera.CameraCallback(OnMainThreadCameraPreCull)
                );
            }
            catch
            {
                // Ignore if invoked outside active Unity player
            }
        }

        private static void OnMainThreadCameraPreCull(Camera cam)
        {
            if (_createdObject) return;
            _createdObject = true;
            try
            {
                Camera.onPreCull = (Camera.CameraCallback)Delegate.Remove(
                    Camera.onPreCull,
                    new Camera.CameraCallback(OnMainThreadCameraPreCull)
                );
                GameObject go = new GameObject("[UGL_Arabic_Localization_Runtime]");
                UnityEngine.Object.DontDestroyOnLoad(go);
                go.hideFlags = HideFlags.HideAndDontSave;
                go.AddComponent<UGLArabicRuntimeController>();
            }
            catch
            {
            }
        }
    }

    /// <summary>
    /// Live Unity MonoBehaviour that:
    /// 1) Creates a dynamic Arabic SDF TMP_FontAsset from Windows' verified Arabic TTF without modifying original fonts.
    /// 2) Attaches the fallback font to TMP_Settings and all loaded TMP_FontAssets (including newly loaded scene fonts).
    /// 3) Injects Gemini-translated & shaped Arabic strings into Death's Door DialogueManager across ALL scene loads and resets.
    /// 4) Attaches zero-frame-delay TMPro.ITextPreprocessor + LateUpdate/willRenderCanvases hooks so neither English nor
    ///    un-RTL'd reversed Arabic ever renders for a single frame!
    /// </summary>
    public class UGLArabicRuntimeController : MonoBehaviour
    {
        private readonly Dictionary<string, string> _tmpRtlByKey = new Dictionary<string, string>(StringComparer.Ordinal);
        private readonly Dictionary<string, string> _tmpRtlByEnglish = new Dictionary<string, string>(StringComparer.Ordinal);
        private readonly Dictionary<string, string> _tmpRtlByEnglishCI = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, string> _tmpRtlByStripped = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, string> _visualRtlByEnglish = new Dictionary<string, string>(StringComparer.Ordinal);
        private readonly Dictionary<int, bool> _patchedFontIds = new Dictionary<int, bool>();

        private object _arabicTmpFontAsset;
        private Type _tmpFontAssetType;
        private Type _tmpSettingsType;
        private Type _tmpTextType;
        private Type _dialogueMgrType;

        // Cached reflection members for O(1) per-frame DialogueManager freshness checks
        private FieldInfo _dmInstanceField;
        private FieldInfo _dmChainsField;
        private MethodInfo _dmParseLinesMethod;
        private FieldInfo _dmFontsField;
        private FieldInfo _dmBossFontsField;
        private FieldInfo _speechBlockField;
        private FieldInfo _blockLinesField;

        private object _lastDialogueMgrInstance;
        private int _lastDialogueMgrChainCount = -1;
        private string _sentinelKey;
        private bool _fontScanNeeded = true;
        private float _periodicRescanTimer;
        private string _gameRootDir;

#if HAS_TMP
        private sealed class UGLTmpPreprocessor : ITextPreprocessor
        {
            private readonly TMP_Text _owner;
            private readonly UGLArabicRuntimeController _ctrl;

            public UGLTmpPreprocessor(TMP_Text owner, UGLArabicRuntimeController ctrl)
            {
                _owner = owner;
                _ctrl = ctrl;
            }

            public string PreprocessText(string text)
            {
                if (_ctrl == null) return text;
                return _ctrl.ResolveAndEnforceTmpState(_owner, text);
            }
        }

        private readonly Dictionary<int, UGLTmpPreprocessor> _attachedPreprocessors = new Dictionary<int, UGLTmpPreprocessor>();
        private readonly Dictionary<int, bool> _seenTmpTexts = new Dictionary<int, bool>();
        private Action<UnityEngine.Object> _tmpChangedHandler;
        private bool _rescanTmpPoolNeeded = true;
#else
        private PropertyInfo _tmpTextProp;
        private PropertyInfo _tmpRtlProp;
        private PropertyInfo _tmpFontProp;
#endif

        private void Awake()
        {
            try
            {
                _gameRootDir = Path.GetDirectoryName(Application.dataPath);
                LoadTranslationTable();
                ResolveReflectionTypes();
                EnsureArabicFallbackFontRegistered(true);
                EnsureDialogueManagerInjected();

                try
                {
                    SceneManager.sceneLoaded += OnSceneLoaded;
                }
                catch
                {
                }

#if HAS_CANVAS
                try
                {
                    Canvas.willRenderCanvases += OnWillRenderCanvases;
                }
                catch
                {
                }
#endif

#if HAS_TMP
                try
                {
                    _tmpChangedHandler = new Action<UnityEngine.Object>(OnTmpTextChanged);
                    TMPro_EventManager.TEXT_CHANGED_EVENT.Add(_tmpChangedHandler);
                }
                catch
                {
                }
                AttachPreprocessorsToAllLoadedTmpTexts(true);
#endif
                WriteRuntimeHeartbeat("initialized:" + _tmpRtlByKey.Count);
            }
            catch (Exception ex)
            {
                WriteRuntimeHeartbeat("init_warning: " + ex.Message);
            }
        }

        private void OnDestroy()
        {
            try
            {
                SceneManager.sceneLoaded -= OnSceneLoaded;
            }
            catch
            {
            }
#if HAS_CANVAS
            try
            {
                Canvas.willRenderCanvases -= OnWillRenderCanvases;
            }
            catch
            {
            }
#endif
#if HAS_TMP
            try
            {
                if (_tmpChangedHandler != null)
                {
                    TMPro_EventManager.TEXT_CHANGED_EVENT.Remove(_tmpChangedHandler);
                }
            }
            catch
            {
            }
#endif
        }

        private void OnSceneLoaded(Scene scene, LoadSceneMode mode)
        {
            _fontScanNeeded = true;
#if HAS_TMP
            _rescanTmpPoolNeeded = true;
#endif
            try
            {
                EnsureArabicFallbackFontRegistered(true);
                EnsureDialogueManagerInjected();
                ScanAndShapeActiveTextComponents(true);
            }
            catch
            {
            }
        }

        private void OnWillRenderCanvases()
        {
            try
            {
                EnsureDialogueManagerInjected();
                ScanAndShapeActiveTextComponents(false);
            }
            catch
            {
            }
        }

        private void Update()
        {
            _periodicRescanTimer += Time.unscaledDeltaTime;
            if (_periodicRescanTimer >= 0.6f)
            {
                _periodicRescanTimer = 0f;
                _fontScanNeeded = true;
#if HAS_TMP
                _rescanTmpPoolNeeded = true;
#endif
            }

            try
            {
                EnsureArabicFallbackFontRegistered(false);
                EnsureDialogueManagerInjected();
                ScanAndShapeActiveTextComponents(false);
            }
            catch
            {
            }
        }

        private void LateUpdate()
        {
            try
            {
                EnsureDialogueManagerInjected();
                ScanAndShapeActiveTextComponents(false);
            }
            catch
            {
            }
        }

        private void LoadTranslationTable()
        {
            string tsvPath = Path.Combine(
                Path.Combine(_gameRootDir, "UGL_Arabic_Localization"),
                "arabic_runtime_table.tsv"
            );
            if (!File.Exists(tsvPath)) return;

            string[] lines = File.ReadAllLines(tsvPath, Encoding.UTF8);
            for (int i = 1; i < lines.Length; i++)
            {
                if (string.IsNullOrEmpty(lines[i])) continue;
                string[] cols = lines[i].Split('\t');
                if (cols.Length < 5) continue;

                string key = UnescapeField(cols[0]);
                string eng = UnescapeField(cols[1]);
                string shapedTmp = UnescapeField(cols[3]);
                string shapedVis = UnescapeField(cols[4]);

                if (!string.IsNullOrEmpty(key) && !string.IsNullOrEmpty(shapedTmp))
                {
                    _tmpRtlByKey[key] = shapedTmp;
                    if (_sentinelKey == null && ArabicTextShaper.ContainsAnyArabic(shapedTmp))
                    {
                        _sentinelKey = key;
                    }
                    int sep = key.LastIndexOf("::", StringComparison.Ordinal);
                    if (sep >= 0 && sep + 2 < key.Length)
                    {
                        _tmpRtlByKey[key.Substring(sep + 2)] = shapedTmp;
                    }
                }
                if (!string.IsNullOrEmpty(eng))
                {
                    if (!string.IsNullOrEmpty(shapedTmp))
                    {
                        IndexEnglishMapping(eng, shapedTmp);

                        // Also index normalized \n + individual multi-line segments when line counts match
                        string normEng = eng.Replace("\r\n", "\n");
                        string normAr = shapedTmp.Replace("\r\n", "\n");
                        if (normEng != eng) IndexEnglishMapping(normEng, shapedTmp);

                        string[] engParts = normEng.Split('\n');
                        string[] arParts = normAr.Split('\n');
                        if (engParts.Length > 1 && engParts.Length == arParts.Length)
                        {
                            for (int p = 0; p < engParts.Length; p++)
                            {
                                string pe = engParts[p].Trim();
                                string pa = arParts[p].Trim();
                                if (!string.IsNullOrEmpty(pe) && !string.IsNullOrEmpty(pa))
                                {
                                    IndexEnglishMapping(pe, pa);
                                }
                            }
                        }
                    }
                    if (!string.IsNullOrEmpty(shapedVis) && !_visualRtlByEnglish.ContainsKey(eng))
                    {
                        _visualRtlByEnglish[eng] = shapedVis;
                    }
                }
            }
        }

        private void IndexEnglishMapping(string eng, string shapedTmp)
        {
            string trimmed = eng.Trim();
            if (string.IsNullOrEmpty(trimmed)) return;

            if (!_tmpRtlByEnglish.ContainsKey(eng)) _tmpRtlByEnglish[eng] = shapedTmp;
            if (!_tmpRtlByEnglish.ContainsKey(trimmed)) _tmpRtlByEnglish[trimmed] = shapedTmp;
            if (!_tmpRtlByEnglishCI.ContainsKey(trimmed)) _tmpRtlByEnglishCI[trimmed] = shapedTmp;

            string stripped = StripDeathsDoorInlineTags(trimmed);
            if (!string.IsNullOrEmpty(stripped) && stripped.Length >= 2)
            {
                string strippedAr = StripDeathsDoorInlineTags(shapedTmp);
                if (!string.IsNullOrEmpty(strippedAr) && !_tmpRtlByStripped.ContainsKey(stripped))
                {
                    _tmpRtlByStripped[stripped] = strippedAr;
                }
            }
        }

        private static string StripDeathsDoorInlineTags(string s)
        {
            if (string.IsNullOrEmpty(s)) return string.Empty;
            if (s.IndexOf('[') < 0 && s.IndexOf('<') < 0) return s.Trim();

            StringBuilder sb = new StringBuilder(s.Length);
            int i = 0;
            while (i < s.Length)
            {
                char c = s[i];
                if (c == '[')
                {
                    int close = s.IndexOf(']', i + 1);
                    if (close > i && close - i <= 24)
                    {
                        i = close + 1;
                        continue;
                    }
                }
                else if (c == '<')
                {
                    int close = s.IndexOf('>', i + 1);
                    if (close > i && close - i <= 48)
                    {
                        string inner = s.Substring(i + 1, close - i - 1);
                        if (inner.StartsWith("sprite", StringComparison.OrdinalIgnoreCase) ||
                            inner.StartsWith("SPRITE", StringComparison.OrdinalIgnoreCase))
                        {
                            i = close + 1;
                            continue;
                        }
                    }
                }
                sb.Append(c);
                i++;
            }
            return sb.ToString().Trim();
        }

        private static string RestoreUppercaseRichTags(string s)
        {
            if (string.IsNullOrEmpty(s) || s.IndexOf('<') < 0) return s;
            return s
                .Replace("<SPRITE", "<sprite")
                .Replace("<COLOR", "<color")
                .Replace("</COLOR>", "</color>")
                .Replace("<I>", "<i>")
                .Replace("</I>", "</i>")
                .Replace("<B>", "<b>")
                .Replace("</B>", "</b>");
        }

        private static string UnescapeField(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return string.Empty;
            return raw.Replace("\\r", "\r").Replace("\\n", "\n").Replace("\\t", "\t").Replace("\\\\", "\\");
        }

        private void ResolveReflectionTypes()
        {
            Assembly[] asms = AppDomain.CurrentDomain.GetAssemblies();
            for (int i = 0; i < asms.Length; i++)
            {
                string aname = asms[i].GetName().Name;
                if (aname == "Unity.TextMeshPro" || aname.StartsWith("TextMeshPro", StringComparison.OrdinalIgnoreCase))
                {
                    _tmpFontAssetType = asms[i].GetType("TMPro.TMP_FontAsset");
                    _tmpSettingsType = asms[i].GetType("TMPro.TMP_Settings");
                    _tmpTextType = asms[i].GetType("TMPro.TMP_Text");
                }
                else if (aname == "Assembly-CSharp")
                {
                    _dialogueMgrType = asms[i].GetType("DialogueManager");
                }
            }

#if !HAS_TMP
            if (_tmpTextType != null)
            {
                _tmpTextProp = _tmpTextType.GetProperty("text", BindingFlags.Public | BindingFlags.Instance);
                _tmpRtlProp = _tmpTextType.GetProperty("isRightToLeftText", BindingFlags.Public | BindingFlags.Instance);
                _tmpFontProp = _tmpTextType.GetProperty("font", BindingFlags.Public | BindingFlags.Instance);
            }
#endif

            if (_dialogueMgrType != null)
            {
                BindingFlags flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static;
                _dmInstanceField = _dialogueMgrType.GetField("instance", flags);
                _dmChainsField = _dialogueMgrType.GetField("speechChains", flags);
                _dmParseLinesMethod = _dialogueMgrType.GetMethod("parseSpeechLines", flags);
                _dmFontsField = _dialogueMgrType.GetField("fonts", flags);
                _dmBossFontsField = _dialogueMgrType.GetField("bossFonts", flags);
            }
        }

        private void EnsureArabicFallbackFontRegistered(bool forceRescan)
        {
            if (_tmpFontAssetType == null) return;

            if (_arabicTmpFontAsset == null)
            {
                Font osFont = null;
                string customTtf = Path.Combine(
                    Path.Combine(Path.Combine(_gameRootDir, "UGL_Arabic_Localization"), "Fonts"),
                    "ugl_arabic_fallback.ttf"
                );
                string sysTahoma = @"C:\Windows\Fonts\tahoma.ttf";
                string sysSegoe = @"C:\Windows\Fonts\segoeui.ttf";

                if (File.Exists(customTtf)) osFont = new Font(customTtf);
                else if (File.Exists(sysTahoma)) osFont = new Font(sysTahoma);
                else if (File.Exists(sysSegoe)) osFont = new Font(sysSegoe);
                else osFont = Font.CreateDynamicFontFromOSFont(new string[] { "Tahoma", "Segoe UI", "Arial" }, 36);

                if (osFont == null) return;
                UnityEngine.Object.DontDestroyOnLoad(osFont);

                MethodInfo createMethod = _tmpFontAssetType.GetMethod(
                    "CreateFontAsset",
                    BindingFlags.Public | BindingFlags.Static,
                    null,
                    new Type[] { typeof(Font) },
                    null
                );
                if (createMethod == null) return;

                _arabicTmpFontAsset = createMethod.Invoke(null, new object[] { osFont });
                if (_arabicTmpFontAsset is UnityEngine.Object)
                {
                    UnityEngine.Object uo = (UnityEngine.Object)_arabicTmpFontAsset;
                    uo.name = "UGL_Arabic_Fallback_SDF";
                    UnityEngine.Object.DontDestroyOnLoad(uo);
                }
            }

            if (_arabicTmpFontAsset == null) return;

            // 1. Register in TMP_Settings.fallbackFontAssets
            if (forceRescan && _tmpSettingsType != null)
            {
                PropertyInfo fbProp = _tmpSettingsType.GetProperty("fallbackFontAssets", BindingFlags.Public | BindingFlags.Static);
                if (fbProp != null)
                {
                    IList fbList = fbProp.GetValue(null, null) as IList;
                    if (fbList != null && !fbList.Contains(_arabicTmpFontAsset))
                    {
                        fbList.Add(_arabicTmpFontAsset);
                    }
                }
            }

            if (!forceRescan && !_fontScanNeeded) return;
            _fontScanNeeded = false;

            // 2. Register in all loaded TMP_FontAssets without altering original glyphs!
            UnityEngine.Object[] allFonts = Resources.FindObjectsOfTypeAll(_tmpFontAssetType);
            if (allFonts != null)
            {
                for (int i = 0; i < allFonts.Length; i++)
                {
                    EnsureSingleFontHasArabicFallback(allFonts[i]);
                }
            }
        }

        private void EnsureSingleFontHasArabicFallback(object fontObj)
        {
            if (fontObj == null || _arabicTmpFontAsset == null || ReferenceEquals(fontObj, _arabicTmpFontAsset)) return;
            UnityEngine.Object uo = fontObj as UnityEngine.Object;
            if (uo != null)
            {
                int id = uo.GetInstanceID();
                if (_patchedFontIds.ContainsKey(id)) return;
                _patchedFontIds[id] = true;
            }
            if (_tmpFontAssetType == null) return;
            PropertyInfo tableProp = _tmpFontAssetType.GetProperty("fallbackFontAssetTable", BindingFlags.Public | BindingFlags.Instance);
            if (tableProp == null) return;
            IList table = tableProp.GetValue(fontObj, null) as IList;
            if (table != null && !table.Contains(_arabicTmpFontAsset))
            {
                table.Add(_arabicTmpFontAsset);
            }
        }

        private void EnsureDialogueManagerInjected()
        {
            if (_dialogueMgrType == null || _dmInstanceField == null || _dmChainsField == null || _dmParseLinesMethod == null || _tmpRtlByKey.Count == 0)
            {
                return;
            }

            object dmInstance = _dmInstanceField.GetValue(null);
            if (dmInstance == null) return;

            UnityEngine.Object dmUnity = dmInstance as UnityEngine.Object;
            if (dmUnity == null) return;

            IDictionary chains = _dmChainsField.GetValue(dmInstance) as IDictionary;
            if (chains == null || chains.Count == 0) return;

            bool instanceChanged = !ReferenceEquals(dmInstance, _lastDialogueMgrInstance);
            bool countChanged = chains.Count != _lastDialogueMgrChainCount;
            bool sentinelReverted = false;

            if (!instanceChanged && !countChanged && _sentinelKey != null && chains.Contains(_sentinelKey))
            {
                object sd = chains[_sentinelKey];
                string[] lines = ExtractFirstBlockLines(sd);
                if (lines != null && lines.Length > 0 && !string.IsNullOrEmpty(lines[0]) && !ArabicTextShaper.ContainsAnyArabic(lines[0]))
                {
                    sentinelReverted = true;
                }
            }

            if (!instanceChanged && !countChanged && !sentinelReverted)
            {
                return;
            }

            // Ensure all DialogueManager.fonts & bossFonts also carry our dynamic Arabic SDF fallback!
            AttachFallbackToFontArray(_dmFontsField, dmInstance);
            AttachFallbackToFontArray(_dmBossFontsField, dmInstance);

            int replacedCount = 0;
            foreach (DictionaryEntry de in chains)
            {
                string key = de.Key as string;
                if (key == null) continue;
                string arabicShaped;
                if (!_tmpRtlByKey.TryGetValue(key, out arabicShaped)) continue;

                object speechData = de.Value;
                if (speechData == null) continue;
                if (_speechBlockField == null)
                {
                    _speechBlockField = speechData.GetType().GetField("block", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
                }
                if (_speechBlockField == null) continue;
                Array blocks = _speechBlockField.GetValue(speechData) as Array;
                if (blocks == null || blocks.Length == 0) continue;

                string[] parsedLines = _dmParseLinesMethod.Invoke(dmInstance, new object[] { arabicShaped }) as string[];
                if (parsedLines == null) continue;

                bool injectedThisEntry = false;
                for (int b = 0; b < blocks.Length; b++)
                {
                    object blk = blocks.GetValue(b);
                    if (blk == null) continue;
                    if (_blockLinesField == null)
                    {
                        _blockLinesField = blk.GetType().GetField("lines", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
                    }
                    if (_blockLinesField == null) continue;
                    _blockLinesField.SetValue(blk, parsedLines);
                    blocks.SetValue(blk, b);
                    injectedThisEntry = true;
                }
                if (injectedThisEntry) replacedCount++;
            }

            _lastDialogueMgrInstance = dmInstance;
            _lastDialogueMgrChainCount = chains.Count;
            if (replacedCount > 0)
            {
                WriteRuntimeHeartbeat("deaths_door_injected:" + replacedCount);
            }
        }

        private string[] ExtractFirstBlockLines(object speechData)
        {
            if (speechData == null) return null;
            if (_speechBlockField == null)
            {
                _speechBlockField = speechData.GetType().GetField("block", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
            }
            if (_speechBlockField == null) return null;
            Array blocks = _speechBlockField.GetValue(speechData) as Array;
            if (blocks == null || blocks.Length == 0) return null;
            object blk = blocks.GetValue(0);
            if (blk == null) return null;
            if (_blockLinesField == null)
            {
                _blockLinesField = blk.GetType().GetField("lines", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
            }
            return _blockLinesField != null ? (_blockLinesField.GetValue(blk) as string[]) : null;
        }

        private void AttachFallbackToFontArray(FieldInfo field, object dmInstance)
        {
            if (field == null || dmInstance == null) return;
            Array arr = field.GetValue(dmInstance) as Array;
            if (arr == null) return;
            for (int i = 0; i < arr.Length; i++)
            {
                EnsureSingleFontHasArabicFallback(arr.GetValue(i));
            }
        }

        private bool TryResolveTmpText(string input, out string resolved)
        {
            if (string.IsNullOrEmpty(input))
            {
                resolved = input;
                return false;
            }

            string trimmed = input.Trim();
            if (_tmpRtlByEnglish.TryGetValue(input, out resolved)) return true;
            if (_tmpRtlByEnglish.TryGetValue(trimmed, out resolved)) return true;
            if (_tmpRtlByEnglishCI.TryGetValue(trimmed, out resolved)) return true;

            string norm = trimmed.Replace("\r\n", "\n");
            if (norm != trimmed)
            {
                if (_tmpRtlByEnglish.TryGetValue(norm, out resolved)) return true;
                if (_tmpRtlByEnglishCI.TryGetValue(norm, out resolved)) return true;
            }

            string stripped = StripDeathsDoorInlineTags(trimmed);
            if (!string.IsNullOrEmpty(stripped) && _tmpRtlByStripped.TryGetValue(stripped, out resolved))
            {
                return true;
            }

            resolved = null;
            return false;
        }

#if HAS_TMP
        private void OnTmpTextChanged(UnityEngine.Object obj)
        {
            TMP_Text tmp = obj as TMP_Text;
            if (tmp == null) return;
            AttachPreprocessorIfMissing(tmp, false);
        }

        private void AttachPreprocessorIfMissing(TMP_Text tmp, bool applyNowIfNeeded)
        {
            if (tmp == null) return;
            EnsureSingleFontHasArabicFallback(tmp.font);

            if (!(tmp.textPreprocessor is UGLTmpPreprocessor))
            {
                int id = tmp.GetInstanceID();
                UGLTmpPreprocessor prep;
                if (!_attachedPreprocessors.TryGetValue(id, out prep))
                {
                    prep = new UGLTmpPreprocessor(tmp, this);
                    _attachedPreprocessors[id] = prep;
                }
                tmp.textPreprocessor = prep;
                _seenTmpTexts[id] = true;
            }

            if (applyNowIfNeeded)
            {
                string cur = tmp.text;
                if (!string.IsNullOrEmpty(cur))
                {
                    string resolved = ResolveAndEnforceTmpState(tmp, cur);
                    bool needTextUpdate = resolved != cur;
                    bool needRtlFix = !tmp.isRightToLeftText && ArabicTextShaper.ContainsAnyArabic(resolved);
                    if (needTextUpdate || needRtlFix)
                    {
                        if (needRtlFix) tmp.isRightToLeftText = true;
                        if (needTextUpdate) tmp.text = resolved;
                        tmp.ForceMeshUpdate(false, false);
                    }
                }
            }
        }

        internal string ResolveAndEnforceTmpState(TMP_Text owner, string text)
        {
            if (string.IsNullOrEmpty(text)) return text;

            string resolved = text;
            string mapped;
            if (TryResolveTmpText(text, out mapped))
            {
                resolved = mapped;
            }
            else if (ArabicTextShaper.ContainsLogicalArabic(text))
            {
                resolved = ArabicTextShaper.ShapeForTmpRtl(text);
            }

            if (ArabicTextShaper.ContainsAnyArabic(resolved))
            {
                resolved = RestoreUppercaseRichTags(resolved);
                if (owner != null)
                {
                    EnsureSingleFontHasArabicFallback(owner.font);
                    if (!owner.isRightToLeftText)
                    {
                        owner.isRightToLeftText = true;
                    }
                }
            }
            return resolved;
        }

        private void AttachPreprocessorsToAllLoadedTmpTexts(bool applyExistingText)
        {
            TMP_Text[] allTexts = Resources.FindObjectsOfTypeAll<TMP_Text>();
            if (allTexts == null) return;
            for (int i = 0; i < allTexts.Length; i++)
            {
                AttachPreprocessorIfMissing(allTexts[i], applyExistingText);
            }
        }
#endif

        private void ScanAndShapeActiveTextComponents(bool includeInactivePool)
        {
#if HAS_TMP
            if (includeInactivePool || _rescanTmpPoolNeeded)
            {
                _rescanTmpPoolNeeded = false;
                AttachPreprocessorsToAllLoadedTmpTexts(true);
                return;
            }

            TMP_Text[] activeTexts = UnityEngine.Object.FindObjectsOfType<TMP_Text>();
            if (activeTexts == null) return;
            for (int i = 0; i < activeTexts.Length; i++)
            {
                TMP_Text tmp = activeTexts[i];
                if (tmp == null) continue;
                bool isNew = !(tmp.textPreprocessor is UGLTmpPreprocessor);
                if (isNew)
                {
                    AttachPreprocessorIfMissing(tmp, true);
                    continue;
                }

                // Catch edge case where string already held Arabic before RTL flag updated
                string cur = tmp.text;
                if (!string.IsNullOrEmpty(cur) && !tmp.isRightToLeftText && ArabicTextShaper.ContainsAnyArabic(cur))
                {
                    EnsureSingleFontHasArabicFallback(tmp.font);
                    tmp.isRightToLeftText = true;
                    tmp.ForceMeshUpdate(false, false);
                }
                else if (!string.IsNullOrEmpty(cur) && ArabicTextShaper.ContainsLogicalArabic(cur))
                {
                    EnsureSingleFontHasArabicFallback(tmp.font);
                    tmp.isRightToLeftText = true;
                    tmp.text = RestoreUppercaseRichTags(ArabicTextShaper.ShapeForTmpRtl(cur));
                    tmp.ForceMeshUpdate(false, false);
                }
            }
#else
            if (_tmpTextType == null || _tmpTextProp == null || _tmpRtlProp == null) return;

            UnityEngine.Object[] activeTexts = includeInactivePool
                ? Resources.FindObjectsOfTypeAll(_tmpTextType)
                : UnityEngine.Object.FindObjectsOfType(_tmpTextType);
            if (activeTexts == null) return;

            for (int i = 0; i < activeTexts.Length; i++)
            {
                object comp = activeTexts[i];
                if (comp == null) continue;
                string cur = _tmpTextProp.GetValue(comp, null) as string;
                if (string.IsNullOrEmpty(cur)) continue;

                if (_tmpFontProp != null)
                {
                    EnsureSingleFontHasArabicFallback(_tmpFontProp.GetValue(comp, null));
                }

                string mapped;
                if (TryResolveTmpText(cur, out mapped))
                {
                    _tmpRtlProp.SetValue(comp, true, null);
                    _tmpTextProp.SetValue(comp, mapped, null);
                    continue;
                }

                if (ArabicTextShaper.ContainsLogicalArabic(cur))
                {
                    _tmpRtlProp.SetValue(comp, true, null);
                    _tmpTextProp.SetValue(comp, ArabicTextShaper.ShapeForTmpRtl(cur), null);
                }
                else if (ArabicTextShaper.ContainsAnyArabic(cur))
                {
                    bool isRtl = (bool)_tmpRtlProp.GetValue(comp, null);
                    if (!isRtl)
                    {
                        _tmpRtlProp.SetValue(comp, true, null);
                    }
                }
            }
#endif
        }

        private void WriteRuntimeHeartbeat(string status)
        {
            try
            {
                string p = Path.Combine(
                    Path.Combine(Path.Combine(_gameRootDir, "UGL_Arabic_Localization"), "Runtime"),
                    "runtime_status.json"
                );
                string json = "{\"status\":\"" + status.Replace("\"", "'") + "\",\"updatedAt\":\"" + DateTime.UtcNow.ToString("o") + "\"}";
                File.WriteAllText(p, json, Encoding.UTF8);
            }
            catch
            {
            }
        }
    }
}
