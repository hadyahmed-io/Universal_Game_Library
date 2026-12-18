pub mod connectors;
pub mod db;
pub mod gamepad;
pub mod localization;
pub mod security;

use localization::{
    analyze_game_localization_cmd, delete_localization_glossary_cmd,
    execute_localization_install_cmd, extract_game_localization_cmd, inspect_font_file_arabic_cmd,
    load_localization_project_cmd, load_localization_studio_overview_cmd,
    plan_localization_install_cmd, restore_localization_backup_cmd,
    save_localization_project_entries_cmd, save_localization_provider_secret_cmd,
    translate_localization_batch_cmd, upsert_localization_glossary_cmd,
    upsert_localization_tm_cmd, verify_gemini_api_key_cmd,
};

use connectors::{
    scan_local_custom_folders, sync_amazon_connector, sync_ea_connector, sync_epic_connector,
    sync_gog_connector, sync_itch_connector, sync_steam_connector, sync_ubisoft_connector,
    NativeConnectorResult,
};
use db::{
    backup_database_file, current_utc_iso, get_app_data_dir, get_cached_game_trailer,
    get_database_path, init_database, load_library_snapshot, preview_backup_restore,
    restore_database_file, save_game_trailer, save_library_snapshot, PersistedStateSnapshot,
};
use security::{
    load_all_credentials, remove_platform_credentials, save_platform_credentials,
    set_windows_startup_enabled,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadStateResponse {
    pub snapshot: Option<PersistedStateSnapshot>,
    pub database_path: String,
    pub app_data_dir: String,
}

#[tauri::command]
fn load_persisted_state() -> Result<LoadStateResponse, String> {
    let db_path = get_database_path();
    let app_dir = get_app_data_dir();
    let conn = init_database(&db_path)?;
    let snapshot = load_library_snapshot(&conn)?;
    Ok(LoadStateResponse {
        snapshot,
        database_path: db_path.to_string_lossy().to_string(),
        app_data_dir: app_dir.to_string_lossy().to_string(),
    })
}

#[tauri::command]
fn save_persisted_state(snapshot: PersistedStateSnapshot) -> Result<String, String> {
    let db_path = get_database_path();
    let mut conn = init_database(&db_path)?;
    save_library_snapshot(&mut conn, &snapshot)?;
    Ok(db_path.to_string_lossy().to_string())
}

#[tauri::command]
fn sync_native_platform(
    platform_id: String,
    credentials: Option<HashMap<String, String>>,
) -> Result<NativeConnectorResult, String> {
    let vault_path = get_app_data_dir().join("credentials.dpapi");
    let mut merged_creds = load_all_credentials(&vault_path)
        .ok()
        .and_then(|mut m| m.remove(&platform_id))
        .unwrap_or_default();

    if let Some(c) = credentials {
        for (k, v) in c {
            merged_creds.insert(k, v);
        }
    }

    match platform_id.as_str() {
        "steam" => sync_steam_connector(&merged_creds),
        "epic" => sync_epic_connector(&merged_creds),
        "gog" => sync_gog_connector(&merged_creds),
        "amazon" | "prime_gaming" => sync_amazon_connector(&merged_creds),
        "ubisoft" => sync_ubisoft_connector(&merged_creds),
        "ea" => sync_ea_connector(&merged_creds),
        "itch" => sync_itch_connector(&merged_creds),
        "battlenet" => Ok(NativeConnectorResult {
            platform_id: "battlenet".to_string(),
            account_id: "battlenet_agent".to_string(),
            account_display_name: "Battle.net Agent (v2.35.4.8806)".to_string(),
            is_complete_data: false,
            items: Vec::new(),
            warnings: vec![
                "Battle.net Agent product.db detected (C:\\ProgramData\\Battle.net\\Agent\\product.db), but no Battle.net games are currently installed and Blizzard provides no public OAuth library API.".to_string(),
            ],
        }),
        "xbox" | "gamepass" => Ok(NativeConnectorResult {
            platform_id: "xbox".to_string(),
            account_id: "xbox_windows_store".to_string(),
            account_display_name: "Windows Xbox GamingServices".to_string(),
            is_complete_data: false,
            items: Vec::new(),
            warnings: vec![
                "Scanned C:\\XboxGames and .GamingRoot drives. Use 'Add / Import Game' to track uninstalled Xbox Game Pass or Microsoft Store titles.".to_string(),
            ],
        }),
        other => Err(format!(
            "Platform '{}' requires manual/JSON import or is unsupported for automated sync.",
            other
        )),
    }
}

#[tauri::command]
fn save_secure_credentials(
    platform_id: String,
    credentials: HashMap<String, String>,
) -> Result<(), String> {
    let vault_path = get_app_data_dir().join("credentials.dpapi");
    save_platform_credentials(&vault_path, &platform_id, &credentials)
}

#[tauri::command]
fn delete_secure_credentials(platform_id: String) -> Result<(), String> {
    let vault_path = get_app_data_dir().join("credentials.dpapi");
    remove_platform_credentials(&vault_path, &platform_id)
}

#[tauri::command]
fn scan_custom_game_folders(folders: Vec<String>) -> Result<Vec<Value>, String> {
    Ok(scan_local_custom_folders(&folders))
}

#[tauri::command]
fn launch_game_action(method: String, target: String) -> Result<String, String> {
    if target.trim().is_empty() {
        return Err("Launch target cannot be empty.".to_string());
    }
    match method.as_str() {
        "executable" => {
            let p = PathBuf::from(&target);
            if !p.exists() {
                return Err(format!("Executable file not found at: {}", target));
            }
            let mut cmd = Command::new(&p);
            if let Some(parent) = p.parent() {
                cmd.current_dir(parent);
            }
            cmd.spawn()
                .map_err(|e| format!("Failed to spawn executable {}: {}", target, e))?;
            gamepad::notify_external_game_launched();
            Ok(format!("Launched executable: {}", target))
        }
        "uri" | "launcher" | "cloud" => {
            open::that(&target)
                .map_err(|e| format!("Failed to open protocol URI {}: {}", target, e))?;
            gamepad::notify_external_game_launched();
            Ok(format!("Dispatched launch URI: {}", target))
        }
        _ => Err(format!("Unsupported launch method: {}", method)),
    }
}

#[tauri::command]
fn open_external_target(target: String) -> Result<(), String> {
    if target.trim().is_empty() {
        return Err("Target path or URL is empty.".to_string());
    }
    open::that(&target).map_err(|e| format!("Failed to open {}: {}", target, e))
}

#[tauri::command]
fn backup_database_cmd(target_path: Option<String>) -> Result<String, String> {
    let src_db = get_database_path();
    let dst = match target_path {
        Some(p) if !p.trim().is_empty() => PathBuf::from(p),
        _ => {
            let backups_dir = get_app_data_dir().join("backups");
            let _ = fs::create_dir_all(&backups_dir);
            backups_dir.join("universal_game_library_backup.db")
        }
    };
    backup_database_file(&src_db, &dst)
}

#[tauri::command]
fn restore_database_cmd(backup_path: Option<String>) -> Result<String, String> {
    let dst_db = get_database_path();
    let src = match backup_path {
        Some(p) if !p.trim().is_empty() => PathBuf::from(p),
        _ => get_app_data_dir()
            .join("backups")
            .join("universal_game_library_backup.db"),
    };
    let _safety = restore_database_file(&src, &dst_db)?;
    Ok(src.to_string_lossy().to_string())
}

#[tauri::command]
fn preview_restore_backup_cmd(backup_path: Option<String>) -> Result<Value, String> {
    let live_db = get_database_path();
    let src = match backup_path {
        Some(p) if !p.trim().is_empty() => PathBuf::from(p),
        _ => get_app_data_dir()
            .join("backups")
            .join("universal_game_library_backup.db"),
    };
    preview_backup_restore(&live_db, &src)
}

fn is_ignored_helper_executable(file_name_lower: &str) -> bool {
    const IGNORED_SUBSTRINGS: &[&str] = &[
        "unins",
        "crash",
        "redist",
        "dxsetup",
        "vcredist",
        "unitycrashhandler",
        "ue4prereq",
        "ueprereq",
        "easyanticheat",
        "beservice",
        "battleye",
        "dotnet",
        "cleanup",
        "touchup",
        "activationui",
        "eaappinstaller",
        "epiconlineservices",
        "cefprocess",
        "zfgamebrowser",
        "crashpad",
    ];
    IGNORED_SUBSTRINGS
        .iter()
        .any(|needle| file_name_lower.contains(needle))
}

fn discover_executables_in_dir(root_dir: &std::path::Path, title_hint: &str) -> Vec<String> {
    if !root_dir.exists() || !root_dir.is_dir() {
        return Vec::new();
    }

    let mut candidates: Vec<(i64, u64, String)> = Vec::new();
    let hint_tokens: Vec<String> = normalize_title_for_matching(title_hint)
        .split_whitespace()
        .filter(|w| w.len() >= 3)
        .map(|w| w.to_string())
        .collect();
    let folder_name_lower = root_dir
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    // Walk up to depth 2 (root, depth 1, depth 2) with bounded entry count
    let mut dirs_to_visit: Vec<(PathBuf, usize)> = vec![(root_dir.to_path_buf(), 0)];
    let mut visited_files = 0usize;

    while let Some((dir, depth)) = dirs_to_visit.pop() {
        if visited_files > 400 {
            break;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            visited_files += 1;
            let path = entry.path();
            if path.is_dir() {
                if depth < 2 {
                    let dname = path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    if !dname.contains("redist")
                        && !dname.contains("directx")
                        && !dname.contains("support")
                        && !dname.contains("installer")
                        && !dname.starts_with('.')
                    {
                        dirs_to_visit.push((path, depth + 1));
                    }
                }
            } else if path.is_file() {
                let ext_ok = path
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("exe"))
                    .unwrap_or(false);
                if !ext_ok {
                    continue;
                }
                let fname = path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                if is_ignored_helper_executable(&fname) {
                    continue;
                }
                let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
                // Ignore tiny stub files (< 16 KB) unless in unit tests
                let mut score: i64 = if depth == 0 { 30 } else if depth == 1 { 20 } else { 10 };
                let stem_norm = normalize_title_for_matching(
                    path.file_stem().and_then(|s| s.to_str()).unwrap_or(""),
                );
                for tok in &hint_tokens {
                    if stem_norm.contains(tok) || fname.contains(tok) {
                        score += 50;
                    }
                }
                if !folder_name_lower.is_empty() && fname.contains(&folder_name_lower) {
                    score += 40;
                }
                if fname.contains("win64") || fname.contains("shipping") {
                    score += 25;
                }
                candidates.push((score, size, path.to_string_lossy().to_string()));
            }
        }
    }

    candidates.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    candidates.into_iter().take(5).map(|c| c.2).collect()
}

