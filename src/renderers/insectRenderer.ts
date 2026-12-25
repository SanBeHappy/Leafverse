import {
  BUTTERFLY_ANGLE,
  BUTTERFLY_LEFT_EYE,
  BUTTERFLY_ORIGIN,
  BUTTERFLY_RIGHT_EYE,
  MORPHO_EYE_ANCHOR,
  MORPHO_WING_ANCHOR,
  butterflyLocalToWorld,
  isInsideButterflyWingLocal,
  worldToButterflyLocal,
} from '../engine/world';
import type { LodWeights } from '../engine/lod';
import { clamp, hash1D, hash2D, lerp, smoothstep } from '../engine/math';
import {
  drawImageViewportCropped,
  drawSeamlessPhotoLayer,
  getHdAsset,
} from '../engine/imagePipeline';
import { computeMorphoColor, type MorphoIridescence } from '../engine/palette';
import { getWingSatinGrainCanvas } from '../engine/textures';
import type { RenderFrameContext } from '../engine/types';

const EYE_ANCHOR_LOCAL = worldToButterflyLocal(MORPHO_EYE_ANCHOR.x, MORPHO_EYE_ANCHOR.y);

let cachedWingGrainPattern: CanvasPattern | null = null;

function getWingGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (!cachedWingGrainPattern) {
    cachedWingGrainPattern = ctx.createPattern(getWingSatinGrainCanvas(), 'repeat');
  }
  return cachedWingGrainPattern;
}

function projBF(
  bx: number,
  by: number,
  frame: RenderFrameContext,
  wingFlex = 1.0
): { x: number; y: number } {
  const w = butterflyLocalToWorld(bx * wingFlex, by);
  return {
    x: frame.width * 0.5 + (w.x - frame.camera.x) * frame.pxPerMm,
    y: frame.height * 0.5 + (w.y - frame.camera.y) * frame.pxPerMm,
  };
}

/** Authentic scalloped *Morpho menelaus* forewing contour */
function traceForewing(
  ctx: CanvasRenderingContext2D,
  frame: RenderFrameContext,
  side: 1 | -1,
  flex: number
): void {
  const p = (x: number, y: number) => projBF(side * x, y, frame, flex);
  const p0 = p(0.85, -2.55);
  const c1 = p(6.4, -6.9);
  const c2 = p(14.8, -13.1);
  const tip = p(20.1, -11.3);
  // Subtle natural concave outer margin curve (classic Morpho forewing silhouette!)
  const c3 = p(20.6, -8.8);
  const midOuter = p(18.0, -5.2);
  const c4 = p(17.1, -2.2);
  const tornus = p(15.5, 1.35);
  const c5 = p(10.6, 2.35);
  const c6 = p(4.4, 1.85);
  const base = p(0.95, 1.08);

  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, tip.x, tip.y);
  ctx.quadraticCurveTo(c3.x, c3.y, midOuter.x, midOuter.y);
  ctx.quadraticCurveTo(c4.x, c4.y, tornus.x, tornus.y);
  ctx.bezierCurveTo(c5.x, c5.y, c6.x, c6.y, base.x, base.y);
  ctx.closePath();
}

/** Authentic gently scalloped hindwing contour */
function traceHindwing(
  ctx: CanvasRenderingContext2D,
  frame: RenderFrameContext,
  side: 1 | -1,
  flex: number
): void {
  const p = (x: number, y: number) => projBF(side * x, y, frame, flex);
  const pts: Array<[number, number]> = [
    [0.95, 0.3],
    [6.5, -0.35],
    [12.4, 1.85],
    [13.9, 4.35],
    [14.25, 6.2],
    [13.4, 8.5],
    [12.1, 10.6],
    [10.2, 12.4],
    [7.8, 13.75],
    [5.1, 13.95],
    [2.6, 12.2],
    [1.1, 8.3],
  ];

  ctx.beginPath();
  const s0 = p(pts[0][0], pts[0][1]);
  ctx.moveTo(s0.x, s0.y);
  for (let i = 1; i < pts.length; i++) {
    const prev = p(pts[i - 1][0], pts[i - 1][1]);
    const cur = p(pts[i][0], pts[i][1]);
    // Gentle outward scalloped lobe along outer edge (indices 3..9)
    if (i >= 3 && i <= 9) {
      const mx = (prev.x + cur.x) * 0.5;
      const my = (prev.y + cur.y) * 0.5;
      const dx = cur.x - prev.x;
      const dy = cur.y - prev.y;
      const nx = (side === 1 ? dy : -dy) * 0.16;
      const ny = (side === 1 ? -dx : dx) * 0.16;
      ctx.quadraticCurveTo(mx + nx, my + ny, cur.x, cur.y);
    } else {
      ctx.lineTo(cur.x, cur.y);
    }
  }
  ctx.closePath();
}

function traceAllWingsClip(
  ctx: CanvasRenderingContext2D,
  frame: RenderFrameContext,
  flex: number
): void {
  ctx.beginPath();
  for (const side of [-1, 1] as const) {
    const p = (x: number, y: number) => projBF(side * x, y, frame, flex);
    const p0 = p(0.85, -2.55);
    ctx.moveTo(p0.x, p0.y);
    ctx.bezierCurveTo(
      p(6.4, -6.9).x, p(6.4, -6.9).y,
      p(14.8, -13.1).x, p(14.8, -13.1).y,
      p(20.1, -11.3).x, p(20.1, -11.3).y
    );
    ctx.quadraticCurveTo(p(20.6, -8.8).x, p(20.6, -8.8).y, p(18.0, -5.2).x, p(18.0, -5.2).y);
    ctx.quadraticCurveTo(p(17.1, -2.2).x, p(17.1, -2.2).y, p(15.5, 1.35).x, p(15.5, 1.35).y);
    ctx.bezierCurveTo(
      p(10.6, 2.35).x, p(10.6, 2.35).y,
      p(4.4, 1.85).x, p(4.4, 1.85).y,
      p(0.95, 1.08).x, p(0.95, 1.08).y
    );
    ctx.closePath();

    const h0 = p(0.95, 0.3);
    ctx.moveTo(h0.x, h0.y);
    ctx.bezierCurveTo(
      p(7.0, -0.5).x, p(7.0, -0.5).y,
      p(13.8, 1.8).x, p(13.8, 1.8).y,
      p(14.2, 5.6).x, p(14.2, 5.6).y
    );
    ctx.bezierCurveTo(
      p(14.1, 9.2).x, p(14.1, 9.2).y,
      p(11.4, 13.0).x, p(11.4, 13.0).y,
      p(7.8, 13.8).x, p(7.8, 13.8).y
    );
    ctx.bezierCurveTo(
      p(4.1, 14.3).x, p(4.1, 14.3).y,
      p(1.4, 11.4).x, p(1.4, 11.4).y,
      p(1.1, 8.3).x, p(1.1, 8.3).y
    );
    ctx.closePath();
  }
}

function isButterflyNearViewport(frame: RenderFrameContext): boolean {
  const halfDiagMm = Math.hypot(frame.width * 0.5, frame.height * 0.5) / frame.pxPerMm;
  const dist = Math.hypot(frame.camera.x - BUTTERFLY_ORIGIN.x, frame.camera.y - BUTTERFLY_ORIGIN.y);
  return dist <= 26 + halfDiagMm;
}

function getWingViewportRelation(frame: RenderFrameContext): 'outside' | 'inside' | 'partial' {
  if (!isButterflyNearViewport(frame)) return 'outside';
  if (frame.camera.zoomExp > 1.85) {
    const hw = (frame.width * 0.5) / frame.pxPerMm;
    const hh = (frame.height * 0.5) / frame.pxPerMm;
    const pts = [
      worldToButterflyLocal(frame.camera.x, frame.camera.y),
      worldToButterflyLocal(frame.camera.x - hw, frame.camera.y - hh),
      worldToButterflyLocal(frame.camera.x + hw, frame.camera.y - hh),
      worldToButterflyLocal(frame.camera.x + hw, frame.camera.y + hh),
      worldToButterflyLocal(frame.camera.x - hw, frame.camera.y + hh),
    ];
    if (pts.every((pt) => isInsideButterflyWingLocal(pt.bx, pt.by))) return 'inside';
    if (
      frame.camera.zoomExp > 2.4 &&
      pts.every((pt) => Math.abs(pt.bx) < 0.7 || Math.abs(pt.bx) > 21.5 || pt.by < -14 || pt.by > 15.5)
    ) {
      return 'outside';
    }
  }
  return 'partial';
}

function getEyeViewportRelation(
  frame: RenderFrameContext,
  eyes: ReadonlyArray<typeof BUTTERFLY_RIGHT_EYE>
): { rel: 'outside' | 'inside' | 'partial'; eye: typeof BUTTERFLY_LEFT_EYE | null } {
  const halfDiagMm = Math.hypot(frame.width * 0.5, frame.height * 0.5) / frame.pxPerMm;
  const camLocal = worldToButterflyLocal(frame.camera.x, frame.camera.y);
  for (const eye of eyes) {
    const d = Math.hypot(camLocal.bx - eye.bx, camLocal.by - eye.by);
    if (d <= eye.r * 1.1 + halfDiagMm) {
      if (d + halfDiagMm < eye.r * 0.96 && frame.camera.zoomExp > 2.2) {
        return { rel: 'inside', eye };
      }
      return { rel: 'partial', eye };
    }
  }
  return { rel: 'outside', eye: null };
}

/**
 * Main entry point for Path B: Photorealistic Blue Morpho Butterfly (L0 Macro -> L5 Nano Photonics)
 */
