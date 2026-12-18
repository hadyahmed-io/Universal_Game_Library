import React, { useEffect, useState } from 'react';
import { RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import { ConsoleModePreferences } from '../types/models';
import { consoleAudio, DEFAULT_CONSOLE_AUDIO_PREFERENCES } from './consoleAudio';

interface ConsoleModeSettingsProps {
  isOpen: boolean;
  preferences: ConsoleModePreferences;
  externalNavSignal: { id: number; dir: 'left' | 'right' | 'up' | 'down' | 'confirm' } | null;
  onClose: () => void;
  onUpdatePreferences: (partial: Partial<ConsoleModePreferences>) => void;
}

const UI_VOLUME_STEPS = [0, 20, 40, 60, 80, 100];
const AMBIENT_VOLUME_STEPS = [0, 15, 30, 45, 65, 85, 100];

export const ConsoleModeSettings: React.FC<ConsoleModeSettingsProps> = ({
  isOpen,
  preferences,
  externalNavSignal,
  onClose,
  onUpdatePreferences,
}) => {
  const [focusedRow, setFocusedRow] = useState(0);

  const soundEnabled = preferences.soundEffectsEnabled !== false;
  const masterVol =
    typeof preferences.soundVolume === 'number'
      ? preferences.soundVolume
      : DEFAULT_CONSOLE_AUDIO_PREFERENCES.soundVolume;
  const ambientEnabled = preferences.ambientAudioEnabled !== false;
  const ambientVol =
    typeof preferences.ambientSoundVolume === 'number'
      ? preferences.ambientSoundVolume
      : DEFAULT_CONSOLE_AUDIO_PREFERENCES.ambientSoundVolume;
  const homeToggleEnabled = preferences.homeButtonToggleEnabled !== false;

  const stepVolume = (current: number, steps: number[], delta: -1 | 1): number => {
    let closestIdx = 0;
    let bestDist = Infinity;
    steps.forEach((v, i) => {
      const d = Math.abs(v - current);
      if (d < bestDist) {
        bestDist = d;
        closestIdx = i;
      }
    });
    const nextIdx = (closestIdx + delta + steps.length) % steps.length;
    return steps[nextIdx];
  };

  const settingRows: Array<{
    id: string;
    title: string;
    subtitle: string;
    valueLabel: string;
    step: (delta: -1 | 1) => void;
  }> = [
    {
      id: 'soundEffectsEnabled',
      title: 'UI Sound Effects',
      subtitle: 'Play subtle PS5-inspired tones for navigation, confirmation, menus, and notifications',
      valueLabel: soundEnabled ? 'Enabled' : 'Disabled',
      step: () => {
        const next = !soundEnabled;
        const nextPrefs = { ...preferences, soundEffectsEnabled: next };
        consoleAudio.configure(nextPrefs);
        onUpdatePreferences({ soundEffectsEnabled: next });
        if (next) consoleAudio.play('CONFIRM');
      },
    },
    {
      id: 'soundVolume',
      title: 'UI Sound Volume',
      subtitle: 'Independently adjust loudness of interface feedback tones (default: 60%)',
      valueLabel: soundEnabled ? `${masterVol}%` : `Disabled (${masterVol}%)`,
      step: (delta) => {
        const next = stepVolume(masterVol, UI_VOLUME_STEPS, delta);
        const nextPrefs = {
          ...preferences,
          soundVolume: next,
          ...(next > 0 && !soundEnabled ? { soundEffectsEnabled: true } : {}),
        };
        consoleAudio.configure(nextPrefs);
        onUpdatePreferences({
          soundVolume: next,
          ...(next > 0 && !soundEnabled ? { soundEffectsEnabled: true } : {}),
        });
        if (next > 0) consoleAudio.play('CONFIRM');
      },
    },
    {
      id: 'ambientAudioEnabled',
      title: 'Ambient Audio',
      subtitle: 'Play a calm, continuous background atmosphere inside PlayStation Mode',
      valueLabel: ambientEnabled ? 'Enabled' : 'Disabled',
      step: () => {
        const next = !ambientEnabled;
        const nextPrefs = { ...preferences, ambientAudioEnabled: next };
        consoleAudio.configure(nextPrefs);
        onUpdatePreferences({ ambientAudioEnabled: next });
        consoleAudio.play('CONFIRM');
      },
    },
    {
      id: 'ambientSoundVolume',
      title: 'Ambient Volume',
      subtitle: 'Independently adjust background ambience level beneath UI sounds (default: 45%)',
      valueLabel: ambientEnabled ? `${ambientVol}%` : `Disabled (${ambientVol}%)`,
      step: (delta) => {
        const next = stepVolume(ambientVol, AMBIENT_VOLUME_STEPS, delta);
        const nextPrefs = {
          ...preferences,
          ambientSoundVolume: next,
          ...(next > 0 && !ambientEnabled ? { ambientAudioEnabled: true } : {}),
        };
        consoleAudio.configure(nextPrefs);
        onUpdatePreferences({
          ambientSoundVolume: next,
          ...(next > 0 && !ambientEnabled ? { ambientAudioEnabled: true } : {}),
        });
        consoleAudio.play('NAVIGATE');
      },
    },
    {
      id: 'resetAudioDefaults',
      title: 'Reset Audio Settings',
      subtitle: 'Restore default UI Sound Effects (60%) and Ambient Audio (45%) levels',
      valueLabel: 'Restore Defaults',
      step: () => {
        const nextPrefs = {
          ...preferences,
          ...DEFAULT_CONSOLE_AUDIO_PREFERENCES,
        };
        consoleAudio.configure(nextPrefs);
        onUpdatePreferences({ ...DEFAULT_CONSOLE_AUDIO_PREFERENCES });
        consoleAudio.play('ACTION_SUCCESS');
      },
    },
    {
      id: 'homeButtonToggleEnabled',
      title: 'Controller HOME Button Mode Toggle',
      subtitle: 'Press the physical GameSir / controller HOME button to switch between Desktop & PlayStation Mode',
      valueLabel: homeToggleEnabled ? 'Enabled' : 'Disabled',
      step: () => {
        onUpdatePreferences({ homeButtonToggleEnabled: !homeToggleEnabled });
        consoleAudio.play('CONFIRM');
      },
    },
    {
      id: 'autoFullscreen',
      title: 'Automatic Fullscreen on Entry',
      subtitle: 'Transition the desktop window to fullscreen and restore previous dimensions on exit',
      valueLabel: preferences.autoFullscreen ? 'Enabled' : 'Disabled',
      step: () => {
        onUpdatePreferences({ autoFullscreen: !preferences.autoFullscreen });
        consoleAudio.play('CONFIRM');
      },
    },
    {
      id: 'dynamicBg',
      title: 'Dynamic Game Artwork Transitions',
      subtitle: 'Crossfade full-screen game backgrounds smoothly as selection changes',
      valueLabel: preferences.dynamicBackgroundTransitions ? 'Enabled' : 'Disabled',
      step: () => {
        onUpdatePreferences({
          dynamicBackgroundTransitions: !preferences.dynamicBackgroundTransitions,
        });
        consoleAudio.play('CONFIRM');
      },
    },
    {
      id: 'bgBlur',
      title: 'Background Artwork Softness',
      subtitle: 'Control how sharply selected game artwork renders behind the hub',
      valueLabel:
        preferences.backgroundBlur === 'subtle'
          ? 'Subtle Atmosphere'
          : preferences.backgroundBlur === 'cinematic'
            ? 'Cinematic Soft Blur'
            : 'Crisp (No Blur)',
      step: (delta) => {
        const order: Array<ConsoleModePreferences['backgroundBlur']> = [
          'subtle',
          'cinematic',
          'none',
        ];
        const next =
          order[(order.indexOf(preferences.backgroundBlur) + delta + order.length) % order.length];
        onUpdatePreferences({ backgroundBlur: next });
        consoleAudio.play('CONFIRM');
      },
    },
    {
      id: 'animIntensity',
      title: 'Animation Intensity',
      subtitle: 'Adjust motion transitions (automatically respects OS reduced-motion)',
      valueLabel:
        preferences.animationIntensity === 'standard'
          ? 'Standard Console'
          : preferences.animationIntensity === 'reduced'
            ? 'Reduced Motion'
            : 'Minimal / Off',
      step: (delta) => {
        const order: Array<ConsoleModePreferences['animationIntensity']> = [
          'standard',
          'reduced',
          'off',
        ];
        const next =
          order[
            (order.indexOf(preferences.animationIntensity) + delta + order.length) % order.length
          ];
        onUpdatePreferences({ animationIntensity: next });
        consoleAudio.play('CONFIRM');
      },
    },
    {
      id: 'defaultSection',
      title: 'Default Starting Tab',
      subtitle: 'Choose which console tab opens first when entering PlayStation Mode',
      valueLabel:
        preferences.defaultSection === 'home'
          ? 'Home'
          : preferences.defaultSection === 'games'
            ? 'Games'
            : preferences.defaultSection === 'library'
              ? 'Your Library'
              : 'Collections',
      step: (delta) => {
        const order: Array<ConsoleModePreferences['defaultSection']> = [
          'home',
          'games',
          'library',
          'collections',
        ];
        const next =
          order[(order.indexOf(preferences.defaultSection) + delta + order.length) % order.length];
        onUpdatePreferences({ defaultSection: next });
        consoleAudio.play('CONFIRM');
      },
    },
    {
      id: 'buttonStyle',
      title: 'Controller Button Prompts',
      subtitle: 'Auto-adapt glyphs to connected PlayStation / Xbox / GameSir hardware',
      valueLabel:
        preferences.buttonPromptStyle === 'auto'
          ? 'Auto-Detect Controller'
          : preferences.buttonPromptStyle === 'playstation'
            ? 'PlayStation Symbols'
            : preferences.buttonPromptStyle === 'xbox'
              ? 'Xbox / ABXY Symbols'
              : 'Generic Labels',
      step: (delta) => {
        const order: Array<ConsoleModePreferences['buttonPromptStyle']> = [
          'auto',
          'playstation',
          'xbox',
          'generic',
        ];
        const next =
          order[
            (order.indexOf(preferences.buttonPromptStyle) + delta + order.length) % order.length
          ];
        onUpdatePreferences({ buttonPromptStyle: next });
        consoleAudio.play('CONFIRM');
      },
    },
  ];

  useEffect(() => {
    if (isOpen) setFocusedRow(0);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !externalNavSignal) return;
    const { dir } = externalNavSignal;
    if (dir === 'up') {
      setFocusedRow((r) => {
        const next = (r - 1 + settingRows.length) % settingRows.length;
        if (next !== r) consoleAudio.play('NAVIGATE');
        return next;
      });
    } else if (dir === 'down') {
      setFocusedRow((r) => {
        const next = (r + 1) % settingRows.length;
        if (next !== r) consoleAudio.play('NAVIGATE');
        return next;
      });
    } else if (dir === 'left') {
      settingRows[focusedRow]?.step(-1);
    } else if (dir === 'right' || dir === 'confirm') {
      settingRows[focusedRow]?.step(1);
    }
  }, [externalNavSignal, isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/72 backdrop-blur-xl p-4 select-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="PlayStation Mode Settings"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ugl-animate-modal w-full max-w-2xl rounded-3xl bg-[#0B1526]/96 border border-white/20 shadow-[0_32px_90px_rgba(0,0,0,0.95)] overflow-hidden flex flex-col max-h-[86vh]"
      >
        <div className="px-7 py-5 border-b border-white/12 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-white/[0.1] flex items-center justify-center text-sky-300">
              {soundEnabled || ambientEnabled ? (
                <Volume2 className="w-5 h-5" />
              ) : (
                <VolumeX className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-white tracking-tight">
                PlayStation Mode Settings
              </h2>
              <p className="text-xs text-slate-400">
                UI sound effects, ambient atmosphere, controller HOME toggle &amp; visual options
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-white/[0.08] hover:bg-white/[0.18] text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-2">
          {settingRows.map((row, idx) => {
            const focused = idx === focusedRow;
            const isReset = row.id === 'resetAudioDefaults';
            return (
              <button
                key={row.id}
                type="button"
                onMouseEnter={() => setFocusedRow(idx)}
                onClick={() => row.step(1)}
                className={`w-full flex items-center justify-between gap-4 px-5 py-3.5 rounded-2xl text-left transition cursor-pointer ${
                  focused
                    ? 'bg-white text-slate-950 shadow-xl'
                    : 'bg-white/[0.05] text-slate-200 hover:bg-white/[0.1]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-bold flex items-center gap-2">
                    {isReset && (
                      <RotateCcw
                        className={`w-3.5 h-3.5 ${focused ? 'text-slate-900' : 'text-sky-300'}`}
                      />
                    )}
                    <span>{row.title}</span>
                  </div>
                  <div
                    className={`text-xs mt-0.5 ${
                      focused ? 'text-slate-600' : 'text-slate-400'
                    }`}
                  >
                    {row.subtitle}
                  </div>
                </div>
                <span
                  className={`shrink-0 px-3 py-1 rounded-full text-xs font-extrabold ${
                    focused
                      ? 'bg-slate-900 text-white'
                      : 'bg-white/[0.1] text-sky-200 border border-white/15'
                  }`}
                >
                  {row.valueLabel}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