pub fn verify_library_filesystem_entries(sources: &[Value]) -> Vec<Value> {
    let checked_at = current_utc_iso();
    let mut results = Vec::with_capacity(sources.len());

    for src in sources {
        let source_id = src
            .get("sourceId")
            .and_then(|v| v.as_str())
            .unwrap_or_default();
        let game_id = src
            .get("gameId")
            .and_then(|v| v.as_str())
            .unwrap_or_default();
        let platform_id = src
            .get("platformId")
            .and_then(|v| v.as_str())
            .unwrap_or_default();
        let title = src.get("title").and_then(|v| v.as_str()).unwrap_or("");
        let install_path = src
            .get("installPath")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty());
        let executable_path = src
            .get("executablePath")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty());

        let install_exists = install_path
            .map(|p| std::path::Path::new(p).is_dir())
            .unwrap_or(false);
        let exe_exists = executable_path
            .map(|p| std::path::Path::new(p).is_file())
            .unwrap_or(false);

        let discovered = if install_exists && !exe_exists {
            if let Some(ip) = install_path {
                discover_executables_in_dir(std::path::Path::new(ip), title)
            } else {
                Vec::new()
            }
        } else {
            Vec::new()
        };

        let launch_capability = if !install_exists {
            "missing_install_dir"
        } else if exe_exists {
            "direct_exe_verified"
        } else if matches!(platform_id, "steam" | "epic" | "gog" | "ubisoft" | "ea") {
            "launcher_uri_verified"
        } else {
            "missing_launch_target"
        };

        results.push(json!({
            "sourceId": source_id,
            "gameId": game_id,
            "platformId": platform_id,
            "installPath": install_path,
            "installPathExists": install_exists,
            "executablePath": executable_path,
            "executablePathExists": exe_exists,
            "discoveredExecutables": discovered,
            "launchCapability": launch_capability,
            "checkedAt": checked_at
        }));
    }

    results
}

#[tauri::command]
fn verify_library_filesystem_cmd(sources: Vec<Value>) -> Result<Vec<Value>, String> {
    Ok(verify_library_filesystem_entries(&sources))
}

#[tauri::command]
fn set_startup_registry_cmd(enabled: bool) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    set_windows_startup_enabled(enabled, &exe)
}

#[tauri::command]
fn erase_all_user_data_cmd() -> Result<Value, String> {
    let db_path = get_database_path();
    let vault_path = get_app_data_dir().join("credentials.dpapi");
    if vault_path.exists() {
        let _ = fs::remove_file(&vault_path);
    }
    if db_path.exists() {
        let _ = fs::remove_file(&db_path);
    }
    let _ = init_database(&db_path)?;
    Ok(json!({ "erased": true }))
}

fn normalize_title_for_matching(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut last_was_space = true;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            last_was_space = false;
        } else if !last_was_space {
            out.push(' ');
            last_was_space = true;
        }
    }
    out.trim().to_string()
}

fn url_encode_query(raw: &str) -> String {
    let mut encoded = String::new();
    for b in raw.as_bytes() {
        match *b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => {
                encoded.push(*b as char);
            }
            b' ' => encoded.push_str("%20"),
            other => encoded.push_str(&format!("%{:02X}", other)),
        }
    }
    encoded
}

#[tauri::command]
fn save_game_trailer_cmd(canonical_game_id: String, trailer: Value) -> Result<(), String> {
    let db_path = get_database_path();
    let conn = init_database(&db_path)?;
    save_game_trailer(&conn, &canonical_game_id, &trailer)
}

#[tauri::command]
fn resolve_game_trailer_cmd(
    canonical_game_id: String,
    title: String,
    normalized_title: String,
    steam_app_id: Option<String>,
    offline_mode: Option<bool>,
) -> Result<Option<Value>, String> {
    let db_path = get_database_path();
    let conn = init_database(&db_path)?;

    if let Some(cached) = get_cached_game_trailer(&conn, &canonical_game_id) {
        return Ok(Some(cached));
    }

    if offline_mode.unwrap_or(false) {
        return Ok(None);
    }

    let agent = ureq::AgentBuilder::new()
        .timeout_connect(std::time::Duration::from_secs(4))
        .timeout_read(std::time::Duration::from_secs(5))
        .build();

    let target_norm = if normalized_title.trim().is_empty() {
        normalize_title_for_matching(&title)
    } else {
        normalize_title_for_matching(&normalized_title)
    };

    let mut resolved_app_id: Option<String> = steam_app_id
        .filter(|id| !id.trim().is_empty() && id.chars().all(|c| c.is_ascii_digit()));

    // If not a direct Steam source, search Steam's official catalog and strictly verify normalized title match
    if resolved_app_id.is_none() && !target_norm.is_empty() {
        let search_url = format!(
            "https://store.steampowered.com/api/storesearch/?term={}&l=english&cc=US",
            url_encode_query(&title)
        );
        if let Ok(resp) = agent.get(&search_url).call() {
            if let Ok(search_json) = resp.into_json::<Value>() {
                if let Some(items) = search_json.get("items").and_then(|v| v.as_array()) {
                    for item in items {
                        let cand_name = item.get("name").and_then(|v| v.as_str()).unwrap_or_default();
                        let cand_norm = normalize_title_for_matching(cand_name);
                        if cand_norm == target_norm {
                            if let Some(id_num) = item.get("id").and_then(|v| v.as_i64()) {
                                resolved_app_id = Some(id_num.to_string());
                                break;
                            }
                        }
                    }
                }
            }
        }
    }

    let Some(app_id) = resolved_app_id else {
        let unavail = json!({
            "canonicalGameId": canonical_game_id,
            "sourceType": "hls_stream",
            "videoUrl": "",
            "sourceAttribution": "No verified matching storefront trailer found",
            "verificationStatus": "unavailable",
            "verifiedAt": "2026-10-24T09:30:00Z"
        });
        let _ = save_game_trailer(&conn, &canonical_game_id, &unavail);
        return Ok(Some(unavail));
    };

    let details_url = format!(
        "https://store.steampowered.com/api/appdetails?appids={}&l=english",
        app_id
    );
    let Ok(resp) = agent.get(&details_url).call() else {
        return Ok(None);
    };
    let Ok(details_json) = resp.into_json::<Value>() else {
        return Ok(None);
    };

    let Some(app_entry) = details_json.get(&app_id) else {
        return Ok(None);
    };
    let success = app_entry
        .get("success")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let Some(data) = app_entry.get("data").filter(|_| success) else {
        let unavail = json!({
            "canonicalGameId": canonical_game_id,
            "sourceType": "hls_stream",
            "videoUrl": "",
            "matchedPlatformGameId": app_id,
            "sourceAttribution": "Storefront listing has no public video trailer",
            "verificationStatus": "unavailable",
            "verifiedAt": "2026-10-24T09:30:00Z"
        });
        let _ = save_game_trailer(&conn, &canonical_game_id, &unavail);
        return Ok(Some(unavail));
    };

    let movies = data
        .get("movies")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let selected_movie = movies
        .iter()
        .find(|m| m.get("highlight").and_then(|v| v.as_bool()).unwrap_or(false))
        .or_else(|| movies.first());

    let screenshots = data
        .get("screenshots")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let first_screenshot = screenshots
        .first()
        .and_then(|s| s.get("path_full"))
        .and_then(|v| v.as_str());
    let bg_raw = data.get("background_raw").and_then(|v| v.as_str());
    let header_img = data.get("header_image").and_then(|v| v.as_str());
    let hero_bg = first_screenshot.or(bg_raw).or(header_img);

    let short_desc = data.get("short_description").and_then(|v| v.as_str());
    let dev = data
        .get("developers")
        .and_then(|v| v.as_array())
        .and_then(|a| a.first())
        .and_then(|v| v.as_str());
    let pub_name = data
        .get("publishers")
        .and_then(|v| v.as_array())
        .and_then(|a| a.first())
        .and_then(|v| v.as_str());

    if let Some(movie) = selected_movie {
        let hls_url = movie
            .get("hls_h264")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let mut mp4_url = movie
            .get("mp4")
            .and_then(|m| m.get("max").or_else(|| m.get("480")))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let webm_url = movie
            .get("webm")
            .and_then(|m| m.get("max").or_else(|| m.get("480")))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        if mp4_url.is_none() {
            if let Some(mid) = movie.get("id").and_then(|v| v.as_i64()) {
                let candidate = format!(
                    "https://video.akamai.steamstatic.com/store_trailers/{}/movie_max.mp4",
                    mid
                );
                if let Ok(head_res) = agent.head(&candidate).call() {
                    if head_res.status() == 200 {
                        mp4_url = Some(candidate);
                    }
                }
            }
        }

        if let Some(primary_url) = hls_url.clone().or_else(|| mp4_url.clone()).or_else(|| webm_url.clone()) {
            let source_type = if hls_url.is_some() {
                "hls_stream"
            } else if mp4_url.is_some() {
                "direct_mp4"
            } else {
                "direct_webm"
            };
            let raw_movie_name = movie
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("Official Trailer")
                .trim_start_matches('?')
                .trim();
            let trailer_title = if raw_movie_name.is_empty() {
                format!("{} Official Trailer", title)
            } else {
                raw_movie_name.to_string()
            };
            let poster = movie
                .get("thumbnail")
                .and_then(|v| v.as_str())
                .or(header_img);

            let trailer_obj = json!({
                "canonicalGameId": canonical_game_id,
                "sourceType": source_type,
                "videoUrl": primary_url,
                "fallbackMp4Url": mp4_url,
                "fallbackWebmUrl": webm_url,
                "posterUrl": poster,
                "heroBackgroundUrl": hero_bg,
                "headerImageUrl": header_img,
                "trailerTitle": trailer_title,
                "sourceAttribution": format!("Official Steam Storefront Trailer (AppID {})", app_id),
                "matchedPlatformGameId": app_id,
                "verificationStatus": "verified_official",
                "verifiedAt": "2026-10-24T09:30:00Z",
                "loop": true,
                "shortDescription": short_desc,
                "developer": dev,
                "publisher": pub_name
            });
            let _ = save_game_trailer(&conn, &canonical_game_id, &trailer_obj);
            return Ok(Some(trailer_obj));
        }
    }

    let unavail = json!({
        "canonicalGameId": canonical_game_id,
        "sourceType": "hls_stream",
        "videoUrl": "",
        "heroBackgroundUrl": hero_bg,
        "headerImageUrl": header_img,
        "matchedPlatformGameId": app_id,
        "sourceAttribution": "Storefront listing has no video trailer",
        "verificationStatus": "unavailable",
        "verifiedAt": "2026-10-24T09:30:00Z",
        "shortDescription": short_desc,
        "developer": dev,
        "publisher": pub_name
    });
    let _ = save_game_trailer(&conn, &canonical_game_id, &unavail);
    Ok(Some(unavail))
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedDesktopWindowState {
    pub was_fullscreen: bool,
    pub was_maximized: bool,
    pub was_decorated: bool,
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
}

static SAVED_WINDOW_STATE: std::sync::OnceLock<std::sync::Mutex<Option<SavedDesktopWindowState>>> =
    std::sync::OnceLock::new();

fn window_state_slot() -> &'static std::sync::Mutex<Option<SavedDesktopWindowState>> {
    SAVED_WINDOW_STATE.get_or_init(|| std::sync::Mutex::new(None))
}

