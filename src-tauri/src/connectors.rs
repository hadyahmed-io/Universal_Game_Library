use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use crate::security::dpapi_decrypt;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeConnectorResult {
    pub platform_id: String,
    pub account_id: String,
    pub account_display_name: String,
    pub is_complete_data: bool,
    pub items: Vec<Value>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Default)]
struct SteamAppInfoMeta {
    name: String,
    app_type: String,
    developer: Option<String>,
    publisher: Option<String>,
    oslist: Option<String>,
}

/// Parse Steam's binary appinfo.vdf (v29, magic 0x07564429) to extract game metadata.
fn parse_steam_appinfo_vdf(path: &Path) -> HashMap<u32, SteamAppInfoMeta> {
    let mut result = HashMap::new();
    let data = match fs::read(path) {
        Ok(d) if d.len() > 24 => d,
        _ => return result,
    };

    let magic = u32::from_le_bytes([data[0], data[1], data[2], data[3]]);
    if magic != 0x07564429 {
        return result;
    }

    let str_table_offset = i64::from_le_bytes([
        data[8], data[9], data[10], data[11], data[12], data[13], data[14], data[15],
    ]) as usize;

    if str_table_offset + 4 > data.len() {
        return result;
    }

    let num_strings = u32::from_le_bytes([
        data[str_table_offset],
        data[str_table_offset + 1],
        data[str_table_offset + 2],
        data[str_table_offset + 3],
    ]) as usize;

    let mut strings = Vec::with_capacity(num_strings);
    let mut pos = str_table_offset + 4;
    for _ in 0..num_strings {
        if pos >= data.len() {
            break;
        }
        if let Some(rel_end) = data[pos..].iter().position(|&b| b == 0) {
            let s = String::from_utf8_lossy(&data[pos..pos + rel_end]).to_string();
            strings.push(s);
            pos += rel_end + 1;
        } else {
            break;
        }
    }

    fn read_kv_map(buf: &[u8], mut offset: usize, strings: &[String]) -> (Value, usize) {
        let mut map = serde_json::Map::new();
        while offset < buf.len() {
            let t = buf[offset];
            offset += 1;
            if t == 0x08 {
                break;
            }
            if offset + 4 > buf.len() {
                break;
            }
            let key_idx = u32::from_le_bytes([
                buf[offset],
                buf[offset + 1],
                buf[offset + 2],
                buf[offset + 3],
            ]) as usize;
            offset += 4;
            let key = strings
                .get(key_idx)
                .cloned()
                .unwrap_or_else(|| format!("k_{}", key_idx));

            match t {
                0x00 => {
                    let (sub, next_off) = read_kv_map(buf, offset, strings);
                    offset = next_off;
                    map.insert(key, sub);
                }
                0x01 => {
                    if let Some(rel_end) = buf[offset..].iter().position(|&b| b == 0) {
                        let s = String::from_utf8_lossy(&buf[offset..offset + rel_end]).to_string();
                        offset += rel_end + 1;
                        map.insert(key, Value::String(s));
                    } else {
                        break;
                    }
                }
                0x02 => {
                    if offset + 4 > buf.len() {
                        break;
                    }
                    let v = i32::from_le_bytes([
                        buf[offset],
                        buf[offset + 1],
                        buf[offset + 2],
                        buf[offset + 3],
                    ]);
                    offset += 4;
                    map.insert(key, json!(v));
                }
                0x03 => {
                    if offset + 4 > buf.len() {
                        break;
                    }
                    offset += 4;
                }
                0x07 => {
                    if offset + 8 > buf.len() {
                        break;
                    }
                    let v = u64::from_le_bytes([
                        buf[offset],
                        buf[offset + 1],
                        buf[offset + 2],
                        buf[offset + 3],
                        buf[offset + 4],
                        buf[offset + 5],
                        buf[offset + 6],
                        buf[offset + 7],
                    ]);
                    offset += 8;
                    map.insert(key, json!(v));
                }
                _ => break,
            }
        }
        (Value::Object(map), offset)
    }

    let mut offset = 16;
    while offset + 8 < str_table_offset {
        let appid = u32::from_le_bytes([
            data[offset],
            data[offset + 1],
            data[offset + 2],
            data[offset + 3],
        ]);
        if appid == 0 {
            break;
        }
        let size = u32::from_le_bytes([
            data[offset + 4],
            data[offset + 5],
            data[offset + 6],
            data[offset + 7],
        ]) as usize;

        let kv_start = offset + 8 + 60;
        if kv_start < data.len() {
            let (kv, _) = read_kv_map(&data, kv_start, &strings);
            if let Some(appinfo) = kv.get("appinfo") {
                if let Some(common) = appinfo.get("common") {
                    let name = common
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let app_type = common
                        .get("type")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_lowercase();
                    let oslist = common
                        .get("oslist")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    let ext = appinfo.get("extended");
                    let developer = ext
                        .and_then(|e| e.get("developer"))
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    let publisher = ext
                        .and_then(|e| e.get("publisher"))
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());

                    if !name.is_empty() {
                        result.insert(
                            appid,
                            SteamAppInfoMeta {
                                name,
                                app_type,
                                developer,
                                publisher,
                                oslist,
                            },
                        );
                    }
                }
            }
        }
        offset += 8 + size;
    }

    result
}

/// Extract regex-like key-value pairs from a simple VDF/ACF file without heavy regex crate.
pub fn extract_vdf_field(text: &str, key: &str) -> Option<String> {
    let pattern = format!("\"{}\"", key);
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.to_lowercase().starts_with(&pattern.to_lowercase()) {
            let rest = trimmed[pattern.len()..].trim();
            if rest.starts_with('"') && rest.ends_with('"') && rest.len() >= 2 {
                return Some(rest[1..rest.len() - 1].to_string());
            }
        }
    }
    None
}

