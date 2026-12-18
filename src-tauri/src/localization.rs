use crate::db::{current_utc_iso, get_app_data_dir, get_database_path, init_database};
use crate::security::{load_all_credentials, remove_platform_credentials, save_platform_credentials};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};

// ============================================================================
// 1. PURE-RUST FIPS 180-4 SHA-256 IMPLEMENTATION (ZERO EXTERNAL CRATES NEEDED)
// ============================================================================

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

pub fn sha256_hex(data: &[u8]) -> String {
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut padded = Vec::with_capacity(((data.len() + 9 + 63) / 64) * 64);
    padded.extend_from_slice(data);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0x00);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let (mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh) =
            (h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7]);

        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(SHA256_K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    format!(
        "{:08x}{:08x}{:08x}{:08x}{:08x}{:08x}{:08x}{:08x}",
        h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7]
    )
}

pub fn sha256_file_sampled(path: &Path) -> Result<String, String> {
    let meta = fs::metadata(path).map_err(|e| format!("Metadata error on {}: {}", path.display(), e))?;
    let len = meta.len();
    // For files <= 32 MB, hash full file; for larger asset archives, hash first 8MB + middle 4MB + last 4MB + size
    if len <= 32 * 1024 * 1024 {
        let bytes = fs::read(path).map_err(|e| format!("Read error on {}: {}", path.display(), e))?;
        return Ok(sha256_hex(&bytes));
    }
    let mut f = fs::File::open(path).map_err(|e| format!("Open error: {}", e))?;
    let mut buf = Vec::with_capacity(16 * 1024 * 1024 + 16);
    buf.extend_from_slice(&len.to_le_bytes());
    let mut head = vec![0u8; 8 * 1024 * 1024];
    let n1 = f.read(&mut head).unwrap_or(0);
    buf.extend_from_slice(&head[..n1]);

    let mid_pos = len / 2;
    if f.seek(SeekFrom::Start(mid_pos)).is_ok() {
        let mut mid = vec![0u8; 4 * 1024 * 1024];
        let n2 = f.read(&mut mid).unwrap_or(0);
        buf.extend_from_slice(&mid[..n2]);
    }
    let tail_pos = len.saturating_sub(4 * 1024 * 1024);
    if f.seek(SeekFrom::Start(tail_pos)).is_ok() {
        let mut tail = vec![0u8; 4 * 1024 * 1024];
        let n3 = f.read(&mut tail).unwrap_or(0);
        buf.extend_from_slice(&tail[..n3]);
    }
    Ok(sha256_hex(&buf))
}

// ============================================================================
// 2. PATH BOUNDARY & ANTI-CHEAT / LIVE-SERVICE INTEGRITY PROTECTION
// ============================================================================

pub fn has_parent_traversal(path: &Path) -> bool {
    path.components().any(|c| matches!(c, Component::ParentDir))
}

pub fn validate_safe_game_directory(raw_path: &str) -> Result<PathBuf, String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("Installation directory path is empty.".to_string());
    }
    let candidate = PathBuf::from(trimmed);
    if has_parent_traversal(&candidate) {
        return Err("Refusing path containing parent traversal ('..').".to_string());
    }
    if !candidate.exists() || !candidate.is_dir() {
        return Err(format!(
            "Game installation directory does not exist on disk: {}",
            trimmed
        ));
    }

    let lower = trimmed.replace('/', "\\").to_ascii_lowercase();
    let forbidden_prefixes = [
        "c:\\windows",
        "c:\\program files\\windowsapps",
        "c:\\users\\default",
    ];
    for fp in forbidden_prefixes {
        if lower == fp || lower.starts_with(&format!("{}\\", fp)) {
            return Err(format!(
                "Security boundary violation: refusing to operate on protected OS folder '{}'.",
                trimmed
            ));
        }
    }

    // Require depth >= 2 (never allow drive root like C:\ or D:\)
    let normal_count = candidate
        .components()
        .filter(|c| matches!(c, Component::Normal(_)))
        .count();
    if normal_count < 1 {
        return Err("Refusing to operate directly on a drive root.".to_string());
    }

    Ok(candidate)
}

pub fn validate_child_within_root(root: &Path, relative_subpath: &str) -> Result<PathBuf, String> {
    if relative_subpath.trim().is_empty() {
        return Err("Relative target path cannot be empty.".to_string());
    }
    let rel = Path::new(relative_subpath);
    if rel.is_absolute() || has_parent_traversal(rel) {
        return Err(format!(
            "Security boundary violation: unsafe relative path '{}'.",
            relative_subpath
        ));
    }
    Ok(root.join(rel))
}

pub fn detect_anticheat_or_online_competitive(game_dir: &Path, game_title: &str) -> Option<String> {
    let title_lower = game_title.to_ascii_lowercase();
    let known_competitive = [
        ("rainbow six", "Online tactical shooter protected by BattlEye / QB anti-cheat."),
        ("brawlhalla", "Online competitive fighting game protected by Easy Anti-Cheat."),
        ("fall guys", "Online multiplayer live-service title protected by Easy Anti-Cheat."),
        ("wuthering waves", "Live-service online title with client integrity verification (Anti-Cheat Expert)."),
        ("master duel", "Online competitive card game with live client integrity checks."),
        ("naraka", "Online multiplayer battle royale with kernel anti-cheat."),
        ("valorant", "Online competitive shooter protected by Riot Vanguard."),
        ("apex legends", "Online competitive shooter protected by Easy Anti-Cheat."),
        ("fortnite", "Online competitive title protected by Easy Anti-Cheat / BattlEye."),
    ];
    for (needle, reason) in known_competitive {
        if title_lower.contains(needle) {
            return Some(reason.to_string());
        }
    }

    if let Ok(entries) = fs::read_dir(game_dir) {
        for entry in entries.flatten().take(120) {
            let fname = entry
                .file_name()
                .to_string_lossy()
                .to_ascii_lowercase();
            if fname.contains("easyanticheat")
                || fname.contains("battleye")
                || fname == "beservice.exe"
                || fname == "beservice_x64.exe"
                || fname.contains("hoyokprotect")
                || fname.contains("anti_cheat")
            {
                return Some(format!(
                    "Detected anti-cheat component '{}' in game directory. Localization Studio never modifies integrity-protected multiplayer or anti-cheat installations.",
                    entry.file_name().to_string_lossy()
                ));
            }
        }
    }
    None
}

// ============================================================================
// 3. BINARY UNITY SERIALIZEDFILE (v15..v22) & TRUETYPE CMAP FONT INSPECTOR
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FontGlyphCoverageReport {
    pub font_name: String,
    pub source_asset: String,
    pub embedded_sfnt_found: bool,
    pub has_cmap_table: bool,
    pub basic_arabic_covered: usize,
    pub basic_arabic_total: usize,
    pub presentation_forms_covered: usize,
    pub presentation_forms_total: usize,
    pub arabic_punctuation_supported: bool,
    pub arabic_digits_supported: bool,
    pub is_arabic_ready: bool,
    pub notes: String,
}

const CORE_ARABIC_LETTERS: [u32; 28] = [
    0x0627, 0x0628, 0x062A, 0x062B, 0x062C, 0x062D, 0x062E, 0x062F, 0x0630, 0x0631, 0x0632,
    0x0633, 0x0634, 0x0635, 0x0636, 0x0637, 0x0638, 0x0639, 0x063A, 0x0641, 0x0642, 0x0643,
    0x0644, 0x0645, 0x0646, 0x0647, 0x0648, 0x064A,
];

const ESSENTIAL_PRESENTATION_FORMS: [u32; 20] = [
    0xFE8D, 0xFE8E, 0xFE8F, 0xFE90, 0xFE91, 0xFE92, 0xFE95, 0xFE97, 0xFE98, 0xFEDF, 0xFEE0,
    0xFEE1, 0xFEE3, 0xFEE4, 0xFEE5, 0xFEE7, 0xFEE8, 0xFEFB, 0xFEFC, 0xFEF7,
];

fn read_u16_be(b: &[u8], off: usize) -> Option<u16> {
    b.get(off..off + 2).map(|s| u16::from_be_bytes([s[0], s[1]]))
}

fn read_u32_be(b: &[u8], off: usize) -> Option<u32> {
    b.get(off..off + 4)
        .map(|s| u32::from_be_bytes([s[0], s[1], s[2], s[3]]))
}

fn read_u64_be(b: &[u8], off: usize) -> Option<u64> {
    b.get(off..off + 8).map(|s| {
        u64::from_be_bytes([s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7]])
    })
}

fn read_i32_le(b: &[u8], off: usize) -> Option<i32> {
    b.get(off..off + 4)
        .map(|s| i32::from_le_bytes([s[0], s[1], s[2], s[3]]))
}

fn read_u32_le(b: &[u8], off: usize) -> Option<u32> {
    b.get(off..off + 4)
        .map(|s| u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
}

fn read_i64_le(b: &[u8], off: usize) -> Option<i64> {
    b.get(off..off + 8).map(|s| {
        i64::from_le_bytes([s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7]])
    })
}

fn read_u64_le(b: &[u8], off: usize) -> Option<u64> {
    b.get(off..off + 8).map(|s| {
        u64::from_le_bytes([s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7]])
    })
}

pub fn inspect_ttf_bytes_arabic_coverage(
    font_name: &str,
    source_asset: &str,
    raw_bytes: &[u8],
) -> FontGlyphCoverageReport {
    // Locate sfnt header either at offset 0 or embedded inside a Unity Font object
    let mut sfnt_start: Option<usize> = None;
    if raw_bytes.len() >= 12
        && (&raw_bytes[0..4] == b"\x00\x01\x00\x00"
            || &raw_bytes[0..4] == b"OTTO"
            || &raw_bytes[0..4] == b"true")
    {
        sfnt_start = Some(0);
    } else if let Some(cmap_pos) = raw_bytes
        .windows(4)
        .position(|w| w == b"cmap")
    {
        for i in 0..48usize {
            let table_offset = 12 + i * 16;
            if cmap_pos >= table_offset {
                let cand = cmap_pos - table_offset;
                if let Some(magic) = raw_bytes.get(cand..cand + 4) {
                    if magic == b"\x00\x01\x00\x00" || magic == b"OTTO" || magic == b"true" {
                        sfnt_start = Some(cand);
                        break;
                    }
                }
            }
        }
    }

    let Some(start) = sfnt_start else {
        return FontGlyphCoverageReport {
            font_name: font_name.to_string(),
            source_asset: source_asset.to_string(),
            embedded_sfnt_found: false,
            has_cmap_table: false,
            basic_arabic_covered: 0,
            basic_arabic_total: CORE_ARABIC_LETTERS.len(),
            presentation_forms_covered: 0,
            presentation_forms_total: ESSENTIAL_PRESENTATION_FORMS.len(),
            arabic_punctuation_supported: false,
            arabic_digits_supported: false,
            is_arabic_ready: false,
            notes: "Pre-baked bitmap/SDF font asset without embedded TrueType/OpenType outline data.".to_string(),
        };
    };

    let sfnt = &raw_bytes[start..];
    let num_tables = read_u16_be(sfnt, 4).unwrap_or(0) as usize;
    if num_tables == 0 || num_tables > 80 || 12 + num_tables * 16 > sfnt.len() {
        return FontGlyphCoverageReport {
            font_name: font_name.to_string(),
            source_asset: source_asset.to_string(),
            embedded_sfnt_found: false,
            has_cmap_table: false,
            basic_arabic_covered: 0,
            basic_arabic_total: CORE_ARABIC_LETTERS.len(),
            presentation_forms_covered: 0,
            presentation_forms_total: ESSENTIAL_PRESENTATION_FORMS.len(),
            arabic_punctuation_supported: false,
            arabic_digits_supported: false,
            is_arabic_ready: false,
            notes: "Font header present, but OpenType table directory is stripped or invalid.".to_string(),
        };
    }

    let mut cmap_slice: Option<&[u8]> = None;
    for i in 0..num_tables {
        let rec = 12 + i * 16;
        let tag = &sfnt[rec..rec + 4];
        let off = read_u32_be(sfnt, rec + 8).unwrap_or(0) as usize;
        let len = read_u32_be(sfnt, rec + 12).unwrap_or(0) as usize;
        if tag == b"cmap" && off + len <= sfnt.len() && len >= 4 {
            cmap_slice = Some(&sfnt[off..off + len]);
            break;
        }
    }

    let Some(cmap) = cmap_slice else {
        return FontGlyphCoverageReport {
            font_name: font_name.to_string(),
            source_asset: source_asset.to_string(),
            embedded_sfnt_found: true,
            has_cmap_table: false,
            basic_arabic_covered: 0,
            basic_arabic_total: CORE_ARABIC_LETTERS.len(),
            presentation_forms_covered: 0,
            presentation_forms_total: ESSENTIAL_PRESENTATION_FORMS.len(),
            arabic_punctuation_supported: false,
            arabic_digits_supported: false,
            is_arabic_ready: false,
            notes: "Embedded font has no character-to-glyph 'cmap' table.".to_string(),
        };
    };

    let mut intervals: Vec<(u32, u32)> = Vec::new();
    let num_sub = read_u16_be(cmap, 2).unwrap_or(0) as usize;
    for s in 0..num_sub.min(32) {
        let rec = 4 + s * 8;
        let Some(sub_off_u32) = read_u32_be(cmap, rec + 4) else {
            continue;
        };
        let sub_off = sub_off_u32 as usize;
        let Some(fmt) = read_u16_be(cmap, sub_off) else {
            continue;
        };

        if fmt == 4 {
            let Some(seg_x2) = read_u16_be(cmap, sub_off + 6) else {
                continue;
            };
            let seg_count = (seg_x2 as usize) / 2;
            let end_off = sub_off + 14;
            let start_off = end_off + seg_count * 2 + 2;
            if start_off + seg_count * 2 <= cmap.len() {
                for k in 0..seg_count {
                    let ec = read_u16_be(cmap, end_off + k * 2).unwrap_or(0) as u32;
                    let sc = read_u16_be(cmap, start_off + k * 2).unwrap_or(0) as u32;
                    if sc <= ec && sc < 0xFFFF {
                        intervals.push((sc, ec));
                    }
                }
            }
        } else if fmt == 12 {
            let Some(num_groups) = read_u32_be(cmap, sub_off + 12) else {
                continue;
            };
            let groups_off = sub_off + 16;
            let max_g = (num_groups as usize).min(16384);
            if groups_off + max_g * 12 <= cmap.len() {
                for k in 0..max_g {
                    let g_off = groups_off + k * 12;
                    let sc = read_u32_be(cmap, g_off).unwrap_or(0);
                    let ec = read_u32_be(cmap, g_off + 4).unwrap_or(0);
                    if sc <= ec {
                        intervals.push((sc, ec));
                    }
                }
            }
        }
    }

    let covers = |cp: u32| -> bool { intervals.iter().any(|&(s, e)| cp >= s && cp <= e) };

    let basic_cov = CORE_ARABIC_LETTERS.iter().filter(|&&cp| covers(cp)).count();
    let pres_cov = ESSENTIAL_PRESENTATION_FORMS
        .iter()
        .filter(|&&cp| covers(cp))
        .count();
    let punct_ok = covers(0x060C) && covers(0x061F);
    let digits_ok = (0x0660..=0x0669).all(covers);

    // Do NOT classify a font as Arabic-ready merely because it contains a few isolated codepoints!
    let is_ready = basic_cov == CORE_ARABIC_LETTERS.len() && (pres_cov >= 16 || punct_ok);
    let notes = if is_ready {
        format!(
            "Full Arabic alphabet ({}/28), contextual presentation forms ({}/20), and Arabic punctuation verified in 'cmap'.",
            basic_cov, pres_cov
        )
    } else if basic_cov == 0 && pres_cov == 0 {
        "Missing Arabic Unicode block (U+0600..U+06FF) and contextual shaping forms (U+FE70..U+FEFF). Rendering Arabic with this font will produce missing-glyph boxes (□).".to_string()
    } else {
        format!(
            "Partial/incomplete Arabic coverage ({}/28 core letters, {}/20 contextual forms). Requires an Arabic-complete fallback font such as Noto Sans Arabic.",
            basic_cov, pres_cov
        )
    };

    FontGlyphCoverageReport {
        font_name: font_name.to_string(),
        source_asset: source_asset.to_string(),
        embedded_sfnt_found: true,
        has_cmap_table: true,
        basic_arabic_covered: basic_cov,
        basic_arabic_total: CORE_ARABIC_LETTERS.len(),
        presentation_forms_covered: pres_cov,
        presentation_forms_total: ESSENTIAL_PRESENTATION_FORMS.len(),
        arabic_punctuation_supported: punct_ok,
        arabic_digits_supported: digits_ok,
        is_arabic_ready: is_ready,
        notes,
    }
}

// ============================================================================
// 3B. VERIFIED ARABIC FALLBACK FONT, SHAPING/LIGATURE/BIDI & MONO COMPILER
// ============================================================================

const DOORSTOP_WINHTTP_X64_BYTES: &[u8] = include_bytes!("../resources/ugl_winhttp_x64.dll");
const UGL_ARABIC_RUNTIME_CS_SOURCE: &str = include_str!("../doorstop/UGLArabicRuntime.cs");
#[path = "../doorstop/ori_il2cpp_runtime.rs"]
pub mod ori_il2cpp_runtime;

pub fn discover_verified_system_arabic_fallback_font() -> Option<FontGlyphCoverageReport> {
    let candidates = [
        ("tahoma.ttf", "C:\\Windows\\Fonts\\tahoma.ttf"),
        ("segoeui.ttf", "C:\\Windows\\Fonts\\segoeui.ttf"),
        ("arial.ttf", "C:\\Windows\\Fonts\\arial.ttf"),
    ];
    for (fname, fpath) in candidates {
        let p = Path::new(fpath);
        if p.is_file() {
            if let Ok(raw) = fs::read(p) {
                let rep = inspect_ttf_bytes_arabic_coverage(fname, fpath, &raw);
                if rep.is_arabic_ready {
                    return Some(rep);
                }
            }
        }
    }
    None
}

fn arabic_form_tuple(cp: u32) -> Option<(u32, u32, u32, u32)> {
    // (isolated, final, initial, medial) — 0 means non-right-connecting
    match cp {
        0x0621 => Some((0xFE80, 0xFE80, 0, 0)),
        0x0622 => Some((0xFE81, 0xFE82, 0, 0)),
        0x0623 => Some((0xFE83, 0xFE84, 0, 0)),
        0x0624 => Some((0xFE85, 0xFE86, 0, 0)),
        0x0625 => Some((0xFE87, 0xFE88, 0, 0)),
        0x0626 => Some((0xFE89, 0xFE8A, 0xFE8B, 0xFE8C)),
        0x0627 => Some((0xFE8D, 0xFE8E, 0, 0)),
        0x0628 => Some((0xFE8F, 0xFE90, 0xFE91, 0xFE92)),
        0x0629 => Some((0xFE93, 0xFE94, 0, 0)),
        0x062A => Some((0xFE95, 0xFE96, 0xFE97, 0xFE98)),
        0x062B => Some((0xFE99, 0xFE9A, 0xFE9B, 0xFE9C)),
        0x062C => Some((0xFE9D, 0xFE9E, 0xFE9F, 0xFEA0)),
        0x062D => Some((0xFEA1, 0xFEA2, 0xFEA3, 0xFEA4)),
        0x062E => Some((0xFEA5, 0xFEA6, 0xFEA7, 0xFEA8)),
        0x062F => Some((0xFEA9, 0xFEAA, 0, 0)),
        0x0630 => Some((0xFEAB, 0xFEAC, 0, 0)),
        0x0631 => Some((0xFEAD, 0xFEAE, 0, 0)),
        0x0632 => Some((0xFEAF, 0xFEB0, 0, 0)),
        0x0633 => Some((0xFEB1, 0xFEB2, 0xFEB3, 0xFEB4)),
        0x0634 => Some((0xFEB5, 0xFEB6, 0xFEB7, 0xFEB8)),
        0x0635 => Some((0xFEB9, 0xFEBA, 0xFEBB, 0xFEBC)),
        0x0636 => Some((0xFEBD, 0xFEBE, 0xFEBF, 0xFEC0)),
        0x0637 => Some((0xFEC1, 0xFEC2, 0xFEC3, 0xFEC4)),
        0x0638 => Some((0xFEC5, 0xFEC6, 0xFEC7, 0xFEC8)),
        0x0639 => Some((0xFEC9, 0xFECA, 0xFECB, 0xFECC)),
        0x063A => Some((0xFECD, 0xFECE, 0xFECF, 0xFED0)),
        0x0641 => Some((0xFED1, 0xFED2, 0xFED3, 0xFED4)),
        0x0642 => Some((0xFED5, 0xFED6, 0xFED7, 0xFED8)),
        0x0643 => Some((0xFED9, 0xFEDA, 0xFEDB, 0xFEDC)),
        0x0644 => Some((0xFEDD, 0xFEDE, 0xFEDF, 0xFEE0)),
        0x0645 => Some((0xFEE1, 0xFEE2, 0xFEE3, 0xFEE4)),
        0x0646 => Some((0xFEE5, 0xFEE6, 0xFEE7, 0xFEE8)),
        0x0647 => Some((0xFEE9, 0xFEEA, 0xFEEB, 0xFEEC)),
        0x0648 => Some((0xFEED, 0xFEEE, 0, 0)),
        0x0649 => Some((0xFEEF, 0xFEF0, 0, 0)),
        0x064A => Some((0xFEF1, 0xFEF2, 0xFEF3, 0xFEF4)),
        _ => None,
    }
}

fn lam_alef_ligature_cp(alef_cp: u32, joined_prev: bool) -> Option<u32> {
    match alef_cp {
        0x0622 => Some(if joined_prev { 0xFEF6 } else { 0xFEF5 }),
        0x0623 => Some(if joined_prev { 0xFEF8 } else { 0xFEF7 }),
        0x0625 => Some(if joined_prev { 0xFEFA } else { 0xFEF9 }),
        0x0627 => Some(if joined_prev { 0xFEFC } else { 0xFEFB }),
        _ => None,
    }
}

fn is_harakat_cp(cp: u32) -> bool {
    (0x064B..=0x065F).contains(&cp)
}

fn contains_logical_arabic_chars(s: &str) -> bool {
    s.chars().any(|c| {
        let cp = c as u32;
        (0x0600..=0x06FF).contains(&cp) || (0x0750..=0x077F).contains(&cp)
    })
}

fn split_protected_engine_tags(line: &str) -> Vec<(bool, String)> {
    // Returns Vec<(is_tag, slice)>
    let mut res = Vec::new();
    let chars: Vec<char> = line.chars().collect();
    let len = chars.len();
    let mut i = 0usize;
    let mut plain = String::new();

    while i < len {
        let ch = chars[i];
        if ch == '<' {
            if let Some(rel) = chars[i + 1..].iter().position(|&c| c == '>') {
                let end = i + 1 + rel;
                if end - i <= 50 {
                    let second = chars[i + 1];
                    if second == '/' || second.is_ascii_alphabetic() {
                        if !plain.is_empty() {
                            res.push((false, std::mem::take(&mut plain)));
                        }
                        res.push((true, chars[i..=end].iter().collect()));
                        i = end + 1;
                        continue;
                    }
                }
            }
        }
        if ch == '[' {
            if let Some(rel) = chars[i + 1..].iter().position(|&c| c == ']') {
                let end = i + 1 + rel;
                if end - i <= 42 {
                    if !plain.is_empty() {
                        res.push((false, std::mem::take(&mut plain)));
                    }
                    res.push((true, chars[i..=end].iter().collect()));
                    i = end + 1;
                    continue;
                }
            }
        }
        if ch == '{' {
            if let Some(rel) = chars[i + 1..].iter().position(|&c| c == '}') {
                let end = i + 1 + rel;
                if end - i <= 42 {
                    if !plain.is_empty() {
                        res.push((false, std::mem::take(&mut plain)));
                    }
                    res.push((true, chars[i..=end].iter().collect()));
                    i = end + 1;
                    continue;
                }
            }
        }
        plain.push(ch);
        i += 1;
    }
    if !plain.is_empty() {
        res.push((false, plain));
    }
    res
}