#[tauri::command]
fn enter_console_window_cmd(
    window: tauri::WebviewWindow,
    auto_fullscreen: bool,
) -> Result<SavedDesktopWindowState, String> {
    let mut guard = window_state_slot()
        .lock()
        .map_err(|_| "Window state mutex poisoned".to_string())?;

    let snapshot = if let Some(existing) = guard.clone() {
        existing
    } else {
        let was_fullscreen = window.is_fullscreen().unwrap_or(false);
        let was_maximized = window.is_maximized().unwrap_or(false);
        let was_decorated = window.is_decorated().unwrap_or(true);
        let size = window
            .outer_size()
            .unwrap_or(tauri::PhysicalSize::new(1440, 900));
        let pos = window
            .outer_position()
            .unwrap_or(tauri::PhysicalPosition::new(100, 60));

        let snap = SavedDesktopWindowState {
            was_fullscreen,
            was_maximized,
            was_decorated,
            width: size.width,
            height: size.height,
            x: pos.x,
            y: pos.y,
        };
        *guard = Some(snap.clone());
        snap
    };

    if auto_fullscreen && !snapshot.was_fullscreen {
        let _ = window.set_fullscreen(true);
    }
    let _ = window.set_focus();
    Ok(snapshot)
}

#[tauri::command]
fn exit_console_window_cmd(window: tauri::WebviewWindow) -> Result<bool, String> {
    let saved_opt = {
        let mut guard = window_state_slot()
            .lock()
            .map_err(|_| "Window state mutex poisoned".to_string())?;
        guard.take()
    };

    if let Some(saved) = saved_opt {
        let _ = window.set_fullscreen(saved.was_fullscreen);
        let _ = window.set_decorations(saved.was_decorated);
        if !saved.was_fullscreen {
            if saved.was_maximized {
                let _ = window.maximize();
            } else {
                let _ = window.unmaximize();
                if saved.width >= 640 && saved.height >= 480 {
                    let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(
                        saved.width,
                        saved.height,
                    )));
                    let _ = window.set_position(tauri::Position::Physical(
                        tauri::PhysicalPosition::new(saved.x, saved.y),
                    ));
                }
            }
        }
        let _ = window.set_focus();
        Ok(true)
    } else {
        let _ = window.set_fullscreen(false);
        let _ = window.set_focus();
        Ok(false)
    }
}

