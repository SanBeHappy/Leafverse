import {
  CHLOROPLAST_ANCHOR,
  LEAF_ANGLE,
  LEAF_COS,
  LEAF_LEN,
  LEAF_SIN,
  LEAF_SPRITE_H_MM,
  LEAF_SPRITE_U_MIN,
  LEAF_SPRITE_W_MM,
  LEAF_U_MIN,
  STOMATA_ANCHOR,
  leafHalfWidth,
  leafLocalToWorld,
  leafMidribV,
  leafSignedDistance,
  worldToLeafLocal,
} from '../engine/world';
import type { LodWeights } from '../engine/lod';
import { clamp, hash2D, lerp, smoothstep } from '../engine/math';
import {
  drawImageViewportCropped,
  drawSeamlessPhotoLayer,
  getHdAsset,
} from '../engine/imagePipeline';
import { getBioMicroGrainCanvas, getPhotorealisticLeafSprite } from '../engine/textures';
import type { ImagingMode, RenderFrameContext } from '../engine/types';

// Precompute stomata & chloroplast anchor coordinates in leaf-local space
const EPIDERMIS_TILE_MM = 0.074;
const HERO_STOMA_LOCAL = worldToLeafLocal(STOMATA_ANCHOR.x, STOMATA_ANCHOR.y);
const HERO_CHLORO_LOCAL = worldToLeafLocal(CHLOROPLAST_ANCHOR.x, CHLOROPLAST_ANCHOR.y);
const HERO_STOMA_IX = Math.floor(HERO_STOMA_LOCAL.u / EPIDERMIS_TILE_MM);
const HERO_STOMA_IY = Math.floor(HERO_STOMA_LOCAL.v / EPIDERMIS_TILE_MM);

let cachedBioPattern: CanvasPattern | null = null;

function getBioPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (!cachedBioPattern) {
    cachedBioPattern = ctx.createPattern(getBioMicroGrainCanvas(), 'repeat');
  }
  return cachedBioPattern;
}

/** Check viewport overlap with the leaf bounding volume */
function getLeafViewportRelation(frame: RenderFrameContext): 'outside' | 'inside' | 'partial' {
  const { width, height, camera, pxPerMm } = frame;
  const halfWmm = (width * 0.5) / pxPerMm;
  const halfHmm = (height * 0.5) / pxPerMm;

  if (
    camera.x + halfWmm < -68 ||
    camera.x - halfWmm > 56 ||
    camera.y + halfHmm < -44 ||
    camera.y - halfHmm > 44
  ) {
    return 'outside';
  }

  if (camera.zoomExp > 1.35) {
    const pad = Math.max(halfWmm, halfHmm) * 0.05;
    const c0 = leafSignedDistance(camera.x - halfWmm, camera.y - halfHmm);
    const c1 = leafSignedDistance(camera.x + halfWmm, camera.y - halfHmm);
    const c2 = leafSignedDistance(camera.x + halfWmm, camera.y + halfHmm);
    const c3 = leafSignedDistance(camera.x - halfWmm, camera.y + halfHmm);
    const cc = leafSignedDistance(camera.x, camera.y);
    if (c0 < -pad && c1 < -pad && c2 < -pad && c3 < -pad && cc < -pad) {
      return 'inside';
    }
  }
  return 'partial';
}