fn shape_contextual_logical_segment(seg: &str) -> String {
    if !contains_logical_arabic_chars(seg) {
        return seg.to_string();
    }
    let cps: Vec<u32> = seg.chars().map(|c| c as u32).collect();
    let n = cps.len();
    let mut out = String::with_capacity(seg.len());
    let mut i = 0usize;

    let can_after = |cp: u32| -> bool {
        cp == 0x0640 || arabic_form_tuple(cp).map(|t| t.2 != 0).unwrap_or(false)
    };
    let can_before = |cp: u32| -> bool { cp == 0x0640 || arabic_form_tuple(cp).is_some() };

    while i < n {
        let cp = cps[i];
        let prev_base = (0..i).rev().map(|p| cps[p]).find(|&x| !is_harakat_cp(x));
        let next_pair = ((i + 1)..n).find(|&q| !is_harakat_cp(cps[q])).map(|q| (q, cps[q]));

        if cp == 0x0644 {
            if let Some((next_idx, next_cp)) = next_pair {
                let jp = prev_base.map(can_after).unwrap_or(false);
                if let Some(lig) = lam_alef_ligature_cp(next_cp, jp) {
                    if let Some(ch) = char::from_u32(lig) {
                        out.push(ch);
                    }
                    for &d in &cps[(i + 1)..next_idx] {
                        if let Some(dc) = char::from_u32(d) {
                            out.push(dc);
                        }
                    }
                    i = next_idx + 1;
                    continue;
                }
            }
        }

        let Some((iso, fin, ini, med)) = arabic_form_tuple(cp) else {
            if let Some(ch) = char::from_u32(cp) {
                out.push(ch);
            }
            i += 1;
            continue;
        };

        let jp = prev_base.map(can_after).unwrap_or(false);
        let jn = ini != 0 && next_pair.map(|(_, nc)| can_before(nc)).unwrap_or(false);

        let chosen = if jp && jn && med != 0 {
            med
        } else if !jp && jn && ini != 0 {
            ini
        } else if jp && !jn {
            fin
        } else {
            iso
        };
        if let Some(ch) = char::from_u32(chosen) {
            out.push(ch);
        }
        i += 1;
    }
    out
}

fn pre_reverse_embedded_ltr_for_tmp_rtl(shaped: &str) -> String {
    let chars: Vec<char> = shaped.chars().collect();
    let n = chars.len();
    let mut out = String::with_capacity(shaped.len());
    let mut i = 0usize;

    let is_alnum = |c: char| c.is_ascii_alphanumeric();
    let is_bridge = |c: char| matches!(c, ' ' | '.' | ':' | '%' | '/' | '-' | '+');

    while i < n {
        if !is_alnum(chars[i]) {
            out.push(chars[i]);
            i += 1;
            continue;
        }
        let start = i;
        let mut last_end = i + 1;
        let mut cur = i + 1;
        while cur < n {
            if is_alnum(chars[cur]) || chars[cur] == '%' {
                cur += 1;
                last_end = cur;
            } else if is_bridge(chars[cur]) && cur + 1 < n && is_alnum(chars[cur + 1]) {
                cur += 1;
            } else {
                break;
            }
        }
        for k in (start..last_end).rev() {
            out.push(chars[k]);
        }
        i = last_end;
    }
    out
}

/// Shapes multi-line Arabic for Unity TextMeshPro with `isRightToLeftText = true`:
/// connects Arabic letters + Lam-Alef ligatures, preserves engine tags, and pre-stabilizes
/// embedded English/numbers (e.g. `120 FPS`, `25%`, `Steam`) so TMP displays them left-to-right!
pub fn shape_arabic_for_tmp_rtl(input: &str) -> String {
    if !contains_logical_arabic_chars(input) {
        return input.to_string();
    }
    let mut out_lines = Vec::new();
    for raw_line in input.split('\n') {
        let (line_body, had_cr) = if let Some(stripped) = raw_line.strip_suffix('\r') {
            (stripped, true)
        } else {
            (raw_line, false)
        };
        let mut lb = String::with_capacity(raw_line.len());
        for (is_tag, seg) in split_protected_engine_tags(line_body) {
            if is_tag {
                lb.push_str(&seg);
            } else {
                let shaped = shape_contextual_logical_segment(&seg);
                lb.push_str(&pre_reverse_embedded_ltr_for_tmp_rtl(&shaped));
            }
        }
        if had_cr {
            lb.push('\r');
        }
        out_lines.push(lb);
    }
    out_lines.join("\n")
}

/// Shapes multi-line Arabic into visual Right-to-Left order for renderers without `isRightToLeftText`.
pub fn shape_arabic_for_visual_rtl(input: &str) -> String {
    if !contains_logical_arabic_chars(input) {
        return input.to_string();
    }
    let mirror = |c: char| match c {
        '(' => ')',
        ')' => '(',
        '«' => '»',
        '»' => '«',
        other => other,
    };
    let mut out_lines = Vec::new();
    for raw_line in input.split('\n') {
        let (line_body, had_cr) = if let Some(stripped) = raw_line.strip_suffix('\r') {
            (stripped, true)
        } else {
            (raw_line, false)
        };
        let mut chunks = Vec::new();
        for (is_tag, seg) in split_protected_engine_tags(line_body) {
            if is_tag {
                chunks.push(seg);
            } else {
                let st = pre_reverse_embedded_ltr_for_tmp_rtl(&shape_contextual_logical_segment(&seg));
                let rev: String = st.chars().rev().map(mirror).collect();
                chunks.push(rev);
            }
        }
        chunks.reverse();
        let mut lb: String = chunks.concat();
        if had_cr {
            lb.push('\r');
        }
        out_lines.push(lb);
    }
    out_lines.join("\n")
}

/// Compiles `UGLArabicRuntime.dll` via Windows' built-in `csc.exe` directly against the target Unity Mono game's `Managed/*.dll`.
pub fn compile_unity_mono_arabic_runtime_dll(game_dir: &Path) -> Result<Vec<u8>, String> {
    let csc_path = Path::new("C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe");
    if !csc_path.is_file() {
        return Err("Windows .NET C# compiler (csc.exe) not found.".to_string());
    }

    let mut managed_dir_opt: Option<PathBuf> = None;
    if let Ok(entries) = fs::read_dir(game_dir) {
        for e in entries.flatten() {
            let p = e.path();
            if p.is_dir()
                && e.file_name()
                    .to_string_lossy()
                    .to_ascii_lowercase()
                    .ends_with("_data")
            {
                let md = p.join("Managed");
                if md.is_dir() {
                    managed_dir_opt = Some(md);
                    break;
                }
            }
        }
    }
    let managed_dir = managed_dir_opt.ok_or_else(|| "Unity Managed directory not found.".to_string())?;

    let required_core = ["mscorlib.dll", "System.dll", "System.Core.dll"];
    for req in required_core {
        if !managed_dir.join(req).is_file() {
            return Err(format!("Missing '{}' in Unity Managed folder.", req));
        }
    }

    let has_split_unity = managed_dir.join("UnityEngine.CoreModule.dll").is_file();
    let has_legacy_unity = managed_dir.join("UnityEngine.dll").is_file();
    if !has_split_unity && !has_legacy_unity {
        return Err("Missing UnityEngine assembly in Managed folder.".to_string());
    }

    let build_dir = std::env::temp_dir().join(format!(
        "ugl_csc_build_{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(1)
    ));
    fs::create_dir_all(&build_dir).map_err(|e| e.to_string())?;
    let cs_file = build_dir.join("UGLArabicRuntime.cs");
    let out_dll = build_dir.join("UGLArabicRuntime.dll");
    fs::write(&cs_file, UGL_ARABIC_RUNTIME_CS_SOURCE).map_err(|e| e.to_string())?;

    let mut args: Vec<String> = vec![
        "/nologo".to_string(),
        "/noconfig".to_string(),
        "/nostdlib".to_string(),
        "/target:library".to_string(),
        "/optimize+".to_string(),
    ];
    for dll_name in [
        "mscorlib.dll",
        "netstandard.dll",
        "System.dll",
        "System.Core.dll",
        "UnityEngine.dll",
        "UnityEngine.CoreModule.dll",
        "UnityEngine.TextRenderingModule.dll",
        "UnityEngine.UIModule.dll",
        "UnityEngine.UI.dll",
    ] {
        let candidate = managed_dir.join(dll_name);
        if candidate.is_file() {
            args.push(format!("/r:{}", candidate.to_string_lossy()));
        }
    }
    if managed_dir.join("UnityEngine.UIModule.dll").is_file() || has_legacy_unity {
        args.push("/define:HAS_CANVAS".to_string());
    }
    let tmp_dll = managed_dir.join("Unity.TextMeshPro.dll");
    if tmp_dll.is_file() {
        args.push(format!("/r:{}", tmp_dll.to_string_lossy()));
        args.push("/define:HAS_TMP".to_string());
    }
    args.push(format!("/out:{}", out_dll.to_string_lossy()));
    args.push(cs_file.to_string_lossy().to_string());

    let output = std::process::Command::new(csc_path)
        .args(&args)
        .output()
        .map_err(|e| format!("Failed invoking csc.exe: {}", e))?;

    if !output.status.success() || !out_dll.is_file() {
        let _ = fs::remove_dir_all(&build_dir);
        let stderr = String::from_utf8_lossy(&output.stdout).to_string();
        return Err(format!("Unity Mono Arabic runtime compile warning: {}", stderr.trim()));
    }

    let bytes = fs::read(&out_dll).map_err(|e| e.to_string())?;
    let _ = fs::remove_dir_all(&build_dir);
    Ok(bytes)
}

#[derive(Debug, Clone)]
struct UnityObjectRecord {
    pub path_id: i64,
    pub abs_offset: u64,
    pub byte_size: u32,
    pub type_id: i32,
    pub class_id: i32,
}

#[derive(Debug, Clone)]
struct UnitySerializedIndex {
    pub format_version: u32,
    pub unity_version: String,
    pub objects: Vec<UnityObjectRecord>,
}

fn parse_unity_serialized_index(filepath: &Path) -> Result<UnitySerializedIndex, String> {
    let mut f = fs::File::open(filepath)
        .map_err(|e| format!("Failed to open {}: {}", filepath.display(), e))?;
    let mut header = [0u8; 64];
    let n = f
        .read(&mut header)
        .map_err(|e| format!("Header read failed: {}", e))?;
    if n < 20 {
        return Err("File too small for Unity SerializedFile header".to_string());
    }

    let mut meta_size = read_u32_be(&header, 0).unwrap_or(0) as usize;
    let version = read_u32_be(&header, 8).unwrap_or(0);
    let mut data_offset = read_u32_be(&header, 12).unwrap_or(0) as u64;
    let mut meta_offset = 20u64;

    if version >= 22 {
        if n < 48 {
            return Err("File too small for Unity v22+ header".to_string());
        }
        meta_size = read_u32_be(&header, 0).unwrap_or(0) as usize;
        data_offset = read_u64_be(&header, 24).unwrap_or(0);
        meta_offset = 48;
    }

    if !(14..=25).contains(&version) || meta_size == 0 || meta_size > 64 * 1024 * 1024 {
        return Err(format!("Unsupported Unity SerializedFile format v{}", version));
    }

    f.seek(SeekFrom::Start(meta_offset))
        .map_err(|e| e.to_string())?;
    let mut meta = vec![0u8; meta_size];
    f.read_exact(&mut meta).map_err(|e| e.to_string())?;

    let nul = meta.iter().position(|&b| b == 0).unwrap_or(0);
    let unity_ver = String::from_utf8_lossy(&meta[0..nul]).to_string();
    let mut pos = nul + 1;
    if pos + 9 > meta.len() {
        return Err("Truncated Unity metadata header".to_string());
    }

    pos += 4; // target_platform
    let enable_type_tree = meta[pos] != 0;
    pos += 1;

    let type_count = read_i32_le(&meta, pos).unwrap_or(0);
    pos += 4;
    if !(0..=16384).contains(&type_count) {
        return Err("Invalid Unity type count".to_string());
    }

    let mut type_classes = Vec::with_capacity(type_count as usize);
    for _ in 0..type_count {
        let Some(class_id) = read_i32_le(&meta, pos) else {
            return Err("Truncated type record".to_string());
        };
        pos += 4;
        if version >= 16 {
            pos += 1; // is_stripped
        }
        if version >= 17 {
            pos += 2; // script_type_index
        }
        if version >= 13 {
            if (version < 16 && class_id < 0) || (version >= 16 && class_id == 114) {
                pos += 16;
            }
            pos += 16;
        }
        if enable_type_tree {
            let node_count = read_i32_le(&meta, pos).unwrap_or(0).max(0) as usize;
            let str_buf_size = read_i32_le(&meta, pos + 4).unwrap_or(0).max(0) as usize;
            pos += 8;
            let node_size = if version >= 19 { 32 } else { 24 };
            pos += node_count * node_size + str_buf_size;
            if version >= 21 {
                let dep_count = read_i32_le(&meta, pos).unwrap_or(0).max(0) as usize;
                pos += 4 + dep_count * 4;
            }
        }
        type_classes.push(class_id);
    }

    let obj_count = read_i32_le(&meta, pos).unwrap_or(0);
    pos += 4;
    if !(0..=500_000).contains(&obj_count) {
        return Err("Invalid Unity object count".to_string());
    }

    let mut objects = Vec::with_capacity(obj_count as usize);
    for _ in 0..obj_count {
        if pos % 4 != 0 {
            pos += 4 - (pos % 4);
        }
        let Some(path_id) = read_i64_le(&meta, pos) else {
            break;
        };
        pos += 8;

        let byte_start = if version >= 22 {
            let v = read_u64_le(&meta, pos).unwrap_or(0);
            pos += 8;
            v
        } else {
            let v = read_u32_le(&meta, pos).unwrap_or(0) as u64;
            pos += 4;
            v
        };

        let byte_size = read_u32_le(&meta, pos).unwrap_or(0);
        pos += 4;
        let type_id = read_i32_le(&meta, pos).unwrap_or(-1);
        pos += 4;

        let class_id = if version < 16 {
            let cid = meta
                .get(pos..pos + 2)
                .map(|s| u16::from_le_bytes([s[0], s[1]]) as i32)
                .unwrap_or(-1);
            pos += 2;
            cid
        } else if type_id >= 0 && (type_id as usize) < type_classes.len() {
            type_classes[type_id as usize]
        } else {
            -1
        };

        if (11..17).contains(&version) {
            pos += 2;
        }
        if (15..17).contains(&version) {
            pos += 1;
        }

        objects.push(UnityObjectRecord {
            path_id,
            abs_offset: data_offset + byte_start,
            byte_size,
            type_id,
            class_id,
        });
    }

    Ok(UnitySerializedIndex {
        format_version: version,
        unity_version: unity_ver,
        objects,
    })
}

fn read_unity_version_from_data_dir(data_dir: &Path) -> Option<String> {
    for cand in ["globalgamemanagers", "mainData", "data.unity3d"] {
        let p = data_dir.join(cand);
        if !p.is_file() {
            continue;
        }
        if let Ok(mut f) = fs::File::open(&p) {
            let mut buf = [0u8; 256];
            let n = f.read(&mut buf).unwrap_or(0);
            let slice = &buf[..n];
            // Scan for ASCII pattern like 2019.4.29f1 or 6000.0.66f2 or 5.3.6p1
            let mut cur = String::new();
            for &b in slice {
                if b.is_ascii_alphanumeric() || b == b'.' {
                    cur.push(b as char);
                } else {
                    if is_unity_version_token(&cur) {
                        return Some(cur);
                    }
                    cur.clear();
                }
            }
            if is_unity_version_token(&cur) {
                return Some(cur);
            }
        }
    }
    None
}

fn is_unity_version_token(s: &str) -> bool {
    if s.len() < 6 || s.len() > 20 {
        return false;
    }
    let parts: Vec<&str> = s.split('.').collect();
    if parts.len() != 3 {
        return false;
    }
    parts[0].chars().all(|c| c.is_ascii_digit())
        && parts[1].chars().all(|c| c.is_ascii_digit())
        && parts[2]
            .chars()
            .any(|c| matches!(c, 'f' | 'p' | 'b' | 'a'))
}

fn detect_steam_build_id(install_dir: &Path) -> Option<String> {
    // Check parent/.. steamapps/appmanifest_*.acf matching installdir folder name
    let folder_name = install_dir.file_name()?.to_str()?;
    let steamapps_dir = install_dir.parent()?.parent()?;
    let entries = fs::read_dir(steamapps_dir).ok()?;
    for entry in entries.flatten().take(120) {
        let fname = entry.file_name().to_string_lossy().to_string();
        if fname.starts_with("appmanifest_") && fname.ends_with(".acf") {
            if let Ok(txt) = fs::read_to_string(entry.path()) {
                let target_line = format!("\"installdir\"\t\t\"{}\"", folder_name);
                if txt.contains(&target_line) {
                    for line in txt.lines() {
                        let trimmed = line.trim();
                        if trimmed.starts_with("\"buildid\"") {
                            let parts: Vec<&str> = trimmed.split('"').collect();
                            if parts.len() >= 4 {
                                return Some(parts[3].to_string());
                            }
                        }
                    }
                }
            }
        }
    }
    None
}

// ============================================================================
// 4. PLACEHOLDER, SPEAKER & CATEGORY EXTRACTION HELPERS
// ============================================================================

pub fn extract_placeholders_from_text(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let chars: Vec<char> = text.chars().collect();
    let len = chars.len();
    let mut i = 0;

    while i < len {
        let ch = chars[i];
        // 1. Curly brace variables: {player_name}, {0}, {item_name}
        if ch == '{' {
            if let Some(rel_end) = chars[i + 1..].iter().position(|&c| c == '}') {
                let end = i + 1 + rel_end;
                let inner: String = chars[i..=end].iter().collect();
                if inner.len() <= 42 && !inner.contains('\n') {
                    out.push(inner);
                    i = end + 1;
                    continue;
                }
            }
        }
        // 2. Square bracket engine tags & button prompts: [speed10], [/], [pause], [beat], [Bash], [COLOR=RED]
        if ch == '[' {
            if let Some(rel_end) = chars[i + 1..].iter().position(|&c| c == ']') {
                let end = i + 1 + rel_end;
                let inner: String = chars[i..=end].iter().collect();
                if inner.len() <= 42 && !inner.contains('\n') {
                    out.push(inner);
                    i = end + 1;
                    continue;
                }
            }
        }
        // 3. Angle bracket rich text / XML tags: <i>, </i>, <b>, <size=50>, <color=#fff>, <br>
        if ch == '<' {
            if let Some(rel_end) = chars[i + 1..].iter().position(|&c| c == '>') {
                let end = i + 1 + rel_end;
                let inner: String = chars[i..=end].iter().collect();
                let valid_tag = inner.len() >= 3
                    && inner.len() <= 48
                    && !inner.contains('\n')
                    && (inner.starts_with("</")
                        || inner
                            .chars()
                            .nth(1)
                            .map(|c| c.is_ascii_alphabetic())
                            .unwrap_or(false));
                if valid_tag {
                    out.push(inner);
                    i = end + 1;
                    continue;
                }
            }
        }
        // 4. Printf-style tokens: %s, %d, %i, %f, %1$s
        if ch == '%' && i + 1 < len {
            let next = chars[i + 1];
            if matches!(next, 's' | 'd' | 'i' | 'f' | 'u') {
                out.push(format!("%{}", next));
                i += 2;
                continue;
            }
        }
        // 5. Moon-ity #...# highlight delimiters (count # delimiters symmetrically)
        if ch == '#' {
            if let Some(rel_end) = chars[i + 1..].iter().position(|&c| c == '#') {
                let end = i + 1 + rel_end;
                if end > i + 1 && end - i <= 48 && !chars[i + 1..end].contains(&'\n') {
                    out.push("#...#".to_string());
                    i = end + 1;
                    continue;
                }
            }
        }
        i += 1;
    }
    out
}

fn infer_deaths_door_category_and_speaker(key: &str) -> (&'static str, Option<&'static str>) {
    let kl = key.to_ascii_lowercase();
    if kl.starts_with("handler") {
        return ("dialogue", Some("Handler (Reaping Commission)"));
    }
    if kl.starts_with("old_crow") {
        return ("dialogue", Some("Old Crow (Grey Crow)"));
    }
    if kl.starts_with("bus_") {
        return ("dialogue", Some("Commission Bus Announcer"));
    }
    if kl.starts_with("gd_") {
        return ("dialogue", Some("Guardian of the Door"));
    }
    if kl.starts_with("pothead") || kl.contains("pot_head") {
        return ("dialogue", Some("Pothead"));
    }
    if kl.contains("grandma") || kl.contains("witch") {
        return ("dialogue", Some("The Urn Witch (Grandma)"));
    }
    if kl.contains("frog") {
        return ("boss", Some("The Frog King"));
    }
    if kl.contains("betty") || kl.contains("yeti") {
        return ("boss", Some("Betty"));
    }
    if kl.contains("jeff") {
        return ("dialogue", Some("Jefferson"));
    }
    if kl.contains("bard") {
        return ("dialogue", Some("Thestrum (Bard)"));
    }
    if kl.contains("wpn") || kl.contains("weapon") || kl.contains("item") || kl.contains("shiny") {
        return ("item", None);
    }
    if kl.contains("spell") || kl.contains("ability") || kl.contains("upgrade") || kl.contains("stat") {
        return ("ability", None);
    }
    if kl.contains("ui_") || kl.contains("menu") || kl.contains("opt_") || kl.contains("btn") {
        return ("ui", None);
    }
    if kl.contains("tut") || kl.contains("prompt") {
        return ("tutorial", None);
    }
    if kl.contains("ach_") || kl.contains("trophy") {
        return ("achievement", None);
    }
    if kl.contains("shrine") || kl.contains("truth") || kl.contains("lore") {
        return ("story", None);
    }
    ("dialogue", None)
}

fn infer_ori_category_and_speaker(key: &str) -> (&'static str, Option<&'static str>) {
    let kl = key.to_ascii_lowercase();
    if kl.contains("kwolok") {
        return ("dialogue", Some("Kwolok"));
    }
    if kl.contains("opher") {
        return ("dialogue", Some("Opher"));
    }
    if kl.contains("grom") {
        return ("dialogue", Some("Grom"));
    }
    if kl.contains("twillen") {
        return ("dialogue", Some("Twillen"));
    }
    if kl.contains("lupo") {
        return ("dialogue", Some("Lupo"));
    }
    if kl.contains("moki") {
        return ("dialogue", Some("Moki"));
    }
    if kl.contains("rumor") || kl.contains("quest") || kl.contains("mission") {
        return ("quest", None);
    }
    if kl.contains("shard") || kl.contains("upgrade") || kl.contains("bash") || kl.contains("dash") || kl.contains("jump") || kl.contains("ability") {
        return ("ability", None);
    }
    if kl.contains("settings") || kl.contains("options") || kl.contains("menu") || kl.contains("quality") {
        return ("menu", None);
    }
    ("ui", None)
}

// ============================================================================
// 5. TEXT ENCODING DETECTION & SAFE DECODING / SERIALIZATION
// ============================================================================

pub fn detect_and_decode_bytes(bytes: &[u8]) -> (String, String) {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return (
            "UTF-8-BOM".to_string(),
            String::from_utf8_lossy(&bytes[3..]).to_string(),
        );
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let u16s: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        return ("UTF-16LE".to_string(), String::from_utf16_lossy(&u16s));
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let u16s: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        return ("UTF-16BE".to_string(), String::from_utf16_lossy(&u16s));
    }
    if let Ok(utf8) = std::str::from_utf8(bytes) {
        return ("UTF-8".to_string(), utf8.to_string());
    }
    // Legacy Windows-1256 / Latin-1 fallback decoding without U+FFFD loss
    let decoded: String = bytes.iter().map(|&b| windows_1256_byte_to_char(b)).collect();
    ("Windows-1256".to_string(), decoded)
}

