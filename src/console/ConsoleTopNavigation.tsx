import React, { useEffect, useState } from 'react';
import {
  Bell,
  LogOut,
  Search,
  Settings,
  SlidersHorizontal,
  User,
} from 'lucide-react';
import {
  ControllerPromptProfile,
  getButtonPromptLabels,
} from './ControllerInputManager';

export type ConsoleNavTab = 'home' | 'games' | 'library' | 'collections';

interface ConsoleTopNavigationProps {
  activeTab: ConsoleNavTab;
  promptProfile: ControllerPromptProfile;
  personaName: string;
  unresolvedReviewCount: number;
  isSyncing: boolean;
  onSelectTab: (tab: ConsoleNavTab) => void;
  onOpenSearch: () => void;
  onOpenControlCenter: () => void;
  onOpenTruthSummary: () => void;
  onOpenSettings: () => void;
  onExitConsoleMode: () => void;
}

export const ConsoleTopNavigation: React.FC<ConsoleTopNavigationProps> = ({
  activeTab,
  promptProfile,
  personaName,
  unresolvedReviewCount,
  isSyncing,
  onSelectTab,
  onOpenSearch,
  onOpenControlCenter,
  onOpenTruthSummary,
  onOpenSettings,
  onExitConsoleMode,
}) => {
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 15000);
    return () => window.clearInterval(id);
  }, []);

  const labels = getButtonPromptLabels(promptProfile);

  const tabs: Array<{ id: ConsoleNavTab; label: string }> = [
    { id: 'home', label: 'Home' },
    { id: 'games', label: 'Games' },
    { id: 'library', label: 'Your Library' },
    { id: 'collections', label: 'Collections' },
  ];

  return (
    <header
      aria-label="Console Top Navigation"
      className="relative z-30 px-6 lg:px-14 xl:px-[104px] pt-5 pb-2 flex items-center justify-between gap-3 select-none shrink-0"
    >
      {/* Left: Minimalist Console Destination Tabs with Shoulder Hints */}
      <nav className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
        <span className="hidden lg:inline-flex items-center px-2 py-0.5 rounded bg-white/[0.08] border border-white/15 text-[10px] font-mono font-bold text-slate-300 shrink-0">
          {labels.tabPrev}
        </span>

        <div className="flex items-center gap-1 sm:gap-1.5">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`relative whitespace-nowrap px-3.5 sm:px-4 py-1.5 rounded-full text-xs sm:text-[15px] tracking-tight transition-all duration-200 cursor-pointer ${
                  active
                    ? 'font-extrabold text-white bg-white/[0.14] ring-1 ring-white/35 shadow-[0_0_24px_rgba(56,189,248,0.25)]'
                    : 'font-semibold text-slate-300/85 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <span className="hidden lg:inline-flex items-center px-2 py-0.5 rounded bg-white/[0.08] border border-white/15 text-[10px] font-mono font-bold text-slate-300 shrink-0">
          {labels.tabNext}
        </span>
      </nav>

      {/* Right: Search, Control Center, Notifications, Settings, Profile, Clock & Exit */}
      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        {isSyncing && (
          <span className="hidden xl:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-500/20 border border-sky-400/35 text-[11px] font-semibold text-sky-200">
            <span className="w-2 h-2 rounded-full bg-sky-400 animate-ping" />
            Syncing
          </span>
        )}

        <button
          type="button"
          onClick={onOpenSearch}
          title={`Search Library (${labels.search})`}
          className="p-2 sm:p-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.18] text-slate-100 hover:text-white border border-white/12 transition cursor-pointer"
        >
          <Search className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenControlCenter}
          title={`Open Control Center (${labels.controlCenter})`}
          className="p-2 sm:p-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.18] text-slate-100 hover:text-white border border-white/12 transition cursor-pointer"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenTruthSummary}
          title="Library Health & Notifications"
          className="hidden lg:inline-flex relative p-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.18] text-slate-100 hover:text-white border border-white/12 transition cursor-pointer"
        >
          <Bell className="w-4 h-4" />
          {unresolvedReviewCount > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-sky-400 shadow-[0_0_8px_#38bdf8]" />
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="PlayStation Mode Settings"
          className="p-2 sm:p-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.18] text-slate-100 hover:text-white border border-white/12 transition cursor-pointer"
        >
          <Settings className="w-4 h-4" />
        </button>

        {/* Connected Persona Badge */}
        <div className="hidden md:flex items-center gap-2 p-1 xl:pl-1.5 xl:pr-3 xl:py-1 rounded-full bg-white/[0.08] border border-white/12">
          <div className="w-6 h-6 rounded-full bg-gradient-to-br from-[#0070D1] to-[#22D3EE] flex items-center justify-center text-white shrink-0">
            <User className="w-3.5 h-3.5" />
          </div>
          <span className="hidden xl:inline text-xs font-semibold text-slate-100 max-w-[110px] truncate">
            {personaName}
          </span>
        </div>

        {/* Console Clock */}
        <span className="hidden lg:inline text-sm font-medium text-slate-200/95 tabular-nums tracking-wide whitespace-nowrap">
          {clockText}
        </span>

        {/* Explicit Exit Console Mode Action */}
        <button
          type="button"
          onClick={onExitConsoleMode}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.11] hover:bg-white/[0.2] text-white border border-white/25 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
          title="Return to Desktop Mode"
        >
          <LogOut className="w-3.5 h-3.5 text-sky-300 shrink-0" />
          <span>Desktop</span>
        </button>
      </div>
    </header>
  );
};
