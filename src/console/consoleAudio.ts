import { ConsoleModePreferences } from '../types/models';

/**
 * Centralized semantic sound event vocabulary for PlayStation Mode.
 * Every console UI interaction maps to exactly one purposeful event.
 */
export type SoundEventId =
  | 'NAVIGATE'
  | 'TAB_SWITCH'
  | 'CONFIRM'
  | 'BACK'
  | 'CONTROL_CENTER_OPEN'
  | 'CONTROL_CENTER_CLOSE'
  | 'MENU_OPEN'
  | 'MENU_CLOSE'
  | 'ACTION_SUCCESS'
  | 'ACTION_ERROR'
  | 'NOTIFICATION'
  | 'KEY_INPUT'
  | 'MODE_ENTER'
  | 'MODE_EXIT';

/** Legacy alias compatibility */
export type ConsoleSoundId =
  | SoundEventId
  | 'nav_step'
  | 'confirm'
  | 'back'
  | 'tab_switch'
  | 'overlay_open'
  | 'overlay_close'
  | 'options_open'
  | 'mode_enter'
  | 'mode_exit';

export interface AudioSettings {
  uiSoundsEnabled: boolean;
  uiVolume: number; // 0..100 (default 60)
  navigationBalance: number; // 0..100 (default 55)
  ambientEnabled: boolean;
  ambientVolume: number; // 0..100 (default 45)
}

export const DEFAULT_CONSOLE_AUDIO_PREFERENCES: Pick<
  Required<ConsoleModePreferences>,
  | 'soundEffectsEnabled'
  | 'soundVolume'
  | 'navigationSoundVolume'
  | 'ambientAudioEnabled'
  | 'ambientSoundVolume'
> = {
  soundEffectsEnabled: true,
  soundVolume: 60,
  navigationSoundVolume: 55,
  ambientAudioEnabled: true,
  ambientSoundVolume: 45,
};

export interface SoundEventMetadata {
  id: SoundEventId;
  category: 'navigation' | 'confirmation' | 'overlay' | 'notification' | 'typing' | 'transition';
  baseRelativeGain: number;
  minRetriggerMs: number;
  voiceGroup: 'nav' | 'ui_action' | 'overlay' | 'notification' | 'typing' | 'mode';
  description: string;
}

/**
 * SoundEventRegistry: Documents and governs gain hierarchy, voice-stealing group,
 * and minimum retrigger intervals calibrated to PS5 UX acoustic proportions:
 * - Navigation sits ~9.5 dB below Confirmation in a warm ~356 Hz register.
 * - Typing sits ~14 dB below Confirmation so continuous text input stays whisper-quiet.
 * - Notifications and Mode transitions occupy independent non-colliding voice groups.
 */
export const SOUND_EVENT_REGISTRY: Record<SoundEventId, SoundEventMetadata> = {
  NAVIGATE: {
    id: 'NAVIGATE',
    category: 'navigation',
    baseRelativeGain: 0.145, // ~ -9.5 dB below CONFIRM (0.43)
    minRetriggerMs: 34,
    voiceGroup: 'nav',
    description: 'Short, warm ~356 Hz damped glass focus tick when selected item changes',
  },
  TAB_SWITCH: {
    id: 'TAB_SWITCH',
    category: 'navigation',
    baseRelativeGain: 0.19,
    minRetriggerMs: 40,
    voiceGroup: 'nav',
    description: 'Light lateral crystalline glide when switching top console tabs or filters',
  },
  KEY_INPUT: {
    id: 'KEY_INPUT',
    category: 'typing',
    baseRelativeGain: 0.085, // ~ -14 dB below CONFIRM
    minRetriggerMs: 42,
    voiceGroup: 'typing',
    description: 'Ultra-quiet micro-tick during PlayStation Mode search text input',
  },
  CONFIRM: {
    id: 'CONFIRM',
    category: 'confirmation',
    baseRelativeGain: 0.42,
    minRetriggerMs: 45,
    voiceGroup: 'ui_action',
    description: 'Distinct ~445->668 Hz harmonic bloom when confirming a game or control',
  },
  BACK: {
    id: 'BACK',
    category: 'confirmation',
    baseRelativeGain: 0.28,
    minRetriggerMs: 45,
    voiceGroup: 'ui_action',
    description: 'Warm descending ~466->349 Hz release when stepping back',
  },
  CONTROL_CENTER_OPEN: {
    id: 'CONTROL_CENTER_OPEN',
    category: 'overlay',
    baseRelativeGain: 0.34,
    minRetriggerMs: 60,
    voiceGroup: 'overlay',
    description: 'Lightweight ascending frosted-glass air swell when revealing Control Center',
  },
  CONTROL_CENTER_CLOSE: {
    id: 'CONTROL_CENTER_CLOSE',
    category: 'overlay',
    baseRelativeGain: 0.27,
    minRetriggerMs: 60,
    voiceGroup: 'overlay',
    description: 'Matching descending air settle when dismissing Control Center',
  },
  MENU_OPEN: {
    id: 'MENU_OPEN',
    category: 'overlay',
    baseRelativeGain: 0.3,
    minRetriggerMs: 50,
    voiceGroup: 'overlay',
    description: 'Subtle translucent panel-reveal tone for Game Options, Search, and Settings',
  },
  MENU_CLOSE: {
    id: 'MENU_CLOSE',
    category: 'overlay',
    baseRelativeGain: 0.25,
    minRetriggerMs: 50,
    voiceGroup: 'overlay',
    description: 'Related gentle dismissal tone when closing menus and overlays',
  },
  ACTION_SUCCESS: {
    id: 'ACTION_SUCCESS',
    category: 'confirmation',
    baseRelativeGain: 0.4,
    minRetriggerMs: 55,
    voiceGroup: 'ui_action',
    description: 'Luminous major-9th confirmation after favorite, collection, or launch succeeds',
  },
  ACTION_ERROR: {
    id: 'ACTION_ERROR',
    category: 'confirmation',
    baseRelativeGain: 0.26,
    minRetriggerMs: 80,
    voiceGroup: 'ui_action',
    description: 'Restrained muted low-mid double pulse when an operation cannot complete',
  },
  NOTIFICATION: {
    id: 'NOTIFICATION',
    category: 'notification',
    baseRelativeGain: 0.33,
    minRetriggerMs: 320,
    voiceGroup: 'notification',
    description: 'Two-stage crystalline bell chime synchronized with genuine console notifications',
  },
  MODE_ENTER: {
    id: 'MODE_ENTER',
    category: 'transition',
    baseRelativeGain: 0.42,
    minRetriggerMs: 250,
    voiceGroup: 'mode',
    description: 'Restrained warm suspended console transition swell on PlayStation Mode entry',
  },
  MODE_EXIT: {
    id: 'MODE_EXIT',
    category: 'transition',
    baseRelativeGain: 0.32,
    minRetriggerMs: 250,
    voiceGroup: 'mode',
    description: 'Matching calm descending resolution when returning to Desktop Mode',
  },
};

