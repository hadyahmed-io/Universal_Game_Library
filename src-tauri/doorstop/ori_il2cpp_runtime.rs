#![allow(non_snake_case, non_camel_case_types, dead_code)]

use std::collections::HashMap;
use std::ffi::{c_void, CString};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::ptr;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

// ============================================================================
// 1. PUBLIC DATA STRUCTURES & TESTABLE SDF / RTL HELPERS
// ============================================================================

#[derive(Debug, Clone)]
pub struct ArabicGlyphMetric {
    pub id: u32,
    pub u_min: f32,
    pub u_max: f32,
    pub v_min: f32,
    pub v_max: f32,
    pub x_offset: f32,
    pub y_offset: f32,
    pub width: f32,
    pub height: f32,
    pub advance: f32,
}

const ATLAS_DIM: usize = 2048;
const CANDARA_LINE_HEIGHT_PX: f32 = 135.0;
const CANDARA_FALLBACK_RESS_OFFSET: u64 = 0x19eb3760;
const SDF_BAND_TOP_MAX: usize = 888;
const RASTER_DIB_DIM: usize = 320;
const DRAW_ORIGIN_2X: i32 = 80;
const SDF_PAD_1X: usize = 4;
const SDF_PAD_2X: i32 = (SDF_PAD_1X * 2) as i32;
const SDF_SLOPE_PER_1X_PX: f32 = 56.0;

// ============================================================================
// 2. WIN32 KERNEL32 & GDI32 FFI (ZERO EXTERNAL CRATES FOR STANDALONE CDYLIB)
// ============================================================================

const MEM_COMMIT: u32 = 0x1000;
const MEM_RESERVE: u32 = 0x2000;
const PAGE_EXECUTE_READWRITE: u32 = 0x40;
const DIB_RGB_COLORS: u32 = 0;
const BI_RGB: u32 = 0;
const TRANSPARENT_BK: i32 = 1;
const DEFAULT_CHARSET: u32 = 1;
const OUT_TT_PRECIS: u32 = 4;
const CLIP_DEFAULT_PRECIS: u32 = 0;
const ANTIALIASED_QUALITY: u32 = 4;
const FF_DONTCARE: u32 = 0;
const TA_LEFT_TOP: u32 = 0;

#[repr(C)]
struct BitmapInfoHeader {
    biSize: u32,
    biWidth: i32,
    biHeight: i32,
    biPlanes: u16,
    biBitCount: u16,
    biCompression: u32,
    biSizeImage: u32,
    biXPelsPerMeter: i32,
    biYPelsPerMeter: i32,
    biClrUsed: u32,
    biClrImportant: u32,
}

#[repr(C)]
struct RgbQuad {
    rgbBlue: u8,
    rgbGreen: u8,
    rgbRed: u8,
    rgbReserved: u8,
}

#[repr(C)]
struct BitmapInfo {
    bmiHeader: BitmapInfoHeader,
    bmiColors: [RgbQuad; 1],
}

#[repr(C)]
#[derive(Default)]
struct AbcWidth {
    abcA: i32,
    abcB: u32,
    abcC: i32,
}

#[repr(C)]
#[derive(Default)]
struct TextMetricW {
    tmHeight: i32,
    tmAscent: i32,
    tmDescent: i32,
    tmInternalLeading: i32,
    tmExternalLeading: i32,
    tmAveCharWidth: i32,
    tmMaxCharWidth: i32,
    tmWeight: i32,
    tmOverhang: i32,
    tmDigitizedAspectX: i32,
    tmDigitizedAspectY: i32,
    tmFirstChar: u16,
    tmLastChar: u16,
    tmDefaultChar: u16,
    tmBreakChar: u16,
    tmItalic: u8,
    tmUnderlined: u8,
    tmStruckOut: u8,
    tmPitchAndFamily: u8,
    tmCharSet: u8,
}

#[link(name = "kernel32")]
extern "system" {
    fn GetCurrentProcess() -> *mut c_void;
    fn GetCurrentThreadId() -> u32;
    fn GetModuleHandleW(lpModuleName: *const u16) -> *mut c_void;
    fn GetProcAddress(hModule: *mut c_void, lpProcName: *const u8) -> *const c_void;
    fn VirtualAlloc(
        lpAddress: *mut c_void,
        dwSize: usize,
        flAllocationType: u32,
        flProtect: u32,
    ) -> *mut c_void;
    fn VirtualProtect(
        lpAddress: *mut c_void,
        dwSize: usize,
        flNewProtect: u32,
        lpflOldProtect: *mut u32,
    ) -> i32;
    fn FlushInstructionCache(
        hProcess: *mut c_void,
        lpBaseAddress: *const c_void,
        dwSize: usize,
    ) -> i32;
    fn GetTickCount64() -> u64;
}

#[link(name = "gdi32")]
extern "system" {
    fn CreateCompatibleDC(hdc: *mut c_void) -> *mut c_void;
    fn DeleteDC(hdc: *mut c_void) -> i32;
    fn SelectObject(hdc: *mut c_void, h: *mut c_void) -> *mut c_void;
    fn DeleteObject(ho: *mut c_void) -> i32;
    fn CreateDIBSection(
        hdc: *mut c_void,
        lpbmi: *const BitmapInfo,
        usage: u32,
        ppvBits: *mut *mut c_void,
        hSection: *mut c_void,
        offset: u32,
    ) -> *mut c_void;
    fn CreateFontW(
        cHeight: i32,
        cWidth: i32,
        cEscapement: i32,
        cOrientation: i32,
        cWeight: i32,
        bItalic: u32,
        bUnderline: u32,
        bStrikeOut: u32,
        iCharSet: u32,
        iOutPrecision: u32,
        iClipPrecision: u32,
        iQuality: u32,
        iPitchAndFamily: u32,
        pszFaceName: *const u16,
    ) -> *mut c_void;
    fn SetBkMode(hdc: *mut c_void, mode: i32) -> i32;
    fn SetTextColor(hdc: *mut c_void, color: u32) -> u32;
    fn SetTextAlign(hdc: *mut c_void, align: u32) -> u32;
    fn ExtTextOutW(
        hdc: *mut c_void,
        x: i32,
        y: i32,
        options: u32,
        lprect: *const c_void,
        lpString: *const u16,
        c: u32,
        lpDx: *const i32,
    ) -> i32;
    fn GetTextMetricsW(hdc: *mut c_void, lptm: *mut TextMetricW) -> i32;
    fn GetCharABCWidthsW(hdc: *mut c_void, wFirst: u32, wLast: u32, lpABC: *mut AbcWidth) -> i32;
    fn GdiFlush() -> i32;
}

// ============================================================================
// 3. ARABIC GLYPH LIST & GDI32 -> CANDARA 2048x2048 ALPHA8 SDF ATLAS BUILDER
// ============================================================================

fn collect_arabic_codepoints() -> Vec<u32> {
    let mut cps = Vec::new();
    cps.extend_from_slice(&[0x060C, 0x061B, 0x061F]);
    for c in 0x0621u32..=0x064A {
        cps.push(c);
    }
    for c in 0x0660u32..=0x0669 {
        cps.push(c);
    }
    cps.extend_from_slice(&[0x0671, 0x067E, 0x0686, 0x0698, 0x06A4, 0x06AF, 0x06CC]);
    for c in 0xFE70u32..=0xFEFC {
        cps.push(c);
    }
    cps
}

#[inline]
fn read_u32_be_local(buf: &[u8], off: usize) -> Option<u32> {
    let b: [u8; 4] = buf.get(off..off + 4)?.try_into().ok()?;
    Some(u32::from_be_bytes(b))
}

#[inline]
fn read_i32_le_local(buf: &[u8], off: usize) -> Option<i32> {
    let b: [u8; 4] = buf.get(off..off + 4)?.try_into().ok()?;
    Some(i32::from_le_bytes(b))
}

#[inline]
fn read_u32_le_local(buf: &[u8], off: usize) -> Option<u32> {
    let b: [u8; 4] = buf.get(off..off + 4)?.try_into().ok()?;
    Some(u32::from_le_bytes(b))
}

#[inline]
fn read_i64_le_local(buf: &[u8], off: usize) -> Option<i64> {
    let b: [u8; 8] = buf.get(off..off + 8)?.try_into().ok()?;
    Some(i64::from_le_bytes(b))
}

#[inline]
fn read_u64_le_local(buf: &[u8], off: usize) -> Option<u64> {
    let b: [u8; 8] = buf.get(off..off + 8)?.try_into().ok()?;
    Some(u64::from_le_bytes(b))
}