export function renderMorphoButterfly(frame: RenderFrameContext, lod: LodWeights): void {
  if (!isButterflyNearViewport(frame)) return;

  const { ctx, controls, mode, time, camera } = frame;
  const light01 = controls.lightIntensity / 100;
  const morpho = computeMorphoColor(mode, controls.lightAngle, light01);

  const breathAmount = smoothstep(1.1, 0.2, camera.zoomExp);
  const wingFlex = 1 - 0.042 * (0.5 + 0.5 * Math.sin(time * 1.45)) * breathAmount;

  const hdMorphoLoaded = Boolean(getHdAsset('morphoMacro', mode));
  const activeEyes = hdMorphoLoaded
    ? [BUTTERFLY_RIGHT_EYE]
    : [BUTTERFLY_LEFT_EYE, BUTTERFLY_RIGHT_EYE];

  // 1) L0-L1 Photorealistic Macro Morpho (satin scale grain, fluted veins, velvet thorax hairs, eyes)
  const macroAlpha = Math.max(lod.L0, lod.L1 * 0.9, lod.L2 * 0.45);
  if (macroAlpha > 0.005) {
    renderButterflyMacroL0L1(frame, macroAlpha, lod.L0, lod.L1, wingFlex, morpho, light01);
  }

  // 2) Wing Micro & Nano Layers
  const wingRel = getWingViewportRelation(frame);
  if (
    wingRel !== 'outside' &&
    (lod.L1 > 0.01 || lod.L2 > 0.01 || lod.L3 > 0.01 || lod.L4 > 0.01 || lod.L5 > 0.01)
  ) {
    ctx.save();
    if (wingRel === 'partial') {
      traceAllWingsClip(ctx, frame, wingFlex);
      ctx.clip();
    }

    if (camera.zoomExp > 1.75) {
      const backAlpha = smoothstep(1.75, 2.5, camera.zoomExp);
      ctx.save();
      ctx.globalAlpha = backAlpha;
      ctx.fillStyle = mode === 'sem' ? '#0b0d12' : mode === 'fluorescence' ? '#02040a' : '#050914';
      ctx.fillRect(0, 0, frame.width, frame.height);
      ctx.restore();
    }

    const scaleVis = Math.max(lod.L1 * 0.42, lod.L2, lod.L3 * 0.3);
    if (scaleVis > 0.01 && camera.zoomExp > 1.1) {
      renderWingScalesL2(frame, clamp(scaleVis, 0, 1), morpho, light01);
    }

    if (lod.L3 > 0.01 && camera.zoomExp > 2.65) {
      renderScaleRidgesL3(frame, lod.L3, morpho, light01);
    }

    const photonicVis = clamp(lod.L4 * 0.85 + lod.L5, 0, 1);
    if (photonicVis > 0.01 && camera.zoomExp > 3.9) {
      renderPhotonicChristmasTreeL5(frame, photonicVis, morpho, light01);
    }

    ctx.restore();
  }

  // 3) Compound Eye Ommatidia & Corneal Anti-Reflective Nano-Nipples
  const eyeInfo = getEyeViewportRelation(frame, activeEyes);
  if (
    eyeInfo.rel !== 'outside' &&
    (lod.L2 > 0.01 || lod.L3 > 0.01 || lod.L4 > 0.01 || lod.L5 > 0.01)
  ) {
    const ommaVis = clamp((lod.L2 + lod.L3 * 0.85) * smoothstep(1.42, 1.82, camera.zoomExp), 0, 1);
    const nippleVis = clamp(lod.L4 * 0.75 + lod.L5, 0, 1);
    const eyeOverlayAlpha = clamp(Math.max(ommaVis, nippleVis), 0, 1);

    ctx.save();
    if (eyeInfo.rel === 'partial') {
      ctx.beginPath();
      for (const eye of activeEyes) {
        const s = projBF(eye.bx, eye.by, frame, 1.0);
        const rPx = eye.r * frame.pxPerMm;
        ctx.moveTo(s.x + rPx, s.y);
        ctx.arc(s.x, s.y, rPx, 0, Math.PI * 2);
      }
      ctx.clip();
    }

    if (camera.zoomExp > 1.7 && eyeOverlayAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = eyeOverlayAlpha * smoothstep(1.7, 2.35, camera.zoomExp);
      ctx.fillStyle = mode === 'sem' ? '#0e1116' : mode === 'fluorescence' ? '#03060f' : '#060910';
      ctx.fillRect(0, 0, frame.width, frame.height);
      ctx.restore();
    }

    if (ommaVis > 0.01) {
      renderCompoundEyeOmmatidiaL2L3(frame, ommaVis, light01);
    }

    if (nippleVis > 0.01 && camera.zoomExp > 3.95) {
      renderCornealNanopillarsL4L5(frame, nippleVis, light01);
    }

    // Soft curved spherical edge rim shading when viewing the eye perimeter at intermediate zoom
    if (eyeInfo.rel === 'partial' && eyeOverlayAlpha > 0.05) {
      for (const eye of activeEyes) {
        const s = projBF(eye.bx, eye.by, frame, 1.0);
        const rPx = eye.r * frame.pxPerMm;
        if (rPx < 8 || rPx > Math.max(frame.width, frame.height) * 2.5) continue;
        const rimG = ctx.createRadialGradient(s.x, s.y, rPx * 0.56, s.x, s.y, rPx);
        rimG.addColorStop(0, 'rgba(0, 0, 0, 0)');
        rimG.addColorStop(0.76, `rgba(6, 9, 14, ${0.46 * eyeOverlayAlpha})`);
        rimG.addColorStop(1, `rgba(5, 7, 11, ${0.9 * eyeOverlayAlpha})`);
        ctx.fillStyle = rimG;
        ctx.beginPath();
        ctx.arc(s.x, s.y, rPx, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }
}

// ============================================================
// L0-L1: PHOTOREALISTIC MORPHO MACRO PORTRAIT (SATIN SCALE GRAIN + VELVET HAIRS)
// ============================================================
function renderButterflyMacroL0L1(
  frame: RenderFrameContext,
  overallAlpha: number,
  l0Alpha: number,
  l1Alpha: number,
  flex: number,
  morpho: MorphoIridescence,
  light01: number
): void {
  const { ctx, pxPerMm, mode, controls } = frame;
  const lightRad = (controls.lightAngle * Math.PI) / 180;

  ctx.save();
  ctx.globalAlpha = overallAlpha;

  // === REAL MUSEUM OF TOULOUSE PHOTOGRAPHIC MORPHO MENELAUS SPECIMEN (ALPHA-MATTED) ===
  const hdMorpho = getHdAsset('morphoMacro', mode);
  if (hdMorpho) {
    const centerS = projBF(0, 0, frame, 1.0);
    const drawW = 41.6 * pxPerMm * flex;
    const drawH = (41.6 * (hdMorpho.height / hdMorpho.width)) * pxPerMm;
    // Align thorax/head/eyes accurately with world.ts anchors (head sits at ~36% from top -> by ≈ -5.5mm)
    const offsetX = -drawW * 0.5;
    const offsetY = -drawH * 0.525;

    // 1) Realistic soft multi-depth cast shadow on the leaf blade underneath
    if (l0Alpha > 0.04 && mode !== 'fluorescence' && drawW < 10000) {
      ctx.save();
      const shX = -Math.sin(lightRad) * 2.5 * pxPerMm;
      const shY = (2.3 + Math.cos(lightRad) * 1.1) * pxPerMm;
      ctx.translate(centerS.x + shX, centerS.y + shY);
      ctx.rotate(BUTTERFLY_ANGLE);
      ctx.globalAlpha = l0Alpha * 0.58;
      ctx.filter = 'brightness(0) blur(12px)';
      drawImageViewportCropped(
        ctx,
        hdMorpho,
        offsetX,
        offsetY,
        drawW,
        drawH,
        centerS.x + shX,
        centerS.y + shY,
        BUTTERFLY_ANGLE,
        frame.width,
        frame.height,
        64
      );
      ctx.filter = 'none';
      ctx.restore();
    }

    // 2) Draw Real Photographic Blue Morpho Butterfly (viewport-cropped so Chromium/Skia never drops it at 50x–200x!)
    ctx.save();
    ctx.translate(centerS.x, centerS.y);
    ctx.rotate(BUTTERFLY_ANGLE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const exp = mode === 'sem' ? lerp(0.82, 1.18, light01) : lerp(0.65, 1.22, light01);
    const hueShift = mode === 'sem' ? 0 : Math.round(-controls.lightAngle * 0.52);
    const filterParts: string[] = [];
    if (Math.abs(exp - 1) > 0.03) filterParts.push(`brightness(${exp.toFixed(2)})`);
    if (hueShift !== 0) filterParts.push(`hue-rotate(${hueShift}deg)`);
    if (mode === 'brightfield') filterParts.push('contrast(1.06) saturate(1.12)');
    if (filterParts.length > 0) ctx.filter = filterParts.join(' ');

    drawImageViewportCropped(
      ctx,
      hdMorpho,
      offsetX,
      offsetY,
      drawW,
      drawH,
      centerS.x,
      centerS.y,
      BUTTERFLY_ANGLE,
      frame.width,
      frame.height,
      32
    );
    ctx.filter = 'none';
    ctx.restore();

    ctx.restore();
    return;
  }

  // 1) Multi-layered Soft Realistic Cast Shadow onto the Bumpy Leaf Blade (wing elevation shadow!)
  if (l0Alpha > 0.04 && mode !== 'fluorescence') {
    ctx.save();
    ctx.globalAlpha = l0Alpha * 0.56;
    const shX = -Math.sin(lightRad) * 2.4 * pxPerMm;
    const shY = (2.1 + Math.cos(lightRad) * 1.1) * pxPerMm;
    ctx.translate(shX, shY);
    traceAllWingsClip(ctx, frame, flex * 0.98);
    ctx.fillStyle = 'rgba(2, 8, 5, 0.76)';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
    ctx.shadowBlur = Math.min(34, 2.8 * pxPerMm);
    ctx.fill();
    ctx.restore();
  }

  // 2) Photorealistic Satin-Iridescent Wing Pairs (Hindwings behind Forewings)
  const grainPat = getWingGrainPattern(ctx);

  const drawWingPair = (isForewing: boolean) => {
    for (const side of [-1, 1] as const) {
      // Soft inter-wing cast shadow (forewing casts real shadow onto hindwing!)
      if (isForewing && l0Alpha > 0.05 && mode !== 'fluorescence') {
        ctx.save();
        ctx.translate(-Math.sin(lightRad) * 0.5 * pxPerMm, 0.7 * pxPerMm);
        traceForewing(ctx, frame, side, flex);
        ctx.fillStyle = 'rgba(2, 6, 14, 0.42)';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
        ctx.shadowBlur = Math.min(16, 1.2 * pxPerMm);
        ctx.fill();
        ctx.restore();
      }

      if (isForewing) traceForewing(ctx, frame, side, flex);
      else traceHindwing(ctx, frame, side, flex);

      // Rich velvety melanin dark base
      ctx.fillStyle =
        mode === 'sem' ? '#242931' : mode === 'fluorescence' ? '#070515' : '#090b11';
      ctx.fill();

      ctx.save();
      ctx.clip();

      const innerP = projBF(side * 1.1, isForewing ? -2.0 : 2.8, frame, flex);
      const outerP = projBF(
        side * (isForewing ? 17.5 : 13.0),
        isForewing ? -9.5 : 11.5,
        frame,
        flex
      );

      // Deep naturalistic Morpho sapphire-to-velvet-black feathered radial transition
      const radGrad = ctx.createRadialGradient(
        innerP.x,
        innerP.y,
        pxPerMm * 0.4,
        lerp(innerP.x, outerP.x, 0.42),
        lerp(innerP.y, outerP.y, 0.42),
        pxPerMm * (isForewing ? 15.6 : 11.4)
      );

      if (mode === 'sem') {
        radGrad.addColorStop(0, '#c0cad8');
        radGrad.addColorStop(0.58, '#7a8492');
        radGrad.addColorStop(0.8, '#2d333d');
        radGrad.addColorStop(0.95, '#191d24');
        radGrad.addColorStop(1, '#586270');
      } else if (mode === 'fluorescence') {
        radGrad.addColorStop(0, morpho.bright);
        radGrad.addColorStop(0.5, morpho.primary);
        radGrad.addColorStop(0.76, morpho.deep);
        radGrad.addColorStop(0.92, '#060412');
        radGrad.addColorStop(1, '#120a2e');
      } else {
        // Real *Morpho menelaus*: deep dark blue at thorax base -> dazzling metallic sapphire mid-wing -> feathered smoky black border!
        radGrad.addColorStop(0, `hsl(${morpho.hue + 14}, 76%, ${lerp(18, 28, light01)}%)`);
        radGrad.addColorStop(0.24, morpho.primary);
        radGrad.addColorStop(0.56, morpho.bright);
        radGrad.addColorStop(0.74, morpho.deep);
        radGrad.addColorStop(0.84, '#0c0d14');
        radGrad.addColorStop(1, '#07080c');
      }
      ctx.fillStyle = radGrad;
      ctx.fillRect(0, 0, frame.width, frame.height);

      // Anisotropic sweeping metallic satin highlight band responding smoothly to lightAngle!
      const angleBias = clamp(controls.lightAngle / 60, -1, 1) * side;
      const bandA = projBF(side * (4 + angleBias * 4), isForewing ? -11 : -1, frame, flex);
      const bandB = projBF(side * (16 + angleBias * 3), isForewing ? 2 : 13, frame, flex);
      const satinGrad = ctx.createLinearGradient(bandA.x, bandA.y, bandB.x, bandB.y);
      if (mode === 'brightfield') {
        satinGrad.addColorStop(0, 'rgba(0, 0, 0, 0.24)');
        satinGrad.addColorStop(0.32, `hsla(${morpho.accentHue}, 95%, 72%, ${0.34 * light01})`);
        satinGrad.addColorStop(0.46, `hsla(${morpho.accentHue - 8}, 100%, 84%, ${0.42 * light01})`);
        satinGrad.addColorStop(0.65, `hsla(${morpho.hue + 10}, 85%, 36%, 0.12)`);
        satinGrad.addColorStop(1, 'rgba(4, 6, 16, 0.32)');
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = satinGrad;
        ctx.fillRect(0, 0, frame.width, frame.height);
        ctx.restore();
      } else if (mode === 'fluorescence') {
        satinGrad.addColorStop(0, 'rgba(0,0,0,0)');
        satinGrad.addColorStop(0.45, `hsla(${morpho.accentHue}, 100%, 72%, ${0.44 * light01})`);
        satinGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = satinGrad;
        ctx.fillRect(0, 0, frame.width, frame.height);
        ctx.restore();
      }

      // Overlay microscopic shimmering scale-row satin texture (eliminates plastic vector look!)
      if (grainPat) {
        ctx.save();
        const origin = projBF(0, 0, frame, 1.0);
        ctx.translate(origin.x, origin.y);
        ctx.rotate(BUTTERFLY_ANGLE + side * 0.25);
        ctx.globalCompositeOperation = 'overlay';
        ctx.globalAlpha = overallAlpha * (mode === 'sem' ? 0.85 : 0.72);
        ctx.fillStyle = grainPat;
        ctx.fillRect(-frame.width, -frame.height, frame.width * 2, frame.height * 2);
        ctx.restore();
      }

      // Fluted 3D Wing Membrane Venation (paired dark shadow groove + luminous satin ridge!)
      const veinTargets = isForewing
        ? [
            [18.8, -10.8],
            [19.2, -8.2],
            [18.2, -5.5],
            [17.1, -2.6],
            [15.4, 0.45],
            [11.8, 1.55],
          ]
        : [
            [13.4, 3.0],
            [13.8, 6.0],
            [12.0, 9.7],
            [9.1, 12.6],
            [5.8, 13.4],
            [3.2, 11.6],
          ];

      const root = projBF(side * 1.1, isForewing ? -1.4 : 2.1, frame, flex);
      ctx.lineCap = 'round';
      for (const [vx, vy] of veinTargets) {
        const vp = projBF(side * vx, vy, frame, flex);
        const mid = projBF(side * (vx * 0.48), lerp(isForewing ? -1.4 : 2.1, vy, 0.44), frame, flex);

        // Soft fluted shadow beside each vein (creates realistic pleated butterfly wing relief!)
        ctx.beginPath();
        ctx.moveTo(root.x + 1, root.y + 1.4);
        ctx.quadraticCurveTo(mid.x + 1, mid.y + 1.4, vp.x + 1, vp.y + 1.4);
        ctx.lineWidth = Math.max(1.2, 0.56 * pxPerMm);
        ctx.strokeStyle =
          mode === 'sem' ? 'rgba(6, 8, 12, 0.65)' : 'rgba(4, 8, 18, 0.42)';
        ctx.stroke();

        // Crisp slender dark chitin vein core
        ctx.beginPath();
        ctx.moveTo(root.x, root.y);
        ctx.quadraticCurveTo(mid.x, mid.y, vp.x, vp.y);
        ctx.lineWidth = Math.max(0.5, 0.22 * pxPerMm);
        ctx.strokeStyle =
          mode === 'sem'
            ? 'rgba(225, 234, 246, 0.62)'
            : mode === 'fluorescence'
              ? `hsla(${morpho.accentHue}, 95%, 72%, 0.48)`
              : 'rgba(10, 14, 24, 0.72)';
        ctx.stroke();
      }

      // Authentic Powdery Marginal Cream-White Scale Clusters (feathered soft edges, NOT flat geometric dots!)
      if (isForewing) {
        const spots = [
          [17.8, -9.9, 0.55, 0.34],
          [18.1, -7.3, 0.48, 0.3],
          [17.1, -4.6, 0.44, 0.26],
          [15.8, -2.0, 0.38, 0.24],
          [14.2, 0.2, 0.32, 0.2],
          [12.6, -9.4, 0.62, 0.32], // classic Morpho costal white spot near leading edge!
        ];
        for (const [sx, sy, rx, ry] of spots) {
          const sp = projBF(side * sx, sy, frame, flex);
          const sr = Math.max(1.2, rx * pxPerMm);
          const sg = ctx.createRadialGradient(sp.x, sp.y, 0, sp.x, sp.y, sr);
          if (mode === 'sem') {
            sg.addColorStop(0, 'rgba(244, 249, 255, 0.85)');
            sg.addColorStop(0.6, 'rgba(210, 222, 236, 0.45)');
            sg.addColorStop(1, 'rgba(0, 0, 0, 0)');
          } else if (mode === 'fluorescence') {
            sg.addColorStop(0, 'rgba(195, 250, 255, 0.92)');
            sg.addColorStop(0.5, 'rgba(95, 225, 255, 0.45)');
            sg.addColorStop(1, 'rgba(0, 0, 0, 0)');
          } else {
            sg.addColorStop(0, 'rgba(242, 246, 238, 0.88)');
            sg.addColorStop(0.55, 'rgba(218, 232, 242, 0.48)');
            sg.addColorStop(1, 'rgba(200, 220, 235, 0)');
          }
          ctx.fillStyle = sg;
          ctx.beginPath();
          ctx.ellipse(sp.x, sp.y, sr, Math.max(1.0, ry * pxPerMm), side * 0.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Soft basal dark hair-tuft blending wing root organically into fuzzy thorax!
      const tuftP = projBF(side * 2.0, isForewing ? -0.8 : 4.2, frame, flex);
      const tuftG = ctx.createRadialGradient(tuftP.x, tuftP.y, 0, tuftP.x, tuftP.y, 3.8 * pxPerMm);
      tuftG.addColorStop(0, mode === 'sem' ? 'rgba(42, 48, 56, 0.65)' : 'rgba(6, 10, 18, 0.52)');
      tuftG.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = tuftG;
      ctx.beginPath();
      ctx.arc(tuftP.x, tuftP.y, 3.8 * pxPerMm, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  };

  drawWingPair(false);
  drawWingPair(true);

  // 3) Tapered Slender Antennae with Natural Curve & Slight Specular Glint
  for (const side of [-1, 1] as const) {
    const a0 = projBF(side * 0.4, -6.2, frame, 1.0);
    const ac1 = projBF(side * 1.4, -9.2, frame, 1.0);
    const ac2 = projBF(side * 3.1, -11.5, frame, 1.0);
    const aTip = projBF(side * 4.5, -13.0, frame, 1.0);

    // Subtle cast shadow
    if (mode !== 'fluorescence') {
      ctx.beginPath();
      ctx.moveTo(a0.x + 2, a0.y + 3);
      ctx.bezierCurveTo(ac1.x + 3, ac1.y + 4, ac2.x + 4, ac2.y + 5, aTip.x + 5, aTip.y + 6);
      ctx.lineWidth = Math.max(0.8, 0.22 * pxPerMm);
      ctx.strokeStyle = 'rgba(2, 8, 5, 0.35)';
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(a0.x, a0.y);
    ctx.bezierCurveTo(ac1.x, ac1.y, ac2.x, ac2.y, aTip.x, aTip.y);
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.75, 0.2 * pxPerMm);
    ctx.strokeStyle =
      mode === 'sem'
        ? '#cbd5e1'
        : mode === 'fluorescence'
          ? 'rgba(110, 225, 255, 0.85)'
          : '#161920';
    ctx.stroke();

    // Elongated natural antennal club
    ctx.beginPath();
    ctx.ellipse(aTip.x, aTip.y, Math.max(1.2, 0.42 * pxPerMm), Math.max(0.8, 0.22 * pxPerMm), BUTTERFLY_ANGLE + side * 0.7, 0, Math.PI * 2);
    ctx.fillStyle =
      mode === 'sem' ? '#eef5fc' : mode === 'fluorescence' ? '#7bf2ff' : '#26211c';
    ctx.fill();
  }

  // 4) Coiled Annulated Siphoning Proboscis
  const probOrigin = projBF(0, -6.5, frame, 1.0);
  const spiralCenter = projBF(0, -7.65, frame, 1.0);
  const maxR = 1.0 * pxPerMm;
  if (maxR > 1.5) {
    ctx.save();
    ctx.beginPath();
    const turns = 2.65;
    const steps = l1Alpha > 0.1 ? 72 : 36;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const theta = -Math.PI * 0.5 + f * turns * Math.PI * 2;
      const r = maxR * (1 - f * 0.82);
      const sx = spiralCenter.x + Math.cos(theta) * r;
      const sy = spiralCenter.y + Math.sin(theta) * r;
      if (i === 0) {
        ctx.moveTo(probOrigin.x, probOrigin.y);
        ctx.lineTo(sx, sy);
      } else {
        ctx.lineTo(sx, sy);
      }
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.85, 0.22 * pxPerMm);
    ctx.strokeStyle =
      mode === 'sem'
        ? '#d4dee9'
        : mode === 'fluorescence'
          ? 'rgba(90, 232, 255, 0.85)'
          : '#2d2118';
    ctx.stroke();

    if (l1Alpha > 0.08) {
      ctx.lineWidth = Math.max(0.5, 0.08 * pxPerMm);
      ctx.strokeStyle =
        mode === 'sem' ? '#ffffff' : mode === 'fluorescence' ? '#d4fbff' : 'rgba(182, 146, 102, 0.68)';
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5) Velvety Furry Thorax, Segmented Abdomen & Head Capsule (layered micro-hairs, zero cartoon oval!)
  const bodyCenter = projBF(0, 2.2, frame, 1.0);
  ctx.save();
  ctx.translate(bodyCenter.x, bodyCenter.y);
  ctx.rotate(BUTTERFLY_ANGLE);

  // Soft body shadow
  if (mode !== 'fluorescence') {
    ctx.fillStyle = 'rgba(2, 6, 10, 0.55)';
    ctx.beginPath();
    ctx.ellipse(0.35 * pxPerMm, 0.2 * pxPerMm, 1.6 * pxPerMm, 6.8 * pxPerMm, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tapered Abdomen
  const abdGrad = ctx.createLinearGradient(-1.1 * pxPerMm, 0, 1.1 * pxPerMm, 0);
  if (mode === 'sem') {
    abdGrad.addColorStop(0, '#c8d2de');
    abdGrad.addColorStop(0.45, '#525b68');
    abdGrad.addColorStop(1, '#1e232a');
  } else if (mode === 'fluorescence') {
    abdGrad.addColorStop(0, '#2e4e8c');
    abdGrad.addColorStop(0.5, '#121a38');
    abdGrad.addColorStop(1, '#080b1c');
  } else {
    abdGrad.addColorStop(0, '#2c3d58');
    abdGrad.addColorStop(0.42, '#141924');
    abdGrad.addColorStop(1, '#090b10');
  }
  ctx.beginPath();
  ctx.ellipse(0, 2.5 * pxPerMm, 0.98 * pxPerMm, 4.05 * pxPerMm, 0, 0, Math.PI * 2);
  ctx.fillStyle = abdGrad;
  ctx.fill();

  // Subtle natural abdominal segments with fuzzy rim hair
  for (let seg = -2; seg <= 3; seg++) {
    const sy = (2.1 + seg * 1.08) * pxPerMm;
    const sw = Math.max(0.2, 1 - Math.abs(seg - 0.5) * 0.2) * 0.92 * pxPerMm;
    ctx.beginPath();
    ctx.moveTo(-sw, sy);
    ctx.quadraticCurveTo(0, sy + 0.32 * pxPerMm, sw, sy);
    ctx.lineWidth = Math.max(0.5, 0.12 * pxPerMm);
    ctx.strokeStyle =
      mode === 'sem'
        ? 'rgba(225, 234, 246, 0.55)'
        : mode === 'fluorescence'
          ? 'rgba(90, 210, 255, 0.35)'
          : 'rgba(110, 155, 215, 0.22)';
    ctx.stroke();
  }

  // Sculpted Thorax Base
  const thxGrad = ctx.createRadialGradient(
    -0.38 * pxPerMm,
    -4.1 * pxPerMm,
    0.18 * pxPerMm,
    0,
    -3.7 * pxPerMm,
    2.5 * pxPerMm
  );
  if (mode === 'sem') {
    thxGrad.addColorStop(0, '#dde6f2');
    thxGrad.addColorStop(0.55, '#66707e');
    thxGrad.addColorStop(1, '#1d222a');
  } else if (mode === 'fluorescence') {
    thxGrad.addColorStop(0, 'rgba(98, 175, 255, 0.85)');
    thxGrad.addColorStop(1, '#080c1e');
  } else {
    thxGrad.addColorStop(0, '#32486b');
    thxGrad.addColorStop(0.52, '#141a26');
    thxGrad.addColorStop(1, '#080b12');
  }
  ctx.beginPath();
  ctx.ellipse(0, -3.7 * pxPerMm, 1.45 * pxPerMm, 2.55 * pxPerMm, 0, 0, Math.PI * 2);
  ctx.fillStyle = thxGrad;
  ctx.fill();

  // Photorealistic Velvet Thoracic Setae / Fur Hairs (hundreds of tiny silky rim-lit bristles!)
  if (pxPerMm > 4.5) {
    const hairCount = 64;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.45, 0.085 * pxPerMm);
    for (let h = 0; h < hairCount; h++) {
      const a = (h / hairCount) * Math.PI * 2;
      const radF = 0.45 + hash1D(h, 409) * 0.62;
      const hx0 = Math.cos(a) * 1.32 * radF * pxPerMm;
      const hy0 = (-3.7 + Math.sin(a) * 2.35 * radF) * pxPerMm;
      const hLen = (0.32 + hash1D(h, 419) * 0.42) * pxPerMm;
      const dirA = a + (hash1D(h, 421) - 0.5) * 0.55;
      ctx.beginPath();
      ctx.moveTo(hx0, hy0);
      ctx.lineTo(hx0 + Math.cos(dirA) * hLen, hy0 + Math.sin(dirA) * hLen);
      const highlight = Math.cos(dirA + 2.2) * 0.5 + 0.5;
      ctx.strokeStyle =
        mode === 'sem'
          ? `rgba(232, 240, 250, ${0.28 + highlight * 0.52})`
          : mode === 'fluorescence'
            ? `rgba(110, 215, 255, ${0.22 + highlight * 0.42})`
            : `hsla(${morpho.hue}, 52%, ${lerp(24, 58, highlight * light01)}%, ${0.28 + highlight * 0.35})`;
      ctx.stroke();
    }
  }

  // Head Capsule
  ctx.beginPath();
  ctx.ellipse(0, -7.65 * pxPerMm, 1.28 * pxPerMm, 1.02 * pxPerMm, 0, 0, Math.PI * 2);
  ctx.fillStyle = mode === 'sem' ? '#5e6876' : mode === 'fluorescence' ? '#162442' : '#131924';
  ctx.fill();
  ctx.restore();

  // 6) Glossy Multi-Reflected Hemispherical Compound Eyes with Dark Optical Pseudopupil!
  for (const eye of [BUTTERFLY_LEFT_EYE, BUTTERFLY_RIGHT_EYE]) {
    const es = projBF(eye.bx, eye.by, frame, 1.0);
    const er = eye.r * pxPerMm;
    const lxOff = Math.sin(lightRad) * er * 0.32;
    const lyOff = -Math.cos(lightRad) * er * 0.32;

    const eyeGrad = ctx.createRadialGradient(es.x + lxOff, es.y + lyOff, er * 0.05, es.x, es.y, er);
    if (mode === 'sem') {
      eyeGrad.addColorStop(0, '#f4f8fd');
      eyeGrad.addColorStop(0.5, '#7e8896');
      eyeGrad.addColorStop(0.88, '#262c36');
      eyeGrad.addColorStop(1, '#b8c4d2');
    } else if (mode === 'fluorescence') {
      eyeGrad.addColorStop(0, '#88f6ff');
      eyeGrad.addColorStop(0.45, '#1b64a4');
      eyeGrad.addColorStop(1, '#050c1d');
    } else {
      eyeGrad.addColorStop(0, '#625648');
      eyeGrad.addColorStop(0.32, '#2a282c');
      eyeGrad.addColorStop(0.76, '#12151d');
      eyeGrad.addColorStop(1, '#07090e');
    }

    ctx.beginPath();
    ctx.arc(es.x, es.y, er, 0, Math.PI * 2);
    ctx.fillStyle = eyeGrad;
    ctx.fill();

    // Realistic dark pseudopupil spot in center of insect compound eye
    if (mode === 'brightfield') {
      const pp = ctx.createRadialGradient(es.x, es.y, 0, es.x, es.y, er * 0.45);
      pp.addColorStop(0, 'rgba(2, 4, 8, 0.85)');
      pp.addColorStop(1, 'rgba(2, 4, 8, 0)');
      ctx.fillStyle = pp;
      ctx.beginPath();
      ctx.arc(es.x, es.y, er * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp sky-window specular glint
    ctx.beginPath();
    ctx.ellipse(
      es.x + lxOff * 0.9,
      es.y + lyOff * 0.9,
      er * 0.24,
      er * 0.14,
      lightRad - 0.5,
      0,
      Math.PI * 2
    );
    ctx.fillStyle =
      mode === 'sem'
        ? 'rgba(255, 255, 255, 0.72)'
        : `rgba(225, 244, 255, ${0.42 + light01 * 0.42})`;
    ctx.fill();
  }

  ctx.restore();
}

// ============================================================
// L2: PHOTOREALISTIC SHINGLED WING SCALES (DROP SHADOWS + METALLIC RIDGES)
// ============================================================
function renderWingScalesL2(
  frame: RenderFrameContext,
  alpha: number,
  morpho: MorphoIridescence,
  light01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode, controls } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const scaleWmm = 0.066;
  const rowHmm = 0.102;
  const scaleWpx = scaleWmm * pxPerMm;
  const rowHpx = rowHmm * pxPerMm;
  if (scaleWpx < 4.5) return;

  const camLocal = worldToButterflyLocal(camera.x, camera.y);
  const wingSign = camLocal.bx >= 0 ? 1 : -1;
  const scaleOrientAngle = BUTTERFLY_ANGLE + (wingSign > 0 ? 0.32 : -0.32);
  const cosA = Math.cos(-scaleOrientAngle);
  const sinA = Math.sin(-scaleOrientAngle);

  const dx = camera.x - BUTTERFLY_ORIGIN.x;
  const dy = camera.y - BUTTERFLY_ORIGIN.y;
  const camU = dx * cosA - dy * sinA;
  const camV = dx * sinA + dy * cosA;

  // === REAL ULTRA-HD SHINGLED BUTTERFLY WING SCALES MICROGRAPH (IRIDESCENT MORPHO GRADED) ===
  const hdScales = getHdAsset('wingScales', mode);
  if (hdScales) {
    const hueDeg = mode === 'sem' ? 0 : Math.round(-controls.lightAngle * 0.58);
    const extra = hueDeg !== 0 ? `hue-rotate(${hueDeg}deg) saturate(1.15)` : '';
    drawSeamlessPhotoLayer(
      ctx,
      hdScales,
      width,
      height,
      camU,
      camV,
      pxPerMm,
      0.86, // ~860 μm field showing crisp roof-tile serrated scales & longitudinal micro-ridges!
      scaleOrientAngle,
      alpha,
      light01,
      extra
    );
    return;
  }

  const viewRadMm = Math.hypot(halfW, halfH) / pxPerMm;
  const i0 = Math.floor(camU / scaleWmm);
  const j0 = Math.floor(camV / rowHmm);
  const fracU = camU - i0 * scaleWmm;
  const fracV = camV - j0 * rowHmm;

  const colsRange = Math.min(22, Math.ceil(viewRadMm / scaleWmm) + 2);
  const rowsRange = Math.min(18, Math.ceil(viewRadMm / rowHmm) + 2);
  const angleShift = clamp(controls.lightAngle / 60, -1, 1);

  ctx.save();
  ctx.translate(halfW, halfH);
  ctx.rotate(scaleOrientAngle);
  ctx.globalAlpha = alpha;

  for (let dj = -rowsRange; dj <= rowsRange; dj++) {
    const gy = j0 + dj;
    const stagger = (gy & 1) === 0 ? 0 : 0.5;

    for (let di = -colsRange; di <= colsRange; di++) {
      const gx = i0 + di;
      // Realistic ~4% tiny missing cover scale exposing dark velvety ground scale beneath!
      const isGroundExposed = hash2D(gx, gy, 743) < 0.045;
      const jitterX = (hash2D(gx, gy, 701) - 0.5) * 0.09;
      const jitterY = (hash2D(gx, gy, 709) - 0.5) * 0.08;

      const sx = ((di + 0.5 + stagger + jitterX) * scaleWmm - fracU) * pxPerMm;
      const sy = ((dj + 0.5 + jitterY) * rowHmm - fracV) * pxPerMm;

      if (
        Math.abs(sx) > Math.hypot(halfW, halfH) + scaleWpx * 1.5 ||
        Math.abs(sy) > Math.hypot(halfW, halfH) + rowHpx * 1.8
      ) {
        continue;
      }

      const w = scaleWpx * (0.88 + hash2D(gx, gy, 719) * 0.16);
      const h = rowHpx * 1.46;
      const hw = w * 0.5;
      const hh = h * 0.5;
      const teeth = 4;

      const traceScale = (offX = 0, offY = 0) => {
        ctx.beginPath();
        ctx.moveTo(sx - hw * 0.3 + offX, sy - hh + offY);
        ctx.quadraticCurveTo(sx - hw * 1.04 + offX, sy - hh * 0.25 + offY, sx - hw + offX, sy + hh * 0.72 + offY);
        for (let t = 0; t < teeth; t++) {
          const xMid = sx - hw + ((t + 0.5) / teeth) * w;
          const xRight = sx - hw + ((t + 1) / teeth) * w;
          const notchDepth = h * (0.11 + hash2D(gx * 7 + t, gy, 727) * 0.055);
          ctx.lineTo(xMid + offX, sy + hh + notchDepth * 0.45 + offY);
          ctx.lineTo(xRight + offX, sy + hh - notchDepth * 0.5 + offY);
        }
        ctx.quadraticCurveTo(sx + hw * 1.04 + offX, sy - hh * 0.25 + offY, sx + hw * 0.3 + offX, sy - hh + offY);
        ctx.closePath();
      };

      // 1) Tactile 3D Cast Drop Shadow under each overlapping shingle scale!
      if (mode !== 'fluorescence' && w > 12) {
        traceScale(w * 0.04, h * 0.08);
        ctx.fillStyle = 'rgba(2, 4, 10, 0.52)';
        ctx.fill();
      }

      // 2) Main Shingled Scale Body (zero cartoon dark stroke!)
      traceScale(0, 0);
      const tiltVar = (hash2D(gx, gy, 733) - 0.5) * 26;
      const glint = clamp(
        0.5 + 0.5 * Math.cos((hash2D(gx, gy, 739) - 0.5) * 2.6 - angleShift * 1.7),
        0,
        1
      );

      if (mode === 'sem') {
        const sg = ctx.createLinearGradient(sx, sy - hh, sx, sy + hh);
        sg.addColorStop(0, '#1c2128');
        sg.addColorStop(
          0.55,
          isGroundExposed
            ? '#404854'
            : `rgb(${102 + Math.round(glint * 68)}, ${108 + Math.round(glint * 68)}, ${118 + Math.round(glint * 68)})`
        );
        sg.addColorStop(0.92, '#d8e3f0');
        sg.addColorStop(1, '#ffffff');
        ctx.fillStyle = sg;
        ctx.fill();
      } else if (mode === 'fluorescence') {
        const hue = morpho.hue + tiltVar * 0.7;
        const sg = ctx.createLinearGradient(sx, sy - hh, sx, sy + hh);
        sg.addColorStop(0, `hsla(${hue + 20}, 88%, 11%, 0.92)`);
        sg.addColorStop(0.55, `hsla(${hue}, 94%, ${isGroundExposed ? 16 : 30 + glint * 24}%, 0.85)`);
        sg.addColorStop(1, `hsla(${hue - 24}, 100%, ${isGroundExposed ? 28 : 54 + glint * 24}%, 0.92)`);
        ctx.fillStyle = sg;
        ctx.fill();
      } else {
        const hue = morpho.hue + tiltVar * 0.45;
        const lumBase = isGroundExposed
          ? lerp(10, 18, light01)
          : lerp(22, 44, light01) + Math.pow(glint, 1.5) * 26;
        const sg = ctx.createLinearGradient(sx - hw * 0.35, sy - hh, sx + hw * 0.35, sy + hh);
        sg.addColorStop(0, `hsl(${hue + 14}, ${isGroundExposed ? 40 : 84}%, ${Math.max(7, lumBase - 22)}%)`);
        sg.addColorStop(0.45, `hsl(${hue}, ${isGroundExposed ? 48 : 94}%, ${lumBase}%)`);
        sg.addColorStop(0.86, `hsl(${hue - 14}, ${isGroundExposed ? 52 : 98}%, ${Math.min(82, lumBase + 16)}%)`);
        sg.addColorStop(1, `hsl(${hue - 22}, 100%, ${Math.min(88, lumBase + 22)}%)`);
        ctx.fillStyle = sg;
        ctx.fill();
      }

      // Fine longitudinal specular ridge striations across every scale!
      if (w > 16) {
        const stripeCount = Math.min(11, Math.max(5, Math.floor(w / 7)));
        ctx.beginPath();
        for (let s = 1; s < stripeCount; s++) {
          const fx = -0.84 + (s / stripeCount) * 1.68;
          ctx.moveTo(sx + hw * fx * 0.44, sy - hh * 0.88);
          ctx.lineTo(sx + hw * fx * 0.94, sy + hh * 0.94);
        }
        ctx.lineWidth = Math.max(0.5, w * 0.014);
        ctx.strokeStyle =
          mode === 'sem'
            ? 'rgba(245, 250, 255, 0.36)'
            : mode === 'fluorescence'
              ? 'rgba(130, 248, 255, 0.32)'
              : `hsla(${morpho.accentHue}, 100%, 84%, ${isGroundExposed ? 0.12 : 0.2 + glint * 0.36})`;
        ctx.stroke();

        // Thin bright grazing specular rim along distal serrated edge
        ctx.lineWidth = Math.max(0.55, w * 0.018);
        ctx.strokeStyle =
          mode === 'sem'
            ? 'rgba(255, 255, 255, 0.65)'
            : `hsla(${morpho.accentHue}, 100%, 82%, ${0.22 + glint * 0.32})`;
        traceScale(0, 0);
        ctx.stroke();
      }
    }
  }

  ctx.restore();
}

// ============================================================
// L3: PHOTOREALISTIC LONGITUDINAL RIDGES & CONCAVE CROSS-RIB GRATING
// ============================================================
function renderScaleRidgesL3(
  frame: RenderFrameContext,
  alpha: number,
  morpho: MorphoIridescence,
  light01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const ridgePitchMm = 0.0021;
  const ribPitchMm = 0.0007;
  const ridgePitchPx = ridgePitchMm * pxPerMm;
  const ribPitchPx = ribPitchMm * pxPerMm;
  if (ridgePitchPx < 6) return;

  const camLocal = worldToButterflyLocal(camera.x, camera.y);
  const wingSign = camLocal.bx >= 0 ? 1 : -1;
  const orientAngle = BUTTERFLY_ANGLE + (wingSign > 0 ? 0.32 : -0.32);
  const cosA = Math.cos(-orientAngle);
  const sinA = Math.sin(-orientAngle);

  const dx = camera.x - BUTTERFLY_ORIGIN.x;
  const dy = camera.y - BUTTERFLY_ORIGIN.y;
  const camU = dx * cosA - dy * sinA;
  const camV = dx * sinA + dy * cosA;

  const viewRadMm = Math.hypot(halfW, halfH) / pxPerMm;
  const i0 = Math.floor(camU / ridgePitchMm);
  const j0 = Math.floor(camV / ribPitchMm);
  const fracU = camU - i0 * ridgePitchMm;
  const fracV = camV - j0 * ribPitchMm;

  const ridgeCols = Math.min(46, Math.ceil(viewRadMm / ridgePitchMm) + 2);
  const ribRows = Math.min(76, Math.ceil(viewRadMm / ribPitchMm) + 2);
  const spanY = Math.hypot(halfW, halfH) + ridgePitchPx;
  const spanX = Math.hypot(halfW, halfH) + ridgePitchPx;

  ctx.save();
  ctx.translate(halfW, halfH);
  ctx.rotate(orientAngle);
  ctx.globalAlpha = alpha;

  // 1) Deep dark melanin inter-ridge troughs & curved sculpted cross-ribs (trabeculae)
  if (ribPitchPx >= 4) {
    ctx.beginPath();
    for (let dj = -ribRows; dj <= ribRows; dj++) {
      const y = (dj * ribPitchMm - fracV) * pxPerMm;
      ctx.moveTo(-spanX, y);
      ctx.lineTo(spanX, y);
    }
    ctx.lineWidth = clamp(ribPitchPx * 0.14, 0.8, 6.2);
    ctx.strokeStyle =
      mode === 'sem'
        ? 'rgba(138, 148, 162, 0.6)'
        : mode === 'fluorescence'
          ? `hsla(${morpho.hue + 14}, 90%, 38%, 0.48)`
          : `hsla(${morpho.hue + 14}, 74%, ${lerp(18, 30, light01)}%, 0.62)`;
    ctx.stroke();

    if (ribPitchPx > 14) {
      ctx.fillStyle = mode === 'sem' ? 'rgba(6, 8, 12, 0.65)' : 'rgba(2, 5, 14, 0.66)';
      for (let di = -ridgeCols; di <= ridgeCols; di++) {
        const xMid = ((di + 0.5) * ridgePitchMm - fracU) * pxPerMm;
        const winW = ridgePitchPx * 0.56;
        for (let dj = -ribRows; dj <= ribRows; dj++) {
          const yMid = ((dj + 0.5) * ribPitchMm - fracV) * pxPerMm;
          const winH = ribPitchPx * 0.56;
          ctx.beginPath();
          ctx.roundRect(xMid - winW * 0.5, yMid - winH * 0.5, winW, winH, Math.min(winW, winH) * 0.24);
          ctx.fill();
        }
      }
    }
  }

  // 2) Razor-sharp Fresnel-lit longitudinal chitin ridges
  const ridgeW = clamp(ridgePitchPx * 0.27, 2.2, 44);
  for (let di = -ridgeCols; di <= ridgeCols; di++) {
    const rx = (di * ridgePitchMm - fracU) * pxPerMm;
    const grad = ctx.createLinearGradient(rx - ridgeW * 0.72, 0, rx + ridgeW * 0.72, 0);
    if (mode === 'sem') {
      grad.addColorStop(0, '#14181e');
      grad.addColorStop(0.28, '#96a2b2');
      grad.addColorStop(0.46, '#ffffff');
      grad.addColorStop(0.56, '#c2ccd8');
      grad.addColorStop(0.75, '#464e5a');
      grad.addColorStop(1, '#14181e');
    } else if (mode === 'fluorescence') {
      grad.addColorStop(0, 'rgba(18, 8, 60, 0)');
      grad.addColorStop(0.32, morpho.primary);
      grad.addColorStop(0.5, morpho.bright);
      grad.addColorStop(0.68, morpho.primary);
      grad.addColorStop(1, 'rgba(18, 8, 60, 0)');
    } else {
      grad.addColorStop(0, '#070e20');
      grad.addColorStop(0.25, morpho.deep);
      grad.addColorStop(0.44, morpho.bright);
      grad.addColorStop(0.55, morpho.primary);
      grad.addColorStop(0.8, morpho.deep);
      grad.addColorStop(1, '#070e20');
    }

    ctx.fillStyle = grad;
    ctx.fillRect(rx - ridgeW * 0.7, -spanY, ridgeW * 1.4, spanY * 2);

    // Delicate overlapping shingle-like lamella crest steps along ridge
    if (ridgePitchPx > 26) {
      ctx.strokeStyle =
        mode === 'sem'
          ? 'rgba(255, 255, 255, 0.72)'
          : `hsla(${morpho.accentHue}, 100%, 84%, 0.48)`;
      ctx.lineWidth = Math.max(0.9, ridgeW * 0.065);
      ctx.beginPath();
      for (let dj = -ribRows; dj <= ribRows; dj++) {
        const y = (dj * ribPitchMm - fracV) * pxPerMm;
        ctx.moveTo(rx - ridgeW * 0.36, y);
        ctx.lineTo(rx + ridgeW * 0.36, y + ribPitchPx * 0.22);
      }
      ctx.stroke();
    }
  }

  ctx.restore();
}

// ============================================================
// L4-L5: CINEMA-GRADE CRYO-TEM / PHOTONIC CHRISTMAS-TREE NANOSTRUCTURE
// + VOLUMETRIC 450nm CONSTRUCTIVE INTERFERENCE OPTICS!
// ============================================================
function renderPhotonicChristmasTreeL5(
  frame: RenderFrameContext,
  alpha: number,
  morpho: MorphoIridescence,
  light01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode, controls, time } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const treeSpacingMm = 0.00052;
  const treeSpacingPx = treeSpacingMm * pxPerMm;
  if (treeSpacingPx < 24) return;

  // Anchor smoothly relative to MORPHO_WING_ANCHOR so Waypoint 4 ALWAYS frames 3 complete trees squarely centered!
  const dx = camera.x - MORPHO_WING_ANCHOR.x;
  const dy = camera.y - MORPHO_WING_ANCHOR.y;
  const i0 = Math.floor(dx / treeSpacingMm);
  const fracX = dx - i0 * treeSpacingMm;

  const bandHmm = 0.00145;
  const j0 = Math.floor(dy / bandHmm);
  const fracY = dy - j0 * bandHmm;

  const cols = Math.min(8, Math.ceil(halfW / treeSpacingPx) + 2);
  const rows = Math.min(2, Math.ceil(halfH / (bandHmm * pxPerMm)) + 1);

  const lightRad = (controls.lightAngle * Math.PI) / 180;
  const incX = Math.sin(lightRad);
  const incY = Math.cos(lightRad);
  const refX = Math.sin(lightRad);
  const refY = -Math.cos(lightRad);

  ctx.save();
  ctx.globalAlpha = alpha;

  // Deep cinematic nanoscale optical chamber backdrop
  const bg = ctx.createRadialGradient(halfW, halfH * 0.45, 20, halfW, halfH * 0.55, Math.max(width, height) * 0.78);
  if (mode === 'sem') {
    bg.addColorStop(0, '#181c24');
    bg.addColorStop(0.65, '#0d1016');
    bg.addColorStop(1, '#06080b');
  } else if (mode === 'fluorescence') {
    bg.addColorStop(0, '#0a0d22');
    bg.addColorStop(0.6, '#040612');
    bg.addColorStop(1, '#010207');
  } else {
    bg.addColorStop(0, '#07142b');
    bg.addColorStop(0.55, '#030a18');
    bg.addColorStop(1, '#02040a');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const treeH = treeSpacingPx * 0.92;
  const trunkW = treeSpacingPx * 0.088;
  const shelfCount = 9;
  const shelfPitch = (treeH * 0.88) / shelfCount;
  const shelfThick = shelfPitch * 0.28;

  for (let dj = -rows; dj <= rows; dj++) {
    // Center the primary row (dj=0 when camera at MORPHO_WING_ANCHOR) squarely in the vertical heart of the screen!
    const floorY = halfH + treeH * 0.44 + (dj * bandHmm - fracY) * pxPerMm;
    if (floorY < -treeH * 1.6 || floorY > height + treeH * 1.6) continue;

    // 1) Out-of-Focus Depth-of-Field Background Christmas-Tree Silhouettes (true 3D electron-microscopy parallax!)
    ctx.save();
    ctx.globalAlpha = alpha * 0.22;
    for (let di = -cols; di <= cols; di++) {
      const btx = halfW + ((di + 0.0) * treeSpacingMm - fracX) * pxPerMm;
      const bFloor = floorY - treeH * 0.06;
      const bTop = bFloor - treeH * 0.88;
      ctx.fillStyle = mode === 'sem' ? '#3c4450' : '#122645';
      ctx.fillRect(btx - trunkW * 0.4, bTop, trunkW * 0.8, treeH * 0.88);
      for (let s = 0; s < shelfCount; s++) {
        const sf = s / (shelfCount - 1);
        const sy = bFloor - (s + 0.8) * shelfPitch * 0.92;
        const span = treeSpacingPx * lerp(0.32, 0.11, sf);
        ctx.fillRect(btx - span, sy, span * 2, shelfThick * 0.85);
      }
    }
    ctx.restore();

    // 2) Rugged Spongy Melanin-Chitin Basal Lamina Cuticle (with organic trabecular dark pores!)
    const baseThick = treeSpacingPx * 0.26;
    const baseGrad = ctx.createLinearGradient(0, floorY, 0, floorY + baseThick);
    if (mode === 'sem') {
      baseGrad.addColorStop(0, '#b8c4d4');
      baseGrad.addColorStop(0.18, '#4e5766');
      baseGrad.addColorStop(0.7, '#21262f');
      baseGrad.addColorStop(1, '#0e1116');
    } else if (mode === 'fluorescence') {
      baseGrad.addColorStop(0, 'rgba(84, 72, 210, 0.72)');
      baseGrad.addColorStop(0.4, 'rgba(26, 16, 68, 0.88)');
      baseGrad.addColorStop(1, 'rgba(8, 5, 22, 0.96)');
    } else {
      baseGrad.addColorStop(0, '#2c2838');
      baseGrad.addColorStop(0.25, '#191622');
      baseGrad.addColorStop(0.75, '#0e0c14');
      baseGrad.addColorStop(1, '#06050a');
    }
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, floorY, width, baseThick);

    // Organic spongy trabecular pores inside the melanin base
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    for (let di = -cols; di <= cols; di++) {
      const gx = i0 + di;
      for (let p = 0; p < 5; p++) {
        const px = halfW + ((di + hash2D(gx, p, 901)) * treeSpacingMm - fracX) * pxPerMm;
        const py = floorY + baseThick * (0.24 + hash2D(gx, p, 907) * 0.56);
        const pr = treeSpacingPx * (0.025 + hash2D(gx, p, 911) * 0.032);
        ctx.beginPath();
        ctx.ellipse(px, py, pr * 1.4, pr * 0.8, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3) Silky Polychromatic Incident Light Wave Filaments (descending along lightAngle)
    if (light01 > 0.05) {
      for (let di = -cols; di <= cols; di++) {
        const tx = halfW + ((di + 0.5) * treeSpacingMm - fracX) * pxPerMm;
        const hitY = floorY - treeH * 0.52;
        const rayLen = treeH * 0.92;
        const startX = tx - incX * rayLen;
        const startY = hitY - incY * rayLen;

        ctx.save();
        ctx.globalCompositeOperation = mode === 'sem' ? 'source-over' : 'lighter';
        // Soft Tyndall volumetric shaft for incoming sunlight
        const shaftG = ctx.createLinearGradient(startX, startY, tx, hitY);
        shaftG.addColorStop(0, 'rgba(255, 255, 255, 0)');
        shaftG.addColorStop(0.55, `rgba(245, 248, 255, ${0.065 * light01})`);
        shaftG.addColorStop(1, `rgba(255, 255, 255, ${0.11 * light01})`);
        ctx.strokeStyle = shaftG;
        ctx.lineWidth = Math.max(8, treeSpacingPx * 0.14);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(tx, hitY);
        ctx.stroke();

        // Fine gossamer spectral wave filaments (Red ~650nm & Amber ~580nm absorb into melanin; Blue ~450nm reflects!)
        const waves =
          mode === 'sem'
            ? [
                {
                  color: `rgba(220, 232, 248, ${0.34 * light01})`,
                  wl: treeSpacingPx * 0.24,
                  amp: treeSpacingPx * 0.022,
                  off: 0,
                  penetrates: false,
                },
              ]
            : [
                {
                  color: `rgba(255, 76, 68, ${0.42 * light01})`,
                  wl: treeSpacingPx * 0.34,
                  amp: treeSpacingPx * 0.022,
                  off: -treeSpacingPx * 0.045,
                  penetrates: true,
                },
                {
                  color: `rgba(255, 198, 72, ${0.38 * light01})`,
                  wl: treeSpacingPx * 0.28,
                  amp: treeSpacingPx * 0.019,
                  off: 0,
                  penetrates: true,
                },
                {
                  color: `rgba(92, 212, 255, ${0.62 * light01})`,
                  wl: treeSpacingPx * 0.2,
                  amp: treeSpacingPx * 0.022,
                  off: treeSpacingPx * 0.045,
                  penetrates: false,
                },
              ];

        const perpX = -incY;
        const perpY = incX;

        for (const wv of waves) {
          const totalLen = wv.penetrates ? rayLen + treeH * 0.48 : rayLen;
          const steps = 88;
          ctx.beginPath();
          for (let s = 0; s <= steps; s++) {
            const f = s / steps;
            const dist = f * totalLen;
            let env = smoothstep(0, 0.22, f);
            if (wv.penetrates && dist > rayLen) {
              const penF = (dist - rayLen) / (treeH * 0.48);
              env *= Math.max(0, 1 - penF * 1.18);
            }
            const phase = (dist / wv.wl) * Math.PI * 2 - time * 6.8;
            const sway = Math.sin(phase) * wv.amp * env;
            const wx = startX + incX * dist + perpX * (wv.off + sway);
            const wy = startY + incY * dist + perpY * (wv.off + sway);
            if (s === 0) ctx.moveTo(wx, wy);
            else ctx.lineTo(wx, wy);
          }
          ctx.strokeStyle = wv.color;
          ctx.lineWidth = Math.max(0.9, treeSpacingPx * 0.0065);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 4) Sculpted Organic Cryo-TEM / Photonic Chitin Christmas-Tree Ridges (NO cartoon pills!)
    for (let di = -cols; di <= cols; di++) {
      const gx = i0 + di;
      const tx = halfW + ((di + 0.5) * treeSpacingMm - fracX) * pxPerMm;
      if (tx < -treeSpacingPx || tx > width + treeSpacingPx) continue;
      const topY = floorY - treeH;

      // Tapering organic vertical chitin trunk with flared root buttress
      ctx.beginPath();
      ctx.moveTo(tx - trunkW * 1.15, floorY + 2);
      ctx.quadraticCurveTo(tx - trunkW * 0.52, floorY - treeH * 0.12, tx - trunkW * 0.48, floorY - treeH * 0.25);
      ctx.lineTo(tx - trunkW * 0.16, topY);
      ctx.lineTo(tx + trunkW * 0.16, topY);
      ctx.lineTo(tx + trunkW * 0.48, floorY - treeH * 0.25);
      ctx.quadraticCurveTo(tx + trunkW * 0.52, floorY - treeH * 0.12, tx + trunkW * 1.15, floorY + 2);
      ctx.closePath();

      const trunkG = ctx.createLinearGradient(tx - trunkW, 0, tx + trunkW, 0);
      if (mode === 'sem') {
        trunkG.addColorStop(0, '#dce5f2');
        trunkG.addColorStop(0.45, '#525b68');
        trunkG.addColorStop(1, '#eef5fc');
      } else if (mode === 'fluorescence') {
        trunkG.addColorStop(0, 'rgba(95, 110, 255, 0.9)');
        trunkG.addColorStop(0.5, 'rgba(32, 24, 110, 0.92)');
        trunkG.addColorStop(1, 'rgba(110, 210, 255, 0.9)');
      } else {
        trunkG.addColorStop(0, '#5a7eb0');
        trunkG.addColorStop(0.48, '#17233b');
        trunkG.addColorStop(1, '#6896d4');
      }
      ctx.fillStyle = trunkG;
      ctx.fill();

      // 9 Alternating Tapered Knife-Edged Chitin Lamellae (curved organic biological shelves!)
      for (let s = 0; s < shelfCount; s++) {
        const frac = s / (shelfCount - 1);
        const baseY = floorY - (s + 0.72) * shelfPitch;
        const baseSpan = treeSpacingPx * lerp(0.38, 0.12, Math.pow(frac, 0.84));

        for (const side of [-1, 1] as const) {
          const staggerY = side === 1 ? -shelfPitch * 0.28 : 0;
          const organicVar = 0.88 + hash2D(gx * 13 + s, side + 3, 941) * 0.24;
          const span = baseSpan * organicVar;
          const sy = baseY + staggerY;
          const droop = shelfPitch * 0.16 * (1 - frac * 0.4); // real Morpho lamellae gently tilt downward/outward!
          const rootT = shelfThick * lerp(1.15, 0.72, frac);
          const tipT = rootT * 0.24;

          ctx.beginPath();
          ctx.moveTo(tx, sy - rootT * 0.55);
          ctx.quadraticCurveTo(
            tx + side * span * 0.52,
            sy - rootT * 0.62 - droop * 0.25,
            tx + side * span,
            sy + droop - tipT * 0.5
          );
          ctx.quadraticCurveTo(
            tx + side * (span + tipT * 0.8),
            sy + droop,
            tx + side * span,
            sy + droop + tipT * 0.5
          );
          ctx.quadraticCurveTo(
            tx + side * span * 0.52,
            sy + rootT * 0.48 + droop * 0.15,
            tx,
            sy + rootT * 0.55
          );
          ctx.closePath();

          if (mode === 'sem') {
            const sg = ctx.createLinearGradient(0, sy - rootT, 0, sy + rootT + droop);
            sg.addColorStop(0, '#f8fbff');
            sg.addColorStop(0.32, '#9ca6b4');
            sg.addColorStop(0.8, '#2b313b');
            sg.addColorStop(1, '#d2dce8');
            ctx.fillStyle = sg;
            ctx.fill();
          } else if (mode === 'fluorescence') {
            const sg = ctx.createLinearGradient(0, sy - rootT, 0, sy + rootT + droop);
            sg.addColorStop(0, morpho.bright);
            sg.addColorStop(0.55, morpho.primary);
            sg.addColorStop(1, 'rgba(18, 12, 65, 0.92)');
            ctx.fillStyle = sg;
            ctx.fill();
          } else {
            const sg = ctx.createLinearGradient(0, sy - rootT, 0, sy + rootT + droop);
            sg.addColorStop(0, `hsla(${morpho.accentHue}, 92%, ${lerp(58, 78, light01)}%, 0.96)`);
            sg.addColorStop(0.36, `hsla(${morpho.hue}, 74%, ${lerp(30, 44, light01)}%, 0.94)`);
            sg.addColorStop(0.85, '#111d36');
            sg.addColorStop(1, `hsla(${morpho.hue + 14}, 62%, 22%, 0.92)`);
            ctx.fillStyle = sg;
            ctx.fill();
          }

          // Fine grazing optical reflection flare along upper edge of shelf
          ctx.beginPath();
          ctx.moveTo(tx + side * trunkW * 0.2, sy - rootT * 0.48);
          ctx.quadraticCurveTo(
            tx + side * span * 0.52,
            sy - rootT * 0.56 - droop * 0.25,
            tx + side * span * 0.96,
            sy + droop - tipT * 0.42
          );
          ctx.lineWidth = Math.max(0.7, rootT * 0.16);
          ctx.strokeStyle =
            mode === 'sem'
              ? 'rgba(255, 255, 255, 0.85)'
              : `hsla(${morpho.accentHue}, 100%, 86%, ${0.42 + light01 * 0.46})`;
          ctx.stroke();

          // Delicate gossamer concentric constructive-interference wavefront arcs from lamella shelves!
          if (light01 > 0.08 && s % 2 === 0) {
            ctx.save();
            ctx.globalCompositeOperation = mode === 'sem' ? 'source-over' : 'lighter';
            const emitX = tx + side * span * 0.58;
            const emitY = sy - rootT * 0.35;
            const rawP = (time * 1.25 - s * 0.17) % 1;
            const pNorm = rawP < 0 ? rawP + 1 : rawP;
            const rippleR = pNorm * treeSpacingPx * 0.78;
            const rAlpha = Math.sin(pNorm * Math.PI) * light01 * 0.38;
            const refAngle = Math.atan2(refY, refX);

            ctx.beginPath();
            ctx.arc(emitX, emitY, rippleR, refAngle - 0.85, refAngle + 0.85);
            ctx.lineWidth = Math.max(0.9, treeSpacingPx * 0.0085);
            ctx.strokeStyle =
              mode === 'sem'
                ? `rgba(232, 242, 255, ${rAlpha * 0.6})`
                : `hsla(${morpho.accentHue}, 100%, 72%, ${rAlpha})`;
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // 5) Coherent Volumetric ~450nm Reflected Structural-Blue Wavefront Beam!
      if (light01 > 0.08) {
        ctx.save();
        ctx.globalCompositeOperation = mode === 'sem' ? 'source-over' : 'lighter';
        const originX = tx;
        const originY = floorY - treeH * 0.56;
        const beamLen = treeH * 1.05;
        const endX = originX + refX * beamLen;
        const endY = originY + refY * beamLen;

        // Soft volumetric optical bloom plume
        const plume = ctx.createRadialGradient(originX, originY, treeSpacingPx * 0.04, originX, originY, treeSpacingPx * 0.48);
        if (mode === 'sem') {
          plume.addColorStop(0, `rgba(240, 248, 255, ${0.18 * light01})`);
          plume.addColorStop(1, 'rgba(0, 0, 0, 0)');
        } else {
          plume.addColorStop(0, `hsla(${morpho.accentHue}, 100%, 72%, ${0.34 * light01})`);
          plume.addColorStop(0.5, `hsla(${morpho.hue}, 100%, 56%, ${0.14 * light01})`);
          plume.addColorStop(1, 'rgba(0, 0, 0, 0)');
        }
        ctx.fillStyle = plume;
        ctx.beginPath();
        ctx.arc(originX, originY, treeSpacingPx * 0.48, 0, Math.PI * 2);
        ctx.fill();

        // Coherent directional Tyndall beam
        const glowGrad = ctx.createLinearGradient(originX, originY, endX, endY);
        if (mode === 'sem') {
          glowGrad.addColorStop(0, `rgba(235, 244, 255, ${0.2 * light01})`);
          glowGrad.addColorStop(1, 'rgba(235, 244, 255, 0)');
        } else {
          glowGrad.addColorStop(0, `hsla(${morpho.accentHue}, 100%, 68%, ${0.34 * light01})`);
          glowGrad.addColorStop(0.55, `hsla(${morpho.hue}, 100%, 54%, ${0.14 * light01})`);
          glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        }
        ctx.strokeStyle = glowGrad;
        ctx.lineWidth = Math.max(8, treeSpacingPx * 0.22);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(originX, originY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        // Silky high-resolution constructive-interference reflected blue sine wave!
        const steps = 96;
        const rPerpX = -refY;
        const rPerpY = refX;
        const wlPx = treeSpacingPx * 0.2;
        ctx.beginPath();
        for (let k = 0; k <= steps; k++) {
          const f = k / steps;
          const dist = f * beamLen;
          const env = smoothstep(0, 0.16, f) * (1 - smoothstep(0.7, 1.0, f));
          const amp = treeSpacingPx * 0.044 * env;
          const sway = Math.sin((dist / wlPx) * Math.PI * 2 - time * 8.5) * amp;
          const wx = originX + refX * dist + rPerpX * sway;
          const wy = originY + refY * dist + rPerpY * sway;
          if (k === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        // Soft optical outer glow + crisp luminous core filament
        ctx.lineWidth = Math.max(3.5, treeSpacingPx * 0.026);
        ctx.strokeStyle =
          mode === 'sem'
            ? `rgba(230, 242, 255, ${0.22 * light01})`
            : `hsla(${morpho.accentHue}, 100%, 66%, ${0.32 * light01})`;
        ctx.stroke();

        ctx.lineWidth = Math.max(1.2, treeSpacingPx * 0.0085);
        ctx.strokeStyle =
          mode === 'sem'
            ? `rgba(255, 255, 255, ${0.88 * light01})`
            : `hsla(${morpho.accentHue - 8}, 100%, 84%, ${0.95 * light01})`;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // Clean physics callout pill safely nestled below the TopBar
  const annoAlpha = smoothstep(4.5, 4.82, camera.zoomExp) * alpha;
  if (annoAlpha > 0.05) {
    ctx.save();
    ctx.globalAlpha = annoAlpha * 0.92;
    ctx.font = '500 11px "JetBrains Mono", ui-monospace, monospace';
    const text = `λ ≈ ${morpho.reflectedNm} nm 相长干涉  //  ~200 nm 几丁质纳米片层`;
    const tw = ctx.measureText(text).width;
    const pillX = halfW - tw * 0.5 - 12;
    const pillY = 66;
    ctx.fillStyle = 'rgba(8, 13, 22, 0.72)';
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, tw + 24, 24, 999);
    ctx.fill();
    ctx.strokeStyle =
      mode === 'sem'
        ? 'rgba(226, 236, 248, 0.28)'
        : `hsla(${morpho.accentHue}, 100%, 72%, 0.35)`;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle =
      mode === 'sem'
        ? 'rgba(235, 242, 250, 0.92)'
        : `hsla(${morpho.accentHue}, 100%, 82%, 0.96)`;
    ctx.fillText(text, pillX + 12, pillY + 16);
    ctx.restore();
  }

  ctx.restore();
}

// ============================================================
// L2-L3: PHOTOREALISTIC COMPOUND EYE OMMATIDIA + PSEUDOPUPIL + CURVED SETAE
// ============================================================
function renderCompoundEyeOmmatidiaL2L3(
  frame: RenderFrameContext,
  alpha: number,
  light01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode, controls } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const hexRmm = 0.0165;
  const hexRpx = hexRmm * pxPerMm;
  if (hexRpx < 3.5) return;

  const colStepMm = hexRmm * 1.5;
  const rowStepMm = hexRmm * Math.sqrt(3);

  const camLocal = worldToButterflyLocal(camera.x, camera.y);
  const viewRadMm = Math.hypot(halfW, halfH) / pxPerMm;

  // === REAL ULTRA-HD NIKON SMALL WORLD METALLIC HEXAGONAL OMMATIDIA + SETAE MICROGRAPH ===
  const hdEye = getHdAsset('compoundEye', mode);
  if (hdEye) {
    const relU = camLocal.bx - EYE_ANCHOR_LOCAL.bx;
    const relV = camLocal.by - EYE_ANCHOR_LOCAL.by;
    const hueDeg = mode === 'sem' ? 0 : Math.round(-controls.lightAngle * 0.32);
    const extra = hueDeg !== 0 ? `hue-rotate(${hueDeg}deg)` : '';
    drawSeamlessPhotoLayer(
      ctx,
      hdEye,
      width,
      height,
      relU,
      relV,
      pxPerMm,
      0.29, // ~290 μm field matching exact real eye diameter (~780 μm) cleanly!
      BUTTERFLY_ANGLE,
      alpha,
      light01,
      extra
    );
    return;
  }
  const i0 = Math.floor(camLocal.bx / colStepMm);
  const j0 = Math.floor(camLocal.by / rowStepMm);
  const fracU = camLocal.bx - i0 * colStepMm;
  const fracV = camLocal.by - j0 * rowStepMm;

  const colRange = Math.min(24, Math.ceil(viewRadMm / colStepMm) + 2);
  const rowRange = Math.min(22, Math.ceil(viewRadMm / rowStepMm) + 2);

  const lightRad = (controls.lightAngle * Math.PI) / 180;
  const specDx = Math.sin(lightRad) * 0.3;
  const specDy = -Math.cos(lightRad) * 0.3;

  ctx.save();
  ctx.translate(halfW, halfH);
  ctx.rotate(BUTTERFLY_ANGLE);
  ctx.globalAlpha = alpha;

  const setaeList: Array<{ x: number; y: number; gx: number; gy: number }> = [];

  for (let di = -colRange; di <= colRange; di++) {
    const gx = i0 + di;
    const yShift = (gx & 1) === 0 ? 0 : 0.5;

    for (let dj = -rowRange; dj <= rowRange; dj++) {
      const gy = j0 + dj;
      const cx = (di * colStepMm - fracU) * pxPerMm;
      const cy = ((dj + yShift) * rowStepMm - fracV) * pxPerMm;
      if (Math.abs(cx) > Math.hypot(halfW, halfH) + hexRpx * 1.5 || Math.abs(cy) > Math.hypot(halfW, halfH) + hexRpx * 1.5) continue;

      // Subtle optical pseudopupil absorption near center of visual axis (real insect eye optical physics!)
      const distCenter = Math.hypot(cx, cy) / Math.max(width, height);
      const pseudoDark = mode === 'brightfield' ? smoothstep(0.02, 0.24, distCenter) : 1.0;

      ctx.beginPath();
      for (let v = 0; v < 6; v++) {
        const a = (v * Math.PI) / 3;
        const vx = cx + Math.cos(a) * hexRpx * 0.96;
        const vy = cy + Math.sin(a) * hexRpx * 0.96;
        if (v === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();

      const hx = cx + specDx * hexRpx;
      const hy = cy + specDy * hexRpx;
      const tone = hash2D(gx, gy, 809);
      const dome = ctx.createRadialGradient(hx, hy, hexRpx * 0.05, cx, cy, hexRpx * 1.02);

      if (mode === 'sem') {
        dome.addColorStop(0, '#f4f8fd');
        dome.addColorStop(0.42, '#9aa5b4');
        dome.addColorStop(0.82, '#3a424d');
        dome.addColorStop(1, '#12151a');
      } else if (mode === 'fluorescence') {
        dome.addColorStop(0, `rgba(145, 250, 255, ${0.84 * light01 + 0.14})`);
        dome.addColorStop(0.45, `rgba(42, 160, 255, ${0.46 + tone * 0.16})`);
        dome.addColorStop(0.86, 'rgba(14, 36, 98, 0.74)');
        dome.addColorStop(1, 'rgba(3, 8, 24, 0.96)');
      } else {
        // Metallic bronze-sapphire iridescent real butterfly eye facets!
        const hue = 198 + tone * 28 - (controls.lightAngle / 60) * 16;
        const lFactor = lerp(0.48, 1.0, pseudoDark);
        dome.addColorStop(0, `hsla(${hue - 14}, 54%, ${lerp(46, 68, light01) * lFactor}%, 0.98)`);
        dome.addColorStop(0.38, `hsla(${hue}, 44%, ${lerp(20, 34, light01) * lFactor}%, 0.97)`);
        dome.addColorStop(0.84, `hsla(${hue + 14}, 42%, ${lerp(9, 16, light01) * lFactor}%, 0.99)`);
        dome.addColorStop(1, '#04060b');
      }

      ctx.fillStyle = dome;
      ctx.fill();

      ctx.lineWidth = clamp(hexRpx * 0.055, 0.6, 2.6);
      ctx.strokeStyle =
        mode === 'sem'
          ? 'rgba(225, 234, 246, 0.62)'
          : mode === 'fluorescence'
            ? 'rgba(72, 232, 255, 0.58)'
            : 'rgba(5, 8, 14, 0.88)';
      ctx.stroke();

      // Pinpoint micro-specular highlight
      if (hexRpx > 8) {
        ctx.beginPath();
        ctx.arc(hx, hy, hexRpx * 0.14, 0, Math.PI * 2);
        ctx.fillStyle =
          mode === 'sem'
            ? 'rgba(255, 255, 255, 0.85)'
            : `rgba(238, 250, 255, ${0.42 + light01 * 0.45})`;
        ctx.fill();
      }

      if (hexRpx > 9 && hash2D(gx, gy, 823) < 0.26) {
        setaeList.push({ x: cx + hexRpx * 0.96, y: cy, gx, gy });
      }
    }
  }

  // Pass 2: Prominently curved, gracefully tapering Inter-Ommatidial Mechanosensory Setae on top of facets!
  for (const s of setaeList) {
    const setaLen = hexRpx * (0.95 + hash2D(s.gx, s.gy, 829) * 0.55);
    const baseAng = -0.78 + (hash2D(s.gx, s.gy, 839) - 0.5) * 0.68;
    const midX = s.x + Math.cos(baseAng) * setaLen * 0.55;
    const midY = s.y + Math.sin(baseAng) * setaLen * 0.55;
    const tipX = s.x + Math.cos(baseAng + 0.24) * setaLen;
    const tipY = s.y + Math.sin(baseAng + 0.24) * setaLen;

    // Socket pore shadow + cast bristle shadow across neighbor ommatidium
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.quadraticCurveTo(midX + 2.5, midY + 3.5, tipX + 4, tipY + 5.5);
    ctx.lineCap = 'round';
    ctx.lineWidth = clamp(hexRpx * 0.11, 1.3, 4.4);
    ctx.strokeStyle = 'rgba(4, 6, 12, 0.72)';
    ctx.stroke();

    // Bristle socket collar
    ctx.beginPath();
    ctx.arc(s.x, s.y, clamp(hexRpx * 0.1, 1.2, 4.0), 0, Math.PI * 2);
    ctx.fillStyle = mode === 'sem' ? '#202630' : '#090e18';
    ctx.fill();

    // Sculpted curved hair shaft tapering to luminous tip
    const sg = ctx.createLinearGradient(s.x, s.y, tipX, tipY);
    if (mode === 'sem') {
      sg.addColorStop(0, '#aeb8c6');
      sg.addColorStop(0.6, '#ffffff');
      sg.addColorStop(1, 'rgba(255, 255, 255, 0.55)');
    } else if (mode === 'fluorescence') {
      sg.addColorStop(0, 'rgba(65, 210, 255, 0.85)');
      sg.addColorStop(1, 'rgba(190, 252, 255, 0.95)');
    } else {
      sg.addColorStop(0, 'rgba(115, 130, 152, 0.9)');
      sg.addColorStop(0.65, 'rgba(220, 232, 245, 0.95)');
      sg.addColorStop(1, 'rgba(245, 250, 255, 0.45)');
    }
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.quadraticCurveTo(midX, midY, tipX, tipY);
    ctx.lineWidth = clamp(hexRpx * 0.088, 1.1, 3.6);
    ctx.strokeStyle = sg;
    ctx.stroke();
  }

  ctx.restore();
}

// ============================================================
// L4-L5: ANTI-REFLECTIVE CORNEAL NANO-NIPPLE ARRAY
// ============================================================
function renderCornealNanopillarsL4L5(
  frame: RenderFrameContext,
  alpha: number,
  light01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode, controls } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const pitchMm = 0.00024;
  const pitchPx = pitchMm * pxPerMm;
  if (pitchPx < 8) return;

  const camLocal = worldToButterflyLocal(camera.x, camera.y);
  const viewRadMm = Math.hypot(halfW, halfH) / pxPerMm;
  const i0 = Math.floor(camLocal.bx / pitchMm);
  const j0 = Math.floor(camLocal.by / (pitchMm * 0.866));
  const fracU = camLocal.bx - i0 * pitchMm;
  const fracV = camLocal.by - j0 * (pitchMm * 0.866);

  const range = Math.min(16, Math.ceil(viewRadMm / pitchMm) + 2);
  const lightRad = (controls.lightAngle * Math.PI) / 180;

  ctx.save();
  ctx.translate(halfW, halfH);
  ctx.rotate(BUTTERFLY_ANGLE);
  ctx.globalAlpha = alpha;

  for (let dj = -range; dj <= range; dj++) {
    const gy = j0 + dj;
    const rowOff = (gy & 1) === 0 ? 0 : 0.5;
    for (let di = -range; di <= range; di++) {
      const cx = ((di + rowOff) * pitchMm - fracU) * pxPerMm;
      const cy = (dj * pitchMm * 0.866 - fracV) * pxPerMm;
      const r = pitchPx * 0.4;
      if (Math.abs(cx) > Math.hypot(halfW, halfH) + r || Math.abs(cy) > Math.hypot(halfW, halfH) + r) continue;

      const gx = cx + Math.sin(lightRad) * r * 0.35;
      const gy2 = cy - Math.cos(lightRad) * r * 0.35;
      const g = ctx.createRadialGradient(gx, gy2, r * 0.06, cx, cy, r);
      if (mode === 'sem') {
        g.addColorStop(0, '#f8fbff');
        g.addColorStop(0.45, '#8c96a4');
        g.addColorStop(1, '#12161c');
      } else if (mode === 'fluorescence') {
        g.addColorStop(0, 'rgba(135, 250, 255, 0.9)');
        g.addColorStop(0.55, 'rgba(38, 108, 225, 0.48)');
        g.addColorStop(1, 'rgba(4, 10, 28, 0.08)');
      } else {
        g.addColorStop(0, `hsla(202, 68%, ${lerp(52, 74, light01)}%, 0.96)`);
        g.addColorStop(0.55, `hsla(216, 58%, ${lerp(24, 38, light01)}%, 0.94)`);
        g.addColorStop(1, '#070d1a');
      }

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
    }
  }

  ctx.restore();
}