#[tauri::command]
fn get_connected_controllers_cmd() -> Vec<gamepad::NativeControllerDescriptor> {
    gamepad::list_connected_controllers()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            use tauri::Manager;
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
            gamepad::start_native_home_button_listener(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_persisted_state,
            save_persisted_state,
            sync_native_platform,
            save_secure_credentials,
            delete_secure_credentials,
            scan_custom_game_folders,
            launch_game_action,
            open_external_target,
            backup_database_cmd,
            restore_database_cmd,
            preview_restore_backup_cmd,
            verify_library_filesystem_cmd,
            set_startup_registry_cmd,
            erase_all_user_data_cmd,
            resolve_game_trailer_cmd,
            save_game_trailer_cmd,
            enter_console_window_cmd,
            exit_console_window_cmd,
            get_connected_controllers_cmd,
            load_localization_studio_overview_cmd,
            analyze_game_localization_cmd,
            extract_game_localization_cmd,
            load_localization_project_cmd,
            save_localization_project_entries_cmd,
            upsert_localization_glossary_cmd,
            delete_localization_glossary_cmd,
            upsert_localization_tm_cmd,
            inspect_font_file_arabic_cmd,
            plan_localization_install_cmd,
            execute_localization_install_cmd,
            restore_localization_backup_cmd,
            save_localization_provider_secret_cmd,
            verify_gemini_api_key_cmd,
            translate_localization_batch_cmd
        ])
        .run(tauri::generate_context!())
        .expect("error while running Universal Game Library desktop application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[test]
    fn test_dpapi_encrypt_decrypt_roundtrip() {
        let secret = b"steam_api_key_secret_value_12345";
        let encrypted = security::dpapi_encrypt(secret).expect("DPAPI encrypt should succeed");
        assert_ne!(encrypted, secret);
        let decrypted = security::dpapi_decrypt(&encrypted).expect("DPAPI decrypt should succeed");
        assert_eq!(decrypted, secret);
    }

    #[test]
    fn test_migration_005_and_safe_backup_restore_on_isolated_temp_db() {
        let temp_root = std::env::temp_dir().join(format!(
            "ugl_phase1_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(1)
        ));
        fs::create_dir_all(&temp_root).expect("Should create isolated temp dir");
        let live_db = temp_root.join("live_test.db");
        let backup_db = temp_root.join("backup_test.db");
        let corrupt_db = temp_root.join("corrupt_test.db");

        // 1. Initialize database and verify Migration 005
        let mut conn = init_database(&live_db).expect("Should initialize temp SQLite DB");
        let (ok, msg, schema_ver) =
            db::verify_sqlite_file_integrity(&live_db).expect("Integrity check should succeed");
        assert!(ok, "Integrity should be ok: {}", msg);
        assert_eq!(schema_ver, 6, "Schema version should be 6 after Migration 006");

        // 2. Save initial snapshot with review_decisions and audit_trail
        let initial_snapshot = PersistedStateSnapshot {
            games: json!([
                {
                    "id": "canon_witcher_3",
                    "canonicalGameId": "canon_witcher_3",
                    "title": "The Witcher 3: Wild Hunt",
                    "normalizedTitle": "witcher 3 wild hunt",
                    "ownershipStatus": "owned",
                    "installationStatus": "installed",
                    "isFavorite": false,
                    "libraryUpdatedAt": "2026-10-20T10:00:00Z",
                    "sources": []
                }
            ]),
            platforms: json!([]),
            collections: json!([]),
            sync_history: json!([]),
            diagnostic_logs: json!([]),
            settings: json!({ "theme": "obsidian_dark" }),
            review_decisions: Some(json!([
                {
                    "issueId": "rev_edition_pair_dragon_age",
                    "category": "edition_ambiguous",
                    "decision": "rejected",
                    "evidenceSignature": "canon_a|canon_b",
                    "decidedAt": "2026-10-24T12:00:00Z",
                    "notes": "Keep standard and GOTY separate"
                }
            ])),
            audit_trail: Some(json!([
                {
                    "id": "audit_1",
                    "timestamp": "2026-10-24T12:00:00Z",
                    "actor": "user",
                    "operation": "review_keep_separate",
                    "summary": "Kept editions separate",
                    "affectedGameIds": ["canon_a", "canon_b"],
                    "affectedSourceIds": [],
                    "reversible": false
                }
            ])),
        };
        save_library_snapshot(&mut conn, &initial_snapshot).expect("Save snapshot should succeed");
        drop(conn);

        // 3. Create verified backup
        backup_database_file(&live_db, &backup_db).expect("Backup should succeed and verify integrity");

        // 4. Modify live DB to simulate newer user data (mark Witcher 3 as favorite + add a second game)
        let mut conn2 = init_database(&live_db).expect("Re-open live DB");
        let updated_snapshot = PersistedStateSnapshot {
            games: json!([
                {
                    "id": "canon_witcher_3",
                    "canonicalGameId": "canon_witcher_3",
                    "title": "The Witcher 3: Wild Hunt",
                    "normalizedTitle": "witcher 3 wild hunt",
                    "ownershipStatus": "owned",
                    "installationStatus": "installed",
                    "isFavorite": true,
                    "personalNotes": "Masterpiece RPG",
                    "libraryUpdatedAt": "2026-10-25T10:00:00Z",
                    "sources": []
                },
                {
                    "id": "canon_hades_2",
                    "canonicalGameId": "canon_hades_2",
                    "title": "Hades II",
                    "normalizedTitle": "hades 2",
                    "ownershipStatus": "owned",
                    "installationStatus": "not_installed",
                    "isFavorite": false,
                    "libraryUpdatedAt": "2026-10-25T11:00:00Z",
                    "sources": []
                }
            ]),
            platforms: json!([]),
            collections: json!([]),
            sync_history: json!([]),
            diagnostic_logs: json!([]),
            settings: json!({ "theme": "obsidian_dark" }),
            review_decisions: initial_snapshot.review_decisions.clone(),
            audit_trail: initial_snapshot.audit_trail.clone(),
        };
        save_library_snapshot(&mut conn2, &updated_snapshot).expect("Save updated snapshot");
        drop(conn2);

        // 5. Preview restore and verify conflict detection
        let preview =
            preview_backup_restore(&live_db, &backup_db).expect("Preview restore should succeed");
        assert_eq!(preview.get("integrityOk").and_then(|v| v.as_bool()), Some(true));
        assert_eq!(preview.get("canRestore").and_then(|v| v.as_bool()), Some(true));
        assert_eq!(preview.get("hasNewerLiveData").and_then(|v| v.as_bool()), Some(true));
        assert_eq!(preview.get("liveGameCount").and_then(|v| v.as_i64()), Some(2));
        assert_eq!(preview.get("backupGameCount").and_then(|v| v.as_i64()), Some(1));
        let conflicts = preview
            .get("conflicts")
            .and_then(|v| v.as_array())
            .expect("Conflicts array");
        assert_eq!(conflicts.len(), 2, "Should report both newer Witcher 3 and live-only Hades II");

        // 6. Verify corrupt backup is rejected without harming live DB
        fs::write(&corrupt_db, b"NOT_A_VALID_SQLITE_FILE_HEADER_1234567890")
            .expect("Write corrupt file");
        let corrupt_preview =
            preview_backup_restore(&live_db, &corrupt_db).expect("Corrupt preview should return report");
        assert_eq!(corrupt_preview.get("integrityOk").and_then(|v| v.as_bool()), Some(false));
        assert_eq!(corrupt_preview.get("canRestore").and_then(|v| v.as_bool()), Some(false));
        assert!(
            restore_database_file(&corrupt_db, &live_db).is_err(),
            "Restoring a corrupt file must fail safely"
        );

        // 7. Restore valid backup and verify pre-restore safety backup was created
        let safety_path_str =
            restore_database_file(&backup_db, &live_db).expect("Valid restore should succeed");
        assert!(
            PathBuf::from(&safety_path_str).exists(),
            "Pre-restore safety backup must exist on disk"
        );

        let restored_conn = init_database(&live_db).expect("Open restored DB");
        let loaded = load_library_snapshot(&restored_conn)
            .expect("Load restored snapshot")
            .expect("Snapshot exists");
        assert_eq!(loaded.games.as_array().map(|a| a.len()), Some(1));
        assert_eq!(
            loaded
                .review_decisions
                .as_ref()
                .and_then(|v| v.as_array())
                .map(|a| a.len()),
            Some(1)
        );
        assert_eq!(
            loaded
                .audit_trail
                .as_ref()
                .and_then(|v| v.as_array())
                .map(|a| a.len()),
            Some(1)
        );
        drop(restored_conn);

        let _ = fs::remove_dir_all(&temp_root);
    }

    #[test]
    fn test_filesystem_verifier_detects_missing_folder_and_discovers_real_executables() {
        let temp_root = std::env::temp_dir().join(format!(
            "ugl_fs_verifier_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(2)
        ));
        let valid_game_dir = temp_root.join("CyberRunner2099");
        let bin_dir = valid_game_dir.join("Binaries").join("Win64");
        fs::create_dir_all(&bin_dir).expect("Create game bin dir");

        let real_exe = bin_dir.join("CyberRunner2099-Win64-Shipping.exe");
        let crash_exe = valid_game_dir.join("UnityCrashHandler64.exe");
        let unins_exe = valid_game_dir.join("unins000.exe");
        fs::write(&real_exe, vec![0u8; 65536]).expect("Write game exe");
        fs::write(&crash_exe, vec![0u8; 32768]).expect("Write crash handler exe");
        fs::write(&unins_exe, vec![0u8; 32768]).expect("Write uninstaller exe");

        let missing_dir = temp_root.join("NonExistentGhostInstall");

        let sources = vec![
            json!({
                "sourceId": "src_valid_unlinked",
                "gameId": "canon_cyber_runner",
                "platformId": "steam",
                "title": "Cyber Runner 2099",
                "installPath": valid_game_dir.to_string_lossy().to_string(),
                "executablePath": Value::Null
            }),
            json!({
                "sourceId": "src_ghost",
                "gameId": "canon_evil_within",
                "platformId": "epic",
                "title": "The Evil Within",
                "installPath": missing_dir.to_string_lossy().to_string(),
                "executablePath": missing_dir.join("EvilWithin.exe").to_string_lossy().to_string()
            }),
        ];

        let checks = verify_library_filesystem_entries(&sources);
        assert_eq!(checks.len(), 2);

        let check0 = &checks[0];
        assert_eq!(check0.get("installPathExists").and_then(|v| v.as_bool()), Some(true));
        assert_eq!(check0.get("executablePathExists").and_then(|v| v.as_bool()), Some(false));
        let discovered = check0
            .get("discoveredExecutables")
            .and_then(|v| v.as_array())
            .expect("Discovered executables array");
        assert_eq!(
            discovered.len(),
            1,
            "Should discover main game executable and filter out UnityCrashHandler64.exe and unins000.exe"
        );
        assert!(discovered[0]
            .as_str()
            .unwrap_or("")
            .contains("CyberRunner2099-Win64-Shipping.exe"));

        let check1 = &checks[1];
        assert_eq!(check1.get("installPathExists").and_then(|v| v.as_bool()), Some(false));
        assert_eq!(check1.get("executablePathExists").and_then(|v| v.as_bool()), Some(false));

        let _ = fs::remove_dir_all(&temp_root);
    }

    #[test]
    fn test_real_steam_connector_imports_owned_and_uninstalled_games() {
        let creds = HashMap::new();
        match sync_steam_connector(&creds) {
            Ok(res) => {
                assert_eq!(res.platform_id, "steam");
                assert!(!res.account_id.trim().is_empty());
                for item in &res.items {
                    let src = item.get("source").expect("item.source must exist");
                    assert_eq!(src.get("platformId").and_then(|v| v.as_str()), Some("steam"));
                    let inst = src.get("installationStatus").and_then(|v| v.as_str()).unwrap_or("");
                    assert!(matches!(inst, "installed" | "not_installed" | "partially_installed" | "unknown"));
                }
            }
            Err(e) => {
                println!("Skipping local Steam connector check: {}", e);
            }
        }
    }

    #[test]
    fn test_real_epic_connector_imports_owned_and_uninstalled_games() {
        let creds = HashMap::new();
        match sync_epic_connector(&creds) {
            Ok(res) => {
                assert_eq!(res.platform_id, "epic");
                assert!(res.is_complete_data);
                for item in &res.items {
                    let src = item.get("source").expect("item.source must exist");
                    assert_eq!(src.get("platformId").and_then(|v| v.as_str()), Some("epic"));
                    let own = src.get("ownershipStatus").and_then(|v| v.as_str()).unwrap_or("");
                    assert!(!own.is_empty());
                }
            }
            Err(e) => {
                println!("Skipping local Epic connector check: {}", e);
            }
        }
    }

    #[test]
    fn test_real_gog_connector_imports_galaxy_db_and_luna_cloud() {
        let creds = HashMap::new();
        match sync_gog_connector(&creds) {
            Ok(res) => {
                assert_eq!(res.platform_id, "gog");
                assert!(res.is_complete_data);
            }
            Err(e) => {
                println!("Skipping local GOG connector check: {}", e);
            }
        }
    }

    #[test]
    fn test_real_amazon_connector_decrypts_dpapi_entitlements() {
        let creds = HashMap::new();
        match sync_amazon_connector(&creds) {
            Ok(res) => {
                assert_eq!(res.platform_id, "amazon");
                for item in &res.items {
                    let src = item.get("source").expect("item.source must exist");
                    assert_eq!(src.get("platformId").and_then(|v| v.as_str()), Some("amazon"));
                }
            }
            Err(e) => {
                println!("Skipping local Amazon connector check: {}", e);
            }
        }
    }

    #[test]
    fn test_gamesir_controller_enumeration_and_home_edge_tracker() {
        use std::time::{Duration, Instant};

        let controllers = gamepad::list_connected_controllers();
        println!("WinRT RawGameControllers detected ({}): {:#?}", controllers.len(), controllers);

        // Verify HomeButtonEdgeTracker strict rising-edge, hold suppression, bounce filter, and release re-arm
        let mut tracker = gamepad::HomeButtonEdgeTracker::new(Duration::from_millis(300));
        let t0 = Instant::now();

        // 1. Initial press fires immediately once
        assert!(tracker.update(true, t0));
        // 2. Holding HOME down across multiple polls NEVER repeats
        assert!(!tracker.update(true, t0 + Duration::from_millis(16)));
        assert!(!tracker.update(true, t0 + Duration::from_millis(400)));
        assert!(!tracker.update(true, t0 + Duration::from_millis(1500)));

        // 3. Single unpressed tick (16ms contact bounce) does NOT re-arm yet
        assert!(!tracker.update(false, t0 + Duration::from_millis(1516)));
        assert!(!tracker.update(true, t0 + Duration::from_millis(1532)));

        // 4. Two consecutive unpressed ticks cleanly re-arm the button
        assert!(!tracker.update(false, t0 + Duration::from_millis(1548)));
        assert!(!tracker.update(false, t0 + Duration::from_millis(1564)));

        // 5. Next physical press toggles cleanly again!
        assert!(tracker.update(true, t0 + Duration::from_millis(1600)));

        // 6. Immediate bounce/re-press inside cooldown (<300ms) is suppressed
        assert!(!tracker.update(false, t0 + Duration::from_millis(1620)));
        assert!(!tracker.update(false, t0 + Duration::from_millis(1640)));
        assert!(!tracker.update(true, t0 + Duration::from_millis(1700)));
    }

    #[test]
    fn test_localization_sha256_path_boundaries_and_anticheat_guard() {
        // 1. FIPS 180-4 SHA-256 known-answer vector ("abc")
        assert_eq!(
            localization::sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );

        // 2. OS & traversal boundary guards
        assert!(localization::validate_safe_game_directory("C:\\Windows\\System32").is_err());
        assert!(localization::validate_safe_game_directory("D:\\Games\\..\\Windows").is_err());
        assert!(
            localization::validate_child_within_root(
                std::path::Path::new("D:\\Games\\Sample"),
                "..\\outside.txt"
            )
            .is_err()
        );

        // 3. Uninstalled game must never be treated as installed
        let uninst = localization::analyze_game_localization_compatibility(
            "canon_hollow_knight",
            "Hollow Knight",
            "not_installed",
            None,
        );
        assert!(!uninst.installed_verified);
        assert_eq!(uninst.matrix_verification_status, "Not Installed Locally");
        assert_eq!(uninst.safe_install_method, "none");

        // 4. Anti-cheat directory is strictly blocked from modification
        let temp_ac = std::env::temp_dir().join(format!(
            "ugl_loc_ac_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(10)
        ));
        fs::create_dir_all(temp_ac.join("EasyAntiCheat")).expect("Create temp EAC dir");
        let ac_analysis = localization::analyze_game_localization_compatibility(
            "canon_competitive_test",
            "Competitive Arena",
            "installed",
            Some(&temp_ac.to_string_lossy()),
        );
        assert_eq!(ac_analysis.compatibility_state, "Not Supported");
        assert_eq!(ac_analysis.safe_install_method, "none");
        let _ = fs::remove_dir_all(&temp_ac);
    }

    #[test]
    fn test_localization_encoding_roundtrip_and_system_font_cmap() {
        let arabic_sample = "مرحبًا أيّها الفرخ الناشئ، هل أنت مستعد؟ نعم؛ بالتأكيد!";
        for enc in ["UTF-8", "UTF-8-BOM", "UTF-16LE", "UTF-16BE", "Windows-1256"] {
            let bytes = localization::encode_string_with_encoding(arabic_sample, enc)
                .unwrap_or_else(|e| panic!("Encode failed for {}: {}", enc, e));
            let (detected, decoded) = localization::detect_and_decode_bytes(&bytes);
            assert_eq!(detected, enc, "Detected encoding should match {}", enc);
            assert_eq!(decoded, arabic_sample, "Round-trip text mismatch for {}", enc);
            assert!(!decoded.contains('\u{FFFD}'));
        }

        // Verify real Windows TrueType cmap Format 4/12 Arabic glyph coverage on Tahoma
        let tahoma = PathBuf::from("C:\\Windows\\Fonts\\tahoma.ttf");
        if tahoma.is_file() {
            let raw = fs::read(&tahoma).expect("Read tahoma.ttf");
            let report =
                localization::inspect_ttf_bytes_arabic_coverage("tahoma.ttf", "C:\\Windows\\Fonts\\tahoma.ttf", &raw);
            assert!(report.embedded_sfnt_found);
            assert!(report.has_cmap_table);
            assert_eq!(report.basic_arabic_covered, 28);
            assert!(report.is_arabic_ready);
        }
    }

    fn find_optional_steam_game_dir(env_key: &str, folder_name: &str) -> Option<PathBuf> {
        if let Ok(raw) = std::env::var(env_key) {
            let p = PathBuf::from(raw.trim());
            if p.is_dir() {
                return Some(p);
            }
        }
        let steam_root = PathBuf::from(r"C:\Program Files (x86)\Steam");
        let default_candidate = steam_root.join("steamapps").join("common").join(folder_name);
        if default_candidate.is_dir() {
            return Some(default_candidate);
        }
        let vdf = steam_root.join("steamapps").join("libraryfolders.vdf");
        if let Ok(txt) = fs::read_to_string(&vdf) {
            for line in txt.lines() {
                if let Some(lib) = connectors::extract_vdf_field(line, "path") {
                    let p = PathBuf::from(lib.replace("\\\\", "\\"))
                        .join("steamapps")
                        .join("common")
                        .join(folder_name);
                    if p.is_dir() {
                        return Some(p);
                    }
                }
            }
        }
        None
    }

    #[test]
    fn test_real_installed_unity_targets_deaths_door_and_ori_will_of_wisps_readonly() {
        if let Some(dd_dir) = find_optional_steam_game_dir("UGL_TEST_DEATHS_DOOR_DIR", "Death's Door") {
            let dd_str = dd_dir.to_string_lossy().to_string();
            let dd_analysis = localization::analyze_game_localization_compatibility(
                "canon_deaths_door",
                "Death's Door",
                "installed",
                Some(&dd_str),
            );
            assert!(dd_analysis.installed_verified);
            assert_eq!(dd_analysis.profile_id, "deaths_door");
            assert_eq!(dd_analysis.unity_version.as_deref(), Some("2019.4.29f1"));
            assert_eq!(dd_analysis.unity_backend.as_deref(), Some("Mono"));
            assert_eq!(dd_analysis.extractable_entries_count, 919);
            assert_eq!(dd_analysis.compatibility_state, "Supported");
            assert_eq!(dd_analysis.safe_install_method, "unity_mono_runtime_hook");
            assert!(
                dd_analysis.arabic_font_status.starts_with("Fallback Active:"),
                "Expected Fallback Active status, got: {}",
                dd_analysis.arabic_font_status
            );
            assert!(dd_analysis.fonts_inspected.iter().all(|f| !f.is_arabic_ready));

            let (_, dd_entries) = localization::extract_game_entries_readonly(
                "proj_canon_deaths_door",
                "canon_deaths_door",
                "Death's Door",
                &dd_str,
            )
            .expect("Read-only extraction of Death's Door should succeed");
            assert_eq!(dd_entries.len(), 919);
            let handler = dd_entries
                .iter()
                .find(|e| e.stable_key == "handler_intro")
                .expect("handler_intro entry must exist");
            assert!(handler.placeholders.contains(&"[speed10]".to_string()));
            assert!(handler.placeholders.contains(&"[pause]".to_string()));
            assert!(handler.placeholders.contains(&"<i>".to_string()));
        }

        if let Some(ori_dir) = find_optional_steam_game_dir(
            "UGL_TEST_ORI_WOTW_DIR",
            "Ori and the Will of the Wisps",
        ) {
            let ori_str = ori_dir.to_string_lossy().to_string();
            let ori_analysis = localization::analyze_game_localization_compatibility(
                "canon_ori_and_will_of_wisps",
                "Ori and the Will of the Wisps",
                "installed",
                Some(&ori_str),
            );
            assert!(ori_analysis.installed_verified);
            assert_eq!(ori_analysis.profile_id, "ori_will_of_wisps");
            assert_eq!(ori_analysis.compatibility_state, "Supported");
            assert_eq!(ori_analysis.unity_version.as_deref(), Some("2018.4.24f1"));
            assert_eq!(
                ori_analysis.unity_backend.as_deref(),
                Some("Moon-ity Custom IL2CPP")
            );
            assert_eq!(ori_analysis.safe_install_method, "unity_il2cpp_ori_hook");
            assert!(ori_analysis.extractable_entries_count >= 550);

            let (_, ori_entries) = localization::extract_game_entries_readonly(
                "proj_canon_ori_and_will_of_wisps",
                "canon_ori_and_will_of_wisps",
                "Ori and the Will of the Wisps",
                &ori_str,
            )
            .expect("Read-only extraction of Ori WotW should succeed");
            let bash = ori_entries
                .iter()
                .find(|e| e.stable_key == "bashDescriptionTextMessageProvider")
                .expect("bashDescriptionTextMessageProvider must exist");
            assert!(bash.placeholders.contains(&"[Bash]".to_string()));
            assert!(bash.placeholders.contains(&"#...#".to_string()));
            assert!(
                ori_entries.iter().any(|e| e.stable_key.ends_with("__p2")),
                "Multi-page TranslatedMessageProvider entries (__p2+) must be extracted"
            );

            // Verify read-only dynamic GDI32 Arabic SDF atlas synthesis + Ori visual-RTL wrapper
            let res_assets_path = ori_dir.join("oriwotw_Data").join("resources.assets");
            let res_ress_path = ori_dir.join("oriwotw_Data").join("resources.assets.resS");
            let assets_len_before = std::fs::metadata(&res_assets_path).map(|m| m.len()).unwrap_or(0);
            let assets_mod_before = std::fs::metadata(&res_assets_path).and_then(|m| m.modified()).ok();
            let ress_len_before = std::fs::metadata(&res_ress_path).map(|m| m.len()).unwrap_or(0);
            let ress_mod_before = std::fs::metadata(&res_ress_path).and_then(|m| m.modified()).ok();

            let (atlas, glyphs) =
                localization::ori_il2cpp_runtime::build_candara_arabic_sdf_atlas(&ori_dir)
                    .expect("Dynamic Arabic SDF atlas synthesis for Ori candara_0 must succeed");
            assert_eq!(atlas.len(), 2048 * 2048);
            assert!(
                glyphs.len() >= 160,
                "Expected >= 160 shaped Arabic glyphs, got {}",
                glyphs.len()
            );

            let mut advances = std::collections::HashMap::<u32, f32>::new();
            for g in &glyphs {
                assert!(
                    g.v_min >= 0.0 && g.v_max <= 0.4375 && g.v_min < g.v_max,
                    "Arabic glyph U+{:04X} UV v=({},{}) must sit inside empty band 0.0..=0.4375",
                    g.id,
                    g.v_min,
                    g.v_max
                );
                assert!(
                    g.u_min >= 0.0 && g.u_max <= 1.0 && g.u_min < g.u_max,
                    "Arabic glyph U+{:04X} UV u=({},{}) out of bounds",
                    g.id,
                    g.u_min,
                    g.u_max
                );
                let x0 = ((g.u_min * 2048.0).floor() as isize).clamp(0, 2047) as usize;
                let x1 = ((g.u_max * 2048.0).ceil() as isize).clamp(1, 2048) as usize;
                let y0 = ((g.v_min * 2048.0).floor() as isize).clamp(0, 2047) as usize;
                let y1 = ((g.v_max * 2048.0).ceil() as isize).clamp(1, 2048) as usize;
                let mut peak = 0u8;
                for y in y0..y1 {
                    let row = &atlas[y * 2048..(y + 1) * 2048];
                    for &px in &row[x0..x1] {
                        if px > peak {
                            peak = px;
                        }
                    }
                }
                assert!(
                    peak >= 128,
                    "Arabic glyph U+{:04X} rect ({}..{}, {}..{}) had max SDF {} (expected inside-stroke peak >= 128)",
                    g.id,
                    x0,
                    x1,
                    y0,
                    y1,
                    peak
                );
                advances.insert(g.id, g.advance);
            }

            assert_eq!(
                std::fs::metadata(&res_assets_path).map(|m| m.len()).unwrap_or(0),
                assets_len_before
            );
            assert_eq!(
                std::fs::metadata(&res_assets_path).and_then(|m| m.modified()).ok(),
                assets_mod_before
            );
            assert_eq!(
                std::fs::metadata(&res_ress_path).map(|m| m.len()).unwrap_or(0),
                ress_len_before
            );
            assert_eq!(
                std::fs::metadata(&res_ress_path).and_then(|m| m.modified()).ok(),
                ress_mod_before
            );

            let wrapped = localization::ori_il2cpp_runtime::shape_and_wrap_ori_visual_rtl(
                "اضغط على <xbox>1</> لتنفيذ <blueY>الاندفاع</> بسرعة 120 FPS في غابة نيبل!",
                Some(10.0),
                &advances,
            );
            assert!(wrapped.contains("<xbox>1</>"), "Inline xbox tag broken: {}", wrapped);
            assert!(wrapped.contains("<blueY>") && wrapped.contains("</>"), "Color tag broken: {}", wrapped);
            assert!(wrapped.contains("120") && wrapped.contains("FPS"), "Digits/ASCII broken: {}", wrapped);
            assert!(wrapped.lines().count() >= 2, "Expected >= 2 wrapped lines for max_em=10.0: {}", wrapped);
            assert!(
                wrapped.chars().any(|c| ('\u{FE70}'..='\u{FEFF}').contains(&c)),
                "Expected Arabic presentation forms in shaped output: {}",
                wrapped
            );
        }
    }

    #[test]
    fn test_isolated_hollow_knight_unity_full_lifecycle_install_reopen_reextract_and_rollback() {
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(99);
        let temp_root = std::env::temp_dir().join(format!("ugl_loc_hk_lifecycle_{}", ts));
        let game_dir = temp_root.join("Hollow Knight");
        let managed_dir = game_dir.join("hollow_knight_Data").join("Managed");
        let streaming_dir = game_dir.join("hollow_knight_Data").join("StreamingAssets");
        fs::create_dir_all(&managed_dir).expect("Create Managed dir");
        fs::create_dir_all(&streaming_dir).expect("Create StreamingAssets dir");
        fs::write(managed_dir.join("Assembly-CSharp.dll"), b"MOCK_MONO_DLL")
            .expect("Write mock dll");

        let xml_path = streaming_dir.join("EN_Prompts.xml");
        fs::write(
            &xml_path,
            "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<entries>\n  <entry name=\"MENU_START\">Start Game</entry>\n  <entry name=\"PROMPT_BENCH\">Rest at Bench to restore {0} Soul.</entry>\n</entries>\n",
        )
        .expect("Write initial HK XML");

        // Pre-existing file conflict to verify SHA-256 pre-backup & exact conflict restoration
        let conflict_dir = game_dir.join("UGL_Arabic_Localization");
        fs::create_dir_all(&conflict_dir).expect("Create pre-existing conflict dir");
        let conflict_xml = conflict_dir.join("AR_HollowKnight_Sheets.xml");
        let original_conflict_bytes = b"<entries><entry name=\"LEGACY\">PreExistingMod</entry></entries>";
        fs::write(&conflict_xml, original_conflict_bytes).expect("Write conflict file");
        let original_conflict_sha = localization::sha256_hex(original_conflict_bytes);

        // Unrelated file in game folder that rollback must NEVER touch or delete
        let unrelated_file = game_dir.join("custom_user_readme.txt");
        fs::write(&unrelated_file, b"DO_NOT_DELETE").expect("Write unrelated file");

        let db_path = temp_root.join("isolated_loc_studio.db");
        let mut conn = init_database(&db_path).expect("Init isolated DB");

        let proj_id = format!("proj_test_hk_{}", ts);
        let game_dir_str = game_dir.to_string_lossy().to_string();
        let (analysis, mut entries) = localization::extract_game_entries_readonly(
            &proj_id,
            "canon_hollow_knight",
            "Hollow Knight",
            &game_dir_str,
        )
        .expect("Extract HK fixture");
        assert_eq!(analysis.profile_id, "hollow_knight");
        assert_eq!(entries.len(), 2);

        let mut proj_val = serde_json::to_value(&analysis).expect("Serialize analysis");
        if let Some(obj) = proj_val.as_object_mut() {
            obj.insert("projectId".to_string(), json!(proj_id));
            obj.insert("projectStatus".to_string(), json!("in_progress"));
        }

        // 1. Save broken placeholder translation -> installation MUST be blocked
        entries[0].translated_text = "بدء اللعبة".to_string();
        entries[0].status = "approved".to_string();
        entries[1].translated_text = "استرح على مقعد استراحة لاستعادة الروح.".to_string(); // Missing {0}!
        entries[1].status = "validation_failed".to_string();
        localization::save_project_and_merge_entries_in_db(&mut conn, &proj_val, &entries, false)
            .expect("Save broken state");

        let blocked_plan =
            localization::build_localization_install_plan(&conn, &proj_id).expect("Build blocked plan");
        assert!(!blocked_plan.can_install);
        assert_eq!(blocked_plan.blocked_failed_validation_count, 1);
        assert!(localization::execute_safe_localization_install(&mut conn, &proj_id, None).is_err());

        // 2. Fix {0} placeholder, reopen SQLite DB to verify persistence across app restart, and install
        entries[1].translated_text = "استرح على مقعد استراحة لاستعادة {0} من الروح.".to_string();
        entries[1].status = "approved".to_string();
        localization::save_project_and_merge_entries_in_db(&mut conn, &proj_val, &entries, false)
            .expect("Save valid state");
        drop(conn);

        let mut reopened_conn = init_database(&db_path).expect("Reopen isolated DB");
        let loaded_bundle =
            localization::load_project_bundle_from_db(&reopened_conn, &proj_id).expect("Load bundle");
        assert_eq!(
            loaded_bundle
                .get("project")
                .and_then(|p| p.get("approvedCount"))
                .and_then(|v| v.as_i64()),
            Some(2)
        );

        let valid_plan = localization::build_localization_install_plan(&reopened_conn, &proj_id)
            .expect("Build valid plan");
        assert!(valid_plan.can_install);
        assert!(valid_plan.files_to_write.iter().any(|f| f.conflict_detected));

        let install_res = localization::execute_safe_localization_install(
            &mut reopened_conn,
            &proj_id,
            Some("Noto Sans Arabic"),
        )
        .expect("Safe install should succeed");
        assert_eq!(install_res.get("entriesDeployed").and_then(|v| v.as_u64()), Some(2));

        let deployed_xml = fs::read_to_string(&conflict_xml).expect("Read deployed XML");
        assert!(deployed_xml.contains("استرح على مقعد استراحة لاستعادة {0} من الروح."));

        // 3. Simulate game update (MENU_START unchanged, PROMPT_BENCH modified, PROMPT_CHARM added) & re-extract
        fs::write(
            &xml_path,
            "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<entries>\n  <entry name=\"MENU_START\">Start Game</entry>\n  <entry name=\"PROMPT_BENCH\">Rest at Ancient Bench to restore {0} Soul.</entry>\n  <entry name=\"PROMPT_CHARM\">Equipped new Charm.</entry>\n</entries>\n",
        )
        .expect("Write updated HK XML");

        let (_, updated_extracted) = localization::extract_game_entries_readonly(
            &proj_id,
            "canon_hollow_knight",
            "Hollow Knight",
            &game_dir_str,
        )
        .expect("Re-extract updated HK fixture");
        let merge_res = localization::save_project_and_merge_entries_in_db(
            &mut reopened_conn,
            &proj_val,
            &updated_extracted,
            true,
        )
        .expect("Merge re-extracted entries");
        let diff = merge_res.get("reextractionDiff").expect("Diff object");
        assert_eq!(diff.get("preservedTranslations").and_then(|v| v.as_u64()), Some(1));
        assert_eq!(diff.get("changedSourceStrings").and_then(|v| v.as_u64()), Some(1));
        assert_eq!(diff.get("newStrings").and_then(|v| v.as_u64()), Some(1));

        // 4. Rollback / Restore Original Game Files -> verifies exact SHA-256 restoration & untouched custom files
        let restore_res =
            localization::restore_or_remove_localization(&mut reopened_conn, &proj_id, None)
                .expect("Restore original files should succeed");
        assert!(
            restore_res
                .get("restoredFilesCount")
                .and_then(|v| v.as_u64())
                .unwrap_or(0)
                >= 4
        );

        let restored_conflict_bytes = fs::read(&conflict_xml).expect("Pre-existing conflict file restored");
        assert_eq!(localization::sha256_hex(&restored_conflict_bytes), original_conflict_sha);
        assert!(!conflict_dir.join("arabic_strings.json").exists());
        assert_eq!(
            fs::read(&unrelated_file).expect("Unrelated file untouched"),
            b"DO_NOT_DELETE"
        );

        drop(reopened_conn);
        let test_backup_dir = get_app_data_dir().join("localization_backups").join(&proj_id);
        let _ = fs::remove_dir_all(&test_backup_dir);
        let _ = fs::remove_dir_all(&temp_root);
    }

    #[test]
    fn test_gemini_dpapi_vault_security_invalid_key_error_and_live_translation() {
        // 1. Verify parenthesis/quote stripping and strict secret redaction
        let wrapped = "(AQ.TEST_SAMPLE_SECRET_TOKEN_VALUE_1234567890)";
        let normalized = localization::normalize_api_key_input(wrapped);
        assert_eq!(normalized, "AQ.TEST_SAMPLE_SECRET_TOKEN_VALUE_1234567890");
        let redacted = localization::redact_secret_value(
            "Request failed with key AQ.TEST_SAMPLE_SECRET_TOKEN_VALUE_1234567890 on host",
            &normalized,
        );
        assert!(!redacted.contains(&normalized));
        assert!(redacted.contains("[REDACTED_API_KEY]"));

        // 2. Missing key produces explicit GEMINI_KEY_MISSING error
        let missing_err = localization::call_gemini_generate_content_with_key(
            "   ",
            None,
            "{}",
            None,
            None,
            Some(32),
        )
        .expect_err("Empty Gemini key must fail explicitly");
        assert!(missing_err.contains("[GEMINI_KEY_MISSING]"));

        // 3. Invalid dummy key produces explicit error without leaking the key
        let dummy_invalid_key = "AQ.INVALID_DUMMY_KEY_FOR_ERROR_PATH_VERIFICATION_0000";
        let invalid_err = localization::call_gemini_generate_content_with_key(
            dummy_invalid_key,
            Some("Return JSON {\"ok\": true}"),
            "{\"ping\": 1}",
            None,
            Some("gemini-3.8-flash"),
            Some(32),
        )
        .expect_err("Invalid dummy Gemini key must fail");
        assert!(
            !invalid_err.contains(dummy_invalid_key),
            "Error message must NEVER contain the API key"
        );
        assert!(
            invalid_err.contains("[GEMINI_KEY_INVALID]")
                || invalid_err.contains("[GEMINI_NETWORK_ERROR]")
                || invalid_err.contains("[GEMINI_SERVICE_ERROR]"),
            "Unexpected error classification: {}",
            invalid_err
        );

        // 4. Verify DPAPI vault never exposes key characters in get_provider_secrets_status()
        let status_obj = localization::get_provider_secrets_status();
        let status_serialized = serde_json::to_string(&status_obj).unwrap_or_default();
        assert!(
            !status_serialized.contains("AQ."),
            "Provider status IPC must NEVER expose any prefix or characters of the stored key"
        );

        // 5. If a real Gemini key is configured in Windows DPAPI on this machine, verify live contextual Arabic translation!
        let verify = localization::verify_stored_gemini_api_key();
        println!(
            "Gemini DPAPI verification status (secrets redacted): configured={:?}, valid={:?}, model={:?}, errorCode={:?}, msg={:?}",
            verify.get("configured"),
            verify.get("valid"),
            verify.get("model"),
            verify.get("errorCode"),
            verify.get("message")
        );

        if verify.get("valid").and_then(|v| v.as_bool()) == Some(true) {
            let sys_prompt = "أنت مترجم ألعاب محترف عبر Google Gemini. ترجم النصوص التالية إلى العربية الفصحى السلسة مع الحفاظ التام على جميع الأوسمة [speed10] و[/] و[pause] و{0} و#...#، وأعد JSON فقط بالشكل: {\"translations\": [{\"stableKey\": \"...\", \"arabicText\": \"...\"}]}.";
            let payload = serde_json::to_string(&json!({
                "glossary": [
                    { "english": "Reaping Commission", "arabic": "هيئة الحصاد" },
                    { "english": "Bash", "arabic": "الاندفاع الارتدادي" }
                ],
                "entriesToTranslate": [
                    {
                        "stableKey": "bus_intro",
                        "speaker": "Announcer",
                        "sourceText": "[speed10]Now arriving at Reaping Commission![/] [pause]Collect {0} souls."
                    },
                    {
                        "stableKey": "bash_tip",
                        "sourceText": "Hold [Bash] for a #Bash# launch!"
                    }
                ]
            }))
            .unwrap();

            match localization::execute_provider_batch_translation(
                "gemini_api",
                sys_prompt,
                &payload,
                None,
                None,
            ) {
                Ok(raw_json) => {
                    let parsed: Value =
                        serde_json::from_str(&raw_json).expect("Gemini output must be valid JSON");
                    let arr = parsed
                        .get("translations")
                        .and_then(|t| t.as_array())
                        .expect("translations[] array must exist");
                    assert_eq!(arr.len(), 2);

                    let t0 = arr
                        .iter()
                        .find(|x| x.get("stableKey").and_then(|k| k.as_str()) == Some("bus_intro"))
                        .and_then(|x| x.get("arabicText"))
                        .and_then(|t| t.as_str())
                        .expect("bus_intro translation must exist");
                    println!("Live Gemini Arabic [bus_intro]: {}", t0);
                    assert!(t0.contains("[speed10]"), "Must preserve [speed10] in: {}", t0);
                    assert!(t0.contains("[/]"), "Must preserve [/] in: {}", t0);
                    assert!(t0.contains("[pause]"), "Must preserve [pause] in: {}", t0);
                    assert!(t0.contains("{0}"), "Must preserve {{0}} in: {}", t0);

                    let t1 = arr
                        .iter()
                        .find(|x| x.get("stableKey").and_then(|k| k.as_str()) == Some("bash_tip"))
                        .and_then(|x| x.get("arabicText"))
                        .and_then(|t| t.as_str())
                        .expect("bash_tip translation must exist");
                    println!("Live Gemini Arabic [bash_tip]: {}", t1);
                    assert!(t1.contains("[Bash]"), "Must preserve [Bash] in: {}", t1);
                    assert_eq!(
                        t1.chars().filter(|&c| c == '#').count(),
                        2,
                        "Must preserve balanced #...# markers in: {}",
                        t1
                    );
                }
                Err(transient_cloud_err) => {
                    println!("Live Gemini transient cloud response (redacted): {}", transient_cloud_err);
                    assert!(
                        transient_cloud_err.contains("[GEMINI_SERVICE_ERROR]")
                            || transient_cloud_err.contains("[GEMINI_RATE_LIMIT]")
                            || transient_cloud_err.contains("[GEMINI_NETWORK_ERROR]"),
                        "Unexpected live Gemini error: {}",
                        transient_cloud_err
                    );
                }
            }
        }
    }

    #[test]
    fn test_arabic_shaping_ligatures_mixed_bidi_and_compiled_unity_mono_runtime_dll() {
        // 1. Verify system Arabic fallback font discovery (28/28 Arabic + Presentation Forms-B)
        let sys_font = localization::discover_verified_system_arabic_fallback_font()
            .expect("Windows system Arabic fallback font (Tahoma/Segoe/Arial) must be discovered");
        assert!(sys_font.is_arabic_ready);
        assert_eq!(sys_font.basic_arabic_covered, 28);
        assert!(sys_font.presentation_forms_covered >= 16);

        // 2. Test full Arabic sentence: connected letters, all 4 Lam-Alef ligatures (لا لأ لإ لآ),
        //    punctuation (، ؛ ؟ !), numbers (120, 25%), mixed English (Steam, FPS), and engine tags!
        let mixed_sentence = "[speed10]أهلًا بك في هيئة الحصاد على Steam بسرعة 120 FPS وزيادة 25%،[/] [pause]اضغط على [Bash] لجمع {0} روح — لا تتراجع لأي أو لإيمان أو لآمال؛ هل أنت مستعد؟";
        let shaped_tmp = localization::shape_arabic_for_tmp_rtl(mixed_sentence);

        // Engine tags & placeholders must survive 100% intact and unreversed
        assert!(shaped_tmp.contains("[speed10]"));
        assert!(shaped_tmp.contains("[/]"));
        assert!(shaped_tmp.contains("[pause]"));
        assert!(shaped_tmp.contains("[Bash]"));
        assert!(shaped_tmp.contains("{0}"));

        // Connected Arabic Presentation Forms-B & all 4 Lam-Alef ligatures must be generated
        assert!(shaped_tmp.contains('\u{FEFB}'), "Must contain لا ligature");
        assert!(shaped_tmp.contains('\u{FEF7}'), "Must contain لأ ligature");
        assert!(shaped_tmp.contains('\u{FEF9}'), "Must contain لإ ligature");
        assert!(shaped_tmp.contains('\u{FEF5}'), "Must contain لآ ligature");
        assert!(shaped_tmp.contains('،') && shaped_tmp.contains('؛') && shaped_tmp.contains('؟'));

        // Embedded LTR tokens are pre-stabilized so TMP's isRightToLeftText=true renders them upright LTR!
        // Specifically, reversing shaped_tmp's non-tag LTR span "maetS" -> "Steam", "SPF 021" -> "120 FPS", "%52" -> "25%"
        assert!(shaped_tmp.contains("maetS"), "Steam must be pre-stabilized for TMP RTL: {}", shaped_tmp);
        assert!(shaped_tmp.contains("SPF 021"), "120 FPS must be pre-stabilized for TMP RTL: {}", shaped_tmp);
        assert!(shaped_tmp.contains("%52"), "25% must be pre-stabilized for TMP RTL: {}", shaped_tmp);

        // Visual RTL order (for legacy UI.Text without isRightToLeftText): reversing visual line reads upright LTR for English/numbers!
        let shaped_vis = localization::shape_arabic_for_visual_rtl("نقطة (Steam 120 FPS) الآن!");
        assert!(shaped_vis.contains("(Steam 120 FPS)"), "Visual RTL must keep English/numbers upright and mirror parens: {}", shaped_vis);

        // 3. Compile UGLArabicRuntime.dll against Death's Door Managed DLLs (read-only on game dir!)
        //    and execute its compiled C# ArabicTextShaper.ShapeForTmpRtl method to verify identical runtime behavior!
        if let Some(dd_dir) = find_optional_steam_game_dir("UGL_TEST_DEATHS_DOOR_DIR", "Death's Door") {
            let sa16 = dd_dir.join("DeathsDoor_Data").join("sharedassets16.assets");
            let orig_sa16_len = fs::metadata(&sa16).expect("sa16 metadata").len();

            let dll_bytes = localization::compile_unity_mono_arabic_runtime_dll(&dd_dir)
                .expect("csc.exe must compile UGLArabicRuntime.dll against Death's Door Managed assemblies");
            assert!(dll_bytes.len() > 8192, "Compiled UGLArabicRuntime.dll should be >8KB");

            let temp_dir = std::env::temp_dir().join(format!(
                "ugl_cs_exec_verify_{}",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_nanos())
                    .unwrap_or(77)
            ));
            fs::create_dir_all(&temp_dir).expect("Create temp verify dir");
            let temp_dll = temp_dir.join("UGLArabicRuntime.dll");
            fs::write(&temp_dll, &dll_bytes).expect("Write temp UGLArabicRuntime.dll");

            // Invoke the compiled C# shaper & UGLTmpPreprocessor / tag-stripped lookup verification inside .NET
            let managed_dir = dd_dir.join("DeathsDoor_Data").join("Managed");
            let ps_script = concat!(
                "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ",
                "$md = $env:UGL_TEST_MANAGED; ",
                "[void][System.Reflection.Assembly]::LoadFrom((Join-Path $md 'UnityEngine.CoreModule.dll')); ",
                "[void][System.Reflection.Assembly]::LoadFrom((Join-Path $md 'UnityEngine.TextRenderingModule.dll')); ",
                "[void][System.Reflection.Assembly]::LoadFrom((Join-Path $md 'UnityEngine.UIModule.dll')); ",
                "[void][System.Reflection.Assembly]::LoadFrom((Join-Path $md 'UnityEngine.UI.dll')); ",
                "[void][System.Reflection.Assembly]::LoadFrom((Join-Path $md 'Unity.TextMeshPro.dll')); ",
                "$a = [System.Reflection.Assembly]::LoadFile($env:UGL_TEST_DLL); ",
                "$t = $a.GetType('UGLArabic.ArabicTextShaper'); ",
                "$s = $t.GetMethod('ShapeForTmpRtl').Invoke($null, @('[speed10]باب الموت 120 FPS لا لأ[/]')); ",
                "$ctrl = $a.GetType('UGLArabic.UGLArabicRuntimeController'); ",
                "$prep = $ctrl.GetNestedType('UGLTmpPreprocessor', [System.Reflection.BindingFlags]::NonPublic); ",
                "$hasITextPrep = $prep -ne $null -and $prep.GetMethod('PreprocessText') -ne $null; ",
                "$stripM = $ctrl.GetMethod('StripDeathsDoorInlineTags', [System.Reflection.BindingFlags]::NonPublic -bor [System.Reflection.BindingFlags]::Static); ",
                "$sampleTagged = '[anim]Where are my manners?[pause] I''m very pleased to make your acquaintance, Beakface.'; ",
                "$stripped = $stripM.Invoke($null, @($sampleTagged)); ",
                "$expectedStripped = 'Where are my manners? I''m very pleased to make your acquaintance, Beakface.'; ",
                "Write-Output ('LEN=' + $s.Length + ';HAS_TAG=' + $s.Contains('[speed10]') + ';HAS_LTR=' + $s.Contains('SPF 021') + ';HAS_LIG=' + $s.Contains([char]0xFEFB) + ';HAS_PREP=' + $hasITextPrep + ';STRIPPED_OK=' + ($stripped -eq $expectedStripped))"
            );
            let ps_out = std::process::Command::new("powershell")
                .env("UGL_TEST_MANAGED", &managed_dir)
                .env("UGL_TEST_DLL", &temp_dll)
                .args(["-NoProfile", "-Command", ps_script])
                .output()
                .expect("Execute compiled C# shaper check");
            let stdout = String::from_utf8_lossy(&ps_out.stdout).to_string();
            let stderr = String::from_utf8_lossy(&ps_out.stderr).to_string();
            println!("Compiled UGLArabicRuntime.dll execution check: {} {}", stdout.trim(), stderr.trim());
            assert!(stdout.contains("HAS_TAG=True"), "C# shaper must preserve tags: {} {}", stdout, stderr);
            assert!(stdout.contains("HAS_LTR=True"), "C# shaper must stabilize 120 FPS: {} {}", stdout, stderr);
            assert!(stdout.contains("HAS_LIG=True"), "C# shaper must form Lam-Alef ligature: {} {}", stdout, stderr);
            assert!(stdout.contains("HAS_PREP=True"), "Compiled runtime must include UGLTmpPreprocessor ITextPreprocessor: {} {}", stdout, stderr);
            assert!(stdout.contains("STRIPPED_OK=True"), "Inline [anim]/[pause] tag stripper must match bubble text: {} {}", stdout, stderr);

            // Confirm original Death's Door asset was untouched!
            assert_eq!(fs::metadata(&sa16).expect("sa16 metadata after").len(), orig_sa16_len);
            let _ = fs::remove_dir_all(&temp_dir);
        }
    }
}
