import { clamp, easeInOutCubic, lerp } from './math';
import type { CameraState } from './types';

export const MIN_ZOOM_EXP = 0.0;
export const MAX_ZOOM_EXP = 6.0;

interface AutopilotFlight {
  startX: number;
  startY: number;
  startZoom: number;
  endX: number;
  endY: number;
  endZoom: number;
  /** Peak pull-back zoom exponent at midpoint for cinematic overview */
  peakZoom: number;
  elapsed: number;
  duration: number;
  onArrive?: () => void;
}

/**
 * 64-bit double precision Logarithmic Camera Controller
 * Supports:
 * - Zoom-to-cursor with smooth damping (preserving exact world point under cursor)
 * - Inertial drag panning
 * - Smooth parabolic Autopilot flight curves (pull-back -> glide -> dive)
 */
export class LogCamera {
  public x = 5.5;
  public y = 1.8;
  public zoomExp = 0;

  private targetX = 5.5;
  private targetY = 1.8;
  private targetZoomExp = 0;

  // Velocity for subtle inertial pan release
  private velWorldX = 0;
  private velWorldY = 0;
  private isDragging = false;

  // Active autopilot flight
  private flight: AutopilotFlight | null = null;

  public getState(): CameraState {
    return { x: this.x, y: this.y, zoomExp: this.zoomExp };
  }

  public getBasePxPerMm(viewportW: number, viewportH: number): number {
    // At zoomExp=0 (1x), full composition sits gracefully clear of the HUD & right lab panel
    return Math.min(viewportW / 138, viewportH / 88);
  }

  public getPxPerMm(viewportW: number, viewportH: number, zoomExp = this.zoomExp): number {
    return this.getBasePxPerMm(viewportW, viewportH) * Math.pow(10, zoomExp);
  }

  public screenToWorld(
    sx: number,
    sy: number,
    viewportW: number,
    viewportH: number
  ): { x: number; y: number } {
    const pxPerMm = this.getPxPerMm(viewportW, viewportH);
    return {
      x: this.x + (sx - viewportW * 0.5) / pxPerMm,
      y: this.y + (sy - viewportH * 0.5) / pxPerMm,
    };
  }

  public worldToScreen(
    wx: number,
    wy: number,
    viewportW: number,
    viewportH: number
  ): { x: number; y: number } {
    const pxPerMm = this.getPxPerMm(viewportW, viewportH);
    return {
      x: viewportW * 0.5 + (wx - this.x) * pxPerMm,
      y: viewportH * 0.5 + (wy - this.y) * pxPerMm,
    };
  }

  public cancelAutopilot(): void {
    this.flight = null;
  }

  public isAutopilotActive(): boolean {
    return this.flight !== null;
  }

  /** Zoom-to-cursor: updates targetZoomExp while pivoting smoothly around screen point (sx, sy) */
  public zoomAtScreenPoint(
    deltaZoomExp: number,
    sx: number,
    sy: number,
    viewportW: number,
    viewportH: number
  ): void {
    this.cancelAutopilot();
    this.velWorldX = 0;
    this.velWorldY = 0;

    const oldTargetZoom = this.targetZoomExp;
    const newTargetZoom = clamp(oldTargetZoom + deltaZoomExp, MIN_ZOOM_EXP, MAX_ZOOM_EXP);
    if (Math.abs(newTargetZoom - oldTargetZoom) < 1e-7) return;

    // Anchor the world coordinate currently under (sx, sy) at the target projection
    const oldScale = this.getPxPerMm(viewportW, viewportH, oldTargetZoom);
    const newScale = this.getPxPerMm(viewportW, viewportH, newTargetZoom);
    const offsetX = sx - viewportW * 0.5;
    const offsetY = sy - viewportH * 0.5;

    const anchorWorldX = this.targetX + offsetX / oldScale;
    const anchorWorldY = this.targetY + offsetY / oldScale;

    this.targetZoomExp = newTargetZoom;
    this.targetX = clamp(anchorWorldX - offsetX / newScale, -64, 64);
    this.targetY = clamp(anchorWorldY - offsetY / newScale, -44, 44);
  }

  /** Directly set zoom exponent (used by the bottom logarithmic scrub bar) */
  public setZoomExpDirect(newZoomExp: number): void {
    this.cancelAutopilot();
    this.targetZoomExp = clamp(newZoomExp, MIN_ZOOM_EXP, MAX_ZOOM_EXP);
  }

  /** Instantly pan camera center to world coordinate (used by minimap click/drag) */
  public panToWorld(wx: number, wy: number): void {
    this.cancelAutopilot();
    this.velWorldX = 0;
    this.velWorldY = 0;
    this.targetX = clamp(wx, -60, 60);
    this.targetY = clamp(wy, -40, 40);
  }

  public startDrag(): void {
    this.cancelAutopilot();
    this.isDragging = true;
    this.velWorldX = 0;
    this.velWorldY = 0;
  }

  public dragByPixels(dxPx: number, dyPx: number, viewportW: number, viewportH: number): void {
    const pxPerMm = this.getPxPerMm(viewportW, viewportH);
    const dxW = -dxPx / pxPerMm;
    const dyW = -dyPx / pxPerMm;
    this.x = clamp(this.x + dxW, -64, 64);
    this.y = clamp(this.y + dyW, -44, 44);
    this.targetX = this.x;
    this.targetY = this.y;
    // Exponential moving average for smooth flick inertia
    this.velWorldX = this.velWorldX * 0.55 + dxW * 26;
    this.velWorldY = this.velWorldY * 0.55 + dyW * 26;
  }