fn find_candara_distance_map_stream_offset(resources_path: &Path) -> Option<u64> {
    let mut f = fs::File::open(resources_path).ok()?;
    let mut header = [0u8; 64];
    if f.read_exact(&mut header).is_err() {
        return None;
    }
    let meta_sz = read_u32_be_local(&header, 0)? as usize;
    let ver = read_u32_be_local(&header, 8)?;
    let data_off = if ver >= 22 {
        let b: [u8; 8] = header.get(24..32)?.try_into().ok()?;
        u64::from_be_bytes(b)
    } else {
        read_u32_be_local(&header, 12)? as u64
    };
    let meta_off = if ver >= 22 { 48u64 } else { 20u64 };
    if !(14..=25).contains(&ver) || meta_sz == 0 || meta_sz > 64 * 1024 * 1024 {
        return None;
    }
    f.seek(SeekFrom::Start(meta_off)).ok()?;
    let mut meta = vec![0u8; meta_sz];
    f.read_exact(&mut meta).ok()?;

    let nul = meta.iter().position(|&b| b == 0)?;
    let mut pos = nul + 1 + 4;
    if pos + 5 > meta.len() {
        return None;
    }
    let has_tt = meta[pos] != 0;
    pos += 1;
    let type_count = read_i32_le_local(&meta, pos)?.max(0) as usize;
    pos += 4;
    let mut type_classes = Vec::with_capacity(type_count);
    for _ in 0..type_count {
        let cid = read_i32_le_local(&meta, pos)?;
        pos += 4;
        if ver >= 16 {
            pos += 1;
        }
        if ver >= 17 {
            pos += 2;
        }
        if ver >= 13 {
            if (ver < 16 && cid < 0) || (ver >= 16 && cid == 114) {
                pos += 16;
            }
            pos += 16;
        }
        if has_tt {
            let nc = read_i32_le_local(&meta, pos)?.max(0) as usize;
            let sb = read_i32_le_local(&meta, pos + 4)?.max(0) as usize;
            pos += 8 + nc * if ver >= 19 { 32 } else { 24 } + sb;
            if ver >= 21 {
                let dc = read_i32_le_local(&meta, pos)?.max(0) as usize;
                pos += 4 + dc * 4;
            }
        }
        type_classes.push(cid);
    }

    let obj_count = read_i32_le_local(&meta, pos)?.max(0) as usize;
    pos += 4;
    let needle_tex = b"candara_0 distance map";
    let needle_ress = b"resources.assets.resS";

    for _ in 0..obj_count {
        if pos % 4 != 0 {
            pos += 4 - (pos % 4);
        }
        if pos + 20 > meta.len() {
            break;
        }
        let _pid = read_i64_le_local(&meta, pos)?;
        let rel_off = read_u32_le_local(&meta, pos + 8)? as u64;
        let sz = read_u32_le_local(&meta, pos + 12)?;
        let tid = read_i32_le_local(&meta, pos + 16)? as usize;
        pos += 20;

        if type_classes.get(tid).copied() == Some(28) && (64..=512).contains(&sz) {
            if f.seek(SeekFrom::Start(data_off + rel_off)).is_ok() {
                let mut tb = vec![0u8; sz as usize];
                if f.read_exact(&mut tb).is_ok() && tb.len() >= 4 + needle_tex.len() {
                    let nl = read_u32_le_local(&tb, 0).unwrap_or(0) as usize;
                    if nl == needle_tex.len() && &tb[4..4 + nl] == needle_tex {
                        // Look up StreamingInfo right before "resources.assets.resS"
                        if let Some(p_ress) = tb.windows(needle_ress.len()).position(|w| w == needle_ress) {
                            if p_ress >= 12 {
                                let stream_sz = read_u32_le_local(&tb, p_ress - 8).unwrap_or(0);
                                let stream_off = read_u64_le_local(&tb, p_ress - 16).unwrap_or(0);
                                if stream_sz == (ATLAS_DIM * ATLAS_DIM) as u32 {
                                    return Some(stream_off);
                                }
                                // Alternate Unity 2018 StreamingInfo: u32 offset, u32 size, string path
                                let stream_sz_alt = read_u32_le_local(&tb, p_ress - 8).unwrap_or(0);
                                let stream_off_alt = read_u32_le_local(&tb, p_ress - 12).unwrap_or(0) as u64;
                                if stream_sz_alt == (ATLAS_DIM * ATLAS_DIM) as u32 {
                                    return Some(stream_off_alt);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    None
}

fn find_empty_row_range(atlas: &[u8]) -> Option<(usize, usize)> {
    let mut best_start = 0usize;
    let mut best_len = 0usize;
    let mut cur_start = None;

    for y in 0..ATLAS_DIM {
        let row = &atlas[y * ATLAS_DIM..(y + 1) * ATLAS_DIM];
        let is_zero = row.iter().all(|&b| b == 0);
        if is_zero {
            if cur_start.is_none() {
                cur_start = Some(y);
            }
        } else if let Some(s) = cur_start.take() {
            if y - s > best_len {
                best_start = s;
                best_len = y - s;
            }
        }
    }
    if let Some(s) = cur_start {
        if ATLAS_DIM - s > best_len {
            best_start = s;
            best_len = ATLAS_DIM - s;
        }
    }
    if best_len >= 128 {
        Some((best_start, best_start + best_len))
    } else {
        None
    }
}

fn try_pack_glyphs_into_band(
    atlas: &mut [u8],
    band_y_min: usize,
    band_y_max: usize,
    font_height_2x: i32,
) -> Result<Vec<ArabicGlyphMetric>, String> {
    unsafe {
        let hdc = CreateCompatibleDC(ptr::null_mut());
        if hdc.is_null() {
            return Err("GDI CreateCompatibleDC failed.".to_string());
        }

        let bmi = BitmapInfo {
            bmiHeader: BitmapInfoHeader {
                biSize: std::mem::size_of::<BitmapInfoHeader>() as u32,
                biWidth: RASTER_DIB_DIM as i32,
                biHeight: -(RASTER_DIB_DIM as i32), // Top-down DIB
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                biSizeImage: 0,
                biXPelsPerMeter: 0,
                biYPelsPerMeter: 0,
                biClrUsed: 0,
                biClrImportant: 0,
            },
            bmiColors: [RgbQuad {
                rgbBlue: 0,
                rgbGreen: 0,
                rgbRed: 0,
                rgbReserved: 0,
            }],
        };

        let mut bits_ptr: *mut c_void = ptr::null_mut();
        let hbmp = CreateDIBSection(hdc, &bmi, DIB_RGB_COLORS, &mut bits_ptr, ptr::null_mut(), 0);
        if hbmp.is_null() || bits_ptr.is_null() {
            DeleteDC(hdc);
            return Err("GDI CreateDIBSection failed.".to_string());
        }

        let old_bmp = SelectObject(hdc, hbmp);
        SetBkMode(hdc, TRANSPARENT_BK);
        SetTextColor(hdc, 0x00FF_FFFF);
        SetTextAlign(hdc, TA_LEFT_TOP);

        let mut hfont = ptr::null_mut();
        for face in ["Tahoma\0", "Segoe UI\0", "Arial\0"] {
            let wide: Vec<u16> = face.encode_utf16().collect();
            let candidate = CreateFontW(
                font_height_2x,
                0,
                0,
                0,
                500,
                0,
                0,
                0,
                DEFAULT_CHARSET,
                OUT_TT_PRECIS,
                CLIP_DEFAULT_PRECIS,
                ANTIALIASED_QUALITY,
                FF_DONTCARE,
                wide.as_ptr(),
            );
            if !candidate.is_null() {
                hfont = candidate;
                break;
            }
        }
        if hfont.is_null() {
            SelectObject(hdc, old_bmp);
            DeleteObject(hbmp);
            DeleteDC(hdc);
            return Err("GDI CreateFontW failed for Arabic fallback faces.".to_string());
        }

        let old_font = SelectObject(hdc, hfont);
        let mut tm = TextMetricW::default();
        GetTextMetricsW(hdc, &mut tm);
        let baseline_2x = DRAW_ORIGIN_2X as f32 + tm.tmAscent as f32;

        let cps = collect_arabic_codepoints();
        let mut metrics = Vec::with_capacity(cps.len());
        let mut pack_x: usize = 8;
        let mut pack_y: usize = band_y_min + 8;
        let mut shelf_h: usize = 0;

        let dib_slice = std::slice::from_raw_parts_mut(bits_ptr as *mut u32, RASTER_DIB_DIM * RASTER_DIB_DIM);

        for cp in cps {
            dib_slice.fill(0);
            let ch16 = cp as u16;
            ExtTextOutW(
                hdc,
                DRAW_ORIGIN_2X,
                DRAW_ORIGIN_2X,
                0,
                ptr::null(),
                &ch16,
                1,
                ptr::null(),
            );
            GdiFlush();

            let mut abc = AbcWidth::default();
            let has_abc = GetCharABCWidthsW(hdc, cp, cp, &mut abc) != 0;
            let adv_2x = if has_abc {
                (abc.abcA + abc.abcB as i32 + abc.abcC).max(0) as f32
            } else {
                0.0
            };

            let mut min_x = RASTER_DIB_DIM as i32;
            let mut max_x = -1i32;
            let mut min_y = RASTER_DIB_DIM as i32;
            let mut max_y = -1i32;

            for y in 0..RASTER_DIB_DIM {
                let row_off = y * RASTER_DIB_DIM;
                for x in 0..RASTER_DIB_DIM {
                    let pix = dib_slice[row_off + x] & 0xFF;
                    if pix >= 64 {
                        let xi = x as i32;
                        let yi = y as i32;
                        if xi < min_x { min_x = xi; }
                        if xi > max_x { max_x = xi; }
                        if yi < min_y { min_y = yi; }
                        if yi > max_y { max_y = yi; }
                    }
                }
            }

            if max_x < min_x {
                // Blank or non-spacing fallback entry (preserve advance if available)
                metrics.push(ArabicGlyphMetric {
                    id: cp,
                    u_min: 0.0,
                    u_max: 0.0,
                    v_min: 0.0,
                    v_max: 0.0,
                    x_offset: 0.0,
                    y_offset: 0.0,
                    width: 0.0,
                    height: 0.0,
                    advance: adv_2x / (2.0 * CANDARA_LINE_HEIGHT_PX),
                });
                continue;
            }

            let bx0 = ((min_x - SDF_PAD_2X).clamp(0, RASTER_DIB_DIM as i32 - 2) & !1) as usize;
            let by0 = ((min_y - SDF_PAD_2X).clamp(0, RASTER_DIB_DIM as i32 - 2) & !1) as usize;
            let bx1 = ((max_x + SDF_PAD_2X + 2)
                .clamp(bx0 as i32 + 1, RASTER_DIB_DIM as i32 - 1)
                | 1) as usize;
            let by1 = ((max_y + SDF_PAD_2X + 2)
                .clamp(by0 as i32 + 1, RASTER_DIB_DIM as i32 - 1)
                | 1) as usize;

            let w2 = bx1.saturating_sub(bx0) + 1;
            let h2 = by1.saturating_sub(by0) + 1;
            let gw = (w2 / 2).max(1);
            let gh = (h2 / 2).max(1);

            if pack_x + gw + 8 >= ATLAS_DIM {
                pack_x = 8;
                pack_y += shelf_h + 4;
                shelf_h = 0;
            }
            if pack_y + gh + 4 > band_y_max {
                SelectObject(hdc, old_font);
                DeleteObject(hfont);
                SelectObject(hdc, old_bmp);
                DeleteObject(hbmp);
                DeleteDC(hdc);
                return Err(format!("Atlas shelf overflow at cp U+{:04X}", cp));
            }
            if gh > shelf_h {
                shelf_h = gh;
            }

            // Compute exact 2x signed distance field within search radius 10 (5.0 in 1x px)
            let search_r: i32 = 10;
            for cy in 0..gh {
                let sy = by0 + cy * 2;
                let atlas_y = pack_y + (gh - 1 - cy);
                let atlas_row = atlas_y * ATLAS_DIM;
                for cx in 0..gw {
                    let sx = bx0 + cx * 2;
                    let inside = (dib_slice[sy * RASTER_DIB_DIM + sx] & 0xFF) >= 128;
                    let mut min_d2 = (search_r * search_r + 1) as i32;

                    let dy_lo = (sy as i32 - search_r).max(by0 as i32);
                    let dy_hi = (sy as i32 + search_r)
                        .min(by1 as i32)
                        .min(RASTER_DIB_DIM as i32 - 1);
                    let dx_lo = (sx as i32 - search_r).max(bx0 as i32);
                    let dx_hi = (sx as i32 + search_r)
                        .min(bx1 as i32)
                        .min(RASTER_DIB_DIM as i32 - 1);

                    for ny in dy_lo..=dy_hi {
                        let ddy = ny - sy as i32;
                        let ddy2 = ddy * ddy;
                        if ddy2 >= min_d2 {
                            continue;
                        }
                        let nrow = (ny as usize) * RASTER_DIB_DIM;
                        for nx in dx_lo..=dx_hi {
                            let n_in = (dib_slice[nrow + nx as usize] & 0xFF) >= 128;
                            if n_in != inside {
                                let ddx = nx - sx as i32;
                                let d2 = ddx * ddx + ddy2;
                                if d2 < min_d2 {
                                    min_d2 = d2;
                                }
                            }
                        }
                    }

                    let dist_2x = if min_d2 <= search_r * search_r {
                        (min_d2 as f32).sqrt()
                    } else {
                        search_r as f32
                    };
                    // Convert 2x distance to 1x signed distance with subpixel coverage bias
                    let cov = (dib_slice[sy * RASTER_DIB_DIM + sx] & 0xFF) as f32 / 255.0;
                    let signed_2x = if inside {
                        dist_2x - (1.0 - cov).min(0.5)
                    } else {
                        -(dist_2x - cov.min(0.5))
                    };
                    let signed_1x = signed_2x * 0.5;
                    let val = (128.0 + signed_1x * SDF_SLOPE_PER_1X_PX)
                        .round()
                        .clamp(0.0, 255.0) as u8;
                    atlas[atlas_row + pack_x + cx] = val;
                }
            }

            let af = ATLAS_DIM as f32;
            let u_min = pack_x as f32 / af;
            let u_max = (pack_x + gw) as f32 / af;
            let v_min = pack_y as f32 / af;
            let v_max = (pack_y + gh) as f32 / af;

            let x_off = (bx0 as f32 - DRAW_ORIGIN_2X as f32) / (2.0 * CANDARA_LINE_HEIGHT_PX);
            let y_off = (baseline_2x - by0 as f32) / (2.0 * CANDARA_LINE_HEIGHT_PX);
            let w_em = gw as f32 / CANDARA_LINE_HEIGHT_PX;
            let h_em = gh as f32 / CANDARA_LINE_HEIGHT_PX;
            let adv_em = if adv_2x > 0.0 {
                adv_2x / (2.0 * CANDARA_LINE_HEIGHT_PX)
            } else {
                w_em
            };

            metrics.push(ArabicGlyphMetric {
                id: cp,
                u_min,
                u_max,
                v_min,
                v_max,
                x_offset: x_off,
                y_offset: y_off,
                width: w_em,
                height: h_em,
                advance: adv_em,
            });

            pack_x += gw + 4;
        }

        SelectObject(hdc, old_font);
        DeleteObject(hfont);
        SelectObject(hdc, old_bmp);
        DeleteObject(hbmp);
        DeleteDC(hdc);
        Ok(metrics)
    }
}

pub fn build_candara_arabic_sdf_atlas(game_dir: &Path) -> Result<(Vec<u8>, Vec<ArabicGlyphMetric>), String> {
    let data_dir = game_dir.join("oriwotw_Data");
    let resources_path = data_dir.join("resources.assets");
    let ress_path = data_dir.join("resources.assets.resS");
    if !resources_path.is_file() || !ress_path.is_file() {
        return Err("Ori resources.assets or resources.assets.resS not found.".to_string());
    }

    let atlas_byte_len = ATLAS_DIM * ATLAS_DIM;
    let ress_meta = fs::metadata(&ress_path).map_err(|e| e.to_string())?;
    let stream_off = find_candara_distance_map_stream_offset(&resources_path)
        .filter(|&off| off + atlas_byte_len as u64 <= ress_meta.len())
        .or_else(|| {
            if CANDARA_FALLBACK_RESS_OFFSET + atlas_byte_len as u64 <= ress_meta.len() {
                Some(CANDARA_FALLBACK_RESS_OFFSET)
            } else {
                None
            }
        })
        .ok_or_else(|| "Could not locate candara_0 distance map stream offset.".to_string())?;

    let mut base_atlas = vec![0u8; atlas_byte_len];
    let mut rf = fs::File::open(&ress_path).map_err(|e| e.to_string())?;
    rf.seek(SeekFrom::Start(stream_off)).map_err(|e| e.to_string())?;
    rf.read_exact(&mut base_atlas).map_err(|e| e.to_string())?;

    let (band_min, band_max) = find_empty_row_range(&base_atlas)
        .unwrap_or((0, SDF_BAND_TOP_MAX));
    let safe_top = band_max.min(SDF_BAND_TOP_MAX);

    for font_h_2x in [-204i32, -184, -164] {
        let mut candidate_atlas = base_atlas.clone();
        if let Ok(metrics) = try_pack_glyphs_into_band(&mut candidate_atlas, band_min, safe_top, font_h_2x) {
            return Ok((candidate_atlas, metrics));
        }
    }

    Err("Failed to pack Arabic SDF glyphs inside empty Candara atlas region.".to_string())
}

// ============================================================================
// 4. ARABIC CONTEXTUAL SHAPING, LAM-ALEF LIGATURES & ORI VISUAL RTL WRAPPING
// ============================================================================

#[derive(Clone, Copy)]
struct FormTuple {
    iso: u16,
    fin: u16,
    ini: u16,
    med: u16,
}

fn form_for_arabic(c: char) -> Option<FormTuple> {
    let t = match c {
        '\u{0621}' => FormTuple { iso: 0xFE80, fin: 0xFE80, ini: 0, med: 0 },
        '\u{0622}' => FormTuple { iso: 0xFE81, fin: 0xFE82, ini: 0, med: 0 },
        '\u{0623}' => FormTuple { iso: 0xFE83, fin: 0xFE84, ini: 0, med: 0 },
        '\u{0624}' => FormTuple { iso: 0xFE85, fin: 0xFE86, ini: 0, med: 0 },
        '\u{0625}' => FormTuple { iso: 0xFE87, fin: 0xFE88, ini: 0, med: 0 },
        '\u{0626}' => FormTuple { iso: 0xFE89, fin: 0xFE8A, ini: 0xFE8B, med: 0xFE8C },
        '\u{0627}' => FormTuple { iso: 0xFE8D, fin: 0xFE8E, ini: 0, med: 0 },
        '\u{0628}' => FormTuple { iso: 0xFE8F, fin: 0xFE90, ini: 0xFE91, med: 0xFE92 },
        '\u{0629}' => FormTuple { iso: 0xFE93, fin: 0xFE94, ini: 0, med: 0 },
        '\u{062A}' => FormTuple { iso: 0xFE95, fin: 0xFE96, ini: 0xFE97, med: 0xFE98 },
        '\u{062B}' => FormTuple { iso: 0xFE99, fin: 0xFE9A, ini: 0xFE9B, med: 0xFE9C },
        '\u{062C}' => FormTuple { iso: 0xFE9D, fin: 0xFE9E, ini: 0xFE9F, med: 0xFEA0 },
        '\u{062D}' => FormTuple { iso: 0xFEA1, fin: 0xFEA2, ini: 0xFEA3, med: 0xFEA4 },
        '\u{062E}' => FormTuple { iso: 0xFEA5, fin: 0xFEA6, ini: 0xFEA7, med: 0xFEA8 },
        '\u{062F}' => FormTuple { iso: 0xFEA9, fin: 0xFEAA, ini: 0, med: 0 },
        '\u{0630}' => FormTuple { iso: 0xFEAB, fin: 0xFEAC, ini: 0, med: 0 },
        '\u{0631}' => FormTuple { iso: 0xFEAD, fin: 0xFEAE, ini: 0, med: 0 },
        '\u{0632}' => FormTuple { iso: 0xFEAF, fin: 0xFEB0, ini: 0, med: 0 },
        '\u{0633}' => FormTuple { iso: 0xFEB1, fin: 0xFEB2, ini: 0xFEB3, med: 0xFEB4 },
        '\u{0634}' => FormTuple { iso: 0xFEB5, fin: 0xFEB6, ini: 0xFEB7, med: 0xFEB8 },
        '\u{0635}' => FormTuple { iso: 0xFEB9, fin: 0xFEBA, ini: 0xFEBB, med: 0xFEBC },
        '\u{0636}' => FormTuple { iso: 0xFEBD, fin: 0xFEBE, ini: 0xFEBF, med: 0xFEC0 },
        '\u{0637}' => FormTuple { iso: 0xFEC1, fin: 0xFEC2, ini: 0xFEC3, med: 0xFEC4 },
        '\u{0638}' => FormTuple { iso: 0xFEC5, fin: 0xFEC6, ini: 0xFEC7, med: 0xFEC8 },
        '\u{0639}' => FormTuple { iso: 0xFEC9, fin: 0xFECA, ini: 0xFECB, med: 0xFECC },
        '\u{063A}' => FormTuple { iso: 0xFECD, fin: 0xFECE, ini: 0xFECF, med: 0xFED0 },
        '\u{0641}' => FormTuple { iso: 0xFED1, fin: 0xFED2, ini: 0xFED3, med: 0xFED4 },
        '\u{0642}' => FormTuple { iso: 0xFED5, fin: 0xFED6, ini: 0xFED7, med: 0xFED8 },
        '\u{0643}' => FormTuple { iso: 0xFED9, fin: 0xFEDA, ini: 0xFEDB, med: 0xFEDC },
        '\u{0644}' => FormTuple { iso: 0xFEDD, fin: 0xFEDE, ini: 0xFEDF, med: 0xFEE0 },
        '\u{0645}' => FormTuple { iso: 0xFEE1, fin: 0xFEE2, ini: 0xFEE3, med: 0xFEE4 },
        '\u{0646}' => FormTuple { iso: 0xFEE5, fin: 0xFEE6, ini: 0xFEE7, med: 0xFEE8 },
        '\u{0647}' => FormTuple { iso: 0xFEE9, fin: 0xFEEA, ini: 0xFEEB, med: 0xFEEC },
        '\u{0648}' => FormTuple { iso: 0xFEED, fin: 0xFEEE, ini: 0, med: 0 },
        '\u{0649}' => FormTuple { iso: 0xFEEF, fin: 0xFEF0, ini: 0, med: 0 },
        '\u{064A}' => FormTuple { iso: 0xFEF1, fin: 0xFEF2, ini: 0xFEF3, med: 0xFEF4 },
        '\u{0671}' => FormTuple { iso: 0xFB50, fin: 0xFB51, ini: 0, med: 0 },
        '\u{067E}' => FormTuple { iso: 0xFB56, fin: 0xFB57, ini: 0xFB58, med: 0xFB59 },
        '\u{0686}' => FormTuple { iso: 0xFB7A, fin: 0xFB7B, ini: 0xFB7C, med: 0xFB7D },
        '\u{0698}' => FormTuple { iso: 0xFB8A, fin: 0xFB8B, ini: 0, med: 0 },
        '\u{06A4}' => FormTuple { iso: 0xFB6A, fin: 0xFB6B, ini: 0xFB6C, med: 0xFB6D },
        '\u{06AF}' => FormTuple { iso: 0xFB92, fin: 0xFB93, ini: 0xFB94, med: 0xFB95 },
        '\u{06CC}' => FormTuple { iso: 0xFBFC, fin: 0xFBFD, ini: 0xFBFE, med: 0xFBFF },
        _ => return None,
    };
    Some(t)
}

#[inline]
fn is_tashkeel(c: char) -> bool {
    matches!(c, '\u{064B}'..='\u{065F}' | '\u{0670}' | '\u{06D6}'..='\u{06ED}')
}

#[inline]
fn is_tatweel(c: char) -> bool {
    c == '\u{0640}'
}

#[inline]
fn connects_after(c: char) -> bool {
    if is_tatweel(c) {
        return true;
    }
    form_for_arabic(c).map(|f| f.ini != 0).unwrap_or(false)
}

#[inline]
fn connects_before(c: char) -> bool {
    if is_tatweel(c) {
        return true;
    }
    form_for_arabic(c).is_some()
}

fn lam_alef_ligature(alef: char, prev_connects: bool) -> Option<char> {
    match alef {
        '\u{0622}' => Some(if prev_connects { '\u{FEF6}' } else { '\u{FEF5}' }),
        '\u{0623}' => Some(if prev_connects { '\u{FEF8}' } else { '\u{FEF7}' }),
        '\u{0625}' => Some(if prev_connects { '\u{FEFA}' } else { '\u{FEF9}' }),
        '\u{0627}' => Some(if prev_connects { '\u{FEFC}' } else { '\u{FEFB}' }),
        _ => None,
    }
}

pub fn contains_logical_arabic(s: &str) -> bool {
    s.chars().any(|c| matches!(c, '\u{0600}'..='\u{06FF}' | '\u{0750}'..='\u{077F}'))
}

fn shape_contextual_segment(seg: &str) -> String {
    let chars: Vec<char> = seg.chars().collect();
    let n = chars.len();
    let mut out = String::with_capacity(seg.len() + 8);
    let mut i = 0usize;

    while i < n {
        let ch = chars[i];
        if is_tashkeel(ch) {
            // Skip combining diacritics on bitmap glyph quads so BitmapFont doesn't space them out
            i += 1;
            continue;
        }
        if is_tatweel(ch) {
            out.push(ch);
            i += 1;
            continue;
        }
        let Some(form) = form_for_arabic(ch) else {
            out.push(ch);
            i += 1;
            continue;
        };

        let mut prev_con = false;
        if i > 0 {
            let mut p = i as isize - 1;
            while p >= 0 && is_tashkeel(chars[p as usize]) {
                p -= 1;
            }
            if p >= 0 {
                prev_con = connects_after(chars[p as usize]);
            }
        }

        // Lam + optional tashkeel + Alef ligature check
        if ch == '\u{0644}' {
            let mut nxt = i + 1;
            while nxt < n && is_tashkeel(chars[nxt]) {
                nxt += 1;
            }
            if nxt < n {
                if let Some(lig) = lam_alef_ligature(chars[nxt], prev_con) {
                    out.push(lig);
                    i = nxt + 1;
                    continue;
                }
            }
        }

        let mut next_con = false;
        if i + 1 < n {
            let mut q = i + 1;
            while q < n && is_tashkeel(chars[q]) {
                q += 1;
            }
            if q < n {
                next_con = connects_before(chars[q]);
            }
        }

        let can_after = form.ini != 0;
        let code = if prev_con && next_con && can_after {
            form.med
        } else if prev_con {
            form.fin
        } else if next_con && can_after {
            form.ini
        } else {
            form.iso
        };
        out.push(char::from_u32(code as u32).unwrap_or(ch));
        i += 1;
    }
    out
}

#[derive(Clone)]
enum OriToken {
    Word(String),
    Space(String),
}

fn is_atomic_ori_icon_tag(tag_name: &str) -> bool {
    matches!(
        tag_name.to_ascii_lowercase().as_str(),
        "xbox" | "icon" | "mouse" | "switch" | "ps4" | "ps5" | "playstation" | "steam"
    )
}

fn tokenize_line_preserving_ori_tags(line: &str) -> Vec<OriToken> {
    let bytes = line.as_bytes();
    let n = bytes.len();
    let mut tokens = Vec::new();
    let mut i = 0usize;

    while i < n {
        if bytes[i].is_ascii_whitespace() {
            let s = i;
            while i < n && bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            tokens.push(OriToken::Space(line[s..i].to_string()));
            continue;
        }

        let start = i;
        while i < n && !bytes[i].is_ascii_whitespace() {
            if bytes[i] == b'<' {
                if let Some(close_rel) = line[i + 1..].find('>') {
                    let close = i + 1 + close_rel;
                    let inner_tag = &line[i + 1..close];
                    if is_atomic_ori_icon_tag(inner_tag) {
                        if let Some(end_rel) = line[close + 1..].find("</>") {
                            i = close + 1 + end_rel + 3;
                            continue;
                        }
                    }
                    i = close + 1;
                    continue;
                }
            }
            let ch_len = line[i..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
            i += ch_len;
        }
        tokens.push(OriToken::Word(line[start..i].to_string()));
    }
    tokens
}

fn mirror_rtl_char(c: char) -> char {
    match c {
        '(' => ')',
        ')' => '(',
        '[' => ']',
        ']' => '[',
        '«' => '»',
        '»' => '«',
        '<' => '>',
        '>' => '<',
        other => other,
    }
}

fn reverse_plain_run_visual(shaped: &str) -> String {
    // Keep ASCII alnum runs (e.g. 120, FPS, 25%) in LTR order while reversing everything else
    let chars: Vec<char> = shaped.chars().collect();
    let n = chars.len();
    let mut pre_rev = Vec::with_capacity(n);
    let mut i = 0usize;
    let is_alnum = |c: char| c.is_ascii_alphanumeric();
    let is_bridge = |c: char| matches!(c, '.' | ':' | '%' | '/' | '-' | '+');

    while i < n {
        if !is_alnum(chars[i]) {
            pre_rev.push(mirror_rtl_char(chars[i]));
            i += 1;
            continue;
        }
        let s = i;
        let mut last = i + 1;
        let mut cur = i + 1;
        while cur < n {
            if is_alnum(chars[cur]) || chars[cur] == '%' {
                cur += 1;
                last = cur;
            } else if is_bridge(chars[cur]) && cur + 1 < n && is_alnum(chars[cur + 1]) {
                cur += 1;
            } else {
                break;
            }
        }
        for k in (s..last).rev() {
            pre_rev.push(chars[k]);
        }
        i = last;
    }
    pre_rev.into_iter().rev().collect()
}

#[derive(Clone)]
enum Seg {
    AtomicTag(String),
    StyleOpen(String),
    StyleClose,
    Text(String),
}

fn parse_ori_tags(input: &str) -> Vec<Seg> {
    let mut out = Vec::new();
    let mut i = 0usize;
    let mut text_start = 0usize;

    while i < input.len() {
        if input.as_bytes()[i] == b'<' {
            if let Some(gt_rel) = input[i + 1..].find('>') {
                let gt = i + 1 + gt_rel;
                let tag_body = &input[i + 1..gt];
                if !tag_body.is_empty() && tag_body.len() <= 32 {
                    if i > text_start {
                        out.push(Seg::Text(input[text_start..i].to_string()));
                    }
                    if tag_body == "/" || tag_body.starts_with('/') {
                        out.push(Seg::StyleClose);
                        i = gt + 1;
                        text_start = i;
                        continue;
                    } else if is_atomic_ori_icon_tag(tag_body) {
                        if let Some(end_rel) = input[gt + 1..].find("</>") {
                            let end_pos = gt + 1 + end_rel + 3;
                            out.push(Seg::AtomicTag(input[i..end_pos].to_string()));
                            i = end_pos;
                            text_start = i;
                            continue;
                        }
                    } else if tag_body
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '=' | '#' | '.' | ':'))
                    {
                        out.push(Seg::StyleOpen(format!("<{}>", tag_body)));
                        i = gt + 1;
                        text_start = i;
                        continue;
                    }
                }
            }
        }
        let step = input[i..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
        i += step;
    }
    if text_start < input.len() {
        out.push(Seg::Text(input[text_start..].to_string()));
    }
    out
}

fn measure_word_em(raw_word: &str, advances: &HashMap<u32, f32>) -> f32 {
    let segs = parse_ori_tags(raw_word);
    let mut total = 0.0f32;
    for seg in segs {
        match seg {
            Seg::AtomicTag(_) => total += 0.9,
            Seg::StyleOpen(_) | Seg::StyleClose => {}
            Seg::Text(t) => {
                let shaped = shape_contextual_segment(&t);
                for ch in shaped.chars() {
                    let code = ch as u32;
                    let adv = advances.get(&code).copied().unwrap_or_else(|| {
                        if ch.is_ascii() { 0.45 } else { 0.50 }
                    });
                    total += adv;
                }
            }
        }
    }
    total
}

fn visual_reverse_line_preserving_styles(logical_line: &str) -> String {
    // Parse <style>inner</>, shape each text run logically first, then place pieces in visual RTL order!
    let segs = parse_ori_tags(logical_line);
    let mut chunks: Vec<String> = Vec::new();
    let mut idx = 0usize;
    let n = segs.len();

    while idx < n {
        match &segs[idx] {
            Seg::AtomicTag(tag) => {
                chunks.push(tag.clone());
                idx += 1;
            }
            Seg::StyleOpen(open_tag) => {
                // Capture balanced run until StyleClose
                let mut inner_chunks = Vec::new();
                idx += 1;
                while idx < n {
                    match &segs[idx] {
                        Seg::StyleClose => {
                            idx += 1;
                            break;
                        }
                        Seg::AtomicTag(t) => inner_chunks.push(t.clone()),
                        Seg::Text(t) => {
                            let shaped = shape_contextual_segment(t);
                            inner_chunks.push(reverse_plain_run_visual(&shaped));
                        }
                        Seg::StyleOpen(nested) => inner_chunks.push(nested.clone()),
                    }
                    idx += 1;
                }
                inner_chunks.reverse();
                let mut combined = String::new();
                combined.push_str(open_tag);
                for c in inner_chunks {
                    combined.push_str(&c);
                }
                combined.push_str("</>");
                chunks.push(combined);
            }
            Seg::StyleClose => {
                chunks.push("</>".to_string());
                idx += 1;
            }
            Seg::Text(t) => {
                let shaped = shape_contextual_segment(t);
                chunks.push(reverse_plain_run_visual(&shaped));
                idx += 1;
            }
        }
    }

    chunks.reverse();
    chunks.concat()
}

fn wrap_logical_paragraph_ori(
    para: &str,
    max_em: f32,
    advances: &HashMap<u32, f32>,
) -> Vec<String> {
    let tokens = tokenize_line_preserving_ori_tags(para);
    if tokens.is_empty() {
        return vec![String::new()];
    }

    let space_adv = advances.get(&0x20).copied().unwrap_or(0.22);
    let mut lines: Vec<String> = Vec::new();
    let mut cur_words: Vec<String> = Vec::new();
    let mut cur_w = 0.0f32;
    let mut open_style_stack: Vec<String> = Vec::new();

    for tok in tokens {
        let word = match tok {
            OriToken::Space(_) => continue,
            OriToken::Word(w) => w,
        };
        let w_em = measure_word_em(&word, advances);
        let added = if cur_words.is_empty() { w_em } else { space_adv + w_em };

        if !cur_words.is_empty() && cur_w + added > max_em {
            let mut finished = cur_words.join(" ");
            for _ in 0..open_style_stack.len() {
                finished.push_str("</>");
            }
            lines.push(finished);
            cur_words.clear();
            if !open_style_stack.is_empty() {
                let prefix = open_style_stack.concat();
                cur_words.push(format!("{}{}", prefix, word));
                cur_w = w_em;
            } else {
                cur_words.push(word.clone());
                cur_w = w_em;
            }
        } else {
            cur_words.push(word.clone());
            cur_w += added;
        }

        for seg in parse_ori_tags(&word) {
            match seg {
                Seg::StyleOpen(o) => open_style_stack.push(o),
                Seg::StyleClose => {
                    let _ = open_style_stack.pop();
                }
                _ => {}
            }
        }
    }

    if !cur_words.is_empty() {
        lines.push(cur_words.join(" "));
    }
    if lines.is_empty() {
        lines.push(String::new());
    }
    lines
}

pub fn shape_and_wrap_ori_visual_rtl(
    input: &str,
    max_em: Option<f32>,
    advances: &HashMap<u32, f32>,
) -> String {
    if !contains_logical_arabic(input) {
        return input.to_string();
    }

    let normalized = input.replace("\\n", "\n");
    let mut out_lines = Vec::new();

    for raw_line in normalized.split('\n') {
        let (line_body, had_cr) = if let Some(s) = raw_line.strip_suffix('\r') {
            (s, true)
        } else {
            (raw_line, false)
        };
        let wrapped = if let Some(limit) = max_em.filter(|&v| v > 1.5) {
            wrap_logical_paragraph_ori(line_body, limit, advances)
        } else {
            vec![line_body.to_string()]
        };
        for wline in wrapped {
            let mut vis = visual_reverse_line_preserving_styles(&wline);
            if had_cr {
                vis.push('\r');
            }
            out_lines.push(vis);
        }
    }
    out_lines.join("\n")
}

// ============================================================================
// 5. LIVE IL2CPP X64 DETOURS & MAIN-THREAD FONT/MATERIAL INJECTION FOR ORI
// ============================================================================

struct Il2CppApi {
    domain_get: unsafe extern "C" fn() -> *mut c_void,
    thread_current: Option<unsafe extern "C" fn() -> *mut c_void>,
    thread_attach: unsafe extern "C" fn(*mut c_void) -> *mut c_void,
    thread_detach: Option<unsafe extern "C" fn(*mut c_void)>,
    domain_get_assemblies: unsafe extern "C" fn(*mut c_void, *mut usize) -> *const *mut c_void,
    assembly_get_image: unsafe extern "C" fn(*mut c_void) -> *mut c_void,
    image_get_name: unsafe extern "C" fn(*mut c_void) -> *const i8,
    class_from_name: unsafe extern "C" fn(*mut c_void, *const i8, *const i8) -> *mut c_void,
    class_get_nested_types: unsafe extern "C" fn(*mut c_void, *mut *mut c_void) -> *mut c_void,
    class_get_name: unsafe extern "C" fn(*mut c_void) -> *const i8,
    class_get_methods: unsafe extern "C" fn(*mut c_void, *mut *mut c_void) -> *mut c_void,
    method_get_name: unsafe extern "C" fn(*mut c_void) -> *const i8,
    method_get_param_count: unsafe extern "C" fn(*mut c_void) -> u32,
    method_get_param_name: Option<unsafe extern "C" fn(*mut c_void, u32) -> *const i8>,
    method_get_param: unsafe extern "C" fn(*mut c_void, u32) -> *mut c_void,
    type_get_name: unsafe extern "C" fn(*mut c_void) -> *mut c_void,
    type_get_object: unsafe extern "C" fn(*mut c_void) -> *mut c_void,
    class_get_type: unsafe extern "C" fn(*mut c_void) -> *mut c_void,
    class_get_field_from_name: unsafe extern "C" fn(*mut c_void, *const i8) -> *mut c_void,
    field_get_offset: unsafe extern "C" fn(*mut c_void) -> usize,
    object_new: unsafe extern "C" fn(*mut c_void) -> *mut c_void,
    runtime_object_init: unsafe extern "C" fn(*mut c_void),
    runtime_invoke: unsafe extern "C" fn(
        *mut c_void,
        *mut c_void,
        *mut *mut c_void,
        *mut *mut c_void,
    ) -> *mut c_void,
    array_new: unsafe extern "C" fn(*mut c_void, usize) -> *mut c_void,
    string_new_utf16: unsafe extern "C" fn(*const u16, i32) -> *mut c_void,
    string_length: unsafe extern "C" fn(*mut c_void) -> i32,
    string_chars: unsafe extern "C" fn(*mut c_void) -> *const u16,
    gchandle_new: unsafe extern "C" fn(*mut c_void, i32) -> u32,
    free_fn: Option<unsafe extern "C" fn(*mut c_void)>,
}

struct OriFieldOffsets {
    tb_width: Option<usize>,
    tb_pad_left: Option<usize>,
    tb_pad_right: Option<usize>,
    tb_size: Option<usize>,
    tb_wrap: Option<usize>,
    tb_alignment: Option<usize>,
    tb_renderers: Option<usize>,

    mut_width: Option<usize>,
    mut_pad_left: Option<usize>,
    mut_pad_right: Option<usize>,
    mut_size: Option<usize>,
    mut_alignment: Option<usize>,

    bf_cc_other_chars: Option<usize>,
    bf_mui_other_chars: Option<usize>,

    bfc_cc_id: usize,
    bfc_cc_emoji: usize,
    bfc_cc_umin: usize,
    bfc_cc_umax: usize,
    bfc_cc_vmin: usize,
    bfc_cc_vmax: usize,
    bfc_cc_xoff: usize,
    bfc_cc_yoff: usize,
    bfc_cc_w: usize,
    bfc_cc_h: usize,
    bfc_cc_adv: usize,

    bfc_mui_id: usize,
    bfc_mui_emoji: usize,
    bfc_mui_umin: usize,
    bfc_mui_umax: usize,
    bfc_mui_vmin: usize,
    bfc_mui_vmax: usize,
    bfc_mui_xoff: usize,
    bfc_mui_yoff: usize,
    bfc_mui_w: usize,
    bfc_mui_h: usize,
    bfc_mui_adv: usize,
}

#[derive(Clone)]
struct FontCharClassAndOffsets {
    bf_class: *mut c_void,
    bfc_class: *mut c_void,
    off_other_chars: usize,
    id: usize,
    emoji: usize,
    umin: usize,
    umax: usize,
    vmin: usize,
    vmax: usize,
    xoff: usize,
    yoff: usize,
    w: usize,
    h: usize,
    adv: usize,
}

struct OriRuntimeState {
    api: Il2CppApi,
    eng_to_ar_exact: HashMap<String, String>,
    eng_to_ar_ci: HashMap<String, String>,
    eng_to_ar_stripped: HashMap<String, String>,
    atlas_bytes: Vec<u8>,
    glyph_metrics: Vec<ArabicGlyphMetric>,
    advances: HashMap<u32, f32>,
    offsets: OriFieldOffsets,

    // IL2CPP classes/methods for main-thread texture/font/material setup
    obj_is_main_thread: *mut c_void,
    obj_get_name: *mut c_void,
    obj_set_name: *mut c_void,
    obj_set_hide_flags: *mut c_void,
    res_find_all: *mut c_void,
    tex2d_class: *mut c_void,
    tex2d_ctor4: *mut c_void,
    tex2d_load_raw: *mut c_void,
    tex2d_apply: *mut c_void,
    mat_type_obj: *mut c_void,
    mat_get_main_tex: *mut c_void,
    mat_set_main_tex: *mut c_void,
    mat_get_tex: *mut c_void,
    mat_set_tex: *mut c_void,
    renderer_get_shared_mat: *mut c_void,

    cc_font: Option<FontCharClassAndOffsets>,
    mui_font: Option<FontCharClassAndOffsets>,

    arabic_tex_ptr: usize,
    pinned_wrapped_strings: Mutex<HashMap<String, usize>>,
    pinned_logical_strings: Mutex<HashMap<String, usize>>,
    game_root: PathBuf,
}

unsafe impl Send for OriRuntimeState {}
unsafe impl Sync for OriRuntimeState {}

static ORI_STATE: OnceLock<OriRuntimeState> = OnceLock::new();
static ORIG_GET_DESCRIPTOR: AtomicUsize = AtomicUsize::new(0);
static ORIG_CC_SETTEXT: AtomicUsize = AtomicUsize::new(0);
static ORIG_MUI_SETTEXT: AtomicUsize = AtomicUsize::new(0);
static FONT_INJECTED: AtomicBool = AtomicBool::new(false);
static IN_MAIN_THREAD_SETUP: AtomicBool = AtomicBool::new(false);
static MAIN_THREAD_ID: AtomicUsize = AtomicUsize::new(0);
static SETTEXT_COUNTER: AtomicUsize = AtomicUsize::new(0);
static LAST_MATERIAL_SCAN_MS: AtomicUsize = AtomicUsize::new(0);
static TRAMPOLINE_POOL: Mutex<Option<(usize, usize)>> = Mutex::new(None);

fn write_ori_heartbeat(game_root: &Path, status: &str) {
    let dir = game_root.join("UGL_Arabic_Localization").join("Runtime");
    let _ = fs::create_dir_all(&dir);
    let p = dir.join("runtime_status.json");
    let json = format!("{{\"status\":\"{}\"}}", status.replace('"', "'"));
    let _ = fs::write(p, json);
}

fn unescape_tsv_field(raw: &str) -> String {
    raw.replace("\\r", "\r")
        .replace("\\n", "\n")
        .replace("\\t", "\t")
        .replace("\\\\", "\\")
}

fn strip_hash_delims(s: &str) -> String {
    s.replace('#', "").trim().to_string()
}

fn load_ori_translation_maps(
    tsv_path: &Path,
) -> (HashMap<String, String>, HashMap<String, String>, HashMap<String, String>) {
    let mut exact = HashMap::new();
    let mut ci = HashMap::new();
    let mut stripped = HashMap::new();
    let Ok(content) = fs::read_to_string(tsv_path) else {
        return (exact, ci, stripped);
    };
    for line in content.lines().skip(1) {
        if line.is_empty() {
            continue;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 3 {
            continue;
        }
        let eng = unescape_tsv_field(cols[1]);
        let ar = unescape_tsv_field(cols[2]);
        if eng.trim().is_empty() || ar.trim().is_empty() {
            continue;
        }
        let eng_norm = eng.replace("\r\n", "\n").replace("\\n", "\n");
        let ar_norm = ar.replace("\r\n", "\n").replace("\\n", "\n");
        exact.entry(eng).or_insert_with(|| ar_norm.clone());
        exact.entry(eng_norm.clone()).or_insert_with(|| ar_norm.clone());
        ci.entry(eng_norm.trim().to_lowercase())
            .or_insert_with(|| ar_norm.clone());
        let sh = strip_hash_delims(&eng_norm);
        if sh.len() >= 2 {
            stripped
                .entry(sh.to_lowercase())
                .or_insert_with(|| strip_hash_delims(&ar_norm));
        }
    }
    (exact, ci, stripped)
}

unsafe fn il2cpp_str_to_rust(api: &Il2CppApi, s: *mut c_void) -> Option<String> {
    if s.is_null() {
        return None;
    }
    let len = (api.string_length)(s);
    if len <= 0 || len > 16384 {
        return None;
    }
    let chars = (api.string_chars)(s);
    if chars.is_null() {
        return None;
    }
    let slice = std::slice::from_raw_parts(chars, len as usize);
    Some(String::from_utf16_lossy(slice))
}

unsafe fn make_pinned_il2cpp_str(
    state: &OriRuntimeState,
    text: &str,
    cache: &Mutex<HashMap<String, usize>>,
) -> *mut c_void {
    if let Ok(map) = cache.lock() {
        if let Some(&ptr_val) = map.get(text) {
            return ptr_val as *mut c_void;
        }
    }
    let u16s: Vec<u16> = text.encode_utf16().collect();
    let ptr = (state.api.string_new_utf16)(u16s.as_ptr(), u16s.len() as i32);
    if ptr.is_null() {
        return ptr::null_mut();
    }
    let _ = (state.api.gchandle_new)(ptr, 1);
    if let Ok(mut map) = cache.lock() {
        if map.len() < 4096 {
            map.insert(text.to_string(), ptr as usize);
        }
    }
    ptr
}

fn lookup_logical_arabic(state: &OriRuntimeState, eng: &str) -> Option<String> {
    if let Some(ar) = state.eng_to_ar_exact.get(eng) {
        return Some(ar.clone());
    }
    let norm = eng.replace("\r\n", "\n");
    if let Some(ar) = state.eng_to_ar_exact.get(&norm) {
        return Some(ar.clone());
    }
    let low = norm.trim().to_lowercase();
    if let Some(ar) = state.eng_to_ar_ci.get(&low) {
        return Some(ar.clone());
    }
    let sh = strip_hash_delims(&low);
    if let Some(ar) = state.eng_to_ar_stripped.get(&sh) {
        return Some(ar.clone());
    }
    None
}

unsafe extern "C" fn hook_message_item_message(
    this_item: *mut c_void,
    lang: i32,
    _method: *const c_void,
) -> *mut c_void {
    let orig_fallback = || -> *mut c_void {
        if this_item.is_null() {
            return ptr::null_mut();
        }
        let idx = if (lang as u32) <= 20 { lang as usize } else { 0 };
        let field_ptr = (this_item as *const u8).add(0x10 + idx * 8) as *const *mut c_void;
        *field_ptr
    };

    let Some(state) = ORI_STATE.get() else {
        return orig_fallback();
    };
    if this_item.is_null() {
        return ptr::null_mut();
    }

    let eng_ptr = *((this_item as *const u8).add(0x10) as *const *mut c_void);
    if let Some(eng) = il2cpp_str_to_rust(&state.api, eng_ptr) {
        if let Some(ar) = lookup_logical_arabic(state, &eng) {
            let p = make_pinned_il2cpp_str(state, &ar, &state.pinned_logical_strings);
            if !p.is_null() {
                return p;
            }
        }
    }
    orig_fallback()
}

unsafe extern "C" fn hook_message_item_get_descriptor(
    out_ret: *mut c_void,
    this_item: *mut c_void,
    lang: i32,
    method: *const c_void,
) -> *mut c_void {
    let orig_addr = ORIG_GET_DESCRIPTOR.load(Ordering::Acquire);
    let orig_fn: unsafe extern "C" fn(*mut c_void, *mut c_void, i32, *const c_void) -> *mut c_void =
        std::mem::transmute(orig_addr);
    let res = orig_fn(out_ret, this_item, lang, method);

    let Some(state) = ORI_STATE.get() else {
        return res;
    };
    if !this_item.is_null() && !out_ret.is_null() {
        let eng_ptr = *((this_item as *const u8).add(0x10) as *const *mut c_void);
        if let Some(eng) = il2cpp_str_to_rust(&state.api, eng_ptr) {
            if let Some(ar) = lookup_logical_arabic(state, &eng) {
                let p = make_pinned_il2cpp_str(state, &ar, &state.pinned_logical_strings);
                if !p.is_null() {
                    *(out_ret as *mut *mut c_void) = p;
                }
            }
        }
    }
    res
}

unsafe fn patch_bitmap_font_instances(state: &OriRuntimeState, fc: &FontCharClassAndOffsets) -> usize {
    let type_ptr = (state.api.class_get_type)(fc.bf_class);
    if type_ptr.is_null() {
        return 0;
    }
    let sys_type_obj = (state.api.type_get_object)(type_ptr);
    if sys_type_obj.is_null() {
        return 0;
    }
    let mut args = [sys_type_obj];
    let mut exc: *mut c_void = ptr::null_mut();
    let fonts_arr = (state.api.runtime_invoke)(
        state.res_find_all,
        ptr::null_mut(),
        args.as_mut_ptr(),
        &mut exc,
    );
    if fonts_arr.is_null() || !exc.is_null() {
        return 0;
    }

    let arr_len = *((fonts_arr as *const u8).add(0x18) as *const u32) as usize;
    let empty_u16 = [0u16; 1];
    let empty_str = (state.api.string_new_utf16)(empty_u16.as_ptr(), 0);
    if !empty_str.is_null() {
        let _ = (state.api.gchandle_new)(empty_str, 1);
    }

    let mut candara_count = 0usize;
    for idx in 0..arr_len {
        let font_obj = *((fonts_arr as *const u8).add(0x20 + idx * 8) as *const *mut c_void);
        if font_obj.is_null() {
            continue;
        }
        let mut n_exc: *mut c_void = ptr::null_mut();
        let name_ptr = (state.api.runtime_invoke)(
            state.obj_get_name,
            font_obj,
            ptr::null_mut(),
            &mut n_exc,
        );
        let Some(fname) = il2cpp_str_to_rust(&state.api, name_ptr) else {
            continue;
        };
        if !fname.eq_ignore_ascii_case("candara") {
            continue;
        }

        let old_other = *((font_obj as *const u8).add(fc.off_other_chars) as *const *mut c_void);
        let old_len = if old_other.is_null() {
            0usize
        } else {
            *((old_other as *const u8).add(0x18) as *const u32) as usize
        };
        if old_len >= 480 {
            candara_count += 1;
            continue;
        }

        let mut combined: Vec<(i32, *mut c_void)> = Vec::new();
        let mut seen_ids = HashMap::new();

        if !old_other.is_null() {
            for j in 0..old_len {
                let ch_obj = *((old_other as *const u8).add(0x20 + j * 8) as *const *mut c_void);
                if ch_obj.is_null() {
                    continue;
                }
                let id_val = *((ch_obj as *const u8).add(fc.bfc_id_off()) as *const i32);
                if !seen_ids.contains_key(&id_val) {
                    seen_ids.insert(id_val, true);
                    combined.push((id_val, ch_obj));
                }
            }
        }

        for gm in &state.glyph_metrics {
            let gid = gm.id as i32;
            if seen_ids.contains_key(&gid) {
                continue;
            }
            let ch_obj = (state.api.object_new)(fc.bfc_class);
            if ch_obj.is_null() {
                continue;
            }
            (state.api.runtime_object_init)(ch_obj);
            let base = ch_obj as *mut u8;
            *(base.add(fc.id) as *mut i32) = gid;
            *(base.add(fc.emoji) as *mut *mut c_void) = empty_str;
            *(base.add(fc.umin) as *mut f32) = gm.u_min;
            *(base.add(fc.umax) as *mut f32) = gm.u_max;
            *(base.add(fc.vmin) as *mut f32) = gm.v_min;
            *(base.add(fc.vmax) as *mut f32) = gm.v_max;
            *(base.add(fc.xoff) as *mut f32) = gm.x_offset;
            *(base.add(fc.yoff) as *mut f32) = gm.y_offset;
            *(base.add(fc.w) as *mut f32) = gm.width;
            *(base.add(fc.h) as *mut f32) = gm.height;
            *(base.add(fc.adv) as *mut f32) = gm.advance;
            let _ = (state.api.gchandle_new)(ch_obj, 1);
            seen_ids.insert(gid, true);
            combined.push((gid, ch_obj));
        }

        combined.sort_by_key(|x| x.0);
        let new_arr = (state.api.array_new)(fc.bfc_class, combined.len());
        if !new_arr.is_null() {
            for (k, (_, obj_ptr)) in combined.iter().enumerate() {
                *((new_arr as *mut u8).add(0x20 + k * 8) as *mut *mut c_void) = *obj_ptr;
            }
            let _ = (state.api.gchandle_new)(new_arr, 1);
            *((font_obj as *mut u8).add(fc.off_other_chars) as *mut *mut c_void) = new_arr;
            candara_count += 1;
        }
    }
    candara_count
}

impl FontCharClassAndOffsets {
    #[inline]
    fn bfc_id_off(&self) -> usize {
        self.id
    }
}

unsafe fn patch_single_candara_material(
    state: &OriRuntimeState,
    mat: *mut c_void,
    main_tex_name_str: *mut c_void,
    txt_tex_name_str: *mut c_void,
) -> bool {
    if mat.is_null() || state.arabic_tex_ptr == 0 {
        return false;
    }
    if *((mat as *const usize).add(2)) == 0 {
        return false;
    }
    let tex_obj = state.arabic_tex_ptr as *mut c_void;
    let mut is_candara = false;

    let mut m_exc: *mut c_void = ptr::null_mut();
    let cur_main = (state.api.runtime_invoke)(
        state.mat_get_main_tex,
        mat,
        ptr::null_mut(),
        &mut m_exc,
    );
    if cur_main == tex_obj && m_exc.is_null() {
        return true;
    }
    if !cur_main.is_null() && m_exc.is_null() {
        let mut n_exc: *mut c_void = ptr::null_mut();
        let tn = (state.api.runtime_invoke)(
            state.obj_get_name,
            cur_main,
            ptr::null_mut(),
            &mut n_exc,
        );
        if n_exc.is_null() {
            if let Some(s) = il2cpp_str_to_rust(&state.api, tn) {
                if s.starts_with("candara_0 distance map") {
                    is_candara = true;
                }
            }
        }
    }

    if !is_candara && !state.mat_get_tex.is_null() && !txt_tex_name_str.is_null() {
        let mut g_args = [txt_tex_name_str];
        let mut g_exc: *mut c_void = ptr::null_mut();
        let cur_txt = (state.api.runtime_invoke)(
            state.mat_get_tex,
            mat,
            g_args.as_mut_ptr(),
            &mut g_exc,
        );
        if cur_txt == tex_obj && g_exc.is_null() {
            return true;
        }
        if !cur_txt.is_null() && g_exc.is_null() {
            let mut n_exc: *mut c_void = ptr::null_mut();
            let tn = (state.api.runtime_invoke)(
                state.obj_get_name,
                cur_txt,
                ptr::null_mut(),
                &mut n_exc,
            );
            if n_exc.is_null() {
                if let Some(s) = il2cpp_str_to_rust(&state.api, tn) {
                    if s.starts_with("candara_0 distance map") {
                        is_candara = true;
                    }
                }
            }
        }
    }

    if !is_candara {
        return false;
    }

    if !state.mat_set_main_tex.is_null() {
        let mut m_args = [tex_obj];
        let mut ms_exc: *mut c_void = ptr::null_mut();
        let _ = (state.api.runtime_invoke)(
            state.mat_set_main_tex,
            mat,
            m_args.as_mut_ptr(),
            &mut ms_exc,
        );
    }
    if !state.mat_set_tex.is_null() {
        if !main_tex_name_str.is_null() {
            let mut s_args = [main_tex_name_str, tex_obj];
            let mut s_exc: *mut c_void = ptr::null_mut();
            let _ = (state.api.runtime_invoke)(
                state.mat_set_tex,
                mat,
                s_args.as_mut_ptr(),
                &mut s_exc,
            );
        }
        if !txt_tex_name_str.is_null() {
            let mut s_args = [txt_tex_name_str, tex_obj];
            let mut s_exc: *mut c_void = ptr::null_mut();
            let _ = (state.api.runtime_invoke)(
                state.mat_set_tex,
                mat,
                s_args.as_mut_ptr(),
                &mut s_exc,
            );
        }
    }
    true
}

unsafe fn patch_textbox_own_renderers(state: &OriRuntimeState, this_box: *mut c_void) {
    let known_main = MAIN_THREAD_ID.load(Ordering::Acquire);
    if known_main == 0 || GetCurrentThreadId() as usize != known_main {
        return;
    }
    if !FONT_INJECTED.load(Ordering::Acquire) || state.arabic_tex_ptr == 0 || this_box.is_null() {
        return;
    }
    if *((this_box as *const usize).add(2)) == 0 {
        return;
    }
    let Some(r_off) = state.offsets.tb_renderers else {
        return;
    };
    if state.renderer_get_shared_mat.is_null() {
        return;
    }
    let arr = *((this_box as *const u8).add(r_off) as *const *mut c_void);
    if arr.is_null() {
        return;
    }
    let arr_len = (*((arr as *const u8).add(0x18) as *const u32) as usize).min(16);
    if arr_len == 0 {
        return;
    }
    let main_tex_name_str = make_pinned_il2cpp_str(state, "_MainTex", &state.pinned_logical_strings);
    let txt_tex_name_str = make_pinned_il2cpp_str(state, "_TxtTexture", &state.pinned_logical_strings);

    for idx in 0..arr_len {
        let r = *((arr as *const u8).add(0x20 + idx * 8) as *const *mut c_void);
        if r.is_null() || *((r as *const usize).add(2)) == 0 {
            continue;
        }
        let mut r_exc: *mut c_void = ptr::null_mut();
        let mat = (state.api.runtime_invoke)(
            state.renderer_get_shared_mat,
            r,
            ptr::null_mut(),
            &mut r_exc,
        );
        if !mat.is_null() && r_exc.is_null() {
            let _ = patch_single_candara_material(state, mat, main_tex_name_str, txt_tex_name_str);
        }
    }
}

unsafe fn scan_and_patch_candara_materials(state: &OriRuntimeState) -> usize {
    if state.arabic_tex_ptr == 0 || state.mat_type_obj.is_null() {
        return 0;
    }
    let mut find_args = [state.mat_type_obj];
    let mut exc: *mut c_void = ptr::null_mut();
    let mats_arr = (state.api.runtime_invoke)(
        state.res_find_all,
        ptr::null_mut(),
        find_args.as_mut_ptr(),
        &mut exc,
    );
    if mats_arr.is_null() || !exc.is_null() {
        return 0;
    }

    let main_tex_name_str = make_pinned_il2cpp_str(state, "_MainTex", &state.pinned_logical_strings);
    let txt_tex_name_str = make_pinned_il2cpp_str(state, "_TxtTexture", &state.pinned_logical_strings);
    let arr_len = *((mats_arr as *const u8).add(0x18) as *const u32) as usize;
    let mut total_mats = 0usize;

    for idx in 0..arr_len {
        let mat = *((mats_arr as *const u8).add(0x20 + idx * 8) as *const *mut c_void);
        if patch_single_candara_material(state, mat, main_tex_name_str, txt_tex_name_str) {
            total_mats += 1;
        }
    }
    total_mats
}

unsafe fn ensure_main_thread_font_injected(state: &OriRuntimeState) {
    let cur_tid = GetCurrentThreadId() as usize;
    let known_main = MAIN_THREAD_ID.load(Ordering::Acquire);
    if known_main != 0 && cur_tid != known_main {
        return;
    }

    if IN_MAIN_THREAD_SETUP.swap(true, Ordering::AcqRel) {
        return;
    }

    if known_main == 0 {
        if let Some(tcur) = state.api.thread_current {
            if tcur().is_null() {
                IN_MAIN_THREAD_SETUP.store(false, Ordering::Release);
                return;
            }
        }
        let mut m_exc: *mut c_void = ptr::null_mut();
        let is_main_box = (state.api.runtime_invoke)(
            state.obj_is_main_thread,
            ptr::null_mut(),
            ptr::null_mut(),
            &mut m_exc,
        );
        if is_main_box.is_null() || !m_exc.is_null() {
            IN_MAIN_THREAD_SETUP.store(false, Ordering::Release);
            return;
        }
        let is_main = *((is_main_box as *const u8).add(0x10));
        if is_main == 0 {
            IN_MAIN_THREAD_SETUP.store(false, Ordering::Release);
            return;
        }
        MAIN_THREAD_ID.store(cur_tid, Ordering::Release);
    }

    if !FONT_INJECTED.load(Ordering::Acquire) {
        let mut tex_ok = state.arabic_tex_ptr != 0;
        if !tex_ok && !state.tex2d_class.is_null() && !state.tex2d_ctor4.is_null() {
            let tex_obj = (state.api.object_new)(state.tex2d_class);
            if !tex_obj.is_null() {
                let mut w: i32 = ATLAS_DIM as i32;
                let mut h: i32 = ATLAS_DIM as i32;
                let mut fmt: i32 = 1; // TextureFormat.Alpha8
                let mut mip: u8 = 0;  // mipChain = false
                let mut ctor_args = [
                    &mut w as *mut i32 as *mut c_void,
                    &mut h as *mut i32 as *mut c_void,
                    &mut fmt as *mut i32 as *mut c_void,
                    &mut mip as *mut u8 as *mut c_void,
                ];
                let mut c_exc: *mut c_void = ptr::null_mut();
                let _ = (state.api.runtime_invoke)(
                    state.tex2d_ctor4,
                    tex_obj,
                    ctor_args.as_mut_ptr(),
                    &mut c_exc,
                );
                if c_exc.is_null() && !state.tex2d_load_raw.is_null() && !state.tex2d_apply.is_null() {
                    let mut buf_ptr: isize = state.atlas_bytes.as_ptr() as isize;
                    let mut buf_sz: i32 = state.atlas_bytes.len() as i32;
                    let mut raw_args = [
                        &mut buf_ptr as *mut isize as *mut c_void,
                        &mut buf_sz as *mut i32 as *mut c_void,
                    ];
                    let mut r_exc: *mut c_void = ptr::null_mut();
                    let _ = (state.api.runtime_invoke)(
                        state.tex2d_load_raw,
                        tex_obj,
                        raw_args.as_mut_ptr(),
                        &mut r_exc,
                    );
                    if r_exc.is_null() {
                        let mut up_mip: u8 = 0;
                        let mut no_read: u8 = 0;
                        let mut app_args = [
                            &mut up_mip as *mut u8 as *mut c_void,
                            &mut no_read as *mut u8 as *mut c_void,
                        ];
                        let mut a_exc: *mut c_void = ptr::null_mut();
                        let _ = (state.api.runtime_invoke)(
                            state.tex2d_apply,
                            tex_obj,
                            app_args.as_mut_ptr(),
                            &mut a_exc,
                        );
                        if a_exc.is_null() {
                            let name_str = make_pinned_il2cpp_str(
                                state,
                                "UGL_Candara_Arabic_SDF",
                                &state.pinned_logical_strings,
                            );
                            if !name_str.is_null() {
                                let mut s_args = [name_str];
                                let mut s_exc: *mut c_void = ptr::null_mut();
                                let _ = (state.api.runtime_invoke)(
                                    state.obj_set_name,
                                    tex_obj,
                                    s_args.as_mut_ptr(),
                                    &mut s_exc,
                                );
                            }
                            if !state.obj_set_hide_flags.is_null() {
                                let mut hf: i32 = 32; // HideFlags.DontUnloadUnusedAsset
                                let mut h_args = [&mut hf as *mut i32 as *mut c_void];
                                let mut h_exc: *mut c_void = ptr::null_mut();
                                let _ = (state.api.runtime_invoke)(
                                    state.obj_set_hide_flags,
                                    tex_obj,
                                    h_args.as_mut_ptr(),
                                    &mut h_exc,
                                );
                            }
                            let _ = (state.api.gchandle_new)(tex_obj, 1);
                            let mut_state = &*state as *const OriRuntimeState as *mut OriRuntimeState;
                            (*mut_state).arabic_tex_ptr = tex_obj as usize;
                            tex_ok = true;
                        }
                    }
                }
            }
        }

        if tex_ok {
            let mut fonts_n = 0usize;
            if let Some(ref cc) = state.cc_font {
                fonts_n += patch_bitmap_font_instances(state, cc);
            }
            if let Some(ref mui) = state.mui_font {
                fonts_n += patch_bitmap_font_instances(state, mui);
            }
            let mats_n = scan_and_patch_candara_materials(state);
            LAST_MATERIAL_SCAN_MS.store(GetTickCount64() as usize, Ordering::Relaxed);
            FONT_INJECTED.store(true, Ordering::Release);
            write_ori_heartbeat(
                &state.game_root,
                &format!(
                    "ori_il2cpp_active:glyphs={}:fonts={}:mats={}",
                    state.glyph_metrics.len(),
                    fonts_n,
                    mats_n
                ),
            );
        }
    }

    IN_MAIN_THREAD_SETUP.store(false, Ordering::Release);
}

unsafe fn ensure_post_settext_synced(
    state: &OriRuntimeState,
    this_box: *mut c_void,
    is_catlike: bool,
) {
    let known_main = MAIN_THREAD_ID.load(Ordering::Acquire);
    if known_main == 0 || GetCurrentThreadId() as usize != known_main {
        return;
    }
    if !FONT_INJECTED.load(Ordering::Acquire) {
        return;
    }
    if IN_MAIN_THREAD_SETUP.swap(true, Ordering::AcqRel) {
        return;
    }
    if is_catlike {
        patch_textbox_own_renderers(state, this_box);
    }
    let _ = SETTEXT_COUNTER.fetch_add(1, Ordering::Relaxed);
    let now_ms = GetTickCount64() as usize;
    let last_ms = LAST_MATERIAL_SCAN_MS.load(Ordering::Relaxed);
    if now_ms.wrapping_sub(last_ms) >= 3000 {
        LAST_MATERIAL_SCAN_MS.store(now_ms, Ordering::Relaxed);
        if let Some(ref cc) = state.cc_font {
            let _ = patch_bitmap_font_instances(state, cc);
        }
        if let Some(ref mui) = state.mui_font {
            let _ = patch_bitmap_font_instances(state, mui);
        }
        let _ = scan_and_patch_candara_materials(state);
    }
    IN_MAIN_THREAD_SETUP.store(false, Ordering::Release);
}

unsafe fn transform_settext_input(
    state: &OriRuntimeState,
    this_box: *mut c_void,
    str_ptr: *mut c_void,
    is_catlike: bool,
) -> *mut c_void {
    let Some(mut text) = il2cpp_str_to_rust(&state.api, str_ptr) else {
        return str_ptr;
    };

    if !contains_logical_arabic(&text) {
        if let Some(ar) = lookup_logical_arabic(state, &text) {
            text = ar;
        } else {
            return str_ptr;
        }
    }

    // Compute available em width for logical word wrapping when WrapText applies
    let max_em = if !this_box.is_null() {
        let base = this_box as *const u8;
        let (off_w, off_pl, off_pr, off_sz, off_wrap, off_align) = if is_catlike {
            (
                state.offsets.tb_width,
                state.offsets.tb_pad_left,
                state.offsets.tb_pad_right,
                state.offsets.tb_size,
                state.offsets.tb_wrap,
                state.offsets.tb_alignment,
            )
        } else {
            (
                state.offsets.mut_width,
                state.offsets.mut_pad_left,
                state.offsets.mut_pad_right,
                state.offsets.mut_size,
                None,
                state.offsets.mut_alignment,
            )
        };

        let mut wrap_enabled = true;
        if let Some(ow) = off_wrap {
            if *base.add(ow) == 0 {
                wrap_enabled = false;
            }
        }

        if let (Some(w_off), Some(pl_off), Some(pr_off), Some(sz_off)) =
            (off_w, off_pl, off_pr, off_sz)
        {
            let width = *(base.add(w_off) as *const f32);
            let pad_l = *(base.add(pl_off) as *const f32);
            let pad_r = *(base.add(pr_off) as *const f32);
            let size = *(base.add(sz_off) as *const f32);

            if let Some(al_off) = off_align {
                let align = *(base.add(al_off) as *const i32);
                if align == 0 && width > 0.05 {
                    *((this_box as *mut u8).add(al_off) as *mut i32) = 2; // AlignmentMode.Right
                }
            }

            let avail = width - pad_l - pad_r;
            if wrap_enabled && avail > 0.05 && size > 0.001 {
                Some((avail / size) * 0.90)
            } else {
                None
            }
        } else {
            None
        }
    } else {
        None
    };

    let shaped_vis = shape_and_wrap_ori_visual_rtl(&text, max_em, &state.advances);
    let out_ptr = make_pinned_il2cpp_str(state, &shaped_vis, &state.pinned_wrapped_strings);
    if out_ptr.is_null() {
        str_ptr
    } else {
        out_ptr
    }
}

unsafe extern "C" fn hook_cc_textbox_set_text(
    this_box: *mut c_void,
    str_ptr: *mut c_void,
    method: *const c_void,
) {
    let mut final_str = str_ptr;
    if let Some(state) = ORI_STATE.get() {
        ensure_main_thread_font_injected(state);
        final_str = transform_settext_input(state, this_box, str_ptr, true);
    }
    let orig_addr = ORIG_CC_SETTEXT.load(Ordering::Acquire);
    let orig_fn: unsafe extern "C" fn(*mut c_void, *mut c_void, *const c_void) =
        std::mem::transmute(orig_addr);
    orig_fn(this_box, final_str, method);
    if let Some(state) = ORI_STATE.get() {
        ensure_post_settext_synced(state, this_box, true);
    }
}

unsafe extern "C" fn hook_mui_text_set_text(
    this_box: *mut c_void,
    str_ptr: *mut c_void,
    method: *const c_void,
) {
    let mut final_str = str_ptr;
    if let Some(state) = ORI_STATE.get() {
        ensure_main_thread_font_injected(state);
        final_str = transform_settext_input(state, this_box, str_ptr, false);
    }
    let orig_addr = ORIG_MUI_SETTEXT.load(Ordering::Acquire);
    let orig_fn: unsafe extern "C" fn(*mut c_void, *mut c_void, *const c_void) =
        std::mem::transmute(orig_addr);
    orig_fn(this_box, final_str, method);
    if let Some(state) = ORI_STATE.get() {
        ensure_post_settext_synced(state, this_box, false);
    }
}

unsafe fn find_nested_class(
    api: &Il2CppApi,
    outer_cls: *mut c_void,
    nested_name: &str,
) -> *mut c_void {
    if outer_cls.is_null() {
        return ptr::null_mut();
    }
    let mut iter: *mut c_void = ptr::null_mut();
    loop {
        let nested = (api.class_get_nested_types)(outer_cls, &mut iter);
        if nested.is_null() {
            break;
        }
        let n_ptr = (api.class_get_name)(nested);
        if !n_ptr.is_null() {
            let n_str = std::ffi::CStr::from_ptr(n_ptr).to_string_lossy();
            if n_str == nested_name {
                return nested;
            }
        }
    }
    ptr::null_mut()
}

unsafe fn find_class_across_assemblies(
    api: &Il2CppApi,
    domain: *mut c_void,
    namespace: &str,
    name: &str,
) -> *mut c_void {
    let mut count = 0usize;
    let asms = (api.domain_get_assemblies)(domain, &mut count);
    if asms.is_null() || count == 0 {
        return ptr::null_mut();
    }
    let Ok(c_ns) = CString::new(namespace) else {
        return ptr::null_mut();
    };
    let Ok(c_nm) = CString::new(name) else {
        return ptr::null_mut();
    };
    for i in 0..count {
        let asm = *asms.add(i);
        if asm.is_null() {
            continue;
        }
        let img = (api.assembly_get_image)(asm);
        if img.is_null() {
            continue;
        }
        let img_name_ptr = (api.image_get_name)(img);
        if img_name_ptr.is_null() {
            continue;
        }
        let img_name = std::ffi::CStr::from_ptr(img_name_ptr).to_string_lossy();
        if !(img_name.eq_ignore_ascii_case("__mainwisp.dll")
            || img_name.eq_ignore_ascii_case("unityengine.coremodule.dll")
            || img_name.eq_ignore_ascii_case("assembly-csharp.dll"))
        {
            continue;
        }
        let klass = (api.class_from_name)(img, c_ns.as_ptr(), c_nm.as_ptr());
        if !klass.is_null() {
            return klass;
        }
    }
    ptr::null_mut()
}

unsafe fn find_method_with_signature(
    api: &Il2CppApi,
    klass: *mut c_void,
    name: &str,
    argc: u32,
    param0_type_contains: Option<&str>,
    param_name_match: Option<(u32, &str)>,
) -> *mut c_void {
    if klass.is_null() {
        return ptr::null_mut();
    }
    let mut iter: *mut c_void = ptr::null_mut();
    loop {
        let m = (api.class_get_methods)(klass, &mut iter);
        if m.is_null() {
            break;
        }
        let m_name_ptr = (api.method_get_name)(m);
        if m_name_ptr.is_null() {
            continue;
        }
        let m_name = std::ffi::CStr::from_ptr(m_name_ptr).to_string_lossy();
        if m_name != name {
            continue;
        }
        if (api.method_get_param_count)(m) != argc {
            continue;
        }
        if let Some(sub) = param0_type_contains {
            if argc == 0 {
                continue;
            }
            let ptype = (api.method_get_param)(m, 0);
            if ptype.is_null() {
                continue;
            }
            let tname_ptr = (api.type_get_name)(ptype);
            if tname_ptr.is_null() {
                continue;
            }
            let tname = std::ffi::CStr::from_ptr(tname_ptr as *const i8)
                .to_string_lossy()
                .into_owned();
            if let Some(free) = api.free_fn {
                free(tname_ptr);
            }
            let matched = if sub == "String" {
                tname == "System.String"
                    || tname == "System.String&"
                    || (tname.contains("String") && !tname.contains("Builder"))
            } else {
                tname.contains(sub)
            };
            if !matched {
                continue;
            }
        }
        if let (Some((pidx, pname_exp)), Some(get_pname)) = (param_name_match, api.method_get_param_name) {
            if pidx >= argc {
                continue;
            }
            let p_ptr = get_pname(m, pidx);
            if p_ptr.is_null() {
                continue;
            }
            let p_str = std::ffi::CStr::from_ptr(p_ptr).to_string_lossy();
            if p_str != pname_exp {
                continue;
            }
        }
        return m;
    }
    ptr::null_mut()
}

unsafe fn field_offset(api: &Il2CppApi, klass: *mut c_void, name: &str) -> Option<usize> {
    if klass.is_null() {
        return None;
    }
    let Ok(c_name) = CString::new(name) else {
        return None;
    };
    let f = (api.class_get_field_from_name)(klass, c_name.as_ptr());
    if f.is_null() {
        None
    } else {
        Some((api.field_get_offset)(f))
    }
}

unsafe fn write_abs_jump_x64(dst: *mut u8, target: usize) {
    // FF 25 00 00 00 00 <8-byte addr> (14 bytes, rax-clean)
    *dst = 0xFF;
    *dst.add(1) = 0x25;
    *(dst.add(2) as *mut u32) = 0;
    *(dst.add(6) as *mut u64) = target as u64;
}

unsafe fn alloc_trampoline_slot(bytes_needed: usize) -> Option<*mut u8> {
    let mut guard = TRAMPOLINE_POOL.lock().ok()?;
    let (mut base, mut used) = guard.unwrap_or((0, 0));
    if base == 0 || used + bytes_needed > 4096 {
        let mem = VirtualAlloc(ptr::null_mut(), 4096, MEM_COMMIT | MEM_RESERVE, PAGE_EXECUTE_READWRITE);
        if mem.is_null() {
            return None;
        }
        base = mem as usize;
        used = 0;
    }
    let slot = (base + used) as *mut u8;
    *guard = Some((base, used + bytes_needed));
    Some(slot)
}

unsafe fn install_direct_jump(target_fn: *mut c_void, hook_fn: usize) -> bool {
    if target_fn.is_null() {
        return false;
    }
    let mut old_prot = 0u32;
    if VirtualProtect(target_fn, 32, PAGE_EXECUTE_READWRITE, &mut old_prot) == 0 {
        return false;
    }
    write_abs_jump_x64(target_fn as *mut u8, hook_fn);
    let _ = VirtualProtect(target_fn, 32, old_prot, &mut old_prot);
    let _ = FlushInstructionCache(GetCurrentProcess(), target_fn, 32);
    true
}

unsafe fn install_16byte_trampoline_hook(
    target_fn: *mut c_void,
    hook_fn: usize,
    expected_prefix8: u64,
    out_orig: &AtomicUsize,
) -> bool {
    if target_fn.is_null() {
        return false;
    }
    let first8 = std::ptr::read_unaligned(target_fn as *const u64);
    if first8 != expected_prefix8 {
        return false;
    }
    let Some(tramp) = alloc_trampoline_slot(32) else {
        return false;
    };
    ptr::copy_nonoverlapping(target_fn as *const u8, tramp, 16);
    write_abs_jump_x64(tramp.add(16), (target_fn as usize) + 16);
    let _ = FlushInstructionCache(GetCurrentProcess(), tramp as *const c_void, 32);
    out_orig.store(tramp as usize, Ordering::Release);

    let mut old_prot = 0u32;
    if VirtualProtect(target_fn, 32, PAGE_EXECUTE_READWRITE, &mut old_prot) == 0 {
        return false;
    }
    let dst = target_fn as *mut u8;
    write_abs_jump_x64(dst, hook_fn);
    *dst.add(14) = 0x90;
    *dst.add(15) = 0x90;
    let _ = VirtualProtect(target_fn, 32, old_prot, &mut old_prot);
    let _ = FlushInstructionCache(GetCurrentProcess(), target_fn, 32);
    true
}

unsafe fn build_font_char_descriptors(
    api: &Il2CppApi,
    domain: *mut c_void,
    ns: &str,
) -> Option<FontCharClassAndOffsets> {
    let bf_class = find_class_across_assemblies(api, domain, ns, "BitmapFont");
    let bfc_class = find_class_across_assemblies(api, domain, ns, "BitmapFontChar");
    if bf_class.is_null() || bfc_class.is_null() {
        return None;
    }
    Some(FontCharClassAndOffsets {
        bf_class,
        bfc_class,
        off_other_chars: field_offset(api, bf_class, "otherChars")?,
        id: field_offset(api, bfc_class, "id")?,
        emoji: field_offset(api, bfc_class, "emoji")?,
        umin: field_offset(api, bfc_class, "uMin")?,
        umax: field_offset(api, bfc_class, "uMax")?,
        vmin: field_offset(api, bfc_class, "vMin")?,
        vmax: field_offset(api, bfc_class, "vMax")?,
        xoff: field_offset(api, bfc_class, "xOffset")?,
        yoff: field_offset(api, bfc_class, "yOffset")?,
        w: field_offset(api, bfc_class, "width")?,
        h: field_offset(api, bfc_class, "height")?,
        adv: field_offset(api, bfc_class, "advance")?,
    })
}

pub fn run_ori_il2cpp_worker(game_root: PathBuf) {
    let tsv_path = game_root
        .join("UGL_Arabic_Localization")
        .join("arabic_runtime_table.tsv");
    if !tsv_path.is_file() {
        return;
    }

    write_ori_heartbeat(&game_root, "ori_initializing");
    let (eng_to_ar_exact, eng_to_ar_ci, eng_to_ar_stripped) = load_ori_translation_maps(&tsv_path);
    if eng_to_ar_exact.is_empty() {
        write_ori_heartbeat(&game_root, "ori_empty_tsv");
        return;
    }

    let Ok((atlas_bytes, glyph_metrics)) = build_candara_arabic_sdf_atlas(&game_root) else {
        write_ori_heartbeat(&game_root, "ori_atlas_build_failed");
        return;
    };

    let mut advances = HashMap::with_capacity(glyph_metrics.len() + 4);
    for gm in &glyph_metrics {
        advances.insert(gm.id, gm.advance);
    }
    advances.insert(0x20, 0.22);
    write_ori_heartbeat(
        &game_root,
        &format!("ori_atlas_ready:{}:{}", eng_to_ar_exact.len(), glyph_metrics.len()),
    );

    unsafe {
        let ga_wide: Vec<u16> = "GameAssembly.dll\0".encode_utf16().collect();
        let mut ga_mod: *mut c_void = ptr::null_mut();
        for _ in 0..400 {
            ga_mod = GetModuleHandleW(ga_wide.as_ptr());
            if !ga_mod.is_null() {
                break;
            }
            std::thread::sleep(Duration::from_millis(60));
        }
        if ga_mod.is_null() {
            return;
        }

        macro_rules! resolve_il2cpp {
            ($name:literal) => {{
                let p = GetProcAddress(ga_mod, concat!($name, "\0").as_ptr());
                if p.is_null() {
                    write_ori_heartbeat(&game_root, concat!("missing_export:", $name));
                    return;
                }
                std::mem::transmute(p)
            }};
        }

        let p_free = GetProcAddress(ga_mod, b"il2cpp_free\0".as_ptr());
        let p_detach = GetProcAddress(ga_mod, b"il2cpp_thread_detach\0".as_ptr());
        let p_pname = GetProcAddress(ga_mod, b"il2cpp_method_get_param_name\0".as_ptr());
        let p_tcur = GetProcAddress(ga_mod, b"il2cpp_thread_current\0".as_ptr());

        let api = Il2CppApi {
            domain_get: resolve_il2cpp!("il2cpp_domain_get"),
            thread_current: if p_tcur.is_null() { None } else { Some(std::mem::transmute(p_tcur)) },
            thread_attach: resolve_il2cpp!("il2cpp_thread_attach"),
            thread_detach: if p_detach.is_null() { None } else { Some(std::mem::transmute(p_detach)) },
            domain_get_assemblies: resolve_il2cpp!("il2cpp_domain_get_assemblies"),
            assembly_get_image: resolve_il2cpp!("il2cpp_assembly_get_image"),
            image_get_name: resolve_il2cpp!("il2cpp_image_get_name"),
            class_from_name: resolve_il2cpp!("il2cpp_class_from_name"),
            class_get_nested_types: resolve_il2cpp!("il2cpp_class_get_nested_types"),
            class_get_name: resolve_il2cpp!("il2cpp_class_get_name"),
            class_get_methods: resolve_il2cpp!("il2cpp_class_get_methods"),
            method_get_name: resolve_il2cpp!("il2cpp_method_get_name"),
            method_get_param_count: resolve_il2cpp!("il2cpp_method_get_param_count"),
            method_get_param_name: if p_pname.is_null() { None } else { Some(std::mem::transmute(p_pname)) },
            method_get_param: resolve_il2cpp!("il2cpp_method_get_param"),
            type_get_name: resolve_il2cpp!("il2cpp_type_get_name"),
            type_get_object: resolve_il2cpp!("il2cpp_type_get_object"),
            class_get_type: resolve_il2cpp!("il2cpp_class_get_type"),
            class_get_field_from_name: resolve_il2cpp!("il2cpp_class_get_field_from_name"),
            field_get_offset: resolve_il2cpp!("il2cpp_field_get_offset"),
            object_new: resolve_il2cpp!("il2cpp_object_new"),
            runtime_object_init: resolve_il2cpp!("il2cpp_runtime_object_init"),
            runtime_invoke: resolve_il2cpp!("il2cpp_runtime_invoke"),
            array_new: resolve_il2cpp!("il2cpp_array_new"),
            string_new_utf16: resolve_il2cpp!("il2cpp_string_new_utf16"),
            string_length: resolve_il2cpp!("il2cpp_string_length"),
            string_chars: resolve_il2cpp!("il2cpp_string_chars"),
            gchandle_new: resolve_il2cpp!("il2cpp_gchandle_new"),
            free_fn: if p_free.is_null() { None } else { Some(std::mem::transmute(p_free)) },
        };

        let mut domain: *mut c_void = ptr::null_mut();
        for _ in 0..400 {
            domain = (api.domain_get)();
            if !domain.is_null() {
                let mut asm_count = 0usize;
                let asms = (api.domain_get_assemblies)(domain, &mut asm_count);
                if !asms.is_null() && asm_count >= 89 {
                    break;
                }
            }
            std::thread::sleep(Duration::from_millis(60));
        }
        if domain.is_null() {
            return;
        }

        // Let Unity finish early main-thread bootstrapper type initialization before thread_attach
        std::thread::sleep(Duration::from_millis(1200));
        let attached_thread = (api.thread_attach)(domain);

        // Wait until UnityEngine & __mainWisp assemblies are queryable safely
        let mut msg_item_cls: *mut c_void = ptr::null_mut();
        let mut cc_tb_cls: *mut c_void = ptr::null_mut();
        for _ in 0..400 {
            let tmp_cls = find_class_across_assemblies(&api, domain, "", "TranslatedMessageProvider");
            msg_item_cls = find_nested_class(&api, tmp_cls, "MessageItem");
            if msg_item_cls.is_null() {
                msg_item_cls = find_class_across_assemblies(&api, domain, "", "MessageItem");
            }
            cc_tb_cls = find_class_across_assemblies(&api, domain, "CatlikeCoding.TextBox", "TextBox");
            if !msg_item_cls.is_null() && !cc_tb_cls.is_null() {
                break;
            }
            std::thread::sleep(Duration::from_millis(60));
        }
        if msg_item_cls.is_null() || cc_tb_cls.is_null() {
            write_ori_heartbeat(
                &game_root,
                &format!(
                    "ori_classes_not_found:msg_item={}:cc_tb={}",
                    !msg_item_cls.is_null(),
                    !cc_tb_cls.is_null()
                ),
            );
            if let Some(detach) = api.thread_detach {
                if !attached_thread.is_null() {
                    detach(attached_thread);
                }
            }
            return;
        }

        let mui_text_cls = find_class_across_assemblies(&api, domain, "Moon.UI", "Text");
        let obj_cls = find_class_across_assemblies(&api, domain, "UnityEngine", "Object");
        let res_cls = find_class_across_assemblies(&api, domain, "UnityEngine", "Resources");
        let tex2d_cls = find_class_across_assemblies(&api, domain, "UnityEngine", "Texture2D");
        let mat_cls = find_class_across_assemblies(&api, domain, "UnityEngine", "Material");
        let renderer_cls = find_class_across_assemblies(&api, domain, "UnityEngine", "Renderer");

        let obj_is_main_thread = find_method_with_signature(&api, obj_cls, "CurrentThreadIsMainThread", 0, None, None);
        let obj_get_name = find_method_with_signature(&api, obj_cls, "get_name", 0, None, None);
        let obj_set_name = find_method_with_signature(&api, obj_cls, "set_name", 1, None, None);
        let obj_set_hide_flags = find_method_with_signature(&api, obj_cls, "set_hideFlags", 1, None, None);
        let res_find_all = find_method_with_signature(&api, res_cls, "FindObjectsOfTypeAll", 1, Some("Type"), None);

        let tex2d_ctor4 = find_method_with_signature(&api, tex2d_cls, ".ctor", 4, None, Some((2, "textureFormat")))
            .or_null_fallback(|| find_method_with_signature(&api, tex2d_cls, ".ctor", 4, None, Some((2, "mipChain"))));
        let tex2d_load_raw = find_method_with_signature(&api, tex2d_cls, "LoadRawTextureData", 2, None, Some((1, "size")));
        let tex2d_apply = find_method_with_signature(&api, tex2d_cls, "Apply", 2, None, None);

        let mat_get_main_tex = find_method_with_signature(&api, mat_cls, "get_mainTexture", 0, None, None);
        let mat_set_main_tex = find_method_with_signature(&api, mat_cls, "set_mainTexture", 1, None, None);
        let mat_get_tex = find_method_with_signature(&api, mat_cls, "GetTexture", 1, Some("String"), None);
        let mat_set_tex = find_method_with_signature(&api, mat_cls, "SetTexture", 2, Some("String"), None);
        let renderer_get_shared_mat = find_method_with_signature(&api, renderer_cls, "get_sharedMaterial", 0, None, None);

        let mat_type_obj = if !mat_cls.is_null() {
            let tptr = (api.class_get_type)(mat_cls);
            if tptr.is_null() { ptr::null_mut() } else { (api.type_get_object)(tptr) }
        } else {
            ptr::null_mut()
        };

        let cc_font = build_font_char_descriptors(&api, domain, "CatlikeCoding.TextBox");
        let mui_font = build_font_char_descriptors(&api, domain, "Moon.UI");

        let offsets = OriFieldOffsets {
            tb_width: field_offset(&api, cc_tb_cls, "width"),
            tb_pad_left: field_offset(&api, cc_tb_cls, "paddingLeft"),
            tb_pad_right: field_offset(&api, cc_tb_cls, "paddingRight"),
            tb_size: field_offset(&api, cc_tb_cls, "size"),
            tb_wrap: field_offset(&api, cc_tb_cls, "WrapText"),
            tb_alignment: field_offset(&api, cc_tb_cls, "alignment"),
            tb_renderers: field_offset(&api, cc_tb_cls, "renderers"),

            mut_width: field_offset(&api, mui_text_cls, "width"),
            mut_pad_left: field_offset(&api, mui_text_cls, "paddingLeft"),
            mut_pad_right: field_offset(&api, mui_text_cls, "paddingRight"),
            mut_size: field_offset(&api, mui_text_cls, "size"),
            mut_alignment: field_offset(&api, mui_text_cls, "alignment"),

            bf_cc_other_chars: cc_font.as_ref().map(|x| x.off_other_chars),
            bf_mui_other_chars: mui_font.as_ref().map(|x| x.off_other_chars),

            bfc_cc_id: cc_font.as_ref().map(|x| x.id).unwrap_or(0),
            bfc_cc_emoji: cc_font.as_ref().map(|x| x.emoji).unwrap_or(0),
            bfc_cc_umin: cc_font.as_ref().map(|x| x.umin).unwrap_or(0),
            bfc_cc_umax: cc_font.as_ref().map(|x| x.umax).unwrap_or(0),
            bfc_cc_vmin: cc_font.as_ref().map(|x| x.vmin).unwrap_or(0),
            bfc_cc_vmax: cc_font.as_ref().map(|x| x.vmax).unwrap_or(0),
            bfc_cc_xoff: cc_font.as_ref().map(|x| x.xoff).unwrap_or(0),
            bfc_cc_yoff: cc_font.as_ref().map(|x| x.yoff).unwrap_or(0),
            bfc_cc_w: cc_font.as_ref().map(|x| x.w).unwrap_or(0),
            bfc_cc_h: cc_font.as_ref().map(|x| x.h).unwrap_or(0),
            bfc_cc_adv: cc_font.as_ref().map(|x| x.adv).unwrap_or(0),

            bfc_mui_id: mui_font.as_ref().map(|x| x.id).unwrap_or(0),
            bfc_mui_emoji: mui_font.as_ref().map(|x| x.emoji).unwrap_or(0),
            bfc_mui_umin: mui_font.as_ref().map(|x| x.umin).unwrap_or(0),
            bfc_mui_umax: mui_font.as_ref().map(|x| x.umax).unwrap_or(0),
            bfc_mui_vmin: mui_font.as_ref().map(|x| x.vmin).unwrap_or(0),
            bfc_mui_vmax: mui_font.as_ref().map(|x| x.vmax).unwrap_or(0),
            bfc_mui_xoff: mui_font.as_ref().map(|x| x.xoff).unwrap_or(0),
            bfc_mui_yoff: mui_font.as_ref().map(|x| x.yoff).unwrap_or(0),
            bfc_mui_w: mui_font.as_ref().map(|x| x.w).unwrap_or(0),
            bfc_mui_h: mui_font.as_ref().map(|x| x.h).unwrap_or(0),
            bfc_mui_adv: mui_font.as_ref().map(|x| x.adv).unwrap_or(0),
        };

        let m_msg = find_method_with_signature(&api, msg_item_cls, "Message", 1, None, None);
        let m_desc = find_method_with_signature(&api, msg_item_cls, "GetDescriptor", 1, None, None);
        let m_cc_set = find_method_with_signature(&api, cc_tb_cls, "SetText", 1, Some("String"), None);
        let m_mui_set = find_method_with_signature(&api, mui_text_cls, "SetText", 1, Some("String"), None);

        let _ = ORI_STATE.set(OriRuntimeState {
            api,
            eng_to_ar_exact,
            eng_to_ar_ci,
            eng_to_ar_stripped,
            atlas_bytes,
            glyph_metrics,
            advances,
            offsets,
            obj_is_main_thread,
            obj_get_name,
            obj_set_name,
            obj_set_hide_flags,
            res_find_all,
            tex2d_class: tex2d_cls,
            tex2d_ctor4,
            tex2d_load_raw,
            tex2d_apply,
            mat_type_obj,
            mat_get_main_tex,
            mat_set_main_tex,
            mat_get_tex,
            mat_set_tex,
            renderer_get_shared_mat,
            cc_font,
            mui_font,
            arabic_tex_ptr: 0,
            pinned_wrapped_strings: Mutex::new(HashMap::new()),
            pinned_logical_strings: Mutex::new(HashMap::new()),
            game_root: game_root.clone(),
        });

        let ptr_of = |mi: *mut c_void| -> *mut c_void {
            if mi.is_null() { ptr::null_mut() } else { *(mi as *const *mut c_void) }
        };

        let mut hooks_ok = 0usize;
        if install_direct_jump(ptr_of(m_msg), hook_message_item_message as usize) {
            hooks_ok += 1;
        }
        // MessageItem.GetDescriptor prologue: 4C 8B DC 57 48 83 EC 50 -> LE u64 0x50EC834857DC8B4C
        if install_16byte_trampoline_hook(
            ptr_of(m_desc),
            hook_message_item_get_descriptor as usize,
            0x50EC_8348_57DC_8B4Cu64,
            &ORIG_GET_DESCRIPTOR,
        ) {
            hooks_ok += 1;
        }
        // SetText(string) prologue: 4C 8B DC 57 48 83 EC 40 -> LE u64 0x40EC834857DC8B4C
        if install_16byte_trampoline_hook(
            ptr_of(m_cc_set),
            hook_cc_textbox_set_text as usize,
            0x40EC_8348_57DC_8B4Cu64,
            &ORIG_CC_SETTEXT,
        ) {
            hooks_ok += 1;
        }
        if install_16byte_trampoline_hook(
            ptr_of(m_mui_set),
            hook_mui_text_set_text as usize,
            0x40EC_8348_57DC_8B4Cu64,
            &ORIG_MUI_SETTEXT,
        ) {
            hooks_ok += 1;
        }

        write_ori_heartbeat(&game_root, &format!("ori_hooks_installed:{}", hooks_ok));

        if let Some(state) = ORI_STATE.get() {
            if let Some(detach) = state.api.thread_detach {
                if !attached_thread.is_null() {
                    detach(attached_thread);
                }
            }
        }
    }
}

trait PtrOrFallback {
    fn or_null_fallback<F: FnOnce() -> *mut c_void>(self, f: F) -> *mut c_void;
}
impl PtrOrFallback for *mut c_void {
    fn or_null_fallback<F: FnOnce() -> *mut c_void>(self, f: F) -> *mut c_void {
        if self.is_null() { f() } else { self }
    }
}
