import React, { useEffect, useRef } from 'react';
import { LogCamera } from '../engine/camera';
import { preloadMicroAssets } from '../engine/imagePipeline';
import { computeLodWeights } from '../engine/lod';
import { clamp, smoothstep } from '../engine/math';
import { drawModeBackdrop, drawModePostOverlay } from '../engine/palette';
import type { CameraState, ImagingMode, LabControls, RegionId, RenderFrameContext } from '../engine/types';
import { detectRegion } from '../engine/world';
import { renderDewdrops } from '../renderers/dewdropRenderer';
import { renderMorphoButterfly } from '../renderers/insectRenderer';
import { renderPlantLeaf } from '../renderers/plantRenderer';

export interface HudTelemetry {
  camera: CameraState;
  pxPerMm: number;
  region: RegionId;
}

interface MicroCanvasProps {
  cameraRef: React.MutableRefObject<LogCamera>;
  mode: ImagingMode;
  controls: LabControls;
  onTelemetry: (t: HudTelemetry) => void;
  onUserInteract: () => void;
  onAudioTick: (zoomExp: number, lightIntensity: number) => void;
}

const REGION_HOVER_HINT: Record<RegionId, string> = {
  leaf: '植物叶片 · 滚轮潜行探索气孔与叶绿体',
  butterfly_wing: '蓝闪蝶翅翼 · 滚轮潜行探索纳米光子晶体',
  butterfly_eye: '蓝闪蝶复眼 · 滚轮潜行探索六边形小眼',
  butterfly_head: '蓝闪蝶头部 · 滚轮潜行探索虹吸口器与复眼',
  dewdrop: '清晨露珠 · 滚轮潜行探索硅藻与水熊虫',
  background: '',
};

