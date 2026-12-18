use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedStateSnapshot {
    pub games: Value,
    pub platforms: Value,
    pub collections: Value,
    pub sync_history: Value,
    pub diagnostic_logs: Value,
    pub settings: Value,
    #[serde(default)]
    pub review_decisions: Option<Value>,
    #[serde(default)]
    pub audit_trail: Option<Value>,
}

pub fn current_utc_iso() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(1761300000);
    let days = secs.div_euclid(86400);
    let rem = secs.rem_euclid(86400);
    let hour = rem / 3600;
    let minute = (rem % 3600) / 60;
    let second = rem % 60;

    // Howard Hinnant civil_from_days algorithm
    let z = days + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };

    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
        year, m, d, hour, minute, second
    )
}

pub fn get_app_data_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("UGL_DATABASE_PATH") {
        let p = PathBuf::from(custom);
        if let Some(parent) = p.parent() {
            let _ = fs::create_dir_all(parent);
        }
        return p.parent().unwrap_or(Path::new(".")).to_path_buf();
    }
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    let dir = base.join("com.universalgamelibrary.desktop");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn get_database_path() -> PathBuf {
    if let Ok(custom) = std::env::var("UGL_DATABASE_PATH") {
        return PathBuf::from(custom);
    }
    get_app_data_dir().join("universal_game_library.db")
}

pub fn init_database(db_path: &Path) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let conn = Connection::open(db_path).map_err(|e| format!("SQLite open error: {}", e))?;

    // Enable WAL mode and foreign keys for desktop concurrency and performance
    let _ = conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;",
    );

    run_migrations(&conn)?;
    Ok(conn)
}