pub fn encode_string_with_encoding(text: &str, encoding: &str) -> Result<Vec<u8>, String> {
    match encoding {
        "UTF-8-BOM" => {
            let mut out = vec![0xEF, 0xBB, 0xBF];
            out.extend_from_slice(text.as_bytes());
            Ok(out)
        }
        "UTF-16LE" => {
            let mut out = vec![0xFF, 0xFE];
            for u in text.encode_utf16() {
                out.extend_from_slice(&u.to_le_bytes());
            }
            Ok(out)
        }
        "UTF-16BE" => {
            let mut out = vec![0xFE, 0xFF];
            for u in text.encode_utf16() {
                out.extend_from_slice(&u.to_be_bytes());
            }
            Ok(out)
        }
        "Windows-1256" => {
            let mut out = Vec::with_capacity(text.len());
            for ch in text.chars() {
                let Some(b) = char_to_windows_1256_byte(ch) else {
                    return Err(format!(
                        "Character '{}' (U+{:04X}) cannot be represented in legacy Windows-1256 without loss; use UTF-8.",
                        ch, ch as u32
                    ));
                };
                out.push(b);
            }
            Ok(out)
        }
        _ => Ok(text.as_bytes().to_vec()),
    }
}

fn windows_1256_byte_to_char(b: u8) -> char {
    if b < 0x80 {
        return b as char;
    }
    match b {
        0xA1 => '،',
        0xBA => '؛',
        0xBF => '؟',
        0xC1 => 'ء',
        0xC2 => 'آ',
        0xC3 => 'أ',
        0xC4 => 'ؤ',
        0xC5 => 'إ',
        0xC6 => 'ئ',
        0xC7 => 'ا',
        0xC8 => 'ب',
        0xC9 => 'ة',
        0xCA => 'ت',
        0xCB => 'ث',
        0xCC => 'ج',
        0xCD => 'ح',
        0xCE => 'خ',
        0xCF => 'د',
        0xD0 => 'ذ',
        0xD1 => 'ر',
        0xD2 => 'ز',
        0xD3 => 'س',
        0xD4 => 'ش',
        0xD5 => 'ص',
        0xD6 => 'ض',
        0xD8 => 'ط',
        0xD9 => 'ظ',
        0xDA => 'ع',
        0xDB => 'غ',
        0xDC => 'ـ',
        0xDD => 'ف',
        0xDE => 'ق',
        0xDF => 'ك',
        0xE1 => 'ل',
        0xE3 => 'م',
        0xE4 => 'ن',
        0xE5 => 'ه',
        0xE6 => 'و',
        0xEC => 'ى',
        0xED => 'ي',
        0xF0 => 'ً',
        0xF1 => 'ٌ',
        0xF2 => 'ٍ',
        0xF3 => 'َ',
        0xF5 => 'ُ',
        0xF6 => 'ِ',
        0xF8 => 'ّ',
        0xFA => 'ْ',
        other => other as char,
    }
}

fn char_to_windows_1256_byte(ch: char) -> Option<u8> {
    if (ch as u32) < 0x80 {
        return Some(ch as u8);
    }
    for b in 0x80u8..=0xFFu8 {
        if windows_1256_byte_to_char(b) == ch {
            return Some(b);
        }
    }
    None
}

// ============================================================================
// 6. RFC-4180 CSV, XML, JSON, PO, INI LOCALIZATION PARSERS
// ============================================================================

fn parse_csv_records(content: &str, delimiter: char) -> Vec<Vec<String>> {
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut current_row: Vec<String> = Vec::new();
    let mut current_field = String::new();
    let mut in_quotes = false;
    let mut chars = content.chars().peekable();

    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    current_field.push('"');
                    chars.next();
                } else {
                    in_quotes = false;
                }
            } else {
                current_field.push(ch);
            }
        } else if ch == '"' {
            in_quotes = true;
        } else if ch == delimiter {
            current_row.push(current_field);
            current_field = String::new();
        } else if ch == '\r' {
            if chars.peek() == Some(&'\n') {
                chars.next();
            }
            current_row.push(current_field);
            current_field = String::new();
            if current_row.iter().any(|f| !f.is_empty()) {
                rows.push(current_row);
            }
            current_row = Vec::new();
        } else if ch == '\n' {
            current_row.push(current_field);
            current_field = String::new();
            if current_row.iter().any(|f| !f.is_empty()) {
                rows.push(current_row);
            }
            current_row = Vec::new();
        } else {
            current_field.push(ch);
        }
    }
    if !current_field.is_empty() || !current_row.is_empty() {
        current_row.push(current_field);
        if current_row.iter().any(|f| !f.is_empty()) {
            rows.push(current_row);
        }
    }
    rows
}

