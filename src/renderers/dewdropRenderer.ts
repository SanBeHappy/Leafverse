import { DEWDROPS, TARDIGRADE_ANCHOR, type DewdropAnchor } from '../engine/world';
import { getRaytracedDewdropSprite } from '../engine/dewdropOptics';
import type { LodWeights } from '../engine/lod';
import { clamp, hash1D, hash2D, lerp, smoothstep } from '../engine/math';
import { getHdAsset, type AssetKey } from '../engine/imagePipeline';
import type { ImagingMode, RenderFrameContext } from '../engine/types';

/**
 * Main entry point for Path C: Photorealistic Morning Dewdrops & Micro-Ecosystem
 */
export function renderDewdrops(frame: RenderFrameContext, lod: LodWeights): void {
  const { width, height, camera, pxPerMm } = frame;
  const halfDiagMm = Math.hypot(width * 0.5, height * 0.5) / pxPerMm;

  for (const drop of DEWDROPS) {
    const distMm = Math.hypot(camera.x - drop.x, camera.y - drop.y);
    if (distMm > drop.radius * 1.4 + halfDiagMm) continue;
    renderSingleDewdrop(frame, drop, lod, distMm, halfDiagMm);
  }
}

function renderSingleDewdrop(
  frame: RenderFrameContext,
  drop: DewdropAnchor,
  lod: LodWeights,
  distMm: number,
  halfDiagMm: number
): void {
  const { ctx, width, height, camera, pxPerMm, controls } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const light01 = controls.lightIntensity / 100;

  const sx = halfW + (drop.x - camera.x) * pxPerMm;
  const sy = halfH + (drop.y - camera.y) * pxPerMm;
  const rPx = drop.radius * pxPerMm;
  const isDeepInside = distMm + halfDiagMm < drop.radius * 0.96 && camera.zoomExp > 1.8;

  // 1) L0-L1 Photorealistic Optical Glass-Lens Dewdrop Shell
  const shellVis = Math.max(lod.L0, lod.L1, lod.L2 * 0.3);
  if (shellVis > 0.005 && !isDeepInside) {
    renderDewdropShellL0L1(frame, drop, sx, sy, rPx, shellVis, lod.L1, light01);
  }

  // 2) Interior Microscopic Aquatic Ecosystem (L2-L3) & Ultrastructure (L4-L5)
  const interiorNeed =
    lod.L2 > 0.008 || lod.L3 > 0.008 || lod.L4 > 0.008 || lod.L5 > 0.008;
  if (!interiorNeed || rPx < 24) return;

  ctx.save();
  if (!isDeepInside) {
    ctx.beginPath();
    ctx.arc(sx, sy, rPx * 0.99, 0, Math.PI * 2);
    ctx.clip();
  }

  const waterBgAlpha = clamp(lod.L2 * 0.9 + lod.L3 + lod.L4 + lod.L5, 0, 1);
  if (waterBgAlpha > 0.01) {
    renderAquaticBackdrop(frame, waterBgAlpha, light01);
  }

  const ecoVis = clamp(lod.L2 + lod.L3 * 0.95 + lod.L4 * 0.25, 0, 1);
  if (ecoVis > 0.01) {
    renderAquaticEcosystemL2L3(frame, drop, ecoVis, light01);
  }

  const nanoVis = clamp(lod.L4 * 0.78 + lod.L5, 0, 1);
  if (nanoVis > 0.01 && camera.zoomExp > 3.95) {
    const rimFactor = smoothstep(drop.radius * 0.68, drop.radius * 0.86, distMm);
    const waterMolAlpha = nanoVis * (1 - rimFactor * 0.85);
    const pollenAlpha = nanoVis * rimFactor;

    if (waterMolAlpha > 0.01) {
      renderWaterHydrogenBondNetworkL5(frame, drop, waterMolAlpha, light01);
    }
    if (pollenAlpha > 0.01) {
      renderPollenExineSpinesL4L5(frame, drop, pollenAlpha, light01);
    }
  }

  ctx.restore();

  // Subtle darkfield refractive meniscus ring during L1->L2 dive
  if (!isDeepInside && lod.L2 > 0.05 && lod.L2 < 0.95) {
    ctx.save();
    ctx.globalAlpha = lod.L2 * 0.35;
    ctx.beginPath();
    ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1.5, rPx * 0.016);
    ctx.strokeStyle =
      frame.mode === 'sem'
        ? 'rgba(235, 244, 255, 0.7)'
        : frame.mode === 'fluorescence'
          ? 'rgba(72, 245, 255, 0.6)'
          : 'rgba(190, 242, 245, 0.5)';
    ctx.stroke();
    ctx.restore();
  }
}

