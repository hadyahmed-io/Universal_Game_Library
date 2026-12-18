import { useEffect, useRef, useState } from 'react';
import { ConsoleModePreferences } from '../types/models';
import {
  getConnectedNativeControllers,
  NativeControllerDescriptor,
  subscribeNativeControllerHomeToggle,
} from '../services/desktopBridge';

export type ControllerHardwareProfile = 'playstation' | 'xbox' | 'generic';
export type ControllerPromptProfile = ControllerHardwareProfile | 'keyboard';

export type ConsoleAction =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'confirm'
  | 'back'
  | 'options'
  | 'search'
  | 'secondary'
  | 'control_center'
  | 'tab_prev'
  | 'tab_next';

export interface ButtonPromptLabels {
  confirm: string;
  back: string;
  secondary: string;
  search: string;
  options: string;
  controlCenter: string;
  tabPrev: string;
  tabNext: string;
}

export const GAMESIR_USB_VID = 0x3537;

const ANALOG_DEADZONE = 0.5;
const INITIAL_REPEAT_DELAY_MS = 220;
const REPEAT_CADENCE_MS = 78;
const HOME_CROSS_CHANNEL_COOLDOWN_MS = 420;
const EXTERNAL_GAME_LAUNCH_GRACE_MS = 3000;

let lastExternalGameLaunchMs = 0;

/**
 * Records when UGL launches an external game/launcher so controller HOME presses
 * while Windows hands focus to the game never toggle UGL in the background.
 */
export function markExternalGameLaunched(nowMs: number = Date.now()): void {
  lastExternalGameLaunchMs = nowMs;
}

export function isWithinExternalGameLaunchGrace(nowMs: number = Date.now()): boolean {
  if (lastExternalGameLaunchMs <= 0) return false;
  return nowMs - lastExternalGameLaunchMs < EXTERNAL_GAME_LAUNCH_GRACE_MS;
}

/**
 * Identifies whether a controller ID string or USB Vendor ID belongs to GameSir (VID 0x3537).
 */
export function isGameSirController(
  gamepadId: string | null | undefined,
  vendorId?: number
): boolean {
  if (vendorId === GAMESIR_USB_VID) return true;
  if (!gamepadId) return false;
  const id = gamepadId.toLowerCase();
  return id.includes('3537') || id.includes('gamesir') || id.includes('chicken run');
}

export function formatControllerDisplayName(
  gamepadId: string | null | undefined,
  nativeDescriptors: NativeControllerDescriptor[] = []
): string {
  const realGamesir = nativeDescriptors.find((d) => d.isGamesir && !d.isSyntheticOrVirtual);
  if (realGamesir) {
    const raw = realGamesir.displayName?.trim() || '';
    if (raw.toLowerCase().includes('gamesir')) return raw;
    return `GameSir Controller (${raw || 'XInput'})`;
  }

  if (!gamepadId) return 'Controller';
  const cleaned = gamepadId.replace(/\s*\([^)]*\)\s*/g, '').trim();
  if (isGameSirController(gamepadId)) {
    return cleaned.toLowerCase().includes('gamesir') ? cleaned : 'GameSir Controller';
  }
  return cleaned || 'Controller';
}

/**
 * Classifies a browser Gamepad API `id` string into PlayStation, Xbox, or Generic layout.
 * GameSir XInput controllers (VID 0x3537 / XInput) use standard ABXY layout ('xbox').
 * Never forces PlayStation glyphs onto Xbox, GameSir XInput, or generic controllers.
 */