fn run_migrations(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL
        );

        -- Migration 001: Core Games, Platform Sources, Ownership, Installations, Subscriptions, Cloud, Metadata
        CREATE TABLE IF NOT EXISTS games (
            id TEXT PRIMARY KEY,
            canonical_game_id TEXT NOT NULL UNIQUE,
            title TEXT NOT NULL,
            normalized_title TEXT NOT NULL,
            release_type TEXT NOT NULL DEFAULT 'base_game',
            developer TEXT,
            publisher TEXT,
            release_date TEXT,
            release_year INTEGER,
            description TEXT,
            cover_image TEXT,
            background_image TEXT,
            ownership_status TEXT NOT NULL,
            installation_status TEXT NOT NULL,
            playtime_minutes INTEGER NOT NULL DEFAULT 0,
            last_played_at TEXT,
            added_at TEXT NOT NULL,
            library_updated_at TEXT NOT NULL,
            raw_json TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_games_normalized_title ON games(normalized_title);
        CREATE INDEX IF NOT EXISTS idx_games_ownership ON games(ownership_status);
        CREATE INDEX IF NOT EXISTS idx_games_installation ON games(installation_status);
        CREATE INDEX IF NOT EXISTS idx_games_playtime ON games(playtime_minutes DESC);

        CREATE TABLE IF NOT EXISTS game_sources (
            source_id TEXT PRIMARY KEY,
            game_id TEXT NOT NULL,
            platform_id TEXT NOT NULL,
            account_id TEXT NOT NULL,
            platform_game_id TEXT NOT NULL,
            title TEXT NOT NULL,
            ownership_status TEXT NOT NULL,
            ownership_evidence TEXT NOT NULL,
            installation_status TEXT NOT NULL,
            install_path TEXT,
            executable_path TEXT,
            launch_uri TEXT,
            playtime_minutes INTEGER DEFAULT 0,
            last_synced_at TEXT NOT NULL,
            raw_json TEXT NOT NULL,
            UNIQUE(platform_id, account_id, platform_game_id)
        );

        CREATE INDEX IF NOT EXISTS idx_sources_platform ON game_sources(platform_id);
        CREATE INDEX IF NOT EXISTS idx_sources_game_id ON game_sources(game_id);

        CREATE TABLE IF NOT EXISTS connected_accounts (
            platform_id TEXT PRIMARY KEY,
            platform_name TEXT NOT NULL,
            account_id TEXT,
            account_display_name TEXT,
            sync_status TEXT NOT NULL,
            auth_status TEXT NOT NULL,
            capability_label TEXT NOT NULL,
            last_successful_sync_at TEXT,
            imported_games_count INTEGER NOT NULL DEFAULT 0,
            raw_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS ownership_records (
            source_id TEXT PRIMARY KEY,
            platform_id TEXT NOT NULL,
            account_id TEXT NOT NULL,
            ownership_status TEXT NOT NULL,
            evidence TEXT NOT NULL,
            confidence TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS installation_records (
            source_id TEXT PRIMARY KEY,
            platform_id TEXT NOT NULL,
            installation_status TEXT NOT NULL,
            install_path TEXT,
            executable_path TEXT,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS subscription_access (
            source_id TEXT PRIMARY KEY,
            provider TEXT NOT NULL,
            plan_name TEXT NOT NULL,
            status TEXT NOT NULL,
            expires_at TEXT,
            verified_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS cloud_availability (
            game_id TEXT NOT NULL,
            service_id TEXT NOT NULL,
            service_name TEXT NOT NULL,
            status TEXT NOT NULL,
            launch_url TEXT,
            PRIMARY KEY (game_id, service_id)
        );

        CREATE TABLE IF NOT EXISTS game_metadata (
            game_id TEXT PRIMARY KEY,
            genres_json TEXT,
            tags_json TEXT,
            game_modes_json TEXT,
            supported_os_json TEXT,
            controller_support TEXT,
            metadata_source TEXT,
            updated_at TEXT
        );

        -- Migration 002: Collections, Favorites, Backlog & Personal Notes
        CREATE TABLE IF NOT EXISTS collections (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT,
            icon_name TEXT,
            game_ids_json TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            raw_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS favorites (
            game_id TEXT PRIMARY KEY,
            favorited_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS personal_notes (
            game_id TEXT PRIMARY KEY,
            backlog_status TEXT NOT NULL DEFAULT 'none',
            backlog_priority TEXT NOT NULL DEFAULT 'none',
            personal_rating INTEGER,
            personal_notes TEXT,
            updated_at TEXT NOT NULL
        );

        -- Migration 003: Synchronization History, Diagnostic Logs, App Settings
        CREATE TABLE IF NOT EXISTS sync_history (
            id TEXT PRIMARY KEY,
            platform_id TEXT NOT NULL,
            operation TEXT NOT NULL,
            started_at TEXT NOT NULL,
            completed_at TEXT NOT NULL,
            status TEXT NOT NULL,
            games_found INTEGER NOT NULL DEFAULT 0,
            message TEXT NOT NULL,
            raw_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS diagnostic_logs (
            id TEXT PRIMARY KEY,
            timestamp TEXT NOT NULL,
            level TEXT NOT NULL,
            platform_id TEXT,
            operation TEXT NOT NULL,
            message TEXT NOT NULL,
            raw_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        -- Migration 004: Verified Game Trailers & Hero Media Cache
        CREATE TABLE IF NOT EXISTS game_trailers (
            canonical_game_id TEXT PRIMARY KEY,
            source_type TEXT NOT NULL,
            video_url TEXT NOT NULL,
            fallback_mp4_url TEXT,
            fallback_webm_url TEXT,
            poster_url TEXT,
            hero_background_url TEXT,
            trailer_title TEXT,
            source_attribution TEXT NOT NULL,
            matched_platform_game_id TEXT,
            verification_status TEXT NOT NULL,
            verified_at TEXT NOT NULL,
            raw_json TEXT NOT NULL
        );

        -- Migration 005: Library Truth Center Review Decisions & Reversible Audit Trail
        CREATE TABLE IF NOT EXISTS review_decisions (
            issue_id TEXT PRIMARY KEY,
            category TEXT NOT NULL,
            decision TEXT NOT NULL,
            evidence_signature TEXT NOT NULL,
            decided_at TEXT NOT NULL,
            notes TEXT,
            raw_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS audit_trail (
            id TEXT PRIMARY KEY,
            timestamp TEXT NOT NULL,
            actor TEXT NOT NULL,
            operation TEXT NOT NULL,
            summary TEXT NOT NULL,
            reversible INTEGER NOT NULL DEFAULT 0,
            undone_at TEXT,
            raw_json TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_audit_trail_timestamp ON audit_trail(timestamp DESC);

        -- Migration 006: Localization Studio (التعريب) Projects, Entries, Glossary, Translation Memory & Deployments
        CREATE TABLE IF NOT EXISTS localization_projects (
            project_id TEXT PRIMARY KEY,
            canonical_game_id TEXT NOT NULL UNIQUE,
            game_title TEXT NOT NULL,
            engine_family TEXT NOT NULL,
            unity_version TEXT,
            unity_backend TEXT,
            profile_id TEXT NOT NULL,
            compatibility_status TEXT NOT NULL,
            verification_badge TEXT NOT NULL,
            source_language TEXT NOT NULL DEFAULT 'en',
            target_language TEXT NOT NULL DEFAULT 'ar',
            game_version_signature TEXT,
            install_path TEXT,
            project_status TEXT NOT NULL DEFAULT 'analyzed',
            extracted_count INTEGER NOT NULL DEFAULT 0,
            translated_count INTEGER NOT NULL DEFAULT 0,
            approved_count INTEGER NOT NULL DEFAULT 0,
            review_count INTEGER NOT NULL DEFAULT 0,
            failed_validation_count INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            raw_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS localization_entries (
            entry_id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            stable_key TEXT NOT NULL,
            resource_file TEXT NOT NULL,
            resource_path TEXT NOT NULL,
            category TEXT NOT NULL,
            source_text TEXT NOT NULL,
            speaker TEXT,
            context_notes TEXT,
            placeholders_json TEXT NOT NULL DEFAULT '[]',
            encoding TEXT NOT NULL DEFAULT 'UTF-8',
            translated_text TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'untranslated',
            provider_id TEXT,
            provider_confidence REAL,
            reviewer_notes TEXT,
            validation_issues_json TEXT NOT NULL DEFAULT '[]',
            source_hash TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            UNIQUE(project_id, stable_key)
        );

        CREATE INDEX IF NOT EXISTS idx_loc_entries_project ON localization_entries(project_id);
        CREATE INDEX IF NOT EXISTS idx_loc_entries_status ON localization_entries(project_id, status);
        CREATE INDEX IF NOT EXISTS idx_loc_entries_category ON localization_entries(project_id, category);

        CREATE TABLE IF NOT EXISTS localization_glossary (
            term_id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            scope TEXT NOT NULL DEFAULT 'game',
            term_category TEXT NOT NULL,
            source_term TEXT NOT NULL,
            target_term TEXT NOT NULL,
            do_not_translate INTEGER NOT NULL DEFAULT 0,
            character_context TEXT,
            notes TEXT,
            updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_loc_glossary_project ON localization_glossary(project_id);

        CREATE TABLE IF NOT EXISTS localization_memory (
            tm_id TEXT PRIMARY KEY,
            source_text TEXT NOT NULL,
            normalized_source TEXT NOT NULL,
            target_text TEXT NOT NULL,
            context_category TEXT NOT NULL,
            speaker_archetype TEXT,
            canonical_game_id TEXT NOT NULL,
            genre TEXT,
            status TEXT NOT NULL DEFAULT 'approved',
            reviewer_notes TEXT,
            version_tag TEXT,
            updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_loc_tm_norm ON localization_memory(normalized_source);

        CREATE TABLE IF NOT EXISTS localization_deployments (
            deployment_id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            canonical_game_id TEXT NOT NULL,
            action_type TEXT NOT NULL,
            deployment_method TEXT NOT NULL,
            target_path TEXT NOT NULL,
            backup_dir TEXT,
            game_version_signature TEXT,
            files_manifest_json TEXT NOT NULL,
            status TEXT NOT NULL,
            created_at TEXT NOT NULL,
            restored_at TEXT,
            summary TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_loc_deploy_project ON localization_deployments(project_id, created_at DESC);",
    )
    .map_err(|e| format!("Migration execution failed: {}", e))?;

    let _ = conn.execute(
        "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (1, '001_core_library_tables', datetime('now'))",
        [],
    );
    let _ = conn.execute(
        "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (2, '002_collections_and_backlog', datetime('now'))",
        [],
    );
    let _ = conn.execute(
        "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (3, '003_diagnostics_and_settings', datetime('now'))",
        [],
    );
    let _ = conn.execute(
        "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (4, '004_verified_game_trailers', datetime('now'))",
        [],
    );
    let _ = conn.execute(
        "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (5, '005_truth_center_and_audit_trail', datetime('now'))",
        [],
    );
    let _ = conn.execute(
        "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (6, '006_localization_studio', datetime('now'))",
        [],
    );

    Ok(())
}

/// Save the full normalized library state into relational SQLite tables within an atomic transaction.
pub fn save_library_snapshot(
    conn: &mut Connection,
    snapshot: &PersistedStateSnapshot,
) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let now_str = current_utc_iso();
    let now = now_str.as_str();

    // Sync games & child tables
    if let Some(games_arr) = snapshot.games.as_array() {
        tx.execute("DELETE FROM game_sources", []).map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM ownership_records", []).map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM installation_records", []).map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM subscription_access", []).map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM cloud_availability", []).map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM favorites", []).map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM personal_notes", []).map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM games", []).map_err(|e| e.to_string())?;

        for g in games_arr {
            let id = g.get("id").and_then(|v| v.as_str()).unwrap_or_default();
            let canon_id = g
                .get("canonicalGameId")
                .and_then(|v| v.as_str())
                .unwrap_or(id);
            let title = g.get("title").and_then(|v| v.as_str()).unwrap_or("Unknown");
            let norm_title = g
                .get("normalizedTitle")
                .and_then(|v| v.as_str())
                .unwrap_or(title);
            let release_type = g
                .get("releaseType")
                .and_then(|v| v.as_str())
                .unwrap_or("base_game");
            let dev = g.get("developer").and_then(|v| v.as_str());
            let pub_name = g.get("publisher").and_then(|v| v.as_str());
            let rel_date = g.get("releaseDate").and_then(|v| v.as_str());
            let rel_year = g.get("releaseYear").and_then(|v| v.as_i64());
            let desc = g.get("description").and_then(|v| v.as_str());
            let cover = g.get("coverImage").and_then(|v| v.as_str());
            let bg = g.get("backgroundImage").and_then(|v| v.as_str());
            let own = g
                .get("ownershipStatus")
                .and_then(|v| v.as_str())
                .unwrap_or("unknown");
            let inst = g
                .get("installationStatus")
                .and_then(|v| v.as_str())
                .unwrap_or("unknown");
            let playtime = g
                .get("playtimeMinutes")
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let last_played = g.get("lastPlayedAt").and_then(|v| v.as_str());
            let added_at = g.get("addedAt").and_then(|v| v.as_str()).unwrap_or(now);
            let updated_at = g
                .get("libraryUpdatedAt")
                .and_then(|v| v.as_str())
                .unwrap_or(now);
            let raw_str = serde_json::to_string(g).unwrap_or_default();

            tx.execute(
                "INSERT OR REPLACE INTO games (
                    id, canonical_game_id, title, normalized_title, release_type,
                    developer, publisher, release_date, release_year, description,
                    cover_image, background_image, ownership_status, installation_status,
                    playtime_minutes, last_played_at, added_at, library_updated_at, raw_json
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)",
                params![
                    id, canon_id, title, norm_title, release_type,
                    dev, pub_name, rel_date, rel_year, desc,
                    cover, bg, own, inst,
                    playtime, last_played, added_at, updated_at, raw_str
                ],
            )
            .map_err(|e| e.to_string())?;

            // Favorites & personal notes
            if g.get("isFavorite").and_then(|v| v.as_bool()).unwrap_or(false) {
                let _ = tx.execute(
                    "INSERT OR REPLACE INTO favorites (game_id, favorited_at) VALUES (?1, ?2)",
                    params![id, updated_at],
                );
            }
            let backlog_status = g
                .get("backlogStatus")
                .and_then(|v| v.as_str())
                .unwrap_or("none");
            let backlog_prio = g
                .get("backlogPriority")
                .and_then(|v| v.as_str())
                .unwrap_or("none");
            let rating = g.get("personalRating").and_then(|v| v.as_i64());
            let notes = g.get("personalNotes").and_then(|v| v.as_str());
            if backlog_status != "none" || rating.is_some() || notes.is_some() {
                let _ = tx.execute(
                    "INSERT OR REPLACE INTO personal_notes (game_id, backlog_status, backlog_priority, personal_rating, personal_notes, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![id, backlog_status, backlog_prio, rating, notes, updated_at],
                );
            }

            // Sources
            if let Some(sources) = g.get("sources").and_then(|v| v.as_array()) {
                for s in sources {
                    let sid = s.get("sourceId").and_then(|v| v.as_str()).unwrap_or_default();
                    let pid = s.get("platformId").and_then(|v| v.as_str()).unwrap_or_default();
                    let aid = s.get("accountId").and_then(|v| v.as_str()).unwrap_or("default");
                    let pgid = s
                        .get("platformGameId")
                        .and_then(|v| v.as_str())
                        .unwrap_or_default();
                    let stitle = s.get("title").and_then(|v| v.as_str()).unwrap_or(title);
                    let sown = s
                        .get("ownershipStatus")
                        .and_then(|v| v.as_str())
                        .unwrap_or("unknown");
                    let sev = s
                        .get("ownershipEvidence")
                        .and_then(|v| v.as_str())
                        .unwrap_or_default();
                    let sinst = s
                        .get("installationStatus")
                        .and_then(|v| v.as_str())
                        .unwrap_or("not_installed");
                    let ipath = s.get("installPath").and_then(|v| v.as_str());
                    let epath = s.get("executablePath").and_then(|v| v.as_str());
                    let luri = s.get("launchUri").and_then(|v| v.as_str());
                    let spt = s
                        .get("playtimeMinutes")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    let ssync = s.get("lastSyncedAt").and_then(|v| v.as_str()).unwrap_or(now);
                    let sconf = s
                        .get("confidence")
                        .and_then(|v| v.as_str())
                        .unwrap_or("verified_account");
                    let sraw = serde_json::to_string(s).unwrap_or_default();

                    let _ = tx.execute(
                        "INSERT OR REPLACE INTO game_sources (
                            source_id, game_id, platform_id, account_id, platform_game_id,
                            title, ownership_status, ownership_evidence, installation_status,
                            install_path, executable_path, launch_uri, playtime_minutes,
                            last_synced_at, raw_json
                        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
                        params![
                            sid, id, pid, aid, pgid, stitle, sown, sev, sinst, ipath, epath, luri,
                            spt, ssync, sraw
                        ],
                    );

                    let _ = tx.execute(
                        "INSERT OR REPLACE INTO ownership_records (source_id, platform_id, account_id, ownership_status, evidence, confidence, updated_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        params![sid, pid, aid, sown, sev, sconf, ssync],
                    );

                    let _ = tx.execute(
                        "INSERT OR REPLACE INTO installation_records (source_id, platform_id, installation_status, install_path, executable_path, updated_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                        params![sid, pid, sinst, ipath, epath, ssync],
                    );

                    if let Some(sub) = s.get("subscriptionInfo") {
                        if sub.is_object() {
                            let prov = sub.get("provider").and_then(|v| v.as_str()).unwrap_or(pid);
                            let plan = sub.get("planName").and_then(|v| v.as_str()).unwrap_or(prov);
                            let st = sub.get("status").and_then(|v| v.as_str()).unwrap_or("active");
                            let exp = sub.get("expiresAt").and_then(|v| v.as_str());
                            let ver = sub.get("verifiedAt").and_then(|v| v.as_str()).unwrap_or(now);
                            let _ = tx.execute(
                                "INSERT OR REPLACE INTO subscription_access (source_id, provider, plan_name, status, expires_at, verified_at)
                                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                                params![sid, prov, plan, st, exp, ver],
                            );
                        }
                    }
                }
            }

            // Cloud availability
            if let Some(clouds) = g.get("cloudAvailability").and_then(|v| v.as_array()) {
                for c in clouds {
                    let cid = c.get("serviceId").and_then(|v| v.as_str()).unwrap_or_default();
                    let cname = c.get("serviceName").and_then(|v| v.as_str()).unwrap_or(cid);
                    let cst = c.get("status").and_then(|v| v.as_str()).unwrap_or("available");
                    let curl = c.get("launchUrl").and_then(|v| v.as_str());
                    let _ = tx.execute(
                        "INSERT OR REPLACE INTO cloud_availability (game_id, service_id, service_name, status, launch_url)
                         VALUES (?1, ?2, ?3, ?4, ?5)",
                        params![id, cid, cname, cst, curl],
                    );
                }
            }

            // Persist verified trailer metadata if present on the game object
            if let Some(tr) = g.get("trailer") {
                if tr.is_object() {
                    let stype = tr.get("sourceType").and_then(|v| v.as_str()).unwrap_or("hls_stream");
                    let vurl = tr.get("videoUrl").and_then(|v| v.as_str()).unwrap_or_default();
                    let fmp4 = tr.get("fallbackMp4Url").and_then(|v| v.as_str());
                    let fwebm = tr.get("fallbackWebmUrl").and_then(|v| v.as_str());
                    let poster = tr.get("posterUrl").and_then(|v| v.as_str());
                    let herobg = tr.get("heroBackgroundUrl").and_then(|v| v.as_str());
                    let ttitle = tr.get("trailerTitle").and_then(|v| v.as_str());
                    let attr = tr.get("sourceAttribution").and_then(|v| v.as_str()).unwrap_or("Verified Trailer");
                    let mpid = tr.get("matchedPlatformGameId").and_then(|v| v.as_str());
                    let vstat = tr.get("verificationStatus").and_then(|v| v.as_str()).unwrap_or("verified_official");
                    let vat = tr.get("verifiedAt").and_then(|v| v.as_str()).unwrap_or(now);
                    let traw = serde_json::to_string(tr).unwrap_or_default();
                    let _ = tx.execute(
                        "INSERT OR REPLACE INTO game_trailers (
                            canonical_game_id, source_type, video_url, fallback_mp4_url, fallback_webm_url,
                            poster_url, hero_background_url, trailer_title, source_attribution,
                            matched_platform_game_id, verification_status, verified_at, raw_json
                        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                        params![
                            canon_id, stype, vurl, fmp4, fwebm,
                            poster, herobg, ttitle, attr,
                            mpid, vstat, vat, traw
                        ],
                    );
                }
            }
        }
    }

    if let Some(platforms_arr) = snapshot.platforms.as_array() {
        for p in platforms_arr {
            let pid = p.get("platformId").and_then(|v| v.as_str()).unwrap_or_default();
            let pname = p.get("platformName").and_then(|v| v.as_str()).unwrap_or(pid);
            let aid = p.get("accountId").and_then(|v| v.as_str());
            let aname = p.get("accountDisplayName").and_then(|v| v.as_str());
            let sstat = p.get("syncStatus").and_then(|v| v.as_str()).unwrap_or("not_connected");
            let astat = p.get("authStatus").and_then(|v| v.as_str()).unwrap_or("not_connected");
            let cap = p.get("capabilityLabel").and_then(|v| v.as_str()).unwrap_or("Partial import");
            let lsync = p.get("lastSuccessfulSyncAt").and_then(|v| v.as_str());
            let cnt = p.get("importedGamesCount").and_then(|v| v.as_i64()).unwrap_or(0);
            let praw = serde_json::to_string(p).unwrap_or_default();
            let _ = tx.execute(
                "INSERT OR REPLACE INTO connected_accounts (
                    platform_id, platform_name, account_id, account_display_name,
                    sync_status, auth_status, capability_label, last_successful_sync_at,
                    imported_games_count, raw_json
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![pid, pname, aid, aname, sstat, astat, cap, lsync, cnt, praw],
            );
        }
    }

    if let Some(cols_arr) = snapshot.collections.as_array() {
        tx.execute("DELETE FROM collections", []).map_err(|e| e.to_string())?;
        for c in cols_arr {
            let cid = c.get("id").and_then(|v| v.as_str()).unwrap_or_default();
            let cname = c.get("name").and_then(|v| v.as_str()).unwrap_or_default();
            let cdesc = c.get("description").and_then(|v| v.as_str());
            let cicon = c.get("iconName").and_then(|v| v.as_str());
            let gids = serde_json::to_string(&c.get("gameIds")).unwrap_or_else(|_| "[]".to_string());
            let ccreated = c.get("createdAt").and_then(|v| v.as_str()).unwrap_or(now);
            let cupdated = c.get("updatedAt").and_then(|v| v.as_str()).unwrap_or(now);
            let craw = serde_json::to_string(c).unwrap_or_default();
            let _ = tx.execute(
                "INSERT OR REPLACE INTO collections (id, name, description, icon_name, game_ids_json, created_at, updated_at, raw_json)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![cid, cname, cdesc, cicon, gids, ccreated, cupdated, craw],
            );
        }
    }

    if let Some(sync_arr) = snapshot.sync_history.as_array() {
        for s in sync_arr.iter().take(200) {
            let sid = s.get("id").and_then(|v| v.as_str()).unwrap_or_default();
            let pid = s.get("platformId").and_then(|v| v.as_str()).unwrap_or("all");
            let op = s.get("operation").and_then(|v| v.as_str()).unwrap_or("account_sync");
            let st = s.get("startedAt").and_then(|v| v.as_str()).unwrap_or(now);
            let ct = s.get("completedAt").and_then(|v| v.as_str()).unwrap_or(now);
            let status = s.get("status").and_then(|v| v.as_str()).unwrap_or("success");
            let gf = s.get("gamesFound").and_then(|v| v.as_i64()).unwrap_or(0);
            let msg = s.get("message").and_then(|v| v.as_str()).unwrap_or_default();
            let sraw = serde_json::to_string(s).unwrap_or_default();
            let _ = tx.execute(
                "INSERT OR REPLACE INTO sync_history (id, platform_id, operation, started_at, completed_at, status, games_found, message, raw_json)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![sid, pid, op, st, ct, status, gf, msg, sraw],
            );
        }
    }

    if let Some(logs_arr) = snapshot.diagnostic_logs.as_array() {
        for l in logs_arr.iter().take(300) {
            let lid = l.get("id").and_then(|v| v.as_str()).unwrap_or_default();
            let ts = l.get("timestamp").and_then(|v| v.as_str()).unwrap_or(now);
            let lvl = l.get("level").and_then(|v| v.as_str()).unwrap_or("info");
            let pid = l.get("platformId").and_then(|v| v.as_str());
            let op = l.get("operation").and_then(|v| v.as_str()).unwrap_or("system");
            let msg = l.get("message").and_then(|v| v.as_str()).unwrap_or_default();
            let lraw = serde_json::to_string(l).unwrap_or_default();
            let _ = tx.execute(
                "INSERT OR REPLACE INTO diagnostic_logs (id, timestamp, level, platform_id, operation, message, raw_json)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![lid, ts, lvl, pid, op, msg, lraw],
            );
        }
    }

    if let Some(decisions_arr) = snapshot.review_decisions.as_ref().and_then(|v| v.as_array()) {
        tx.execute("DELETE FROM review_decisions", [])
            .map_err(|e| e.to_string())?;
        for d in decisions_arr {
            let iid = d.get("issueId").and_then(|v| v.as_str()).unwrap_or_default();
            if iid.is_empty() {
                continue;
            }
            let cat = d.get("category").and_then(|v| v.as_str()).unwrap_or("potential_duplicate");
            let dec = d.get("decision").and_then(|v| v.as_str()).unwrap_or("unresolved");
            let sig = d.get("evidenceSignature").and_then(|v| v.as_str()).unwrap_or_default();
            let dat = d.get("decidedAt").and_then(|v| v.as_str()).unwrap_or(now);
            let notes = d.get("notes").and_then(|v| v.as_str());
            let draw = serde_json::to_string(d).unwrap_or_default();
            let _ = tx.execute(
                "INSERT OR REPLACE INTO review_decisions (issue_id, category, decision, evidence_signature, decided_at, notes, raw_json)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![iid, cat, dec, sig, dat, notes, draw],
            );
        }
    }

    if let Some(audit_arr) = snapshot.audit_trail.as_ref().and_then(|v| v.as_array()) {
        for a in audit_arr.iter().take(500) {
            let aid = a.get("id").and_then(|v| v.as_str()).unwrap_or_default();
            if aid.is_empty() {
                continue;
            }
            let ts = a.get("timestamp").and_then(|v| v.as_str()).unwrap_or(now);
            let actor = a.get("actor").and_then(|v| v.as_str()).unwrap_or("user");
            let op = a.get("operation").and_then(|v| v.as_str()).unwrap_or("system");
            let sum = a.get("summary").and_then(|v| v.as_str()).unwrap_or_default();
            let rev_bool = a
                .get("isReversible")
                .or_else(|| a.get("reversible"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let rev = if rev_bool { 1 } else { 0 };
            let undone = a
                .get("reversedAt")
                .or_else(|| a.get("undoneAt"))
                .and_then(|v| v.as_str());
            let araw = serde_json::to_string(a).unwrap_or_default();
            let _ = tx.execute(
                "INSERT OR REPLACE INTO audit_trail (id, timestamp, actor, operation, summary, reversible, undone_at, raw_json)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![aid, ts, actor, op, sum, rev, undone, araw],
            );
        }
    }

    let settings_str = serde_json::to_string(&snapshot.settings).unwrap_or_else(|_| "{}".to_string());
    let _ = tx.execute(
        "INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES ('global_settings', ?1, ?2)",
        params![settings_str, now],
    );

    tx.commit().map_err(|e| e.to_string())
}

pub fn load_library_snapshot(conn: &Connection) -> Result<Option<PersistedStateSnapshot>, String> {
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM games", [], |r| r.get(0))
        .unwrap_or(0);
    let settings_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM app_settings", [], |r| r.get(0))
        .unwrap_or(0);

    if count == 0 && settings_count == 0 {
        return Ok(None);
    }

    let mut trailers_map = std::collections::HashMap::<String, Value>::new();
    if let Ok(mut stmt) = conn.prepare("SELECT canonical_game_id, raw_json FROM game_trailers") {
        if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))) {
            for row in rows.flatten() {
                if let Ok(v) = serde_json::from_str::<Value>(&row.1) {
                    trailers_map.insert(row.0, v);
                }
            }
        }
    }

    let mut games = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT raw_json FROM games ORDER BY title ASC") {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
            for row in rows.flatten() {
                if let Ok(mut v) = serde_json::from_str::<Value>(&row) {
                    if let Some(canon_id) = v.get("canonicalGameId").and_then(|c| c.as_str()).map(|s| s.to_string()) {
                        if v.get("trailer").is_none() {
                            if let Some(tr) = trailers_map.get(&canon_id) {
                                if let Some(obj) = v.as_object_mut() {
                                    obj.insert("trailer".to_string(), tr.clone());
                                }
                            }
                        }
                    }
                    games.push(v);
                }
            }
        }
    }

    let mut platforms = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT raw_json FROM connected_accounts") {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
            for row in rows.flatten() {
                if let Ok(v) = serde_json::from_str::<Value>(&row) {
                    platforms.push(v);
                }
            }
        }
    }

    let mut collections = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT raw_json FROM collections") {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
            for row in rows.flatten() {
                if let Ok(v) = serde_json::from_str::<Value>(&row) {
                    collections.push(v);
                }
            }
        }
    }

    let mut sync_history = Vec::new();
    if let Ok(mut stmt) =
        conn.prepare("SELECT raw_json FROM sync_history ORDER BY completed_at DESC LIMIT 200")
    {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
            for row in rows.flatten() {
                if let Ok(v) = serde_json::from_str::<Value>(&row) {
                    sync_history.push(v);
                }
            }
        }
    }

    let mut diagnostic_logs = Vec::new();
    if let Ok(mut stmt) =
        conn.prepare("SELECT raw_json FROM diagnostic_logs ORDER BY timestamp DESC LIMIT 300")
    {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
            for row in rows.flatten() {
                if let Ok(v) = serde_json::from_str::<Value>(&row) {
                    diagnostic_logs.push(v);
                }
            }
        }
    }

    let mut review_decisions = Vec::new();
    if let Ok(mut stmt) =
        conn.prepare("SELECT raw_json FROM review_decisions ORDER BY decided_at DESC")
    {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
            for row in rows.flatten() {
                if let Ok(v) = serde_json::from_str::<Value>(&row) {
                    review_decisions.push(v);
                }
            }
        }
    }

    let mut audit_trail = Vec::new();
    if let Ok(mut stmt) =
        conn.prepare("SELECT raw_json FROM audit_trail ORDER BY timestamp DESC LIMIT 500")
    {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
            for row in rows.flatten() {
                if let Ok(v) = serde_json::from_str::<Value>(&row) {
                    audit_trail.push(v);
                }
            }
        }
    }

    let settings: Value = conn
        .query_row(
            "SELECT value_json FROM app_settings WHERE key = 'global_settings'",
            [],
            |r| r.get::<_, String>(0),
        )
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(Value::Null);

    Ok(Some(PersistedStateSnapshot {
        games: Value::Array(games),
        platforms: Value::Array(platforms),
        collections: Value::Array(collections),
        sync_history: Value::Array(sync_history),
        diagnostic_logs: Value::Array(diagnostic_logs),
        settings,
        review_decisions: Some(Value::Array(review_decisions)),
        audit_trail: Some(Value::Array(audit_trail)),
    }))
}