  public endDrag(): void {
    this.isDragging = false;
  }

  /** Double-click quick zoom toward cursor */
  public quickZoomAt(sx: number, sy: number, viewportW: number, viewportH: number): void {
    const world = this.screenToWorld(sx, sy, viewportW, viewportH);
    const nextZoom =
      this.zoomExp >= MAX_ZOOM_EXP - 0.15 ? 0 : Math.min(MAX_ZOOM_EXP, this.zoomExp + 0.9);
    this.flyTo(world.x, world.y, nextZoom, 0.85);
  }

  /**
   * Smooth cinematic Autopilot flight:
   * Automatically pulls out slightly when traversing laterally across distant structures,
   * then gracefully dives into the exact target coordinate and zoom level.
   */
  public flyTo(
    endX: number,
    endY: number,
    endZoom: number,
    customDuration?: number,
    onArrive?: () => void
  ): void {
    const clampedEndZoom = clamp(endZoom, MIN_ZOOM_EXP, MAX_ZOOM_EXP);
    const dist = Math.hypot(endX - this.x, endY - this.y);
    const zoomDelta = Math.abs(clampedEndZoom - this.zoomExp);

    // Compute a graceful pull-back zoom level based on lateral travel distance
    let peakZoom = Math.min(this.zoomExp, clampedEndZoom);
    if (dist > 0.08) {
      // Roughly choose a zoom where the travel span fits inside view
      const requiredOverviewZoom = clamp(Math.log10(38 / Math.max(dist, 0.001)), 0, 5.2);
      peakZoom = Math.min(peakZoom, requiredOverviewZoom);
    }

    const autoDuration = clamp(
      0.95 + zoomDelta * 0.16 + (dist > 3 ? 0.35 : dist > 0.2 ? 0.18 : 0),
      0.85,
      1.85
    );

    this.velWorldX = 0;
    this.velWorldY = 0;
    this.flight = {
      startX: this.x,
      startY: this.y,
      startZoom: this.zoomExp,
      endX: clamp(endX, -60, 60),
      endY: clamp(endY, -40, 40),
      endZoom: clampedEndZoom,
      peakZoom,
      elapsed: 0,
      duration: customDuration ?? autoDuration,
      onArrive,
    };
  }

  /** Step simulation every frame */
  public update(dt: number): void {
    const safeDt = Math.min(dt, 0.05);

    if (this.flight) {
      const f = this.flight;
      f.elapsed += safeDt;
      const rawT = clamp(f.elapsed / f.duration, 0, 1);
      const t = easeInOutCubic(rawT);

      // Quadratic Bezier curve in zoomExp space for smooth pull-back then dive
      // Control point pulls smoothly toward peakZoom
      const midCtrlZoom =
        f.peakZoom < Math.min(f.startZoom, f.endZoom) - 0.05
          ? 2 * f.peakZoom - 0.5 * (f.startZoom + f.endZoom)
          : 0.5 * (f.startZoom + f.endZoom);
      const oneMinusT = 1 - t;
      this.zoomExp = clamp(
        oneMinusT * oneMinusT * f.startZoom +
          2 * oneMinusT * t * midCtrlZoom +
          t * t * f.endZoom,
        MIN_ZOOM_EXP,
        MAX_ZOOM_EXP
      );

      // Weight lateral movement so most lateral travel happens while zoomed out
      // Using magnification-aware interpolation prevents apparent speed surges when deeply zoomed!
      const s0 = Math.pow(10, -f.startZoom);
      const s1 = Math.pow(10, -f.endZoom);
      let posT = t;
      if (Math.abs(s1 - s0) > 1e-7 && Math.abs(f.endZoom - f.startZoom) > 0.35) {
        // Blend between linear ease and scale-weighted curve for natural dive into target
        const invCur = Math.pow(10, -this.zoomExp);
        const scaleProgress = clamp((s0 - invCur) / (s0 - s1), 0, 1);
        posT = lerp(t, scaleProgress, 0.45);
      }

      this.x = lerp(f.startX, f.endX, posT);
      this.y = lerp(f.startY, f.endY, posT);
      this.targetX = this.x;
      this.targetY = this.y;
      this.targetZoomExp = this.zoomExp;

      if (rawT >= 1) {
        this.x = f.endX;
        this.y = f.endY;
        this.zoomExp = f.endZoom;
        this.targetX = f.endX;
        this.targetY = f.endY;
        this.targetZoomExp = f.endZoom;
        const cb = f.onArrive;
        this.flight = null;
        cb?.();
      }
      return;
    }

    // Apply flick inertia when not dragging
    if (!this.isDragging && (Math.abs(this.velWorldX) > 1e-8 || Math.abs(this.velWorldY) > 1e-8)) {
      this.targetX = clamp(this.targetX + this.velWorldX * safeDt, -64, 64);
      this.targetY = clamp(this.targetY + this.velWorldY * safeDt, -44, 44);
      const decay = Math.exp(-8.5 * safeDt);
      this.velWorldX *= decay;
      this.velWorldY *= decay;
    }

    // Exponential damping toward target camera state
    const damp = 1 - Math.exp(-11.5 * safeDt);
    this.zoomExp = lerp(this.zoomExp, this.targetZoomExp, damp);
    this.x = lerp(this.x, this.targetX, damp);
    this.y = lerp(this.y, this.targetY, damp);
  }
}