const ALL_EVENT_IDS = Object.keys(SOUND_EVENT_REGISTRY) as SoundEventId[];
const SAMPLE_RATE = 44100;

export function normalizeSoundEventId(id: ConsoleSoundId): SoundEventId {
  switch (id) {
    case 'nav_step':
      return 'NAVIGATE';
    case 'tab_switch':
      return 'TAB_SWITCH';
    case 'confirm':
      return 'CONFIRM';
    case 'back':
      return 'BACK';
    case 'overlay_open':
      return 'CONTROL_CENTER_OPEN';
    case 'overlay_close':
      return 'CONTROL_CENTER_CLOSE';
    case 'options_open':
      return 'MENU_OPEN';
    case 'mode_enter':
      return 'MODE_ENTER';
    case 'mode_exit':
      return 'MODE_EXIT';
    default:
      return id;
  }
}

function clampPercent(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function resolveAudioConfigFromPrefs(
  prefs?: Partial<ConsoleModePreferences> | null
): AudioSettings {
  return {
    uiSoundsEnabled: prefs?.soundEffectsEnabled !== false,
    uiVolume: clampPercent(prefs?.soundVolume, DEFAULT_CONSOLE_AUDIO_PREFERENCES.soundVolume),
    navigationBalance: clampPercent(
      prefs?.navigationSoundVolume,
      DEFAULT_CONSOLE_AUDIO_PREFERENCES.navigationSoundVolume
    ),
    ambientEnabled: prefs?.ambientAudioEnabled !== false,
    ambientVolume: clampPercent(
      prefs?.ambientSoundVolume,
      DEFAULT_CONSOLE_AUDIO_PREFERENCES.ambientSoundVolume
    ),
  };
}

/**
 * Computes effective linear gain (0.0 .. 1.0) for any UI sound event.
 */
export function computeEffectiveSoundGain(
  rawId: ConsoleSoundId,
  settings: AudioSettings | { enabled: boolean; masterVolume: number; navigationVolume: number }
): number {
  const eventId = normalizeSoundEventId(rawId);
  const uiEnabled =
    'uiSoundsEnabled' in settings ? settings.uiSoundsEnabled : settings.enabled;
  const masterVol =
    'uiVolume' in settings ? settings.uiVolume : settings.masterVolume;
  const navBal =
    'navigationBalance' in settings ? settings.navigationBalance : settings.navigationVolume;

  if (!uiEnabled || masterVol <= 0) return 0;

  const meta = SOUND_EVENT_REGISTRY[eventId];
  const masterCurve = Math.pow(clampPercent(masterVol, 60) / 100, 1.45);

  if (eventId === 'NAVIGATE' || eventId === 'TAB_SWITCH' || eventId === 'KEY_INPUT') {
    if (navBal <= 0) return 0;
    const navCurve = Math.pow(clampPercent(navBal, 55) / 100, 1.25);
    // Normalize around default 55% balance (= ~1.0x reference ratio) so default keeps PS5 -9.5dB ratio
    const normalizedNavScale = navCurve / Math.pow(0.55, 1.25);
    return Number(
      Math.min(0.95, masterCurve * meta.baseRelativeGain * normalizedNavScale).toFixed(5)
    );
  }

  return Number(Math.min(0.95, masterCurve * meta.baseRelativeGain).toFixed(5));
}

/**
 * Computes effective linear gain (0.0 .. 0.055) for the continuous PlayStation Mode ambient bed.
 * Kept ~18-22 dB below UI confirmations so ambience never masks navigation or dominates the room.
 */
export function computeEffectiveAmbientGain(settings: AudioSettings): number {
  if (!settings.ambientEnabled || settings.ambientVolume <= 0) return 0;
  const norm = clampPercent(settings.ambientVolume, 45) / 100;
  return Number((Math.pow(norm, 1.4) * 0.048).toFixed(5));
}

/**
 * Deterministic PRNG for whisper-soft band-limited air breath in panel transitions (zero harsh white noise).
 */
function createDeterministicFilteredAir(length: number, cutoffAlpha: number, seed = 1337): Float32Array {
  const out = new Float32Array(length);
  let state = seed >>> 0;
  let lp1 = 0;
  let lp2 = 0;
  for (let i = 0; i < length; i++) {
    state = (1664525 * state + 1013904223) >>> 0;
    const white = (state / 0xffffffff) * 2 - 1;
    lp1 += cutoffAlpha * (white - lp1);
    lp2 += cutoffAlpha * (lp1 - lp2);
    out[i] = lp2;
  }
  return out;
}

function raisedCosineAttack(sampleIdx: number, attackSamples: number): number {
  if (sampleIdx >= attackSamples) return 1;
  return 0.5 * (1 - Math.cos((Math.PI * sampleIdx) / attackSamples));
}

function tailFade(sampleIdx: number, totalSamples: number, fadeSamples: number): number {
  const rem = totalSamples - 1 - sampleIdx;
  return rem < fadeSamples ? rem / fadeSamples : 1;
}

/**
 * SoundAssetRegistry: Synthesizes 100% original PS5-inspired UI sound buffers once at startup.
 * Grounded in warm D-Lydian / F#m7add11 / Fmaj9 console intervals (356 Hz focus tick, 668 Hz confirm,
 * 534->890 Hz crystalline notification, soft low-passed air transitions).
 */
class SoundAssetRegistry {
  private rawPcm = new Map<SoundEventId, Float32Array>();
  private decodedBuffers = new Map<SoundEventId, AudioBuffer>();
  private boundContext: AudioContext | null = null;

  constructor() {
    for (const id of ALL_EVENT_IDS) {
      this.rawPcm.set(id, this.synthesizeEventWaveform(id));
    }
  }

  public getPcmLength(id: SoundEventId): number {
    return this.rawPcm.get(id)?.length ?? 0;
  }

  public getAudioBuffer(ctx: AudioContext, id: SoundEventId): AudioBuffer | null {
    if (this.boundContext !== ctx) {
      this.decodedBuffers.clear();
      this.boundContext = ctx;
    }
    const existing = this.decodedBuffers.get(id);
    if (existing) return existing;

    const pcm = this.rawPcm.get(id);
    if (!pcm) return null;

    try {
      const buf = ctx.createBuffer(1, pcm.length, SAMPLE_RATE);
      buf.copyToChannel(new Float32Array(pcm), 0);
      this.decodedBuffers.set(id, buf);
      return buf;
    } catch {
      return null;
    }
  }

  public clearContextBuffers(): void {
    this.decodedBuffers.clear();
    this.boundContext = null;
  }

  private synthesizeEventWaveform(id: SoundEventId): Float32Array {
    switch (id) {
      case 'NAVIGATE': {
        // 34ms warm-crystalline PS5-inspired focus tick:
        // Fundamental ~356 Hz warm body + damped 1068 Hz (3x) & 1780 Hz (5x) fast-decaying glass transient
        const len = Math.floor(SAMPLE_RATE * 0.034);
        const buf = new Float32Array(len);
        const air = createDeterministicFilteredAir(len, 0.14, 101);
        let p1 = 0;
        let p2 = 0;
        let p3 = 0;
        for (let i = 0; i < len; i++) {
          const t = i / SAMPLE_RATE;
          const att = raisedCosineAttack(i, 95); // ~2.1ms click-free rounded attack
          const bodyEnv = Math.exp(-t * 105);
          const glassEnv = Math.exp(-t * 240);
          const f = 352 + 16 * Math.exp(-t * 160);
          p1 += (2 * Math.PI * f) / SAMPLE_RATE;
          p2 += (2 * Math.PI * f * 2.99) / SAMPLE_RATE;
          p3 += (2 * Math.PI * f * 4.98) / SAMPLE_RATE;
          const sample =
            Math.sin(p1) * bodyEnv * 0.78 +
            Math.sin(p2) * glassEnv * 0.16 +
            Math.sin(p3) * glassEnv * 0.05 +
            air[i] * glassEnv * 0.08;
          buf[i] = sample * att * tailFade(i, len, 180);
        }
        return buf;
      }

      case 'TAB_SWITCH': {
        // 50ms airy lateral tab glide: 445 Hz -> 534 Hz soft fifth brush
        const len = Math.floor(SAMPLE_RATE * 0.05);
        const buf = new Float32Array(len);
        const air = createDeterministicFilteredAir(len, 0.12, 202);
        let p1 = 0;
        let p2 = 0;
        for (let i = 0; i < len; i++) {
          const t = i / SAMPLE_RATE;
          const att = raisedCosineAttack(i, 140);
          const env = Math.exp(-t * 72);
          const f = 445 + 89 * Math.min(1, t / 0.035);
          p1 += (2 * Math.PI * f) / SAMPLE_RATE;
          p2 += (2 * Math.PI * f * 2) / SAMPLE_RATE;
          buf[i] =
            (Math.sin(p1) * 0.78 + Math.sin(p2) * 0.16 * Math.exp(-t * 120) + air[i] * 0.1) *
            att *
            env *
            tailFade(i, len, 220);
        }
        return buf;
      }

      case 'KEY_INPUT': {
        // 23ms whisper-quiet on-screen search key micro-tick (~460 Hz + soft 1380 Hz tap)
        const len = Math.floor(SAMPLE_RATE * 0.023);
        const buf = new Float32Array(len);
        for (let i = 0; i < len; i++) {
          const t = i / SAMPLE_RATE;
          const att = raisedCosineAttack(i, 70);
          const env = Math.exp(-t * 165);
          const s =
            Math.sin(2 * Math.PI * 462 * t) * 0.76 +
            Math.sin(2 * Math.PI * 1386 * t) * 0.24 * Math.exp(-t * 280);
          buf[i] = s * att * env * tailFade(i, len, 120);
        }
        return buf;
      }

      case 'CONFIRM': {
        // 135ms signature console confirmation:
        // Warm 445 Hz anchor + luminous 668 Hz fifth bloom at +14ms + delicate 1336 Hz crystalline shimmer
        const len = Math.floor(SAMPLE_RATE * 0.135);
        const buf = new Float32Array(len);
        const air = createDeterministicFilteredAir(len, 0.1, 303);
        const secondStart = Math.floor(SAMPLE_RATE * 0.014);
        for (let i = 0; i < len; i++) {
          const t = i / SAMPLE_RATE;
          const att1 = raisedCosineAttack(i, 150);
          let sum =
            Math.sin(2 * Math.PI * 445 * t) * att1 * Math.exp(-t * 32) * 0.44 +
            air[i] * att1 * Math.exp(-t * 55) * 0.09;
          if (i >= secondStart) {
            const k = i - secondStart;
            const tk = k / SAMPLE_RATE;
            const att2 = raisedCosineAttack(k, 160);
            sum +=
              (Math.sin(2 * Math.PI * 667.5 * tk) * 0.76 +
                Math.sin(2 * Math.PI * 1335 * tk) * 0.24 * Math.exp(-tk * 52)) *
              att2 *
              Math.exp(-tk * 24) *
              0.62;
          }
          buf[i] = Math.max(-0.96, Math.min(0.96, sum * tailFade(i, len, 400)));
        }
        return buf;
      }

      case 'BACK': {
        // 98ms warm downward release: 466 Hz -> 356 Hz soft interval
        const len = Math.floor(SAMPLE_RATE * 0.098);
        const buf = new Float32Array(len);
        const secondStart = Math.floor(SAMPLE_RATE * 0.016);
        for (let i = 0; i < len; i++) {
          const t = i / SAMPLE_RATE;
          const att1 = raisedCosineAttack(i, 150);
          let sum = Math.sin(2 * Math.PI * 466.16 * t) * att1 * Math.exp(-t * 42) * 0.48;
          if (i >= secondStart) {
            const k = i - secondStart;
            const tk = k / SAMPLE_RATE;
            const att2 = raisedCosineAttack(k, 170);
            sum += Math.sin(2 * Math.PI * 356 * tk) * att2 * Math.exp(-tk * 34) * 0.56;
          }
          buf[i] = Math.max(-0.95, Math.min(0.95, sum * tailFade(i, len, 350)));
        }
        return buf;
      }

      case 'CONTROL_CENTER_OPEN': {
        // 160ms lightweight frosted-glass layer reveal (356 Hz -> 534 Hz -> 801 Hz + soft air whoosh)
        const len = Math.floor(SAMPLE_RATE * 0.16);
        const buf = new Float32Array(len);
        const air = createDeterministicFilteredAir(len, 0.085, 404);
        const partials = [
          { f: 356, delay: 0.0, w: 0.36, d: 24 },
          { f: 534, delay: 0.02, w: 0.34, d: 22 },
          { f: 801, delay: 0.04, w: 0.24, d: 28 },
        ];
        for (let i = 0; i < len; i++) {
          const t = i / SAMPLE_RATE;
          const airEnv = Math.sin(Math.PI * Math.min(1, t / 0.12)) * Math.exp(-t * 14);
          let sum = air[i] * airEnv * 0.16;
          for (const p of partials) {
            const s0 = Math.floor(p.delay * SAMPLE_RATE);
            if (i >= s0) {
              const k = i - s0;
              const tk = k / SAMPLE_RATE;
              sum +=
                Math.sin(2 * Math.PI * p.f * tk) *
                raisedCosineAttack(k, 220) *
                Math.exp(-tk * p.d) *
                p.w;
            }
          }
          buf[i] = Math.max(-0.95, Math.min(0.95, sum * tailFade(i, len, 480)));
        }
        return buf;
      }

      case 'CONTROL_CENTER_CLOSE': {
        // 125ms matching downward frosted-glass dismissal (668 Hz -> 445 Hz -> 356 Hz)
        const len = Math.floor(SAMPLE_RATE * 0.125);
        const buf = new Float32Array(len);
        const air = createDeterministicFilteredAir(len, 0.075, 505);
        const partials = [
          { f: 667.5, delay: 0.0, w: 0.28, d: 32 },
          { f: 445, delay: 0.018, w: 0.36, d: 28 },
          { f: 356, delay: 0.036, w: 0.34, d: 26 },
        ];
        for (let i = 0; i < len; i++) {
          const t = i / SAMPLE_RATE;
          let sum = air[i] * raisedCosineAttack(i, 180) * Math.exp(-t * 24) * 0.12;
          for (const p of partials) {
            const s0 = Math.floor(p.delay * SAMPLE_RATE);
            if (i >= s0) {
              const k = i - s0;
              const tk = k / SAMPLE_RATE;
              sum +=
                Math.sin(2 * Math.PI * p.f * tk) *
                raisedCosineAttack(k, 190) *
                Math.exp(-tk * p.d) *
                p.w;
            }
          }
          buf[i] = Math.max(-0.95, Math.min(0.95, sum * tailFade(i, len, 420)));
        }
        return buf;
      }

      case 'MENU_OPEN': {
        // 110ms subtle panel reveal for Game Options, Search, and Settings (400.5 Hz -> 600.75 Hz)
        const len = Math.floor(SAMPLE_RATE * 0.11);
        const buf = new Float32Array(len);
        const air = createDeterministicFilteredAir(len, 0.09, 606);
        const s1 = Math.floor(SAMPLE_RATE * 0.018);
        for (let i = 0; i < len; i++) {
          const t = i / SAMPLE_RATE;
          let sum =
            Math.sin(2 * Math.PI * 400.5 * t) *
              raisedCosineAttack(i, 160) *
              Math.exp(-t * 36) *
              0.44 +
            air[i] * raisedCosineAttack(i, 140) * Math.exp(-t * 35) * 0.1;
          if (i >= s1) {
            const k = i - s1;
            const tk = k / SAMPLE_RATE;
            sum +=
              (Math.sin(2 * Math.PI * 600.75 * tk) * 0.82 +
                Math.sin(2 * Math.PI * 1201.5 * tk) * 0.18 * Math.exp(-tk * 55)) *
              raisedCosineAttack(k, 160) *
              Math.exp(-tk * 30) *
              0.52;
          }
          buf[i] = Math.max(-0.95, Math.min(0.95, sum * tailFade(i, len, 360)));
        }
        return buf;
      }

      case 'MENU_CLOSE': {
        // 95ms related subtle panel close (534 Hz -> 356 Hz)
        const len = Math.floor(SAMPLE_RATE * 0.095);
        const buf = new Float32Array(len);
        const s1 = Math.floor(SAMPLE_RATE * 0.017);
        for (let i = 0; i < len; i++) {
          const t = i / SAMPLE_RATE;
          let sum =
            Math.sin(2 * Math.PI * 534 * t) * raisedCosineAttack(i, 150) * Math.exp(-t * 42) * 0.42;
          if (i >= s1) {
            const k = i - s1;
            const tk = k / SAMPLE_RATE;
            sum +=
              Math.sin(2 * Math.PI * 356 * tk) *
              raisedCosineAttack(k, 160) *
              Math.exp(-tk * 34) *
              0.52;
          }
          buf[i] = Math.max(-0.95, Math.min(0.95, sum * tailFade(i, len, 320)));
        }
        return buf;
      }

      case 'ACTION_SUCCESS': {
        // 155ms warm completed-action resolution (445 Hz -> 668 Hz -> 890 Hz major add9 glow)
        const len = Math.floor(SAMPLE_RATE * 0.155);
        const buf = new Float32Array(len);
        const notes = [
          { f: 445, delay: 0.0, w: 0.36, d: 28 },
          { f: 667.5, delay: 0.016, w: 0.38, d: 24 },
          { f: 890, delay: 0.032, w: 0.28, d: 22 },
        ];
        for (let i = 0; i < len; i++) {
          let sum = 0;
          for (const n of notes) {
            const s0 = Math.floor(n.delay * SAMPLE_RATE);
            if (i >= s0) {
              const k = i - s0;
              const tk = k / SAMPLE_RATE;
              sum +=
                Math.sin(2 * Math.PI * n.f * tk) *
                raisedCosineAttack(k, 170) *
                Math.exp(-tk * n.d) *
                n.w;
            }
          }
          buf[i] = Math.max(-0.95, Math.min(0.95, sum * tailFade(i, len, 460)));
        }
        return buf;
      }

      case 'ACTION_ERROR': {
        // 135ms restrained low-mid muted double pulse (267 Hz -> 222 Hz, never harsh or buzzer-like)
        const len = Math.floor(SAMPLE_RATE * 0.135);
        const buf = new Float32Array(len);
        const s1 = Math.floor(SAMPLE_RATE * 0.052);
        for (let i = 0; i < len; i++) {
          const t = i / SAMPLE_RATE;
          let sum =
            Math.sin(2 * Math.PI * 267 * t) * raisedCosineAttack(i, 160) * Math.exp(-t * 48) * 0.52;
          if (i >= s1) {
            const k = i - s1;
            const tk = k / SAMPLE_RATE;
            sum +=
              Math.sin(2 * Math.PI * 222.5 * tk) *
              raisedCosineAttack(k, 160) *
              Math.exp(-tk * 38) *
              0.56;
          }
          buf[i] = Math.max(-0.95, Math.min(0.95, sum * tailFade(i, len, 380)));
        }
        return buf;
      }

      case 'NOTIFICATION': {
        // 290ms crystalline two-stage toast chime inspired by the 00:29 notification moment:
        // Stage 1 (0ms): Warm 534 Hz + delicate 1068 Hz glass bell
        // Stage 2 (68ms): Airy 890 Hz + 1780 Hz soft harmonic bloom with calm decay
        const len = Math.floor(SAMPLE_RATE * 0.29);
        const buf = new Float32Array(len);
        const s2 = Math.floor(SAMPLE_RATE * 0.068);
        for (let i = 0; i < len; i++) {
          const t = i / SAMPLE_RATE;
          const att1 = raisedCosineAttack(i, 200);
          let sum =
            (Math.sin(2 * Math.PI * 534 * t) * 0.78 +
              Math.sin(2 * Math.PI * 1068 * t) * 0.22 * Math.exp(-t * 28)) *
            att1 *
            Math.exp(-t * 16) *
            0.44;
          if (i >= s2) {
            const k = i - s2;
            const tk = k / SAMPLE_RATE;
            const att2 = raisedCosineAttack(k, 220);
            sum +=
              (Math.sin(2 * Math.PI * 890 * tk) * 0.76 +
                Math.sin(2 * Math.PI * 1780 * tk) * 0.24 * Math.exp(-tk * 30)) *
              att2 *
              Math.exp(-tk * 13) *
              0.52;
          }
          buf[i] = Math.max(-0.95, Math.min(0.95, sum * tailFade(i, len, 750)));
        }
        return buf;
      }

      case 'MODE_ENTER': {
        // 250ms restrained warm suspended console awakening (178 Hz + 267 Hz + 400.5 Hz + 534 Hz)
        const len = Math.floor(SAMPLE_RATE * 0.25);
        const buf = new Float32Array(len);
        const air = createDeterministicFilteredAir(len, 0.07, 707);
        const chord = [
          { f: 178.0, delay: 0.0, w: 0.3, d: 13 },
          { f: 267.0, delay: 0.015, w: 0.32, d: 13 },
          { f: 400.5, delay: 0.032, w: 0.28, d: 15 },
          { f: 534.0, delay: 0.048, w: 0.22, d: 17 },
        ];
        for (let i = 0; i < len; i++) {
          const t = i / SAMPLE_RATE;
          let sum = air[i] * raisedCosineAttack(i, 360) * Math.exp(-t * 14) * 0.1;
          for (const c of chord) {
            const s0 = Math.floor(c.delay * SAMPLE_RATE);
            if (i >= s0) {
              const k = i - s0;
              const tk = k / SAMPLE_RATE;
              sum +=
                Math.sin(2 * Math.PI * c.f * tk) *
                raisedCosineAttack(k, 400) *
                Math.exp(-tk * c.d) *
                c.w;
            }
          }
          buf[i] = Math.max(-0.95, Math.min(0.95, sum * tailFade(i, len, 750)));
        }
        return buf;
      }

      case 'MODE_EXIT':
      default: {
        // 190ms calm descending console-to-desktop cadence (534 Hz -> 400.5 Hz -> 267 Hz)
        const len = Math.floor(SAMPLE_RATE * 0.19);
        const buf = new Float32Array(len);
        const chord = [
          { f: 534.0, delay: 0.0, w: 0.28, d: 22 },
          { f: 400.5, delay: 0.024, w: 0.34, d: 19 },
          { f: 267.0, delay: 0.048, w: 0.36, d: 17 },
        ];
        for (let i = 0; i < len; i++) {
          let sum = 0;
          for (const c of chord) {
            const s0 = Math.floor(c.delay * SAMPLE_RATE);
            if (i >= s0) {
              const k = i - s0;
              const tk = k / SAMPLE_RATE;
              sum +=
                Math.sin(2 * Math.PI * c.f * tk) *
                raisedCosineAttack(k, 280) *
                Math.exp(-tk * c.d) *
                c.w;
            }
          }
          buf[i] = Math.max(-0.95, Math.min(0.95, sum * tailFade(i, len, 600)));
        }
        return buf;
      }
    }
  }
}

/**
 * Synthesizes an exact integer-cycle 12.0-second calm suspended ambient pad loop.
 * Because every harmonic partial (`k / 12 Hz`) and slow breathing LFO (`m / 12 Hz`) completes
 * an exact integer number of cycles across 12.0s, loop wrap-around is C-infinity continuous
 * with ZERO audible seam, click, or restart gap.
 */
export function synthesizeSeamlessAmbientLoopPcm(durationSeconds = 12): Float32Array {
  const totalSamples = Math.floor(SAMPLE_RATE * durationSeconds);
  const buf = new Float32Array(totalSamples);

  // Warm, non-melodic suspended voicings in the 133-534 Hz calm console register
  const voices = [
    { cycles: Math.round(133.5 * durationSeconds), amp: 0.28, lfoCycles: 1, lfoPhase: 0.0 },
    { cycles: Math.round(200.25 * durationSeconds), amp: 0.24, lfoCycles: 2, lfoPhase: 1.1 },
    { cycles: Math.round(267.0 * durationSeconds), amp: 0.22, lfoCycles: 1, lfoPhase: 2.3 },
    { cycles: Math.round(356.0 * durationSeconds), amp: 0.14, lfoCycles: 3, lfoPhase: 0.7 },
    { cycles: Math.round(400.5 * durationSeconds), amp: 0.12, lfoCycles: 2, lfoPhase: 3.8 },
    { cycles: Math.round(534.0 * durationSeconds), amp: 0.06, lfoCycles: 3, lfoPhase: 5.0 },
  ];

  const invN = 1 / totalSamples;
  for (let i = 0; i < totalSamples; i++) {
    const normPos = i * invN; // 0.0 .. 1.0 across exact loop period
    let sum = 0;
    for (const v of voices) {
      const lfo = 0.76 + 0.24 * Math.cos(2 * Math.PI * v.lfoCycles * normPos + v.lfoPhase);
      sum += Math.sin(2 * Math.PI * v.cycles * normPos + v.lfoPhase * 0.5) * v.amp * lfo;
    }
    buf[i] = Math.max(-0.92, Math.min(0.92, sum));
  }

  return buf;
}

/**
 * AmbientAudioController: Manages the independent, non-restarting PlayStation Mode ambient layer
 * with smooth fade-in on entry, smooth fade-out on exit, and automatic ducking/suspension when
 * launching external games or losing application focus.
 */
class AmbientAudioController {
  private pcmCache: Float32Array | null = null;
  private loopBuffer: AudioBuffer | null = null;
  private boundContext: AudioContext | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private gainNode: GainNode | null = null;
  private sessionDesired = false;
  private suspendedForExternalOrBlur = false;
  private activeStartsCount = 0;

  private ensureLoopBuffer(ctx: AudioContext): AudioBuffer | null {
    if (!this.pcmCache) {
      this.pcmCache = synthesizeSeamlessAmbientLoopPcm(12);
    }
    if (this.boundContext !== ctx || !this.loopBuffer) {
      try {
        const buf = ctx.createBuffer(1, this.pcmCache.length, SAMPLE_RATE);
        buf.copyToChannel(new Float32Array(this.pcmCache), 0);
        this.loopBuffer = buf;
        this.boundContext = ctx;
      } catch {
        return null;
      }
    }
    return this.loopBuffer;
  }

  public startSession(ctx: AudioContext | null, settings: AudioSettings): void {
    this.sessionDesired = true;
    this.suspendedForExternalOrBlur = false;
    this.syncPlaybackState(ctx, settings, 1.35);
  }

  public stopSession(ctx: AudioContext | null, fadeOutSec = 0.42): void {
    this.sessionDesired = false;
    this.suspendedForExternalOrBlur = false;
    this.fadeOutAndStopNode(ctx, fadeOutSec);
  }

  public suspendTemporarily(ctx: AudioContext | null, fadeOutSec = 0.32): void {
    if (!this.sessionDesired || this.suspendedForExternalOrBlur) return;
    this.suspendedForExternalOrBlur = true;
    this.fadeOutAndStopNode(ctx, fadeOutSec);
  }

  public resumeIfDesired(ctx: AudioContext | null, settings: AudioSettings): void {
    if (!this.sessionDesired) return;
    this.suspendedForExternalOrBlur = false;
    this.syncPlaybackState(ctx, settings, 0.95);
  }

  public applySettings(ctx: AudioContext | null, settings: AudioSettings): void {
    if (!this.sessionDesired || this.suspendedForExternalOrBlur) {
      if (!settings.ambientEnabled || settings.ambientVolume <= 0) {
        this.fadeOutAndStopNode(ctx, 0.25);
      }
      return;
    }
    this.syncPlaybackState(ctx, settings, 0.25);
  }

  private syncPlaybackState(
    ctx: AudioContext | null,
    settings: AudioSettings,
    rampSeconds: number
  ): void {
    const targetGain = computeEffectiveAmbientGain(settings);
    if (targetGain <= 0) {
      this.fadeOutAndStopNode(ctx, 0.25);
      return;
    }

    if (!ctx) return;

    // Never restart the ambient loop if it is already playing—only adjust gain smoothly!
    if (this.sourceNode && this.gainNode) {
      try {
        const now = ctx.currentTime;
        this.gainNode.gain.cancelScheduledValues(now);
        this.gainNode.gain.setValueAtTime(this.gainNode.gain.value, now);
        this.gainNode.gain.linearRampToValueAtTime(targetGain, now + rampSeconds);
      } catch {
        // Ignore gain automation errors
      }
      return;
    }

    const buffer = this.ensureLoopBuffer(ctx);
    if (!buffer) return;

    try {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(targetGain, now + rampSeconds);

      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);

      this.sourceNode = src;
      this.gainNode = gain;
      this.activeStartsCount += 1;
    } catch {
      // Ignore context start errors
    }
  }

  private fadeOutAndStopNode(ctx: AudioContext | null, fadeOutSec: number): void {
    const src = this.sourceNode;
    const gain = this.gainNode;
    this.sourceNode = null;
    this.gainNode = null;

    if (!src || !gain) return;

    if (!ctx || ctx.state === 'closed') {
      try {
        src.stop();
        src.disconnect();
        gain.disconnect();
      } catch {
        // Ignore
      }
      return;
    }

    try {
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
      gain.gain.linearRampToValueAtTime(0.0001, now + fadeOutSec);
      src.stop(now + fadeOutSec + 0.02);
      src.onended = () => {
        try {
          src.disconnect();
          gain.disconnect();
        } catch {
          // Ignore
        }
      };
    } catch {
      try {
        src.stop();
      } catch {
        // Ignore
      }
    }
  }

  public isSessionActive(): boolean {
    return this.sessionDesired && !this.suspendedForExternalOrBlur;
  }

  public getStartCount(): number {
    return this.activeStartsCount;
  }

  public resetDiagnostics(): void {
    this.activeStartsCount = 0;
  }

  public dispose(): void {
    this.fadeOutAndStopNode(this.boundContext, 0.05);
    this.sessionDesired = false;
    this.suspendedForExternalOrBlur = false;
    this.loopBuffer = null;
    this.boundContext = null;
  }
}