export function detectControllerProfile(
  gamepadId: string | null | undefined
): ControllerHardwareProfile {
  if (!gamepadId) return 'generic';
  const id = gamepadId.toLowerCase();

  // Check Microsoft / Xbox / XInput / GameSir XInput identifiers first
  if (
    id.includes('045e') ||
    id.includes('3537') ||
    id.includes('gamesir') ||
    id.includes('xbox') ||
    id.includes('xinput') ||
    id.includes('microsoft')
  ) {
    return 'xbox';
  }

  // Sony vendor ID (054c) or DualSense / DualShock / PlayStation identifiers
  if (
    id.includes('054c') ||
    id.includes('sony') ||
    id.includes('dualsense') ||
    id.includes('dualshock') ||
    id.includes('playstation') ||
    id.includes('wireless controller') ||
    id.includes('ps5') ||
    id.includes('ps4')
  ) {
    return 'playstation';
  }

  return 'generic';
}

/**
 * Resolves the effective button prompt profile based on connected hardware and user preference.
 */
export function resolvePromptProfile(
  connectedHardware: ControllerHardwareProfile | null,
  preference: ConsoleModePreferences['buttonPromptStyle'] = 'auto'
): ControllerPromptProfile {
  if (preference === 'playstation') return 'playstation';
  if (preference === 'xbox') return 'xbox';
  if (preference === 'generic') return 'generic';
  return connectedHardware || 'keyboard';
}

export function getButtonPromptLabels(profile: ControllerPromptProfile): ButtonPromptLabels {
  switch (profile) {
    case 'playstation':
      return {
        confirm: 'Cross',
        back: 'Circle',
        secondary: 'Square',
        search: 'Triangle',
        options: 'Options',
        controlCenter: 'Create',
        tabPrev: 'L1',
        tabNext: 'R1',
      };
    case 'xbox':
      return {
        confirm: 'A',
        back: 'B',
        secondary: 'X',
        search: 'Y',
        options: 'Menu',
        controlCenter: 'View',
        tabPrev: 'LB',
        tabNext: 'RB',
      };
    case 'generic':
      return {
        confirm: 'Select',
        back: 'Back',
        secondary: 'Fav',
        search: 'Search',
        options: 'Menu',
        controlCenter: 'Dock',
        tabPrev: 'L1',
        tabNext: 'R1',
      };
    case 'keyboard':
    default:
      return {
        confirm: 'Enter',
        back: 'Esc',
        secondary: 'F',
        search: '/',
        options: 'O',
        controlCenter: 'Tab',
        tabPrev: 'Q',
        tabNext: 'E',
      };
  }
}

export function isTextInputElement(el: Element | null | undefined): boolean {
  if (!el) return false;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean((el as HTMLElement).isContentEditable);
}

/**
 * Pure, deterministic controller HOME-button two-state toggle gate.
 * - Rising-edge triggered (`false -> true`).
 * - Never repeats while HOME is held down.
 * - Requires 2 clean unpressed polls before re-arming W3C polling.
 * - Deduplicates simultaneous native WinRT + WebView2 W3C button[16] events via cooldown.
 */
export class HomeButtonToggleGate {
  private w3cArmed = true;
  private w3cReleaseTicks = 2;
  private lastToggleTimeMs = -Infinity;
  private readonly cooldownMs: number;

  constructor(cooldownMs: number = HOME_CROSS_CHANNEL_COOLDOWN_MS) {
    this.cooldownMs = cooldownMs;
  }

  public stepW3cPoll(anyHomePressed: boolean, nowMs: number, windowFocused: boolean): boolean {
    if (!windowFocused) {
      if (anyHomePressed) {
        this.w3cArmed = false;
        this.w3cReleaseTicks = 0;
      }
      return false;
    }

    if (anyHomePressed) {
      this.w3cReleaseTicks = 0;
      if (this.w3cArmed) {
        this.w3cArmed = false;
        if (nowMs - this.lastToggleTimeMs >= this.cooldownMs) {
          this.lastToggleTimeMs = nowMs;
          return true;
        }
      }
      return false;
    }

    if (this.w3cReleaseTicks < 10) {
      this.w3cReleaseTicks += 1;
    }
    if (this.w3cReleaseTicks >= 2) {
      this.w3cArmed = true;
    }
    return false;
  }