export const MicroCanvas: React.FC<MicroCanvasProps> = ({
  cameraRef,
  mode,
  controls,
  onTelemetry,
  onUserInteract,
  onAudioTick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef(mode);
  const controlsRef = useRef(controls);
  const onTelemetryRef = useRef(onTelemetry);
  const onUserInteractRef = useRef(onUserInteract);
  const onAudioTickRef = useRef(onAudioTick);

  modeRef.current = mode;
  controlsRef.current = controls;
  onTelemetryRef.current = onTelemetry;
  onUserInteractRef.current = onUserInteract;
  onAudioTickRef.current = onAudioTick;

  useEffect(() => {
    preloadMicroAssets();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };
    resize();
    window.addEventListener('resize', resize);

    // Pointer & multi-touch pinch tracking
    const activePointers = new Map<number, { x: number; y: number }>();
    let lastPinchDist = 0;
    let lastPinchCenter: { x: number; y: number } | null = null;
    let dragPointerId: number | null = null;
    let lastDragPos = { x: 0, y: 0 };
    let hoverScreen = { x: -1000, y: -1000, inside: false };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      // Smooth normalized wheel delta (supports trackpads and notched mice seamlessly)
      const deltaNorm =
        e.deltaMode === 1 ? e.deltaY * 28 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      const deltaZoomExp = clamp(-deltaNorm * 0.00145, -0.55, 0.55);
      cameraRef.current.zoomAtScreenPoint(deltaZoomExp, sx, sy, width, height);
      onUserInteractRef.current();
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      canvas.setPointerCapture(e.pointerId);
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      activePointers.set(e.pointerId, { x: px, y: py });

      if (activePointers.size === 1) {
        dragPointerId = e.pointerId;
        lastDragPos = { x: px, y: py };
        cameraRef.current.startDrag();
        onUserInteractRef.current();
      } else if (activePointers.size === 2) {
        // Transition to dual-finger pinch-to-zoom
        dragPointerId = null;
        cameraRef.current.endDrag();
        const pts = Array.from(activePointers.values());
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        lastPinchCenter = {
          x: (pts[0].x + pts[1].x) * 0.5,
          y: (pts[0].y + pts[1].y) * 0.5,
        };
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      hoverScreen = { x: px, y: py, inside: true };

      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: px, y: py });

      if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const center = {
          x: (pts[0].x + pts[1].x) * 0.5,
          y: (pts[0].y + pts[1].y) * 0.5,
        };
        if (lastPinchDist > 8 && dist > 8) {
          const deltaExp = Math.log10(dist / lastPinchDist);
          cameraRef.current.zoomAtScreenPoint(deltaExp, center.x, center.y, width, height);
        }
        if (lastPinchCenter) {
          cameraRef.current.dragByPixels(
            center.x - lastPinchCenter.x,
            center.y - lastPinchCenter.y,
            width,
            height
          );
        }
        lastPinchDist = dist;
        lastPinchCenter = center;
      } else if (dragPointerId === e.pointerId) {
        const dx = px - lastDragPos.x;
        const dy = py - lastDragPos.y;
        cameraRef.current.dragByPixels(dx, dy, width, height);
        lastDragPos = { x: px, y: py };
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (dragPointerId === e.pointerId) {
        dragPointerId = null;
        cameraRef.current.endDrag();
      }
      if (activePointers.size < 2) {
        lastPinchDist = 0;
        lastPinchCenter = null;
      }
    };

    const handlePointerLeave = () => {
      hoverScreen.inside = false;
    };

    const handleDblClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      cameraRef.current.quickZoomAt(sx, sy, width, height);
      onUserInteractRef.current();
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointercancel', handlePointerUp);
    canvas.addEventListener('pointerleave', handlePointerLeave);
    canvas.addEventListener('dblclick', handleDblClick);

    // Main 60fps animation loop
    let rafId = 0;
    let lastTs = performance.now();
    let elapsedSec = 0;
    let lastHudPush = 0;

    const tick = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      elapsedSec += dt;

      const cam = cameraRef.current;
      cam.update(dt);

      const basePxPerMm = cam.getBasePxPerMm(width, height);
      const pxPerMm = cam.getPxPerMm(width, height);
      const camState = cam.getState();
      const curMode = modeRef.current;
      const curControls = controlsRef.current;
      const lod = computeLodWeights(camState.zoomExp);

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1) Optical Mode Backdrop
      drawModeBackdrop(
        ctx,
        width,
        height,
        curMode,
        curControls.lightIntensity / 100,
        camState.zoomExp,
        elapsedSec,
        curControls.lightAngle
      );

      // 2) Render 3 Symbiotic Realms in anatomical Z order:
      //    Leaf Blade -> Perched Morpho Butterfly -> Morning Dewdrops on Leaf
      const frame: RenderFrameContext = {
        ctx,
        width,
        height,
        dpr,
        basePxPerMm,
        pxPerMm,
        camera: camState,
        mode: curMode,
        controls: curControls,
        time: elapsedSec,
        dt,
      };

      renderPlantLeaf(frame, lod);
      renderMorphoButterfly(frame, lod);
      renderDewdrops(frame, lod);

      // 3) Optical Imaging Post-Pass (SEM detector grain + microscope vignette)
      drawModePostOverlay(ctx, width, height, curMode, elapsedSec);

      // 4) Ultra-subtle interactive hover scientific reticle at macro L0 so users feel clickable/zoomable hotspots
      if (hoverScreen.inside && camState.zoomExp < 0.72 && activePointers.size === 0) {
        const hw = cam.screenToWorld(hoverScreen.x, hoverScreen.y, width, height);
        const hRegion = detectRegion(hw.x, hw.y);
        const hint = REGION_HOVER_HINT[hRegion];
        if (hint) {
          const reticleAlpha = smoothstep(0.72, 0.25, camState.zoomExp) * 0.85;
          ctx.save();
          ctx.globalAlpha = reticleAlpha;
          ctx.strokeStyle =
            curMode === 'sem' ? 'rgba(240, 248, 255, 0.65)' : 'rgba(125, 226, 255, 0.7)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(hoverScreen.x, hoverScreen.y, 14, 0, Math.PI * 2);
          ctx.stroke();

          // Tiny floating tooltip pill beside cursor
          ctx.font = '500 11px "Inter", "PingFang SC", "Microsoft YaHei", sans-serif';
          const textW = ctx.measureText(hint).width;
          const padX = 10;
          const boxW = textW + padX * 2;
          const boxH = 24;
          const bx = clamp(hoverScreen.x + 18, 12, width - boxW - 12);
          const by = clamp(hoverScreen.y - 30, 68, height - 90);

          ctx.fillStyle = 'rgba(10, 15, 22, 0.78)';
          ctx.beginPath();
          ctx.roundRect(bx, by, boxW, boxH, 7);
          ctx.fill();
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.28)';
          ctx.stroke();

          ctx.fillStyle = '#e2f1ff';
          ctx.fillText(hint, bx + padX, by + 16);
          ctx.restore();
        }
      }

      ctx.restore();

      // Update Web Audio engine smoothly every frame if enabled
      onAudioTickRef.current(camState.zoomExp, curControls.lightIntensity);

      // Push React HUD telemetry at ~25Hz so React never burdens 60fps canvas rendering
      if (now - lastHudPush > 38) {
        lastHudPush = now;
        onTelemetryRef.current({
          camera: camState,
          pxPerMm,
          region: detectRegion(camState.x, camState.y),
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('wheel', handleWheel);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointercancel', handlePointerUp);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      canvas.removeEventListener('dblclick', handleDblClick);
    };
  }, [cameraRef]);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 w-full h-full block cursor-grab active:cursor-grabbing"
    />
  );
};