/** Trace the exact leaf blade contour in screen coordinates using 64-bit double projection */
function traceLeafContourScreen(frame: RenderFrameContext, samples = 88): void {
  const { ctx, width, height, camera, pxPerMm } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  ctx.beginPath();
  for (let i = 0; i <= samples; i++) {
    const u = LEAF_U_MIN + (i / samples) * LEAF_LEN;
    const v = leafMidribV(u) - leafHalfWidth(u);
    const w = leafLocalToWorld(u, v);
    const sx = halfW + (w.x - camera.x) * pxPerMm;
    const sy = halfH + (w.y - camera.y) * pxPerMm;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  for (let i = samples; i >= 0; i--) {
    const u = LEAF_U_MIN + (i / samples) * LEAF_LEN;
    const v = leafMidribV(u) + leafHalfWidth(u);
    const w = leafLocalToWorld(u, v);
    const sx = halfW + (w.x - camera.x) * pxPerMm;
    const sy = halfH + (w.y - camera.y) * pxPerMm;
    ctx.lineTo(sx, sy);
  }
  ctx.closePath();
}

function projectWorld(
  wx: number,
  wy: number,
  frame: RenderFrameContext
): { x: number; y: number } {
  return {
    x: frame.width * 0.5 + (wx - frame.camera.x) * frame.pxPerMm,
    y: frame.height * 0.5 + (wy - frame.camera.y) * frame.pxPerMm,
  };
}

/**
 * Main entry point for Path A: Photorealistic Plant Leaf (L0 Macro PBR -> L5 Nanoscale)
 */
export function renderPlantLeaf(frame: RenderFrameContext, lod: LodWeights): void {
  const rel = getLeafViewportRelation(frame);
  if (rel === 'outside') return;

  const { ctx, controls } = frame;
  const z01 = controls.zFocus / 100;
  const light01 = controls.lightIntensity / 100;

  // 1) L0 Photorealistic Normal-Mapped PBR Leaf Sprite + Dynamic Subsurface Lighting
  const basePlateAlpha = Math.max(lod.L0, lod.L1 * 0.78, lod.L2 * 0.25);
  if (basePlateAlpha > 0.004) {
    renderLeafMacroL0(frame, basePlateAlpha, lod.L0, light01);
  }

  const needMicro =
    lod.L1 > 0.005 || lod.L2 > 0.005 || lod.L3 > 0.005 || lod.L4 > 0.005 || lod.L5 > 0.005;
  if (!needMicro) return;

  ctx.save();
  if (rel === 'partial') {
    traceLeafContourScreen(frame, 88);
    ctx.clip();
  }

  // Deep organic botanical microscopy substrate (textured with micro-grain, never flat!)
  if (frame.camera.zoomExp > 1.35) {
    const fillAlpha = smoothstep(1.35, 2.2, frame.camera.zoomExp);
    drawMicroBaseSubstrate(frame, fillAlpha, light01, z01);
  }

  // 2) L1 Organic anastomosing fine veinlets + refractive glass trichomes
  if (lod.L1 > 0.006) {
    renderLeafCloseUpL1(frame, lod.L1, light01);
  }

  // 3) L3 Optical-sectioning mesophyll cells (deep out-of-focus plane + crisp focal chloroplasts!)
  const mesophyllVis = Math.max(
    lod.L3 * lerp(0.58, 1.0, z01),
    lod.L2 * smoothstep(0.42, 0.92, z01) * 0.85
  );
  if (mesophyllVis > 0.01 && frame.camera.zoomExp > 1.95) {
    renderMesophyllChloroplastsL3(frame, clamp(mesophyllVis, 0, 1), light01, z01);
  }

  // 4) L2 DIC oblique-lit epidermal pavement cells + realistic crescent stomata & vapor
  const epiFocusFactor =
    frame.camera.zoomExp > 2.4 ? lerp(1.0, 0.14, smoothstep(0.3, 0.84, z01)) : 1.0;
  const epiVis = lod.L2 * epiFocusFactor;
  if (epiVis > 0.01) {
    renderEpidermisAndStomataL2(frame, clamp(epiVis, 0, 1), light01, z01);
  }

  // 5) L4-L5 Ultrastructure: Hydrophobic wax crystal forest & volumetric thylakoid grana
  const nanoTotal = clamp(lod.L4 + lod.L5, 0, 1);
  if (nanoTotal > 0.01) {
    const waxWeight = nanoTotal * smoothstep(0.72, 0.26, z01);
    const thylakoidWeight = nanoTotal * smoothstep(0.24, 0.68, z01);
    if (thylakoidWeight > 0.01) {
      renderThylakoidPhotonsL5(frame, thylakoidWeight, light01);
    }
    if (waxWeight > 0.01) {
      renderWaxNanopapillaeL4L5(frame, waxWeight, light01);
    }
  }

  ctx.restore();
}

function drawMicroBaseSubstrate(
  frame: RenderFrameContext,
  alpha: number,
  light01: number,
  z01: number
): void {
  const { ctx, width, height, mode } = frame;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (mode === 'fluorescence') {
    const g = ctx.createRadialGradient(width * 0.5, height * 0.5, 20, width * 0.5, height * 0.5, Math.max(width, height) * 0.72);
    g.addColorStop(0, '#040911');
    g.addColorStop(1, '#010306');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  } else if (mode === 'sem') {
    const g = ctx.createRadialGradient(width * 0.5, height * 0.5, 20, width * 0.5, height * 0.5, Math.max(width, height) * 0.75);
    g.addColorStop(0, '#161a20');
    g.addColorStop(1, '#0a0c10');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  } else {
    // Rich cinema optical-microscope emerald-viridian depth vignette (realistic transmitted light!)
    const lum = lerp(9, 20, light01) * lerp(1.06, 0.78, z01);
    const g = ctx.createRadialGradient(
      width * 0.48,
      height * 0.46,
      10,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    g.addColorStop(0, `hsl(${lerp(130, 146, z01)}, 42%, ${lum + 6}%)`);
    g.addColorStop(0.55, `hsl(${lerp(136, 152, z01)}, 46%, ${lum}%)`);
    g.addColorStop(1, `hsl(152, 52%, ${Math.max(4, lum - 7)}%)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);

    // Subtle organic microscope cytoplasm micro-grain
    const pat = getBioPattern(ctx);
    if (pat) {
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = alpha * 0.55;
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, width, height);
    }
  }
  ctx.restore();
}

// ============================================================
// L0: PHOTOREALISTIC PBR NORMAL-MAPPED LEAF + DYNAMIC SUBSURFACE SCATTERING
// ============================================================
function renderLeafMacroL0(
  frame: RenderFrameContext,
  bladeAlpha: number,
  detailAlpha: number,
  light01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode, controls } = frame;
  const sprite = getPhotorealisticLeafSprite(mode);
  const lightRad = (controls.lightAngle * Math.PI) / 180;

  // Screen position of world origin (0, 0) in double precision
  const originSx = width * 0.5 + (0 - camera.x) * pxPerMm;
  const originSy = height * 0.5 + (0 - camera.y) * pxPerMm;

  const drawX = sprite.uMin * pxPerMm;
  const drawY = sprite.vMin * pxPerMm;
  const drawW = (sprite.uMax - sprite.uMin) * pxPerMm;
  const drawH = (sprite.vMax - sprite.vMin) * pxPerMm;

  ctx.save();
  ctx.globalAlpha = bladeAlpha;

  const hdWholeLeaf = getHdAsset('leafWhole', mode);
  const hdLeafPhoto = hdWholeLeaf ? null : getHdAsset('leafMacro', mode);

  // 1) Cinematic soft multi-layered ambient occlusion shadow cast into forest depth
  const leafDestX = LEAF_SPRITE_U_MIN * pxPerMm;
  const leafDestY = -LEAF_SPRITE_H_MM * 0.5 * pxPerMm;
  const leafDestW = LEAF_SPRITE_W_MM * pxPerMm;
  const leafDestH = LEAF_SPRITE_H_MM * pxPerMm;

  if (detailAlpha > 0.04 && mode !== 'fluorescence' && leafDestW < 10000) {
    ctx.save();
    const shOffX = -Math.sin(lightRad) * 3.4 * pxPerMm;
    const shOffY = (3.1 + Math.cos(lightRad) * 1.4) * pxPerMm;
    ctx.translate(originSx + shOffX, originSy + shOffY);
    ctx.rotate(LEAF_ANGLE);
    ctx.globalAlpha = detailAlpha * 0.62;
    ctx.filter = 'brightness(0) blur(16px)';
    if (hdWholeLeaf) {
      drawImageViewportCropped(
        ctx,
        hdWholeLeaf,
        leafDestX,
        leafDestY,
        leafDestW,
        leafDestH,
        originSx + shOffX,
        originSy + shOffY,
        LEAF_ANGLE,
        width,
        height,
        64
      );
    } else {
      ctx.drawImage(sprite.canvas, drawX, drawY, drawW, drawH);
    }
    ctx.filter = 'none';
    ctx.restore();
  }

  // 2) Draw Real Alpha-Matted Whole Broadleaf Specimen (unclipped & viewport-cropped for crisp high zoom!)
  if (hdWholeLeaf) {
    ctx.save();
    ctx.translate(originSx, originSy);
    ctx.rotate(LEAF_ANGLE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const exposure = mode === 'sem' ? lerp(0.84, 1.18, light01) : lerp(0.62, 1.2, light01);
    if (Math.abs(exposure - 1) > 0.03) {
      ctx.filter = `brightness(${exposure.toFixed(2)}) contrast(1.05)`;
    }
    drawImageViewportCropped(
      ctx,
      hdWholeLeaf,
      leafDestX,
      leafDestY,
      leafDestW,
      leafDestH,
      originSx,
      originSy,
      LEAF_ANGLE,
      width,
      height,
      32
    );
    ctx.filter = 'none';
    ctx.restore();

    // Subtle unclipped dynamic directional morning sunlight sheen so real serrated edges are never cut!
    if (detailAlpha > 0.03) {
      const angleShift = clamp(controls.lightAngle / 60, -1, 1);
      ctx.save();
      ctx.globalAlpha = detailAlpha;
      if (mode === 'brightfield') {
        const sssW = leafLocalToWorld(6 + angleShift * 22, -2 - angleShift * 5);
        const sssS = projectWorld(sssW.x, sssW.y, frame);
        const sssR = 38 * pxPerMm;
        ctx.globalCompositeOperation = 'screen';
        const sssGrad = ctx.createRadialGradient(sssS.x, sssS.y, 0, sssS.x, sssS.y, sssR);
        sssGrad.addColorStop(0, `rgba(196, 232, 128, ${0.18 * light01})`);
        sssGrad.addColorStop(0.5, `rgba(82, 174, 82, ${0.07 * light01})`);
        sssGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = sssGrad;
        ctx.fillRect(0, 0, width, height);
      } else if (mode === 'fluorescence') {
        ctx.globalCompositeOperation = 'lighter';
        const glowW = leafLocalToWorld(angleShift * 14, 0);
        const glowS = projectWorld(glowW.x, glowW.y, frame);
        const g = ctx.createRadialGradient(glowS.x, glowS.y, 0, glowS.x, glowS.y, 44 * pxPerMm);
        g.addColorStop(0, `rgba(255, 24, 112, ${0.16 * light01})`);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.restore();
    }

    ctx.restore();
    return;
  }

  // Fallback path (while leafWhole finishes decoding)
  if (hdLeafPhoto) {
    if (detailAlpha > 0.03) {
      const p0 = projectWorld(
        leafLocalToWorld(LEAF_U_MIN + 3, leafMidribV(LEAF_U_MIN + 3)).x,
        leafLocalToWorld(LEAF_U_MIN + 3, leafMidribV(LEAF_U_MIN + 3)).y,
        frame
      );
      const p1 = projectWorld(
        leafLocalToWorld(LEAF_U_MIN - 5.5, leafMidribV(LEAF_U_MIN) + 1.6).x,
        leafLocalToWorld(LEAF_U_MIN - 5.5, leafMidribV(LEAF_U_MIN) + 1.6).y,
        frame
      );
      const p2 = projectWorld(
        leafLocalToWorld(LEAF_U_MIN - 13.5, leafMidribV(LEAF_U_MIN) + 4.8).x,
        leafLocalToWorld(LEAF_U_MIN - 13.5, leafMidribV(LEAF_U_MIN) + 4.8).y,
        frame
      );
      ctx.save();
      ctx.globalAlpha = detailAlpha;
      ctx.lineCap = 'round';
      const stemGrad = ctx.createLinearGradient(p2.x, p2.y, p0.x, p0.y);
      if (mode === 'sem') {
        stemGrad.addColorStop(0, '#323842');
        stemGrad.addColorStop(0.5, '#8a94a2');
        stemGrad.addColorStop(1, '#586270');
      } else if (mode === 'fluorescence') {
        stemGrad.addColorStop(0, 'rgba(18, 120, 165, 0.55)');
        stemGrad.addColorStop(1, 'rgba(56, 232, 255, 0.78)');
      } else {
        stemGrad.addColorStop(0, `hsl(88, 42%, ${lerp(10, 18, light01)}%)`);
        stemGrad.addColorStop(0.55, `hsl(82, 52%, ${lerp(20, 32, light01)}%)`);
        stemGrad.addColorStop(1, `hsl(74, 58%, ${lerp(28, 44, light01)}%)`);
      }
      if (mode !== 'fluorescence') {
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y + 2);
        ctx.quadraticCurveTo(p1.x, p1.y + 3, p2.x, p2.y + 4);
        ctx.lineWidth = Math.max(1.8, 2.5 * pxPerMm);
        ctx.strokeStyle = 'rgba(2, 8, 5, 0.5)';
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
      ctx.lineWidth = Math.max(1.4, 2.0 * pxPerMm);
      ctx.strokeStyle = stemGrad;
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    traceLeafContourScreen(frame, 96);
    ctx.clip();
    ctx.translate(originSx, originSy);
    ctx.rotate(LEAF_ANGLE - 0.16);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const exposure = mode === 'sem' ? lerp(0.82, 1.18, light01) : lerp(0.58, 1.2, light01);
    if (Math.abs(exposure - 1) > 0.03) {
      ctx.filter = `brightness(${exposure.toFixed(2)}) contrast(1.06)`;
    }
    const photoW = 108 * pxPerMm;
    const photoH = photoW * (hdLeafPhoto.height / hdLeafPhoto.width);
    ctx.drawImage(hdLeafPhoto, -photoW * 0.5, -photoH * 0.5, photoW, photoH);
    ctx.filter = 'none';
    ctx.restore();
  } else {
    ctx.save();
    ctx.translate(originSx, originSy);
    ctx.rotate(LEAF_ANGLE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sprite.canvas, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  // 3) Real-Time Dynamic Directional Lighting, Subsurface Translucency (SSS) & Waxy Specular Sheen
  if (detailAlpha > 0.03) {
    ctx.save();
    traceLeafContourScreen(frame, 88);
    ctx.clip();
    ctx.globalAlpha = detailAlpha;

    const angleShift = clamp(controls.lightAngle / 60, -1, 1);

    if (mode === 'brightfield') {
      // Warm backlit Subsurface Scattering sunbeam pool gliding across lamina with lightAngle!
      const sssW = leafLocalToWorld(-6 + angleShift * 24, -4 - angleShift * 5);
      const sssS = projectWorld(sssW.x, sssW.y, frame);
      const sssR = 38 * pxPerMm;
      ctx.globalCompositeOperation = 'screen';
      const sssGrad = ctx.createRadialGradient(sssS.x, sssS.y, 0, sssS.x, sssS.y, sssR);
      sssGrad.addColorStop(0, `rgba(176, 224, 92, ${0.3 * light01})`);
      sssGrad.addColorStop(0.45, `rgba(74, 168, 72, ${0.14 * light01})`);
      sssGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = sssGrad;
      ctx.fillRect(0, 0, width, height);

      // Cool cinema forest shadow side-falloff (dramatic chiaroscuro!)
      ctx.globalCompositeOperation = 'multiply';
      const shStart = projectWorld(
        leafLocalToWorld(angleShift * 28, -24).x,
        leafLocalToWorld(angleShift * 28, -24).y,
        frame
      );
      const shEnd = projectWorld(
        leafLocalToWorld(-angleShift * 28, 24).x,
        leafLocalToWorld(-angleShift * 28, 24).y,
        frame
      );
      const moodGrad = ctx.createLinearGradient(shStart.x, shStart.y, shEnd.x, shEnd.y);
      moodGrad.addColorStop(0, 'rgba(255, 255, 248, 1)');
      moodGrad.addColorStop(0.55, 'rgba(220, 234, 225, 1)');
      moodGrad.addColorStop(1, 'rgba(130, 162, 152, 1)');
      ctx.fillStyle = moodGrad;
      ctx.fillRect(0, 0, width, height);

      // Crisp waxy cuticle specular highlight band sweeping smoothly with lightAngle
      ctx.globalCompositeOperation = 'screen';
      const specW = leafLocalToWorld(-14 + angleShift * 26, -8);
      const specS = projectWorld(specW.x, specW.y, frame);
      const specR = 24 * pxPerMm;
      const specG = ctx.createRadialGradient(specS.x, specS.y, 0, specS.x, specS.y, specR);
      specG.addColorStop(0, `rgba(230, 252, 232, ${0.24 * light01})`);
      specG.addColorStop(0.42, `rgba(175, 230, 185, ${0.08 * light01})`);
      specG.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = specG;
      ctx.fillRect(0, 0, width, height);
    } else if (mode === 'fluorescence') {
      ctx.globalCompositeOperation = 'lighter';
      const glowW = leafLocalToWorld(angleShift * 14, 0);
      const glowS = projectWorld(glowW.x, glowW.y, frame);
      const g = ctx.createRadialGradient(glowS.x, glowS.y, 0, glowS.x, glowS.y, 44 * pxPerMm);
      g.addColorStop(0, `rgba(255, 24, 112, ${0.18 * light01})`);
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
    }

    ctx.restore();
  }

  ctx.restore();
}

// ============================================================
// L1: ORGANIC RETICULATE VEINLETS + GLASSY REFRACTIVE TRICHOMES
// ============================================================
function renderLeafCloseUpL1(
  frame: RenderFrameContext,
  alpha: number,
  light01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode, time, controls } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const camLocal = worldToLeafLocal(camera.x, camera.y);
  const viewRadiusMm = Math.hypot(halfW, halfH) / pxPerMm;
  const lightRad = (controls.lightAngle * Math.PI) / 180;

  // Seamlessly blend real 6K backlit macro leaf micro-veinlets during L1 zoom (1× -> 15×)!
  const hdVeinMacro = getHdAsset('leafMacro', mode);
  if (hdVeinMacro && camera.zoomExp > 0.65) {
    const macroBlend = alpha * 0.72 * smoothstep(0.65, 1.05, camera.zoomExp);
    drawSeamlessPhotoLayer(
      ctx,
      hdVeinMacro,
      width,
      height,
      camLocal.u,
      camLocal.v,
      pxPerMm,
      18.0, // crisp 4th-order botanical veinlet network scale
      LEAF_ANGLE - 0.14,
      macroBlend,
      light01
    );
  }

  ctx.save();
  ctx.translate(halfW, halfH);
  ctx.rotate(LEAF_ANGLE);
  ctx.globalAlpha = alpha;

  // 1) Organic shadowed + backlit anastomosing veinlet mesh (fallback only when real 6K macro leaf plate isn't loaded)
  const tileMm = 2.2;
  const tilePx = tileMm * pxPerMm;
  if (!hdVeinMacro && tilePx >= 10) {
    const i0 = Math.floor(camLocal.u / tileMm);
    const j0 = Math.floor(camLocal.v / tileMm);
    const fracU = camLocal.u - i0 * tileMm;
    const fracV = camLocal.v - j0 * tileMm;
    const range = Math.min(18, Math.ceil(viewRadiusMm / tileMm) + 2);

    const nodePos = (gx: number, gy: number) => {
      const jx = (hash2D(gx, gy, 11) - 0.5) * 0.68;
      const jy = (hash2D(gx, gy, 23) - 0.5) * 0.68;
      return {
        x: ((gx - i0 + 0.5 + jx) * tileMm - fracU) * pxPerMm,
        y: ((gy - j0 + 0.5 + jy) * tileMm - fracV) * pxPerMm,
      };
    };

    const traceVeinMesh = (offX: number, offY: number) => {
      ctx.beginPath();
      for (let dj = -range; dj <= range; dj++) {
        const gy = j0 + dj;
        for (let di = -range; di <= range; di++) {
          const gx = i0 + di;
          const p = nodePos(gx, gy);
          const pr = nodePos(gx + 1, gy);
          const mxr = (p.x + pr.x) * 0.5 + (hash2D(gx, gy, 31) - 0.5) * tilePx * 0.22;
          const myr = (p.y + pr.y) * 0.5 + (hash2D(gx, gy, 37) - 0.5) * tilePx * 0.22;
          ctx.moveTo(p.x + offX, p.y + offY);
          ctx.quadraticCurveTo(mxr + offX, myr + offY, pr.x + offX, pr.y + offY);

          const pb = nodePos(gx, gy + 1);
          const mxb = (p.x + pb.x) * 0.5 + (hash2D(gx, gy, 41) - 0.5) * tilePx * 0.22;
          const myb = (p.y + pb.y) * 0.5 + (hash2D(gx, gy, 43) - 0.5) * tilePx * 0.22;
          ctx.moveTo(p.x + offX, p.y + offY);
          ctx.quadraticCurveTo(mxb + offX, myb + offY, pb.x + offX, pb.y + offY);

          if (hash2D(gx, gy, 47) > 0.52) {
            const pd = nodePos(gx + 1, gy + 1);
            ctx.moveTo(p.x + offX, p.y + offY);
            ctx.lineTo(pd.x + offX, pd.y + offY);
          }
        }
      }
    };

    const lw = clamp(0.068 * pxPerMm, 0.7, 3.0);
    // Embossed shadow edge
    traceVeinMesh(lw * 0.7, lw * 0.8);
    ctx.lineWidth = lw * 1.15;
    ctx.strokeStyle =
      mode === 'sem'
        ? 'rgba(5, 7, 10, 0.55)'
        : mode === 'fluorescence'
          ? 'rgba(10, 80, 120, 0.2)'
          : 'rgba(4, 20, 10, 0.32)';
    ctx.stroke();

    // Sunlit translucent vascular ridge
    traceVeinMesh(0, 0);
    ctx.lineWidth = lw;
    ctx.strokeStyle =
      mode === 'sem'
        ? 'rgba(218, 226, 238, 0.42)'
        : mode === 'fluorescence'
          ? 'rgba(42, 225, 255, 0.36)'
          : `hsla(94, 42%, ${lerp(36, 54, light01)}%, 0.34)`;
    ctx.stroke();
  }

  // 2) Glassy Refractive Epidermal Trichomes (soft shadow + translucent crystalline needle!)
  const hairMm = 1.55;
  const hi0 = Math.floor(camLocal.u / hairMm);
  const hj0 = Math.floor(camLocal.v / hairMm);
  const hFracU = camLocal.u - hi0 * hairMm;
  const hFracV = camLocal.v - hj0 * hairMm;
  const hRange = Math.min(16, Math.ceil(viewRadiusMm / hairMm) + 1);

  for (let dj = -hRange; dj <= hRange; dj++) {
    const gy = hj0 + dj;
    for (let di = -hRange; di <= hRange; di++) {
      const gx = hi0 + di;
      if (hash2D(gx, gy, 109) > 0.38) continue;

      const bx = ((di + hash2D(gx, gy, 113)) * hairMm - hFracU) * pxPerMm;
      const by = ((dj + hash2D(gx, gy, 127)) * hairMm - hFracV) * pxPerMm;
      const lenPx = (0.32 + hash2D(gx, gy, 131) * 0.44) * pxPerMm;
      if (lenPx < 3.5) continue;

      const sway = Math.sin(time * 0.85 + gx * 0.7 + gy * 0.5) * 0.04;
      const angle = -0.82 + (hash2D(gx, gy, 137) - 0.5) * 0.95 + sway;
      const curve = (hash2D(gx, gy, 139) - 0.5) * 0.58;
      const cx = bx + Math.cos(angle + curve) * lenPx * 0.55;
      const cy = by + Math.sin(angle + curve) * lenPx * 0.55;
      const tx = bx + Math.cos(angle) * lenPx;
      const ty = by + Math.sin(angle) * lenPx;

      // Cast micro-shadow onto cuticle beneath trichome
      if (mode !== 'fluorescence') {
        const sOffX = -Math.sin(lightRad) * lenPx * 0.16;
        const sOffY = lenPx * 0.14;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(cx + sOffX, cy + sOffY, tx + sOffX * 1.4, ty + sOffY * 1.4);
        ctx.lineWidth = clamp(lenPx * 0.07, 0.8, 3.0);
        ctx.strokeStyle = 'rgba(2, 10, 6, 0.34)';
        ctx.stroke();
      }

      // Tapered crystalline hair body
      const grad = ctx.createLinearGradient(bx, by, tx, ty);
      if (mode === 'sem') {
        grad.addColorStop(0, 'rgba(185, 195, 210, 0.65)');
        grad.addColorStop(0.7, 'rgba(245, 250, 255, 0.95)');
        grad.addColorStop(1, 'rgba(255, 255, 255, 0.25)');
      } else if (mode === 'fluorescence') {
        grad.addColorStop(0, 'rgba(30, 195, 255, 0.55)');
        grad.addColorStop(0.75, 'rgba(165, 248, 255, 0.88)');
        grad.addColorStop(1, 'rgba(165, 248, 255, 0.12)');
      } else {
        grad.addColorStop(0, `rgba(172, 214, 154, ${0.26 + light01 * 0.2})`);
        grad.addColorStop(0.65, `rgba(242, 252, 232, ${0.58 + light01 * 0.3})`);
        grad.addColorStop(1, 'rgba(255, 255, 245, 0.1)');
      }

      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(cx, cy, tx, ty);
      ctx.lineWidth = clamp(lenPx * 0.062, 0.7, 2.8);
      ctx.lineCap = 'round';
      ctx.strokeStyle = grad;
      ctx.stroke();
    }
  }

  ctx.restore();
}

// ============================================================
// L2: DIC OBLIQUE-RELIEF EPIDERMAL CELLS + ANATOMICAL STOMATA & VAPOR
// ============================================================
function renderEpidermisAndStomataL2(
  frame: RenderFrameContext,
  alpha: number,
  light01: number,
  z01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode, time, controls } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const tileMm = EPIDERMIS_TILE_MM;
  const tilePx = tileMm * pxPerMm;
  if (tilePx < 8) return;

  const camLocal = worldToLeafLocal(camera.x, camera.y);
  const viewRadiusMm = Math.hypot(halfW, halfH) / pxPerMm;

  // === REAL ULTRA-HD NIKON SMALL WORLD DIC EPIDERMIS & STOMATA PHOTOGRAPH ===
  const hdStomata = getHdAsset('stomata', mode);
  if (hdStomata) {
    const relU = camLocal.u - HERO_STOMA_LOCAL.u;
    const relV = camLocal.v - HERO_STOMA_LOCAL.v;
    const tileWmm = 0.68;
    drawSeamlessPhotoLayer(
      ctx,
      hdStomata,
      width,
      height,
      relU,
      relV,
      pxPerMm,
      tileWmm,
      LEAF_ANGLE,
      alpha * lerp(1.0, 0.35, z01),
      light01
    );

    const aperture = lerp(0.04, 1.0, smoothstep(0.05, 0.95, light01));
    ctx.save();
    ctx.translate(halfW, halfH);
    ctx.rotate(LEAF_ANGLE);
    ctx.globalAlpha = alpha;

    const stomaPts = [
      { du: 0.0, dv: 0.0, r: 0.036 },
      { du: -0.115, dv: -0.095, r: 0.033 },
      { du: 0.23, dv: -0.075, r: 0.033 },
      { du: -0.23, dv: 0.04, r: 0.033 },
      { du: -0.11, dv: 0.125, r: 0.033 },
      { du: 0.16, dv: 0.1, r: 0.033 },
    ];

    for (let s = 0; s < stomaPts.length; s++) {
      const sp = stomaPts[s];
      const sx = (sp.du - relU) * pxPerMm;
      const sy = (sp.dv - relV) * pxPerMm;
      const rPx = sp.r * pxPerMm;
      if (Math.abs(sx) > Math.hypot(halfW, halfH) + rPx * 2 || Math.abs(sy) > Math.hypot(halfW, halfH) + rPx * 2) {
        continue;
      }

      if (aperture < 0.72) {
        const closeStrength = smoothstep(0.72, 0.06, aperture);
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(-0.48);
        ctx.beginPath();
        ctx.ellipse(0, 0, rPx * 0.42, rPx * 0.18, 0, 0, Math.PI * 2);
        ctx.fillStyle =
          mode === 'sem'
            ? `rgba(140, 148, 160, ${closeStrength * 0.82})`
            : mode === 'fluorescence'
              ? `rgba(28, 110, 145, ${closeStrength * 0.85})`
              : `rgba(88, 134, 62, ${closeStrength * 0.88})`;
        ctx.fill();
        ctx.restore();
      }

      if (aperture > 0.18 && rPx > 12) {
        for (let p = 0; p < 5; p++) {
          const phase = (time * (0.24 + aperture * 0.24) + p / 5 + s * 0.19) % 1;
          const px = sx + Math.sin(phase * 4 + p + s) * rPx * 0.25 + (hash2D(s, p, 401) - 0.5) * phase * rPx * 1.1;
          const py = sy - phase * rPx * (1.4 + aperture * 1.1);
          const pr = rPx * (0.18 + phase * 0.48);
          const pAlpha = Math.sin(phase * Math.PI) * aperture * (mode === 'sem' ? 0.22 : 0.34);

          const vg = ctx.createRadialGradient(px, py, 0, px, py, pr);
          if (mode === 'fluorescence') {
            vg.addColorStop(0, `rgba(120, 246, 255, ${pAlpha})`);
            vg.addColorStop(1, 'rgba(40, 180, 255, 0)');
          } else {
            vg.addColorStop(0, `rgba(235, 252, 248, ${pAlpha})`);
            vg.addColorStop(0.5, `rgba(200, 242, 236, ${pAlpha * 0.38})`);
            vg.addColorStop(1, 'rgba(185, 235, 230, 0)');
          }
          ctx.fillStyle = vg;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();
    return;
  }

  const i0 = Math.floor(camLocal.u / tileMm);
  const j0 = Math.floor(camLocal.v / tileMm);
  const fracU = camLocal.u - i0 * tileMm;
  const fracV = camLocal.v - j0 * tileMm;
  const range = Math.min(16, Math.ceil(viewRadiusMm / tileMm) + 2);

  const aperture = lerp(0.05, 1.0, smoothstep(0.04, 0.95, light01));
  const lightRad = (controls.lightAngle * Math.PI) / 180;
  // Oblique DIC illumination shadow offset vector
  const dicDx = Math.sin(lightRad) * clamp(tilePx * 0.026, 1.0, 4.2);
  const dicDy = Math.cos(lightRad) * clamp(tilePx * 0.026, 1.0, 4.2);

  ctx.save();
  ctx.translate(halfW, halfH);
  ctx.rotate(LEAF_ANGLE);
  ctx.globalAlpha = alpha;

  const vertexPos = (vx: number, vy: number) => {
    const jx = (hash2D(vx, vy, 211) - 0.5) * 0.36;
    const jy = (hash2D(vx, vy, 223) - 0.5) * 0.36;
    return {
      x: ((vx - i0 + jx) * tileMm - fracU) * pxPerMm,
      y: ((vy - j0 + jy) * tileMm - fracV) * pxPerMm,
    };
  };

  const appendWavyEdge = (
    pA: { x: number; y: number },
    pB: { x: number; y: number },
    seedX: number,
    seedY: number,
    dir: number,
    reverse: boolean,
    offX = 0,
    offY = 0
  ) => {
    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return;
    const nx = -dy / len;
    const ny = dx / len;

    const amp1 = (hash2D(seedX, seedY, 233 + dir * 13) - 0.5) * 0.44 * len;
    const amp2 = (hash2D(seedX, seedY, 239 + dir * 13) - 0.5) * 0.44 * len;

    const pC1x = lerp(pA.x, pB.x, 0.33) + nx * amp1 + offX;
    const pC1y = lerp(pA.y, pB.y, 0.33) + ny * amp1 + offY;
    const pC2x = lerp(pA.x, pB.x, 0.67) - nx * amp2 + offX;
    const pC2y = lerp(pA.y, pB.y, 0.67) - ny * amp2 + offY;

    if (!reverse) {
      ctx.bezierCurveTo(pC1x, pC1y, pC2x, pC2y, pB.x + offX, pB.y + offY);
    } else {
      ctx.bezierCurveTo(pC2x, pC2y, pC1x, pC1y, pA.x + offX, pA.y + offY);
    }
  };

  const traceCell = (gx: number, gy: number, offX = 0, offY = 0) => {
    const p00 = vertexPos(gx, gy);
    const p10 = vertexPos(gx + 1, gy);
    const p11 = vertexPos(gx + 1, gy + 1);
    const p01 = vertexPos(gx, gy + 1);
    ctx.beginPath();
    ctx.moveTo(p00.x + offX, p00.y + offY);
    appendWavyEdge(p00, p10, gx, gy, 0, false, offX, offY);
    appendWavyEdge(p10, p11, gx + 1, gy, 1, false, offX, offY);
    appendWavyEdge(p01, p11, gx, gy + 1, 0, true, offX, offY);
    appendWavyEdge(p00, p01, gx, gy, 1, true, offX, offY);
    ctx.closePath();
    return {
      cx: (p00.x + p10.x + p11.x + p01.x) * 0.25,
      cy: (p00.y + p10.y + p11.y + p01.y) * 0.25,
    };
  };

  const stomataList: Array<{ gx: number; gy: number; cx: number; cy: number; angle: number }> = [];
  const maxView = Math.hypot(halfW, halfH) + tilePx * 1.5;

  for (let dj = -range; dj <= range; dj++) {
    const gy = j0 + dj;
    for (let di = -range; di <= range; di++) {
      const gx = i0 + di;
      const p00 = vertexPos(gx, gy);
      const p11 = vertexPos(gx + 1, gy + 1);
      const approxCx = (p00.x + p11.x) * 0.5;
      const approxCy = (p00.y + p11.y) * 0.5;
      if (Math.abs(approxCx) > maxView || Math.abs(approxCy) > maxView) continue;

      const { cx, cy } = traceCell(gx, gy);
      const tone = hash2D(gx, gy, 251);

      // 1) Volumetric translucent cell dome interior (DIC oblique relief shading, NO flat vector fill!)
      if (mode === 'brightfield') {
        const dome = ctx.createRadialGradient(
          cx - dicDx * 4.5,
          cy - dicDy * 4.5,
          tilePx * 0.05,
          cx,
          cy,
          tilePx * 0.78
        );
        const baseL = lerp(16, 30, light01) + tone * 5;
        const fillAlpha = lerp(0.56, 0.14, z01);
        dome.addColorStop(0, `hsla(${118 + tone * 14}, 42%, ${baseL + 11}%, ${fillAlpha})`);
        dome.addColorStop(0.62, `hsla(${132 + tone * 12}, 44%, ${baseL}%, ${fillAlpha * 0.9})`);
        dome.addColorStop(1, `hsla(146, 50%, ${Math.max(7, baseL - 10)}%, ${fillAlpha * 1.15})`);
        ctx.fillStyle = dome;
        ctx.fill();

        // Subtle dark DIC shadow trough along cell wall
        ctx.save();
        traceCell(gx, gy, dicDx, dicDy);
        ctx.lineWidth = clamp(tilePx * 0.036, 0.9, 3.2);
        ctx.strokeStyle = `rgba(4, 18, 10, ${lerp(0.45, 0.18, z01)})`;
        ctx.stroke();

        // Luminous oblique backlit refractive cell wall ridge
        traceCell(gx, gy, -dicDx * 0.45, -dicDy * 0.45);
        ctx.lineWidth = clamp(tilePx * 0.022, 0.65, 2.0);
        ctx.strokeStyle = `hsla(98, 48%, ${lerp(56, 78, light01)}%, ${lerp(0.52, 0.22, z01)})`;
        ctx.stroke();
        ctx.restore();
      } else if (mode === 'fluorescence') {
        ctx.fillStyle = `rgba(6, 26, 40, ${lerp(0.24, 0.06, z01)})`;
        ctx.fill();
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        // Soft optical PSF bloom around Calcofluor-White stained cell wall!
        ctx.lineWidth = clamp(tilePx * 0.06, 1.8, 6.0);
        ctx.strokeStyle = `rgba(20, 175, 235, ${lerp(0.18, 0.08, z01)})`;
        ctx.stroke();
        ctx.lineWidth = clamp(tilePx * 0.024, 0.75, 2.2);
        ctx.strokeStyle = `rgba(115, 240, 255, ${lerp(0.68, 0.3, z01)})`;
        ctx.stroke();
        ctx.restore();
      } else {
        // FE-SEM: sculptural inflated dark-gray pillowed cuticle with bright electron-scatter cell creases
        const semG = ctx.createRadialGradient(
          cx - dicDx * 4,
          cy - dicDy * 4,
          tilePx * 0.05,
          cx,
          cy,
          tilePx * 0.72
        );
        const midLum = 78 + Math.round(tone * 28);
        semG.addColorStop(0, `rgba(${midLum + 38}, ${midLum + 42}, ${midLum + 48}, 0.68)`);
        semG.addColorStop(0.7, `rgba(${midLum - 22}, ${midLum - 18}, ${midLum - 12}, 0.75)`);
        semG.addColorStop(1, 'rgba(18, 22, 28, 0.92)');
        ctx.fillStyle = semG;
        ctx.fill();

        traceCell(gx, gy, dicDx * 0.6, dicDy * 0.6);
        ctx.lineWidth = clamp(tilePx * 0.036, 0.9, 3.0);
        ctx.strokeStyle = 'rgba(8, 10, 14, 0.72)';
        ctx.stroke();

        traceCell(gx, gy, -dicDx * 0.35, -dicDy * 0.35);
        ctx.lineWidth = clamp(tilePx * 0.022, 0.65, 2.0);
        ctx.strokeStyle = 'rgba(232, 240, 250, 0.74)';
        ctx.stroke();
      }

      const isHero = gx === HERO_STOMA_IX && gy === HERO_STOMA_IY;
      const nearHero =
        Math.abs(gx - HERO_STOMA_IX) <= 1 && Math.abs(gy - HERO_STOMA_IY) <= 1 && !isHero;
      const hasStoma = isHero || (!nearHero && hash2D(gx, gy, 277) < 0.22);
      if (hasStoma) {
        const angle = isHero ? -0.24 : (hash2D(gx, gy, 281) - 0.5) * 1.4;
        stomataList.push({ gx, gy, cx, cy, angle });
      }
    }
  }

  // Pass 2: Photorealistic Anatomical Stomata (oblique DIC shading, microfibrils, natural chloroplast clusters, vapor)
  for (const st of stomataList) {
    drawPhotorealisticStoma(
      ctx,
      st.cx,
      st.cy,
      tilePx * 0.4,
      st.angle,
      aperture,
      light01,
      mode,
      time,
      st.gx * 31 + st.gy
    );
  }

  ctx.restore();
}

function drawPhotorealisticStoma(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  angle: number,
  aperture: number,
  light01: number,
  mode: ImagingMode,
  time: number,
  seed: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  const rx = radius * 1.24;
  const ry = radius * (0.58 + aperture * 0.25);
  const poreRy = radius * (0.035 + aperture * 0.28);
  const poreRx = rx * 0.64;

  // 1) Soft ambient occlusion pocket around stoma + subtle radial cuticle striae
  if (radius > 16) {
    const ao = ctx.createRadialGradient(0, 0, radius * 0.45, 0, 0, rx * 1.38);
    ao.addColorStop(0, mode === 'fluorescence' ? 'rgba(0,0,0,0.4)' : 'rgba(2, 12, 7, 0.42)');
    ao.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = ao;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 1.38, ry * 1.55, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2) Deep sub-stomatal air cavity (dark recessed shadow with soft depth glow!)
  ctx.beginPath();
  ctx.ellipse(0, 0, poreRx * 1.06, Math.max(1.2, poreRy * 1.12), 0, 0, Math.PI * 2);
  const cavGrad = ctx.createRadialGradient(0, poreRy * 0.15, 0, 0, 0, poreRx * 1.08);
  if (mode === 'sem') {
    cavGrad.addColorStop(0, '#020305');
    cavGrad.addColorStop(0.75, '#0b0e13');
    cavGrad.addColorStop(1, '#262c36');
  } else if (mode === 'fluorescence') {
    cavGrad.addColorStop(0, '#010205');
    cavGrad.addColorStop(0.85, '#081826');
    cavGrad.addColorStop(1, '#184e68');
  } else {
    cavGrad.addColorStop(0, '#030c07');
    cavGrad.addColorStop(0.68, '#081e12');
    cavGrad.addColorStop(1, '#193b25');
  }
  ctx.fillStyle = cavGrad;
  ctx.fill();

  // 3) Pair of sculpted translucent Crescent Guard Cells (NO harsh cartoon outline!)
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.bezierCurveTo(-rx * 0.86, side * ry * 1.36, rx * 0.86, side * ry * 1.36, rx, 0);
    ctx.bezierCurveTo(rx * 0.58, side * poreRy * 1.14, -rx * 0.58, side * poreRy * 1.14, -rx, 0);
    ctx.closePath();

    // Soft cast shadow for 3D embossed guard cell lip
    if (mode !== 'fluorescence') {
      ctx.shadowColor = 'rgba(2, 10, 6, 0.55)';
      ctx.shadowBlur = Math.max(3, radius * 0.16);
      ctx.shadowOffsetY = side * radius * 0.05;
    }

    if (mode === 'brightfield') {
      const grad = ctx.createRadialGradient(
        -rx * 0.18,
        side * (ry * 0.42),
        radius * 0.06,
        0,
        side * (ry * 0.5),
        rx * 1.08
      );
      grad.addColorStop(0, `hsla(98, 48%, ${lerp(42, 60, light01)}%, 0.92)`);
      grad.addColorStop(0.48, `hsla(124, 48%, ${lerp(24, 38, light01)}%, 0.9)`);
      grad.addColorStop(0.84, `hsla(142, 52%, ${lerp(13, 22, light01)}%, 0.94)`);
      grad.addColorStop(1, `hsla(104, 42%, ${lerp(36, 52, light01)}%, 0.72)`);
      ctx.fillStyle = grad;
      ctx.fill();
    } else if (mode === 'fluorescence') {
      const grad = ctx.createRadialGradient(0, side * ry * 0.45, radius * 0.08, 0, side * ry * 0.45, rx);
      grad.addColorStop(0, 'rgba(32, 165, 225, 0.45)');
      grad.addColorStop(0.75, 'rgba(18, 92, 140, 0.58)');
      grad.addColorStop(1, 'rgba(95, 238, 255, 0.85)');
      ctx.fillStyle = grad;
      ctx.fill();
    } else {
      // Sculptural cryo-SEM guard cell lip: intense bright backscatter ridge along convex crest!
      const grad = ctx.createLinearGradient(0, side * poreRy, 0, side * ry * 1.15);
      grad.addColorStop(0, '#f4f8fd');
      grad.addColorStop(0.24, '#c0cad8');
      grad.addColorStop(0.62, '#5c6573');
      grad.addColorStop(0.88, '#292f38');
      grad.addColorStop(1, '#a2aebf');
      ctx.fillStyle = grad;
      ctx.fill();
    }

    ctx.shadowColor = 'transparent';
    ctx.clip();

    // Delicate radial cellulose microfibril striations across guard cell (classic botanical ultrastructure!)
    if (radius > 20) {
      ctx.strokeStyle =
        mode === 'sem'
          ? 'rgba(240, 246, 255, 0.22)'
          : mode === 'fluorescence'
            ? 'rgba(120, 240, 255, 0.24)'
            : 'rgba(210, 242, 190, 0.18)';
      ctx.lineWidth = Math.max(0.5, radius * 0.018);
      ctx.beginPath();
      for (let m = -6; m <= 6; m++) {
        const fx = m / 6.8;
        ctx.moveTo(fx * poreRx, side * poreRy * 0.85);
        ctx.lineTo(fx * rx * 1.04, side * ry * 1.18);
      }
      ctx.stroke();
    }

    // Natural organic cluster of varied-size guard-cell chloroplasts nestled inside lumen!
    if (radius > 16 && mode !== 'sem') {
      const count = 6;
      for (let k = 0; k < count; k++) {
        const f = -0.58 + (k / (count - 1)) * 1.16 + (hash2D(seed + k, side + 5, 41) - 0.5) * 0.14;
        const gx = f * rx * 0.76;
        const radial = 0.42 + hash2D(seed, k * 7 + side, 43) * 0.34;
        const gy = side * (poreRy + (ry - poreRy) * radial * (1 - 0.25 * f * f));
        const cr = radius * (0.075 + hash2D(seed + k, k, 47) * 0.045);

        if (mode === 'fluorescence') {
          ctx.globalCompositeOperation = 'lighter';
          const cg = ctx.createRadialGradient(gx, gy, 0, gx, gy, cr * 2.1);
          cg.addColorStop(0, `rgba(255, 58, 138, ${0.85 * light01 + 0.15})`);
          cg.addColorStop(0.5, 'rgba(220, 16, 92, 0.35)');
          cg.addColorStop(1, 'rgba(200, 0, 80, 0)');
          ctx.fillStyle = cg;
          ctx.beginPath();
          ctx.arc(gx, gy, cr * 2.1, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const cg = ctx.createRadialGradient(gx - cr * 0.25, gy - cr * 0.25, cr * 0.1, gx, gy, cr);
          cg.addColorStop(0, `hsla(108, 62%, ${lerp(30, 44, light01)}%, 0.78)`);
          cg.addColorStop(1, `hsla(138, 66%, ${lerp(12, 20, light01)}%, 0.82)`);
          ctx.fillStyle = cg;
          ctx.beginPath();
          ctx.ellipse(gx, gy, cr * 1.25, cr * 0.85, f * side * 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Subtle specular sheen crescent along guard-cell dome
    if (mode === 'brightfield') {
      ctx.beginPath();
      ctx.ellipse(
        -rx * 0.12,
        side * (poreRy + (ry - poreRy) * 0.38),
        rx * 0.56,
        Math.max(1.5, (ry - poreRy) * 0.22),
        0,
        0,
        Math.PI * 2
      );
      ctx.fillStyle = `rgba(235, 255, 222, ${0.14 * light01})`;
      ctx.fill();
    }

    ctx.restore();
  }

  // Delicate thickened inner cuticular stomatal ledge rim
  ctx.beginPath();
  ctx.ellipse(0, 0, poreRx * 1.02, Math.max(0.9, poreRy * 1.04), 0, 0, Math.PI * 2);
  ctx.lineWidth = clamp(radius * 0.045, 0.7, 2.2);
  ctx.strokeStyle =
    mode === 'sem'
      ? 'rgba(248, 252, 255, 0.88)'
      : mode === 'fluorescence'
        ? 'rgba(130, 248, 255, 0.82)'
        : `rgba(205, 238, 178, ${0.32 + aperture * 0.28})`;
  ctx.stroke();

  // 4) Soft misty refractive water vapor transpiration wisps when open
  if (aperture > 0.14 && radius > 10) {
    for (let p = 0; p < 5; p++) {
      const phase = (time * (0.24 + aperture * 0.22) + p / 5 + (seed % 17) * 0.07) % 1;
      const driftAngle = (hash2D(seed, p, 401) - 0.5) * 1.2;
      const px = Math.sin(phase * 3.8 + p) * radius * 0.24 + Math.sin(driftAngle) * phase * radius * 0.95;
      const py = -phase * radius * (1.2 + aperture * 0.85);
      const pr = radius * (0.14 + phase * 0.42);
      const pAlpha = Math.sin(phase * Math.PI) * aperture * (mode === 'sem' ? 0.18 : 0.26);

      const vg = ctx.createRadialGradient(px, py, 0, px, py, pr);
      if (mode === 'fluorescence') {
        vg.addColorStop(0, `rgba(110, 240, 255, ${pAlpha})`);
        vg.addColorStop(1, 'rgba(40, 160, 255, 0)');
      } else {
        vg.addColorStop(0, `rgba(225, 248, 245, ${pAlpha})`);
        vg.addColorStop(0.5, `rgba(195, 236, 230, ${pAlpha * 0.35})`);
        vg.addColorStop(1, 'rgba(180, 230, 225, 0)');
      }
      ctx.fillStyle = vg;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

// ============================================================
// L3: MULTI-PLANE OPTICAL SECTIONING MESOPHYLL & VOLUMETRIC CHLOROPLASTS
// ============================================================
function renderMesophyllChloroplastsL3(
  frame: RenderFrameContext,
  alpha: number,
  light01: number,
  z01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode, time } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const tileMm = 0.056; // 56 μm mesophyll cells
  const tilePx = tileMm * pxPerMm;
  if (tilePx < 14) return;

  const camLocal = worldToLeafLocal(camera.x, camera.y);
  const viewRadiusMm = Math.hypot(halfW, halfH) / pxPerMm;
  const streamSpeed = 0.16 + light01 * 0.62;
  const sharpness = lerp(0.55, 1.0, z01);

  // === REAL ULTRA-HD BOTANICAL CHLOROPLASTS OPTICAL MICROGRAPH (Plagiomnium) ===
  const hdChloro = getHdAsset('chloroplasts', mode);
  if (hdChloro) {
    const relU = camLocal.u - HERO_CHLORO_LOCAL.u;
    const relV = camLocal.v - HERO_CHLORO_LOCAL.v;
    const tileWmm = 0.21;
    drawSeamlessPhotoLayer(
      ctx,
      hdChloro,
      width,
      height,
      relU,
      relV,
      pxPerMm,
      tileWmm,
      LEAF_ANGLE,
      alpha * lerp(0.7, 1.0, z01),
      light01
    );

    ctx.save();
    ctx.translate(halfW, halfH);
    ctx.rotate(LEAF_ANGLE);
    ctx.globalAlpha = alpha * sharpness;

    const cellPeriodMm = 0.064;
    const ci0 = Math.floor(camLocal.u / cellPeriodMm);
    const cj0 = Math.floor(camLocal.v / cellPeriodMm);
    const cFracU = camLocal.u - ci0 * cellPeriodMm;
    const cFracV = camLocal.v - cj0 * cellPeriodMm;
    const cRange = Math.min(8, Math.ceil(viewRadiusMm / cellPeriodMm) + 1);
    const cPx = cellPeriodMm * pxPerMm;

    for (let dj = -cRange; dj <= cRange; dj++) {
      const gy = cj0 + dj;
      for (let di = -cRange; di <= cRange; di++) {
        const gx = ci0 + di;
        const cx = ((di + 0.5 + ((gy & 1) === 0 ? 0 : 0.45)) * cellPeriodMm - cFracU) * pxPerMm;
        const cy = ((dj + 0.5) * cellPeriodMm - cFracV) * pxPerMm;
        if (Math.abs(cx) > Math.hypot(halfW, halfH) + cPx || Math.abs(cy) > Math.hypot(halfW, halfH) + cPx) continue;

        const dir = hash2D(gx, gy, 353) > 0.5 ? 1 : -1;
        for (let c = 0; c < 5; c++) {
          const theta = (c / 5) * Math.PI * 2 + hash2D(gx + c, gy, 367) * 0.6 + dir * time * streamSpeed;
          const px = cx + Math.cos(theta) * cPx * 0.31;
          const py = cy + Math.sin(theta) * cPx * 0.27;
          const cr = cPx * 0.068;

          const pulseW = Math.sin(time * (2.2 + light01 * 2.4) + gx * 1.7 + gy * 2.3 + c * 1.9);
          const pulse = light01 > 0.15 && pulseW > 0.72 ? ((pulseW - 0.72) / 0.28) * light01 : 0;

          if (mode === 'fluorescence') {
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const glow = ctx.createRadialGradient(px, py, 0, px, py, cr * (2.2 + pulse));
            glow.addColorStop(0, `rgba(255, 110, 180, ${0.55 + pulse * 0.42})`);
            glow.addColorStop(0.5, `rgba(240, 22, 110, ${0.26 + pulse * 0.25})`);
            glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(px, py, cr * (2.2 + pulse), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          } else if (mode === 'brightfield') {
            const cg = ctx.createRadialGradient(px - cr * 0.25, py - cr * 0.25, 0, px, py, cr * 1.15);
            cg.addColorStop(0, `hsla(98, 72%, ${lerp(42, 62, light01) + pulse * 18}%, ${0.42 + pulse * 0.4})`);
            cg.addColorStop(0.65, `hsla(122, 68%, ${lerp(24, 36, light01)}%, ${0.32 + pulse * 0.2})`);
            cg.addColorStop(1, 'rgba(20, 70, 20, 0)');
            ctx.fillStyle = cg;
            ctx.beginPath();
            ctx.ellipse(px, py, cr * 1.2, cr * 0.85, theta + Math.PI * 0.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        if (light01 > 0.18 && cPx > 32) {
          for (let b = 0; b < 2; b++) {
            const bPhase = (time * (0.24 + light01 * 0.36) + hash2D(gx, gy, 389 + b)) % 1;
            const bx = cx + (hash2D(gx, gy, 397 + b) - 0.5) * cPx * 0.55 + Math.sin(bPhase * 6 + b) * cPx * 0.04;
            const by = cy + cPx * 0.26 - bPhase * cPx * 0.72;
            const br = cPx * (0.018 + bPhase * 0.02);
            const bAlpha = Math.sin(bPhase * Math.PI) * light01 * 0.82;

            const bg = ctx.createRadialGradient(bx - br * 0.3, by - br * 0.3, 0, bx, by, br);
            bg.addColorStop(0, `rgba(255, 255, 255, ${bAlpha})`);
            bg.addColorStop(0.5, `rgba(175, 248, 245, ${bAlpha * 0.32})`);
            bg.addColorStop(0.88, `rgba(225, 255, 252, ${bAlpha * 0.8})`);
            bg.addColorStop(1, 'rgba(200, 250, 250, 0)');
            ctx.fillStyle = bg;
            ctx.beginPath();
            ctx.arc(bx, by, br, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.translate(halfW, halfH);
  ctx.rotate(LEAF_ANGLE);
  ctx.globalAlpha = alpha;

  // PASS A: Deep Out-of-Focus Sub-Focal Layer of Background Mesophyll Cells (true optical DoF!)
  {
    const bgScale = 1.18; // slightly shifted deeper parenchyma layer
    const bgTileMm = tileMm * bgScale;
    const bi0 = Math.floor((camLocal.u + 0.022) / bgTileMm);
    const bj0 = Math.floor((camLocal.v - 0.018) / bgTileMm);
    const bFracU = camLocal.u + 0.022 - bi0 * bgTileMm;
    const bFracV = camLocal.v - 0.018 - bj0 * bgTileMm;
    const bRange = Math.min(8, Math.ceil(viewRadiusMm / bgTileMm) + 1);

    ctx.save();
    ctx.globalAlpha = alpha * 0.34;
    for (let dj = -bRange; dj <= bRange; dj++) {
      const gy = bj0 + dj;
      for (let di = -bRange; di <= bRange; di++) {
        const rowOff = (gy & 1) === 0 ? 0 : 0.5;
        const cx = ((di + 0.5 + rowOff) * bgTileMm - bFracU) * pxPerMm;
        const cy = ((dj + 0.5) * bgTileMm - bFracV) * pxPerMm;
        const r = bgTileMm * pxPerMm * 0.44;
        if (Math.abs(cx) > Math.hypot(halfW, halfH) + r || Math.abs(cy) > Math.hypot(halfW, halfH) + r) continue;

        const bgHalo = ctx.createRadialGradient(cx, cy, r * 0.45, cx, cy, r * 1.15);
        if (mode === 'fluorescence') {
          bgHalo.addColorStop(0, 'rgba(90, 8, 42, 0.25)');
          bgHalo.addColorStop(0.75, 'rgba(18, 95, 130, 0.25)');
          bgHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        } else if (mode === 'sem') {
          bgHalo.addColorStop(0, 'rgba(24, 28, 34, 0.5)');
          bgHalo.addColorStop(0.85, 'rgba(72, 80, 92, 0.32)');
          bgHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        } else {
          bgHalo.addColorStop(0, 'rgba(16, 48, 30, 0.35)');
          bgHalo.addColorStop(0.78, 'rgba(42, 92, 54, 0.38)');
          bgHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        }
        ctx.fillStyle = bgHalo;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // PASS B: Focal-Plane Mesophyll Cells + 3D Volumetric Streaming Chloroplasts + Rising O2 Micro-Bubbles
  const i0 = Math.floor(camLocal.u / tileMm);
  const j0 = Math.floor(camLocal.v / tileMm);
  const fracU = camLocal.u - i0 * tileMm;
  const fracV = camLocal.v - j0 * tileMm;
  const range = Math.min(11, Math.ceil(viewRadiusMm / tileMm) + 1);

  for (let dj = -range; dj <= range; dj++) {
    const gy = j0 + dj;
    for (let di = -range; di <= range; di++) {
      const gx = i0 + di;
      const rowOff = (gy & 1) === 0 ? 0 : 0.5;
      const jx = (hash2D(gx, gy, 311) - 0.5) * 0.14;
      const jy = (hash2D(gx, gy, 317) - 0.5) * 0.14;

      const cx = ((di + 0.5 + rowOff + jx) * tileMm - fracU) * pxPerMm;
      const cy = ((dj + 0.5 + jy) * tileMm - fracV) * pxPerMm;
      const cellR = tilePx * (0.435 + hash2D(gx, gy, 331) * 0.05);

      if (
        Math.abs(cx) > Math.hypot(halfW, halfH) + cellR * 1.4 ||
        Math.abs(cy) > Math.hypot(halfW, halfH) + cellR * 1.4
      ) {
        continue;
      }

      const cellAspect = 0.88 + hash2D(gx, gy, 337) * 0.22;
      const cellRot = (hash2D(gx, gy, 347) - 0.5) * Math.PI;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(cellRot);

      // Organic slightly irregular rounded-polygonal plant cell boundary (not a sterile geometric circle!)
      const traceOrganicCell = (scale = 1.0) => {
        const pts = 24;
        ctx.beginPath();
        for (let k = 0; k <= pts; k++) {
          const a = (k / pts) * Math.PI * 2;
          const wob =
            1 +
            0.045 * Math.sin(a * 5 + gx * 1.7 + gy) +
            0.03 * Math.cos(a * 3 - gy * 2.1);
          const px = Math.cos(a) * cellR * wob * scale;
          const py = Math.sin(a) * cellR * cellAspect * wob * scale;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      };

      // 1) Translucent cell lumen + double-membrane cell wall
      traceOrganicCell(1.0);
      if (mode === 'brightfield') {
        const cellGrad = ctx.createRadialGradient(-cellR * 0.15, -cellR * 0.15, cellR * 0.08, 0, 0, cellR);
        cellGrad.addColorStop(0, `rgba(135, 195, 152, ${0.14 + light01 * 0.08})`);
        cellGrad.addColorStop(0.68, `rgba(22, 68, 42, ${0.42 + light01 * 0.12})`);
        cellGrad.addColorStop(0.92, 'rgba(10, 38, 24, 0.72)');
        cellGrad.addColorStop(1, 'rgba(130, 192, 138, 0.55)');
        ctx.fillStyle = cellGrad;
        ctx.fill();

        // Outer translucent cellulose wall + dark inner plasma rim
        ctx.lineWidth = clamp(cellR * 0.072, 1.4, 5.2);
        ctx.strokeStyle = `hsla(112, 40%, ${lerp(36, 56, light01)}%, ${0.42 * sharpness})`;
        ctx.stroke();

        traceOrganicCell(0.94);
        ctx.lineWidth = clamp(cellR * 0.022, 0.7, 1.8);
        ctx.strokeStyle = `rgba(185, 232, 175, ${0.34 * sharpness})`;
        ctx.stroke();
      } else if (mode === 'fluorescence') {
        ctx.fillStyle = 'rgba(2, 10, 18, 0.56)';
        ctx.fill();
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        // Optical confocal halo + crisp blue-cyan cellulose wall
        ctx.lineWidth = clamp(cellR * 0.095, 2.2, 7.5);
        ctx.strokeStyle = `rgba(22, 165, 230, ${0.2 * sharpness})`;
        ctx.stroke();
        ctx.lineWidth = clamp(cellR * 0.032, 0.9, 2.6);
        ctx.strokeStyle = `rgba(88, 232, 255, ${0.65 * sharpness})`;
        ctx.stroke();
        ctx.restore();
      } else {
        // Cryo-fractured FE-SEM chamber wall
        const cellGrad = ctx.createRadialGradient(-cellR * 0.2, -cellR * 0.2, cellR * 0.1, 0, 0, cellR);
        cellGrad.addColorStop(0, 'rgba(14, 17, 22, 0.92)');
        cellGrad.addColorStop(0.78, 'rgba(48, 54, 62, 0.85)');
        cellGrad.addColorStop(1, 'rgba(195, 205, 218, 0.88)');
        ctx.fillStyle = cellGrad;
        ctx.fill();
        ctx.lineWidth = clamp(cellR * 0.075, 1.4, 5.0);
        ctx.strokeStyle = 'rgba(232, 240, 250, 0.82)';
        ctx.stroke();
      }

      // 2) Streaming Volumetric 3D Chloroplasts (with internal stacked grana discs & optical bloom!)
      const dir = hash2D(gx, gy, 353) > 0.5 ? 1 : -1;
      const chloroCount = 10 + Math.floor(hash2D(gx, gy, 359) * 5);
      const trackRx = cellR * 0.72;
      const trackRy = cellR * cellAspect * 0.72;

      for (let c = 0; c < chloroCount; c++) {
        const baseTheta = (c / chloroCount) * Math.PI * 2 + hash2D(gx * 13 + c, gy, 367) * 0.42;
        const theta = baseTheta + dir * time * streamSpeed * (0.85 + hash2D(gx, c, 371) * 0.3);
        const depthBias = 0.88 + 0.22 * Math.sin(theta * 2 + c * 1.4); // gentle 3D vertical drift in cytoplasm!
        const radialWobble = 0.92 + 0.12 * Math.sin(theta * 3 + c);
        const px = Math.cos(theta) * trackRx * radialWobble;
        const py = Math.sin(theta) * trackRy * radialWobble;
        const tx = -Math.sin(theta) * trackRx * dir;
        const ty = Math.cos(theta) * trackRy * dir;
        const tangentAngle = Math.atan2(ty, tx);

        const chRx = cellR * (0.125 + hash2D(gx, gy * 17 + c, 373) * 0.042) * depthBias;
        const chRy = chRx * (0.52 + hash2D(gx + c, gy, 379) * 0.16);

        const pulseWave = Math.sin(time * (2.0 + light01 * 2.2) + gx * 1.9 + gy * 2.7 + c * 1.7);
        const pulse = light01 > 0.18 && pulseWave > 0.84 ? ((pulseWave - 0.84) / 0.16) * light01 : 0;

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(tangentAngle);

        if (mode === 'fluorescence') {
          ctx.globalCompositeOperation = 'lighter';
          // Authentic confocal chlorophyll autofluorescence (deep crimson-ruby core + soft Gaussian optical PSF!)
          const glowR = chRx * (2.05 + pulse * 0.8);
          const halo = ctx.createRadialGradient(0, 0, chRy * 0.12, 0, 0, glowR);
          halo.addColorStop(0, `rgba(255, 115, 175, ${0.78 * sharpness * depthBias})`);
          halo.addColorStop(0.28, `rgba(245, 22, 108, ${0.62 * sharpness * depthBias})`);
          halo.addColorStop(0.62, `rgba(175, 8, 68, ${0.24 * sharpness})`);
          halo.addColorStop(1, 'rgba(120, 0, 40, 0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.ellipse(0, 0, glowR, glowR * 0.72, 0, 0, Math.PI * 2);
          ctx.fill();

          // Textured internal grana hotspots inside glowing fluorescent organelle!
          const coreGrad = ctx.createRadialGradient(-chRx * 0.18, -chRy * 0.2, 0, 0, 0, chRx);
          coreGrad.addColorStop(0, pulse > 0.2 ? 'rgba(255, 210, 232, 0.96)' : 'rgba(255, 95, 160, 0.92)');
          coreGrad.addColorStop(0.65, 'rgba(225, 14, 92, 0.84)');
          coreGrad.addColorStop(1, 'rgba(130, 6, 52, 0.25)');
          ctx.fillStyle = coreGrad;
          ctx.beginPath();
          ctx.ellipse(0, 0, chRx, chRy, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (mode === 'sem') {
          // Sculpted FE-SEM organelle with soft shadow + silver backscatter crest
          ctx.beginPath();
          ctx.ellipse(0, 0, chRx, chRy, 0, 0, Math.PI * 2);
          const sg = ctx.createRadialGradient(-chRx * 0.28, -chRy * 0.28, chRy * 0.08, 0, 0, chRx);
          sg.addColorStop(0, '#f2f6fc');
          sg.addColorStop(0.45, '#96a0ae');
          sg.addColorStop(0.84, '#363c46');
          sg.addColorStop(1, '#cad4e2');
          ctx.fillStyle = sg;
          ctx.fill();
        } else {
          // Brightfield translucent 3D lens-shaped chloroplast with internal dark grana discs!
          if (pulse > 0.05) {
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            const glow = ctx.createRadialGradient(0, 0, chRy * 0.15, 0, 0, chRx * 1.9);
            glow.addColorStop(0, `rgba(185, 245, 130, ${pulse * 0.55})`);
            glow.addColorStop(1, 'rgba(90, 220, 110, 0)');
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(0, 0, chRx * 1.9, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // Soft ambient shadow under chloroplast
          ctx.beginPath();
          ctx.ellipse(chRx * 0.08, chRy * 0.18, chRx * 1.04, chRy * 1.04, 0, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(2, 16, 8, 0.36)';
          ctx.fill();

          // Volumetric emerald chloroplast lens body
          ctx.beginPath();
          ctx.ellipse(0, 0, chRx, chRy, 0, 0, Math.PI * 2);
          const cg = ctx.createRadialGradient(-chRx * 0.28, -chRy * 0.32, chRy * 0.06, 0, 0, chRx * 1.08);
          cg.addColorStop(0, `hsl(104, 68%, ${lerp(38, 56, light01) + pulse * 14}%)`);
          cg.addColorStop(0.48, `hsl(126, 64%, ${lerp(22, 34, light01)}%)`);
          cg.addColorStop(0.88, `hsl(146, 68%, ${lerp(11, 19, light01)}%)`);
          cg.addColorStop(1, `hsl(102, 58%, ${lerp(36, 52, light01)}%)`);
          ctx.fillStyle = cg;
          ctx.fill();

          // Internal stacked grana spots visible inside real translucent chloroplasts!
          if (chRx > 10) {
            for (let g = -2; g <= 2; g++) {
              const gx2 = g * chRx * 0.28;
              const gy2 = (g % 2 === 0 ? -1 : 1) * chRy * 0.16;
              ctx.beginPath();
              ctx.ellipse(gx2, gy2, chRx * 0.15, chRy * 0.32, 0.15, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(10, 42, 20, 0.42)';
              ctx.fill();
            }
            // Wet membrane specular crescent
            ctx.beginPath();
            ctx.ellipse(-chRx * 0.22, -chRy * 0.3, chRx * 0.44, chRy * 0.2, -0.15, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(225, 255, 198, ${0.26 * light01})`;
            ctx.fill();
          }
        }

        ctx.restore();
      }

      // 3) Delicate refractive Oxygen (O2) Micro-Bubbles rising through cytoplasm
      if (light01 > 0.18 && cellR > 22) {
        for (let b = 0; b < 2; b++) {
          const bPhase = (time * (0.22 + light01 * 0.34) + hash2D(gx, gy, 389 + b)) % 1;
          const bx = (hash2D(gx, gy, 397 + b) - 0.5) * cellR * 0.8 + Math.sin(bPhase * 5.5 + b) * cellR * 0.07;
          const by = cellR * 0.42 - bPhase * cellR * 1.1;
          const br = cellR * (0.024 + bPhase * 0.026);
          const bAlpha = Math.sin(bPhase * Math.PI) * light01 * 0.72;

          const bg = ctx.createRadialGradient(bx - br * 0.3, by - br * 0.3, 0, bx, by, br);
          bg.addColorStop(0, `rgba(255, 255, 255, ${bAlpha})`);
          bg.addColorStop(0.45, `rgba(165, 245, 245, ${bAlpha * 0.25})`);
          bg.addColorStop(0.88, `rgba(215, 255, 252, ${bAlpha * 0.78})`);
          bg.addColorStop(1, 'rgba(200, 250, 250, 0)');
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }
  }

  ctx.restore();
}

// ============================================================
// L4-L5A: PHOTOREALISTIC EPICUTICULAR WAX CRYSTAL NANOPAPILLAE (LOTUS EFFECT)
// ============================================================
function renderWaxNanopapillaeL4L5(
  frame: RenderFrameContext,
  alpha: number,
  light01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode, controls } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const tileMm = 0.00052;
  const tilePx = tileMm * pxPerMm;
  if (tilePx < 10) return;

  const camLocal = worldToLeafLocal(camera.x, camera.y);
  const viewRadiusMm = Math.hypot(halfW, halfH) / pxPerMm;

  // === REAL BARTHLOTT & NEINHUIS LOTUS-EFFECT FE-SEM WAX NANOPAPILLAE MICROGRAPH ===
  const hdWax = getHdAsset('waxSem', mode);
  if (hdWax) {
    drawSeamlessPhotoLayer(
      ctx,
      hdWax,
      width,
      height,
      camLocal.u - HERO_STOMA_LOCAL.u,
      camLocal.v - HERO_STOMA_LOCAL.v,
      pxPerMm,
      0.0082,
      LEAF_ANGLE * 0.3,
      alpha,
      light01
    );
    return;
  }
  const i0 = Math.floor(camLocal.u / tileMm);
  const j0 = Math.floor(camLocal.v / tileMm);
  const fracU = camLocal.u - i0 * tileMm;
  const fracV = camLocal.v - j0 * tileMm;
  const range = Math.min(14, Math.ceil(viewRadiusMm / tileMm) + 2);

  const lightRad = (controls.lightAngle * Math.PI) / 180;
  const ldx = Math.sin(lightRad);
  const ldy = -Math.cos(lightRad) * 0.6;

  ctx.save();
  ctx.translate(halfW, halfH);
  ctx.rotate(LEAF_ANGLE);
  ctx.globalAlpha = alpha;

  for (let dj = -range; dj <= range; dj++) {
    const gy = j0 + dj;
    for (let di = -range; di <= range; di++) {
      const gx = i0 + di;
      const rowOff = (gy & 1) === 0 ? 0 : 0.5;
      const jx = (hash2D(gx, gy, 503) - 0.5) * 0.26;
      const jy = (hash2D(gx, gy, 509) - 0.5) * 0.26;

      const cx = ((di + 0.5 + rowOff + jx) * tileMm - fracU) * pxPerMm;
      const cy = ((dj + 0.5 + jy) * tileMm - fracV) * pxPerMm;
      const r = tilePx * (0.34 + hash2D(gx, gy, 521) * 0.12);
      if (Math.abs(cx) > Math.hypot(halfW, halfH) + r * 1.6 || Math.abs(cy) > Math.hypot(halfW, halfH) + r * 1.6) continue;

      // Deep ambient occlusion valley shadow under each micro-papilla
      ctx.beginPath();
      ctx.arc(cx - ldx * r * 0.22, cy - ldy * r * 0.22, r * 1.18, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(2, 6, 8, 0.55)';
      ctx.fill();

      // 3D Sculpted Papilla Micro-Dome
      const gxOff = cx + ldx * r * 0.36;
      const gyOff = cy + ldy * r * 0.36;
      const dome = ctx.createRadialGradient(gxOff, gyOff, r * 0.06, cx, cy, r);

      if (mode === 'sem') {
        dome.addColorStop(0, '#f4f8fd');
        dome.addColorStop(0.38, '#9aa5b4');
        dome.addColorStop(0.78, '#323842');
        dome.addColorStop(1, '#0e1116');
      } else if (mode === 'fluorescence') {
        dome.addColorStop(0, 'rgba(130, 245, 255, 0.82)');
        dome.addColorStop(0.45, 'rgba(24, 138, 195, 0.42)');
        dome.addColorStop(1, 'rgba(4, 14, 24, 0.05)');
      } else {
        dome.addColorStop(0, `hsl(148, 34%, ${lerp(42, 64, light01)}%)`);
        dome.addColorStop(0.5, `hsl(154, 38%, ${lerp(22, 36, light01)}%)`);
        dome.addColorStop(1, `hsl(162, 46%, ${lerp(8, 15, light01)}%)`);
      }

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = dome;
      ctx.fill();

      // Tangled epicuticular wax crystal nanorods & platelets carpeting every hill!
      if (r > 12) {
        const tubuleCount = 12;
        ctx.lineCap = 'round';
        for (let t = 0; t < tubuleCount; t++) {
          const ang = (t / tubuleCount) * Math.PI * 2 + hash2D(gx * 7 + t, gy, 541) * 0.65;
          const dist0 = r * (0.14 + hash2D(gx, gy * 11 + t, 547) * 0.48);
          const tubLen = r * (0.28 + hash2D(gx * 13, gy + t, 557) * 0.28);
          const x0 = cx + Math.cos(ang) * dist0;
          const y0 = cy + Math.sin(ang) * dist0;
          const x1 = cx + Math.cos(ang + 0.18) * (dist0 + tubLen);
          const y1 = cy + Math.sin(ang + 0.18) * (dist0 + tubLen);

          const facingLight = clamp(0.45 + 0.55 * (Math.cos(ang) * ldx + Math.sin(ang) * ldy), 0.15, 1);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.lineWidth = clamp(r * 0.072, 0.9, 4.2);
          ctx.strokeStyle =
            mode === 'sem'
              ? `rgba(244, 249, 255, ${0.42 + facingLight * 0.5})`
              : mode === 'fluorescence'
                ? `rgba(92, 240, 255, ${0.3 + facingLight * 0.45})`
                : `hsla(142, 42%, ${lerp(48, 76, light01 * facingLight)}%, ${0.35 + facingLight * 0.45})`;
          ctx.stroke();
        }
      }
    }
  }

  ctx.restore();
}

// ============================================================
// L4-L5B: CINEMATIC 3D THYLAKOID GRANA STACKS & QUANTUM PHOTON CASCADE
// ============================================================
function renderThylakoidPhotonsL5(
  frame: RenderFrameContext,
  alpha: number,
  light01: number
): void {
  const { ctx, width, height, camera, pxPerMm, mode, controls, time } = frame;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const tileMm = 0.00046;
  const tilePx = tileMm * pxPerMm;
  if (tilePx < 16) return;

  const camLocal = worldToLeafLocal(camera.x, camera.y);
  const viewRadiusMm = Math.hypot(halfW, halfH) / pxPerMm;
  const i0 = Math.floor(camLocal.u / tileMm);
  const j0 = Math.floor(camLocal.v / tileMm);
  const fracU = camLocal.u - i0 * tileMm;
  const fracV = camLocal.v - j0 * tileMm;
  const range = Math.min(9, Math.ceil(viewRadiusMm / tileMm) + 1);
  const lightRad = (controls.lightAngle * Math.PI) / 180;

  ctx.save();
  ctx.translate(halfW, halfH);
  ctx.rotate(LEAF_ANGLE * 0.22);
  ctx.globalAlpha = alpha;

  const discWidth = tilePx * 0.54;
  const discThickness = tilePx * 0.062;
  const stackGap = tilePx * 0.092;
  const discsPerStack = 7;

  // 1) Connecting translucent stroma lamellae ribbons
  for (let dj = -range; dj <= range; dj++) {
    const gy = j0 + dj;
    for (let di = -range; di <= range; di++) {
      const gx = i0 + di;
      const cx = ((di + 0.5) * tileMm - fracU) * pxPerMm;
      const cy = ((dj + 0.5 + (hash2D(gx, gy, 601) - 0.5) * 0.22) * tileMm - fracV) * pxPerMm;
      const nx = ((di + 1.5) * tileMm - fracU) * pxPerMm;
      const ny = ((dj + 0.5 + (hash2D(gx + 1, gy, 601) - 0.5) * 0.22) * tileMm - fracV) * pxPerMm;

      if (Math.abs(cx) > Math.hypot(halfW, halfH) + tilePx * 1.5 || Math.abs(cy) > Math.hypot(halfW, halfH) + tilePx * 1.5) continue;

      for (const bIdx of [-1, 1]) {
        const yOff = bIdx * stackGap * 1.65;
        ctx.beginPath();
        ctx.moveTo(cx + discWidth * 0.44, cy + yOff);
        ctx.bezierCurveTo(
          lerp(cx, nx, 0.35),
          cy + yOff + bIdx * stackGap * 0.35,
          lerp(cx, nx, 0.65),
          ny + yOff - bIdx * stackGap * 0.35,
          nx - discWidth * 0.44,
          ny + yOff
        );
        ctx.lineWidth = Math.max(1.2, discThickness * 0.55);
        ctx.strokeStyle =
          mode === 'sem'
            ? 'rgba(155, 166, 180, 0.65)'
            : mode === 'fluorescence'
              ? 'rgba(190, 26, 110, 0.42)'
              : `hsla(142, 54%, ${lerp(22, 36, light01)}%, 0.62)`;
        ctx.stroke();
      }
    }
  }

  // 2) Volumetric 3D Stacked Thylakoid Discs + Quantum Photon Strikes
  for (let dj = -range; dj <= range; dj++) {
    const gy = j0 + dj;
    for (let di = -range; di <= range; di++) {
      const gx = i0 + di;
      const cx = ((di + 0.5) * tileMm - fracU) * pxPerMm;
      const cy = ((dj + 0.5 + (hash2D(gx, gy, 601) - 0.5) * 0.22) * tileMm - fracV) * pxPerMm;
      if (Math.abs(cx) > Math.hypot(halfW, halfH) + tilePx * 1.4 || Math.abs(cy) > Math.hypot(halfW, halfH) + tilePx * 1.4) continue;

      const stackSeed = gx * 41 + gy * 97;
      const photonCycle = (time * (0.42 + light01 * 0.8) + hash2D(gx, gy, 613)) % 1;
      const impactDisc = Math.floor(hash2D(gx, gy, 617) * discsPerStack);

      for (let d = 0; d < discsPerStack; d++) {
        const dy = cy + (d - (discsPerStack - 1) * 0.5) * stackGap;
        const rx = discWidth * 0.5 * (0.94 + hash2D(gx + d, gy, 623) * 0.12);
        const ry = discThickness * 0.68;

        let excitation = 0;
        if (light01 > 0.1 && photonCycle >= 0.42) {
          const dtAfter = photonCycle - 0.42;
          const distDisc = Math.abs(d - impactDisc);
          const waveDist = Math.abs(dtAfter * 9.5 - distDisc);
          excitation = Math.max(0, 1 - waveDist * 1.4) * light01;
        }

        // Inter-disc occlusion shadow
        ctx.beginPath();
        ctx.ellipse(cx, dy + ry * 0.85, rx * 0.96, ry * 0.62, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(2, 8, 6, 0.55)';
        ctx.fill();

        // 3D Volumetric Cylindrical Thylakoid Disc (no flat cartoon outline!)
        ctx.beginPath();
        ctx.roundRect(cx - rx, dy - ry, rx * 2, ry * 2, ry);

        if (mode === 'sem') {
          const dg = ctx.createLinearGradient(cx - rx, dy - ry, cx + rx, dy + ry);
          dg.addColorStop(0, '#eef4fb');
          dg.addColorStop(0.38, '#8d97a6');
          dg.addColorStop(0.75, '#303640');
          dg.addColorStop(1, '#c8d2de');
          ctx.fillStyle = dg;
          ctx.fill();
        } else if (mode === 'fluorescence') {
          const dg = ctx.createLinearGradient(cx, dy - ry, cx, dy + ry);
          dg.addColorStop(
            0,
            excitation > 0.1
              ? `rgba(255, ${Math.round(135 + excitation * 110)}, 215, 0.95)`
              : 'rgba(235, 38, 128, 0.78)'
          );
          dg.addColorStop(0.6, 'rgba(135, 10, 68, 0.78)');
          dg.addColorStop(1, 'rgba(65, 4, 34, 0.85)');
          ctx.fillStyle = dg;
          ctx.fill();
        } else {
          const dg = ctx.createLinearGradient(cx - rx, dy - ry, cx + rx * 0.6, dy + ry);
          const lumBoost = excitation * 22;
          dg.addColorStop(0, `hsl(118, 56%, ${lerp(36, 54, light01) + lumBoost}%)`);
          dg.addColorStop(0.42, `hsl(138, 62%, ${lerp(22, 34, light01) + lumBoost}%)`);
          dg.addColorStop(0.84, `hsl(154, 68%, ${lerp(10, 18, light01) + lumBoost}%)`);
          dg.addColorStop(1, `hsl(126, 52%, ${lerp(26, 40, light01)}%)`);
          ctx.fillStyle = dg;
          ctx.fill();
        }

        // Crisp grazing rim sheen along top edge of bilayer
        ctx.beginPath();
        ctx.moveTo(cx - rx * 0.82, dy - ry * 0.78);
        ctx.lineTo(cx + rx * 0.82, dy - ry * 0.78);
        ctx.lineWidth = Math.max(0.7, ry * 0.18);
        ctx.strokeStyle =
          mode === 'sem'
            ? 'rgba(255, 255, 255, 0.75)'
            : mode === 'fluorescence'
              ? `rgba(255, 165, 225, ${0.42 + excitation * 0.5})`
              : `rgba(205, 252, 175, ${0.28 + excitation * 0.55})`;
        ctx.stroke();

        // Exciton quantum energy bloom flare!
        if (excitation > 0.08 && mode !== 'sem') {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const exX = cx + Math.sin(time * 7 + d + stackSeed) * rx * 0.5;
          const glow = ctx.createRadialGradient(exX, dy, 0, exX, dy, rx * 0.72);
          if (mode === 'fluorescence') {
            glow.addColorStop(0, `rgba(255, 230, 250, ${excitation * 0.92})`);
            glow.addColorStop(0.4, `rgba(255, 45, 145, ${excitation * 0.48})`);
            glow.addColorStop(1, 'rgba(220, 0, 100, 0)');
          } else {
            glow.addColorStop(0, `rgba(255, 252, 200, ${excitation * 0.92})`);
            glow.addColorStop(0.4, `rgba(115, 255, 150, ${excitation * 0.45})`);
            glow.addColorStop(1, 'rgba(30, 190, 100, 0)');
          }
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(exX, dy, rx * 0.72, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 3) Silky incoming solar photon wave-packet
      if (light01 > 0.12 && photonCycle < 0.48) {
        const hitX = cx + (hash2D(gx, gy, 631) - 0.5) * discWidth * 0.48;
        const hitY = cy + (impactDisc - (discsPerStack - 1) * 0.5) * stackGap;
        const travel = 1 - photonCycle / 0.45;
        const distPx = travel * tilePx * 1.1;
        const px = hitX - Math.sin(lightRad) * distPx;
        const py = hitY - Math.cos(lightRad) * distPx;

        ctx.save();
        ctx.globalCompositeOperation = mode === 'sem' ? 'source-over' : 'lighter';
        const pGlow = ctx.createRadialGradient(px, py, 0, px, py, tilePx * 0.18);
        pGlow.addColorStop(0, `rgba(255, 252, 210, ${0.9 * light01})`);
        pGlow.addColorStop(0.4, `rgba(255, 185, 95, ${0.42 * light01})`);
        pGlow.addColorStop(1, 'rgba(255, 130, 45, 0)');
        ctx.fillStyle = pGlow;
        ctx.beginPath();
        ctx.arc(px, py, tilePx * 0.18, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        const dirX = Math.sin(lightRad);
        const dirY = Math.cos(lightRad);
        const perpX = -dirY;
        const perpY = dirX;
        for (let s = 0; s <= 24; s++) {
          const f = s / 24;
          const tailDist = f * tilePx * 0.34;
          const wv = Math.sin(f * Math.PI * 4 - time * 24) * tilePx * 0.025 * (1 - f);
          const wx = px - dirX * tailDist + perpX * wv;
          const wy = py - dirY * tailDist + perpY * wv;
          if (s === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.lineWidth = Math.max(1.0, tilePx * 0.011);
        ctx.strokeStyle =
          mode === 'sem'
            ? `rgba(230, 240, 255, ${0.55 * light01})`
            : `rgba(255, 232, 150, ${0.78 * light01})`;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

export { LEAF_COS, LEAF_SIN };
