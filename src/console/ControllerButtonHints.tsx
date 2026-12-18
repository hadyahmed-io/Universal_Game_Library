import React from 'react';
import { Gamepad2, Keyboard } from 'lucide-react';
import {
  ControllerPromptProfile,
  getButtonPromptLabels,
} from './ControllerInputManager';

interface HintItem {
  keyType: 'confirm' | 'back' | 'secondary' | 'search' | 'options' | 'controlCenter';
  actionLabel: string;
  onClick?: () => void;
}

interface ControllerButtonHintsProps {
  promptProfile: ControllerPromptProfile;
  connectedControllerName: string | null;
  hints: HintItem[];
}

const PlayStationGlyph: React.FC<{
  kind: HintItem['keyType'];
}> = ({ kind }) => {
  switch (kind) {
    case 'confirm': // Cross
      return (
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-sky-500/25 border border-sky-300/60 text-sky-200">
          <svg className="w-2.5 h-2.5" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5" strokeLinecap="round" />
          </svg>
        </span>
      );
    case 'back': // Circle
      return (
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-rose-500/20 border border-rose-300/60 text-rose-200">
          <svg className="w-2.5 h-2.5" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="6" cy="6" r="3.8" />
          </svg>
        </span>
      );
    case 'secondary': // Square
      return (
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-pink-500/20 border border-pink-300/60 text-pink-200">
          <svg className="w-2.5 h-2.5" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.9">
            <rect x="2.5" y="2.5" width="7" height="7" rx="1" />
          </svg>
        </span>
      );
    case 'search': // Triangle
      return (
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-300/60 text-emerald-200">
          <svg className="w-2.5 h-2.5" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.9">
            <path d="M6 2.2L10 9.4H2L6 2.2Z" strokeLinejoin="round" />
          </svg>
        </span>
      );
    default:
      return null;
  }
};

export const ControllerButtonHints: React.FC<ControllerButtonHintsProps> = ({
  promptProfile,
  connectedControllerName,
  hints,
}) => {
  const labels = getButtonPromptLabels(promptProfile);

  const renderBadge = (keyType: HintItem['keyType']) => {
    if (
      promptProfile === 'playstation' &&
      (keyType === 'confirm' || keyType === 'back' || keyType === 'secondary' || keyType === 'search')
    ) {
      return <PlayStationGlyph kind={keyType} />;
    }

    const text = labels[keyType];

    if (promptProfile === 'xbox' && text.length === 1) {
      const colorMap: Record<string, string> = {
        A: 'bg-emerald-500/25 border-emerald-300/60 text-emerald-200',
        B: 'bg-rose-500/25 border-rose-300/60 text-rose-200',
        X: 'bg-sky-500/25 border-sky-300/60 text-sky-200',
        Y: 'bg-amber-500/25 border-amber-300/60 text-amber-200',
      };
      return (
        <span
          className={`inline-flex items-center justify-center w-5 h-5 rounded-full border text-[10px] font-extrabold ${
            colorMap[text] || 'bg-white/15 border-white/35 text-white'
          }`}
        >
          {text}
        </span>
      );
    }

    return (
      <kbd className="inline-flex items-center justify-center px-1.5 py-0.5 min-w-[22px] rounded-md bg-white/[0.12] border border-white/25 text-[10px] font-mono font-bold text-white tracking-wide">
        {text}
      </kbd>
    );
  };

  const cleanControllerLabel = connectedControllerName
    ? connectedControllerName.replace(/\s*\([^)]*\)\s*/g, '').trim() || 'Controller Connected'
    : null;

  return (
    <footer
      aria-label="Console Input Hints"
      className="relative z-30 px-6 lg:px-14 xl:px-[104px] py-3 flex flex-wrap items-center justify-between gap-4 bg-gradient-to-t from-[#04070E]/92 via-[#04070E]/65 to-transparent select-none shrink-0"
    >
      {/* Left: Unobtrusive Controller / Keyboard Status Pill */}
      <div className="flex items-center gap-2 text-[11px] text-slate-300/90">
        {cleanControllerLabel ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.07] border border-white/15 backdrop-blur-md">
            <Gamepad2 className="w-3.5 h-3.5 text-sky-300" />
            <span className="truncate max-w-[220px] font-medium text-slate-100">
              {cleanControllerLabel}
            </span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/10 backdrop-blur-md text-slate-300">
            <Keyboard className="w-3.5 h-3.5 text-slate-400" />
            <span>Keyboard &amp; Mouse Ready • Connect Any Gamepad</span>
          </span>
        )}
      </div>

      {/* Right: Adaptive Button Prompts */}
      <div className="flex flex-wrap items-center gap-4 sm:gap-5">
        {hints.map((h) => (
          <button
            key={`${h.keyType}_${h.actionLabel}`}
            type="button"
            onClick={h.onClick}
            className="inline-flex items-center gap-2 text-xs font-medium text-slate-200 hover:text-white transition cursor-pointer"
          >
            {renderBadge(h.keyType)}
            <span className="tracking-wide">{h.actionLabel}</span>
          </button>
        ))}
      </div>
    </footer>
  );
};