interface ActiveVoiceHandle {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

/**
 * AudioManager: Centralized PlayStation Mode sound-design coordinator.
 * Handles preloaded UI cues, voice-stealing anti-overlap, notification deduplication,
 * independent ambient loop lifecycle, and automatic suspension when launching external games.
 */
class ConsoleAudioManager {
  private ctx: AudioContext | null = null;
  private assets = new SoundAssetRegistry();
  private ambient = new AmbientAudioController();
  private settings: AudioSettings = resolveAudioConfigFromPrefs(undefined);
  private activeVoices = new Map<SoundEventMetadata['voiceGroup'], ActiveVoiceHandle>();
  private lastPlayTimes = new Map<SoundEventId, number>();
  private playCounts = new Map<SoundEventId, number>();
  private lastNotificationSignature: string | null = null;
  private lastNotificationAtMs = -Infinity;
  private externalGameMuteUntilMs = 0;

  public configure(prefs?: Partial<ConsoleModePreferences> | null): void {
    this.settings = resolveAudioConfigFromPrefs(prefs);
    if (this.ambient.isSessionActive()) {
      const ctx = this.settings.ambientEnabled ? this.ensureContext() : this.ctx;
      this.ambient.applySettings(ctx, this.settings);
    } else {
      this.ambient.applySettings(this.ctx, this.settings);
    }
  }

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx || this.ctx.state === 'closed') {
      try {
        this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      } catch {
        return null;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    return this.ctx;
  }

  /**
   * Starts PlayStation Mode's calm ambient background layer (with gentle 1.35s fade-in).
   * Safe to call multiple times: never restarts an already-playing loop.
   */
  public startAmbience(): void {
    const ctx = this.settings.ambientEnabled ? this.ensureContext() : this.ctx;
    this.ambient.startSession(ctx, this.settings);
  }

  /**
   * Gently fades out and stops PlayStation Mode's ambient background layer on mode exit.
   */
  public stopAmbience(fadeOutSec = 0.42): void {
    this.ambient.stopSession(this.ctx, fadeOutSec);
  }

  /**
   * Fades out ambient audio and suppresses UI sounds when UGL launches an external game
   * or loses window focus so UGL never plays over actual game audio.
   */
  public notifyExternalGameLaunched(nowMs: number = performance.now()): void {
    this.externalGameMuteUntilMs = nowMs + 2500;
    this.ambient.suspendTemporarily(this.ctx, 0.3);
  }

  public setWindowFocusState(focused: boolean): void {
    if (!focused) {
      this.ambient.suspendTemporarily(this.ctx, 0.35);
    } else {
      const ctx = this.settings.ambientEnabled ? this.ensureContext() : this.ctx;
      this.ambient.resumeIfDesired(ctx, this.settings);
    }
  }

  /**
   * Plays a deduplicated notification chime synchronized with a newly surfaced UGL notification.
   * Prevents re-playing when the same notification string rerenders.
   */
  public playNotification(messageSignature: string, nowMs: number = performance.now()): boolean {
    const cleanSig = (messageSignature || '').trim();
    if (!cleanSig) return false;
    if (
      cleanSig === this.lastNotificationSignature &&
      nowMs - this.lastNotificationAtMs < 4000
    ) {
      return false;
    }
    this.lastNotificationSignature = cleanSig;
    this.lastNotificationAtMs = nowMs;
    return this.play('NOTIFICATION', nowMs);
  }

  /**
   * Plays a semantic console UI sound event immediately from preloaded buffers.
   * Never blocks React rendering or controller navigation.
   */
  public play(rawId: ConsoleSoundId, nowMs: number = performance.now()): boolean {
    const eventId = normalizeSoundEventId(rawId);

    // Do not play UI sounds over an external game launch handoff (except MODE_EXIT)
    if (eventId !== 'MODE_EXIT' && nowMs < this.externalGameMuteUntilMs) {
      return false;
    }

    const effectiveGain = computeEffectiveSoundGain(eventId, this.settings);
    if (effectiveGain <= 0) return false;

    const meta = SOUND_EVENT_REGISTRY[eventId];
    const prevTime = this.lastPlayTimes.get(eventId) ?? -Infinity;
    if (nowMs - prevTime < meta.minRetriggerMs) {
      return false;
    }

    this.lastPlayTimes.set(eventId, nowMs);
    this.playCounts.set(eventId, (this.playCounts.get(eventId) ?? 0) + 1);

    const ctx = this.ensureContext();
    if (!ctx) {
      return true;
    }

    const buffer = this.assets.getAudioBuffer(ctx, eventId);
    if (!buffer) return true;

    try {
      const now = ctx.currentTime;

      // Smooth voice stealing within the same voiceGroup (e.g. rapid NAVIGATE never stacks!)
      const existingVoice = this.activeVoices.get(meta.voiceGroup);
      if (existingVoice && meta.voiceGroup !== 'mode') {
        try {
          existingVoice.gain.gain.cancelScheduledValues(now);
          existingVoice.gain.gain.setValueAtTime(
            Math.max(0.0001, existingVoice.gain.gain.value),
            now
          );
          existingVoice.gain.gain.linearRampToValueAtTime(0.0001, now + 0.006);
          existingVoice.source.stop(now + 0.007);
        } catch {
          // Voice already completed
        }
        this.activeVoices.delete(meta.voiceGroup);
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const gainNode = ctx.createGain();
      gainNode.gain.setValueAtTime(effectiveGain, now);

      source.connect(gainNode);
      gainNode.connect(ctx.destination);

      const handle: ActiveVoiceHandle = { source, gain: gainNode };
      this.activeVoices.set(meta.voiceGroup, handle);

      source.onended = () => {
        try {
          source.disconnect();
          gainNode.disconnect();
        } catch {
          // Ignore disconnect errors
        }
        if (this.activeVoices.get(meta.voiceGroup) === handle) {
          this.activeVoices.delete(meta.voiceGroup);
        }
      };

      source.start(now);
      return true;
    } catch {
      return false;
    }
  }

  public getPlayCount(rawId: ConsoleSoundId): number {
    return this.playCounts.get(normalizeSoundEventId(rawId)) ?? 0;
  }

  public getAmbientStartCount(): number {
    return this.ambient.getStartCount();
  }

  public isAmbientActive(): boolean {
    return this.ambient.isSessionActive();
  }

  public getCueSampleLength(eventId: SoundEventId): number {
    return this.assets.getPcmLength(eventId);
  }

  public resetDiagnostics(): void {
    this.lastPlayTimes.clear();
    this.playCounts.clear();
    this.lastNotificationSignature = null;
    this.lastNotificationAtMs = -Infinity;
    this.externalGameMuteUntilMs = 0;
    this.ambient.resetDiagnostics();
  }

  public dispose(): void {
    this.ambient.dispose();
    this.activeVoices.clear();
    this.assets.clearContextBuffers();
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }
}

export const consoleAudio = new ConsoleAudioManager();
