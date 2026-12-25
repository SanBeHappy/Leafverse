import React from 'react';
import { Navigation } from 'lucide-react';
import type { Waypoint } from '../engine/types';

interface WaypointBarProps {
  waypoints: Waypoint[];
  activeWaypointId: string | null;
  onSelect: (wp: Waypoint) => void;
}

export const WaypointBar: React.FC<WaypointBarProps> = ({
  waypoints,
  activeWaypointId,
  onSelect,
}) => {
  return (
    <nav
      aria-label="精选微观航点导航"
      className="pointer-events-auto glass-panel no-scrollbar rounded-2xl p-1 flex items-center gap-0.5 overflow-x-auto max-w-[calc(100vw-2rem)]"
    >
      <div className="hidden xl:flex items-center gap-1.5 px-2 text-[10px] font-mono-sci uppercase tracking-widest text-slate-400 shrink-0 border-r border-white/10 mr-0.5">
        <Navigation className="w-3 h-3 text-cyan-400" />
        <span>航点</span>
      </div>
      {waypoints.map((wp) => {
        const active = activeWaypointId === wp.id;
        return (
          <button
            key={wp.id}
            type="button"
            onClick={() => onSelect(wp)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium whitespace-nowrap transition-all duration-200 border cursor-pointer shrink-0 ${
              active
                ? 'bg-sky-500/22 text-cyan-100 border-cyan-400/45 shadow-[0_0_16px_rgba(56,189,248,0.28)]'
                : 'border-transparent text-slate-300/85 hover:text-white hover:bg-white/6'
            }`}
          >
            <span
              className={`font-mono-sci text-[10px] w-4 h-4 rounded flex items-center justify-center ${
                active
                  ? 'bg-cyan-400/25 text-cyan-200'
                  : 'bg-white/6 text-slate-400'
              }`}
            >
              {wp.keyIndex}
            </span>
            <span>{wp.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