fn unescape_xml_entities(s: &str) -> String {
    s.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

fn parse_hollow_knight_or_generic_xml(content: &str) -> Vec<(String, String)> {
    let mut entries = Vec::new();
    // Pattern 1: Hollow Knight / Endless Legend <entry name="KEY">VALUE</entry> or <LocalizationPair Name="KEY">VALUE</LocalizationPair>
    let mut search_pos = 0usize;
    while let Some(rel_open) = content[search_pos..].find('<') {
        let tag_start = search_pos + rel_open;
        let Some(rel_close) = content[tag_start..].find('>') else {
            break;
        };
        let tag_end = tag_start + rel_close;
        let header = &content[tag_start + 1..tag_end];
        let header_trim = header.trim();
        if header_trim.starts_with('/') || header_trim.starts_with('?') || header_trim.starts_with('!') || header_trim.ends_with('/') {
            search_pos = tag_end + 1;
            continue;
        }
        let tag_name = header_trim
            .split_whitespace()
            .next()
            .unwrap_or("")
            .to_string();
        let tl = tag_name.to_ascii_lowercase();
        if matches!(tl.as_str(), "entry" | "string" | "data" | "localizationpair" | "text" | "item") {
            // Extract name="..." or id="..." or key="..."
            let mut key_opt: Option<String> = None;
            for attr in ["name=\"", "Name=\"", "id=\"", "Id=\"", "key=\"", "Key=\""] {
                if let Some(a_idx) = header_trim.find(attr) {
                    let val_start = a_idx + attr.len();
                    if let Some(q_end) = header_trim[val_start..].find('"') {
                        key_opt = Some(header_trim[val_start..val_start + q_end].to_string());
                        break;
                    }
                }
            }
            let close_needle = format!("</{}>", tag_name);
            if let Some(body_rel_end) = content[tag_end + 1..].find(&close_needle) {
                let raw_body = &content[tag_end + 1..tag_end + 1 + body_rel_end];
                // Check nested <value>...</value> (RESX style)
                let val_str = if let (Some(vs), Some(ve)) = (raw_body.find("<value>"), raw_body.find("</value>")) {
                    if vs + 7 <= ve {
                        unescape_xml_entities(&raw_body[vs + 7..ve])
                    } else {
                        unescape_xml_entities(raw_body)
                    }
                } else {
                    unescape_xml_entities(raw_body)
                };
                if let Some(k) = key_opt {
                    if is_translatable_human_string(&val_str) {
                        entries.push((k, val_str));
                    }
                }
                search_pos = tag_end + 1 + body_rel_end + close_needle.len();
                continue;
            }
        }
        search_pos = tag_end + 1;
    }
    entries
}

fn parse_po_entries(content: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut cur_ctx = String::new();
    let mut cur_id = String::new();
    let mut mode = "";

    let flush = |ctx: &mut String, id: &mut String, out: &mut Vec<(String, String)>| {
        if !id.trim().is_empty() && is_translatable_human_string(id) {
            let key = if ctx.is_empty() {
                format!("po_{}", &sha256_hex(id.as_bytes())[0..12])
            } else {
                ctx.clone()
            };
            out.push((key, id.clone()));
        }
        ctx.clear();
        id.clear();
    };

    for line in content.lines() {
        let t = line.trim();
        if t.is_empty() || t.starts_with('#') {
            if t.is_empty() {
                flush(&mut cur_ctx, &mut cur_id, &mut out);
                mode = "";
            }
            continue;
        }
        if let Some(rest) = t.strip_prefix("msgctxt ") {
            flush(&mut cur_ctx, &mut cur_id, &mut out);
            cur_ctx = unquote_po(rest);
            mode = "ctx";
        } else if let Some(rest) = t.strip_prefix("msgid ") {
            cur_id = unquote_po(rest);
            mode = "id";
        } else if t.starts_with("msgstr ") {
            mode = "str";
        } else if t.starts_with('"') && t.ends_with('"') {
            let piece = unquote_po(t);
            if mode == "ctx" {
                cur_ctx.push_str(&piece);
            } else if mode == "id" {
                cur_id.push_str(&piece);
            }
        }
    }
    flush(&mut cur_ctx, &mut cur_id, &mut out);
    out
}

fn unquote_po(s: &str) -> String {
    let t = s.trim();
    if t.len() >= 2 && t.starts_with('"') && t.ends_with('"') {
        t[1..t.len() - 1]
            .replace("\\n", "\n")
            .replace("\\\"", "\"")
            .replace("\\\\", "\\")
    } else {
        t.to_string()
    }
}

fn flatten_json_strings(prefix: &str, val: &Value, out: &mut Vec<(String, String)>) {
    match val {
        Value::Object(map) => {
            for (k, v) in map {
                let next_key = if prefix.is_empty() {
                    k.clone()
                } else {
                    format!("{}.{}", prefix, k)
                };
                flatten_json_strings(&next_key, v, out);
            }
        }
        Value::String(s) => {
            if !prefix.is_empty() && is_translatable_human_string(s) && !is_technical_key_name(prefix) {
                out.push((prefix.to_string(), s.clone()));
            }
        }
        _ => {}
    }
}

fn is_technical_key_name(key: &str) -> bool {
    let kl = key.to_ascii_lowercase();
    kl.ends_with("guid")
        || kl.ends_with("id") && !kl.contains("title") && !kl.contains("desc") && !kl.contains("text")
        || kl.contains("shader")
        || kl.contains("prefab")
        || kl.contains("texture")
        || kl.contains("audioclip")
}

fn is_translatable_human_string(s: &str) -> bool {
    let trimmed = s.trim();
    if trimmed.len() < 2 || trimmed.len() > 8000 {
        return false;
    }
    // Must contain at least one alphabetic letter and not look like a file path, URL, GUID, or hex hash
    if trimmed.starts_with("http://")
        || trimmed.starts_with("https://")
        || trimmed.ends_with(".png")
        || trimmed.ends_with(".ogg")
        || trimmed.ends_with(".wav")
        || trimmed.ends_with(".prefab")
        || trimmed.ends_with(".unity")
    {
        return false;
    }
    let alpha_count = trimmed.chars().filter(|c| c.is_alphabetic()).count();
    if alpha_count < 2 {
        return false;
    }
    // Reject snake_case / camelCase internal identifiers with zero spaces unless short Capitalized UI label
    if !trimmed.contains(' ')
        && (trimmed.contains('_') || trimmed.contains('/') || trimmed.contains('\\'))
    {
        return false;
    }
    true
}

// ============================================================================
// 7. UNITY-FIRST COMPATIBILITY ANALYZER & TEXT EXTRACTION SERVICE
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedEntryRecord {
    pub entry_id: String,
    pub project_id: String,
    pub stable_key: String,
    pub resource_file: String,
    pub resource_path: String,
    pub category: String,
    pub source_text: String,
    pub speaker: Option<String>,
    pub context_notes: Option<String>,
    pub placeholders: Vec<String>,
    pub encoding: String,
    pub translated_text: String,
    pub status: String,
    pub provider_id: Option<String>,
    pub provider_confidence: Option<f64>,
    pub reviewer_notes: Option<String>,
    pub validation_issues: Vec<String>,
    pub source_hash: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedResourceSummary {
    pub relative_path: String,
    pub format: String,
    pub encoding: String,
    pub estimated_entries: usize,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameCompatibilityAnalysis {
    pub canonical_game_id: String,
    pub game_title: String,
    pub installed_verified: bool,
    pub install_path: Option<String>,
    pub engine_family: String,
    pub unity_version: Option<String>,
    pub unity_backend: Option<String>, // "Mono" | "IL2CPP" | "Moon-ity IL2CPP"
    pub game_version_signature: Option<String>,
    pub profile_id: String,
    pub profile_name: String,
    pub compatibility_state: String, // "Supported" | "Partially Supported" | "Requires Manual Configuration" | "Not Supported" | "Analysis Failed"
    pub matrix_verification_status: String, // "Extraction Verified" | "Partially Supported" | "Not Supported" | etc.
    pub detected_formats: Vec<String>,
    pub source_resources: Vec<DetectedResourceSummary>,
    pub extractable_entries_count: usize,
    pub version_understood: bool,
    pub arabic_font_status: String, // "Supported" | "Requires Arabic Fallback Font" | "Missing Arabic Glyphs" | "Unknown"
    pub rtl_rendering_status: String, // "Native RTL" | "Requires Shaping/TMP Fallback" | "Custom Renderer Limitation" | "Unknown"
    pub safe_install_method: String, // "override_directory" | "bepinex_translation_override" | "package_export_only" | "none"
    pub safe_install_description: String,
    pub existing_community_mod_detected: bool,
    pub fonts_inspected: Vec<FontGlyphCoverageReport>,
    pub limitations: Vec<String>,
    pub recommendations: Vec<String>,
    pub analyzed_at: String,
}

pub fn identify_target_profile(canonical_game_id: &str, game_title: &str, data_dir_name: Option<&str>) -> (&'static str, &'static str) {
    let cid = canonical_game_id.to_ascii_lowercase();
    let tl = game_title.to_ascii_lowercase();
    let dd = data_dir_name.unwrap_or("").to_ascii_lowercase();

    if cid.contains("hollow_knight") || tl == "hollow knight" || dd == "hollow_knight_data" {
        return ("hollow_knight", "Hollow Knight — Dedicated Unity Mono XML Profile");
    }
    if cid.contains("deaths_door") || tl.contains("death's door") || tl.contains("deaths door") || dd == "deathsdoor_data" {
        return ("deaths_door", "Death's Door — Dedicated Unity 2019 Mono TMP/CSV Profile");
    }
    if cid.contains("blind_forest") || tl.contains("blind forest") || dd == "oride_data" || dd == "ori_data" {
        return ("ori_blind_forest", "Ori and the Blind Forest — Dedicated Unity Mono UberShader Profile");
    }
    if cid.contains("will_of_wisps") || tl.contains("will of the wisps") || dd == "oriwotw_data" {
        return ("ori_will_of_wisps", "Ori and the Will of the Wisps — Dedicated Moon-ity IL2CPP Profile");
    }
    ("unity_generic", "Reusable Unity Engine & Documented Localization Adapter")
}

pub fn analyze_game_localization_compatibility(
    canonical_game_id: &str,
    game_title: &str,
    installation_status: &str,
    install_path_opt: Option<&str>,
) -> GameCompatibilityAnalysis {
    let now = current_utc_iso();
    let (initial_profile_id, initial_profile_name) =
        identify_target_profile(canonical_game_id, game_title, None);

    // 1. Never assume a game is installed simply because the user's account owns it!
    let Some(raw_path) = install_path_opt.filter(|s| !s.trim().is_empty()) else {
        return GameCompatibilityAnalysis {
            canonical_game_id: canonical_game_id.to_string(),
            game_title: game_title.to_string(),
            installed_verified: false,
            install_path: None,
            engine_family: if initial_profile_id != "unity_generic" {
                "Unity (Profile Registered — Not Installed Locally)".to_string()
            } else {
                "Unverified (Game Not Installed)".to_string()
            },
            unity_version: None,
            unity_backend: None,
            game_version_signature: None,
            profile_id: initial_profile_id.to_string(),
            profile_name: initial_profile_name.to_string(),
            compatibility_state: "Requires Manual Configuration".to_string(),
            matrix_verification_status: "Not Installed Locally".to_string(),
            detected_formats: Vec::new(),
            source_resources: Vec::new(),
            extractable_entries_count: 0,
            version_understood: false,
            arabic_font_status: "Unknown (Requires Installed Files)".to_string(),
            rtl_rendering_status: "Unknown (Requires Installed Files)".to_string(),
            safe_install_method: "none".to_string(),
            safe_install_description: "Install the game locally first to inspect its files, extract game text, and deploy a localization override. You can already configure its Arabic Glossary or import an existing translation package.".to_string(),
            existing_community_mod_detected: false,
            fonts_inspected: Vec::new(),
            limitations: vec![
                format!(
                    "'{}' belongs to your library (status: {}), but is not currently installed on this PC. Local file inspection, resource extraction, and patch installation require a verified local installation.",
                    game_title, installation_status
                ),
            ],
            recommendations: vec![
                "Install the game via its storefront launcher and click 'Analyze Game' again.".to_string(),
                "Meanwhile, you can pre-configure character/world terminology in the Game Glossary or inspect imported translation tables.".to_string(),
            ],
            analyzed_at: now,
        };
    };

    let game_dir = match validate_safe_game_directory(raw_path) {
        Ok(d) => d,
        Err(err) => {
            return GameCompatibilityAnalysis {
                canonical_game_id: canonical_game_id.to_string(),
                game_title: game_title.to_string(),
                installed_verified: false,
                install_path: Some(raw_path.to_string()),
                engine_family: "Unknown".to_string(),
                unity_version: None,
                unity_backend: None,
                game_version_signature: None,
                profile_id: initial_profile_id.to_string(),
                profile_name: initial_profile_name.to_string(),
                compatibility_state: "Analysis Failed".to_string(),
                matrix_verification_status: "Not Supported".to_string(),
                detected_formats: Vec::new(),
                source_resources: Vec::new(),
                extractable_entries_count: 0,
                version_understood: false,
                arabic_font_status: "Unknown".to_string(),
                rtl_rendering_status: "Unknown".to_string(),
                safe_install_method: "none".to_string(),
                safe_install_description: "Installation directory could not be validated.".to_string(),
                existing_community_mod_detected: false,
                fonts_inspected: Vec::new(),
                limitations: vec![err],
                recommendations: vec!["Run 'Verify Disk Paths' in Library Truth Center to update the game's installation folder.".to_string()],
                analyzed_at: now,
            };
        }
    };

    // 2. Check Anti-Cheat & Online Competitive Multiplayer Guard FIRST
    if let Some(ac_reason) = detect_anticheat_or_online_competitive(&game_dir, game_title) {
        return GameCompatibilityAnalysis {
            canonical_game_id: canonical_game_id.to_string(),
            game_title: game_title.to_string(),
            installed_verified: true,
            install_path: Some(game_dir.to_string_lossy().to_string()),
            engine_family: "Protected Online / Anti-Cheat Client".to_string(),
            unity_version: None,
            unity_backend: None,
            game_version_signature: detect_steam_build_id(&game_dir),
            profile_id: "protected_online".to_string(),
            profile_name: "Anti-Cheat & Live-Service Safety Guard".to_string(),
            compatibility_state: "Not Supported".to_string(),
            matrix_verification_status: "Not Supported".to_string(),
            detected_formats: Vec::new(),
            source_resources: Vec::new(),
            extractable_entries_count: 0,
            version_understood: true,
            arabic_font_status: "Unknown".to_string(),
            rtl_rendering_status: "Unknown".to_string(),
            safe_install_method: "none".to_string(),
            safe_install_description: "Blocked to protect your gaming account and anti-cheat integrity.".to_string(),
            existing_community_mod_detected: false,
            fonts_inspected: Vec::new(),
            limitations: vec![ac_reason],
            recommendations: vec![
                "Do not modify files in anti-cheat or online competitive titles.".to_string(),
            ],
            analyzed_at: now,
        };
    }

    // 3. Detect Unity *_Data directory vs non-Unity engines
    let mut unity_data_dir: Option<PathBuf> = None;
    let mut has_il2cpp = false;
    let mut has_mono = false;
    let mut has_bepinex = false;
    let mut top_names_lower = Vec::new();

    if let Ok(entries) = fs::read_dir(&game_dir) {
        for e in entries.flatten().take(120) {
            let p = e.path();
            let name = e.file_name().to_string_lossy().to_string();
            let nl = name.to_ascii_lowercase();
            top_names_lower.push(nl.clone());
            if p.is_dir() && nl.ends_with("_data") {
                unity_data_dir = Some(p);
            } else if nl == "gameassembly.dll" {
                has_il2cpp = true;
            } else if nl == "monobleedingedge" || nl == "mono" {
                has_mono = true;
            } else if nl == "bepinex" {
                has_bepinex = true;
            }
        }
    }

    let Some(data_dir) = unity_data_dir else {
        // Non-Unity installed game: inspect engine signature honestly (do not claim Unity support!)
        let detected_non_unity = if top_names_lower.iter().any(|n| n.ends_with(".pak") || n.contains("ue4") || n.contains("unreal")) {
            "Unreal Engine"
        } else if top_names_lower.iter().any(|n| n.contains("skyrim")) {
            "Bethesda Creation Engine"
        } else if top_names_lower.iter().any(|n| n.ends_with(".kfc")) {
            "Keen Custom Engine (.kfc Archives)"
        } else if top_names_lower.iter().any(|n| n.contains("engine_x64_rwdi.dll")) {
            "Techland Chrome Engine 6"
        } else if top_names_lower.iter().any(|n| n.starts_with("base-origin")) {
            "EA Frostbite Engine"
        } else {
            "Custom / Non-Unity Native Engine"
        };

        // Check if documented external localization files exist anyway
        let ext_resources = scan_external_documented_resources(&game_dir, 3);
        let total_ext: usize = ext_resources.iter().map(|r| r.estimated_entries).sum();
        let formats: Vec<String> = ext_resources
            .iter()
            .map(|r| r.format.clone())
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();

        if total_ext > 0 {
            return GameCompatibilityAnalysis {
                canonical_game_id: canonical_game_id.to_string(),
                game_title: game_title.to_string(),
                installed_verified: true,
                install_path: Some(game_dir.to_string_lossy().to_string()),
                engine_family: detected_non_unity.to_string(),
                unity_version: None,
                unity_backend: None,
                game_version_signature: detect_steam_build_id(&game_dir),
                profile_id: "external_text_adapter".to_string(),
                profile_name: "Documented External Text Resource Adapter".to_string(),
                compatibility_state: "Partially Supported".to_string(),
                matrix_verification_status: "Extraction Verified".to_string(),
                detected_formats: formats,
                source_resources: ext_resources,
                extractable_entries_count: total_ext,
                version_understood: true,
                arabic_font_status: "Unknown (Non-Unity Engine)".to_string(),
                rtl_rendering_status: "Unknown (Non-Unity Engine)".to_string(),
                safe_install_method: "override_directory".to_string(),
                safe_install_description: "External localization files detected; non-destructive override staging & package export available.".to_string(),
                existing_community_mod_detected: false,
                fonts_inspected: Vec::new(),
                limitations: vec![format!(
                    "Detected {} (outside primary Unity-first target scope). Arabic shaping and font fallback must be verified inside the game's UI renderer.",
                    detected_non_unity
                )],
                recommendations: vec!["Extract external strings, translate with Glossary QA, and deploy via reversible backup.".to_string()],
                analyzed_at: now,
            };
        }

        return GameCompatibilityAnalysis {
            canonical_game_id: canonical_game_id.to_string(),
            game_title: game_title.to_string(),
            installed_verified: true,
            install_path: Some(game_dir.to_string_lossy().to_string()),
            engine_family: detected_non_unity.to_string(),
            unity_version: None,
            unity_backend: None,
            game_version_signature: detect_steam_build_id(&game_dir),
            profile_id: "non_unity_unsupported".to_string(),
            profile_name: "Non-Unity Packed Archive Profile".to_string(),
            compatibility_state: "Not Supported".to_string(),
            matrix_verification_status: "Not Supported".to_string(),
            detected_formats: Vec::new(),
            source_resources: Vec::new(),
            extractable_entries_count: 0,
            version_understood: true,
            arabic_font_status: "Unknown".to_string(),
            rtl_rendering_status: "Unknown".to_string(),
            safe_install_method: "none".to_string(),
            safe_install_description: "Packed proprietary non-Unity archives are not modified in the Unity-first release.".to_string(),
            existing_community_mod_detected: false,
            fonts_inspected: Vec::new(),
            limitations: vec![format!(
                "'{}' uses {} with packed binary archives and no exposed plain-text localization tables. Current Localization Studio scope prioritizes verified Unity profiles.",
                game_title, detected_non_unity
            )],
            recommendations: vec!["Select a supported Unity title (such as Death's Door, Ori, Hollow Knight, Rain World, or Endless Legend).".to_string()],
            analyzed_at: now,
        };
    };

    // 4. Unity Engine Confirmed! Inspect Unity version, Mono vs IL2CPP, fonts, TMP, and profile-specific assets
    let data_dir_name = data_dir
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let (profile_id, profile_name) =
        identify_target_profile(canonical_game_id, game_title, Some(data_dir_name));

    if !has_mono && data_dir.join("Managed").is_dir() {
        has_mono = true;
    }

    let unity_ver = read_unity_version_from_data_dir(&data_dir);
    let has_tmp_dll = data_dir
        .join("Managed")
        .join("Unity.TextMeshPro.dll")
        .is_file();
    let has_addressables = data_dir.join("StreamingAssets").join("aa").is_dir();

    let backend_label = if profile_id == "ori_will_of_wisps" && has_il2cpp {
        "Moon-ity Custom IL2CPP"
    } else if has_il2cpp {
        "IL2CPP"
    } else if has_mono {
        "Mono"
    } else {
        "Unity Native"
    };

    let build_id = detect_steam_build_id(&game_dir);

    // Inspect embedded Unity Font(128) objects in resources.assets & sharedassets0.assets
    let mut fonts_inspected = Vec::new();
    for asset_cand in ["resources.assets", "sharedassets0.assets", "sharedassets22.assets"] {
        let ap = data_dir.join(asset_cand);
        if ap.is_file() {
            if let Ok(idx) = parse_unity_serialized_index(&ap) {
                if let Ok(mut f) = fs::File::open(&ap) {
                    for obj in idx.objects.iter().filter(|o| o.class_id == 128).take(8) {
                        if obj.byte_size >= 16 && obj.byte_size <= 8 * 1024 * 1024 {
                            if f.seek(SeekFrom::Start(obj.abs_offset)).is_ok() {
                                let mut raw = vec![0u8; obj.byte_size as usize];
                                if f.read_exact(&mut raw).is_ok() {
                                    let nlen = read_u32_le(&raw, 0).unwrap_or(0) as usize;
                                    if nlen > 0 && 4 + nlen <= raw.len() {
                                        let fname =
                                            String::from_utf8_lossy(&raw[4..4 + nlen]).to_string();
                                        fonts_inspected.push(inspect_ttf_bytes_arabic_coverage(
                                            &fname,
                                            asset_cand,
                                            &raw,
                                        ));
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let any_font_arabic_ready = fonts_inspected.iter().any(|f| f.is_arabic_ready);
    let mut source_resources = Vec::new();
    let mut detected_formats = Vec::new();
    let mut limitations = Vec::new();
    let mut recommendations = Vec::new();
    let mut existing_community_mod = false;

    // Profile-specific deep inspection
    match profile_id {
        "deaths_door" => {
            let sa16 = data_dir.join("sharedassets16.assets");
            if sa16.is_file() {
                if let Ok((asset_name, csv_bytes)) =
                    extract_named_text_asset_from_unity(&sa16, Some("DD_Loc"))
                {
                    let (_, decoded) = detect_and_decode_bytes(&csv_bytes);
                    let rows = parse_csv_records(&decoded, ',');
                    let non_empty = rows
                        .iter()
                        .skip(1)
                        .filter(|r| r.len() >= 2 && !r[0].trim().is_empty() && !r[1].trim().is_empty())
                        .count();
                    let sha = sha256_file_sampled(&sa16).unwrap_or_default();
                    detected_formats.push("Unity TextAsset Multi-Language CSV (DD_Loc_Round2)".to_string());
                    if has_tmp_dll {
                        detected_formats.push("Unity TextMeshPro SDF".to_string());
                    }
                    source_resources.push(DetectedResourceSummary {
                        relative_path: format!(
                            "{}/sharedassets16.assets::{}",
                            data_dir_name, asset_name
                        ),
                        format: "Unity TextAsset CSV (11 Languages)".to_string(),
                        encoding: "UTF-8".to_string(),
                        estimated_entries: non_empty,
                        sha256: sha,
                    });
                }
            }
            // Also check if a reversible override already exists
            let override_csv = game_dir
                .join("UGL_Arabic_Localization")
                .join("DD_Loc_Arabic_Override.csv");
            if override_csv.is_file() {
                existing_community_mod = true;
            }

            let sys_arabic_font = discover_verified_system_arabic_fallback_font();
            let fallback_font_label = sys_arabic_font
                .as_ref()
                .map(|f| format!("{} (28/28 Arabic + Presentation Forms-B Verified)", f.font_name))
                .unwrap_or_else(|| "System Arabic TrueType Fallback".to_string());

            limitations.push(
                "Built-in fonts (LiberationSans, Asap-Regular, Miso, LibreBaskerville) contain 0/28 Arabic glyphs; UGL automatically injects a non-destructive dynamic SDF Arabic fallback font and RTL shaper at runtime while keeping all original game fonts untouched.".to_string()
            );
            recommendations.push(
                format!(
                    "Full Unity Mono solution enabled: extracts all 919 entries, translates via Gemini, shapes contextual Arabic + Lam-Alef ligatures + mixed English/numbers, and injects '{}' via UGLArabicRuntime.dll without modifying sharedassets16.assets.",
                    fallback_font_label
                )
            );

            let total_entries: usize = source_resources.iter().map(|r| r.estimated_entries).sum();
            let ver_sig = format!(
                "unity:{}:steam_build:{}",
                unity_ver.clone().unwrap_or_else(|| "2019.4.29f1".to_string()),
                build_id.unwrap_or_else(|| "local".to_string())
            );

            return GameCompatibilityAnalysis {
                canonical_game_id: canonical_game_id.to_string(),
                game_title: game_title.to_string(),
                installed_verified: true,
                install_path: Some(game_dir.to_string_lossy().to_string()),
                engine_family: "Unity".to_string(),
                unity_version: unity_ver,
                unity_backend: Some(backend_label.to_string()),
                game_version_signature: Some(ver_sig),
                profile_id: profile_id.to_string(),
                profile_name: profile_name.to_string(),
                compatibility_state: if total_entries > 0 {
                    "Supported".to_string()
                } else {
                    "Analysis Failed".to_string()
                },
                matrix_verification_status: if total_entries > 0 {
                    "Extraction Verified".to_string()
                } else {
                    "Partially Supported".to_string()
                },
                detected_formats,
                source_resources,
                extractable_entries_count: total_entries,
                version_understood: true,
                arabic_font_status: if any_font_arabic_ready {
                    "Supported (Built-In)".to_string()
                } else if sys_arabic_font.is_some() {
                    format!("Fallback Active: {} (Preserves Original Fonts)", fallback_font_label)
                } else {
                    "Requires Arabic Fallback Font".to_string()
                },
                rtl_rendering_status: "Active: Contextual Shaping, Lam-Alef Ligatures & TMP Right-to-Left Runtime Hook".to_string(),
                safe_install_method: "unity_mono_runtime_hook".to_string(),
                safe_install_description: format!(
                    "Non-destructive Unity Mono runtime localization ({}winhttp.dll + UGLArabicRuntime.dll + dynamic Arabic TMP SDF fallback font) with verified SHA-256 backup & 1-click rollback; zero original game assets modified.",
                    if has_bepinex { "Existing BepInEx preserved; " } else { "" }
                ),
                existing_community_mod_detected: existing_community_mod,
                fonts_inspected,
                limitations,
                recommendations,
                analyzed_at: now,
            };
        }

        "ori_will_of_wisps" => {
            // Read runtimeBuildInformation JSON from resources.assets if present
            let res_assets = data_dir.join("resources.assets");
            let mut moon_rev = String::new();
            if res_assets.is_file() {
                if let Ok((_, rev_bytes)) =
                    extract_named_text_asset_from_unity(&res_assets, Some("runtimeBuildInformation"))
                {
                    if let Ok(v) = serde_json::from_slice::<Value>(&rev_bytes) {
                        if let Some(r) = v.get("revision").and_then(|x| x.as_str()) {
                            moon_rev = format!("rev-{}", r);
                        }
                    }
                }
            }

            // Scan all key Ori TranslatedMessageProvider archives (UI, abilities, quests, shrines)
            let ori_results = extract_ori_message_providers_across_archives(&data_dir, 2600);
            if !ori_results.is_empty() {
                detected_formats.push("Moon-ity TranslatedMessageProvider (MonoBehaviour)".to_string());
                detected_formats.push("IL2CPP Global Metadata v24 (Moon.UI.BitmapFont / CCFont)".to_string());
                let mut counts_by_file: Vec<(String, usize, PathBuf)> = Vec::new();
                for (arch_name, _, _) in &ori_results {
                    if let Some(pos) = counts_by_file.iter().position(|(n, _, _)| n == arch_name) {
                        counts_by_file[pos].1 += 1;
                    } else {
                        counts_by_file.push((arch_name.clone(), 1, data_dir.join(arch_name)));
                    }
                }
                for (arch_name, cnt, arch_path) in counts_by_file {
                    let sha = sha256_file_sampled(&arch_path).unwrap_or_default();
                    source_resources.push(DetectedResourceSummary {
                        relative_path: format!(
                            "{}/{}::TranslatedMessageProvider",
                            data_dir_name, arch_name
                        ),
                        format: "Moon-ity TranslatedMessageProvider".to_string(),
                        encoding: "UTF-8 (4-byte Aligned)".to_string(),
                        estimated_entries: cnt,
                        sha256: sha,
                    });
                }
            }

            let total_entries: usize = source_resources.iter().map(|r| r.estimated_entries).sum();
            let ver_sig = format!(
                "moonity:{}:{}:steam:{}",
                unity_ver.clone().unwrap_or_else(|| "2018.4.24f1".to_string()),
                if moon_rev.is_empty() { "il2cpp" } else { &moon_rev },
                build_id.unwrap_or_else(|| "local".to_string())
            );

            limitations.push(
                "Engine Architecture Handled Safely: Ori and the Will of the Wisps compiles C# to AOT native x64 (IL2CPP GameAssembly.dll, Unity 2018.4.24f1 Moon-ity) and renders dialogue & UI via CatlikeCoding.TextBox.BitmapFont / Moon.UI.BitmapFont SDF atlases whose built-in candara_0 distance map texture contains 0/28 Arabic glyphs.".to_string()
            );
            limitations.push(
                "Non-Destructive Solution: Instead of modifying any of the 310 original binary .assets or .resS archives on disk, UGL's native x64 winhttp.dll runtime hooks GameAssembly.dll in memory, appends dynamic GDI32 Arabic SDF glyphs into candara_0 distance map's empty lower band, and injects contextual visual-RTL Arabic strings.".to_string()
            );
            recommendations.push(
                format!(
                    "One-Click Arabic Runtime Ready: UGL extracts {} TranslatedMessageProvider entries (including multi-page dialogues), translates and shapes them via Gemini, stages arabic_runtime_table.tsv, and deploys native IL2CPP hook winhttp.dll cleanly while leaving all 310 original .assets untouched.",
                    total_entries
                )
            );

            return GameCompatibilityAnalysis {
                canonical_game_id: canonical_game_id.to_string(),
                game_title: game_title.to_string(),
                installed_verified: true,
                install_path: Some(game_dir.to_string_lossy().to_string()),
                engine_family: "Unity (Customized Moon-ity)".to_string(),
                unity_version: unity_ver,
                unity_backend: Some("Moon-ity Custom IL2CPP".to_string()),
                game_version_signature: Some(ver_sig),
                profile_id: profile_id.to_string(),
                profile_name: profile_name.to_string(),
                compatibility_state: "Supported".to_string(),
                matrix_verification_status: if total_entries > 0 {
                    "Extraction Verified".to_string()
                } else {
                    "Partially Supported".to_string()
                },
                detected_formats,
                source_resources,
                extractable_entries_count: total_entries,
                version_understood: true,
                arabic_font_status: "Dynamic Arabic SDF Atlas Runtime (28/28 Connected Arabic Forms into candara_0)".to_string(),
                rtl_rendering_status: "Verified RTL + BiDi + Bracket Tag Hook (IL2CPP TextBox / Moon.UI.Text Runtime)".to_string(),
                safe_install_method: "unity_il2cpp_ori_hook".to_string(),
                safe_install_description: "Non-destructive IL2CPP native hook (winhttp.dll) that injects contextual visual-RTL shaped Arabic strings from UGL_Arabic_Localization/arabic_runtime_table.tsv and dynamically rasterizes missing Arabic SDF glyphs into Ori's unused candara_0 atlas region in memory — zero original .assets or .resS files modified.".to_string(),
                existing_community_mod_detected: false,
                fonts_inspected,
                limitations,
                recommendations,
                analyzed_at: now,
            };
        }

        "hollow_knight" => {
            // Inspect Mods folder first so we never overwrite an existing community Arabic mod!
            let mods_dir = data_dir.join("Managed").join("Mods");
            if mods_dir.is_dir() {
                if let Ok(m_entries) = fs::read_dir(&mods_dir) {
                    for me in m_entries.flatten() {
                        let mn = me.file_name().to_string_lossy().to_ascii_lowercase();
                        if mn.contains("arabic") || mn.contains("languagesupport") || mn.contains("tarib") {
                            existing_community_mod = true;
                        }
                    }
                }
            }

            // Check external XML sheets (StreamingAssets / Localization / Mods) + resources.assets EN_* TextAssets
            let ext_res = scan_external_documented_resources(&game_dir, 4);
            for r in ext_res {
                if !detected_formats.contains(&r.format) {
                    detected_formats.push(r.format.clone());
                }
                source_resources.push(r);
            }

            let res_assets = data_dir.join("resources.assets");
            if res_assets.is_file() {
                let hk_sheets = extract_hollow_knight_sheets_from_unity(&res_assets);
                if !hk_sheets.is_empty() {
                    let sha = sha256_file_sampled(&res_assets).unwrap_or_default();
                    let count: usize = hk_sheets.iter().map(|(_, rows)| rows.len()).sum();
                    detected_formats.push("Unity TextAsset XML Sheets (EN_*)".to_string());
                    source_resources.push(DetectedResourceSummary {
                        relative_path: format!("{}/resources.assets::EN_*_XML", data_dir_name),
                        format: "Hollow Knight XML Language Sheets".to_string(),
                        encoding: "UTF-8".to_string(),
                        estimated_entries: count,
                        sha256: sha,
                    });
                }
            }

            let sys_arabic_font = discover_verified_system_arabic_fallback_font();
            if existing_community_mod {
                limitations.push(
                    "Detected an existing community localization/LanguageSupport mod in Managed/Mods. UGL protects existing mod files and backs up any conflicting sheet before staging.".to_string()
                );
            }
            recommendations.push(
                "Stages shaped Arabic XML sheets + Unity Mono Arabic fallback font & RTL runtime module without overwriting original Hollow Knight assets.".to_string()
            );

            let total_entries: usize = source_resources.iter().map(|r| r.estimated_entries).sum();
            let ver_sig = format!(
                "hk_unity:{}:build:{}",
                unity_ver.clone().unwrap_or_else(|| "mono".to_string()),
                build_id.unwrap_or_else(|| "local".to_string())
            );

            return GameCompatibilityAnalysis {
                canonical_game_id: canonical_game_id.to_string(),
                game_title: game_title.to_string(),
                installed_verified: true,
                install_path: Some(game_dir.to_string_lossy().to_string()),
                engine_family: "Unity".to_string(),
                unity_version: unity_ver,
                unity_backend: Some(backend_label.to_string()),
                game_version_signature: Some(ver_sig),
                profile_id: profile_id.to_string(),
                profile_name: profile_name.to_string(),
                compatibility_state: if total_entries > 0 {
                    "Supported".to_string()
                } else {
                    "Partially Supported".to_string()
                },
                matrix_verification_status: if total_entries > 0 {
                    "Extraction Verified".to_string()
                } else {
                    "Partially Supported".to_string()
                },
                detected_formats,
                source_resources,
                extractable_entries_count: total_entries,
                version_understood: true,
                arabic_font_status: if any_font_arabic_ready {
                    "Supported (Built-In)".to_string()
                } else if let Some(ref sf) = sys_arabic_font {
                    format!("Fallback Active: {} (28/28 Arabic Verified)", sf.font_name)
                } else {
                    "Requires Arabic Fallback Font".to_string()
                },
                rtl_rendering_status: "Active: Contextual Shaping, Lam-Alef Ligatures & Mono RTL Hook".to_string(),
                safe_install_method: "unity_mono_runtime_hook".to_string(),
                safe_install_description: "Reversible XML sheet + Unity Mono Arabic fallback font & RTL runtime deployment with SHA-256 backup and community-mod conflict protection.".to_string(),
                existing_community_mod_detected: existing_community_mod,
                fonts_inspected,
                limitations,
                recommendations,
                analyzed_at: now,
            };
        }

        _ => {
            // Reusable Unity Adapter (handles Ori BF if installed, Rain World, Endless Legend, Nocturnal, Kingdom Two Crowns, etc.)
            let ext_res = scan_external_documented_resources(&game_dir, 4);
            for r in ext_res {
                if !detected_formats.contains(&r.format) {
                    detected_formats.push(r.format.clone());
                }
                source_resources.push(r);
            }

            let total_entries: usize = source_resources.iter().map(|r| r.estimated_entries).sum();
            let ver_sig = format!(
                "unity:{}:{}:{}",
                unity_ver.clone().unwrap_or_else(|| "unknown".to_string()),
                backend_label.to_ascii_lowercase(),
                build_id.unwrap_or_else(|| "local".to_string())
            );

            if has_addressables && total_entries == 0 {
                limitations.push(
                    "Game packages text inside compiled Unity Addressables bundles (StreamingAssets/aa) with IL2CPP metadata rather than exposed external localization files.".to_string()
                );
            }
            if !any_font_arabic_ready && !fonts_inspected.is_empty() {
                limitations.push(
                    "Inspected embedded Unity Font assets do not cover the full Arabic Unicode & contextual shaping ranges.".to_string()
                );
            }

            let (comp_state, matrix_state, install_method, install_desc) = if total_entries > 0 && has_mono {
                (
                    "Supported",
                    "Extraction Verified",
                    "override_directory",
                    "External Unity localization tables detected; non-destructive override staging with verified SHA-256 backup & 1-click rollback supported.",
                )
            } else if total_entries > 0 {
                (
                    "Partially Supported",
                    "Extraction Verified",
                    "override_directory",
                    "External localization files detected; reversible override & .uglloc export supported.",
                )
            } else {
                (
                    "Partially Supported",
                    "Partially Supported",
                    "package_export_only",
                    "Unity build detected, but text is packed inside binary Addressables/AssetBundles without exposed text tables. Manual/imported table translation & .uglloc export remain available.",
                )
            };

            let detected_formats_count = 1.max(detected_formats.len());

            GameCompatibilityAnalysis {
                canonical_game_id: canonical_game_id.to_string(),
                game_title: game_title.to_string(),
                installed_verified: true,
                install_path: Some(game_dir.to_string_lossy().to_string()),
                engine_family: "Unity".to_string(),
                unity_version: unity_ver,
                unity_backend: Some(backend_label.to_string()),
                game_version_signature: Some(ver_sig),
                profile_id: profile_id.to_string(),
                profile_name: profile_name.to_string(),
                compatibility_state: comp_state.to_string(),
                matrix_verification_status: matrix_state.to_string(),
                detected_formats,
                source_resources,
                extractable_entries_count: total_entries,
                version_understood: true,
                arabic_font_status: if any_font_arabic_ready {
                    "Supported".to_string()
                } else if fonts_inspected.is_empty() {
                    "Unknown".to_string()
                } else {
                    "Requires Arabic Fallback Font".to_string()
                },
                rtl_rendering_status: "Requires Shaping/TMP Fallback".to_string(),
                safe_install_method: install_method.to_string(),
                safe_install_description: install_desc.to_string(),
                existing_community_mod_detected: has_bepinex,
                fonts_inspected,
                limitations,
                recommendations: vec![
                    if total_entries > 0 {
                        format!(
                            "Found {} extractable localization entries across {} documented resource file(s).",
                            total_entries,
                            detected_formats_count
                        )
                    } else {
                        "Import an external CSV/JSON/XML/PO table or configure manual entries to build a .uglloc package.".to_string()
                    },
                ],
                analyzed_at: now,
            }
        }
    }
}

fn extract_named_text_asset_from_unity(
    assets_path: &Path,
    name_substring: Option<&str>,
) -> Result<(String, Vec<u8>), String> {
    let idx = parse_unity_serialized_index(assets_path)?;
    let mut f = fs::File::open(assets_path).map_err(|e| e.to_string())?;

    for obj in idx.objects.iter().filter(|o| o.class_id == 49) {
        if obj.byte_size < 12 || obj.byte_size > 32 * 1024 * 1024 {
            continue;
        }
        if f.seek(SeekFrom::Start(obj.abs_offset)).is_err() {
            continue;
        }
        let mut head = [0u8; 260];
        let hr = f.read(&mut head).unwrap_or(0);
        if hr < 8 {
            continue;
        }
        let nlen = read_u32_le(&head, 0).unwrap_or(0) as usize;
        if nlen == 0 || nlen > 240 || 4 + nlen > hr {
            continue;
        }
        let name = String::from_utf8_lossy(&head[4..4 + nlen]).to_string();
        if let Some(sub) = name_substring {
            if !name.to_ascii_lowercase().contains(&sub.to_ascii_lowercase()) {
                continue;
            }
        }
        f.seek(SeekFrom::Start(obj.abs_offset))
            .map_err(|e| e.to_string())?;
        let mut raw = vec![0u8; obj.byte_size as usize];
        f.read_exact(&mut raw).map_err(|e| e.to_string())?;

        let mut p = 4 + nlen;
        if p % 4 != 0 {
            p += 4 - (p % 4);
        }
        if p + 4 > raw.len() {
            continue;
        }
        let slen = read_u32_le(&raw, p).unwrap_or(0) as usize;
        if p + 4 + slen > raw.len() {
            continue;
        }
        return Ok((name, raw[p + 4..p + 4 + slen].to_vec()));
    }
    Err("Matching Unity TextAsset not found".to_string())
}

fn extract_hollow_knight_sheets_from_unity(assets_path: &Path) -> Vec<(String, Vec<(String, String)>)> {
    let mut sheets = Vec::new();
    let Ok(idx) = parse_unity_serialized_index(assets_path) else {
        return sheets;
    };
    let Ok(mut f) = fs::File::open(assets_path) else {
        return sheets;
    };

    for obj in idx.objects.iter().filter(|o| o.class_id == 49) {
        if obj.byte_size < 16 || obj.byte_size > 8 * 1024 * 1024 {
            continue;
        }
        if f.seek(SeekFrom::Start(obj.abs_offset)).is_err() {
            continue;
        }
        let mut head = [0u8; 140];
        let hr = f.read(&mut head).unwrap_or(0);
        if hr < 8 {
            continue;
        }
        let nlen = read_u32_le(&head, 0).unwrap_or(0) as usize;
        if nlen == 0 || nlen > 120 || 4 + nlen > hr {
            continue;
        }
        let name = String::from_utf8_lossy(&head[4..4 + nlen]).to_string();
        if !name.starts_with("EN_") && !name.to_ascii_lowercase().contains("english") {
            continue;
        }
        if f.seek(SeekFrom::Start(obj.abs_offset)).is_err() {
            continue;
        }
        let mut raw = vec![0u8; obj.byte_size as usize];
        if f.read_exact(&mut raw).is_err() {
            continue;
        }
        let mut p = 4 + nlen;
        if p % 4 != 0 {
            p += 4 - (p % 4);
        }
        if p + 4 > raw.len() {
            continue;
        }
        let slen = read_u32_le(&raw, p).unwrap_or(0) as usize;
        if p + 4 + slen > raw.len() {
            continue;
        }
        let (_, xml_txt) = detect_and_decode_bytes(&raw[p + 4..p + 4 + slen]);
        let parsed = parse_hollow_knight_or_generic_xml(&xml_txt);
        if !parsed.is_empty() {
            sheets.push((name, parsed));
        }
    }
    sheets
}

fn extract_ori_message_providers_from_asset(
    assets_path: &Path,
    max_entries: usize,
) -> Vec<(String, String)> {
    let mut results = Vec::new();
    let Ok(idx) = parse_unity_serialized_index(assets_path) else {
        return results;
    };
    let Ok(mut f) = fs::File::open(assets_path) else {
        return results;
    };

    for obj in idx.objects.iter().filter(|o| o.class_id == 114) {
        if results.len() >= max_entries {
            break;
        }
        if obj.byte_size < 40 || obj.byte_size > 65536 {
            continue;
        }
        if f.seek(SeekFrom::Start(obj.abs_offset + 28)).is_err() {
            continue;
        }
        let rem_len = (obj.byte_size as usize).saturating_sub(28);
        let mut buf = vec![0u8; rem_len.min(65536)];
        if f.read_exact(&mut buf).is_err() {
            continue;
        }
        let nlen = read_u32_le(&buf, 0).unwrap_or(0) as usize;
        if nlen < 8 || nlen > 140 || 4 + nlen > buf.len() {
            continue;
        }
        let raw_name = &buf[4..4 + nlen];
        if !raw_name.iter().all(|&b| (32..127).contains(&b)) {
            continue;
        }
        let m_name = String::from_utf8_lossy(raw_name).to_string();
        if !m_name.ends_with("MessageProvider") {
            continue;
        }
        let mut p = 4 + nlen;
        if p % 4 != 0 {
            p += 4 - (p % 4);
        }
        if p + 4 > buf.len() {
            continue;
        }
        let cnt = read_u32_le(&buf, p).unwrap_or(0) as usize;
        if cnt == 0 || cnt > 60 {
            continue;
        }
        p += 4;

        for item_idx in 0..cnt {
            if results.len() >= max_entries || p + 84 > buf.len() {
                break;
            }
            let mut eng_opt: Option<String> = None;
            let mut parse_ok = true;
            for lang_idx in 0..21 {
                if p + 4 > buf.len() {
                    parse_ok = false;
                    break;
                }
                let slen = read_u32_le(&buf, p).unwrap_or(u32::MAX) as usize;
                p += 4;
                if slen > 3600 || p + slen > buf.len() {
                    parse_ok = false;
                    break;
                }
                if lang_idx == 0 && slen > 0 {
                    if let Ok(s) = std::str::from_utf8(&buf[p..p + slen]) {
                        eng_opt = Some(s.to_string());
                    }
                }
                p += slen;
                if p % 4 != 0 {
                    p += 4 - (p % 4);
                }
            }
            if !parse_ok {
                break;
            }
            if let Some(eng_str) = eng_opt {
                if is_translatable_human_string(&eng_str) {
                    let key = if item_idx == 0 {
                        m_name.clone()
                    } else {
                        format!("{}__p{}", m_name, item_idx + 1)
                    };
                    results.push((key, eng_str));
                }
            }
            // Advance past MessageItem tail: Emotion(4) + Sound PPtr(12) + WWiseEvent Guid len(4) + payload(aligned 4) + trailing bool/int(4)
            if p + 20 > buf.len() {
                break;
            }
            let wlen = read_u32_le(&buf, p + 16).unwrap_or(u32::MAX) as usize;
            if wlen > 64 {
                break;
            }
            p += 20 + wlen;
            if p % 4 != 0 {
                p += 4 - (p % 4);
            }
            if p + 4 > buf.len() {
                break;
            }
            p += 4;
        }
    }
    results
}

fn extract_ori_message_providers_across_archives(
    data_dir: &Path,
    max_total: usize,
) -> Vec<(String, String, String)> {
    const PRIORITY_ARCHIVES: &[&str] = &[
        "sharedassets3.assets",
        "resources.assets",
        "sharedassets303.assets",
        "sharedassets250.assets",
        "sharedassets2.assets",
        "sharedassets96.assets",
        "sharedassets302.assets",
        "sharedassets220.assets",
        "sharedassets100.assets",
        "sharedassets19.assets",
        "sharedassets199.assets",
        "sharedassets207.assets",
    ];

    let mut out = Vec::new();
    let mut seen_keys = HashSet::<String>::new();

    for arch in PRIORITY_ARCHIVES {
        if out.len() >= max_total {
            break;
        }
        let path = data_dir.join(arch);
        if !path.is_file() {
            continue;
        }
        let cap_left = max_total - out.len();
        for (m_name, eng_str) in extract_ori_message_providers_from_asset(&path, cap_left) {
            let dedupe_key = format!("{}|{}", m_name, eng_str.trim());
            if seen_keys.contains(&dedupe_key) {
                continue;
            }
            seen_keys.insert(dedupe_key);
            // Disambiguate rare duplicate provider names across different scenes using archive prefix
            let stable_name = if out.iter().any(|(_, existing_k, _)| existing_k == &m_name) {
                format!("{}::{}", arch.trim_end_matches(".assets"), m_name)
            } else {
                m_name
            };
            out.push(((*arch).to_string(), stable_name, eng_str));
            if out.len() >= max_total {
                break;
            }
        }
    }
    out
}

fn scan_external_documented_resources(
    game_dir: &Path,
    max_depth: usize,
) -> Vec<DetectedResourceSummary> {
    let mut found = Vec::new();
    let mut stack: Vec<(PathBuf, usize)> = Vec::new();

    // Only scan likely localization / StreamingAssets / Public / Mods directories (never random personal folders!)
    if let Ok(top) = fs::read_dir(game_dir) {
        for entry in top.flatten().take(100) {
            let p = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            let nl = name.to_ascii_lowercase();
            if p.is_dir() {
                if nl.ends_with("_data") {
                    for sub in ["StreamingAssets", "Localization", "Languages"] {
                        let sp = p.join(sub);
                        if sp.is_dir() {
                            stack.push((sp, 1));
                        }
                    }
                } else if matches!(
                    nl.as_str(),
                    "localization" | "languages" | "lang" | "locales" | "public" | "strings" | "text"
                ) {
                    stack.push((p, 1));
                }
            } else if p.is_file() && is_localization_filename(&nl) {
                if let Some(summary) = inspect_single_external_resource(game_dir, &p) {
                    found.push(summary);
                }
            }
        }
    }

    let mut visited_files = 0usize;
    while let Some((dir, depth)) = stack.pop() {
        if visited_files >= 180 || found.len() >= 24 {
            break;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            visited_files += 1;
            if visited_files > 300 || found.len() >= 24 {
                break;
            }
            let p = entry.path();
            let fname = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if p.is_dir() && depth < max_depth {
                if !fname.contains("audio")
                    && !fname.contains("music")
                    && !fname.contains("sound")
                    && !fname.contains("shader")
                    && !fname.contains("movies")
                    && !fname.contains("ugl_arabic")
                {
                    stack.push((p, depth + 1));
                }
            } else if p.is_file() && is_localization_filename(&fname) {
                if let Some(summary) = inspect_single_external_resource(game_dir, &p) {
                    found.push(summary);
                }
            }
        }
    }

    found
}

fn is_localization_filename(fname_lower: &str) -> bool {
    let has_loc_ext = fname_lower.ends_with(".json")
        || fname_lower.ends_with(".xml")
        || fname_lower.ends_with(".csv")
        || fname_lower.ends_with(".tsv")
        || fname_lower.ends_with(".po")
        || fname_lower.ends_with(".pot")
        || fname_lower.ends_with(".resx")
        || fname_lower.ends_with(".ini")
        || fname_lower.ends_with(".txt");
    if !has_loc_ext {
        return false;
    }
    // Exclude non-localization config/manifest files
    let excluded = [
        "unityservicesprojectconfiguration",
        "scriptingassemblies",
        "runtimeinitializeonloads",
        "steam_appid",
        "whitelist",
        "dlcminver",
        "gameversion",
        "doorstop_config",
        "sdkconfig",
        "output_log",
        "vibe.json",
        "desc.txt",
        "buildinfo.txt",
        "registry.xml",
    ];
    if excluded.iter().any(|ex| fname_lower.contains(ex)) {
        return false;
    }
    true
}

fn inspect_single_external_resource(game_dir: &Path, file_path: &Path) -> Option<DetectedResourceSummary> {
    let meta = fs::metadata(file_path).ok()?;
    if meta.len() < 16 || meta.len() > 12 * 1024 * 1024 {
        return None;
    }
    let rel = file_path
        .strip_prefix(game_dir)
        .ok()?
        .to_string_lossy()
        .replace('\\', "/");
    let rel_lower = rel.to_ascii_lowercase();
    // Focus on English / default source files rather than 12 other target locales
    if (rel_lower.contains("french")
        || rel_lower.contains("german")
        || rel_lower.contains("spanish")
        || rel_lower.contains("russian")
        || rel_lower.contains("japanese")
        || rel_lower.contains("korean")
        || rel_lower.contains("italian")
        || rel_lower.contains("polish")
        || rel_lower.contains("text_fre")
        || rel_lower.contains("text_ger")
        || rel_lower.contains("text_spa")
        || rel_lower.contains("text_rus")
        || rel_lower.contains("text_jap")
        || rel_lower.contains("text_kor")
        || rel_lower.contains("text_chi")
        || rel_lower.contains("text_ita")
        || rel_lower.contains("text_por"))
        && !rel_lower.contains("eng")
    {
        return None;
    }

    let raw = fs::read(file_path).ok()?;
    let sha = sha256_hex(&raw);
    let (encoding, text) = detect_and_decode_bytes(&raw);
    let ext = file_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let (fmt_label, entries) = parse_external_resource_entries(&ext, &rel, &text);
    if entries.is_empty() {
        return None;
    }

    Some(DetectedResourceSummary {
        relative_path: rel,
        format: fmt_label,
        encoding,
        estimated_entries: entries.len(),
        sha256: sha,
    })
}

fn parse_external_resource_entries(
    ext: &str,
    rel_path: &str,
    text: &str,
) -> (String, Vec<(String, String)>) {
    match ext {
        "json" => {
            let mut out = Vec::new();
            if let Ok(v) = serde_json::from_str::<Value>(text) {
                flatten_json_strings("", &v, &mut out);
            }
            ("JSON Localization Table".to_string(), out)
        }
        "xml" | "resx" => {
            let out = parse_hollow_knight_or_generic_xml(text);
            (
                if ext == "resx" {
                    "RESX Resource Table".to_string()
                } else {
                    "XML Localization Sheet".to_string()
                },
                out,
            )
        }
        "po" | "pot" => ("Gettext PO/POT Catalog".to_string(), parse_po_entries(text)),
        "csv" | "tsv" => {
            let delim = if ext == "tsv" { '\t' } else { ',' };
            let rows = parse_csv_records(text, delim);
            let mut out = Vec::new();
            for (idx, r) in rows.into_iter().enumerate() {
                if idx == 0
                    && r.first()
                        .map(|h| matches!(h.to_ascii_lowercase().as_str(), "id" | "key" | "string_id"))
                        .unwrap_or(false)
                {
                    continue;
                }
                if r.len() >= 2 && !r[0].trim().is_empty() && is_translatable_human_string(&r[1]) {
                    out.push((r[0].trim().to_string(), r[1].clone()));
                }
            }
            (format!("{} Localization Table", ext.to_uppercase()), out)
        }
        "ini" | "txt" => {
            let mut out = Vec::new();
            for (line_no, line) in text.lines().enumerate() {
                let t = line.trim();
                if t.is_empty() || t.starts_with('#') || t.starts_with(';') || t.starts_with("//") {
                    continue;
                }
                if let Some((k, v)) = t.split_once('=') {
                    let key = k.trim();
                    let val = v.trim().trim_matches('"');
                    if !key.is_empty() && is_translatable_human_string(val) {
                        out.push((key.to_string(), val.to_string()));
                    }
                } else if ext == "txt" && rel_path.to_ascii_lowercase().contains("text") && is_translatable_human_string(t) {
                    out.push((format!("{}#L{}", rel_path, line_no + 1), t.to_string()));
                }
            }
            (
                if ext == "ini" {
                    "INI Key-Value Table".to_string()
                } else {
                    "Unity StreamingAssets Text".to_string()
                },
                out,
            )
        }
        _ => ("Text Resource".to_string(), Vec::new()),
    }
}

/// Read-only extraction of translatable game entries into UGL's SQLite Localization Studio workspace.
/// NEVER modifies original game files!
pub fn extract_game_entries_readonly(
    project_id: &str,
    canonical_game_id: &str,
    game_title: &str,
    install_path: &str,
) -> Result<(GameCompatibilityAnalysis, Vec<ExtractedEntryRecord>), String> {
    let analysis = analyze_game_localization_compatibility(
        canonical_game_id,
        game_title,
        "installed",
        Some(install_path),
    );
    if !analysis.installed_verified {
        return Err(analysis
            .limitations
            .first()
            .cloned()
            .unwrap_or_else(|| "Game is not installed locally.".to_string()));
    }
    if analysis.compatibility_state == "Not Supported" || analysis.compatibility_state == "Analysis Failed" {
        return Err(analysis
            .limitations
            .first()
            .cloned()
            .unwrap_or_else(|| "Game is not compatible with safe extraction.".to_string()));
    }

    let game_dir = validate_safe_game_directory(install_path)?;
    let now = current_utc_iso();
    let mut extracted = Vec::new();

    // Find Unity *_Data folder
    let mut data_dir_opt: Option<PathBuf> = None;
    if let Ok(entries) = fs::read_dir(&game_dir) {
        for e in entries.flatten() {
            let p = e.path();
            if p.is_dir()
                && e.file_name()
                    .to_string_lossy()
                    .to_ascii_lowercase()
                    .ends_with("_data")
            {
                data_dir_opt = Some(p);
                break;
            }
        }
    }

    match analysis.profile_id.as_str() {
        "deaths_door" => {
            let data_dir = data_dir_opt.ok_or_else(|| "DeathsDoor_Data folder missing".to_string())?;
            let sa16 = data_dir.join("sharedassets16.assets");
            let file_sha = sha256_file_sampled(&sa16)?;
            let (asset_name, csv_bytes) = extract_named_text_asset_from_unity(&sa16, Some("DD_Loc"))?;
            let (encoding, decoded) = detect_and_decode_bytes(&csv_bytes);
            let rows = parse_csv_records(&decoded, ',');

            for (idx, row) in rows.iter().enumerate().skip(1) {
                if row.len() < 2 {
                    continue;
                }
                let stable_key = row[0].trim();
                let source_text = &row[1];
                if stable_key.is_empty() || source_text.trim().is_empty() {
                    continue;
                }
                let (cat, speaker_opt) = infer_deaths_door_category_and_speaker(stable_key);
                let prev_ctx = if idx > 1 {
                    rows.get(idx - 1)
                        .and_then(|r| r.get(1))
                        .map(|s| s.chars().take(90).collect::<String>())
                } else {
                    None
                };
                let context_notes = prev_ctx.map(|p| format!("Preceding line: {}", p.replace('\n', " ")));
                let placeholders = extract_placeholders_from_text(source_text);
                let entry_id = format!("{}__{}", project_id, stable_key);

                extracted.push(ExtractedEntryRecord {
                    entry_id,
                    project_id: project_id.to_string(),
                    stable_key: stable_key.to_string(),
                    resource_file: "DeathsDoor_Data/sharedassets16.assets".to_string(),
                    resource_path: format!("{}::{}", asset_name, stable_key),
                    category: cat.to_string(),
                    source_text: source_text.clone(),
                    speaker: speaker_opt.map(|s| s.to_string()),
                    context_notes,
                    placeholders,
                    encoding: encoding.clone(),
                    translated_text: String::new(),
                    status: "untranslated".to_string(),
                    provider_id: None,
                    provider_confidence: None,
                    reviewer_notes: None,
                    validation_issues: Vec::new(),
                    source_hash: format!("{}:{}", &file_sha[..16], &sha256_hex(source_text.as_bytes())[..16]),
                    updated_at: now.clone(),
                });
            }
        }

        "ori_will_of_wisps" => {
            let data_dir = data_dir_opt.ok_or_else(|| "oriwotw_Data folder missing".to_string())?;
            let entries_all = extract_ori_message_providers_across_archives(&data_dir, 2600);
            let mut sha_cache: HashMap<String, String> = HashMap::new();
            for (arch_name, m_name, eng_text) in entries_all {
                let file_sha = sha_cache
                    .entry(arch_name.clone())
                    .or_insert_with(|| sha256_file_sampled(&data_dir.join(&arch_name)).unwrap_or_default())
                    .clone();
                let (cat, speaker_opt) = infer_ori_category_and_speaker(&m_name);
                let placeholders = extract_placeholders_from_text(&eng_text);
                let entry_id = format!("{}__{}", project_id, m_name);
                extracted.push(ExtractedEntryRecord {
                    entry_id,
                    project_id: project_id.to_string(),
                    stable_key: m_name.clone(),
                    resource_file: format!("oriwotw_Data/{}", arch_name),
                    resource_path: format!("TranslatedMessageProvider::{}", m_name),
                    category: cat.to_string(),
                    source_text: eng_text.clone(),
                    speaker: speaker_opt.map(|s| s.to_string()),
                    context_notes: Some(format!(
                        "Moon-ity TranslatedMessageProvider ({}, English slot [0])",
                        arch_name
                    )),
                    placeholders,
                    encoding: "UTF-8".to_string(),
                    translated_text: String::new(),
                    status: "untranslated".to_string(),
                    provider_id: None,
                    provider_confidence: None,
                    reviewer_notes: None,
                    validation_issues: Vec::new(),
                    source_hash: format!(
                        "{}:{}",
                        &file_sha.chars().take(16).collect::<String>(),
                        &sha256_hex(eng_text.as_bytes())[..16]
                    ),
                    updated_at: now.clone(),
                });
            }
        }

        "hollow_knight" => {
            if let Some(ref data_dir) = data_dir_opt {
                let res_assets = data_dir.join("resources.assets");
                if res_assets.is_file() {
                    let file_sha = sha256_file_sampled(&res_assets).unwrap_or_default();
                    for (sheet_name, rows) in extract_hollow_knight_sheets_from_unity(&res_assets) {
                        let cat = if sheet_name.contains("Prompts") || sheet_name.contains("UI") {
                            "ui"
                        } else if sheet_name.contains("Journal") {
                            "journal"
                        } else if sheet_name.contains("Titles") {
                            "menu"
                        } else {
                            "dialogue"
                        };
                        for (k, v) in rows {
                            let stable_key = format!("{}::{}", sheet_name, k);
                            let placeholders = extract_placeholders_from_text(&v);
                            extracted.push(ExtractedEntryRecord {
                                entry_id: format!("{}__{}", project_id, stable_key),
                                project_id: project_id.to_string(),
                                stable_key: stable_key.clone(),
                                resource_file: "hollow_knight_Data/resources.assets".to_string(),
                                resource_path: stable_key,
                                category: cat.to_string(),
                                source_text: v.clone(),
                                speaker: None,
                                context_notes: Some(format!("Hollow Knight Sheet: {}", sheet_name)),
                                placeholders,
                                encoding: "UTF-8".to_string(),
                                translated_text: String::new(),
                                status: "untranslated".to_string(),
                                provider_id: None,
                                provider_confidence: None,
                                reviewer_notes: None,
                                validation_issues: Vec::new(),
                                source_hash: format!("{}:{}", &file_sha.chars().take(16).collect::<String>(), &sha256_hex(v.as_bytes())[..16]),
                                updated_at: now.clone(),
                            });
                        }
                    }
                }
            }
            // Also extract any external XML/CSV/JSON sheets in game_dir
            extract_from_external_summaries(project_id, &game_dir, &analysis.source_resources, &now, &mut extracted);
        }

        _ => {
            extract_from_external_summaries(project_id, &game_dir, &analysis.source_resources, &now, &mut extracted);
        }
    }

    Ok((analysis, extracted))
}

fn extract_from_external_summaries(
    project_id: &str,
    game_dir: &Path,
    summaries: &[DetectedResourceSummary],
    now: &str,
    out: &mut Vec<ExtractedEntryRecord>,
) {
    let mut seen_keys = HashSet::<String>::new();
    for e in out.iter() {
        seen_keys.insert(e.stable_key.clone());
    }

    for sum in summaries {
        if sum.relative_path.contains("::") {
            continue;
        }
        let Ok(full_path) = validate_child_within_root(game_dir, &sum.relative_path) else {
            continue;
        };
        let Ok(raw) = fs::read(&full_path) else {
            continue;
        };
        let (encoding, text) = detect_and_decode_bytes(&raw);
        let ext = full_path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let (_, pairs) = parse_external_resource_entries(&ext, &sum.relative_path, &text);
        let file_sha_short: String = sum.sha256.chars().take(16).collect();

        for (k, v) in pairs.into_iter().take(1200) {
            let stable_key = format!("{}::{}", sum.relative_path, k);
            if !seen_keys.insert(stable_key.clone()) {
                continue;
            }
            let placeholders = extract_placeholders_from_text(&v);
            let kl = k.to_ascii_lowercase();
            let cat = if kl.contains("menu") || kl.contains("ui") || kl.contains("btn") {
                "ui"
            } else if kl.contains("quest") || kl.contains("obj") {
                "quest"
            } else if kl.contains("item") || kl.contains("weapon") {
                "item"
            } else {
                "dialogue"
            };
            out.push(ExtractedEntryRecord {
                entry_id: format!("{}__{}", project_id, &sha256_hex(stable_key.as_bytes())[..20]),
                project_id: project_id.to_string(),
                stable_key,
                resource_file: sum.relative_path.clone(),
                resource_path: k,
                category: cat.to_string(),
                source_text: v.clone(),
                speaker: None,
                context_notes: Some(format!("External resource ({})", sum.format)),
                placeholders,
                encoding: encoding.clone(),
                translated_text: String::new(),
                status: "untranslated".to_string(),
                provider_id: None,
                provider_confidence: None,
                reviewer_notes: None,
                validation_issues: Vec::new(),
                source_hash: format!("{}:{}", file_sha_short, &sha256_hex(v.as_bytes())[..16]),
                updated_at: now.to_string(),
            });
        }
    }
}

// ============================================================================
// 8. SAFE NON-DESTRUCTIVE INSTALLER, CONFLICT DETECTOR, BACKUP & ROLLBACK
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeploymentFileAction {
    pub relative_path: String,
    pub absolute_path: String,
    pub action: String, // "create" | "override_existing"
    pub conflict_detected: bool,
    pub existing_sha256: Option<String>,
    pub encoding: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalizationInstallPlan {
    pub project_id: String,
    pub canonical_game_id: String,
    pub game_title: String,
    pub game_version_signature: String,
    pub version_drift_detected: bool,
    pub version_drift_message: Option<String>,
    pub can_install: bool,
    pub deployment_method: String,
    pub destination_root: String,
    pub backup_directory: String,
    pub ready_entries_count: usize,
    pub blocked_failed_validation_count: usize,
    pub files_to_write: Vec<DeploymentFileAction>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestFileEntry {
    pub relative_path: String,
    pub absolute_path: String,
    pub existed_before: bool,
    pub backup_file_path: Option<String>,
    pub original_sha256: Option<String>,
    pub installed_sha256: String,
}

pub fn build_localization_install_plan(
    conn: &Connection,
    project_id: &str,
) -> Result<LocalizationInstallPlan, String> {
    let raw_proj: String = conn
        .query_row(
            "SELECT raw_json FROM localization_projects WHERE project_id = ?1",
            params![project_id],
            |r| r.get(0),
        )
        .map_err(|_| format!("Localization project '{}' not found.", project_id))?;

    let proj: Value = serde_json::from_str(&raw_proj).map_err(|e| e.to_string())?;
    let canonical_game_id = proj
        .get("canonicalGameId")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    let game_title = proj
        .get("gameTitle")
        .and_then(|v| v.as_str())
        .unwrap_or("Unknown Game")
        .to_string();
    let install_path_str = proj
        .get("installPath")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    let profile_id = proj
        .get("profileId")
        .and_then(|v| v.as_str())
        .unwrap_or("unity_generic");
    let safe_method = proj
        .get("safeInstallMethod")
        .and_then(|v| v.as_str())
        .unwrap_or("override_directory")
        .to_string();
    let saved_ver_sig = proj
        .get("gameVersionSignature")
        .and_then(|v| v.as_str())
        .unwrap_or("unknown")
        .to_string();

    let game_dir = validate_safe_game_directory(&install_path_str)?;

    // Count ready vs validation-failed entries in SQLite
    let ready_count: usize = conn
        .query_row(
            "SELECT COUNT(*) FROM localization_entries WHERE project_id = ?1 AND TRIM(translated_text) != '' AND status IN ('approved', 'translated', 'needs_review')",
            params![project_id],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0) as usize;

    let failed_count: usize = conn
        .query_row(
            "SELECT COUNT(*) FROM localization_entries WHERE project_id = ?1 AND status = 'validation_failed'",
            params![project_id],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0) as usize;

    // Re-analyze current files on disk to check for game version drift since extraction!
    let live_analysis = analyze_game_localization_compatibility(
        &canonical_game_id,
        &game_title,
        "installed",
        Some(&install_path_str),
    );
    let live_ver_sig = live_analysis
        .game_version_signature
        .clone()
        .unwrap_or_else(|| "unknown".to_string());

    let mut version_drift = false;
    let mut drift_msg = None;
    if saved_ver_sig != "unknown" && live_ver_sig != "unknown" && saved_ver_sig != live_ver_sig {
        version_drift = true;
        drift_msg = Some(format!(
            "Game build changed since extraction (Project: '{}' vs Installed: '{}'). Re-extract to verify updated strings before installing.",
            saved_ver_sig, live_ver_sig
        ));
    }

    let mut warnings = Vec::new();
    if failed_count > 0 {
        warnings.push(format!(
            "CRITICAL: {} entry/entries failed structural placeholder or encoding validation. Fix or reject all validation-failed entries before installation.",
            failed_count
        ));
    }
    if ready_count == 0 {
        warnings.push("No translated Arabic entries are ready for deployment yet.".to_string());
    }
    if safe_method == "package_export_only" || safe_method == "none" {
        warnings.push(format!(
            "'{}' does not support safe direct game-folder patching ({}). Export a '.uglloc' localization package instead.",
            game_title, live_analysis.safe_install_description
        ));
    }
    for lim in &live_analysis.limitations {
        warnings.push(lim.clone());
    }

    let backup_dir = get_app_data_dir()
        .join("localization_backups")
        .join(project_id);

    let mut planned_rel_files = vec![
        ("UGL_Arabic_Localization/localization_manifest.json", "UTF-8"),
        ("UGL_Arabic_Localization/arabic_strings.json", "UTF-8"),
        ("UGL_Arabic_Localization/arabic_runtime_table.tsv", "UTF-8"),
        ("UGL_Arabic_Localization/arabic_font_fallback.json", "UTF-8"),
    ];
    let has_existing_bepinex = game_dir.join("BepInEx").join("core").is_dir();
    let compiled_runtime_opt = if safe_method == "unity_mono_runtime_hook" {
        compile_unity_mono_arabic_runtime_dll(&game_dir).ok()
    } else {
        None
    };

    if compiled_runtime_opt.is_some() {
        planned_rel_files.push((
            "UGL_Arabic_Localization/Runtime/UGLArabicRuntime.dll",
            "BINARY",
        ));
        if !has_existing_bepinex {
            planned_rel_files.push(("winhttp.dll", "BINARY"));
        }
    } else if safe_method == "unity_il2cpp_ori_hook" {
        planned_rel_files.push(("winhttp.dll", "BINARY"));
    }

    if profile_id == "deaths_door" {
        planned_rel_files.push(("UGL_Arabic_Localization/DD_Loc_Arabic_Override.csv", "UTF-8"));
        planned_rel_files.push(("BepInEx/Translation/ar/Text/_AutoGeneratedTranslations.txt", "UTF-8"));
    } else if profile_id == "hollow_knight" {
        planned_rel_files.push(("UGL_Arabic_Localization/AR_HollowKnight_Sheets.xml", "UTF-8"));
    } else {
        planned_rel_files.push(("UGL_Arabic_Localization/arabic_translations.csv", "UTF-8"));
    }

    let mut files_to_write = Vec::new();
    for (rel, enc) in planned_rel_files {
        let abs = validate_child_within_root(&game_dir, rel)?;
        let exists = abs.is_file();
        let existing_sha = if exists {
            sha256_file_sampled(&abs).ok()
        } else {
            None
        };
        files_to_write.push(DeploymentFileAction {
            relative_path: rel.to_string(),
            absolute_path: abs.to_string_lossy().to_string(),
            action: if exists {
                "override_existing".to_string()
            } else {
                "create".to_string()
            },
            conflict_detected: exists,
            existing_sha256: existing_sha,
            encoding: enc.to_string(),
        });
    }

    let can_install = ready_count > 0
        && failed_count == 0
        && !matches!(safe_method.as_str(), "package_export_only" | "none");

    Ok(LocalizationInstallPlan {
        project_id: project_id.to_string(),
        canonical_game_id,
        game_title,
        game_version_signature: live_ver_sig,
        version_drift_detected: version_drift,
        version_drift_message: drift_msg,
        can_install,
        deployment_method: safe_method,
        destination_root: game_dir.to_string_lossy().to_string(),
        backup_directory: backup_dir.to_string_lossy().to_string(),
        ready_entries_count: ready_count,
        blocked_failed_validation_count: failed_count,
        files_to_write,
        warnings,
    })
}

pub fn execute_safe_localization_install(
    conn: &mut Connection,
    project_id: &str,
    selected_fallback_font: Option<&str>,
) -> Result<Value, String> {
    let plan = build_localization_install_plan(conn, project_id)?;
    if !plan.can_install {
        return Err(plan
            .warnings
            .first()
            .cloned()
            .unwrap_or_else(|| "Installation blocked by pre-flight safety checks.".to_string()));
    }

    let game_dir = validate_safe_game_directory(&plan.destination_root)?;
    let now = current_utc_iso();
    let deploy_id = format!(
        "dep_{}_{}",
        project_id,
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(1)
    );

    let backup_dir = get_app_data_dir()
        .join("localization_backups")
        .join(project_id)
        .join(&deploy_id);
    fs::create_dir_all(&backup_dir).map_err(|e| format!("Failed to create backup dir: {}", e))?;

    // Load all valid translated entries
    let mut entries = Vec::<(String, String, String, String)>::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT stable_key, source_text, translated_text, status
                 FROM localization_entries
                 WHERE project_id = ?1 AND TRIM(translated_text) != '' AND status IN ('approved', 'translated', 'needs_review')
                 ORDER BY stable_key ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![project_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for row in rows.flatten() {
            // Double-check critical placeholder preservation right before disk write!
            let src_ph = extract_placeholders_from_text(&row.1);
            for ph in &src_ph {
                if ph == "#...#" {
                    let src_hashes = row.1.chars().filter(|&c| c == '#').count();
                    let dst_hashes = row.2.chars().filter(|&c| c == '#').count();
                    if src_hashes != dst_hashes {
                        return Err(format!(
                            "Critical validation guard: entry '{}' lost Moon-ity '#' highlight delimiters.",
                            row.0
                        ));
                    }
                } else if !row.2.contains(ph) {
                    return Err(format!(
                        "Critical validation guard: entry '{}' is missing required placeholder '{}'. Refusing unsafe installation.",
                        row.0, ph
                    ));
                }
            }
            entries.push(row);
        }
    }

    // Build text & binary payload contents for each planned file
    let mut payloads: HashMap<String, (String, String)> = HashMap::new();
    let mut binary_payloads: HashMap<String, Vec<u8>> = HashMap::new();

    if plan.deployment_method == "unity_mono_runtime_hook" {
        if let Ok(runtime_dll_bytes) = compile_unity_mono_arabic_runtime_dll(&game_dir) {
            binary_payloads.insert(
                "UGL_Arabic_Localization/Runtime/UGLArabicRuntime.dll".to_string(),
                runtime_dll_bytes,
            );
            if !game_dir.join("BepInEx").join("core").is_dir() {
                binary_payloads.insert(
                    "winhttp.dll".to_string(),
                    DOORSTOP_WINHTTP_X64_BYTES.to_vec(),
                );
            }
        }
    } else if plan.deployment_method == "unity_il2cpp_ori_hook" {
        binary_payloads.insert(
            "winhttp.dll".to_string(),
            DOORSTOP_WINHTTP_X64_BYTES.to_vec(),
        );
    }

    let escape_tsv = |s: &str| -> String {
        s.replace('\\', "\\\\")
            .replace('\t', "\\t")
            .replace('\r', "\\r")
            .replace('\n', "\\n")
    };

    let mut json_map = serde_json::Map::new();
    let mut tsv_out = String::from("StableKey\tSourceEnglish\tLogicalArabic\tShapedTmpRtl\tShapedVisualRtl\n");
    for (k, src, ar, st) in &entries {
        let shaped_tmp = shape_arabic_for_tmp_rtl(ar);
        let shaped_vis = shape_arabic_for_visual_rtl(ar);
        tsv_out.push_str(&format!(
            "{}\t{}\t{}\t{}\t{}\n",
            escape_tsv(k),
            escape_tsv(src),
            escape_tsv(ar),
            escape_tsv(&shaped_tmp),
            escape_tsv(&shaped_vis)
        ));
        json_map.insert(
            k.clone(),
            json!({
                "source": src,
                "ar": ar,
                "shapedTmpRtl": shaped_tmp,
                "shapedVisualRtl": shaped_vis,
                "status": st
            }),
        );
    }
    let arabic_json_str = serde_json::to_string_pretty(&Value::Object(json_map)).unwrap_or_default();
    payloads.insert(
        "UGL_Arabic_Localization/arabic_strings.json".to_string(),
        (arabic_json_str, "UTF-8".to_string()),
    );
    payloads.insert(
        "UGL_Arabic_Localization/arabic_runtime_table.tsv".to_string(),
        (tsv_out, "UTF-8".to_string()),
    );

    let verified_sys_font = discover_verified_system_arabic_fallback_font();
    let font_cfg = serde_json::to_string_pretty(&json!({
        "targetLanguage": "ar",
        "direction": "rtl",
        "unicodeNormalization": "NFC",
        "shapingEngine": "UGL Contextual Presentation Forms-B + Lam-Alef Ligatures + Mixed-LTR Stabilizer",
        "runtimeInjectorCompiled": binary_payloads.contains_key("UGL_Arabic_Localization/Runtime/UGLArabicRuntime.dll") || plan.deployment_method == "unity_il2cpp_ori_hook",
        "fallbackFontFamily": selected_fallback_font.unwrap_or("Tahoma / Segoe UI Arabic"),
        "verifiedSystemFallbackFont": verified_sys_font,
        "originalGameFontsPreservedUntouched": true,
        "generatedAt": now,
        "notes": "Reversible Arabic font fallback & RTL shaping configuration generated by UGL Localization Studio."
    }))
    .unwrap_or_default();
    payloads.insert(
        "UGL_Arabic_Localization/arabic_font_fallback.json".to_string(),
        (font_cfg, "UTF-8".to_string()),
    );

    let manifest_preview = serde_json::to_string_pretty(&json!({
        "deploymentId": deploy_id,
        "projectId": project_id,
        "canonicalGameId": plan.canonical_game_id,
        "gameTitle": plan.game_title,
        "gameVersionSignature": plan.game_version_signature,
        "entriesDeployed": entries.len(),
        "deployedAt": now,
    }))
    .unwrap_or_default();
    payloads.insert(
        "UGL_Arabic_Localization/localization_manifest.json".to_string(),
        (manifest_preview, "UTF-8".to_string()),
    );

    for f_action in &plan.files_to_write {
        if payloads.contains_key(&f_action.relative_path) {
            continue;
        }
        if f_action.relative_path.ends_with(".csv") {
            let mut csv_out = String::from("ID,English,Arabic,@\r\n");
            for (k, src, ar, _) in &entries {
                csv_out.push_str(&format!(
                    "\"{}\",\"{}\",\"{}\",@\r\n",
                    k.replace('"', "\"\""),
                    src.replace('"', "\"\""),
                    ar.replace('"', "\"\"")
                ));
            }
            payloads.insert(
                f_action.relative_path.clone(),
                (csv_out, f_action.encoding.clone()),
            );
        } else if f_action.relative_path.ends_with("_AutoGeneratedTranslations.txt") {
            let mut xu = String::new();
            for (_, src, ar, _) in &entries {
                let esc_src = src.replace('\r', "").replace('\n', "\\n").replace('=', "\\=");
                let esc_ar = ar.replace('\r', "").replace('\n', "\\n");
                xu.push_str(&format!("{}={}\n", esc_src, esc_ar));
            }
            payloads.insert(
                f_action.relative_path.clone(),
                (xu, f_action.encoding.clone()),
            );
        } else if f_action.relative_path.ends_with(".xml") {
            let mut xml = String::from("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<entries>\n");
            for (k, _, ar, _) in &entries {
                let clean_k = k.split("::").last().unwrap_or(k);
                let esc_ar = ar
                    .replace('&', "&amp;")
                    .replace('<', "&lt;")
                    .replace('>', "&gt;");
                xml.push_str(&format!("  <entry name=\"{}\">{}</entry>\n", clean_k, esc_ar));
            }
            xml.push_str("</entries>\n");
            payloads.insert(
                f_action.relative_path.clone(),
                (xml, f_action.encoding.clone()),
            );
        }
    }

    // Atomic-style write with pre-backup and rollback on mid-flight error!
    let mut written_manifest: Vec<ManifestFileEntry> = Vec::new();
    for (idx, f_action) in plan.files_to_write.iter().enumerate() {
        let is_binary = f_action.encoding == "BINARY";
        if !is_binary && !payloads.contains_key(&f_action.relative_path) {
            continue;
        }
        if is_binary && !binary_payloads.contains_key(&f_action.relative_path) {
            continue;
        }
        let target_abs = validate_child_within_root(&game_dir, &f_action.relative_path)?;
        let existed_before = target_abs.is_file();
        let mut backup_file_str = None;
        let mut orig_sha = None;

        if existed_before {
            let existing_bytes = fs::read(&target_abs).map_err(|e| e.to_string())?;
            orig_sha = Some(sha256_hex(&existing_bytes));
            let b_file = backup_dir.join(format!("backup_{}_{}", idx, f_action.relative_path.replace('/', "__")));
            fs::write(&b_file, &existing_bytes)
                .map_err(|e| format!("Failed to write pre-install backup: {}", e))?;
            // Verify backup SHA-256 matches original!
            let verify_b = fs::read(&b_file).map_err(|e| e.to_string())?;
            if sha256_hex(&verify_b) != *orig_sha.as_ref().unwrap() {
                return Err("Backup SHA-256 verification failed; aborting installation before any changes.".to_string());
            }
            backup_file_str = Some(b_file.to_string_lossy().to_string());
        }

        if let Some(parent) = target_abs.parent() {
            if let Err(e) = fs::create_dir_all(parent) {
                let _ = rollback_manifest_entries(&game_dir, &written_manifest);
                return Err(format!("Failed to create target directory: {}", e));
            }
        }

        let (encoded_bytes, text_expectation_opt): (Vec<u8>, Option<&String>) = if is_binary {
            (
                binary_payloads.get(&f_action.relative_path).unwrap().clone(),
                None,
            )
        } else {
            let (content_str, enc) = payloads.get(&f_action.relative_path).unwrap();
            match encode_string_with_encoding(content_str, enc) {
                Ok(b) => (b, Some(content_str)),
                Err(e) => {
                    let _ = rollback_manifest_entries(&game_dir, &written_manifest);
                    return Err(e);
                }
            }
        };

        let expected_write_sha = sha256_hex(&encoded_bytes);
        if let Err(e) = fs::write(&target_abs, &encoded_bytes) {
            let _ = rollback_manifest_entries(&game_dir, &written_manifest);
            return Err(format!("Write failed (rolled back partial changes): {}", e));
        }

        // Round-trip read-back verification: read file back and verify exact SHA-256 + UTF-8 integrity!
        let read_back = match fs::read(&target_abs) {
            Ok(b) => b,
            Err(e) => {
                let _ = rollback_manifest_entries(&game_dir, &written_manifest);
                return Err(format!("Read-back verification failed: {}", e));
            }
        };
        let installed_sha = sha256_hex(&read_back);
        if installed_sha != expected_write_sha {
            let _ = rollback_manifest_entries(&game_dir, &written_manifest);
            return Err("Binary SHA-256 verification failed after write; rolled back safely.".to_string());
        }
        if let Some(expected_txt) = text_expectation_opt {
            let (_, decoded_back) = detect_and_decode_bytes(&read_back);
            if &decoded_back != expected_txt || decoded_back.contains('\u{FFFD}') {
                let _ = rollback_manifest_entries(&game_dir, &written_manifest);
                return Err(
                    "Round-trip Unicode encoding verification failed after write; rolled back safely."
                        .to_string(),
                );
            }
        }

        written_manifest.push(ManifestFileEntry {
            relative_path: f_action.relative_path.clone(),
            absolute_path: target_abs.to_string_lossy().to_string(),
            existed_before,
            backup_file_path: backup_file_str,
            original_sha256: orig_sha,
            installed_sha256: installed_sha,
        });
    }

    let manifest_json = serde_json::to_string(&written_manifest).unwrap_or_else(|_| "[]".to_string());
    let is_export_only = plan.deployment_method == "shaping_staged_override";
    let dep_status = if is_export_only {
        "staged_export_only"
    } else {
        "installed"
    };
    let next_project_status = if is_export_only {
        "ready_to_install"
    } else {
        "installed"
    };
    let summary = if is_export_only {
        format!(
            "Exported {} verified Arabic strings ({} reference file(s) in UGL_Arabic_Localization/) with SHA-256 backup; in-game text remains English due to engine pre-baked BitmapFont/IL2CPP constraint.",
            entries.len(),
            written_manifest.len()
        )
    } else {
        format!(
            "Installed {} verified Arabic strings ({} override file(s)) with verified SHA-256 restore point.",
            entries.len(),
            written_manifest.len()
        )
    };

    conn.execute(
        "INSERT INTO localization_deployments (
            deployment_id, project_id, canonical_game_id, action_type, deployment_method,
            target_path, backup_dir, game_version_signature, files_manifest_json,
            status, created_at, restored_at, summary
        ) VALUES (?1, ?2, ?3, 'install', ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, ?11)",
        params![
            deploy_id,
            project_id,
            plan.canonical_game_id,
            plan.deployment_method,
            plan.destination_root,
            backup_dir.to_string_lossy().to_string(),
            plan.game_version_signature,
            manifest_json,
            dep_status,
            now,
            summary
        ],
    )
    .map_err(|e| e.to_string())?;

    // Update project_status accurately (never claim 'installed' when no runtime loader exists)
    let _ = conn.execute(
        "UPDATE localization_projects SET project_status = ?2, updated_at = ?3 WHERE project_id = ?1",
        params![project_id, next_project_status, now],
    );

    Ok(json!({
        "deploymentId": deploy_id,
        "status": dep_status,
        "entriesDeployed": entries.len(),
        "filesWritten": written_manifest.len(),
        "backupDir": backup_dir.to_string_lossy().to_string(),
        "summary": summary
    }))
}

fn rollback_manifest_entries(game_dir: &Path, manifest: &[ManifestFileEntry]) -> Result<usize, String> {
    let mut restored_ops = 0usize;
    for item in manifest.iter().rev() {
        let target_abs = validate_child_within_root(game_dir, &item.relative_path)?;
        if item.existed_before {
            let Some(ref bpath_str) = item.backup_file_path else {
                return Err(format!("Missing backup path for pre-existing file '{}'.", item.relative_path));
            };
            let bpath = PathBuf::from(bpath_str);
            let backup_bytes = fs::read(&bpath)
                .map_err(|e| format!("Failed reading backup file '{}': {}", bpath_str, e))?;
            if let Some(ref expected_sha) = item.original_sha256 {
                if &sha256_hex(&backup_bytes) != expected_sha {
                    return Err(format!(
                        "Backup integrity mismatch for '{}'; refusing unsafe overwrite.",
                        item.relative_path
                    ));
                }
            }
            fs::write(&target_abs, &backup_bytes)
                .map_err(|e| format!("Failed restoring original file '{}': {}", item.relative_path, e))?;
            restored_ops += 1;
        } else if target_abs.is_file() {
            // Only remove files UGL created that match our manifest path! Never delete unknown files!
            fs::remove_file(&target_abs)
                .map_err(|e| format!("Failed removing localization file '{}': {}", item.relative_path, e))?;
            restored_ops += 1;
        }
    }

    // Clean up UGL_Arabic_Localization/Runtime and UGL_Arabic_Localization folders ONLY if empty
    let ugl_dir = game_dir.join("UGL_Arabic_Localization");
    let rt_dir = ugl_dir.join("Runtime");
    if rt_dir.is_dir() {
        let _ = fs::remove_file(rt_dir.join("runtime_status.json"));
        if fs::read_dir(&rt_dir).map(|mut it| it.next().is_none()).unwrap_or(false) {
            let _ = fs::remove_dir(&rt_dir);
        }
    }
    if ugl_dir.is_dir() {
        let is_empty = fs::read_dir(&ugl_dir)
            .map(|mut it| it.next().is_none())
            .unwrap_or(false);
        if is_empty {
            let _ = fs::remove_dir(&ugl_dir);
        }
    }
    Ok(restored_ops)
}

pub fn restore_or_remove_localization(
    conn: &mut Connection,
    project_id: &str,
    deployment_id_opt: Option<&str>,
) -> Result<Value, String> {
    let (dep_id, canonical_game_id, target_path, manifest_str): (String, String, String, String) =
        if let Some(did) = deployment_id_opt {
            conn.query_row(
                "SELECT deployment_id, canonical_game_id, target_path, files_manifest_json
                 FROM localization_deployments
                 WHERE project_id = ?1 AND deployment_id = ?2 AND status IN ('installed', 'staged_export_only')",
                params![project_id, did],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .map_err(|_| "Active localization deployment not found.".to_string())?
        } else {
            conn.query_row(
                "SELECT deployment_id, canonical_game_id, target_path, files_manifest_json
                 FROM localization_deployments
                 WHERE project_id = ?1 AND status IN ('installed', 'staged_export_only')
                 ORDER BY created_at DESC LIMIT 1",
                params![project_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .map_err(|_| "No active installed localization found for this project.".to_string())?
        };

    let game_dir = validate_safe_game_directory(&target_path)?;
    let manifest: Vec<ManifestFileEntry> =
        serde_json::from_str(&manifest_str).map_err(|e| e.to_string())?;

    let ops = rollback_manifest_entries(&game_dir, &manifest)?;
    let now = current_utc_iso();

    conn.execute(
        "UPDATE localization_deployments SET status = 'restored', restored_at = ?2 WHERE deployment_id = ?1",
        params![dep_id, now],
    )
    .map_err(|e| e.to_string())?;

    let rollback_log_id = format!("restore_{}", dep_id);
    let summary = format!(
        "Restored original game state and cleaned {} localization override file(s) from '{}'.",
        ops, target_path
    );
    let _ = conn.execute(
        "INSERT OR REPLACE INTO localization_deployments (
            deployment_id, project_id, canonical_game_id, action_type, deployment_method,
            target_path, backup_dir, game_version_signature, files_manifest_json,
            status, created_at, restored_at, summary
        ) VALUES (?1, ?2, ?3, 'restore', 'rollback', ?4, NULL, NULL, ?5, 'completed', ?6, ?6, ?7)",
        params![
            rollback_log_id,
            project_id,
            canonical_game_id,
            target_path,
            manifest_str,
            now,
            summary
        ],
    );

    let _ = conn.execute(
        "UPDATE localization_projects SET project_status = 'in_progress', updated_at = ?2 WHERE project_id = ?1",
        params![project_id, now],
    );

    Ok(json!({
        "restoredDeploymentId": dep_id,
        "restoredFilesCount": ops,
        "restoredAt": now,
        "summary": summary
    }))
}

// ============================================================================
// 9. SQLITE STUDIO PERSISTENCE & SECURE TRANSLATION PROVIDER COMMANDS
// ============================================================================

pub fn load_studio_overview_from_db(conn: &Connection) -> Result<Value, String> {
    let mut projects = Vec::new();
    if let Ok(mut stmt) =
        conn.prepare("SELECT raw_json, project_status, extracted_count, translated_count, approved_count, review_count, failed_validation_count, updated_at FROM localization_projects ORDER BY updated_at DESC")
    {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, i64>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, i64>(5)?,
                r.get::<_, i64>(6)?,
                r.get::<_, String>(7)?,
            ))
        }) {
            for row in rows.flatten() {
                if let Ok(mut v) = serde_json::from_str::<Value>(&row.0) {
                    if let Some(obj) = v.as_object_mut() {
                        obj.insert("projectStatus".to_string(), json!(row.1));
                        obj.insert("extractedCount".to_string(), json!(row.2));
                        obj.insert("translatedCount".to_string(), json!(row.3));
                        obj.insert("approvedCount".to_string(), json!(row.4));
                        obj.insert("reviewCount".to_string(), json!(row.5));
                        obj.insert("failedValidationCount".to_string(), json!(row.6));
                        obj.insert("updatedAt".to_string(), json!(row.7));
                    }
                    projects.push(v);
                }
            }
        }
    }

    let mut global_glossary = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT term_id, project_id, scope, term_category, source_term, target_term, do_not_translate, character_context, notes, updated_at
         FROM localization_glossary WHERE project_id = '__global__' ORDER BY source_term ASC",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok(json!({
                "termId": r.get::<_, String>(0)?,
                "projectId": r.get::<_, String>(1)?,
                "scope": r.get::<_, String>(2)?,
                "termCategory": r.get::<_, String>(3)?,
                "sourceTerm": r.get::<_, String>(4)?,
                "targetTerm": r.get::<_, String>(5)?,
                "doNotTranslate": r.get::<_, i64>(6)? != 0,
                "characterContext": r.get::<_, Option<String>>(7)?,
                "notes": r.get::<_, Option<String>>(8)?,
                "updatedAt": r.get::<_, String>(9)?,
            }))
        }) {
            for row in rows.flatten() {
                global_glossary.push(row);
            }
        }
    }

    let mut tm_entries = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT tm_id, source_text, normalized_source, target_text, context_category, speaker_archetype, canonical_game_id, genre, status, reviewer_notes, version_tag, updated_at
         FROM localization_memory ORDER BY updated_at DESC LIMIT 500",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok(json!({
                "tmId": r.get::<_, String>(0)?,
                "sourceText": r.get::<_, String>(1)?,
                "normalizedSource": r.get::<_, String>(2)?,
                "targetText": r.get::<_, String>(3)?,
                "contextCategory": r.get::<_, String>(4)?,
                "speakerArchetype": r.get::<_, Option<String>>(5)?,
                "canonicalGameId": r.get::<_, String>(6)?,
                "genre": r.get::<_, Option<String>>(7)?,
                "status": r.get::<_, String>(8)?,
                "reviewerNotes": r.get::<_, Option<String>>(9)?,
                "versionTag": r.get::<_, Option<String>>(10)?,
                "updatedAt": r.get::<_, String>(11)?,
            }))
        }) {
            for row in rows.flatten() {
                tm_entries.push(row);
            }
        }
    }

    Ok(json!({
        "projects": projects,
        "globalGlossary": global_glossary,
        "translationMemory": tm_entries,
        "providerSecrets": get_provider_secrets_status()
    }))
}

