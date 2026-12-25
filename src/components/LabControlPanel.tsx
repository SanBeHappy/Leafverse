import React, { useMemo, useRef, useState } from 'react';
import { ChevronRight, Compass, Crosshair, Focus, SlidersHorizontal, SunMedium } from 'lucide-react';
import {
  BUTTERFLY_ORIGIN,
  DEWDROPS,
  LEAF_LEN,
  LEAF_U_MIN,
  butterflyLocalToWorld,
  leafHalfWidth,
  leafLocalToWorld,
  leafMidribV,
} from '../engine/world';
import type { CameraState, LabControls } from '../engine/types';

interface LabControlPanelProps {
  controls: LabControls;
  onChange: (next: Partial<LabControls>) => void;
  camera: CameraState;
  onMinimapNavigate: (wx: number, wy: number) => void;
}

// World bounds represented by the Micro-Radar Minimap (in mm)
const MAP_MIN_X = -58;
const MAP_MAX_X = 52;
const MAP_MIN_Y = -34;
const MAP_MAX_Y = 34;
const MAP_W = 204;
const MAP_H = 126;

function worldToMap(wx: number, wy: number): { x: number; y: number } {
  return {
    x: ((wx - MAP_MIN_X) / (MAP_MAX_X - MAP_MIN_X)) * MAP_W,
    y: ((wy - MAP_MIN_Y) / (MAP_MAX_Y - MAP_MIN_Y)) * MAP_H,
  };
}

function mapToWorld(mx: number, my: number): { x: number; y: number } {
  return {
    x: MAP_MIN_X + (mx / MAP_W) * (MAP_MAX_X - MAP_MIN_X),
    y: MAP_MIN_Y + (my / MAP_H) * (MAP_MAX_Y - MAP_MIN_Y),
  };
}