pub fn get_cached_game_trailer(conn: &Connection, canonical_game_id: &str) -> Option<Value> {
    conn.query_row(
        "SELECT raw_json FROM game_trailers WHERE canonical_game_id = ?1",
        params![canonical_game_id],
        |r| r.get::<_, String>(0),
    )
    .ok()
    .and_then(|s| serde_json::from_str::<Value>(&s).ok())
}

pub fn save_game_trailer(
    conn: &Connection,
    canonical_game_id: &str,
    trailer: &Value,
) -> Result<(), String> {
    let now_str = current_utc_iso();
    let stype = trailer
        .get("sourceType")
        .and_then(|v| v.as_str())
        .unwrap_or("hls_stream");
    let vurl = trailer
        .get("videoUrl")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    let fmp4 = trailer.get("fallbackMp4Url").and_then(|v| v.as_str());
    let fwebm = trailer.get("fallbackWebmUrl").and_then(|v| v.as_str());
    let poster = trailer.get("posterUrl").and_then(|v| v.as_str());
    let herobg = trailer.get("heroBackgroundUrl").and_then(|v| v.as_str());
    let ttitle = trailer.get("trailerTitle").and_then(|v| v.as_str());
    let attr = trailer
        .get("sourceAttribution")
        .and_then(|v| v.as_str())
        .unwrap_or("Verified Trailer");
    let mpid = trailer.get("matchedPlatformGameId").and_then(|v| v.as_str());
    let vstat = trailer
        .get("verificationStatus")
        .and_then(|v| v.as_str())
        .unwrap_or("verified_official");
    let vat = trailer
        .get("verifiedAt")
        .and_then(|v| v.as_str())
        .unwrap_or(&now_str);
    let traw = serde_json::to_string(trailer).unwrap_or_default();

    conn.execute(
        "INSERT OR REPLACE INTO game_trailers (
            canonical_game_id, source_type, video_url, fallback_mp4_url, fallback_webm_url,
            poster_url, hero_background_url, trailer_title, source_attribution,
            matched_platform_game_id, verification_status, verified_at, raw_json
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        params![
            canonical_game_id,
            stype,
            vurl,
            fmp4,
            fwebm,
            poster,
            herobg,
            ttitle,
            attr,
            mpid,
            vstat,
            vat,
            traw
        ],
    )
    .map_err(|e| format!("Failed to save trailer metadata: {}", e))?;
    Ok(())
}

