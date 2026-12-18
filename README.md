# Universal Game Library — Unified Desktop Game Library for Windows

**Universal Game Library** is a native Windows desktop application (`Tauri 2 + Rust + React 18 + TypeScript + Tailwind CSS + SQLite`) that unifies your game libraries across multiple PC gaming platforms, subscription services, and cloud gaming providers into a single desktop interface.

---

## 1. Core Architectural Principles

1. **Full Account Library Discovery (Including Uninstalled Owned Games)**
   - Unlike simple folder scanners, Universal Game Library imports your **complete account libraries** from connected stores — even for games that have never been downloaded or installed on your PC.
   - Every game maintains an **Ownership Status** (`owned`, `free_claimed`, `subscription`, `subscription_expired`, `limited_offer`, `demo`, `unknown`) completely independent of its **Installation Status** (`installed`, `not_installed`, `partially_installed`, `unknown`).
2. **Accurate Ownership, Promotional Claim, Subscription & Cloud Separation**
   - Free games permanently claimed through promotions (e.g., Epic Games Store weekly free games, Amazon Prime Gaming permanent game claims) are classified as `free_claimed` (**Owned / Claimed**), never misclassified as temporary subscriptions.
   - Active or expired subscription catalogs (Xbox Game Pass, EA Play, Ubisoft+) are tracked via `SubscriptionEntitlement` and never treated as permanent ownership.
   - Cloud gaming compatibility (**NVIDIA GeForce NOW**, **Amazon Luna**, **Xbox Cloud Gaming**, **Boosteroid**) is represented as a separate `CloudAvailability[]` vector rather than proof of ownership.
3. **Cross-Store Deduplication with Manual Override**
   - Identical games owned across multiple stores (e.g., *NARAKA: BLADEPOINT* on Steam & Epic, *Tom Clancy's Rainbow Six Siege* on Steam & Ubisoft Connect) are grouped into a single canonical `GameEntry` with multiple `GameSource` records while keeping Demos, Test Servers, and DLCs separate.
   - Users can manually **Merge** any two library entries or **Split** a multi-store entry into separate entries at any time.
4. **Offline-First Local SQLite Database & Windows DPAPI Security**
   - All library state, platform sources, collections, backlog statuses, sync reports, and diagnostic logs are persisted locally in `%APPDATA%\com.universalgamelibrary.desktop\universal_game_library.db` with versioned schema migrations (`001`, `002`, `003`).
   - API keys and tokens are encrypted at rest using **Windows Data Protection API (`CryptProtectData` / `CryptUnprotectData`)** bound to the current Windows user account and redacted from all diagnostic logs.

---

## 2. Platform Capability Matrix

| Platform / Service | Capability Classification | Supported Access & Sync Mechanism |
| :--- | :--- | :--- |
| **Steam** | `Full supported import` | Local `appinfo.vdf` (v29 binary) + `userdata/<id>/config/librarycache` + `localconfig.vdf` + `appmanifest_*.acf` across all drives + optional Steam Web API (`IPlayerService/GetOwnedGames`) |
| **Epic Games Store** | `Full supported import` | Authenticated Epic Launcher catalog cache (`catcache.bin` + `launcherInstalled.dat` + `Manifests/*.item`) |
| **GOG.com & GOG Galaxy** | `Full supported import` | GOG Galaxy 2.0 SQLite database (`galaxy-2.0.db` — `LibraryReleases`, `GamePieceTypes`, `GameTimes`, `InstalledBaseProducts`, plus linked Amazon Luna & Prime Giveaway provenance) |
| **Amazon Games** | `Full supported import` | Local `Entitlements.sqlite` (decrypted via Windows DPAPI `CryptUnprotectData`) + `ProductDetails.sqlite` + `Amazon Games Services` install manifests |
| **Prime Gaming** | `Full supported import` | Permanent claims imported via Amazon Games (`Entitlements.sqlite`) and GOG Galaxy (`- Prime Giveaway` provenance) marked as `free_claimed` |
| **Ubisoft Connect** | `Full supported import` | Account ownership cache (`%LOCALAPPDATA%\Ubisoft Game Launcher\cache\configuration\configurations`) + Windows Registry install detection |
| **itch.io** | `Full supported import` | Official itch.io REST API (`https://itch.io/api/1/<key>/my-owned-keys`) + local itch app database |
| **EA app (EA Desktop)** | `Partial import` | Local `C:\ProgramData\EA Desktop\InstallData` manifests + manual JSON/account import (EA does not provide a public third-party OAuth API) |
| **Battle.net** | `Local detection only` | Local `C:\ProgramData\Battle.net\Agent\product.db` & Registry detection + manual import |
| **Xbox App / Microsoft Store** | `Partial import` | Windows `GamingServices` / `.GamingRoot` package detection + manual import |
| **Xbox Game Pass** | `Manual import` | Subscription catalog tracking with active/expired status + manual JSON import |
| **Humble Bundle** | `Manual import` | User-provided Humble Library JSON export import (store keys redeemed on Steam/Epic/GOG are automatically discovered via those connectors) |
| **Cloud Gaming Services** | `Full supported import` | GeForce NOW, Amazon Luna (including GOG Galaxy `- Amazon Luna` entitlements), Xbox Cloud Gaming, and Boosteroid compatibility enrichment |
| **PlayStation / Nintendo** | `Manual import` | No official public complete-library API; supports structured JSON & manual entry import |
| **Bethesda.net Launcher** | `Unsupported` | **Retired in May 2022** — Bethesda migrated PC libraries to Steam; games are automatically imported via `SteamConnector` |

---

## 3. Development, Testing & Build Instructions

### Prerequisites
- **Node.js** 18+ and `npm`
- **Rust** stable toolchain (`cargo`, `rustc`) with MSVC build tools on Windows

### Install Dependencies
```powershell
npm install
```

### Run Automated Verification Tests (Vitest + Rust Cargo Tests)
```powershell
# Run TypeScript unit & real-account integration tests (11 test suites)
npm test

# Run Rust backend DPAPI, SQLite & native connector tests
cargo test --manifest-path src-tauri/Cargo.toml
```

### Launch in Development Mode
```powershell
# Launch Vite frontend + Tauri native desktop window
npm run tauri dev
```

### Build Production Windows Executable
```powershell
npm run build
cargo build --release --manifest-path src-tauri/Cargo.toml
```
The compiled standalone Windows desktop executable is produced at:
`src-tauri/target/release/universal-game-library.exe`