  public acceptNativeEdgeEvent(nowMs: number, windowFocused: boolean): boolean {
    if (!windowFocused) return false;
    if (nowMs - this.lastToggleTimeMs < this.cooldownMs) {
      return false;
    }
    this.lastToggleTimeMs = nowMs;
    // Also disarm W3C poll until physical button release so trailing W3C frames never double-toggle
    this.w3cArmed = false;
    this.w3cReleaseTicks = 0;
    return true;
  }
}

/**
 * Checks whether a W3C Gamepad object currently reports its physical HOME / Guide button pressed.
 * - On `"standard"` mapping (XInput / GameSir / DualSense / Xbox), W3C specifies `buttons[16]` as Center/Home.
 * - Never misinterprets `buttons[12]` (D-Pad Up on standard mapping!) as Home.
 */
export function isGamepadHomeButtonPressed(pad: Gamepad | null | undefined): boolean {
  if (!pad || !pad.connected || !pad.buttons) return false;

  // W3C Standard Gamepad button 16 = Center cluster Home / Guide / Xbox / PS / GameSir button
  const b16 = pad.buttons[16];
  if (b16 && (b16.pressed || b16.value > 0.6)) {
    return true;
  }

  // Raw non-standard HID fallback ONLY when mapping is explicitly empty ('') and pad has >= 13 buttons
  // on Switch Pro / DirectInput raw layouts where D-Pad is an axis/hat rather than buttons 12..15
  if (pad.mapping === '' && pad.buttons.length >= 13 && pad.buttons.length <= 16) {
    const id = (pad.id || '').toLowerCase();
    if (id.includes('3537') || id.includes('gamesir') || id.includes('057e')) {
      const b12 = pad.buttons[12];
      if (b12 && (b12.pressed || b12.value > 0.6)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Selects the best representative connected gamepad for UI display across all 4 browser slots,
 * preferring physical GameSir / Xbox / PlayStation hardware over idle synthetic/virtual buses on Slot 0.
 */
function selectPrimaryDisplayPad(pads: (Gamepad | null)[]): Gamepad | null {
  const connected = pads.filter((p): p is Gamepad => Boolean(p && p.connected));
  if (connected.length === 0) return null;

  // 1. Prefer pad currently receiving user input
  const activeInputPad = connected.find(
    (p) =>
      p.buttons?.some((b) => b && (b.pressed || b.value > 0.5)) ||
      p.axes?.some((a) => Math.abs(a || 0) > ANALOG_DEADZONE)
  );
  if (activeInputPad) return activeInputPad;

  // 2. Prefer explicit GameSir / Sony / Xbox physical descriptors over synthetic virtual buses
  const nonSynthetic = connected.find((p) => !p.id.toLowerCase().includes('synthetic'));
  return nonSynthetic || connected[0];
}

interface UseGlobalControllerHomeToggleOptions {
  enabled: boolean;
  onToggleMode: (controllerLabel: string) => void;
}

/**
 * Application-level global listener (active across BOTH Desktop UGL and PlayStation Mode)
 * that toggles PlayStation Mode directly on a single physical GameSir / controller HOME press.
 */
export function useGlobalControllerHomeToggle({
  enabled,
  onToggleMode,
}: UseGlobalControllerHomeToggleOptions): {
  detectedGameSirName: string | null;
} {
  const [detectedGameSirName, setDetectedGameSirName] = useState<string | null>(null);
  const nativeDescRef = useRef<NativeControllerDescriptor[]>([]);
  const gateRef = useRef<HomeButtonToggleGate>(new HomeButtonToggleGate());
  const onToggleRef = useRef(onToggleMode);
  onToggleRef.current = onToggleMode;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    let cancelled = false;
    let unlistenNative: (() => void) | null = null;
    let rafId: number | null = null;

    const refreshNativeControllers = async () => {
      const list = await getConnectedNativeControllers();
      if (cancelled) return;
      nativeDescRef.current = list;
      const gs = list.find((c) => c.isGamesir && !c.isSyntheticOrVirtual);
      if (gs) {
        setDetectedGameSirName(formatControllerDisplayName(gs.displayName, list));
      }
    };

    void refreshNativeControllers();

    const isWindowEligible = (): boolean => {
      if (document.visibilityState !== 'visible') return false;
      if (typeof document.hasFocus === 'function' && !document.hasFocus()) return false;
      if (isWithinExternalGameLaunchGrace()) return false;
      return true;
    };

    // 1. Subscribe to native Rust WinRT `RawGameController` HOME button edge events (works across all slots including IG_01!)
    void subscribeNativeControllerHomeToggle((payload) => {
      if (cancelled) return;
      const focused = isWindowEligible();
      if (gateRef.current.acceptNativeEdgeEvent(performance.now(), focused)) {
        const label = payload.isGamesir
          ? 'GameSir Controller'
          : formatControllerDisplayName(payload.controllerName, nativeDescRef.current);
        onToggleRef.current(label);
      }
    }).then((unsub) => {
      if (cancelled && unsub) {
        unsub();
      } else {
        unlistenNative = unsub;
      }
    });

    // 2. Poll ALL connected W3C Gamepad slots (0..3) for `buttons[16]` (Center / Home / Guide)
    const poll = (now: number) => {
      if (typeof navigator.getGamepads === 'function') {
        const rawPads = Array.from(navigator.getGamepads() || []);
        let anyHomeDown = false;
        let triggeringPad: Gamepad | null = null;

        for (const pad of rawPads) {
          if (!pad || !pad.connected) continue;
          if (isGamepadHomeButtonPressed(pad)) {
            anyHomeDown = true;
            triggeringPad = pad;
            break;
          }
        }

        const focused = isWindowEligible();
        if (gateRef.current.stepW3cPoll(anyHomeDown, now, focused)) {
          const label = formatControllerDisplayName(triggeringPad?.id, nativeDescRef.current);
          onToggleRef.current(label);
        }
      }
      rafId = window.requestAnimationFrame(poll);
    };

    rafId = window.requestAnimationFrame(poll);

    // 3. Composite HID Consumer / Media Home key fallback (for GameSir HID multimedia mode `MI_01`)
    const onConsumerHomeKey = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'BrowserHome' || e.key === 'GoHome') {
        if (isTextInputElement(document.activeElement)) return;
        e.preventDefault();
        if (gateRef.current.acceptNativeEdgeEvent(performance.now(), isWindowEligible())) {
          onToggleRef.current(detectedGameSirName || 'GameSir Controller');
        }
      }
    };

    const onPadChange = () => {
      void refreshNativeControllers();
    };

    window.addEventListener('keydown', onConsumerHomeKey);
    window.addEventListener('gamepadconnected', onPadChange);
    window.addEventListener('gamepaddisconnected', onPadChange);

    return () => {
      cancelled = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (unlistenNative) unlistenNative();
      window.removeEventListener('keydown', onConsumerHomeKey);
      window.removeEventListener('gamepadconnected', onPadChange);
      window.removeEventListener('gamepaddisconnected', onPadChange);
    };
  }, [enabled]);

  return { detectedGameSirName };
}