/// Validates that a file on disk is a genuine, non-corrupt SQLite database with a compatible UGL schema.
pub fn verify_sqlite_file_integrity(db_path: &Path) -> Result<(bool, String, i64), String> {
    if !db_path.exists() || !db_path.is_file() {
        return Ok((false, "Database file does not exist.".to_string(), 0));
    }

    let meta = fs::metadata(db_path).map_err(|e| format!("Metadata error: {}", e))?;
    if meta.len() < 100 {
        return Ok((
            false,
            "File is too small to be a valid SQLite database.".to_string(),
            0,
        ));
    }

    // Check SQLite 16-byte header magic: "SQLite format 3\0"
    let bytes = fs::read(db_path).map_err(|e| format!("Read error: {}", e))?;
    if bytes.len() < 16 || &bytes[0..16] != b"SQLite format 3\0" {
        return Ok((
            false,
            "File header is not a valid SQLite 3 database.".to_string(),
            0,
        ));
    }

    let conn = match Connection::open_with_flags(
        db_path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    ) {
        Ok(c) => c,
        Err(e) => return Ok((false, format!("SQLite open failed: {}", e), 0)),
    };

    let integrity: String = conn
        .query_row("PRAGMA integrity_check;", [], |r| r.get(0))
        .unwrap_or_else(|e| format!("integrity_check error: {}", e));

    if integrity.to_lowercase() != "ok" {
        return Ok((false, format!("SQLite integrity check failed: {}", integrity), 0));
    }

    // Verify core UGL tables exist
    let has_games_table: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='games'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    if has_games_table == 0 {
        return Ok((
            false,
            "Database is valid SQLite, but missing required Universal Game Library 'games' table."
                .to_string(),
            0,
        ));
    }

    let schema_ver: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(version), 1) FROM schema_migrations",
            [],
            |r| r.get(0),
        )
        .unwrap_or(1);

    Ok((true, "ok".to_string(), schema_ver))
}