export const LabControlPanel: React.FC<LabControlPanelProps> = ({
  controls,
  onChange,
  camera,
  onMinimapNavigate,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingMap = useRef(false);

  // Show Micro-Radar Minimap automatically when magnification > 50× (zoomExp > log10(50) ≈ 1.699)
  const showMinimap = camera.zoomExp > 1.699;

  // Precompute crisp SVG silhouette path for the leaf & butterfly in minimap coordinates
  const { leafPath, butterflyWingsPath } = useMemo(() => {
    const pts: string[] = [];
    const samples = 44;
    for (let i = 0; i <= samples; i++) {
      const u = LEAF_U_MIN + (i / samples) * LEAF_LEN;
      const w = leafLocalToWorld(u, leafMidribV(u) - leafHalfWidth(u));
      const m = worldToMap(w.x, w.y);
      pts.push(`${i === 0 ? 'M' : 'L'}${m.x.toFixed(1)},${m.y.toFixed(1)}`);
    }
    for (let i = samples; i >= 0; i--) {
      const u = LEAF_U_MIN + (i / samples) * LEAF_LEN;
      const w = leafLocalToWorld(u, leafMidribV(u) + leafHalfWidth(u));
      const m = worldToMap(w.x, w.y);
      pts.push(`L${m.x.toFixed(1)},${m.y.toFixed(1)}`);
    }
    pts.push('Z');

    // Simple crisp symmetric butterfly wing outline for radar map
    const bfPts = [
      [0, -6],
      [19, -11],
      [16, 1],
      [13, 8],
      [7, 13],
      [0, 6],
      [-7, 13],
      [-13, 8],
      [-16, 1],
      [-19, -11],
    ];
    const bfPath =
      bfPts
        .map(([bx, by], idx) => {
          const w = butterflyLocalToWorld(bx, by);
          const m = worldToMap(w.x, w.y);
          return `${idx === 0 ? 'M' : 'L'}${m.x.toFixed(1)},${m.y.toFixed(1)}`;
        })
        .join(' ') + ' Z';

    return { leafPath: pts.join(' '), butterflyWingsPath: bfPath };
  }, []);

  const handleMapPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * MAP_W;
    const my = ((e.clientY - rect.top) / rect.height) * MAP_H;
    const w = mapToWorld(mx, my);
    onMinimapNavigate(w.x, w.y);
  };

  const reticle = worldToMap(camera.x, camera.y);
  const bfCenter = worldToMap(BUTTERFLY_ORIGIN.x, BUTTERFLY_ORIGIN.y);

  const zPlaneLabel =
    controls.zFocus < 35
      ? '角质层 / 表皮'
      : controls.zFocus < 68
        ? '过渡焦平面'
        : '叶肉 / 类囊体';

  return (
    <aside className="fixed right-4 top-20 z-30 flex flex-col items-end gap-2.5 pointer-events-none">
      {/* Main Collapsible Laboratory Panel */}
      <div
        className={`pointer-events-auto glass-panel rounded-2xl transition-all duration-300 overflow-hidden ${
          collapsed ? 'w-11' : 'w-64'
        }`}
      >
        {/* Header Bar */}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="w-full flex items-center justify-between px-3 py-2.5 text-xs font-medium text-slate-200 hover:bg-white/5 transition-colors cursor-pointer"
          title={collapsed ? '展开微观实验台' : '折叠微观实验台'}
        >
          <span className="flex items-center gap-2 shrink-0">
            <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-300" />
            {!collapsed && (
              <span className="tracking-wider text-[11px] font-semibold text-slate-100">
                微观实验台
              </span>
            )}
          </span>
          {!collapsed && (
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 transition-transform" />
          )}
        </button>

        {!collapsed && (
          <div className="px-3.5 pb-3.5 pt-1 space-y-3.5 border-t border-white/8">
            {/* 1. Light Intensity */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 text-slate-300">
                  <SunMedium className="w-3.5 h-3.5 text-amber-300" />
                  光照强度
                </span>
                <span className="font-mono-sci text-amber-200">{Math.round(controls.lightIntensity)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={controls.lightIntensity}
                onChange={(e) => onChange({ lightIntensity: Number(e.target.value) })}
                className="sci-slider"
                aria-label="光照强度"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>暗适应 · 气孔闭合</span>
                <span>光合峰值</span>
              </div>
            </div>

            {/* 2. Light Incidence Angle */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 text-slate-300">
                  <Compass className="w-3.5 h-3.5 text-sky-300" />
                  光源入射角
                </span>
                <span className="font-mono-sci text-sky-200">
                  {controls.lightAngle > 0 ? `+${Math.round(controls.lightAngle)}°` : `${Math.round(controls.lightAngle)}°`}
                </span>
              </div>
              <input
                type="range"
                min={-60}
                max={60}
                step={1}
                value={controls.lightAngle}
                onChange={(e) => onChange({ lightAngle: Number(e.target.value) })}
                className="sci-slider"
                aria-label="光源入射角"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>-60° 靛紫</span>
                <span>0° 闪蓝</span>
                <span>+60° 碧青</span>
              </div>
            </div>

            {/* 3. Z-Axis Fine Focus */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 text-slate-300">
                  <Focus className="w-3.5 h-3.5 text-emerald-300" />
                  Z 轴微调焦距
                </span>
                <span className="font-mono-sci text-emerald-200 text-[10px]">{zPlaneLabel}</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={controls.zFocus}
                onChange={(e) => onChange({ zFocus: Number(e.target.value) })}
                className="sci-slider"
                aria-label="Z 轴微调焦距"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>表皮 / 蜡质乳突</span>
                <span>叶肉 / 类囊体</span>
              </div>
            </div>

            {/* 4. Micro-Radar Minimap (Auto-appears when magnification > 50×) */}
            {showMinimap && (
              <div className="pt-2.5 border-t border-white/10 space-y-1.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="flex items-center gap-1 text-cyan-300 font-mono-sci tracking-wider">
                    <Crosshair className="w-3 h-3" />
                    MICRO-RADAR · 定位雷达
                  </span>
                  <span className="text-slate-500">点击跳转</span>
                </div>
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${MAP_W} ${MAP_H}`}
                  onPointerDown={(e) => {
                    draggingMap.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    handleMapPointer(e);
                  }}
                  onPointerMove={(e) => {
                    if (draggingMap.current) handleMapPointer(e);
                  }}
                  onPointerUp={() => {
                    draggingMap.current = false;
                  }}
                  className="w-full h-auto rounded-lg bg-[#050b12]/90 border border-cyan-500/20 cursor-crosshair block"
                >
                  {/* Subtle radar grid */}
                  <line x1={MAP_W / 2} y1={0} x2={MAP_W / 2} y2={MAP_H} stroke="rgba(56,189,248,0.08)" strokeWidth="1" />
                  <line x1={0} y1={MAP_H / 2} x2={MAP_W} y2={MAP_H / 2} stroke="rgba(56,189,248,0.08)" strokeWidth="1" />

                  {/* Leaf silhouette */}
                  <path
                    d={leafPath}
                    fill="rgba(34, 197, 94, 0.22)"
                    stroke="rgba(74, 222, 128, 0.6)"
                    strokeWidth="1.1"
                  />

                  {/* Morpho butterfly silhouette */}
                  <path
                    d={butterflyWingsPath}
                    fill="rgba(56, 189, 248, 0.34)"
                    stroke="rgba(125, 211, 252, 0.78)"
                    strokeWidth="1"
                  />
                  <circle cx={bfCenter.x} cy={bfCenter.y} r="1.6" fill="#e0f2fe" />

                  {/* Dewdrops */}
                  {DEWDROPS.map((d) => {
                    const p = worldToMap(d.x, d.y);
                    const r = Math.max(2.2, (d.radius / (MAP_MAX_X - MAP_MIN_X)) * MAP_W);
                    return (
                      <circle
                        key={d.id}
                        cx={p.x}
                        cy={p.y}
                        r={r}
                        fill="rgba(165, 243, 252, 0.35)"
                        stroke="rgba(165, 243, 252, 0.85)"
                        strokeWidth="0.9"
                      />
                    );
                  })}

                  {/* Live Viewport Crosshair Reticle */}
                  <g>
                    <line
                      x1={reticle.x - 10}
                      y1={reticle.y}
                      x2={reticle.x + 10}
                      y2={reticle.y}
                      stroke="#38bdf8"
                      strokeWidth="1"
                      strokeOpacity="0.85"
                    />
                    <line
                      x1={reticle.x}
                      y1={reticle.y - 10}
                      x2={reticle.x}
                      y2={reticle.y + 10}
                      stroke="#38bdf8"
                      strokeWidth="1"
                      strokeOpacity="0.85"
                    />
                    <circle
                      cx={reticle.x}
                      cy={reticle.y}
                      r="4.2"
                      fill="none"
                      stroke="#7dd3fc"
                      strokeWidth="1.2"
                    />
                    <circle cx={reticle.x} cy={reticle.y} r="1.4" fill="#ffffff" />
                  </g>
                </svg>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