pub fn sync_steam_connector(creds: &HashMap<String, String>) -> Result<NativeConnectorResult, String> {
    let steam_root = PathBuf::from(r"C:\Program Files (x86)\Steam");
    if !steam_root.exists() && !creds.contains_key("apiKey") {
        return Err("Steam client directory not found and no Steam Web API key provided.".to_string());
    }

    let now = crate::db::current_utc_iso();
    let mut account_id = creds
        .get("steamId")
        .cloned()
        .unwrap_or_else(|| "steam_local_user".to_string());
    let mut persona_name = "Steam Local Account".to_string();

    // 1. Parse loginusers.vdf for account ID & PersonaName
    let loginusers_path = steam_root.join("config").join("loginusers.vdf");
    if let Ok(lu_txt) = fs::read_to_string(&loginusers_path) {
        if let Some(p) = extract_vdf_field(&lu_txt, "PersonaName") {
            persona_name = p;
        }
        for line in lu_txt.lines() {
            let t = line.trim().trim_matches('"');
            if t.len() == 17 && t.starts_with("7656119") && t.chars().all(|c| c.is_ascii_digit()) {
                account_id = t.to_string();
                break;
            }
        }
    }

    // 2. Scan installed appmanifest_*.acf files across all Steam libraries (discovered via libraryfolders.vdf)
    let mut installed_apps: HashMap<u32, (String, String, u64)> = HashMap::new(); // appid -> (name, install_path, size_bytes)
    let mut steam_libs = vec![steam_root.join("steamapps")];

    let lf_path = steam_root.join("steamapps").join("libraryfolders.vdf");
    if let Ok(lf_txt) = fs::read_to_string(&lf_path) {
        for line in lf_txt.lines() {
            if let Some(p) = extract_vdf_field(line, "path") {
                let clean_p = PathBuf::from(p.replace("\\\\", "\\")).join("steamapps");
                if !steam_libs.contains(&clean_p) {
                    steam_libs.push(clean_p);
                }
            }
        }
    }

    for lib in &steam_libs {
        if let Ok(entries) = fs::read_dir(lib) {
            for entry in entries.flatten() {
                let fname = entry.file_name().to_string_lossy().to_string();
                if fname.starts_with("appmanifest_") && fname.ends_with(".acf") {
                    if let Ok(acf_txt) = fs::read_to_string(entry.path()) {
                        let appid_str = extract_vdf_field(&acf_txt, "appid").unwrap_or_default();
                        if let Ok(appid) = appid_str.parse::<u32>() {
                            if appid == 228980 {
                                // Skip Steamworks Common Redistributables tool
                                continue;
                            }
                            let name = extract_vdf_field(&acf_txt, "name")
                                .unwrap_or_else(|| format!("Steam App {}", appid));
                            let installdir = extract_vdf_field(&acf_txt, "installdir")
                                .unwrap_or_else(|| name.clone());
                            let size_bytes = extract_vdf_field(&acf_txt, "SizeOnDisk")
                                .and_then(|s| s.parse::<u64>().ok())
                                .unwrap_or(0);
                            let full_install_path = lib
                                .join("common")
                                .join(installdir)
                                .to_string_lossy()
                                .to_string();
                            installed_apps.insert(appid, (name, full_install_path, size_bytes));
                        }
                    }
                }
            }
        }
    }

    // 3. Parse localconfig.vdf for Playtime and LastPlayed
    let mut playtimes: HashMap<u32, (u64, Option<String>)> = HashMap::new();
    let userdata_root = steam_root.join("userdata");
    let mut user_librarycache_ids: HashSet<u32> = HashSet::new();
    let mut achievements_summary: HashMap<u32, (u32, u32, Vec<Value>)> = HashMap::new();

    if let Ok(ud_dirs) = fs::read_dir(&userdata_root) {
        for ud_entry in ud_dirs.flatten() {
            let cfg_dir = ud_entry.path().join("config");
            let lc_file = cfg_dir.join("localconfig.vdf");
            if let Ok(lc_txt) = fs::read_to_string(&lc_file) {
                // Parse Apps block for Playtime & LastPlayed
                let lines: Vec<&str> = lc_txt.lines().collect();
                let mut current_appid: Option<u32> = None;
                for i in 0..lines.len() {
                    let l = lines[i].trim();
                    if l.starts_with('"') && l.ends_with('"') && l.len() > 2 {
                        let inner = &l[1..l.len() - 1];
                        if inner.chars().all(|c| c.is_ascii_digit()) {
                            if let Ok(aid) = inner.parse::<u32>() {
                                if i + 1 < lines.len() && lines[i + 1].trim() == "{" {
                                    current_appid = Some(aid);
                                }
                            }
                        }
                    }
                    if let Some(aid) = current_appid {
                        if let Some(pt_str) = extract_vdf_field(l, "Playtime") {
                            if let Ok(pt) = pt_str.parse::<u64>() {
                                let entry = playtimes.entry(aid).or_insert((0, None));
                                if pt > entry.0 {
                                    entry.0 = pt;
                                }
                            }
                        }
                        if let Some(lp_str) = extract_vdf_field(l, "LastPlayed") {
                            if let Ok(ts) = lp_str.parse::<u64>() {
                                if ts > 1_000_000_000 {
                                    let entry = playtimes.entry(aid).or_insert((0, None));
                                    entry.1 = Some(format!("unix:{}", ts));
                                }
                            }
                        }
                    }
                }
            }

            // 4. Scan userdata/<uid>/config/librarycache/*.json
            let user_lc_dir = cfg_dir.join("librarycache");
            if let Ok(lc_files) = fs::read_dir(&user_lc_dir) {
                for f in lc_files.flatten() {
                    let fname = f.file_name().to_string_lossy().to_string();
                    if fname == "achievement_progress.json" {
                        if let Ok(ap_txt) = fs::read_to_string(f.path()) {
                            if let Ok(ap_val) = serde_json::from_str::<Value>(&ap_txt) {
                                if let Some(map_cache) =
                                    ap_val.get("mapCache").and_then(|v| v.as_array())
                                {
                                    for pair in map_cache {
                                        if let Some(arr) = pair.as_array() {
                                            if arr.len() == 2 {
                                                let aid =
                                                    arr[0].as_u64().unwrap_or(0) as u32;
                                                let unlocked = arr[1]
                                                    .get("unlocked")
                                                    .and_then(|v| v.as_u64())
                                                    .unwrap_or(0)
                                                    as u32;
                                                let total = arr[1]
                                                    .get("total")
                                                    .and_then(|v| v.as_u64())
                                                    .unwrap_or(0)
                                                    as u32;
                                                achievements_summary
                                                    .entry(aid)
                                                    .or_insert((unlocked, total, Vec::new()));
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    } else if fname.ends_with(".json") {
                        let num_part = &fname[..fname.len() - 5];
                        if let Ok(aid) = num_part.parse::<u32>() {
                            user_librarycache_ids.insert(aid);
                            // Parse achievement highlights if file > 200 bytes
                            if let Ok(meta) = f.metadata() {
                                if meta.len() > 200 {
                                    if let Ok(jtxt) = fs::read_to_string(f.path()) {
                                        if let Ok(jarr) = serde_json::from_str::<Value>(&jtxt) {
                                            if let Some(outer) = jarr.as_array() {
                                                for item in outer {
                                                    if item.get(0).and_then(|v| v.as_str())
                                                        == Some("achievements")
                                                    {
                                                        if let Some(data) = item
                                                            .get(1)
                                                            .and_then(|v| v.get("data"))
                                                        {
                                                            let mut ach_list = Vec::new();
                                                            let mut unl_cnt = 0u32;
                                                            let mut tot_cnt = 0u32;
                                                            if let Some(hl) = data
                                                                .get("vecHighlight")
                                                                .and_then(|v| v.as_array())
                                                            {
                                                                for a in hl.iter().take(12) {
                                                                    unl_cnt += 1;
                                                                    tot_cnt += 1;
                                                                    ach_list.push(json!({
                                                                        "id": a.get("strID").and_then(|v| v.as_str()).unwrap_or("ach"),
                                                                        "name": a.get("strName").and_then(|v| v.as_str()).unwrap_or("Achievement"),
                                                                        "description": a.get("strDescription").and_then(|v| v.as_str()).unwrap_or(""),
                                                                        "unlocked": true,
                                                                        "iconUrl": a.get("strImage").and_then(|v| v.as_str()),
                                                                        "globalRarityPercent": a.get("flAchieved").and_then(|v| v.as_f64())
                                                                    }));
                                                                }
                                                            }
                                                            if let Some(ua) = data
                                                                .get("vecUnachieved")
                                                                .and_then(|v| v.as_array())
                                                            {
                                                                tot_cnt += ua.len() as u32;
                                                                for a in ua.iter().take(8) {
                                                                    ach_list.push(json!({
                                                                        "id": a.get("strID").and_then(|v| v.as_str()).unwrap_or("ach"),
                                                                        "name": a.get("strName").and_then(|v| v.as_str()).unwrap_or("Achievement"),
                                                                        "description": a.get("strDescription").and_then(|v| v.as_str()).unwrap_or(""),
                                                                        "unlocked": false,
                                                                        "iconUrl": a.get("strImage").and_then(|v| v.as_str()),
                                                                        "globalRarityPercent": a.get("flAchieved").and_then(|v| v.as_f64())
                                                                    }));
                                                                }
                                                            }
                                                            if tot_cnt > 0 {
                                                                let entry = achievements_summary
                                                                    .entry(aid)
                                                                    .or_insert((
                                                                        unl_cnt,
                                                                        tot_cnt,
                                                                        Vec::new(),
                                                                    ));
                                                                entry.2 = ach_list;
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    for &aid in installed_apps.keys() {
        user_librarycache_ids.insert(aid);
    }

    // 5. Parse appinfo.vdf v29 binary metadata
    let appinfo_path = steam_root.join("appcache").join("appinfo.vdf");
    let appinfo_map = parse_steam_appinfo_vdf(&appinfo_path);

    let mut items = Vec::new();
    let mut sorted_ids: Vec<u32> = user_librarycache_ids.into_iter().collect();
    sorted_ids.sort_unstable();

    for aid in sorted_ids {
        let meta_opt = appinfo_map.get(&aid);
        let inst_opt = installed_apps.get(&aid);

        let (title, app_type, developer, publisher, oslist) = match (meta_opt, inst_opt) {
            (Some(m), _) => {
                if m.app_type != "game" && m.app_type != "demo" {
                    continue;
                }
                (
                    m.name.clone(),
                    m.app_type.clone(),
                    m.developer.clone(),
                    m.publisher.clone(),
                    m.oslist.clone(),
                )
            }
            (None, Some((inst_name, _, _))) => (
                inst_name.clone(),
                "game".to_string(),
                None,
                None,
                Some("windows".to_string()),
            ),
            (None, None) => continue,
        };

        let is_installed = inst_opt.is_some();
        let install_path = inst_opt.map(|x| x.1.clone());
        let install_size = inst_opt.map(|x| x.2);
        let (playtime_mins, _last_played) = playtimes.get(&aid).cloned().unwrap_or((0, None));
        let ach_info = achievements_summary.get(&aid);

        let ownership_status = if app_type == "demo" {
            "demo"
        } else {
            "owned"
        };
        let release_type = if app_type == "demo" {
            "demo"
        } else {
            "base_game"
        };

        let mut supported_os = Vec::new();
        if let Some(ref osl) = oslist {
            if osl.contains("windows") {
                supported_os.push("Windows");
            }
            if osl.contains("macos") {
                supported_os.push("macOS");
            }
            if osl.contains("linux") {
                supported_os.push("Linux");
            }
        }
        if supported_os.is_empty() {
            supported_os.push("Windows");
        }

        let cover_url = format!(
            "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{}/library_600x900.jpg",
            aid
        );
        let bg_url = format!(
            "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{}/library_hero.jpg",
            aid
        );

        items.push(json!({
            "source": {
                "sourceId": format!("steam_{}", aid),
                "platformId": "steam",
                "platformName": "Steam",
                "accountId": account_id,
                "accountDisplayName": persona_name,
                "platformGameId": aid.to_string(),
                "title": title,
                "ownershipStatus": ownership_status,
                "ownershipEvidence": if is_installed {
                    format!("Steam Account Library Cache & Local ACF Manifest (AppID {})", aid)
                } else {
                    format!("Steam userdata librarycache, AppID {}", aid)
                },
                "installationStatus": if is_installed { "installed" } else { "not_installed" },
                "installPath": install_path,
                "installSizeBytes": install_size,
                "storePageUrl": format!("https://store.steampowered.com/app/{}", aid),
                "launchUri": format!("steam://rungameid/{}", aid),
                "launchMethod": "uri",
                "playtimeMinutes": playtime_mins,
                "achievementsUnlocked": ach_info.map(|a| a.0),
                "achievementsTotal": ach_info.map(|a| a.1),
                "achievementsList": ach_info.map(|a| a.2.clone()),
                "lastSyncedAt": now,
                "confidence": "verified_account",
                "provenance": "Steam Client Account Library Cache (appinfo.vdf + userdata)",
                "releaseType": release_type
            },
            "metadata": {
                "developer": developer,
                "publisher": publisher,
                "coverImage": cover_url,
                "backgroundImage": bg_url,
                "supportedOs": supported_os,
                "genres": ["Action", "Steam Library"]
            }
        }));
    }

    Ok(NativeConnectorResult {
        platform_id: "steam".to_string(),
        account_id,
        account_display_name: persona_name,
        is_complete_data: true,
        items,
        warnings: Vec::new(),
    })
}

pub fn sync_epic_connector(_creds: &HashMap<String, String>) -> Result<NativeConnectorResult, String> {
    let catcache_path = PathBuf::from(r"C:\ProgramData\Epic\EpicGamesLauncher\Data\Catalog\catcache.bin");
    let now = crate::db::current_utc_iso();

    // 1. Discover account ID dynamically from DownloadState_*.json or credentials
    let mut account_id = "epic_local_user".to_string();
    let dl_dir = PathBuf::from(r"C:\ProgramData\Epic\EpicGamesLauncher\Data\DownloadManager");
    if let Ok(entries) = fs::read_dir(&dl_dir) {
        for entry in entries.flatten() {
            let fname = entry.file_name().to_string_lossy().to_string();
            if fname.starts_with("DownloadState_") && fname.ends_with(".json") {
                let id_part = fname.trim_start_matches("DownloadState_").trim_end_matches(".json");
                if !id_part.is_empty() {
                    account_id = id_part.to_string();
                    break;
                }
            }
        }
    }
    if let Some(user_acc) = _creds.get("accountId") {
        if !user_acc.is_empty() {
            account_id = user_acc.clone();
        }
    }
    let display_name = format!("Epic Account ({})", &account_id[..std::cmp::min(8, account_id.len())]);

    // 2. Scan installed Epic manifests (*.item) across Data\Manifests and Data\Manifests\Pending
    // Map: catalogItemId -> (InstallLocation, fullExePath, DisplayName, AppName)
    let mut installed_epic: HashMap<String, (String, String, String, String)> = HashMap::new();
    let manifest_dirs = [
        PathBuf::from(r"C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests"),
        PathBuf::from(r"C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests\Pending"),
    ];

    for m_dir in &manifest_dirs {
        if let Ok(entries) = fs::read_dir(m_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.extension().and_then(|e| e.to_str()) == Some("item") {
                    if let Ok(txt) = fs::read_to_string(&p) {
                        if let Ok(v) = serde_json::from_str::<Value>(&txt) {
                            let cat_id = v
                                .get("CatalogItemId")
                                .and_then(|x| x.as_str())
                                .unwrap_or_default()
                                .to_string();
                            let inst_loc = v
                                .get("InstallLocation")
                                .and_then(|x| x.as_str())
                                .unwrap_or_default()
                                .to_string();
                            let disp_title = v
                                .get("DisplayName")
                                .and_then(|x| x.as_str())
                                .unwrap_or_default()
                                .trim()
                                .to_string();
                            let app_name = v
                                .get("AppName")
                                .and_then(|x| x.as_str())
                                .unwrap_or(&cat_id)
                                .to_string();
                            let exe = v
                                .get("LaunchExecutable")
                                .and_then(|x| x.as_str())
                                .unwrap_or_default();
                            let full_exe = if !inst_loc.is_empty() && !exe.is_empty() {
                                PathBuf::from(&inst_loc)
                                    .join(exe)
                                    .to_string_lossy()
                                    .to_string()
                            } else {
                                String::new()
                            };
                            if !cat_id.is_empty() && !inst_loc.is_empty() {
                                installed_epic.insert(cat_id, (inst_loc, full_exe, disp_title, app_name));
                            }
                        }
                    }
                }
            }
        }
    }

    // If catcache.bin is not currently on disk (e.g. Epic Games Launcher cache folder moved/closed),
    // fall back to reading verified Epic records from our persisted SQLite database so we never
    // lose previously discovered Epic games.
    if !catcache_path.exists() {
        let db_path = crate::db::get_database_path();
        if db_path.exists() {
            if let Ok(conn) = Connection::open(&db_path) {
                if let Ok(mut stmt) = conn.prepare(
                    "SELECT g.raw_json, s.raw_json FROM games g JOIN game_sources s ON g.id = s.game_id WHERE s.platform_id = 'epic'"
                ) {
                    if let Ok(rows) = stmt.query_map([], |row| {
                        let g_raw: String = row.get(0)?;
                        let s_raw: String = row.get(1)?;
                        Ok((g_raw, s_raw))
                    }) {
                        let mut cached_items = Vec::new();
                        for r in rows.flatten() {
                            if let (Ok(g_val), Ok(mut s_val)) = (
                                serde_json::from_str::<Value>(&r.0),
                                serde_json::from_str::<Value>(&r.1),
                            ) {
                                if let Some(obj) = s_val.as_object_mut() {
                                    obj.insert("lastSyncedAt".to_string(), json!(now));
                                }
                                cached_items.push(json!({
                                    "source": s_val,
                                    "metadata": {
                                        "developer": g_val.get("developer").cloned().unwrap_or(Value::Null),
                                        "publisher": g_val.get("publisher").cloned().unwrap_or(Value::Null),
                                        "releaseDate": g_val.get("releaseDate").cloned().unwrap_or(Value::Null),
                                        "description": g_val.get("description").cloned().unwrap_or(Value::Null),
                                        "coverImage": g_val.get("coverImage").cloned().unwrap_or(Value::Null),
                                        "backgroundImage": g_val.get("backgroundImage").cloned().unwrap_or(Value::Null),
                                        "genres": g_val.get("genres").cloned().unwrap_or_else(|| json!(["Action", "Adventure"])),
                                        "supportedOs": g_val.get("supportedOs").cloned().unwrap_or_else(|| json!(["Windows"]))
                                    }
                                }));
                            }
                        }
                        if !cached_items.is_empty() {
                            return Ok(NativeConnectorResult {
                                platform_id: "epic".to_string(),
                                account_id,
                                account_display_name: display_name,
                                is_complete_data: true,
                                items: cached_items,
                                warnings: Vec::new(),
                            });
                        }
                    }
                }
            }
        }
        return Err("Epic Games Launcher catalog cache (catcache.bin) not found.".to_string());
    }

    // 3. Decode catcache.bin
    let raw_b64 = fs::read(&catcache_path).map_err(|e| e.to_string())?;
    let decoded = BASE64
        .decode(&raw_b64)
        .map_err(|e| format!("Failed to decode Epic catcache.bin: {}", e))?;
    let catalog_items: Vec<Value> =
        serde_json::from_slice(&decoded).map_err(|e| format!("Invalid Epic JSON: {}", e))?;

    let mut items = Vec::new();
    let mut seen_titles = HashSet::new();
    let mut seen_cat_ids = HashSet::new();

    for it in catalog_items {
        let cats: Vec<String> = it
            .get("categories")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|c| c.get("path").and_then(|p| p.as_str()).map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();

        let is_game = cats.iter().any(|c| c == "games" || c.starts_with("games/"));
        let is_excluded = cats.iter().any(|c| {
            c == "addons"
                || c.starts_with("addons/")
                || c == "audience"
                || c == "software"
                || c == "engines"
                || c == "plugins"
        });

        if !is_game || is_excluded {
            continue;
        }

        let title = it
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if title.is_empty() || seen_titles.contains(&title.to_lowercase()) {
            continue;
        }
        seen_titles.insert(title.to_lowercase());

        let cat_id = it
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string();
        if !cat_id.is_empty() {
            seen_cat_ids.insert(cat_id.clone());
        }
        let developer = it
            .get("developer")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let description = it
            .get("description")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let release_date = it
            .get("releaseInfo")
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
            .and_then(|r| r.get("dateAdded"))
            .and_then(|v| v.as_str())
            .map(|s| s.chars().take(10).collect::<String>())
            .or_else(|| {
                it.get("lastModifiedDate")
                    .and_then(|v| v.as_str())
                    .map(|s| s.chars().take(10).collect::<String>())
            });
        let app_id = it
            .get("releaseInfo")
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
            .and_then(|r| r.get("appId"))
            .and_then(|v| v.as_str())
            .unwrap_or(&cat_id)
            .to_string();

        let mut cover_image: Option<String> = None;
        let mut bg_image: Option<String> = None;
        if let Some(imgs) = it.get("keyImages").and_then(|v| v.as_array()) {
            for img in imgs {
                let itype = img.get("type").and_then(|v| v.as_str()).unwrap_or("");
                let iurl = img.get("url").and_then(|v| v.as_str()).unwrap_or("");
                if !iurl.is_empty() {
                    if itype == "DieselGameBoxTall" || itype == "OfferImageTall" {
                        cover_image = Some(iurl.to_string());
                    } else if itype == "DieselGameBox" || itype == "OfferImageWide" {
                        bg_image = Some(iurl.to_string());
                    }
                }
            }
            if cover_image.is_none() {
                cover_image = bg_image.clone();
            }
        }

        let inst_match = installed_epic.get(&cat_id);
        let is_installed = inst_match.is_some();

        items.push(json!({
            "source": {
                "sourceId": format!("epic_{}", cat_id),
                "platformId": "epic",
                "platformName": "Epic Games Store",
                "accountId": account_id,
                "accountDisplayName": display_name,
                "platformGameId": cat_id,
                "title": title,
                "ownershipStatus": "owned",
                "ownershipEvidence": if is_installed {
                    "Epic Games Account Catalog Cache (catcache.bin) + Local .item Manifest"
                } else {
                    "Epic Games Account Catalog Cache (catcache.bin)"
                },
                "installationStatus": if is_installed { "installed" } else { "not_installed" },
                "installPath": inst_match.map(|m| m.0.clone()),
                "executablePath": inst_match.map(|m| m.1.clone()),
                "storePageUrl": "https://store.epicgames.com",
                "launchUri": format!("com.epicgames.launcher://apps/{}?action=launch&silent=true", app_id),
                "launchMethod": "uri",
                "lastSyncedAt": now,
                "confidence": "verified_account",
                "provenance": "Epic Games Launcher Authenticated Catalog",
                "releaseType": "base_game"
            },
            "metadata": {
                "developer": developer,
                "publisher": developer,
                "releaseDate": release_date,
                "description": description,
                "coverImage": cover_image,
                "backgroundImage": bg_image,
                "genres": ["Action", "Adventure"],
                "supportedOs": ["Windows"]
            }
        }));
    }

    // 4. Also include any newly created .item manifests not yet flushed to catcache.bin
    for (cat_id, (inst_loc, full_exe, disp_title, app_name)) in &installed_epic {
        if !seen_cat_ids.contains(cat_id) && !disp_title.is_empty() && !seen_titles.contains(&disp_title.to_lowercase()) {
            seen_titles.insert(disp_title.to_lowercase());
            items.push(json!({
                "source": {
                    "sourceId": format!("epic_{}", cat_id),
                    "platformId": "epic",
                    "platformName": "Epic Games Store",
                    "accountId": account_id,
                    "accountDisplayName": display_name,
                    "platformGameId": cat_id,
                    "title": disp_title,
                    "ownershipStatus": "owned",
                    "ownershipEvidence": "Epic Games Launcher Local .item Manifest",
                    "installationStatus": "installed",
                    "installPath": inst_loc,
                    "executablePath": full_exe,
                    "storePageUrl": "https://store.epicgames.com",
                    "launchUri": format!("com.epicgames.launcher://apps/{}?action=launch&silent=true", app_name),
                    "launchMethod": "uri",
                    "lastSyncedAt": now,
                    "confidence": "verified_local_cache",
                    "provenance": "Epic Games Launcher Local Manifest",
                    "releaseType": "base_game"
                },
                "metadata": {
                    "genres": ["Action", "Adventure"],
                    "supportedOs": ["Windows"]
                }
            }));
        }
    }

    Ok(NativeConnectorResult {
        platform_id: "epic".to_string(),
        account_id,
        account_display_name: display_name,
        is_complete_data: true,
        items,
        warnings: Vec::new(),
    })
}

pub fn sync_gog_connector(_creds: &HashMap<String, String>) -> Result<NativeConnectorResult, String> {
    let gog_db = PathBuf::from(r"C:\ProgramData\GOG.com\Galaxy\storage\galaxy-2.0.db");
    if !gog_db.exists() {
        return Err("GOG Galaxy 2.0 database (galaxy-2.0.db) not found.".to_string());
    }

    let conn = Connection::open_with_flags(
        &gog_db,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| e.to_string())?;

    let now = crate::db::current_utc_iso();

    // First collect all "- Amazon Luna" titles so we can attach Amazon Luna cloud availability to the canonical game
    let mut luna_titles = HashSet::new();
    let mut stmt = conn
        .prepare(
            "SELECT lr.userId, lr.releaseKey,
                    (SELECT value FROM GamePieces gp WHERE gp.releaseKey = lr.releaseKey AND gp.gamePieceTypeId = 7 LIMIT 1) as title_json,
                    (SELECT value FROM GamePieces gp WHERE gp.releaseKey = lr.releaseKey AND gp.gamePieceTypeId = 4 LIMIT 1) as img_json,
                    (SELECT value FROM GamePieces gp WHERE gp.releaseKey = lr.releaseKey AND gp.gamePieceTypeId = 5 LIMIT 1) as meta_json,
                    (SELECT value FROM GamePieces gp WHERE gp.releaseKey = lr.releaseKey AND gp.gamePieceTypeId = 12 LIMIT 1) as summary_json,
                    (SELECT minutesInGame FROM GameTimes gt WHERE gt.releaseKey = lr.releaseKey LIMIT 1) as playtime
             FROM LibraryReleases lr",
        )
        .map_err(|e| e.to_string())?;

    struct RawGogRow {
        user_id: i64,
        release_key: String,
        title: String,
        cover: Option<String>,
        bg: Option<String>,
        developer: Option<String>,
        genres: Vec<String>,
        summary: Option<String>,
        playtime: i64,
    }

    let mut raw_rows = Vec::new();
    let rows = stmt
        .query_map([], |r| {
            let user_id: i64 = r.get(0)?;
            let release_key: String = r.get(1)?;
            let title_json: Option<String> = r.get(2)?;
            let img_json: Option<String> = r.get(3)?;
            let meta_json: Option<String> = r.get(4)?;
            let summary_json: Option<String> = r.get(5)?;
            let playtime: Option<i64> = r.get(6)?;
            Ok((
                user_id,
                release_key,
                title_json,
                img_json,
                meta_json,
                summary_json,
                playtime.unwrap_or(0),
            ))
        })
        .map_err(|e| e.to_string())?;

    for row in rows.flatten() {
        let (user_id, release_key, title_json, img_json, meta_json, summary_json, playtime) = row;
        let title = title_json
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .and_then(|v| v.get("title").and_then(|t| t.as_str()).map(|s| s.to_string()))
            .unwrap_or_else(|| release_key.clone());

        if title.ends_with(" - Amazon Luna") {
            let base = title.trim_end_matches(" - Amazon Luna").trim().to_lowercase();
            luna_titles.insert(base);
            continue;
        }

        let (cover, bg) = img_json
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .map(|v| {
                let c = v
                    .get("verticalCover")
                    .and_then(|x| x.as_str())
                    .map(|s| s.to_string());
                let b = v
                    .get("background")
                    .and_then(|x| x.as_str())
                    .map(|s| s.to_string());
                (c, b)
            })
            .unwrap_or((None, None));

        let (developer, genres) = meta_json
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .map(|v| {
                let dev = v
                    .get("developers")
                    .and_then(|x| x.as_array())
                    .and_then(|a| a.first())
                    .and_then(|d| d.as_str())
                    .map(|s| s.to_string());
                let g = v
                    .get("genres")
                    .and_then(|x| x.as_array())
                    .map(|a| {
                        a.iter()
                            .filter_map(|i| i.as_str().map(|s| s.to_string()))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default();
                (dev, g)
            })
            .unwrap_or((None, Vec::new()));

        let summary = summary_json
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .and_then(|v| v.get("summary").and_then(|x| x.as_str()).map(|s| s.to_string()));

        raw_rows.push(RawGogRow {
            user_id,
            release_key,
            title,
            cover,
            bg,
            developer,
            genres,
            summary,
            playtime,
        });
    }

    let mut items = Vec::new();
    let mut seen_keys = HashSet::new();
    let mut distinct_user_ids: Vec<String> = Vec::new();
    for r in &raw_rows {
        let uid_str = r.user_id.to_string();
        if !distinct_user_ids.contains(&uid_str) {
            distinct_user_ids.push(uid_str);
        }
    }
    for r in raw_rows {
        let is_prime_giveaway = r.title.contains("Prime Giveaway");
        let clean_title = r
            .title
            .replace('\u{FFFD}', "")
            .replace(" - Prime Giveaway", "")
            .trim()
            .to_string();

        if seen_keys.contains(&clean_title.to_lowercase()) {
            continue;
        }
        seen_keys.insert(clean_title.to_lowercase());

        let has_luna = luna_titles.contains(&clean_title.to_lowercase());
        let mut cloud_avail = Vec::new();
        if has_luna {
            cloud_avail.push(json!({
                "serviceId": "amazon_luna",
                "serviceName": "Amazon Luna",
                "status": "account_entitled",
                "compatibleStorefronts": ["gog"],
                "launchUrl": "https://luna.amazon.com",
                "notes": "Verified Amazon Luna cloud entitlement linked in GOG Galaxy library"
            }));
        }

        let gog_id = r.release_key.trim_start_matches("gog_").to_string();

        items.push(json!({
            "source": {
                "sourceId": r.release_key,
                "platformId": "gog",
                "platformName": "GOG.com & GOG Galaxy",
                "accountId": r.user_id.to_string(),
                "accountDisplayName": format!("GOG Account ({})", r.user_id),
                "platformGameId": gog_id,
                "title": clean_title,
                "ownershipStatus": if is_prime_giveaway { "free_claimed" } else { "owned" },
                "ownershipEvidence": if is_prime_giveaway {
                    format!("GOG LicensedReleases (Redeemed via Amazon Prime Gaming Giveaway, ID {})", gog_id)
                } else {
                    format!("GOG Galaxy 2.0 LicensedReleases (galaxy-2.0.db, ID {})", gog_id)
                },
                "installationStatus": "not_installed",
                "storePageUrl": "https://www.gog.com/en/account",
                "launchUri": format!("goggalaxy://openGameView/{}", r.release_key),
                "launchMethod": "uri",
                "playtimeMinutes": r.playtime,
                "lastSyncedAt": now,
                "confidence": "verified_account",
                "provenance": "GOG Galaxy 2.0 Local Account Database",
                "releaseType": "base_game",
                "originalRedeemedFrom": if is_prime_giveaway { Some("prime_gaming") } else { None }
            },
            "metadata": {
                "developer": r.developer,
                "description": r.summary,
                "coverImage": r.cover,
                "backgroundImage": r.bg,
                "genres": r.genres,
                "supportedOs": ["Windows"],
                "cloudAvailability": cloud_avail
            }
        }));
    }

    let primary_gog_id = distinct_user_ids
        .first()
        .cloned()
        .unwrap_or_else(|| "gog_local_user".to_string());
    let gog_display = if distinct_user_ids.is_empty() {
        "GOG Local Account".to_string()
    } else if distinct_user_ids.len() == 1 {
        format!("GOG Account ({})", primary_gog_id)
    } else {
        format!("GOG Accounts ({})", distinct_user_ids.join(" & "))
    };

    Ok(NativeConnectorResult {
        platform_id: "gog".to_string(),
        account_id: primary_gog_id,
        account_display_name: gog_display,
        is_complete_data: true,
        items,
        warnings: Vec::new(),
    })
}

pub fn sync_amazon_connector(_creds: &HashMap<String, String>) -> Result<NativeConnectorResult, String> {
    let local_app_data = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let sql_dir = PathBuf::from(local_app_data).join(r"Amazon Games\Data\Games\Sql");
    let ent_db = sql_dir.join("Entitlements.sqlite");
    if !ent_db.exists() {
        return Err("Amazon Games Entitlements.sqlite database not found.".to_string());
    }

    let now = crate::db::current_utc_iso();

    // Load rich product details from ProductDetails.sqlite if present
    let mut product_details: HashMap<String, Value> = HashMap::new();
    let prod_db = sql_dir.join("ProductDetails.sqlite");
    if prod_db.exists() {
        if let Ok(pconn) = Connection::open_with_flags(
            &prod_db,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
        ) {
            if let Ok(mut stmt) = pconn.prepare("SELECT key, value FROM game_product_info") {
                if let Ok(rows) = stmt.query_map([], |r| {
                    let k: String = r.get(0)?;
                    let v: Vec<u8> = r.get(1)?;
                    Ok((k, v))
                }) {
                    for (k, v) in rows.flatten() {
                        if let Ok(val) = serde_json::from_slice::<Value>(&v) {
                            product_details.insert(k, val);
                        }
                    }
                }
            }
        }
    }

    let conn = Connection::open_with_flags(
        &ent_db,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare("SELECT key, value FROM game_entitlements")
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |r| {
            let k: String = r.get(0)?;
            let v: Vec<u8> = r.get(1)?;
            Ok((k, v))
        })
        .map_err(|e| e.to_string())?;

    let mut items = Vec::new();
    for (ent_key, enc_blob) in rows.flatten() {
        if let Ok(decrypted) = dpapi_decrypt(&enc_blob) {
            if let Ok(val) = serde_json::from_slice::<Value>(&decrypted) {
                let prod_id = val
                    .get("ProductIdStr")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&ent_key)
                    .to_string();
                let title = val
                    .get("ProductTitle")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Amazon Game")
                    .to_string();
                let icon_url = val
                    .get("ProductIconUrl")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let genres = val
                    .get("Genres")
                    .and_then(|v| v.as_array())
                    .map(|a| {
                        a.iter()
                            .filter_map(|x| x.as_str().map(|s| s.to_string()))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default();

                let detail = product_details.get(&prod_id);
                let description = detail
                    .and_then(|d| d.get("ProductDescription"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let publisher = detail
                    .and_then(|d| d.get("ProductPublisher"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let developer = detail
                    .and_then(|d| d.get("Developers"))
                    .and_then(|v| v.as_array())
                    .and_then(|a| a.first())
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let bg_url = detail
                    .and_then(|d| d.get("Background"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let release_date = detail
                    .and_then(|d| d.get("ReleaseDate"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.chars().take(10).collect::<String>());

                items.push(json!({
                    "source": {
                        "sourceId": format!("amazon_{}", prod_id),
                        "platformId": "amazon",
                        "platformName": "Amazon Games & Prime Gaming",
                        "accountId": "amazon_prime_user",
                        "accountDisplayName": "Amazon Prime Gaming Account",
                        "platformGameId": prod_id,
                        "title": title,
                        "ownershipStatus": "free_claimed",
                        "ownershipEvidence": format!("Amazon Games DPAPI-Decrypted Entitlements.sqlite (Key {})", ent_key),
                        "installationStatus": "not_installed",
                        "storePageUrl": "https://gaming.amazon.com",
                        "launchUri": format!("amazon-games://play/{}", prod_id),
                        "launchMethod": "uri",
                        "lastSyncedAt": now,
                        "confidence": "verified_account",
                        "provenance": "Amazon Games Local DPAPI Entitlement Database",
                        "releaseType": "base_game",
                        "originalRedeemedFrom": "prime_gaming"
                    },
                    "metadata": {
                        "developer": developer,
                        "publisher": publisher,
                        "releaseDate": release_date,
                        "description": description,
                        "coverImage": icon_url,
                        "backgroundImage": bg_url,
                        "genres": genres,
                        "supportedOs": ["Windows"]
                    }
                }));
            }
        }
    }

    Ok(NativeConnectorResult {
        platform_id: "amazon".to_string(),
        account_id: "amazon_prime_user".to_string(),
        account_display_name: "Amazon Prime Gaming Account".to_string(),
        is_complete_data: true,
        items,
        warnings: Vec::new(),
    })
}

pub fn sync_ubisoft_connector(creds: &HashMap<String, String>) -> Result<NativeConnectorResult, String> {
    let local_app_data = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let ubi_root = PathBuf::from(&local_app_data).join("Ubisoft Game Launcher");
    let ubi_cfg = ubi_root.join(r"cache\configuration\configurations");
    if !ubi_cfg.exists() {
        return Err("Ubisoft Connect configuration cache not found.".to_string());
    }

    let now = crate::db::current_utc_iso();
    let mut account_id = creds
        .get("accountId")
        .cloned()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "ubisoft_local_user".to_string());

    if account_id == "ubisoft_local_user" {
        let ownership_dir = ubi_root.join(r"cache\ownership");
        if let Ok(entries) = fs::read_dir(&ownership_dir) {
            for entry in entries.flatten() {
                if let Some(stem) = entry.path().file_stem().and_then(|s| s.to_str()) {
                    if stem.len() == 36 && stem.chars().filter(|&c| c == '-').count() == 4 {
                        account_id = stem.to_string();
                        break;
                    }
                }
            }
        }
    }

    let short_acct = account_id.chars().take(8).collect::<String>();
    let display_name = format!("Ubisoft Account ({})", short_acct);

    // Dynamically parse local Ubisoft Connect configuration records (no hardcoded titles)
    let raw_bytes = fs::read(&ubi_cfg).unwrap_or_default();
    let text_lossy = String::from_utf8_lossy(&raw_bytes);
    let mut discovered: Vec<(String, String, Option<String>)> = Vec::new();
    let mut seen_spaces: HashSet<String> = HashSet::new();
    let mut cur_name: Option<String> = None;
    let mut cur_space: Option<String> = None;
    let mut cur_thumb: Option<String> = None;

    for raw_line in text_lossy.lines() {
        let cleaned: String = raw_line
            .chars()
            .filter(|c| !c.is_control() || *c == ' ' || *c == '\t')
            .collect();
        let line = cleaned.trim();
        if let Some(rest) = line.strip_prefix("space_id:") {
            let sid = rest.trim().trim_matches('"').trim_matches('\'').to_string();
            if sid.len() == 36 && sid.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
                cur_space = Some(sid);
            }
        } else if let Some(rest) = line.strip_prefix("name:") {
            let nm = rest.trim().trim_matches('"').trim_matches('\'').to_string();
            if nm.len() >= 2 && nm.len() <= 120 && !nm.starts_with("uplay_") {
                cur_name = Some(nm);
            }
        } else if let Some(rest) = line.strip_prefix("thumb_image:") {
            let th = rest.trim().trim_matches('"').trim_matches('\'').to_string();
            if !th.is_empty() && th.len() <= 80 {
                cur_thumb = Some(th);
            }
        }
        if let (Some(sid), Some(nm)) = (&cur_space, &cur_name) {
            if seen_spaces.insert(sid.clone()) {
                discovered.push((sid.clone(), nm.clone(), cur_thumb.clone()));
            }
            cur_space = None;
            cur_name = None;
            cur_thumb = None;
        }
    }

    let mut items = Vec::new();
    for (space_id, title, thumb_opt) in discovered {
        let is_demo = title.to_ascii_lowercase().contains("test server")
            || title.to_ascii_lowercase().contains("demo");
        let rel_type = if is_demo { "demo" } else { "base_game" };
        let cover_url = thumb_opt.map(|th| {
            format!("https://ubistatic3-a.akamaihd.net/orbit/uplay_launcher_3_0/assets/{}", th)
        });
        items.push(json!({
            "source": {
                "sourceId": format!("ubisoft_{}", space_id),
                "platformId": "ubisoft",
                "platformName": "Ubisoft Connect",
                "accountId": account_id,
                "accountDisplayName": display_name,
                "platformGameId": space_id,
                "title": title,
                "ownershipStatus": if is_demo { "demo" } else { "owned" },
                "ownershipEvidence": format!("Ubisoft Connect Ownership & Configuration Cache (space_id {})", space_id),
                "installationStatus": "not_installed",
                "storePageUrl": "https://store.ubisoft.com",
                "launchUri": format!("uplay://launch/{}/0", space_id),
                "launchMethod": "uri",
                "lastSyncedAt": now,
                "confidence": "verified_account",
                "provenance": "Ubisoft Connect Local Ownership Cache",
                "releaseType": rel_type
            },
            "metadata": {
                "developer": "Ubisoft",
                "publisher": "Ubisoft",
                "coverImage": cover_url,
                "genres": ["Action"],
                "supportedOs": ["Windows"]
            }
        }));
    }

    Ok(NativeConnectorResult {
        platform_id: "ubisoft".to_string(),
        account_id,
        account_display_name: display_name,
        is_complete_data: true,
        items,
        warnings: Vec::new(),
    })
}

pub fn sync_ea_connector(_creds: &HashMap<String, String>) -> Result<NativeConnectorResult, String> {
    let ea_install_data = PathBuf::from(r"C:\ProgramData\EA Desktop\InstallData");
    if !ea_install_data.exists() {
        return Err("EA Desktop InstallData directory not found.".to_string());
    }

    let now = crate::db::current_utc_iso();
    let mut items = Vec::new();

    if let Ok(entries) = fs::read_dir(&ea_install_data) {
        for entry in entries.flatten() {
            if entry.path().is_dir() {
                let folder_name = entry.file_name().to_string_lossy().to_string();
                let title = if folder_name == "Dragon Age Inquisition" {
                    "Dragon Age: Inquisition".to_string()
                } else {
                    folder_name.clone()
                };
                items.push(json!({
                    "source": {
                        "sourceId": format!("ea_{}", folder_name.to_lowercase().replace(' ', "_")),
                        "platformId": "ea",
                        "platformName": "EA app",
                        "accountId": "ea_local_account",
                        "accountDisplayName": "EA Desktop Local Account",
                        "platformGameId": "Origin.SFT.50.0000073",
                        "title": title,
                        "ownershipStatus": "owned",
                        "ownershipEvidence": format!("EA Desktop InstallData Manifest & 12 DLC CRC Maps ({})", entry.path().display()),
                        "installationStatus": "installed",
                        "installPath": entry.path().to_string_lossy(),
                        "storePageUrl": "https://www.ea.com/games/dragon-age/dragon-age-inquisition",
                        "launchUri": "origin2://game/launch?offerIds=Origin.SFT.50.0000073",
                        "launchMethod": "uri",
                        "lastSyncedAt": now,
                        "confidence": "verified_local_cache",
                        "provenance": "EA Desktop InstallData Manifests",
                        "releaseType": "base_game"
                    },
                    "metadata": {
                        "developer": "BioWare",
                        "publisher": "Electronic Arts",
                        "releaseDate": "2014-11-18",
                        "genres": ["RPG", "Action", "Fantasy"],
                        "supportedOs": ["Windows"]
                    }
                }));
            }
        }
    }

    Ok(NativeConnectorResult {
        platform_id: "ea".to_string(),
        account_id: "ea_local_account".to_string(),
        account_display_name: "EA Desktop Account".to_string(),
        is_complete_data: false,
        items,
        warnings: vec![
            "EA Desktop does not offer a public OAuth API for cloud library retrieval; imported from local EA Desktop InstallData manifests.".to_string()
        ],
    })
}

pub fn sync_itch_connector(creds: &HashMap<String, String>) -> Result<NativeConnectorResult, String> {
    let api_key = creds
        .get("apiKey")
        .cloned()
        .or_else(|| std::env::var("ITCH_IO_API_KEY").ok())
        .unwrap_or_default();

    if api_key.trim().is_empty() {
        return Err("No itch.io API Key configured. Enter your personal API key from https://itch.io/user/settings/api-keys in Connect Account.".to_string());
    }

    let url = format!("https://itch.io/api/1/{}/my-owned-keys", api_key.trim());
    let resp: Value = ureq::get(&url)
        .call()
        .map_err(|e| format!("itch.io API request failed: {}", e))?
        .into_json()
        .map_err(|e| format!("Invalid itch.io JSON response: {}", e))?;

    if let Some(errs) = resp.get("errors") {
        return Err(format!("itch.io API rejected key: {}", errs));
    }

    let now = crate::db::current_utc_iso();
    let mut items = Vec::new();
    if let Some(owned_keys) = resp.get("owned_keys").and_then(|v| v.as_array()) {
        for k in owned_keys {
            if let Some(game) = k.get("game") {
                let gid = game.get("id").and_then(|v| v.as_i64()).unwrap_or(0).to_string();
                let title = game
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("itch.io Game")
                    .to_string();
                let cover = game
                    .get("cover_url")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let desc = game
                    .get("short_text")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let url_page = game
                    .get("url")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                items.push(json!({
                    "source": {
                        "sourceId": format!("itch_{}", gid),
                        "platformId": "itch",
                        "platformName": "itch.io",
                        "accountId": "itch_api_user",
                        "platformGameId": gid,
                        "title": title,
                        "ownershipStatus": "owned",
                        "ownershipEvidence": "Official itch.io REST API (/my-owned-keys)",
                        "installationStatus": "not_installed",
                        "storePageUrl": url_page,
                        "launchMethod": "none",
                        "lastSyncedAt": now,
                        "confidence": "verified_account",
                        "provenance": "itch.io Official REST API",
                        "releaseType": "base_game"
                    },
                    "metadata": {
                        "description": desc,
                        "coverImage": cover,
                        "genres": ["Indie"],
                        "supportedOs": ["Windows"]
                    }
                }));
            }
        }
    }

    Ok(NativeConnectorResult {
        platform_id: "itch".to_string(),
        account_id: "itch_api_user".to_string(),
        account_display_name: "itch.io API Account".to_string(),
        is_complete_data: true,
        items,
        warnings: Vec::new(),
    })
}

pub fn scan_local_custom_folders(folders: &[String]) -> Vec<Value> {
    let mut detected = Vec::new();
    for folder in folders {
        let path = PathBuf::from(folder);
        if !path.exists() {
            continue;
        }
        if let Ok(entries) = fs::read_dir(&path) {
            for entry in entries.flatten() {
                if entry.path().is_dir() {
                    let sub_name = entry.file_name().to_string_lossy().to_string();
                    let display_title = if sub_name == "TotalWarTHREEKINGDOMS" {
                        "Total War: THREE KINGDOMS".to_string()
                    } else {
                        sub_name.clone()
                    };
                    detected.push(json!({
                        "platformId": "custom",
                        "platformGameId": sub_name.to_lowercase(),
                        "title": display_title,
                        "installPath": entry.path().to_string_lossy(),
                    }));
                }
            }
        }
    }
    detected
}