pub fn backup_database_file(src_db: &Path, target_backup_path: &Path) -> Result<String, String> {
    if !src_db.exists() {
        return Err("Source SQLite database does not exist yet.".to_string());
    }
    if let Some(parent) = target_backup_path.parent() {
        let _ = fs::create_dir_all(parent);
    }

    // Flush WAL into the main database file before copying so the backup is completely self-contained
    if let Ok(conn) = Connection::open(src_db) {
        let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
    }

    // Remove any stale sidecar files at the target backup path
    let wal_target = PathBuf::from(format!("{}-wal", target_backup_path.display()));
    let shm_target = PathBuf::from(format!("{}-shm", target_backup_path.display()));
    let _ = fs::remove_file(&wal_target);
    let _ = fs::remove_file(&shm_target);

    fs::copy(src_db, target_backup_path)
        .map_err(|e| format!("Failed to copy database backup: {}", e))?;

    let (ok, msg, _) = verify_sqlite_file_integrity(target_backup_path)?;
    if !ok {
        return Err(format!("Created backup failed integrity verification: {}", msg));
    }

    Ok(target_backup_path.to_string_lossy().to_string())
}

pub fn preview_backup_restore(live_db_path: &Path, backup_path: &Path) -> Result<Value, String> {
    let backup_str = backup_path.to_string_lossy().to_string();
    if !backup_path.exists() {
        return Ok(serde_json::json!({
            "backupPath": backup_str,
            "exists": false,
            "integrityOk": false,
            "integrityMessage": format!("Backup file not found at {}", backup_str),
            "schemaCompatible": false,
            "schemaVersion": 0,
            "requiresMigration": false,
            "backupGameCount": 0,
            "liveGameCount": 0,
            "backupCollectionCount": 0,
            "collectionsInBackup": 0,
            "liveCollectionCount": 0,
            "backupFavoritesCount": 0,
            "favoritesInBackup": 0,
            "liveFavoritesCount": 0,
            "backupNotesCount": 0,
            "liveNotesCount": 0,
            "gamesToAddCount": 0,
            "gamesToUpdateCount": 0,
            "gamesUnchangedCount": 0,
            "newerLiveRecordsCount": 0,
            "conflicts": [],
            "warnings": [format!("Backup file not found at {}", backup_str)],
            "hasNewerLiveData": false,
            "canRestore": false
        }));
    }

    let (integrity_ok, integrity_msg, schema_version) = verify_sqlite_file_integrity(backup_path)?;
    let schema_compatible = integrity_ok && (1..=6).contains(&schema_version);
    let requires_migration = schema_compatible && schema_version < 6;

    if !integrity_ok || !schema_compatible {
        return Ok(serde_json::json!({
            "backupPath": backup_str,
            "exists": true,
            "integrityOk": integrity_ok,
            "integrityMessage": integrity_msg.clone(),
            "schemaCompatible": schema_compatible,
            "schemaVersion": schema_version,
            "requiresMigration": false,
            "backupGameCount": 0,
            "liveGameCount": 0,
            "backupCollectionCount": 0,
            "collectionsInBackup": 0,
            "liveCollectionCount": 0,
            "backupFavoritesCount": 0,
            "favoritesInBackup": 0,
            "liveFavoritesCount": 0,
            "backupNotesCount": 0,
            "liveNotesCount": 0,
            "gamesToAddCount": 0,
            "gamesToUpdateCount": 0,
            "gamesUnchangedCount": 0,
            "newerLiveRecordsCount": 0,
            "conflicts": [],
            "warnings": [integrity_msg],
            "hasNewerLiveData": false,
            "canRestore": false
        }));
    }

    let backup_conn = Connection::open_with_flags(
        backup_path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| e.to_string())?;

    let backup_game_count: i64 = backup_conn
        .query_row("SELECT COUNT(*) FROM games", [], |r| r.get(0))
        .unwrap_or(0);
    let backup_col_count: i64 = backup_conn
        .query_row("SELECT COUNT(*) FROM collections", [], |r| r.get(0))
        .unwrap_or(0);
    let backup_fav_count: i64 = backup_conn
        .query_row("SELECT COUNT(*) FROM favorites", [], |r| r.get(0))
        .unwrap_or(0);
    let backup_notes_count: i64 = backup_conn
        .query_row("SELECT COUNT(*) FROM personal_notes", [], |r| r.get(0))
        .unwrap_or(0);

    let mut live_game_count = 0i64;
    let mut live_col_count = 0i64;
    let mut live_fav_count = 0i64;
    let mut live_notes_count = 0i64;
    let mut games_to_add_count = 0i64;
    let mut games_to_update_count = 0i64;
    let mut games_unchanged_count = 0i64;
    let mut conflicts = Vec::<Value>::new();
    let mut warnings = Vec::<String>::new();
    let mut has_newer_live_data = false;

    if live_db_path.exists() {
        if let Ok(live_conn) = Connection::open_with_flags(
            live_db_path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
        ) {
            live_game_count = live_conn
                .query_row("SELECT COUNT(*) FROM games", [], |r| r.get(0))
                .unwrap_or(0);
            live_col_count = live_conn
                .query_row("SELECT COUNT(*) FROM collections", [], |r| r.get(0))
                .unwrap_or(0);
            live_fav_count = live_conn
                .query_row("SELECT COUNT(*) FROM favorites", [], |r| r.get(0))
                .unwrap_or(0);
            live_notes_count = live_conn
                .query_row("SELECT COUNT(*) FROM personal_notes", [], |r| r.get(0))
                .unwrap_or(0);

            // Load backup games map: canonical_game_id -> (title, library_updated_at, raw_json)
            let mut backup_games = std::collections::HashMap::<String, (String, String, String)>::new();
            if let Ok(mut stmt) = backup_conn.prepare(
                "SELECT canonical_game_id, title, library_updated_at, raw_json FROM games",
            ) {
                if let Ok(rows) = stmt.query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                    ))
                }) {
                    for row in rows.flatten() {
                        backup_games.insert(row.0, (row.1, row.2, row.3));
                    }
                }
            }

            let mut live_ids = std::collections::HashSet::<String>::new();

            if let Ok(mut stmt) = live_conn.prepare(
                "SELECT canonical_game_id, title, library_updated_at, raw_json FROM games",
            ) {
                if let Ok(rows) = stmt.query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                    ))
                }) {
                    for row in rows.flatten() {
                        let (canon_id, title, live_upd, live_raw) = row;
                        live_ids.insert(canon_id.clone());
                        match backup_games.get(&canon_id) {
                            None => {
                                has_newer_live_data = true;
                                conflicts.push(serde_json::json!({
                                    "entityType": "game",
                                    "entityId": canon_id.clone(),
                                    "gameId": canon_id,
                                    "title": title,
                                    "field": "presence_in_library",
                                    "liveValue": "Present in live DB",
                                    "backupValue": "Missing from backup",
                                    "liveUpdatedAt": live_upd,
                                    "backupUpdatedAt": "",
                                    "reason": "Game exists in current live library but is missing from the backup."
                                }));
                            }
                            Some((_, b_upd, b_raw)) => {
                                let live_val = serde_json::from_str::<Value>(&live_raw).unwrap_or(Value::Null);
                                let b_val = serde_json::from_str::<Value>(&b_raw).unwrap_or(Value::Null);
                                let live_fav = live_val.get("isFavorite").and_then(|v| v.as_bool()).unwrap_or(false);
                                let b_fav = b_val.get("isFavorite").and_then(|v| v.as_bool()).unwrap_or(false);
                                let live_notes = live_val.get("personalNotes").and_then(|v| v.as_str()).unwrap_or("");
                                let b_notes = b_val.get("personalNotes").and_then(|v| v.as_str()).unwrap_or("");

                                if live_upd > *b_upd || live_fav != b_fav || live_notes != b_notes {
                                    has_newer_live_data = true;
                                    games_to_update_count += 1;
                                    conflicts.push(serde_json::json!({
                                        "entityType": "game",
                                        "entityId": canon_id.clone(),
                                        "gameId": canon_id,
                                        "title": title,
                                        "field": "favorite_or_notes_or_updated_at",
                                        "liveValue": format!("fav={}, notes={}", live_fav, if live_notes.is_empty() { "none" } else { "set" }),
                                        "backupValue": format!("fav={}, notes={}", b_fav, if b_notes.is_empty() { "none" } else { "set" }),
                                        "liveUpdatedAt": live_upd,
                                        "backupUpdatedAt": b_upd,
                                        "reason": "Live record has newer updates or differing favorite/note state than the backup."
                                    }));
                                } else {
                                    games_unchanged_count += 1;
                                }
                            }
                        }
                    }
                }
            }

            for b_id in backup_games.keys() {
                if !live_ids.contains(b_id) {
                    games_to_add_count += 1;
                }
            }
        }
    }

    if has_newer_live_data {
        warnings.push(format!(
            "{} live record(s) have newer edits or exist only in the active database. A pre-restore safety backup will be created automatically before restoring.",
            conflicts.len()
        ));
    }

    let newer_count = conflicts.len();

    Ok(serde_json::json!({
        "backupPath": backup_str,
        "exists": true,
        "integrityOk": true,
        "integrityMessage": "ok",
        "schemaCompatible": true,
        "schemaVersion": schema_version,
        "requiresMigration": requires_migration,
        "backupGameCount": backup_game_count,
        "liveGameCount": live_game_count,
        "backupCollectionCount": backup_col_count,
        "collectionsInBackup": backup_col_count,
        "liveCollectionCount": live_col_count,
        "backupFavoritesCount": backup_fav_count,
        "favoritesInBackup": backup_fav_count,
        "liveFavoritesCount": live_fav_count,
        "backupNotesCount": backup_notes_count,
        "liveNotesCount": live_notes_count,
        "gamesToAddCount": games_to_add_count,
        "gamesToUpdateCount": games_to_update_count,
        "gamesUnchangedCount": games_unchanged_count,
        "newerLiveRecordsCount": newer_count,
        "conflicts": conflicts,
        "warnings": warnings,
        "hasNewerLiveData": has_newer_live_data,
        "canRestore": true
    }))
}

