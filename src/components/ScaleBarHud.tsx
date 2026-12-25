import React, { useRef } from 'react';
import { computeScaleBar, formatMagnification } from '../engine/lod';
import { clamp } from '../engine/math';

interface ScaleBarHudProps {
  zoomExp: number;
  pxPerMm: number;
  onScrubZoom: (nextZoomExp: number) => void;
}

const LOD_TICKS = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5'];

export const ScaleBarHud: React.FC<ScaleBarHudProps> = ({
  zoomExp,
  pxPerMm,
  onScrubZoom,
}) => {
  const barRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);

  const scaleInfo = computeScaleBar(pxPerMm);
  const magLabel = formatMagnification(zoomExp);
  const progressPct = clamp((zoomExp / 6) * 100, 0, 100);

  const scrubFromClientX = (clientX: number) => {
    const el = barRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const frac = clamp((clientX - rect.left) / rect.width, 0, 1);
    onScrubZoom(frac * 6);
  };

  return (
    <div className="pointer-events-auto glass-panel rounded-xl px-3.5 py-2.5 w-[244px] sm:w-[258px] shrink-0">
      {/* Top row: Adaptive Scientific Scale Bar + Tabular Magnification */}
      <div className="flex items-end justify-between gap-3">
        <div className="flex flex-col items-start">
          <span className="font-mono-sci text-[11px] font-medium text-cyan-200 tracking-wide mb-1">
            {scaleInfo.label}
          </span>
          {/* Crisp scientific scale bar with end ticks */}
          <div
            className="relative h-2 flex items-center transition-[width] duration-100 ease-out"
            style={{ width: `${Math.round(scaleInfo.pixelWidth)}px` }}
          >
            <span className="w-[1.5px] h-2 bg-cyan-200/90" />
            <span className="flex-1 h-[1.5px] bg-gradient-to-r from-cyan-200/95 via-white to-cyan-200/95 shadow-[0_0_8px_rgba(125,211,252,0.7)]" />
            <span className="w-[1.5px] h-2 bg-cyan-200/90" />
          </div>
        </div>

        <div className="text-right shrink-0">
          <div className="text-[9px] font-mono-sci uppercase tracking-widest text-slate-500">
            MAGNIFICATION
          </div>
          <div className="font-mono-sci text-sm font-semibold text-white leading-tight">
            {magLabel}
          </div>
        </div>
      </div>

      {/* Bottom row: Interactive Logarithmic Zoom Scrub Bar (L0 -> L5) */}
      <div className="mt-2.5 pt-2 border-t border-white/8">
        <div
          ref={barRef}
          onPointerDown={(e) => {
            dragging.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            scrubFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (dragging.current) scrubFromClientX(e.clientX);
          }}
          onPointerUp={() => {
            dragging.current = false;
          }}
          title="拖动快速潜行（1× 至 1,000,000×）"
          className="relative h-4 flex items-center cursor-ew-resize group"
        >
          {/* Track */}
          <div className="w-full h-1.5 rounded-full bg-slate-800/90 border border-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-sky-400 to-violet-400"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {/* Thumb */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white border-2 border-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.85)] group-hover:scale-125 transition-transform"
            style={{ left: `${progressPct}%` }}
          />
        </div>

        {/* LOD Ticks */}
        <div className="flex justify-between mt-0.5 text-[9px] font-mono-sci text-slate-500">
          {LOD_TICKS.map((lbl, idx) => (
            <button
              key={lbl}
              type="button"
              onClick={() => onScrubZoom(idx === 5 ? 5.3 : idx * 1.05)}
              className={`hover:text-cyan-300 transition-colors cursor-pointer ${
                Math.floor(zoomExp) === idx ? 'text-cyan-300 font-semibold' : ''
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
