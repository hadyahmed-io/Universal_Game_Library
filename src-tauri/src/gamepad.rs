use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// USB Vendor ID for GameSir (Guangzhou Chicken Run Network Technology Co., Ltd.)
pub const GAMESIR_USB_VID: u16 = 0x3537;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeControllerDescriptor {
    pub index: usize,
    pub display_name: String,
    pub vendor_id: u16,
    pub product_id: u16,
    pub is_gamesir: bool,
    pub is_synthetic_or_virtual: bool,
    pub button_count: i32,
    pub home_button_indices: Vec<usize>,
    pub home_button_labels: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HomeButtonTogglePayload {
    pub controller_name: String,
    pub vendor_id: u16,
    pub product_id: u16,
    pub is_gamesir: bool,
    pub button_index: usize,
    pub timestamp_ms: u64,
}

/// Deterministic rising-edge + full-release state machine for the controller HOME button.
/// Guarantees:
/// - Single physical press fires at most once.
/// - Holding HOME down NEVER repeats.
/// - Requires complete physical release across at least 2 consecutive polls + cooldown before re-arming.
pub struct HomeButtonEdgeTracker {
    armed: bool,
    clean_release_ticks: u8,
    last_trigger_at: Option<Instant>,
    min_cooldown: Duration,
}

impl HomeButtonEdgeTracker {
    pub fn new(min_cooldown: Duration) -> Self {
        Self {
            armed: true,
            clean_release_ticks: 2,
            last_trigger_at: None,
            min_cooldown,
        }
    }

    /// Feed current aggregate `any_home_pressed` state across connected controllers.
    /// Returns `true` ONLY on a genuine rising edge when armed and outside cooldown.
    pub fn update(&mut self, any_home_pressed: bool, now: Instant) -> bool {
        if any_home_pressed {
            self.clean_release_ticks = 0;
            if self.armed {
                self.armed = false;
                let cooldown_ok = match self.last_trigger_at {
                    Some(prev) => now.saturating_duration_since(prev) >= self.min_cooldown,
                    None => true,
                };
                if cooldown_ok {
                    self.last_trigger_at = Some(now);
                    return true;
                }
            }
            false
        } else {
            if self.clean_release_ticks < 10 {
                self.clean_release_ticks += 1;
            }
            // Require 2 consecutive unpressed polls (~32ms) so contact bounce can never double-fire
            if self.clean_release_ticks >= 2 {
                self.armed = true;
            }
            false
        }
    }

    /// Reset state cleanly when window loses focus so holding HOME outside UGL and alt-tabbing in never misfires.
    pub fn disarm_until_released(&mut self, currently_pressed: bool) {
        if currently_pressed {
            self.armed = false;
            self.clean_release_ticks = 0;
        }
    }
}

static LAST_EXTERNAL_GAME_LAUNCH_MS: AtomicU64 = AtomicU64::new(0);
static POLLER_STARTED: AtomicBool = AtomicBool::new(false);

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Record when UGL launches an external game/launcher so HOME presses during game startup never toggle UGL.
pub fn notify_external_game_launched() {
    LAST_EXTERNAL_GAME_LAUNCH_MS.store(now_epoch_ms(), Ordering::SeqCst);
}

pub fn is_within_external_launch_grace_period(grace_ms: u64) -> bool {
    let last = LAST_EXTERNAL_GAME_LAUNCH_MS.load(Ordering::SeqCst);
    if last == 0 {
        return false;
    }
    now_epoch_ms().saturating_sub(last) < grace_ms
}

/// Checks whether the foreground OS window belongs to this Universal Game Library process.
/// Prevents UGL from ever intercepting controller buttons while an external game is active!
#[cfg(target_os = "windows")]
pub fn is_current_process_foreground() -> bool {
    use windows::Win32::System::Threading::GetCurrentProcessId;
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return false;
        }
        let mut fg_pid: u32 = 0;
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut fg_pid));
        let my_pid = GetCurrentProcessId();
        fg_pid != 0 && fg_pid == my_pid
    }
}

#[cfg(not(target_os = "windows"))]
pub fn is_current_process_foreground() -> bool {
    false
}

#[cfg(target_os = "windows")]
fn ensure_winrt_initialized() {
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};
    unsafe {
        let _ = RoInitialize(RO_INIT_MULTITHREADED);
    }
}

