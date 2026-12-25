import React, { useState } from 'react';
import { Keyboard, RotateCcw, Sparkles, Sun, ScanEye, Volume2, VolumeX } from 'lucide-react';
import type { ImagingMode } from '../engine/types';

interface TopBarProps {
  mode: ImagingMode;
  onModeChange: (mode: ImagingMode) => void;
  layerTag: string;
  subjectName: string;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onResetView: () => void;
}

const MODE_OPTIONS: Array<{
  id: ImagingMode;
  label: string;
  icon: React.ReactNode;
  activeClass: string;
}> = [
  {
    id: 'brightfield',
    label: '自然光',
    icon: <Sun className="w-3.5 h-3.5" />,
    activeClass: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/45 shadow-[0_0_16px_rgba(16,185,129,0.28)]',
  },
  {
    id: 'fluorescence',
    label: '荧光显微',
    icon: <Sparkles className="w-3.5 h-3.5" />,
    activeClass: 'bg-fuchsia-500/25 text-cyan-200 border-cyan-400/50 shadow-[0_0_18px_rgba(34,211,238,0.32)]',
  },
  {
    id: 'sem',
    label: '扫描电镜 SEM',
    icon: <ScanEye className="w-3.5 h-3.5" />,
    activeClass: 'bg-slate-200/20 text-white border-slate-300/50 shadow-[0_0_16px_rgba(226,232,240,0.22)]',
  },
];

export const TopBar: React.FC<TopBarProps> = ({
  mode,
  onModeChange,
  layerTag,
  subjectName,
  audioEnabled,
  onToggleAudio,
  onResetView,
}) => {
  const [showShortcuts, setShowShortcuts] = useState(false);

  return (
    <header className="pointer-events-none fixed top-0 left-0 right-0 z-30 flex items-start justify-between gap-3 px-4 pt-3.5 sm:px-5">
      {/* Left: Minimalist Title + Live Layer & Region Indicator */}
      <div className="pointer-events-auto glass-panel rounded-xl px-3.5 py-2 flex items-center gap-3 max-w-[360px] sm:max-w-none">
        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee]" />
            <h1 className="font-mono-sci text-[11px] sm:text-xs tracking-[0.18em] text-slate-200 font-semibold whitespace-nowrap">
              LEAFVERSE <span className="text-slate-500 font-normal">//</span>{' '}
              <span className="tracking-widest text-cyan-200/95">一叶宇宙</span>
            </h1>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-300/90 truncate">
            <span className="font-mono-sci text-[10px] px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-400/25 shrink-0">
              {layerTag}
            </span>
            <span className="text-slate-500">·</span>
            <span className="truncate text-slate-200/90">{subjectName}</span>
          </div>
        </div>
      </div>

      {/* Center: Three Optical Imaging Mode Pill Switcher */}
      <nav
        aria-label="光学成像模式"
        className="pointer-events-auto glass-panel rounded-full p-1 hidden md:flex items-center gap-1"
      >
        {MODE_OPTIONS.map((opt) => {
          const active = mode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onModeChange(opt.id)}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all duration-200 border cursor-pointer ${
                active
                  ? opt.activeClass
                  : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
              }`}
            >
              {opt.icon}
              <span>{opt.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Ambient Audio Toggle + Reset View + Shortcuts */}
      <div className="pointer-events-auto relative flex items-center gap-2">
        {/* Compact mobile imaging switcher */}
        <div className="glass-panel rounded-full p-1 flex md:hidden items-center gap-0.5">
          {MODE_OPTIONS.map((opt) => {
            const active = mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                title={opt.label}
                onClick={() => onModeChange(opt.id)}
                className={`p-1.5 rounded-full border transition-all cursor-pointer ${
                  active ? opt.activeClass : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.icon}
              </button>
            );
          })}
        </div>

        <div className="glass-panel rounded-xl p-1 flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleAudio}
            title={audioEnabled ? '关闭微境环境音' : '开启微境环境音 (Web Audio 实时合成)'}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-all cursor-pointer ${
              audioEnabled
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/35'
                : 'text-slate-400 hover:text-slate-100 hover:bg-white/5 border border-transparent'
            }`}
          >
            {audioEnabled ? (
              <>
                <Volume2 className="w-3.5 h-3.5" />
                <span className="flex items-end gap-[2px] h-3">
                  <span className="audio-bar w-[2px] h-full bg-cyan-300 rounded-full" style={{ animationDelay: '0ms' }} />
                  <span className="audio-bar w-[2px] h-full bg-cyan-300 rounded-full" style={{ animationDelay: '220ms' }} />
                  <span className="audio-bar w-[2px] h-full bg-cyan-300 rounded-full" style={{ animationDelay: '440ms' }} />
                </span>
              </>
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onResetView}
            title="重置全景视图 (快捷键 R)"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-white/8 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">重置</span>
          </button>

          <button
            type="button"
            onClick={() => setShowShortcuts((v) => !v)}
            title="交互快捷键说明"
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              showShortcuts ? 'bg-white/12 text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-white/5'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>
        </div>

        {showShortcuts && (
          <div className="glass-panel absolute right-0 top-12 w-60 rounded-xl p-3 text-[11px] text-slate-300 space-y-1.5 z-40">
            <div className="text-[10px] font-mono-sci uppercase tracking-widest text-cyan-300/90 mb-1.5">
              操作与快捷键
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">滚轮 / 双指</span>
              <span>指针焦点连续缩放</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">拖拽 / 双击</span>
              <span>平移视野 / 快速俯冲</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400 font-mono-sci">+ / -</span>
              <span>放大 / 缩小倍率</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400 font-mono-sci">R</span>
              <span>重置全景共生视图</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400 font-mono-sci">1 – 6</span>
              <span>飞跃精选微观航点</span>
            </div>
          </div>
        )}
      </div>
    </header>
  );
};