pub fn restore_database_file(backup_path: &Path, target_db: &Path) -> Result<String, String> {
    if !backup_path.exists() {
        return Err(format!(
            "Backup file not found at {}",
            backup_path.display()
        ));
    }

    // 1. Validate backup integrity and schema compatibility BEFORE touching live database
    let (ok, msg, schema_ver) = verify_sqlite_file_integrity(backup_path)?;
    if !ok {
        return Err(format!(
            "Refusing to restore corrupt or invalid backup ({}): {}",
            backup_path.display(),
            msg
        ));
    }
    if !(1..=6).contains(&schema_ver) {
        return Err(format!(
            "Backup schema version {} is not compatible with this version of Universal Game Library.",
            schema_ver
        ));
    }

    // 2. Automatically create and verify a pre-restore safety backup of the current live database
    let mut pre_restore_backup_str = String::new();
    if target_db.exists() {
        let backups_dir = target_db
            .parent()
            .unwrap_or(Path::new("."))
            .join("backups");
        let _ = fs::create_dir_all(&backups_dir);
        let safety_path = backups_dir.join("universal_game_library_pre_restore_safety.db");
        pre_restore_backup_str = backup_database_file(target_db, &safety_path)?;
    }

    // 3. Remove any active WAL/SHM sidecar files before replacing the target DB file
    let wal_target = PathBuf::from(format!("{}-wal", target_db.display()));
    let shm_target = PathBuf::from(format!("{}-shm", target_db.display()));
    let _ = fs::remove_file(&wal_target);
    let _ = fs::remove_file(&shm_target);

    // 4. Copy validated backup over target_db and run migrations to ensure schema v5 is present
    fs::copy(backup_path, target_db).map_err(|e| format!("Failed to restore database: {}", e))?;
    let _ = init_database(target_db)?;

    Ok(pre_restore_backup_str)
}