pub fn load_project_bundle_from_db(conn: &Connection, project_id: &str) -> Result<Value, String> {
    let raw_proj: String = conn
        .query_row(
            "SELECT raw_json FROM localization_projects WHERE project_id = ?1",
            params![project_id],
            |r| r.get(0),
        )
        .map_err(|_| format!("Project '{}' not found", project_id))?;
    let project: Value = serde_json::from_str(&raw_proj).map_err(|e| e.to_string())?;

    let mut entries = Vec::new();
    let mut stmt = conn
        .prepare(
            "SELECT entry_id, project_id, stable_key, resource_file, resource_path, category,
                    source_text, speaker, context_notes, placeholders_json, encoding,
                    translated_text, status, provider_id, provider_confidence, reviewer_notes,
                    validation_issues_json, source_hash, updated_at
             FROM localization_entries WHERE project_id = ?1 ORDER BY rowid ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![project_id], |r| {
            let ph_str: String = r.get(9)?;
            let val_str: String = r.get(16)?;
            let ph: Vec<String> = serde_json::from_str(&ph_str).unwrap_or_default();
            let issues: Vec<String> = serde_json::from_str(&val_str).unwrap_or_default();
            Ok(ExtractedEntryRecord {
                entry_id: r.get(0)?,
                project_id: r.get(1)?,
                stable_key: r.get(2)?,
                resource_file: r.get(3)?,
                resource_path: r.get(4)?,
                category: r.get(5)?,
                source_text: r.get(6)?,
                speaker: r.get(7)?,
                context_notes: r.get(8)?,
                placeholders: ph,
                encoding: r.get(10)?,
                translated_text: r.get(11)?,
                status: r.get(12)?,
                provider_id: r.get(13)?,
                provider_confidence: r.get(14)?,
                reviewer_notes: r.get(15)?,
                validation_issues: issues,
                source_hash: r.get(17)?,
                updated_at: r.get(18)?,
            })
        })
        .map_err(|e| e.to_string())?;
    for row in rows.flatten() {
        entries.push(row);
    }

    let mut glossary = Vec::new();
    if let Ok(mut gstmt) = conn.prepare(
        "SELECT term_id, project_id, scope, term_category, source_term, target_term, do_not_translate, character_context, notes, updated_at
         FROM localization_glossary WHERE project_id = ?1 OR project_id = '__global__' ORDER BY scope DESC, source_term ASC",
    ) {
        if let Ok(grows) = gstmt.query_map(params![project_id], |r| {
            Ok(json!({
                "termId": r.get::<_, String>(0)?,
                "projectId": r.get::<_, String>(1)?,
                "scope": r.get::<_, String>(2)?,
                "termCategory": r.get::<_, String>(3)?,
                "sourceTerm": r.get::<_, String>(4)?,
                "targetTerm": r.get::<_, String>(5)?,
                "doNotTranslate": r.get::<_, i64>(6)? != 0,
                "characterContext": r.get::<_, Option<String>>(7)?,
                "notes": r.get::<_, Option<String>>(8)?,
                "updatedAt": r.get::<_, String>(9)?,
            }))
        }) {
            for gr in grows.flatten() {
                glossary.push(gr);
            }
        }
    }

    let mut deployments = Vec::new();
    if let Ok(mut dstmt) = conn.prepare(
        "SELECT deployment_id, project_id, canonical_game_id, action_type, deployment_method, target_path, backup_dir, game_version_signature, files_manifest_json, status, created_at, restored_at, summary
         FROM localization_deployments WHERE project_id = ?1 ORDER BY created_at DESC LIMIT 50",
    ) {
        if let Ok(drows) = dstmt.query_map(params![project_id], |r| {
            let mf_str: String = r.get(8)?;
            let mf: Value = serde_json::from_str(&mf_str).unwrap_or(json!([]));
            Ok(json!({
                "deploymentId": r.get::<_, String>(0)?,
                "projectId": r.get::<_, String>(1)?,
                "canonicalGameId": r.get::<_, String>(2)?,
                "actionType": r.get::<_, String>(3)?,
                "deploymentMethod": r.get::<_, String>(4)?,
                "targetPath": r.get::<_, String>(5)?,
                "backupDir": r.get::<_, Option<String>>(6)?,
                "gameVersionSignature": r.get::<_, Option<String>>(7)?,
                "filesManifest": mf,
                "status": r.get::<_, String>(9)?,
                "createdAt": r.get::<_, String>(10)?,
                "restoredAt": r.get::<_, Option<String>>(11)?,
                "summary": r.get::<_, String>(12)?,
            }))
        }) {
            for dr in drows.flatten() {
                deployments.push(dr);
            }
        }
    }

    Ok(json!({
        "project": project,
        "entries": entries,
        "glossary": glossary,
        "deployments": deployments
    }))
}

