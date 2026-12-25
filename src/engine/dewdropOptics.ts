import {
  LEAF_COS,
  LEAF_SIN,
  LEAF_SPRITE_H_MM,
  LEAF_SPRITE_U_MIN,
  LEAF_SPRITE_W_MM,
  type DewdropAnchor,
  worldToLeafLocal,
} from './world';
import { clamp, fbm2D, lerp, smoothstep } from './math';
import type { ImagingMode } from './types';

// ============================================================
// 3D RAY-TRACED SNELL'S-LAW OPTICAL DEWDROP ENGINE
// Refracts the ACTUAL real photographic leaf pixels underneath each
// dewdrop (n_water = 1.333) with chromatic dispersion, Schlick Fresnel
// forest-canopy sky reflection, TIR dark meniscus, and focused caustics!
// ============================================================

interface CachedDropSprite {
  canvas: HTMLCanvasElement;
  angleBucket: number;
  leafCanvasRef: HTMLCanvasElement;
}

const dropSpriteCache = new Map<string, CachedDropSprite>();

/** Bilinear sample RGB from leaf ImageData at normalized (u, v) ∈ [0, 1] */
function sampleLeafBilinear(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  u: number,
  v: number
): [number, number, number] {
  const fx = clamp(u, 0.01, 0.99) * (w - 1);
  const fy = clamp(v, 0.01, 0.99) * (h - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;

  const r = lerp(lerp(data[i00], data[i10], tx), lerp(data[i01], data[i11], tx), ty) / 255;
  const g = lerp(lerp(data[i00 + 1], data[i10 + 1], tx), lerp(data[i01 + 1], data[i11 + 1], tx), ty) / 255;
  const b = lerp(lerp(data[i00 + 2], data[i10 + 2], tx), lerp(data[i01 + 2], data[i11 + 2], tx), ty) / 255;
  return [r, g, b];
}

// Cache raw pixel buffer of leafCanvas so all 5 droplets sample cleanly with zero redundant getImageData calls
let cachedLeafPixelRef: HTMLCanvasElement | null = null;
let cachedLeafPixelData: Uint8ClampedArray | null = null;
let cachedLeafW = 0;
let cachedLeafH = 0;

function getLeafPixelBuffer(leafCanvas: HTMLCanvasElement): {
  data: Uint8ClampedArray;
  w: number;
  h: number;
} | null {
  if (cachedLeafPixelRef === leafCanvas && cachedLeafPixelData) {
    return { data: cachedLeafPixelData, w: cachedLeafW, h: cachedLeafH };
  }
  const ctx = leafCanvas.getContext('2d');
  if (!ctx) return null;
  const imgData = ctx.getImageData(0, 0, leafCanvas.width, leafCanvas.height);
  cachedLeafPixelRef = leafCanvas;
  cachedLeafPixelData = imgData.data;
  cachedLeafW = leafCanvas.width;
  cachedLeafH = leafCanvas.height;
  return { data: cachedLeafPixelData, w: cachedLeafW, h: cachedLeafH };
}

/**
 * Evaluates a realistic HDR rainforest canopy sky reflection dome for reflected ray R = (rx, ry, rz).
 * Produces crisp natural bright morning sky windows framed by dark foliage silhouettes.
 */
function sampleCanopySkyHDR(
  rx: number,
  ry: number,
  rz: number,
  lx: number,
  ly: number,
  lz: number,
  mode: ImagingMode
): [number, number, number] {
  if (mode === 'sem') {
    const d = clamp(rx * lx + ry * ly + rz * lz, 0, 1);
    const v = 0.14 + Math.pow(d, 5) * 0.85;
    return [v, v * 1.01, v * 1.04];
  }
  if (mode === 'fluorescence') {
    const d = clamp(rx * lx + ry * ly + rz * lz, 0, 1);
    const spec = Math.pow(d, 10) * 0.95;
    return [0.04 + spec * 0.5, 0.18 + spec * 0.92, 0.28 + spec * 1.0];
  }

  const sunDot = clamp(rx * lx + ry * ly + rz * lz, 0, 1);
  // Crisp high-contrast organic canopy branch gaps opening to bright morning sky
  const canopyNoise = fbm2D(rx * 2.6 + 4.1, ry * 2.6 - 2.3, 811);
  const skyOpening = smoothstep(0.44, 0.64, canopyNoise);

  const sunCore = Math.pow(sunDot, 28) * 2.4;
  const sunHalo = Math.pow(sunDot, 4.5) * 0.85;
  const zenith = clamp(rz, 0, 1);

  const canopyR = lerp(0.03, 0.14, zenith);
  const canopyG = lerp(0.11, 0.34, zenith);
  const canopyB = lerp(0.06, 0.18, zenith);

  const skyR = 0.72 + sunHalo * 0.45 + sunCore;
  const skyG = 0.88 + sunHalo * 0.42 + sunCore;
  const skyB = 0.96 + sunHalo * 0.35 + sunCore * 0.95;

  const r = lerp(canopyR, skyR, skyOpening * 0.78) + sunCore * 0.75;
  const g = lerp(canopyG, skyG, skyOpening * 0.78) + sunCore * 0.78;
  const b = lerp(canopyB, skyB, skyOpening * 0.78) + sunCore * 0.72;
  return [r, g, b];
}

/**
 * Generates (and caches per 4° lightAngle bucket) a razor-sharp 3D Snell-raytraced
 * crystal water droplet refracting the ACTUAL real leaf pixels underneath it!
 */
export function getRaytracedDewdropSprite(
  drop: DewdropAnchor,
  leafCanvas: HTMLCanvasElement,
  mode: ImagingMode,
  lightAngleDeg: number
): HTMLCanvasElement | null {
  const angleBucket = Math.round(lightAngleDeg / 4) * 4;
  const cacheKey = `${drop.id}:${mode}`;
  const existing = dropSpriteCache.get(cacheKey);
  if (
    existing &&
    existing.angleBucket === angleBucket &&
    existing.leafCanvasRef === leafCanvas
  ) {
    return existing.canvas;
  }

  const leafBuf = getLeafPixelBuffer(leafCanvas);
  if (!leafBuf) return null;

  const size = drop.radius >= 3.5 ? 256 : drop.radius >= 2.2 ? 192 : 128;
  const canvas = existing?.canvas ?? document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const outImg = ctx.createImageData(size, size);
  const out = outImg.data;

  // Dewdrop center in leaf-local (u, v) mm & normalized leaf texture coordinates
  const dropLeaf = worldToLeafLocal(drop.x, drop.y);
  const baseU = (dropLeaf.u - LEAF_SPRITE_U_MIN) / LEAF_SPRITE_W_MM;
  const baseV = (dropLeaf.v + LEAF_SPRITE_H_MM * 0.5) / LEAF_SPRITE_H_MM;

  // Directional morning sun vector in droplet screen frame
  const lightRad = (angleBucket * Math.PI) / 180;
  const lx = Math.sin(lightRad) * 0.72;
  const ly = -Math.cos(lightRad) * 0.62;
  const lz = Math.sqrt(Math.max(0.05, 1 - lx * lx - ly * ly));

  // Refractive index of water (n = 1.333) + subtle real chromatic dispersion
  const etaR = 1 / 1.328;
  const etaG = 1 / 1.333;
  const etaB = 1 / 1.341;

  const half = size * 0.5;
  const maxR = half - 2.5;

  for (let py = 0; py < size; py++) {
    const dy = (py + 0.5 - half) / maxR;
    for (let px = 0; px < size; px++) {
      const dx = (px + 0.5 - half) / maxR;
      const rSq = dx * dx + dy * dy;
      if (rSq > 1.06) continue;

      const rRaw = Math.sqrt(rSq);
      // Subtle organic natural surface-tension radial wobble (~1.2% non-circularity)
      const theta = Math.atan2(dy, dx);
      const organicR =
        1.0 +
        0.012 * Math.sin(theta * 2 + drop.seed) +
        0.007 * Math.cos(theta * 3 - drop.seed * 0.7);
      const r = rRaw / organicR;
      if (r > 1.02) continue;

      const alpha = clamp(1 - smoothstep(0.975, 1.015, r), 0, 1);
      if (alpha <= 0.002) continue;

      const rr = Math.min(0.998, r);
      // 3D Oblate Hemisphere Normal
      const nx = (dx / organicR) * 0.94;
      const ny = (dy / organicR) * 0.94;
      const nz = Math.sqrt(Math.max(0.008, 1 - nx * nx - ny * ny));

      // 3D Snell Refraction onto the real leaf plane underneath the droplet
      const domeHeight = 1.38 * nz;
      const sampleRefracted = (eta: number): [number, number, number] => {
        const k = 1 - eta * eta * (1 - nz * nz);
        const cosT = Math.sqrt(Math.max(0.02, k));
        const factor = eta * nz - cosT;
        const tx = factor * nx;
        const ty = factor * ny;
        const tz = -eta + factor * nz;
        const tHit = domeHeight / Math.max(0.18, -tz);
        const hitDx = dx + tx * tHit * 2.15;
        const hitDy = dy + ty * tHit * 2.15;
        // Rotate screen-space offset into leaf-local (du, dv) so refracted veins match exact orientation!
        const wx = hitDx * drop.radius * 1.45;
        const wy = hitDy * drop.radius * 1.45;
        const du = wx * LEAF_COS + wy * LEAF_SIN;
        const dv = -wx * LEAF_SIN + wy * LEAF_COS;
        return sampleLeafBilinear(
          leafBuf.data,
          leafBuf.w,
          leafBuf.h,
          baseU + du / LEAF_SPRITE_W_MM,
          baseV + dv / LEAF_SPRITE_H_MM
        );
      };

      const [refR] = sampleRefracted(etaR);
      const [, refG] = sampleRefracted(etaG);
      const [, , refB] = sampleRefracted(etaB);

      let trR = Math.pow(clamp(refR, 0, 1), 0.94) * 1.08;
      let trG = Math.pow(clamp(refG, 0, 1), 0.92) * 1.12;
      let trB = Math.pow(clamp(refB, 0, 1), 0.94) * 1.06;

      // Internal refracted sunlight caustic crescent on the rim opposite the light
      const nDotL = nx * lx + ny * ly + nz * lz;
      const oppDot = clamp(-nx * lx - ny * ly, 0, 1);
      const rimBand = smoothstep(0.42, 0.92, rr) * (1 - smoothstep(0.93, 1.0, rr));
      const internalCaustic = Math.pow(oppDot, 1.65) * rimBand;

      // Dark Total-Internal-Reflection (TIR) glass rim on sunward outer meniscus
      const sunRim = clamp(nx * lx + ny * ly, 0, 1);
      const tirDarken = smoothstep(0.68, 0.98, rr) * (0.52 + 0.42 * sunRim);

      if (mode === 'brightfield') {
        trR = trR * (1 - tirDarken) + internalCaustic * 0.72;
        trG = trG * (1 - tirDarken * 0.92) + internalCaustic * 0.98;
        trB = trB * (1 - tirDarken * 0.95) + internalCaustic * 0.56;
      } else if (mode === 'fluorescence') {
        trR = trR * (1 - tirDarken * 0.7) + internalCaustic * 0.16;
        trG = trG * (1 - tirDarken * 0.6) + internalCaustic * 0.85;
        trB = trB * (1 - tirDarken * 0.5) + internalCaustic * 1.05;
      } else {
        const frostGrain = (fbm2D(dx * 16 + drop.seed, dy * 16 - drop.seed, 919) - 0.5) * 0.14;
        const rimBackscatter = Math.pow(1 - nz, 2.8) * 1.12;
        const semDome = clamp(
          0.12 + clamp(nDotL, 0, 1) * 0.36 + refG * 0.24 + rimBackscatter + frostGrain,
          0,
          1.25
        );
        trR = semDome * 0.95;
        trG = semDome * 0.98;
        trB = semDome * 1.03;
      }

      // Schlick Fresnel reflection of HDR rainforest canopy & sky dome
      const fresnel = 0.032 + 0.968 * Math.pow(1 - nz, 4.2);
      const rx = 2 * nz * nx;
      const ry = 2 * nz * ny;
      const rz = 2 * nz * nz - 1;
      const [skyR, skyG, skyB] = sampleCanopySkyHDR(rx, ry, rz, lx, ly, lz, mode);

      // Sharp primary sky-window catchlight + tiny offset crisp pinpoint reflection
      const hx = lx;
      const hy = ly;
      const hz = lz + 1;
      const hLen = Math.hypot(hx, hy, hz);
      const nDotH = clamp((nx * hx + ny * hy + nz * hz) / hLen, 0, 1);
      const crispWindow = smoothstep(0.955, 0.985, nDotH) * 1.25 + Math.pow(nDotH, 90) * 0.85;
      const pinDot = clamp(
        (nx * (lx * 0.65 + 0.28) + ny * (ly * 0.65 + 0.22) + nz * (lz + 1)) /
          Math.hypot(lx * 0.65 + 0.28, ly * 0.65 + 0.22, lz + 1),
        0,
        1
      );
      const pinGlint = smoothstep(0.992, 0.998, pinDot) * 0.95;

      let finR = lerp(trR, skyR, fresnel * (mode === 'sem' ? 0.35 : 0.72)) + crispWindow + pinGlint;
      let finG = lerp(trG, skyG, fresnel * (mode === 'sem' ? 0.35 : 0.72)) + crispWindow + pinGlint;
      let finB = lerp(trB, skyB, fresnel * (mode === 'sem' ? 0.35 : 0.72)) + crispWindow * 1.04 + pinGlint;

      const meniscusRim = smoothstep(0.91, 0.985, rr);
      if (mode === 'brightfield') {
        finR = lerp(finR, finR * 0.42 + 0.02, meniscusRim * 0.65);
        finG = lerp(finG, finG * 0.48 + 0.04, meniscusRim * 0.65);
        finB = lerp(finB, finB * 0.46 + 0.03, meniscusRim * 0.65);
      }

      // Soft filmic tone-map shoulder
      const tone = (v: number) => v / (1 + v * 0.22);

      const o = (py * size + px) * 4;
      out[o] = clamp(Math.round(tone(finR) * 255), 0, 255);
      out[o + 1] = clamp(Math.round(tone(finG) * 255), 0, 255);
      out[o + 2] = clamp(Math.round(tone(finB) * 255), 0, 255);
      out[o + 3] = clamp(Math.round(alpha * 255), 0, 255);
    }
  }

  ctx.putImageData(outImg, 0, 0);
  dropSpriteCache.set(cacheKey, {
    canvas,
    angleBucket,
    leafCanvasRef: leafCanvas,
  });
  return canvas;
}