// ============================================================
// L0-L1: PHOTOREALISTIC OPTICAL REFRACTIVE WATER DROP + CAUSTIC FOCAL GLOW
// ============================================================
function renderDewdropShellL0L1(
  frame: RenderFrameContext,
  drop: DewdropAnchor,
  sx: number,
  sy: number,
  rPx: number,
  alpha: number,
  l1Alpha: number,
  light01: number
): void {
  const { ctx, mode, controls } = frame;
  const lightRad = (controls.lightAngle * Math.PI) / 180;
  const lx = Math.sin(lightRad);
  const ly = -Math.cos(lightRad);

  ctx.save();
  ctx.globalAlpha = alpha;

  // 1) Realistic Contact Shadow + Focused Convex-Lens Refracted Caustic Bright Spot!
  if (mode !== 'fluorescence') {
    const shX = sx - lx * rPx * 0.34;
    const shY = sy - ly * rPx * 0.34 + rPx * 0.12;
    const shadowGrad = ctx.createRadialGradient(shX, shY, rPx * 0.3, shX, shY, rPx * 1.24);
    shadowGrad.addColorStop(0, 'rgba(1, 8, 5, 0.78)');
    shadowGrad.addColorStop(0.55, 'rgba(1, 10, 6, 0.44)');
    shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shadowGrad;
    ctx.beginPath();
    ctx.arc(shX, shY, rPx * 1.24, 0, Math.PI * 2);
    ctx.fill();

    // Intense crisp emerald-golden focused caustic pool projected inside the shadow
    if (mode === 'brightfield') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const cx = sx - lx * rPx * 0.72;
      const cy = sy - ly * rPx * 0.72 + rPx * 0.06;
      const caust = ctx.createRadialGradient(cx, cy, 0, cx, cy, rPx * 0.54);
      caust.addColorStop(0, `rgba(232, 255, 178, ${0.8 * light01})`);
      caust.addColorStop(0.32, `rgba(154, 236, 128, ${0.42 * light01})`);
      caust.addColorStop(0.68, `rgba(74, 178, 92, ${0.14 * light01})`);
      caust.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = caust;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rPx * 0.52, rPx * 0.32, lightRad, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // 2) 3D Snell-Raytraced Crystal Water Droplet refracting the ACTUAL real leaf pixels underneath!
  const hdLeaf = getHdAsset('leafWhole', mode);
  const raytracedDrop = hdLeaf
    ? getRaytracedDewdropSprite(drop, hdLeaf, mode, controls.lightAngle)
    : null;

  if (raytracedDrop) {
    ctx.save();
    const exp = mode === 'sem' ? lerp(0.82, 1.18, light01) : lerp(0.68, 1.22, light01);
    if (Math.abs(exp - 1) > 0.03) {
      ctx.filter = `brightness(${exp.toFixed(2)})`;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const dSize = rPx * 2.04;
    ctx.drawImage(raytracedDrop, sx - dSize * 0.5, sy - dSize * 0.5, dSize, dSize);
    ctx.filter = 'none';
    ctx.restore();
  } else {
    // Fallback while leafWhole decodes
    ctx.save();
    ctx.beginPath();
    ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
    ctx.clip();

    if (mode === 'brightfield') {
      const lensGrad = ctx.createRadialGradient(
        sx - lx * rPx * 0.42,
        sy - ly * rPx * 0.42,
        rPx * 0.04,
        sx,
        sy,
        rPx * 1.05
      );
      lensGrad.addColorStop(0, `rgba(210, 255, 212, ${0.42 + light01 * 0.32})`);
      lensGrad.addColorStop(0.38, `rgba(108, 188, 146, ${0.18 + light01 * 0.14})`);
      lensGrad.addColorStop(0.76, 'rgba(12, 42, 32, 0.36)');
      lensGrad.addColorStop(0.93, 'rgba(4, 18, 14, 0.62)');
      lensGrad.addColorStop(1, `rgba(185, 245, 228, ${0.45 + light01 * 0.25})`);
      ctx.fillStyle = lensGrad;
      ctx.fillRect(sx - rPx, sy - rPx, rPx * 2, rPx * 2);
    } else if (mode === 'fluorescence') {
      const bodyGrad = ctx.createRadialGradient(sx, sy, rPx * 0.08, sx, sy, rPx);
      bodyGrad.addColorStop(0, 'rgba(6, 28, 42, 0.38)');
      bodyGrad.addColorStop(0.78, 'rgba(14, 98, 132, 0.28)');
      bodyGrad.addColorStop(1, 'rgba(72, 245, 255, 0.72)');
      ctx.fillStyle = bodyGrad;
      ctx.fillRect(sx - rPx, sy - rPx, rPx * 2, rPx * 2);
    } else {
      const bodyGrad = ctx.createRadialGradient(
        sx + lx * rPx * 0.34,
        sy + ly * rPx * 0.34,
        rPx * 0.05,
        sx,
        sy,
        rPx
      );
      bodyGrad.addColorStop(0, '#f2f7fd');
      bodyGrad.addColorStop(0.42, '#7d8795');
      bodyGrad.addColorStop(0.84, '#242a32');
      bodyGrad.addColorStop(1, '#e6eef8');
      ctx.fillStyle = bodyGrad;
      ctx.fillRect(sx - rPx, sy - rPx, rPx * 2, rPx * 2);
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
    ctx.lineWidth = clamp(rPx * 0.018, 0.7, 1.8);
    ctx.strokeStyle =
      mode === 'sem'
        ? 'rgba(242, 248, 255, 0.8)'
        : mode === 'fluorescence'
          ? 'rgba(78, 245, 255, 0.72)'
          : 'rgba(18, 52, 42, 0.42)';
    ctx.stroke();
  }

  // 3) Clinging golden pollen grains appear crisp in close-up L1 so L0 macro stays spotless
  if (rPx > 18 && l1Alpha > 0.1) {
    const pollenAlpha = clamp(l1Alpha * 0.9, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha * pollenAlpha;
    for (let p = 0; p < drop.pollenCount; p++) {
      const ang = hash1D(drop.seed * 19 + p, 17) * Math.PI * 2;
      const distF = 0.85 + hash1D(drop.seed * 23 + p, 29) * 0.2;
      const px = sx + Math.cos(ang) * rPx * distF;
      const py = sy + Math.sin(ang) * rPx * distF;
      const pr = Math.max(1.5, (0.042 + hash1D(drop.seed + p, 31) * 0.025) * frame.pxPerMm);
      drawRealisticPollenGrain(ctx, px, py, pr, mode, light01, drop.seed + p);
    }
    ctx.restore();
  }

  ctx.restore();
}

function drawRealisticPollenGrain(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  mode: ImagingMode,
  light01: number,
  seed: number
): void {
  const spikes = 12;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const ang = (i / (spikes * 2)) * Math.PI * 2 + (seed % 7) * 0.4;
    const rad = i % 2 === 0 ? r * 1.28 : r * 0.82;
    const vx = x + Math.cos(ang) * rad;
    const vy = y + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();

  const g = ctx.createRadialGradient(x - r * 0.28, y - r * 0.28, r * 0.08, x, y, r * 1.25);
  if (mode === 'sem') {
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.55, '#a4aebc');
    g.addColorStop(1, '#323842');
  } else if (mode === 'fluorescence') {
    g.addColorStop(0, '#fff7b0');
    g.addColorStop(0.55, '#f59e0b');
    g.addColorStop(1, 'rgba(180, 90, 0, 0.35)');
  } else {
    g.addColorStop(0, `hsl(48, 86%, ${lerp(62, 78, light01)}%)`);
    g.addColorStop(0.6, `hsl(38, 76%, ${lerp(36, 52, light01)}%)`);
    g.addColorStop(1, `hsl(32, 68%, ${lerp(18, 28, light01)}%)`);
  }
  ctx.fillStyle = g;
  ctx.fill();
}

// ============================================================
// DARKFIELD / DIC CINEMATIC AQUATIC BACKDROP + OPTICAL BOKEH & CAUSTICS
// ============================================================
function renderAquaticBackdrop(
  frame: RenderFrameContext,
  alpha: number,
  light01: number
): void {
  const { ctx, width, height, mode, time, controls } = frame;
  ctx.save();
  ctx.globalAlpha = alpha;

  if (mode === 'fluorescence') {
    const g = ctx.createRadialGradient(width * 0.5, height * 0.5, 20, width * 0.5, height * 0.5, Math.max(width, height) * 0.72);
    g.addColorStop(0, '#04121c');
    g.addColorStop(1, '#010408');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  } else if (mode === 'sem') {
    const g = ctx.createRadialGradient(width * 0.5, height * 0.5, 20, width * 0.5, height * 0.5, Math.max(width, height) * 0.74);
    g.addColorStop(0, '#14181f');
    g.addColorStop(1, '#080a0e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  } else {
    // Authentic darkfield microscopy optical deep teal-slate water column!
    const lBoost = lerp(0.58, 1.12, light01);
    const g = ctx.createRadialGradient(
      width * 0.48,
      height * 0.44,
      15,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    g.addColorStop(0, `rgba(${Math.round(14 * lBoost)}, ${Math.round(48 * lBoost)}, ${Math.round(54 * lBoost)}, 0.88)`);
    g.addColorStop(0.58, `rgba(${Math.round(7 * lBoost)}, ${Math.round(28 * lBoost)}, ${Math.round(36 * lBoost)}, 0.92)`);
    g.addColorStop(1, 'rgba(3, 12, 18, 0.96)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);

    // Subtle volumetric sunlit aquatic caustic shafts
    const rayAngle = (controls.lightAngle * Math.PI) / 180;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let r = 0; r < 5; r++) {
      const rx = width * (0.14 + r * 0.19) + Math.sin(time * 0.32 + r * 1.4) * 38;
      const rw = 64 + (r % 3) * 32;
      const rayGrad = ctx.createLinearGradient(rx, 0, rx + Math.sin(rayAngle) * height * 0.5, height);
      rayGrad.addColorStop(0, `rgba(165, 245, 240, ${0.075 * light01})`);
      rayGrad.addColorStop(0.55, `rgba(92, 205, 215, ${0.03 * light01})`);
      rayGrad.addColorStop(1, 'rgba(40, 150, 170, 0)');
      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(rx - rw * 0.5, 0);
      ctx.lineTo(rx + rw * 0.5, 0);
      ctx.lineTo(rx + rw * 0.95 + Math.sin(rayAngle) * height * 0.45, height);
      ctx.lineTo(rx - rw * 0.95 + Math.sin(rayAngle) * height * 0.45, height);
      ctx.closePath();
      ctx.fill();
    }

    // Soft out-of-focus darkfield optical bokeh spheres suspended in deep water plane!
    for (let b = 0; b < 14; b++) {
      const bx = width * hash1D(b, 501) + Math.sin(time * 0.25 + b * 1.3) * 26;
      const by = height * hash1D(b, 509) + Math.cos(time * 0.21 + b * 1.7) * 20;
      const br = 8 + hash1D(b, 521) * 28;
      const bg = ctx.createRadialGradient(bx, by, br * 0.45, bx, by, br);
      bg.addColorStop(0, `rgba(160, 238, 240, ${0.045 * light01})`);
      bg.addColorStop(0.82, `rgba(185, 248, 250, ${0.075 * light01})`);
      bg.addColorStop(1, 'rgba(160, 240, 245, 0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.restore();
}

// ============================================================
// L2-L3: PHOTOREALISTIC GLASS-SILICA DIATOMS & NIKON-SMALL-WORLD TARDIGRADE!
// ============================================================
function renderAquaticEcosystemL2L3(
  frame: RenderFrameContext,
  drop: DewdropAnchor,
  alpha: number,
  light01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode, time } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  ctx.save();
  ctx.globalAlpha = alpha;

  // 1) Background drifting micro-plankton, soft bokeh motes, and distant diatoms
  const moteTileMm = 0.24;
  const moteTilePx = moteTileMm * pxPerMm;
  if (moteTilePx >= 12 && moteTilePx <= 950) {
    const dx = camera.x - drop.x;
    const dy = camera.y - drop.y;
    const viewRadMm = Math.hypot(halfW, halfH) / pxPerMm;
    const i0 = Math.floor(dx / moteTileMm);
    const j0 = Math.floor(dy / moteTileMm);
    const fracX = dx - i0 * moteTileMm;
    const fracY = dy - j0 * moteTileMm;
    const range = Math.min(12, Math.ceil(viewRadMm / moteTileMm) + 1);

    for (let dj = -range; dj <= range; dj++) {
      const gy = j0 + dj;
      for (let di = -range; di <= range; di++) {
        const gx = i0 + di;
        const h = hash2D(gx, gy, drop.seed + 911);
        if (h > 0.62) continue;

        const driftX = Math.sin(time * 0.4 + gx * 1.7 + gy) * 0.025;
        const driftY = Math.cos(time * 0.34 + gy * 1.9 - gx) * 0.025;
        const mx = halfW + ((di + hash2D(gx, gy, 919) + driftX) * moteTileMm - fracX) * pxPerMm;
        const my = halfH + ((dj + hash2D(gx, gy, 929) + driftY) * moteTileMm - fracY) * pxPerMm;
        if (mx < -60 || mx > width + 60 || my < -60 || my > height + 60) continue;

        const kind = hash2D(gx, gy, 937);
        if (kind < 0.52) {
          const r = (0.007 + hash2D(gx, gy, 941) * 0.01) * pxPerMm;
          drawMicroalga(ctx, mx, my, r, mode, light01, time + gx + gy);
        } else if (kind < 0.8) {
          const len = (0.04 + hash2D(gx, gy, 947) * 0.036) * pxPerMm;
          const ang = hash2D(gx, gy, 953) * Math.PI * 2 + Math.sin(time * 0.2 + gx) * 0.22;
          drawGlassPennateDiatom(ctx, mx, my, len, ang, mode, light01, 0.72);
        } else {
          const rad = (0.022 + hash2D(gx, gy, 967) * 0.022) * pxPerMm;
          const rot = time * (hash2D(gx, gy, 971) > 0.5 ? 0.12 : -0.12) + gx;
          drawGlassCentricDiatom(ctx, mx, my, rad, rot, mode, light01, 0.72);
        }
      }
    }
  }

  // 2) Curated Real Photographic Diatoms & Real 4K Darkfield Tardigrade inside Primary Dewdrop!
  if (drop.hasTardigrade) {
    const diatomKeys: AssetKey[] = ['diatom1', 'diatom3', 'diatom4'];
    const heroDiatoms = [
      { ox: -0.22, oy: -0.15, type: 'photo', keyIdx: 0, size: 0.088, ang: 0.4 },
      { ox: 0.25, oy: -0.12, type: 'pennate', keyIdx: 1, size: 0.094, ang: -0.62 },
      { ox: -0.23, oy: 0.19, type: 'pennate', keyIdx: 2, size: 0.088, ang: 0.55 },
      { ox: 0.23, oy: 0.18, type: 'photo', keyIdx: 1, size: 0.084, ang: 1.2 },
      { ox: 0.04, oy: -0.23, type: 'photo', keyIdx: 2, size: 0.058, ang: -0.3 },
    ];
    for (let i = 0; i < heroDiatoms.length; i++) {
      const hd = heroDiatoms[i];
      const wx = TARDIGRADE_ANCHOR.x + hd.ox + Math.sin(time * 0.32 + i * 2) * 0.014;
      const wy = TARDIGRADE_ANCHOR.y + hd.oy + Math.cos(time * 0.28 + i * 1.7) * 0.014;
      const sx = halfW + (wx - camera.x) * pxPerMm;
      const sy = halfH + (wy - camera.y) * pxPerMm;
      const sPx = hd.size * pxPerMm;
      if (sx < -sPx * 2 || sx > width + sPx * 2 || sy < -sPx * 2 || sy > height + sPx * 2) continue;

      if (hd.type === 'photo') {
        const dImg = getHdAsset(diatomKeys[hd.keyIdx], mode);
        if (dImg) {
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(hd.ang + time * (i % 2 === 0 ? 0.08 : -0.07));
          // Subtle luminous darkfield glow halo behind real silica diatom!
          if (mode !== 'sem') {
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const glow = ctx.createRadialGradient(0, 0, sPx * 0.18, 0, 0, sPx * 0.72);
            glow.addColorStop(
              0,
              mode === 'fluorescence' ? 'rgba(65, 240, 255, 0.3)' : `rgba(145, 232, 245, ${0.24 * light01})`
            );
            glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(0, 0, sPx * 0.72, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(dImg, -sPx * 0.5, -sPx * 0.5, sPx, sPx);
          ctx.restore();
          continue;
        }
        drawGlassCentricDiatom(ctx, sx, sy, sPx * 0.5, hd.ang + time * 0.1, mode, light01, 1.0);
      } else {
        drawGlassPennateDiatom(ctx, sx, sy, sPx, hd.ang + Math.sin(time * 0.22 + i) * 0.12, mode, light01, 1.0);
      }
    }

    // 3) HERO REAL 4K DARKFIELD TARDIGRADE PHOTOGRAPH (Echiniscoidea, gently gliding & breathing!)
    const patrolPhase = time * 0.24;
    const wanderX = Math.sin(patrolPhase) * 0.036;
    const wanderY = Math.sin(patrolPhase * 2) * 0.018;
    const heading = 0.55 + Math.sin(time * 0.7) * 0.05;

    const tx = halfW + (TARDIGRADE_ANCHOR.x + wanderX - camera.x) * pxPerMm;
    const ty = halfH + (TARDIGRADE_ANCHOR.y + wanderY - camera.y) * pxPerMm;
    const tardigradeLenPx = 0.315 * pxPerMm;

    if (
      tardigradeLenPx > 10 &&
      tx > -tardigradeLenPx * 1.5 &&
      tx < width + tardigradeLenPx * 1.5 &&
      ty > -tardigradeLenPx * 1.5 &&
      ty < height + tardigradeLenPx * 1.5
    ) {
      const hdTardi = getHdAsset('tardigrade', mode);
      if (hdTardi) {
        const aspect = hdTardi.width / hdTardi.height;
        const breath = 1 + Math.sin(time * 2.1) * 0.022;
        const drawH = tardigradeLenPx * breath;
        const drawW = drawH * aspect * (1 - Math.sin(time * 2.1) * 0.018);

        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(heading);

        // Luminous darkfield / confocal optical aura around real armored tardigrade
        if (mode !== 'sem') {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const aura = ctx.createRadialGradient(0, 0, drawW * 0.15, 0, 0, drawH * 0.65);
          if (mode === 'fluorescence') {
            aura.addColorStop(0, 'rgba(57, 255, 136, 0.36)');
            aura.addColorStop(0.55, 'rgba(20, 215, 128, 0.14)');
            aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
          } else {
            aura.addColorStop(0, `rgba(175, 240, 232, ${0.18 * light01})`);
            aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
          }
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.ellipse(0, 0, drawW * 0.85, drawH * 0.62, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        const exp = mode === 'sem' ? lerp(0.85, 1.2, light01) : lerp(0.75, 1.25, light01);
        if (Math.abs(exp - 1) > 0.04) ctx.filter = `brightness(${exp.toFixed(2)}) contrast(1.08)`;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(hdTardi, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
        ctx.filter = 'none';
        ctx.restore();
      } else {
        drawPhotorealisticTardigrade(ctx, tx, ty, tardigradeLenPx, heading - Math.PI * 0.5, time, mode, light01);
      }
    }
  }

  ctx.restore();
}

function drawMicroalga(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  mode: ImagingMode,
  light01: number,
  phase: number
): void {
  if (r < 1.2) return;
  ctx.save();
  // Soft darkfield diffraction aura
  const halo = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 1.6);
  if (mode === 'sem') {
    halo.addColorStop(0, 'rgba(210, 220, 232, 0.72)');
    halo.addColorStop(0.65, 'rgba(130, 140, 154, 0.25)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  } else if (mode === 'fluorescence') {
    ctx.globalCompositeOperation = 'lighter';
    halo.addColorStop(0, 'rgba(255, 58, 138, 0.85)');
    halo.addColorStop(0.55, 'rgba(72, 240, 185, 0.35)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  } else {
    halo.addColorStop(0, `hsla(112, 62%, ${lerp(36, 56, light01)}%, 0.78)`);
    halo.addColorStop(0.58, `hsla(138, 56%, ${lerp(22, 34, light01)}%, 0.42)`);
    halo.addColorStop(0.8, 'rgba(185, 245, 215, 0.32)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  }
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.6, 0, Math.PI * 2);
  ctx.fill();

  if (r > 6 && mode !== 'sem') {
    for (let k = 0; k < 4; k++) {
      const a = phase * 0.4 + (k * Math.PI) / 2;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * r * 0.38, y + Math.sin(a) * r * 0.38, r * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = mode === 'fluorescence' ? 'rgba(255, 115, 175, 0.72)' : 'rgba(72, 168, 78, 0.65)';
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Photorealistic Darkfield Opalescent Glass Pennate Diatom (Navicula) */
function drawGlassPennateDiatom(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  angle: number,
  mode: ImagingMode,
  light01: number,
  depthAlpha: number
): void {
  if (len < 6) return;
  const hw = len * 0.5;
  const hh = len * 0.185;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalAlpha *= depthAlpha;

  const traceBoat = (scale = 1.0) => {
    ctx.beginPath();
    ctx.moveTo(-hw * scale, 0);
    ctx.bezierCurveTo(-hw * 0.54 * scale, -hh * 1.48 * scale, hw * 0.54 * scale, -hh * 1.48 * scale, hw * scale, 0);
    ctx.bezierCurveTo(hw * 0.54 * scale, hh * 1.48 * scale, -hw * 0.54 * scale, hh * 1.48 * scale, -hw * scale, 0);
    ctx.closePath();
  };

  // Soft darkfield optical scatter glow around silica frustule
  if (mode !== 'sem') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const aura = ctx.createRadialGradient(0, 0, hh * 0.4, 0, 0, hw * 1.15);
    aura.addColorStop(0, mode === 'fluorescence' ? 'rgba(42, 220, 255, 0.16)' : `rgba(140, 232, 245, ${0.14 * light01})`);
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.ellipse(0, 0, hw * 1.18, hh * 1.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Translucent silica glass frustule body
  traceBoat(1.0);
  if (mode === 'sem') {
    const g = ctx.createLinearGradient(0, -hh, 0, hh);
    g.addColorStop(0, '#eef5fc');
    g.addColorStop(0.45, '#727c8a');
    g.addColorStop(0.85, '#303640');
    g.addColorStop(1, '#dce5f0');
    ctx.fillStyle = g;
    ctx.fill();
  } else if (mode === 'fluorescence') {
    ctx.fillStyle = 'rgba(22, 145, 195, 0.22)';
    ctx.fill();
  } else {
    const g = ctx.createLinearGradient(-hw, -hh, hw, hh);
    g.addColorStop(0, `rgba(180, 242, 252, ${0.34 + light01 * 0.2})`);
    g.addColorStop(0.48, `rgba(92, 188, 205, ${0.14 + light01 * 0.1})`);
    g.addColorStop(1, `rgba(215, 250, 255, ${0.38 + light01 * 0.2})`);
    ctx.fillStyle = g;
    ctx.fill();
  }

  // Soft golden-olive fucoxanthin diatom plastids inside translucent frustule!
  if (mode !== 'sem' && len > 16) {
    for (const side of [-1, 1]) {
      const pg = ctx.createRadialGradient(side * hw * 0.34, 0, 0, side * hw * 0.34, 0, hw * 0.28);
      if (mode === 'fluorescence') {
        pg.addColorStop(0, 'rgba(255, 85, 152, 0.72)');
        pg.addColorStop(0.6, 'rgba(210, 22, 95, 0.32)');
        pg.addColorStop(1, 'rgba(180, 0, 70, 0)');
      } else {
        pg.addColorStop(0, `hsla(42, 76%, ${lerp(42, 58, light01)}%, 0.76)`);
        pg.addColorStop(0.65, `hsla(52, 62%, ${lerp(28, 40, light01)}%, 0.42)`);
        pg.addColorStop(1, 'rgba(140, 120, 30, 0)');
      }
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.ellipse(side * hw * 0.34, 0, hw * 0.28, hh * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Fine transverse opalescent silica striae ribs & central raphe slit
  if (len > 20) {
    const ribs = Math.min(22, Math.floor(len / 4.2));
    ctx.beginPath();
    for (let r = 1; r < ribs; r++) {
      const f = -0.84 + (r / ribs) * 1.68;
      const rx = f * hw;
      const ribH = Math.sqrt(Math.max(0, 1 - f * f)) * hh * 0.94;
      ctx.moveTo(rx, -ribH);
      ctx.lineTo(rx, -hh * 0.16);
      ctx.moveTo(rx, hh * 0.16);
      ctx.lineTo(rx, ribH);
    }
    ctx.lineWidth = Math.max(0.45, len * 0.008);
    ctx.strokeStyle =
      mode === 'sem'
        ? 'rgba(246, 250, 255, 0.65)'
        : mode === 'fluorescence'
          ? 'rgba(105, 242, 255, 0.46)'
          : 'rgba(218, 252, 255, 0.42)';
    ctx.stroke();
  }

  // Central raphe slit + central silica nodule
  ctx.beginPath();
  ctx.moveTo(-hw * 0.85, 0);
  ctx.lineTo(hw * 0.85, 0);
  ctx.lineWidth = Math.max(0.55, len * 0.012);
  ctx.strokeStyle =
    mode === 'sem' ? 'rgba(12, 16, 22, 0.82)' : 'rgba(225, 254, 255, 0.78)';
  ctx.stroke();

  // Thin crisp Fresnel silica rim
  traceBoat(1.0);
  ctx.lineWidth = Math.max(0.75, len * 0.016);
  ctx.strokeStyle =
    mode === 'sem'
      ? 'rgba(250, 252, 255, 0.92)'
      : mode === 'fluorescence'
        ? 'rgba(110, 248, 255, 0.92)'
        : `rgba(220, 252, 255, ${0.65 + light01 * 0.25})`;
  ctx.stroke();

  ctx.restore();
}

/** Photorealistic Darkfield Radial-Lace Silica Centric Diatom (Arachnoidiscus) */
function drawGlassCentricDiatom(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rot: number,
  mode: ImagingMode,
  light01: number,
  depthAlpha: number
): void {
  if (r < 4) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha *= depthAlpha;

  // Darkfield opalescent scatter bloom
  if (mode !== 'sem') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const aura = ctx.createRadialGradient(0, 0, r * 0.45, 0, 0, r * 1.4);
    aura.addColorStop(0, mode === 'fluorescence' ? 'rgba(55, 230, 255, 0.22)' : `rgba(145, 235, 248, ${0.18 * light01})`);
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Opalescent glass silica valve body
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  if (mode === 'sem') {
    const g = ctx.createRadialGradient(-r * 0.22, -r * 0.22, r * 0.06, 0, 0, r);
    g.addColorStop(0, '#3e4652');
    g.addColorStop(0.68, '#9aa5b4');
    g.addColorStop(1, '#f4f9ff');
    ctx.fillStyle = g;
    ctx.fill();
  } else if (mode === 'fluorescence') {
    const g = ctx.createRadialGradient(0, 0, r * 0.08, 0, 0, r);
    g.addColorStop(0, 'rgba(255, 72, 145, 0.42)');
    g.addColorStop(0.55, 'rgba(30, 170, 215, 0.22)');
    g.addColorStop(1, 'rgba(95, 248, 255, 0.55)');
    ctx.fillStyle = g;
    ctx.fill();
  } else {
    const g = ctx.createRadialGradient(-r * 0.14, -r * 0.14, r * 0.06, 0, 0, r);
    g.addColorStop(0, `rgba(225, 195, 110, ${0.42 + light01 * 0.22})`);
    g.addColorStop(0.45, `rgba(98, 206, 224, ${0.22 + light01 * 0.16})`);
    g.addColorStop(0.84, `rgba(175, 240, 252, ${0.38 + light01 * 0.18})`);
    g.addColorStop(1, `rgba(235, 254, 255, ${0.72 + light01 * 0.2})`);
    ctx.fillStyle = g;
    ctx.fill();
  }

  // Delicate radial costae ribs & concentric porous silica rings
  const spokes = 20;
  ctx.beginPath();
  for (let s = 0; s < spokes; s++) {
    const a = (s / spokes) * Math.PI * 2;
    ctx.moveTo(Math.cos(a) * r * 0.18, Math.sin(a) * r * 0.18);
    ctx.lineTo(Math.cos(a) * r * 0.94, Math.sin(a) * r * 0.94);
  }
  ctx.lineWidth = Math.max(0.5, r * 0.024);
  ctx.strokeStyle =
    mode === 'sem'
      ? 'rgba(245, 250, 255, 0.78)'
      : mode === 'fluorescence'
        ? 'rgba(130, 248, 255, 0.65)'
        : 'rgba(225, 252, 255, 0.56)';
  ctx.stroke();

  for (const rf of [0.18, 0.48, 0.76, 0.96]) {
    ctx.beginPath();
    ctx.arc(0, 0, r * rf, 0, Math.PI * 2);
    ctx.lineWidth = rf > 0.9 ? Math.max(0.9, r * 0.055) : Math.max(0.45, r * 0.02);
    ctx.stroke();
  }

  ctx.restore();
}

// ============================================================
// PHOTOREALISTIC NIKON-SMALL-WORLD TARDIGRADE (CONTINUOUS SCULPTED BODY, ZERO CARTOON CIRCLES!)
// ============================================================
function drawPhotorealisticTardigrade(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  lenPx: number,
  heading: number,
  time: number,
  mode: ImagingMode,
  light01: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(heading);

  // Subtle living spine flex wave
  const spineY = (u: number) => Math.sin(time * 2.0 - u * 3.2) * lenPx * 0.024;

  // Continuous organic half-width profile along u ∈ [-0.48 (rump), +0.49 (snout)]
  // Models authentic plump, gently pleated tardigrade torso with 3 subtle segment bulges!
  const bodyHalfWidth = (u: number) => {
    const t = clamp((u + 0.48) / 0.97, 0, 1); // 0 = rear rump, 1 = snout
    const envelope = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.88)), 0.72) * 0.215;
    // Gentle anatomical segment pleating (4 subtle plump ridges along trunk)
    const pleat = 1 + 0.068 * Math.sin(t * Math.PI * 8.5);
    return envelope * pleat * lenPx;
  };

  /** Trace a single continuous, silky organic tardigrade body silhouette (ZERO overlapping circle seams!) */
  const traceContinuousBody = (scale = 1.0) => {
    const steps = 44;
    ctx.beginPath();
    // Dorsal contour (rump -> snout)
    for (let i = 0; i <= steps; i++) {
      const u = -0.48 + (i / steps) * 0.97;
      const x = u * lenPx * scale;
      const y = spineY(u) - bodyHalfWidth(u) * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    // Ventral contour (snout -> rump)
    for (let i = steps; i >= 0; i--) {
      const u = -0.48 + (i / steps) * 0.97;
      const x = u * lenPx * scale;
      const y = spineY(u) + bodyHalfWidth(u) * scale;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  // 4 pairs of anatomically tapered, fleshy articulated telescopic legs with curved chitin claws!
  const legDefs = [
    { u: 0.22, span: 0.21, baseAng: 1.24, phase: 0.0 },
    { u: 0.01, span: 0.24, baseAng: 1.44, phase: 1.55 },
    { u: -0.2, span: 0.23, baseAng: 1.66, phase: 3.1 },
    { u: -0.4, span: 0.21, baseAng: 2.38, phase: 4.6 },
  ];

  const drawFleshyLegs = (layerSide: 'far' | 'near') => {
    const side = layerSide === 'far' ? -1 : 1;
    for (let i = 0; i < legDefs.length; i++) {
      const ld = legDefs[i];
      const hipX = ld.u * lenPx;
      const hipY = spineY(ld.u) + side * bodyHalfWidth(ld.u) * (i === 3 ? 0.55 : 0.68);

      const gaitPhase = time * 2.75 - ld.phase + (side === -1 ? Math.PI : 0);
      const swing = Math.sin(gaitPhase) * 0.3;
      const extend = 1 + Math.cos(gaitPhase) * 0.12;

      const legLen = lenPx * ld.span * extend;
      const legAng = side * (ld.baseAng + swing);
      const footX = hipX + Math.cos(legAng) * legLen;
      const footY = hipY + Math.sin(legAng) * legLen;

      // Perpendicular vector for organically tapered conical leg (wide fleshy hip -> narrow ankle!)
      const px = -Math.sin(legAng);
      const py = Math.cos(legAng);
      const hipR = lenPx * 0.062;
      const ankleR = lenPx * 0.032;

      ctx.beginPath();
      ctx.moveTo(hipX - px * hipR, hipY - py * hipR);
      ctx.quadraticCurveTo(
        lerp(hipX, footX, 0.52) - px * hipR * 0.74,
        lerp(hipY, footY, 0.52) - py * hipR * 0.74,
        footX - px * ankleR,
        footY - py * ankleR
      );
      ctx.arc(footX, footY, ankleR, legAng - Math.PI * 0.5, legAng + Math.PI * 0.5);
      ctx.quadraticCurveTo(
        lerp(hipX, footX, 0.52) + px * hipR * 0.74,
        lerp(hipY, footY, 0.52) + py * hipR * 0.74,
        hipX + px * hipR,
        hipY + py * hipR
      );
      ctx.closePath();

      const lg = ctx.createLinearGradient(
        hipX - px * hipR,
        hipY - py * hipR,
        footX + px * ankleR,
        footY + py * ankleR
      );
      if (mode === 'sem') {
        lg.addColorStop(0, layerSide === 'far' ? '#586270' : '#cdd7e4');
        lg.addColorStop(0.55, layerSide === 'far' ? '#363c46' : '#8590a0');
        lg.addColorStop(1, layerSide === 'far' ? '#707a88' : '#e6eef8');
      } else if (mode === 'fluorescence') {
        lg.addColorStop(0, layerSide === 'far' ? 'rgba(20, 165, 92, 0.32)' : 'rgba(57, 255, 136, 0.56)');
        lg.addColorStop(0.7, 'rgba(32, 215, 128, 0.22)');
        lg.addColorStop(1, 'rgba(110, 255, 185, 0.72)');
      } else {
        // Translucent pearlescent gelatinous DIC leg shading (darkfield glass rim, soft watery interior!)
        const fA = layerSide === 'far' ? 0.52 : 0.82;
        lg.addColorStop(0, `rgba(218, 240, 228, ${0.38 * fA})`);
        lg.addColorStop(0.52, `rgba(148, 186, 178, ${0.24 * fA})`);
        lg.addColorStop(1, `rgba(232, 252, 244, ${0.58 * fA})`);
      }
      ctx.fillStyle = lg;
      ctx.fill();

      // Delicate Fresnel cuticle rim highlight along leg
      ctx.lineWidth = Math.max(0.65, lenPx * 0.008);
      ctx.strokeStyle =
        mode === 'sem'
          ? 'rgba(244, 249, 255, 0.72)'
          : mode === 'fluorescence'
            ? 'rgba(115, 255, 178, 0.72)'
            : `rgba(228, 248, 242, ${layerSide === 'far' ? 0.3 : 0.56})`;
      ctx.stroke();

      // 4 Ultra-fine Razor-Curved Chitin Claws catching specular microscopy glints!
      const clawLen = lenPx * 0.048;
      const clawSpread = [-0.46, -0.15, 0.15, 0.46];
      ctx.lineWidth = Math.max(0.65, lenPx * 0.0085);
      ctx.lineCap = 'round';
      ctx.strokeStyle =
        mode === 'sem'
          ? '#ffffff'
          : mode === 'fluorescence'
            ? '#b5ffdc'
            : 'rgba(242, 255, 246, 0.9)';

      for (const cs of clawSpread) {
        const ca = legAng + cs;
        const cMidX = footX + Math.cos(ca) * clawLen * 0.58;
        const cMidY = footY + Math.sin(ca) * clawLen * 0.58;
        const cTipX = footX + Math.cos(ca + side * 0.62) * clawLen;
        const cTipY = footY + Math.sin(ca + side * 0.62) * clawLen;
        ctx.beginPath();
        ctx.moveTo(footX, footY);
        ctx.quadraticCurveTo(cMidX, cMidY, cTipX, cTipY);
        ctx.stroke();
      }
    }
  };

  // 1) Far-side legs softly behind body
  drawFleshyLegs('far');

  // 2) Soft Darkfield / Fluorescence Optical Aura around translucent body
  if (mode !== 'sem') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const aura = ctx.createRadialGradient(0, 0, lenPx * 0.06, 0, 0, lenPx * 0.58);
    if (mode === 'fluorescence') {
      aura.addColorStop(0, 'rgba(57, 255, 136, 0.42)');
      aura.addColorStop(0.55, 'rgba(18, 210, 125, 0.14)');
      aura.addColorStop(1, 'rgba(0, 255, 120, 0)');
    } else {
      aura.addColorStop(0, `rgba(195, 245, 232, ${0.14 * light01})`);
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    }
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.ellipse(0, 0, lenPx * 0.58, lenPx * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 3) Main Continuous Sculpted Translucent Cuticle Body!
  traceContinuousBody(1.0);
  if (mode === 'sem') {
    const sg = ctx.createRadialGradient(-lenPx * 0.06, -lenPx * 0.1, lenPx * 0.04, 0, 0, lenPx * 0.48);
    sg.addColorStop(0, '#eef4fb');
    sg.addColorStop(0.42, '#9aa5b4');
    sg.addColorStop(0.78, '#404854');
    sg.addColorStop(0.95, '#1d222b');
    sg.addColorStop(1, '#dce6f2');
    ctx.fillStyle = sg;
    ctx.fill();
  } else if (mode === 'fluorescence') {
    const fg = ctx.createRadialGradient(0, -lenPx * 0.08, lenPx * 0.05, 0, 0, lenPx * 0.5);
    fg.addColorStop(0, 'rgba(90, 255, 165, 0.36)');
    fg.addColorStop(0.65, 'rgba(28, 215, 118, 0.28)');
    fg.addColorStop(0.92, 'rgba(57, 255, 136, 0.65)');
    fg.addColorStop(1, 'rgba(145, 255, 200, 0.92)');
    ctx.fillStyle = fg;
    ctx.fill();
  } else {
    // Translucent watery-glass DIC / Darkfield microscopy cuticle!
    const bg = ctx.createRadialGradient(-lenPx * 0.04, -lenPx * 0.1, lenPx * 0.04, 0, 0, lenPx * 0.48);
    bg.addColorStop(0, `rgba(225, 240, 224, ${0.32 + light01 * 0.12})`);
    bg.addColorStop(0.55, `rgba(142, 184, 172, ${0.28 + light01 * 0.1})`);
    bg.addColorStop(0.84, `rgba(98, 146, 142, ${0.42})`);
    bg.addColorStop(0.95, `rgba(218, 248, 240, ${0.72})`);
    bg.addColorStop(1, `rgba(242, 255, 250, ${0.86})`);
    ctx.fillStyle = bg;
    ctx.fill();
  }

  // 4) Clip inside continuous body to render photorealistic internal anatomy & soft dorsal cuticle pleats!
  ctx.save();
  traceContinuousBody(0.985);
  ctx.clip();

  if (mode !== 'sem' && lenPx > 24) {
    // Organic mottled digestive midgut (soft layered translucent olive-amber lobes, NOT flat circles!)
    const gutPts = [
      { u: -0.22, r: 0.085, hue: 78 },
      { u: -0.1, r: 0.105, hue: 88 },
      { u: 0.02, r: 0.11, hue: 74 },
      { u: 0.13, r: 0.095, hue: 94 },
    ];
    for (const gp of gutPts) {
      const gx = gp.u * lenPx;
      const gy = spineY(gp.u);
      const gr = gp.r * lenPx;
      const gg = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr * 1.25);
      if (mode === 'fluorescence') {
        gg.addColorStop(0, 'rgba(255, 210, 65, 0.46)');
        gg.addColorStop(0.55, 'rgba(215, 110, 40, 0.22)');
        gg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      } else {
        gg.addColorStop(0, `hsla(${gp.hue}, 52%, ${lerp(28, 42, light01)}%, 0.56)`);
        gg.addColorStop(0.6, `hsla(${gp.hue + 14}, 46%, ${lerp(20, 30, light01)}%, 0.34)`);
        gg.addColorStop(1, 'rgba(40, 80, 45, 0)');
      }
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.ellipse(gx, gy, gr * 1.35, gr * 0.92, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dozens of realistic tiny refractive coelomocyte storage globules suspended inside body cavity!
    for (let g = 0; g < 18; g++) {
      const u = -0.34 + hash1D(g, 701) * 0.58;
      const vFrac = (hash1D(g, 709) - 0.5) * 1.4;
      const gx = u * lenPx + Math.sin(time * 1.2 + g) * lenPx * 0.008;
      const gy = spineY(u) + vFrac * bodyHalfWidth(u) * 0.72;
      const gr = lenPx * (0.011 + hash1D(g, 719) * 0.015);

      const cg = ctx.createRadialGradient(gx - gr * 0.3, gy - gr * 0.3, 0, gx, gy, gr);
      if (mode === 'fluorescence') {
        cg.addColorStop(0, 'rgba(180, 255, 215, 0.8)');
        cg.addColorStop(0.65, 'rgba(65, 235, 155, 0.3)');
        cg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      } else {
        cg.addColorStop(0, 'rgba(248, 255, 238, 0.72)');
        cg.addColorStop(0.6, 'rgba(195, 222, 165, 0.35)');
        cg.addColorStop(1, 'rgba(130, 175, 130, 0)');
      }
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(gx, gy, gr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pulsing Striated Muscular Pharynx Bulb + Crystalline Piercing Stylets in Head!
    const phPulse = 1 + 0.09 * Math.sin(time * 4.2);
    const phX = 0.29 * lenPx;
    const phY = spineY(0.29);
    const phRx = lenPx * 0.052 * phPulse;
    const phRy = lenPx * 0.044 * phPulse;

    const phG = ctx.createRadialGradient(phX - phRx * 0.25, phY - phRy * 0.25, 0, phX, phY, phRx * 1.2);
    phG.addColorStop(0, mode === 'fluorescence' ? 'rgba(175, 255, 235, 0.85)' : 'rgba(242, 252, 245, 0.72)');
    phG.addColorStop(0.7, mode === 'fluorescence' ? 'rgba(42, 225, 185, 0.45)' : 'rgba(148, 198, 185, 0.45)');
    phG.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = phG;
    ctx.beginPath();
    ctx.ellipse(phX, phY, phRx * 1.15, phRy * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();

    // Fine crystalline buccal tube & V-shaped stylets
    const mouthX = 0.48 * lenPx;
    const mouthY = spineY(0.46);
    ctx.strokeStyle = mode === 'fluorescence' ? 'rgba(175, 255, 230, 0.85)' : 'rgba(230, 248, 242, 0.78)';
    ctx.lineWidth = Math.max(0.75, lenPx * 0.008);
    ctx.beginPath();
    ctx.moveTo(phX + phRx * 0.7, phY);
    ctx.lineTo(mouthX, mouthY);
    ctx.moveTo(phX + phRx * 0.5, phY - phRy * 0.85);
    ctx.lineTo(mouthX - lenPx * 0.035, mouthY - lenPx * 0.01);
    ctx.moveTo(phX + phRx * 0.5, phY + phRy * 0.85);
    ctx.lineTo(mouthX - lenPx * 0.035, mouthY + lenPx * 0.01);
    ctx.stroke();
  }

  // Soft anatomical transverse dorsal cuticle folds (subtle DIC shadow + highlight creases!)
  for (const foldU of [-0.26, -0.05, 0.16, 0.33]) {
    const fx = foldU * lenPx;
    const fy = spineY(foldU);
    const hw = bodyHalfWidth(foldU);
    // Soft dark crease
    ctx.beginPath();
    ctx.moveTo(fx - lenPx * 0.015, fy - hw * 0.88);
    ctx.quadraticCurveTo(fx + lenPx * 0.028, fy, fx - lenPx * 0.015, fy + hw * 0.88);
    ctx.lineWidth = Math.max(1.2, lenPx * 0.016);
    ctx.strokeStyle =
      mode === 'sem'
        ? 'rgba(12, 16, 22, 0.58)'
        : mode === 'fluorescence'
          ? 'rgba(10, 95, 65, 0.35)'
          : 'rgba(15, 42, 38, 0.24)';
    ctx.stroke();

    // Paired sunlit ridge highlight next to crease
    ctx.beginPath();
    ctx.moveTo(fx - lenPx * 0.008, fy - hw * 0.84);
    ctx.quadraticCurveTo(fx + lenPx * 0.036, fy, fx - lenPx * 0.008, fy + hw * 0.84);
    ctx.lineWidth = Math.max(0.7, lenPx * 0.008);
    ctx.strokeStyle =
      mode === 'sem'
        ? 'rgba(242, 248, 255, 0.65)'
        : mode === 'fluorescence'
          ? 'rgba(135, 255, 195, 0.42)'
          : 'rgba(235, 254, 248, 0.34)';
    ctx.stroke();
  }

  // Wet dorsal specular sheen along upper curved back
  if (mode === 'brightfield') {
    const spG = ctx.createLinearGradient(0, -lenPx * 0.22, 0, lenPx * 0.05);
    spG.addColorStop(0, `rgba(245, 255, 252, ${0.24 * light01})`);
    spG.addColorStop(1, 'rgba(245, 255, 252, 0)');
    ctx.fillStyle = spG;
    ctx.fillRect(-lenPx * 0.5, -lenPx * 0.25, lenPx, lenPx * 0.3);
  }

  ctx.restore();

  // Ultra-fine luminous darkfield Fresnel cuticle edge (replaces thick cartoon borders!)
  traceContinuousBody(1.0);
  ctx.lineWidth = Math.max(0.85, lenPx * 0.009);
  ctx.strokeStyle =
    mode === 'sem'
      ? 'rgba(244, 249, 255, 0.82)'
      : mode === 'fluorescence'
        ? 'rgba(125, 255, 192, 0.88)'
        : `rgba(232, 252, 246, ${0.58 + light01 * 0.28})`;
  ctx.stroke();

  // Subtle recessed O-mouth opening + tiny dark eyespots
  const mouthX = 0.485 * lenPx;
  const mouthY = spineY(0.46);
  ctx.beginPath();
  ctx.ellipse(mouthX, mouthY, lenPx * 0.016, lenPx * 0.032, 0, 0, Math.PI * 2);
  ctx.fillStyle = mode === 'sem' ? '#0e1218' : 'rgba(6, 22, 24, 0.82)';
  ctx.fill();
  ctx.lineWidth = Math.max(0.8, lenPx * 0.01);
  ctx.strokeStyle = mode === 'sem' ? '#eef5fc' : 'rgba(225, 252, 246, 0.82)';
  ctx.stroke();

  if (lenPx > 22) {
    const eyeX = 0.395 * lenPx;
    const eyeY = spineY(0.4);
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(eyeX, eyeY + s * lenPx * 0.048, Math.max(1.1, lenPx * 0.012), 0, Math.PI * 2);
      ctx.fillStyle =
        mode === 'sem' ? '#0e1218' : mode === 'fluorescence' ? '#e5fff5' : '#0b141a';
      ctx.fill();
    }
  }

  // 5) Near-side fleshy clawed legs gracefully overlapping ventral flank!
  drawFleshyLegs('near');

  ctx.restore();
}

// ============================================================
// L4-L5A: CINEMATIC VOLUMETRIC WATER MOLECULE (H2O) HYDROGEN-BOND NETWORK
// ============================================================
function renderWaterHydrogenBondNetworkL5(
  frame: RenderFrameContext,
  drop: DewdropAnchor,
  alpha: number,
  light01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode, time } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const tileMm = 0.00026;
  const tilePx = tileMm * pxPerMm;
  if (tilePx < 22) return;

  const dx = camera.x - drop.x;
  const dy = camera.y - drop.y;
  const viewRadMm = Math.hypot(halfW, halfH) / pxPerMm;
  const i0 = Math.floor(dx / tileMm);
  const j0 = Math.floor(dy / tileMm);
  const fracX = dx - i0 * tileMm;
  const fracY = dy - j0 * tileMm;
  const range = Math.min(8, Math.ceil(viewRadMm / tileMm) + 1);

  interface MolNode {
    ox: number;
    oy: number;
    h1x: number;
    h1y: number;
    h2x: number;
    h2y: number;
    depth: number; // 0.65..1.05 simulated focal-depth variation
  }

  const mols: MolNode[] = [];
  const ohBondLen = tilePx * 0.22;
  const halfAngle = (104.5 * Math.PI) / 360;

  for (let dj = -range; dj <= range; dj++) {
    const gy = j0 + dj;
    const rowOff = (gy & 1) === 0 ? 0 : 0.5;
    for (let di = -range; di <= range; di++) {
      const gx = i0 + di;
      const baseJx = (hash2D(gx, gy, 1103) - 0.5) * 0.38;
      const baseJy = (hash2D(gx, gy, 1109) - 0.5) * 0.38;

      const freq1 = 2.6 + hash2D(gx, gy, 1117) * 2.2;
      const freq2 = 2.1 + hash2D(gx, gy, 1123) * 2.4;
      const phase = hash2D(gx, gy, 1129) * Math.PI * 2;
      const vibX = Math.sin(time * freq1 + phase) * 0.11;
      const vibY = Math.cos(time * freq2 + phase * 1.3) * 0.11;

      const ox = halfW + ((di + 0.5 + rowOff + baseJx + vibX) * tileMm - fracX) * pxPerMm;
      const oy = halfH + ((dj + 0.5 + baseJy + vibY) * tileMm - fracY) * pxPerMm;
      if (ox < -tilePx || ox > width + tilePx || oy < -tilePx || oy > height + tilePx) continue;

      const depth = 0.72 + hash2D(gx, gy, 1163) * 0.36;
      const rot =
        hash2D(gx, gy, 1151) * Math.PI * 2 + Math.sin(time * (1.8 + hash2D(gx, gy, 1153)) + phase) * 0.55;
      const bLen = ohBondLen * depth;
      const h1x = ox + Math.cos(rot - halfAngle) * bLen;
      const h1y = oy + Math.sin(rot - halfAngle) * bLen;
      const h2x = ox + Math.cos(rot + halfAngle) * bLen;
      const h2y = oy + Math.sin(rot + halfAngle) * bLen;

      mols.push({ ox, oy, h1x, h1y, h2x, h2y, depth });
    }
  }

  ctx.save();
  ctx.globalAlpha = alpha;

  // 1) Silky Glowing Hydrogen-Bond Energy Filaments (O···H–O)
  const maxBondDist = tilePx * 0.92;
  ctx.save();
  ctx.setLineDash([Math.max(3, tilePx * 0.048), Math.max(3, tilePx * 0.052)]);
  ctx.lineWidth = Math.max(1.1, tilePx * 0.018);
  if (mode !== 'sem') ctx.globalCompositeOperation = 'lighter';

  for (let a = 0; a < mols.length; a++) {
    const ma = mols[a];
    for (let b = 0; b < mols.length; b++) {
      if (a === b) continue;
      const mb = mols[b];
      for (const [hx, hy] of [
        [ma.h1x, ma.h1y],
        [ma.h2x, ma.h2y],
      ]) {
        const d = Math.hypot(hx - mb.ox, hy - mb.oy);
        if (d < maxBondDist && d > ohBondLen * 0.8) {
          const strength = 1 - smoothstep(maxBondDist * 0.42, maxBondDist, d);
          ctx.strokeStyle =
            mode === 'sem'
              ? `rgba(220, 232, 245, ${strength * 0.55})`
              : `rgba(110, 235, 255, ${strength * (0.48 + light01 * 0.34)})`;
          ctx.beginPath();
          ctx.moveTo(hx, hy);
          ctx.lineTo(mb.ox, mb.oy);
          ctx.stroke();
        }
      }
    }
  }
  ctx.restore();

  // 2) Volumetric Electron-Cloud Orbitals + Frosted 3D Subsurface Atoms
  for (const m of mols) {
    const rO = tilePx * 0.13 * m.depth;
    const rH = tilePx * 0.078 * m.depth;

    // Soft quantum electron-density cloud enveloping each H2O molecule
    if (mode !== 'sem') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const cloud = ctx.createRadialGradient(m.ox, m.oy, rO * 0.3, m.ox, m.oy, rO * 2.8);
      cloud.addColorStop(0, `rgba(92, 215, 255, ${0.14 * m.depth})`);
      cloud.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = cloud;
      ctx.beginPath();
      ctx.arc(m.ox, m.oy, rO * 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Covalent electron-bridge bonds
    ctx.strokeStyle =
      mode === 'sem'
        ? 'rgba(225, 235, 248, 0.82)'
        : `rgba(210, 242, 255, ${0.72 * m.depth})`;
    ctx.lineWidth = Math.max(1.6, tilePx * 0.036 * m.depth);
    ctx.beginPath();
    ctx.moveTo(m.ox, m.oy);
    ctx.lineTo(m.h1x, m.h1y);
    ctx.moveTo(m.ox, m.oy);
    ctx.lineTo(m.h2x, m.h2y);
    ctx.stroke();

    // Oxygen atom (subtle deep crimson-coral metallic sheen in Brightfield, electric ice in Fluorescence)
    const og = ctx.createRadialGradient(m.ox - rO * 0.32, m.oy - rO * 0.32, rO * 0.06, m.ox, m.oy, rO);
    if (mode === 'sem') {
      og.addColorStop(0, '#ffffff');
      og.addColorStop(0.5, '#8690a0');
      og.addColorStop(1, '#1c212a');
    } else if (mode === 'fluorescence') {
      og.addColorStop(0, '#b5f8ff');
      og.addColorStop(0.45, '#0ea5e9');
      og.addColorStop(1, '#06203a');
    } else {
      og.addColorStop(0, '#ffa4b4');
      og.addColorStop(0.38, '#c81e45');
      og.addColorStop(0.84, '#5a0920');
      og.addColorStop(1, '#982040');
    }
    ctx.beginPath();
    ctx.arc(m.ox, m.oy, rO, 0, Math.PI * 2);
    ctx.fillStyle = og;
    ctx.fill();

    // Two Hydrogen atoms
    for (const [hx, hy] of [
      [m.h1x, m.h1y],
      [m.h2x, m.h2y],
    ]) {
      const hg = ctx.createRadialGradient(hx - rH * 0.3, hy - rH * 0.3, rH * 0.08, hx, hy, rH);
      if (mode === 'sem') {
        hg.addColorStop(0, '#ffffff');
        hg.addColorStop(1, '#586270');
      } else if (mode === 'fluorescence') {
        hg.addColorStop(0, '#ffffff');
        hg.addColorStop(0.55, '#82f9ff');
        hg.addColorStop(1, '#0369a1');
      } else {
        hg.addColorStop(0, '#ffffff');
        hg.addColorStop(0.55, '#bae6fd');
        hg.addColorStop(1, '#2282b8');
      }
      ctx.beginPath();
      ctx.arc(hx, hy, rH, 0, Math.PI * 2);
      ctx.fillStyle = hg;
      ctx.fill();
    }
  }

  const annoAlpha = smoothstep(4.65, 5.05, camera.zoomExp) * alpha;
  if (annoAlpha > 0.05) {
    ctx.save();
    ctx.globalAlpha = annoAlpha * 0.9;
    ctx.font = '500 11px "JetBrains Mono", ui-monospace, monospace';
    const text = 'H₂O 氢键网络  //  104.5°  O···H–O  热运动动态重组';
    const tw = ctx.measureText(text).width;
    const pillX = halfW - tw * 0.5 - 12;
    const pillY = 66;
    ctx.fillStyle = 'rgba(8, 13, 22, 0.72)';
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, tw + 24, 24, 999);
    ctx.fill();
    ctx.strokeStyle =
      mode === 'sem' ? 'rgba(226, 236, 248, 0.28)' : 'rgba(125, 240, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle =
      mode === 'sem' ? 'rgba(235, 244, 255, 0.92)' : 'rgba(125, 240, 255, 0.95)';
    ctx.fillText(text, pillX + 12, pillY + 16);
    ctx.restore();
  }

  ctx.restore();
}

// ============================================================
// L4-L5B: SPINY ECHINATE POLLEN EXINE WALL (AT DEWDROP RIM)
// ============================================================
function renderPollenExineSpinesL4L5(
  frame: RenderFrameContext,
  drop: DewdropAnchor,
  alpha: number,
  light01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode, controls } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const tileMm = 0.00055;
  const tilePx = tileMm * pxPerMm;
  if (tilePx < 14) return;

  const dx = camera.x - drop.x;
  const dy = camera.y - drop.y;
  const viewRadMm = Math.hypot(halfW, halfH) / pxPerMm;
  const i0 = Math.floor(dx / tileMm);
  const j0 = Math.floor(dy / tileMm);
  const fracX = dx - i0 * tileMm;
  const fracY = dy - j0 * tileMm;
  const range = Math.min(11, Math.ceil(viewRadMm / tileMm) + 1);
  const lightRad = (controls.lightAngle * Math.PI) / 180;

  ctx.save();
  ctx.globalAlpha = alpha;

  ctx.fillStyle = mode === 'sem' ? '#181c24' : mode === 'fluorescence' ? '#140f02' : '#2c2008';
  ctx.fillRect(0, 0, width, height);

  for (let dj = -range; dj <= range; dj++) {
    const gy = j0 + dj;
    const rowOff = (gy & 1) === 0 ? 0 : 0.5;
    for (let di = -range; di <= range; di++) {
      const gx = i0 + di;
      const cx = halfW + ((di + 0.5 + rowOff + (hash2D(gx, gy, 1201) - 0.5) * 0.2) * tileMm - fracX) * pxPerMm;
      const cy = halfH + ((dj + 0.5 + (hash2D(gx, gy, 1213) - 0.5) * 0.2) * tileMm - fracY) * pxPerMm;
      const baseR = tilePx * 0.34;
      if (cx < -tilePx || cx > width + tilePx || cy < -tilePx || cy > height + tilePx) continue;

      // Ambient occlusion shadow around conical spine base
      ctx.beginPath();
      ctx.arc(cx - Math.sin(lightRad) * baseR * 0.25, cy + Math.cos(lightRad) * baseR * 0.25, baseR * 1.15, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fill();

      const tipX = cx + Math.sin(lightRad) * baseR * 0.55;
      const tipY = cy - Math.cos(lightRad) * baseR * 0.55;
      const sg = ctx.createRadialGradient(tipX, tipY, baseR * 0.04, cx, cy, baseR);

      if (mode === 'sem') {
        sg.addColorStop(0, '#ffffff');
        sg.addColorStop(0.38, '#a4aebc');
        sg.addColorStop(0.84, '#363d48');
        sg.addColorStop(1, '#141820');
      } else if (mode === 'fluorescence') {
        sg.addColorStop(0, '#fff7a8');
        sg.addColorStop(0.5, '#f59e0b');
        sg.addColorStop(1, '#261802');
      } else {
        sg.addColorStop(0, `hsl(46, 86%, ${lerp(60, 78, light01)}%)`);
        sg.addColorStop(0.45, `hsl(38, 78%, ${lerp(36, 52, light01)}%)`);
        sg.addColorStop(1, `hsl(32, 70%, ${lerp(14, 24, light01)}%)`);
      }

      ctx.beginPath();
      ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
      ctx.fillStyle = sg;
      ctx.fill();

      ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2 + hash2D(gx, gy, 1223) * 2;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * baseR * 1.15, cy + Math.sin(a) * baseR * 1.15, baseR * 0.13, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}