/// Enumerates connected controllers using official Microsoft WinRT `Windows.Gaming.Input.RawGameController`.
#[cfg(target_os = "windows")]
pub fn list_connected_controllers() -> Vec<NativeControllerDescriptor> {
    use windows::Gaming::Input::{GameControllerButtonLabel, RawGameController};

    ensure_winrt_initialized();

    let mut out = Vec::new();
    let Ok(controllers) = RawGameController::RawGameControllers() else {
        return out;
    };
    let count = controllers.Size().unwrap_or(0);
    for i in 0..count {
        let Ok(ctrl) = controllers.GetAt(i) else {
            continue;
        };
        let vid = ctrl.HardwareVendorId().unwrap_or(0);
        let pid = ctrl.HardwareProductId().unwrap_or(0);
        let display_name = ctrl
            .DisplayName()
            .map(|s| s.to_string_lossy())
            .unwrap_or_else(|_| "Controller".to_string());
        let btn_count = ctrl.ButtonCount().unwrap_or(0);

        let name_lower = display_name.to_ascii_lowercase();
        let is_gamesir = vid == GAMESIR_USB_VID || name_lower.contains("gamesir");
        let is_synthetic = (vid == 0 && pid == 0) || name_lower.contains("synthetic");

        let mut home_indices = Vec::new();
        let mut home_labels = Vec::new();

        for b in 0..btn_count {
            if let Ok(lbl) = ctrl.GetButtonLabel(b) {
                if lbl == GameControllerButtonLabel::Mode {
                    home_indices.push(b as usize);
                    home_labels.push(format!("btn[{}]=Mode", b));
                } else if lbl != GameControllerButtonLabel::None {
                    home_labels.push(format!("btn[{}]=Label({})", b, lbl.0));
                }
            }
        }

        if home_indices.is_empty()
            && (btn_count == 11 || btn_count == 15)
            && (vid == GAMESIR_USB_VID || vid == 0x045E)
        {
            home_indices.push(10);
            home_labels.push("XInputGuideIndex10".to_string());
        }

        out.push(NativeControllerDescriptor {
            index: i as usize,
            display_name,
            vendor_id: vid,
            product_id: pid,
            is_gamesir,
            is_synthetic_or_virtual: is_synthetic,
            button_count: btn_count,
            home_button_indices: home_indices,
            home_button_labels: home_labels,
        });
    }

    out
}

#[cfg(not(target_os = "windows"))]
pub fn list_connected_controllers() -> Vec<NativeControllerDescriptor> {
    Vec::new()
}

/// Polls connected WinRT RawGameControllers for HOME/Guide button state across ALL slots (including IG_01+).
#[cfg(target_os = "windows")]
fn poll_any_home_button_pressed() -> Option<(String, u16, u16, bool, usize)> {
    use windows::Gaming::Input::{
        GameControllerButtonLabel, GameControllerSwitchPosition, RawGameController,
    };

    let Ok(controllers) = RawGameController::RawGameControllers() else {
        return None;
    };
    let Ok(count) = controllers.Size() else {
        return None;
    };

    for i in 0..count {
        let Ok(ctrl) = controllers.GetAt(i) else {
            continue;
        };
        let vid = ctrl.HardwareVendorId().unwrap_or(0);
        let pid = ctrl.HardwareProductId().unwrap_or(0);
        let btn_count = ctrl.ButtonCount().unwrap_or(0);
        if btn_count <= 0 {
            continue;
        }
        let switch_count = ctrl.SwitchCount().unwrap_or(0).max(0) as usize;
        let axis_count = ctrl.AxisCount().unwrap_or(0).max(0) as usize;

        let mut buttons = vec![false; btn_count as usize];
        let mut switches = vec![GameControllerSwitchPosition::Center; switch_count];
        let mut axes = vec![0.0f64; axis_count];

        if ctrl
            .GetCurrentReading(&mut buttons, &mut switches, &mut axes)
            .is_err()
        {
            continue;
        }

        // Check officially labeled Mode / Guide button first
        let mut candidate_indices: Vec<usize> = Vec::new();
        for b in 0..btn_count {
            if let Ok(lbl) = ctrl.GetButtonLabel(b) {
                if lbl == GameControllerButtonLabel::Mode {
                    candidate_indices.push(b as usize);
                }
            }
        }

        if candidate_indices.is_empty()
            && (btn_count == 11 || btn_count == 15)
            && (vid == GAMESIR_USB_VID || vid == 0x045E)
        {
            candidate_indices.push(10);
        }

        for idx in candidate_indices {
            if buttons.get(idx).copied().unwrap_or(false) {
                let display_name = ctrl
                    .DisplayName()
                    .map(|s| s.to_string_lossy())
                    .unwrap_or_else(|_| "GameSir Controller".to_string());
                let is_gamesir =
                    vid == GAMESIR_USB_VID || display_name.to_ascii_lowercase().contains("gamesir");
                return Some((display_name, vid, pid, is_gamesir, idx));
            }
        }
    }

    None
}

/// Starts a lightweight background native controller HOME-button poller scoped strictly to when UGL is focused.
pub fn start_native_home_button_listener(app_handle: tauri::AppHandle) {
    if POLLER_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }

    #[cfg(target_os = "windows")]
    std::thread::spawn(move || {
        use tauri::{Emitter, Manager};

        ensure_winrt_initialized();
        let mut tracker = HomeButtonEdgeTracker::new(Duration::from_millis(420));

        loop {
            std::thread::sleep(Duration::from_millis(16));

            // Strictly require UGL process/window to be focused & not in external game launch grace period
            let window_focused = app_handle
                .get_webview_window("main")
                .and_then(|w| w.is_focused().ok())
                .unwrap_or(false);

            let fg_ok = window_focused && is_current_process_foreground();
            let pressed_info = poll_any_home_button_pressed();
            let is_pressed = pressed_info.is_some();

            if !fg_ok || is_within_external_launch_grace_period(3000) {
                tracker.disarm_until_released(is_pressed);
                continue;
            }

            if tracker.update(is_pressed, Instant::now()) {
                if let Some((controller_name, vendor_id, product_id, is_gamesir, button_index)) =
                    pressed_info
                {
                    let payload = HomeButtonTogglePayload {
                        controller_name,
                        vendor_id,
                        product_id,
                        is_gamesir,
                        button_index,
                        timestamp_ms: now_epoch_ms(),
                    };
                    let _ = app_handle.emit("ugl://controller-home-toggle", payload);
                }
            }
        }
    });
}
