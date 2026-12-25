import React from 'react';
import { Microscope, Sparkles, X } from 'lucide-react';
import type { Waypoint } from '../engine/types';

interface ScienceCardProps {
  waypoint: Waypoint;
  onClose: () => void;
}

export const ScienceCard: React.FC<ScienceCardProps> = ({ waypoint, onClose }) => {
  const { science } = waypoint;

  return (
    <div className="pointer-events-auto glass-panel rounded-2xl p-4 w-[300px] sm:w-[340px] text-slate-200 animate-in fade-in duration-300">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap mb-1">
            <span className="font-mono-sci text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-400/25">
              {science.layerBadge}
            </span>
            <span className="font-mono-sci text-[10px] px-1.5 py-0.5 rounded bg-white/6 text-slate-300 border border-white/10">
              {science.scaleSize}
            </span>
          </div>
          <h2 className="text-sm font-semibold text-white leading-snug tracking-wide">
            {science.zhName}
          </h2>
          <p className="text-[11px] italic text-sky-300/80 font-serif mt-0.5">
            {science.latinName}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="关闭科普卡片"
          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <p className="mt-2.5 text-xs leading-relaxed text-slate-300/95">
        {science.explanation}
      </p>

      <div className="mt-2.5 pt-2.5 border-t border-white/8 flex items-start gap-2 text-[11px] text-cyan-200/85">
        <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
        <span className="leading-snug">{science.labTip}</span>
      </div>

      <div className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-500">
        <Microscope className="w-3 h-3" />
        <span>{science.regionName}</span>
      </div>
    </div>
  );
};