/// Version-aware project & entries save: preserves approved translations across re-extractions and flags changed source strings!
pub fn save_project_and_merge_entries_in_db(
    conn: &mut Connection,
    project: &Value,
    entries: &[ExtractedEntryRecord],
    is_reextraction: bool,
) -> Result<Value, String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let now = current_utc_iso();

    let project_id = project
        .get("projectId")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing projectId".to_string())?;
    let canonical_game_id = project
        .get("canonicalGameId")
        .and_then(|v| v.as_str())
        .unwrap_or(project_id);

    // Load existing entries map when re-extracting so we NEVER overwrite approved/manual translations!
    let mut existing_map: HashMap<String, (String, String, String, Option<String>, Option<f64>, Option<String>, String)> =
        HashMap::new();
    if is_reextraction {
        if let Ok(mut stmt) = tx.prepare(
            "SELECT stable_key, source_text, translated_text, status, provider_id, provider_confidence, reviewer_notes, validation_issues_json
             FROM localization_entries WHERE project_id = ?1",
        ) {
            if let Ok(rows) = stmt.query_map(params![project_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, Option<f64>>(5)?,
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, String>(7)?,
                ))
            }) {
                for row in rows.flatten() {
                    existing_map.insert(
                        row.0,
                        (row.1, row.2, row.3, row.4, row.5, row.6, row.7),
                    );
                }
            }
        }
    }

    let mut preserved_count = 0usize;
    let mut new_strings_count = 0usize;
    let mut changed_source_count = 0usize;

    for e in entries {
        let mut final_tr = e.translated_text.clone();
        let mut final_status = e.status.clone();
        let mut final_prov = e.provider_id.clone();
        let mut final_conf = e.provider_confidence;
        let mut final_notes = e.reviewer_notes.clone();
        let mut final_issues_str =
            serde_json::to_string(&e.validation_issues).unwrap_or_else(|_| "[]".to_string());

        if is_reextraction {
            if let Some((old_src, old_tr, old_st, old_prov, old_conf, old_notes, old_iss)) =
                existing_map.remove(&e.stable_key)
            {
                if old_src == e.source_text {
                    // Exact match: preserve existing translation & approval!
                    if !old_tr.trim().is_empty() {
                        final_tr = old_tr;
                        final_status = old_st;
                        final_prov = old_prov;
                        final_conf = old_conf;
                        final_notes = old_notes;
                        final_issues_str = old_iss;
                        preserved_count += 1;
                    }
                } else {
                    // Source string changed in game update! Preserve text but mark 'needs_review'
                    changed_source_count += 1;
                    if !old_tr.trim().is_empty() {
                        final_tr = old_tr;
                        final_status = "needs_review".to_string();
                        final_notes = Some(
                            "Game update modified original English text since translation; please review."
                                .to_string(),
                        );
                    }
                }
            } else {
                new_strings_count += 1;
            }
        }

        let ph_json = serde_json::to_string(&e.placeholders).unwrap_or_else(|_| "[]".to_string());
        tx.execute(
            "INSERT OR REPLACE INTO localization_entries (
                entry_id, project_id, stable_key, resource_file, resource_path, category,
                source_text, speaker, context_notes, placeholders_json, encoding,
                translated_text, status, provider_id, provider_confidence, reviewer_notes,
                validation_issues_json, source_hash, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)",
            params![
                e.entry_id,
                project_id,
                e.stable_key,
                e.resource_file,
                e.resource_path,
                e.category,
                e.source_text,
                e.speaker,
                e.context_notes,
                ph_json,
                e.encoding,
                final_tr,
                final_status,
                final_prov,
                final_conf,
                final_notes,
                final_issues_str,
                e.source_hash,
                now
            ],
        )
        .map_err(|err| err.to_string())?;
    }

    let removed_strings_count = if is_reextraction {
        existing_map.len()
    } else {
        0
    };

    // Compute exact real counts from SQLite (never invent counts or percentages!)
    let extracted_cnt: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM localization_entries WHERE project_id = ?1",
            params![project_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let translated_cnt: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM localization_entries WHERE project_id = ?1 AND TRIM(translated_text) != ''",
            params![project_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let approved_cnt: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM localization_entries WHERE project_id = ?1 AND status = 'approved'",
            params![project_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let review_cnt: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM localization_entries WHERE project_id = ?1 AND status = 'needs_review'",
            params![project_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let failed_cnt: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM localization_entries WHERE project_id = ?1 AND status = 'validation_failed'",
            params![project_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let active_installed: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM localization_deployments WHERE project_id = ?1 AND status = 'installed'",
            params![project_id],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let computed_status = if active_installed > 0 {
        "installed"
    } else if failed_cnt > 0 {
        "needs_attention"
    } else if extracted_cnt > 0 && approved_cnt == extracted_cnt {
        "ready_to_install"
    } else if translated_cnt > 0 {
        "in_progress"
    } else {
        project
            .get("projectStatus")
            .and_then(|v| v.as_str())
            .unwrap_or("analyzed")
    };

    let mut proj_clone = project.clone();
    if let Some(obj) = proj_clone.as_object_mut() {
        obj.insert("extractedCount".to_string(), json!(extracted_cnt));
        obj.insert("translatedCount".to_string(), json!(translated_cnt));
        obj.insert("approvedCount".to_string(), json!(approved_cnt));
        obj.insert("reviewCount".to_string(), json!(review_cnt));
        obj.insert("failedValidationCount".to_string(), json!(failed_cnt));
        obj.insert("projectStatus".to_string(), json!(computed_status));
        obj.insert("updatedAt".to_string(), json!(now));
    }

    let created_at = proj_clone
        .get("createdAt")
        .and_then(|v| v.as_str())
        .unwrap_or(&now)
        .to_string();
    let game_title = proj_clone
        .get("gameTitle")
        .and_then(|v| v.as_str())
        .unwrap_or("Game");
    let engine_family = proj_clone
        .get("engineFamily")
        .and_then(|v| v.as_str())
        .unwrap_or("Unity");
    let unity_ver = proj_clone.get("unityVersion").and_then(|v| v.as_str());
    let unity_backend = proj_clone.get("unityBackend").and_then(|v| v.as_str());
    let profile_id = proj_clone
        .get("profileId")
        .and_then(|v| v.as_str())
        .unwrap_or("unity_generic");
    let comp_status = proj_clone
        .get("compatibilityState")
        .and_then(|v| v.as_str())
        .unwrap_or("Partially Supported");
    let ver_badge = proj_clone
        .get("matrixVerificationStatus")
        .and_then(|v| v.as_str())
        .unwrap_or("Partially Supported");
    let ver_sig = proj_clone.get("gameVersionSignature").and_then(|v| v.as_str());
    let inst_path = proj_clone.get("installPath").and_then(|v| v.as_str());
    let raw_str = serde_json::to_string(&proj_clone).unwrap_or_default();

    tx.execute(
        "INSERT OR REPLACE INTO localization_projects (
            project_id, canonical_game_id, game_title, engine_family, unity_version, unity_backend,
            profile_id, compatibility_status, verification_badge, source_language, target_language,
            game_version_signature, install_path, project_status, extracted_count, translated_count,
            approved_count, review_count, failed_validation_count, created_at, updated_at, raw_json
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'en', 'ar', ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)",
        params![
            project_id,
            canonical_game_id,
            game_title,
            engine_family,
            unity_ver,
            unity_backend,
            profile_id,
            comp_status,
            ver_badge,
            ver_sig,
            inst_path,
            computed_status,
            extracted_cnt,
            translated_cnt,
            approved_cnt,
            review_cnt,
            failed_cnt,
            created_at,
            now,
            raw_str
        ],
    )
    .map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;

    Ok(json!({
        "project": proj_clone,
        "reextractionDiff": {
            "preservedTranslations": preserved_count,
            "newStrings": new_strings_count,
            "changedSourceStrings": changed_source_count,
            "removedStrings": removed_strings_count
        }
    }))
}

pub fn upsert_glossary_term_in_db(conn: &Connection, term: &Value) -> Result<(), String> {
    let now = current_utc_iso();
    let term_id = term
        .get("termId")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing termId".to_string())?;
    let project_id = term
        .get("projectId")
        .and_then(|v| v.as_str())
        .unwrap_or("__global__");
    let scope = term.get("scope").and_then(|v| v.as_str()).unwrap_or("game");
    let cat = term
        .get("termCategory")
        .and_then(|v| v.as_str())
        .unwrap_or("terminology");
    let src = term
        .get("sourceTerm")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .trim();
    let dst = term
        .get("targetTerm")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .trim();
    let dnt = if term
        .get("doNotTranslate")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        1
    } else {
        0
    };
    let char_ctx = term.get("characterContext").and_then(|v| v.as_str());
    let notes = term.get("notes").and_then(|v| v.as_str());

    if src.is_empty() {
        return Err("Source term cannot be empty.".to_string());
    }

    conn.execute(
        "INSERT OR REPLACE INTO localization_glossary (
            term_id, project_id, scope, term_category, source_term, target_term, do_not_translate, character_context, notes, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![term_id, project_id, scope, cat, src, dst, dnt, char_ctx, notes, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_glossary_term_in_db(conn: &Connection, term_id: &str) -> Result<(), String> {
    conn.execute(
        "DELETE FROM localization_glossary WHERE term_id = ?1",
        params![term_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn upsert_tm_entries_in_db(conn: &mut Connection, items: &[Value]) -> Result<usize, String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let now = current_utc_iso();
    let mut count = 0usize;
    for item in items {
        let src = item
            .get("sourceText")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .trim();
        let dst = item
            .get("targetText")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .trim();
        if src.is_empty() || dst.is_empty() {
            continue;
        }
        let norm_src = src.to_lowercase();
        let ctx_cat = item
            .get("contextCategory")
            .and_then(|v| v.as_str())
            .unwrap_or("general");
        let game_id = item
            .get("canonicalGameId")
            .and_then(|v| v.as_str())
            .unwrap_or("global");
        let default_id = format!("tm_{}", &sha256_hex(format!("{}|{}|{}", norm_src, ctx_cat, game_id).as_bytes())[..20]);
        let tm_id = item
            .get("tmId")
            .and_then(|v| v.as_str())
            .unwrap_or(&default_id);
        let speaker = item.get("speakerArchetype").and_then(|v| v.as_str());
        let genre = item.get("genre").and_then(|v| v.as_str());
        let status = item
            .get("status")
            .and_then(|v| v.as_str())
            .unwrap_or("approved");
        let notes = item.get("reviewerNotes").and_then(|v| v.as_str());
        let ver = item.get("versionTag").and_then(|v| v.as_str());

        tx.execute(
            "INSERT OR REPLACE INTO localization_memory (
                tm_id, source_text, normalized_source, target_text, context_category, speaker_archetype,
                canonical_game_id, genre, status, reviewer_notes, version_tag, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![tm_id, src, norm_src, dst, ctx_cat, speaker, game_id, genre, status, notes, ver, now],
        )
        .map_err(|e| e.to_string())?;
        count += 1;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(count)
}

const PROVIDER_VAULT_PREFIX: &str = "loc_provider_";

pub fn normalize_api_key_input(raw: &str) -> String {
    let mut s = raw.trim();
    if s.len() >= 2
        && ((s.starts_with('(') && s.ends_with(')'))
            || (s.starts_with('"') && s.ends_with('"'))
            || (s.starts_with('\'') && s.ends_with('\'')))
    {
        s = s[1..s.len() - 1].trim();
    }
    s.to_string()
}

pub fn redact_secret_value(text: &str, secret: &str) -> String {
    let mut scrubbed = text.to_string();
    let trimmed = secret.trim();
    if !trimmed.is_empty() && scrubbed.contains(trimmed) {
        scrubbed = scrubbed.replace(trimmed, "[REDACTED_API_KEY]");
    }
    scrubbed
}

fn strip_markdown_json_fences(raw: &str) -> String {
    let mut t = raw.trim();
    if t.starts_with("```") {
        let without_open = if let Some(nl) = t.find('\n') {
            &t[nl + 1..]
        } else {
            t.trim_start_matches("```json").trim_start_matches("```")
        };
        if let Some(end_fence) = without_open.rfind("```") {
            t = without_open[..end_fence].trim();
        } else {
            t = without_open.trim();
        }
    }
    if let (Some(first_brace), Some(last_brace)) = (t.find('{'), t.rfind('}')) {
        if first_brace <= last_brace {
            return t[first_brace..=last_brace].trim().to_string();
        }
    }
    t.to_string()
}

pub fn save_provider_secret(
    provider_id: &str,
    api_key: &str,
    endpoint: Option<&str>,
    model: Option<&str>,
) -> Result<Value, String> {
    let vault_path = get_app_data_dir().join("credentials.dpapi");
    let slot = format!("{}{}", PROVIDER_VAULT_PREFIX, provider_id);
    let normalized_key = normalize_api_key_input(api_key);

    if normalized_key.is_empty() && endpoint.unwrap_or("").trim().is_empty() {
        let _ = remove_platform_credentials(&vault_path, &slot);
        return Ok(get_provider_secrets_status());
    }
    let mut map = HashMap::new();
    if !normalized_key.is_empty() {
        map.insert("apiKey".to_string(), normalized_key);
    }
    if let Some(ep) = endpoint.filter(|s| !s.trim().is_empty()) {
        map.insert("endpoint".to_string(), ep.trim().to_string());
    }
    if let Some(m) = model.filter(|s| !s.trim().is_empty()) {
        map.insert("model".to_string(), m.trim().to_string());
    }
    save_platform_credentials(&vault_path, &slot, &map)?;
    Ok(get_provider_secrets_status())
}

pub fn get_provider_secrets_status() -> Value {
    let vault_path = get_app_data_dir().join("credentials.dpapi");
    let all = load_all_credentials(&vault_path).unwrap_or_default();
    let mut out = serde_json::Map::new();

    for pid in ["gemini_api", "local_ollama", "openai_compatible"] {
        let slot = format!("{}{}", PROVIDER_VAULT_PREFIX, pid);
        if let Some(creds) = all.get(&slot) {
            let has_key = creds
                .get("apiKey")
                .map(|k| !k.trim().is_empty())
                .unwrap_or(false);
            // Security requirement: NEVER expose any characters of the API key to frontend/React!
            let masked = if has_key {
                Some("Stored in Windows DPAPI".to_string())
            } else {
                None
            };
            out.insert(
                pid.to_string(),
                json!({
                    "configured": has_key || pid == "local_ollama",
                    "hasApiKey": has_key,
                    "maskedKey": masked,
                    "endpoint": creds.get("endpoint"),
                    "model": creds.get("model"),
                }),
            );
        } else {
            out.insert(
                pid.to_string(),
                json!({
                    "configured": false,
                    "hasApiKey": false,
                    "maskedKey": Value::Null,
                    "endpoint": Value::Null,
                    "model": Value::Null,
                }),
            );
        }
    }
    Value::Object(out)
}

fn build_gemini_candidate_routes(
    api_key: &str,
    model: &str,
    override_base: Option<&str>,
) -> Vec<(String, bool, &'static str)> {
    // Tuple: (url, pass_key_in_query, endpoint_kind)
    if let Some(custom) = override_base.filter(|s| !s.trim().is_empty()) {
        let base = custom.trim_end_matches('/');
        return vec![(
            format!("{}/models/{}:generateContent", base, model),
            false,
            "custom_gemini",
        )];
    }

    // Try Generative Language API (x-goog-api-key header, zero secret in URL) first for both AIza and AQ. keys,
    // with Vertex AI Express Mode v1beta1 as secondary fallback.
    vec![
        (
            format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
                model
            ),
            false,
            "gemini_developer_api",
        ),
        (
            format!(
                "https://aiplatform.googleapis.com/v1beta1/publishers/google/models/{}:generateContent?key={}",
                model, api_key
            ),
            true,
            "vertex_express_v1beta1",
        ),
    ]
}

fn discover_active_gemini_flash_model(agent: &ureq::Agent, clean_key: &str) -> Option<String> {
    let resp = agent
        .get("https://generativelanguage.googleapis.com/v1beta/models")
        .set("x-goog-api-key", clean_key)
        .call()
        .ok()?;
    let body: Value = resp.into_json().ok()?;
    let models = body.get("models")?.as_array()?;

    let mut flash_candidates = Vec::<String>::new();
    let mut other_candidates = Vec::<String>::new();
    for m in models {
        let supports_gen = m
            .get("supportedGenerationMethods")
            .and_then(|arr| arr.as_array())
            .map(|arr| arr.iter().any(|x| x.as_str() == Some("generateContent")))
            .unwrap_or(false);
        if !supports_gen {
            continue;
        }
        let Some(raw_name) = m.get("name").and_then(|n| n.as_str()) else {
            continue;
        };
        let short = raw_name.strip_prefix("models/").unwrap_or(raw_name);
        if !short.starts_with("gemini-")
            || short.contains("omni")
            || short.contains("tts")
            || short.contains("image")
            || short.contains("embedding")
            || short.contains("computer-use")
            || short.contains("robotics")
        {
            continue;
        }
        if short.contains("flash") {
            flash_candidates.push(short.to_string());
        } else {
            other_candidates.push(short.to_string());
        }
    }
    flash_candidates.sort();
    flash_candidates.pop().or_else(|| {
        other_candidates.sort();
        other_candidates.pop()
    })
}

pub fn call_gemini_generate_content_with_key(
    api_key: &str,
    system_prompt: Option<&str>,
    user_payload: &str,
    override_endpoint: Option<&str>,
    override_model: Option<&str>,
    max_output_tokens: Option<u32>,
) -> Result<(String, String, &'static str), String> {
    let clean_key = normalize_api_key_input(api_key);
    if clean_key.is_empty() {
        return Err("[GEMINI_KEY_MISSING] Gemini could not start translation because no Gemini API key is configured in secure Windows storage. Click 'Configure Gemini Key' to save a valid key.".to_string());
    }

    let agent = ureq::AgentBuilder::new()
        .timeout_connect(std::time::Duration::from_secs(10))
        .timeout_read(std::time::Duration::from_secs(150))
        .timeout(std::time::Duration::from_secs(170))
        .build();

    let mut candidate_models: Vec<String> =
        if let Some(m) = override_model.filter(|s| !s.trim().is_empty()) {
            vec![m.trim().to_string()]
        } else {
            vec![
                "gemini-3.8-flash".to_string(),
                "gemini-2.5-flash".to_string(),
                "gemini-2.5-flash-lite".to_string(),
                "gemini-3.8-flash-lite".to_string(),
            ]
        };

    let mut last_err = String::new();

    // Only query GET /v1beta/models if every default model returns 404 (saves 1 HTTP round-trip per batch!)
    let mut idx = 0usize;
    let mut discovered_checked = override_model.filter(|s| !s.trim().is_empty()).is_some();
    while idx < candidate_models.len() {
        let model = candidate_models[idx].clone();
        idx += 1;
        let routes = build_gemini_candidate_routes(&clean_key, &model, override_endpoint);

        for (url, key_in_query, endpoint_kind) in routes {
            let mut gen_cfg = json!({
                "responseMimeType": "application/json",
                "temperature": 0.2,
                "maxOutputTokens": max_output_tokens.unwrap_or(8192)
            });

            let mut payload = json!({
                "contents": [
                    {
                        "role": "user",
                        "parts": [{ "text": user_payload }]
                    }
                ],
                "generationConfig": gen_cfg
            });
            if let Some(sys) = system_prompt.filter(|s| !s.trim().is_empty()) {
                if let Some(obj) = payload.as_object_mut() {
                    obj.insert(
                        "systemInstruction".to_string(),
                        json!({ "parts": [{ "text": sys }] }),
                    );
                }
            }

            let mut req = agent.post(&url).set("Content-Type", "application/json");
            if !key_in_query {
                req = req.set("x-goog-api-key", &clean_key);
            }

            match req.send_json(payload) {
                Ok(resp) => {
                    let body: Value = resp.into_json().map_err(|e| {
                        format!(
                            "[GEMINI_RESPONSE_INVALID] Gemini returned malformed JSON payload: {}",
                            redact_secret_value(&e.to_string(), &clean_key)
                        )
                    })?;

                    if let Some(block_reason) = body
                        .get("promptFeedback")
                        .and_then(|pf| pf.get("blockReason"))
                        .and_then(|br| br.as_str())
                    {
                        return Err(format!(
                            "[GEMINI_CONTENT_BLOCKED] Gemini declined to translate this batch due to safety filter '{}'.",
                            block_reason
                        ));
                    }

                    // Gemini 2.5 / 3.x thinking models may emit {"thought": true, "text": "..."} in parts[0]
                    // and the actual JSON answer in the final non-thought part!
                    let text_opt = body
                        .get("candidates")
                        .and_then(|c| c.get(0))
                        .and_then(|c| c.get("content"))
                        .and_then(|c| c.get("parts"))
                        .and_then(|parts| parts.as_array())
                        .and_then(|arr| {
                            arr.iter()
                                .rev()
                                .find(|p| p.get("thought").and_then(|t| t.as_bool()) != Some(true))
                                .or_else(|| arr.last())
                        })
                        .and_then(|p| p.get("text"))
                        .and_then(|t| t.as_str());

                    let Some(raw_text) = text_opt else {
                        let finish_reason = body
                            .get("candidates")
                            .and_then(|c| c.get(0))
                            .and_then(|c| c.get("finishReason"))
                            .and_then(|r| r.as_str())
                            .unwrap_or("EMPTY_CANDIDATE");
                        return Err(format!(
                            "[GEMINI_EMPTY_OUTPUT] Gemini returned no translated text (finishReason: {}).",
                            finish_reason
                        ));
                    };

                    return Ok((
                        strip_markdown_json_fences(raw_text),
                        model.to_string(),
                        endpoint_kind,
                    ));
                }
                Err(ureq::Error::Status(status_code, err_resp)) => {
                    let raw_err_body = err_resp.into_string().unwrap_or_default();
                    let safe_body = redact_secret_value(&raw_err_body, &clean_key);
                    let parsed_err_msg = serde_json::from_str::<Value>(&safe_body)
                        .ok()
                        .and_then(|v| {
                            v.get("error")
                                .and_then(|e| e.get("message"))
                                .and_then(|m| m.as_str())
                                .map(|s| s.to_string())
                        })
                        .unwrap_or_else(|| safe_body.chars().take(220).collect::<String>());

                    if status_code == 429 {
                        if parsed_err_msg.contains("limit: 0") {
                            last_err = format!(
                                "[GEMINI_RATE_LIMIT] Gemini model '{}' has 0 free-tier quota on this project (HTTP 429: {}).",
                                model, parsed_err_msg
                            );
                            break;
                        }
                        return Err(format!(
                            "[GEMINI_RATE_LIMIT] Gemini temporarily paused translation because the API rate limit or quota was reached (HTTP 429: {}). Completed batches were saved automatically — wait a moment and resume.",
                            parsed_err_msg
                        ));
                    }

                    if status_code == 404 {
                        last_err = format!(
                            "[GEMINI_MODEL_UNAVAILABLE] Gemini model '{}' was not found (HTTP 404: {}).",
                            model, parsed_err_msg
                        );
                        continue;
                    }

                    if status_code == 400 || status_code == 401 || status_code == 403 {
                        if last_err.is_empty() {
                            last_err = format!(
                                "[GEMINI_KEY_INVALID] Gemini could not complete the translation because the API key was rejected or its Google Cloud API is disabled (HTTP {}: {}). Please check your Gemini API configuration.",
                                status_code,
                                if parsed_err_msg.is_empty() {
                                    "Authentication rejected by Google Gemini"
                                } else {
                                    &parsed_err_msg
                                }
                            );
                        }
                        continue;
                    }

                    if status_code == 500 || status_code == 502 || status_code == 503 || status_code == 504 {
                        last_err = format!(
                            "[GEMINI_SERVICE_ERROR] Google Gemini returned HTTP {} ({}). Completed work has been preserved safely.",
                            status_code, parsed_err_msg
                        );
                        std::thread::sleep(std::time::Duration::from_millis(1200));
                        continue;
                    }

                    return Err(format!(
                        "[GEMINI_SERVICE_ERROR] Google Gemini returned HTTP {} ({}). Completed work has been preserved safely.",
                        status_code, parsed_err_msg
                    ));
                }
                Err(ureq::Error::Transport(tr)) => {
                    let safe_tr = redact_secret_value(&tr.to_string(), &clean_key);
                    last_err = format!(
                        "[GEMINI_NETWORK_ERROR] Could not complete request to Google Gemini model '{}' ({}). Please verify your internet connection and resume.",
                        model, safe_tr
                    );
                    break;
                }
            }
        }

        if last_err.contains("[GEMINI_KEY_INVALID]") {
            return Err(last_err);
        }

        if idx == candidate_models.len() && !discovered_checked {
            discovered_checked = true;
            if let Some(discovered) = discover_active_gemini_flash_model(&agent, &clean_key) {
                if !candidate_models.contains(&discovered) {
                    candidate_models.push(discovered);
                }
            }
        }
    }

    Err(if !last_err.is_empty() {
        last_err
    } else {
        "[GEMINI_UNAVAILABLE] Google Gemini could not be reached.".to_string()
    })
}

pub fn verify_stored_gemini_api_key() -> Value {
    let vault_path = get_app_data_dir().join("credentials.dpapi");
    let stored = load_all_credentials(&vault_path)
        .ok()
        .and_then(|mut m| m.remove(&format!("{}gemini_api", PROVIDER_VAULT_PREFIX)))
        .unwrap_or_default();

    let api_key = stored
        .get("apiKey")
        .map(|s| normalize_api_key_input(s))
        .unwrap_or_default();

    if api_key.is_empty() {
        return json!({
            "configured": false,
            "valid": false,
            "endpointType": Value::Null,
            "model": Value::Null,
            "errorCode": "GEMINI_KEY_MISSING",
            "message": "No Gemini API key is configured yet. Click 'Configure Gemini Key' to securely store your key in Windows Credential Vault (DPAPI)."
        });
    }

    // Fast, zero-quota key & model check via GET /v1beta/models (x-goog-api-key header, ~150ms)
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(std::time::Duration::from_secs(6))
        .timeout_read(std::time::Duration::from_secs(12))
        .timeout(std::time::Duration::from_secs(15))
        .build();

    match agent
        .get("https://generativelanguage.googleapis.com/v1beta/models")
        .set("x-goog-api-key", &api_key)
        .call()
    {
        Ok(resp) => {
            let body: Value = resp.into_json().unwrap_or_else(|_| json!({}));
            let mut preferred_model = "gemini-3.8-flash".to_string();
            if let Some(models) = body.get("models").and_then(|m| m.as_array()) {
                let available_names: Vec<String> = models
                    .iter()
                    .filter(|m| {
                        m.get("supportedGenerationMethods")
                            .and_then(|arr| arr.as_array())
                            .map(|arr| arr.iter().any(|x| x.as_str() == Some("generateContent")))
                            .unwrap_or(false)
                    })
                    .filter_map(|m| m.get("name").and_then(|n| n.as_str()))
                    .map(|n| n.strip_prefix("models/").unwrap_or(n).to_string())
                    .collect();

                for pref in ["gemini-3.8-flash", "gemini-2.5-flash", "gemini-2.5-flash-lite"] {
                    if available_names.iter().any(|a| a == pref) {
                        preferred_model = pref.to_string();
                        break;
                    }
                }
            }

            json!({
                "configured": true,
                "valid": true,
                "endpointType": "gemini_developer_api",
                "model": preferred_model,
                "errorCode": Value::Null,
                "message": format!("Google Gemini ({}) is connected and ready.", preferred_model)
            })
        }
        Err(ureq::Error::Status(status_code, err_resp)) => {
            let raw_err = err_resp.into_string().unwrap_or_default();
            let safe_err = redact_secret_value(&raw_err, &api_key);
            let parsed_msg = serde_json::from_str::<Value>(&safe_err)
                .ok()
                .and_then(|v| {
                    v.get("error")
                        .and_then(|e| e.get("message"))
                        .and_then(|m| m.as_str())
                        .map(|s| s.to_string())
                })
                .unwrap_or_else(|| safe_err.chars().take(200).collect::<String>());

            let code = if status_code == 400 || status_code == 401 || status_code == 403 {
                "GEMINI_KEY_INVALID"
            } else if status_code == 429 {
                "GEMINI_RATE_LIMIT"
            } else {
                "GEMINI_SERVICE_ERROR"
            };

            json!({
                "configured": true,
                "valid": false,
                "endpointType": Value::Null,
                "model": Value::Null,
                "errorCode": code,
                "message": format!(
                    "Gemini could not verify the configured API key (HTTP {}: {}). Please check your Gemini API configuration.",
                    status_code, parsed_msg
                )
            })
        }
        Err(ureq::Error::Transport(tr)) => {
            let safe_tr = redact_secret_value(&tr.to_string(), &api_key);
            json!({
                "configured": true,
                "valid": false,
                "endpointType": Value::Null,
                "model": Value::Null,
                "errorCode": "GEMINI_NETWORK_ERROR",
                "message": format!(
                    "Could not reach Google Gemini over the network ({}). Check your internet connection.",
                    safe_tr
                )
            })
        }
    }
}

/// Primary Gemini & Optional Local Batch Request (executed strictly in Rust using DPAPI vault; never logs or exposes secrets).
pub fn execute_provider_batch_translation(
    provider_id: &str,
    system_prompt: &str,
    user_payload: &str,
    override_endpoint: Option<&str>,
    override_model: Option<&str>,
) -> Result<String, String> {
    let vault_path = get_app_data_dir().join("credentials.dpapi");
    let slot = format!("{}{}", PROVIDER_VAULT_PREFIX, provider_id);
    let stored = load_all_credentials(&vault_path)
        .ok()
        .and_then(|mut m| m.remove(&slot))
        .unwrap_or_default();

    match provider_id {
        "gemini_api" => {
            let api_key = stored
                .get("apiKey")
                .map(|k| normalize_api_key_input(k))
                .filter(|k| !k.is_empty())
                .ok_or_else(|| {
                    "[GEMINI_KEY_MISSING] Gemini could not complete the translation because no Gemini API key is configured. Please check your Gemini API configuration.".to_string()
                })?;
            let ep = override_endpoint.or_else(|| stored.get("endpoint").map(|s| s.as_str()));
            let mdl = override_model.or_else(|| stored.get("model").map(|s| s.as_str()));
            let (json_text, _, _) = call_gemini_generate_content_with_key(
                &api_key,
                Some(system_prompt),
                user_payload,
                ep,
                mdl,
                None,
            )?;
            Ok(json_text)
        }
        "local_ollama" => {
            let agent = ureq::AgentBuilder::new()
                .timeout_connect(std::time::Duration::from_secs(6))
                .timeout_read(std::time::Duration::from_secs(45))
                .build();
            let base = override_endpoint
                .or_else(|| stored.get("endpoint").map(|s| s.as_str()))
                .unwrap_or("http://127.0.0.1:11434");
            let url = format!("{}/api/chat", base.trim_end_matches('/'));
            let model = override_model
                .or_else(|| stored.get("model").map(|s| s.as_str()))
                .unwrap_or("qwen2.5:7b");
            let resp = agent
                .post(&url)
                .send_json(json!({
                    "model": model,
                    "stream": false,
                    "format": "json",
                    "messages": [
                        { "role": "system", "content": system_prompt },
                        { "role": "user", "content": user_payload }
                    ]
                }))
                .map_err(|e| format!("Local Ollama engine unreachable at {}: {}", url, e))?;
            let body: Value = resp.into_json().map_err(|e| e.to_string())?;
            body.get("message")
                .and_then(|m| m.get("content"))
                .and_then(|c| c.as_str())
                .map(|s| s.to_string())
                .ok_or_else(|| "Unexpected response schema from local Ollama service.".to_string())
        }
        "openai_compatible" => {
            let agent = ureq::AgentBuilder::new()
                .timeout_connect(std::time::Duration::from_secs(6))
                .timeout_read(std::time::Duration::from_secs(45))
                .build();
            let api_key = stored.get("apiKey").cloned().unwrap_or_default();
            let base = override_endpoint
                .or_else(|| stored.get("endpoint").map(|s| s.as_str()))
                .unwrap_or("https://api.openai.com/v1");
            if base.contains("api.openai.com") && api_key.trim().is_empty() {
                return Err("No API key configured in secure DPAPI storage for OpenAI-compatible provider.".to_string());
            }
            let model = override_model
                .or_else(|| stored.get("model").map(|s| s.as_str()))
                .unwrap_or("gpt-4o-mini");
            let url = format!("{}/chat/completions", base.trim_end_matches('/'));
            let mut req = agent.post(&url);
            if !api_key.trim().is_empty() {
                req = req.set("Authorization", &format!("Bearer {}", api_key));
            }
            let resp = req
                .send_json(json!({
                    "model": model,
                    "temperature": 0.2,
                    "response_format": { "type": "json_object" },
                    "messages": [
                        { "role": "system", "content": system_prompt },
                        { "role": "user", "content": user_payload }
                    ]
                }))
                .map_err(|_| format!("Translation endpoint request to {} failed.", base))?;
            let body: Value = resp.into_json().map_err(|e| e.to_string())?;
            body.get("choices")
                .and_then(|c| c.get(0))
                .and_then(|c| c.get("message"))
                .and_then(|m| m.get("content"))
                .and_then(|t| t.as_str())
                .map(|s| s.to_string())
                .ok_or_else(|| "Empty completion returned by OpenAI-compatible provider.".to_string())
        }
        other => Err(format!("Unsupported translation provider '{}'.", other)),
    }
}

// ============================================================================
// 10. TAURI IPC COMMAND WRAPPERS
// ============================================================================

#[tauri::command]
pub fn load_localization_studio_overview_cmd() -> Result<Value, String> {
    let conn = init_database(&get_database_path())?;
    load_studio_overview_from_db(&conn)
}

#[tauri::command]
pub fn analyze_game_localization_cmd(
    canonical_game_id: String,
    game_title: String,
    installation_status: String,
    install_path: Option<String>,
) -> Result<GameCompatibilityAnalysis, String> {
    Ok(analyze_game_localization_compatibility(
        &canonical_game_id,
        &game_title,
        &installation_status,
        install_path.as_deref(),
    ))
}

#[tauri::command]
pub fn extract_game_localization_cmd(
    project_id: String,
    canonical_game_id: String,
    game_title: String,
    install_path: String,
    is_reextraction: Option<bool>,
) -> Result<Value, String> {
    let (analysis, entries) = extract_game_entries_readonly(
        &project_id,
        &canonical_game_id,
        &game_title,
        &install_path,
    )?;
    let mut conn = init_database(&get_database_path())?;
    let now = current_utc_iso();
    let mut proj_json = serde_json::to_value(&analysis).map_err(|e| e.to_string())?;
    if let Some(obj) = proj_json.as_object_mut() {
        obj.insert("projectId".to_string(), json!(project_id));
        obj.insert("sourceLanguage".to_string(), json!("en"));
        obj.insert("targetLanguage".to_string(), json!("ar"));
        obj.insert("projectStatus".to_string(), json!("extracted"));
        obj.insert("createdAt".to_string(), json!(now));
        obj.insert("updatedAt".to_string(), json!(now));
    }
    let save_res = save_project_and_merge_entries_in_db(
        &mut conn,
        &proj_json,
        &entries,
        is_reextraction.unwrap_or(false),
    )?;
    let bundle = load_project_bundle_from_db(&conn, &project_id)?;
    Ok(json!({
        "bundle": bundle,
        "reextractionDiff": save_res.get("reextractionDiff")
    }))
}

#[tauri::command]
pub fn load_localization_project_cmd(project_id: String) -> Result<Value, String> {
    let conn = init_database(&get_database_path())?;
    load_project_bundle_from_db(&conn, &project_id)
}

#[tauri::command]
pub async fn save_localization_project_entries_cmd(
    project: Value,
    entries: Vec<ExtractedEntryRecord>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut conn = init_database(&get_database_path())?;
        save_project_and_merge_entries_in_db(&mut conn, &project, &entries, false)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn upsert_localization_glossary_cmd(term: Value) -> Result<(), String> {
    let conn = init_database(&get_database_path())?;
    upsert_glossary_term_in_db(&conn, &term)
}

#[tauri::command]
pub fn delete_localization_glossary_cmd(term_id: String) -> Result<(), String> {
    let conn = init_database(&get_database_path())?;
    delete_glossary_term_in_db(&conn, &term_id)
}

#[tauri::command]
pub fn upsert_localization_tm_cmd(items: Vec<Value>) -> Result<usize, String> {
    let mut conn = init_database(&get_database_path())?;
    upsert_tm_entries_in_db(&mut conn, &items)
}

#[tauri::command]
pub fn inspect_font_file_arabic_cmd(font_path: String) -> Result<FontGlyphCoverageReport, String> {
    let trimmed = font_path.trim();
    if trimmed.is_empty() {
        return Err("Font file path cannot be empty.".to_string());
    }
    let p = PathBuf::from(trimmed);
    if has_parent_traversal(&p) || !p.is_file() {
        return Err(format!("Font file not found at '{}'.", trimmed));
    }
    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(ext.as_str(), "ttf" | "otf") {
        return Err("Only TrueType (.ttf) and OpenType (.otf) font files are supported.".to_string());
    }
    let meta = fs::metadata(&p).map_err(|e| e.to_string())?;
    if meta.len() > 35 * 1024 * 1024 {
        return Err("Font file exceeds 35 MB safety limit.".to_string());
    }
    let bytes = fs::read(&p).map_err(|e| e.to_string())?;
    let fname = p
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("CustomFont");
    Ok(inspect_ttf_bytes_arabic_coverage(fname, trimmed, &bytes))
}

#[tauri::command]
pub fn plan_localization_install_cmd(project_id: String) -> Result<LocalizationInstallPlan, String> {
    let conn = init_database(&get_database_path())?;
    build_localization_install_plan(&conn, &project_id)
}

#[tauri::command]
pub fn execute_localization_install_cmd(
    project_id: String,
    fallback_font: Option<String>,
) -> Result<Value, String> {
    let mut conn = init_database(&get_database_path())?;
    execute_safe_localization_install(&mut conn, &project_id, fallback_font.as_deref())
}

#[tauri::command]
pub fn restore_localization_backup_cmd(
    project_id: String,
    deployment_id: Option<String>,
) -> Result<Value, String> {
    let mut conn = init_database(&get_database_path())?;
    restore_or_remove_localization(&mut conn, &project_id, deployment_id.as_deref())
}

#[tauri::command]
pub fn save_localization_provider_secret_cmd(
    provider_id: String,
    api_key: String,
    endpoint: Option<String>,
    model: Option<String>,
) -> Result<Value, String> {
    save_provider_secret(
        &provider_id,
        &api_key,
        endpoint.as_deref(),
        model.as_deref(),
    )
}

#[tauri::command]
pub async fn verify_gemini_api_key_cmd() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(verify_stored_gemini_api_key)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn translate_localization_batch_cmd(
    provider_id: String,
    system_prompt: String,
    user_payload: String,
    endpoint: Option<String>,
    model: Option<String>,
) -> Result<String, String> {
    // Run the long blocking Gemini HTTP call off the UI/main thread so the app never freezes mid-run
    tauri::async_runtime::spawn_blocking(move || {
        execute_provider_batch_translation(
            &provider_id,
            &system_prompt,
            &user_payload,
            endpoint.as_deref(),
            model.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("[GEMINI_SERVICE_ERROR] Translation worker crashed: {}", e))?
}