interface UseConsoleInputOptions {
  enabled: boolean;
  promptStylePreference?: ConsoleModePreferences['buttonPromptStyle'];
  exitShortcut?: ConsoleModePreferences['exitShortcut'];
  onAction: (action: ConsoleAction, source: 'gamepad' | 'keyboard') => void;
  onControllerStatusChange?: (connected: boolean, controllerName?: string) => void;
}

export interface ConsoleInputState {
  connectedControllerName: string | null;
  hardwareProfile: ControllerHardwareProfile | null;
  promptProfile: ControllerPromptProfile;
  lastInputSource: 'gamepad' | 'keyboard' | 'mouse';
}

export function useConsoleInput({
  enabled,
  promptStylePreference = 'auto',
  exitShortcut = 'Escape',
  onAction,
  onControllerStatusChange,
}: UseConsoleInputOptions): ConsoleInputState {
  const [connectedControllerName, setConnectedControllerName] = useState<string | null>(null);
  const [hardwareProfile, setHardwareProfile] = useState<ControllerHardwareProfile | null>(null);
  const [lastInputSource, setLastInputSource] = useState<'gamepad' | 'keyboard' | 'mouse'>(
    'keyboard'
  );
  const nativeDescRef = useRef<NativeControllerDescriptor[]>([]);

  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const onStatusRef = useRef(onControllerStatusChange);
  onStatusRef.current = onControllerStatusChange;

  const markInputSource = (src: 'gamepad' | 'keyboard') => {
    setLastInputSource((prev) => (prev === src ? prev : src));
  };

  // Scan ALL attached gamepads (including native WinRT descriptors so GameSir on slot IG_01 is recognized immediately)
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    let cancelled = false;

    const refreshConnectedPad = async (notifyChange: boolean, disconnectedName?: string) => {
      const nativeList = await getConnectedNativeControllers();
      if (cancelled) return;
      nativeDescRef.current = nativeList;

      const pads =
        typeof navigator.getGamepads === 'function' ? Array.from(navigator.getGamepads() || []) : [];
      const primaryPad = selectPrimaryDisplayPad(pads);
      const nativePhysical = nativeList.find((d) => !d.isSyntheticOrVirtual);

      if (primaryPad) {
        const formatted = formatControllerDisplayName(primaryPad.id, nativeList);
        setConnectedControllerName((prev) => {
          if (notifyChange && prev !== formatted) {
            onStatusRef.current?.(true, formatted);
          }
          return formatted;
        });
        setHardwareProfile(detectControllerProfile(primaryPad.id));
      } else if (nativePhysical) {
        const formatted = formatControllerDisplayName(nativePhysical.displayName, nativeList);
        setConnectedControllerName((prev) => {
          if (notifyChange && prev !== formatted) {
            onStatusRef.current?.(true, formatted);
          }
          return formatted;
        });
        setHardwareProfile(
          nativePhysical.isGamesir || nativePhysical.vendorId === 0x045e
            ? 'xbox'
            : detectControllerProfile(nativePhysical.displayName)
        );
      } else {
        setConnectedControllerName((prev) => {
          if (notifyChange && prev !== null) {
            onStatusRef.current?.(false, disconnectedName || prev);
          }
          return null;
        });
        setHardwareProfile(null);
      }
    };

    void refreshConnectedPad(false);

    const onConnected = (e: GamepadEvent) => {
      const formatted = formatControllerDisplayName(e.gamepad.id, nativeDescRef.current);
      setConnectedControllerName(formatted);
      setHardwareProfile(detectControllerProfile(e.gamepad.id));
      markInputSource('gamepad');
      onStatusRef.current?.(true, formatted);
      void refreshConnectedPad(false);
    };

    const onDisconnected = (e: GamepadEvent) => {
      void refreshConnectedPad(true, e.gamepad.id);
    };

    window.addEventListener('gamepadconnected', onConnected);
    window.addEventListener('gamepaddisconnected', onDisconnected);

    return () => {
      cancelled = true;
      window.removeEventListener('gamepadconnected', onConnected);
      window.removeEventListener('gamepaddisconnected', onDisconnected);
    };
  }, [enabled]);

  // Multi-slot Gamepad polling loop across ALL connected pads (0..3) so virtual Slot-0 buses never block Slot-1 GameSir!
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    let rafId: number | null = null;
    const prevButtons = new Map<string, boolean>();
    let heldDirection: 'left' | 'right' | 'up' | 'down' | null = null;
    let nextDirectionFireTime = 0;

    const poll = (now: number) => {
      if (
        document.visibilityState === 'visible' &&
        (typeof document.hasFocus !== 'function' || document.hasFocus()) &&
        typeof navigator.getGamepads === 'function'
      ) {
        const pads = Array.from(navigator.getGamepads() || []).filter((p): p is Gamepad =>
          Boolean(p && p.connected)
        );

        if (pads.length > 0) {
          let activeDir: 'left' | 'right' | 'up' | 'down' | null = null;

          // Aggregate directional & button inputs across ALL connected gamepads (0..3)
          for (const pad of pads) {
            const isPressed = (idx: number): boolean => {
              const b = pad.buttons[idx];
              return Boolean(b && (b.pressed || b.value > 0.6));
            };

            const axisX = pad.axes[0] || 0;
            const axisY = pad.axes[1] || 0;

            if (!activeDir) {
              if (isPressed(14) || axisX < -ANALOG_DEADZONE) activeDir = 'left';
              else if (isPressed(15) || axisX > ANALOG_DEADZONE) activeDir = 'right';
              else if (isPressed(12) || axisY < -ANALOG_DEADZONE) activeDir = 'up';
              else if (isPressed(13) || axisY > ANALOG_DEADZONE) activeDir = 'down';
            }

            // Standard gameplay/UI buttons (Note: button 16 HOME is handled exclusively by useGlobalControllerHomeToggle!)
            const buttonMap: Array<[number, ConsoleAction]> = [
              [0, 'confirm'],
              [1, 'back'],
              [2, 'secondary'],
              [3, 'search'],
              [4, 'tab_prev'],
              [5, 'tab_next'],
              [8, 'control_center'],
              [9, 'options'],
            ];

            for (const [btnIdx, action] of buttonMap) {
              const key = `${pad.index}:${btnIdx}`;
              const down = isPressed(btnIdx);
              const wasDown = prevButtons.get(key) || false;
              if (down && !wasDown) {
                const formatted = formatControllerDisplayName(pad.id, nativeDescRef.current);
                setConnectedControllerName((prev) => (prev === formatted ? prev : formatted));
                setHardwareProfile(detectControllerProfile(pad.id));
                markInputSource('gamepad');
                onActionRef.current(action, 'gamepad');
              }
              prevButtons.set(key, down);
            }
          }

          if (activeDir) {
            if (heldDirection !== activeDir) {
              heldDirection = activeDir;
              nextDirectionFireTime = now + INITIAL_REPEAT_DELAY_MS;
              markInputSource('gamepad');
              onActionRef.current(activeDir, 'gamepad');
            } else if (now >= nextDirectionFireTime) {
              nextDirectionFireTime = now + REPEAT_CADENCE_MS;
              markInputSource('gamepad');
              onActionRef.current(activeDir, 'gamepad');
            }
          } else {
            heldDirection = null;
          }
        }
      }

      rafId = window.requestAnimationFrame(poll);
    };

    rafId = window.requestAnimationFrame(poll);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [enabled]);

  // Keyboard navigation with deterministic console key-hold cadence (0ms initial -> 220ms hold -> 78ms glide)
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    let heldDirKey: string | null = null;
    let holdDelayTimer: number | null = null;
    let holdIntervalTimer: number | null = null;

    const clearKeyHold = () => {
      heldDirKey = null;
      if (holdDelayTimer !== null) {
        window.clearTimeout(holdDelayTimer);
        holdDelayTimer = null;
      }
      if (holdIntervalTimer !== null) {
        window.clearInterval(holdIntervalTimer);
        holdIntervalTimer = null;
      }
    };

    const startDirectionalHold = (
      key: string,
      dirAction: 'left' | 'right' | 'up' | 'down'
    ) => {
      clearKeyHold();
      heldDirKey = key;
      markInputSource('keyboard');
      onActionRef.current(dirAction, 'keyboard');

      holdDelayTimer = window.setTimeout(() => {
        holdDelayTimer = null;
        if (heldDirKey !== key) return;
        onActionRef.current(dirAction, 'keyboard');
        holdIntervalTimer = window.setInterval(() => {
          if (heldDirKey !== key || isTextInputElement(document.activeElement)) {
            clearKeyHold();
            return;
          }
          onActionRef.current(dirAction, 'keyboard');
        }, REPEAT_CADENCE_MS);
      }, INITIAL_REPEAT_DELAY_MS);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.altKey) return;

      if (
        exitShortcut === 'Ctrl+Shift+P' &&
        e.ctrlKey &&
        e.shiftKey &&
        e.key.toLowerCase() === 'p'
      ) {
        e.preventDefault();
        clearKeyHold();
        markInputSource('keyboard');
        onActionRef.current('back', 'keyboard');
        return;
      }

      if (e.ctrlKey) return;

      const typingInField = isTextInputElement(document.activeElement);

      if (typingInField) {
        clearKeyHold();
        if (e.key === 'Escape') {
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur?.();
          markInputSource('keyboard');
          onActionRef.current('back', 'keyboard');
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur?.();
          markInputSource('keyboard');
          onActionRef.current('down', 'keyboard');
        }
        return;
      }

      if (
        e.repeat &&
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown') &&
        heldDirKey === e.key
      ) {
        e.preventDefault();
        return;
      }

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          startDirectionalHold('ArrowLeft', 'left');
          break;
        case 'ArrowRight':
          e.preventDefault();
          startDirectionalHold('ArrowRight', 'right');
          break;
        case 'ArrowUp':
          e.preventDefault();
          startDirectionalHold('ArrowUp', 'up');
          break;
        case 'ArrowDown':
          e.preventDefault();
          startDirectionalHold('ArrowDown', 'down');
          break;
        case 'Enter':
        case ' ':
          if (e.repeat) {
            e.preventDefault();
            return;
          }
          e.preventDefault();
          clearKeyHold();
          markInputSource('keyboard');
          onActionRef.current('confirm', 'keyboard');
          break;
        case 'Escape':
          if (e.repeat) {
            e.preventDefault();
            return;
          }
          e.preventDefault();
          clearKeyHold();
          markInputSource('keyboard');
          onActionRef.current('back', 'keyboard');
          break;
        case 'Backspace':
          if (exitShortcut === 'Backspace' && !e.repeat) {
            e.preventDefault();
            clearKeyHold();
            markInputSource('keyboard');
            onActionRef.current('back', 'keyboard');
          }
          break;
        case 'Tab':
        case 'c':
        case 'C':
          if (e.repeat) {
            e.preventDefault();
            return;
          }
          e.preventDefault();
          clearKeyHold();
          markInputSource('keyboard');
          onActionRef.current('control_center', 'keyboard');
          break;
        case 'o':
        case 'O':
        case 'ContextMenu':
          if (e.repeat) return;
          e.preventDefault();
          clearKeyHold();
          markInputSource('keyboard');
          onActionRef.current('options', 'keyboard');
          break;
        case 'f':
        case 'F':
          if (e.repeat) return;
          e.preventDefault();
          clearKeyHold();
          markInputSource('keyboard');
          onActionRef.current('secondary', 'keyboard');
          break;
        case '/':
        case 's':
        case 'S':
          if (e.repeat) return;
          e.preventDefault();
          clearKeyHold();
          markInputSource('keyboard');
          onActionRef.current('search', 'keyboard');
          break;
        case 'q':
        case 'Q':
        case '[':
          if (e.repeat) return;
          e.preventDefault();
          clearKeyHold();
          markInputSource('keyboard');
          onActionRef.current('tab_prev', 'keyboard');
          break;
        case 'e':
        case 'E':
        case ']':
          if (e.repeat) return;
          e.preventDefault();
          clearKeyHold();
          markInputSource('keyboard');
          onActionRef.current('tab_next', 'keyboard');
          break;
        default:
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === heldDirKey) {
        clearKeyHold();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearKeyHold);

    return () => {
      clearKeyHold();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearKeyHold);
    };
  }, [enabled, exitShortcut]);

  return {
    connectedControllerName,
    hardwareProfile,
    promptProfile: resolvePromptProfile(hardwareProfile, promptStylePreference),
    lastInputSource,
  };
}
