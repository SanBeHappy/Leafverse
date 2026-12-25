import { clamp, lerp } from './math';
import type { ImagingMode } from './types';

export type AssetKey =
  | 'leafWhole'
  | 'leafMacro'
  | 'morphoMacro'
  | 'stomata'
  | 'chloroplasts'
  | 'waxSem'
  | 'wingScales'
  | 'compoundEye'
  | 'tardigrade'
  | 'diatom1'
  | 'diatom3'
  | 'diatom4';

type FluorProfile = 'plant' | 'butterfly' | 'tardigrade' | 'diatom' | 'wax';

const ASSET_MANIFEST: Record<AssetKey, { url: string; profile: FluorProfile; maxProcessDim: number }> = {
  leafWhole: { url: '/assets/l0-leaf-whole.png', profile: 'plant', maxProcessDim: 1200 },
  leafMacro: { url: '/assets/l0-leaf-texture.jpg', profile: 'plant', maxProcessDim: 1280 },
  morphoMacro: { url: '/assets/l0-morpho.png', profile: 'butterfly', maxProcessDim: 1120 },
  stomata: { url: '/assets/l2-leaf-stomata.jpg', profile: 'plant', maxProcessDim: 1120 },
  chloroplasts: { url: '/assets/l3-chloroplasts.jpg', profile: 'plant', maxProcessDim: 960 },
  waxSem: { url: '/assets/l4-wax-clean.jpg', profile: 'wax', maxProcessDim: 1120 },
  wingScales: { url: '/assets/l2-morpho-scales.jpg', profile: 'butterfly', maxProcessDim: 1180 },
  compoundEye: { url: '/assets/l2-compound-eye.jpg', profile: 'butterfly', maxProcessDim: 1120 },
  tardigrade: { url: '/assets/l2-tardigrade.png', profile: 'tardigrade', maxProcessDim: 920 },
  diatom1: { url: '/assets/diatom-1.png', profile: 'diatom', maxProcessDim: 256 },
  diatom3: { url: '/assets/diatom-3.png', profile: 'diatom', maxProcessDim: 256 },
  diatom4: { url: '/assets/diatom-4.png', profile: 'diatom', maxProcessDim: 256 },
};

const rawImages: Partial<Record<AssetKey, HTMLImageElement>> = {};
const processedCache: Partial<Record<`${AssetKey}:${ImagingMode}`, HTMLCanvasElement>> = {};
let preloadingStarted = false;

/** Kick off parallel background preload of all real HD local photo assets */
export function preloadMicroAssets(): void {
  if (preloadingStarted) return;
  preloadingStarted = true;
  (Object.keys(ASSET_MANIFEST) as AssetKey[]).forEach((key) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      rawImages[key] = img;
    };
    img.src = ASSET_MANIFEST[key].url;
  });
}

/** Retrieve the processed offscreen canvas for a given HD asset + optical imaging mode */
export function getHdAsset(key: AssetKey, mode: ImagingMode): HTMLCanvasElement | null {
  if (!preloadingStarted) preloadMicroAssets();
  const cacheKey = `${key}:${mode}` as const;
  const cached = processedCache[cacheKey];
  if (cached) return cached;

  const img = rawImages[key];
  if (!img || !img.complete || img.naturalWidth === 0) return null;

  const meta = ASSET_MANIFEST[key];
  const scale = Math.min(1, meta.maxProcessDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // For compoundEye, trim 8% outer edges where shallow-DoF curved dome corners darken slightly,
  // ensuring 100% seamless uniform hexagonal facets when mirror-tiled at intermediate zoom!
  if (key === 'compoundEye') {
    const padX = Math.round(img.naturalWidth * 0.085);
    const padY = Math.round(img.naturalHeight * 0.085);
    ctx.drawImage(
      img,
      padX,
      padY,
      img.naturalWidth - padX * 2,
      img.naturalHeight - padY * 2,
      0,
      0,
      w,
      h
    );
  } else {
    ctx.drawImage(img, 0, 0, w, h);
  }

  // Fast pass-through for untouched natural-light photographic plates
  if (mode === 'brightfield' && key !== 'wingScales' && key !== 'waxSem' && key !== 'chloroplasts') {
    processedCache[cacheKey] = canvas;
    return canvas;
  }

  const imgData = ctx.getImageData(0, 0, w, h);
  const src = imgData.data;
  const out = new Uint8ClampedArray(src.length);

  // Precompute luminance buffer for Sobel edge-scatter extraction (used in FE-SEM & Fluorescence!)
  const lumBuf = new Float32Array(w * h);
  for (let i = 0, p = 0; i < src.length; i += 4, p++) {
    lumBuf[p] = (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114) / 255;
  }

  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < w - 1 ? x + 1 : w - 1;
      const p = y * w + x;
      const o = p * 4;
      const a = src[o + 3];
      if (a === 0) {
        out[o + 3] = 0;
        continue;
      }

      const r = src[o] / 255;
      const g = src[o + 1] / 255;
      const b = src[o + 2] / 255;
      const lum = lumBuf[p];

      // Local Sobel edge magnitude (drives authentic FE-SEM electron edge backscatter & confocal walls!)
      const gx = lumBuf[y * w + xp] - lumBuf[y * w + xm];
      const gy = lumBuf[yp * w + x] - lumBuf[ym * w + x];
      const edge = Math.min(1, Math.hypot(gx, gy) * 3.4);

      let nr = r;
      let ng = g;
      let nb = b;

      if (mode === 'brightfield') {
        if (key === 'wingScales') {
          // Physically grade real serrated butterfly wing scales into iridescent Morpho sapphire-cyan!
          const hi = Math.pow(clamp(lum, 0, 1), 1.15);
          const ridge = clamp(edge * 0.55 + Math.pow(hi, 2.2) * 0.75, 0, 1);
          nr = hi * 0.12 + ridge * 0.42;
          ng = hi * 0.56 + ridge * 0.52;
          nb = Math.pow(hi, 0.72) * 0.98 + ridge * 0.28;
        } else if (key === 'waxSem') {
          // Subtle living botanical emerald-jade tint over real FE-SEM lotus nanopapillae
          const l = Math.pow(lum, 1.05);
          nr = l * 0.62;
          ng = l * 0.88 + 0.03;
          nb = l * 0.7;
        } else if (key === 'chloroplasts') {
          // Rich darkfield cinema color grade on real Plagiomnium optical micrograph
          // Turns bright sterile blue-white background lumen into deep luminous emerald optical water!
          const greenDom = clamp((g - Math.max(r, b) * 0.78) * 2.4, 0, 1);
          const isVacuole = clamp((b - g * 0.85) * 2.6, 0, 1);
          nr = r * (1 - isVacuole * 0.72) * 0.88 + greenDom * 0.04;
          ng = g * (1 - isVacuole * 0.58) * 1.04 + edge * 0.16;
          nb = b * (1 - isVacuole * 0.72) * 0.68 + edge * 0.08;
        }
      } else if (mode === 'sem') {
        // Authentic Field-Emission SEM:
        // Deep vacuum contrast + steep secondary-electron edge brightening + cool silver platinum tone
        const contrastLum = clamp((lum - 0.12) * 1.18, 0, 1);
        const semVal = clamp(Math.pow(contrastLum, 1.12) * 0.74 + edge * 0.68, 0, 1);
        nr = semVal * 0.95;
        ng = semVal * 0.98;
        nb = semVal * 1.04;
      } else {
        // Authentic Zeiss Confocal Fluorescence Microscopy (per-profile biological fluorophores!)
        if (meta.profile === 'plant') {
          // Chlorophyll green -> intense glowing magenta/crimson autofluorescence!
          // Bright cell walls & vascular edges -> glowing electric Calcofluor-White cyan!
          const greenness = clamp((g - (r + b) * 0.48) * 2.6, 0, 1);
          const isDarkBg = clamp((lum - 0.08) * 1.4, 0, 1);
          const chloro = Math.pow(greenness, 0.88) * (0.35 + lum * 0.85);
          const wall = Math.pow(edge, 0.85) * 1.25 + clamp((lum - 0.68) * 2.2, 0, 1) * (1 - greenness);
          nr = clamp(chloro * 1.18 + wall * 0.12, 0, 1) * isDarkBg;
          ng = clamp(chloro * 0.14 + wall * 0.88, 0, 1) * isDarkBg;
          nb = clamp(chloro * 0.48 + wall * 1.15, 0, 1) * isDarkBg;
        } else if (meta.profile === 'butterfly') {
          // Chitin fluorescence: deep obsidian void + blazing electric violet-cyan structural glow!
          const intensity = Math.pow(clamp((lum - 0.1) * 1.25, 0, 1), 1.05);
          const chitinRim = clamp(edge * 1.1 + intensity * 0.75, 0, 1);
          nr = clamp(intensity * 0.42 + edge * 0.35, 0, 1);
          ng = clamp(chitinRim * 0.82, 0, 1);
          nb = clamp(chitinRim * 1.18, 0, 1);
        } else if (meta.profile === 'tardigrade') {
          // Bioluminescent GFP fluorescent emerald green tardigrade!
          const tGlow = clamp(Math.pow(lum, 0.85) * 0.95 + edge * 0.75, 0, 1);
          nr = clamp(tGlow * 0.18, 0, 1);
          ng = clamp(tGlow * 1.15, 0, 1);
          nb = clamp(tGlow * 0.56 + edge * 0.3, 0, 1);
        } else if (meta.profile === 'diatom') {
          // Electric aqua-gold silica frustule fluorescence!
          const dGlow = clamp(edge * 1.2 + Math.pow(lum, 0.9) * 0.85, 0, 1);
          nr = clamp(dGlow * 0.25, 0, 1);
          ng = clamp(dGlow * 0.96, 0, 1);
          nb = clamp(dGlow * 1.12, 0, 1);
        } else {
          // Wax nanopapillae -> icy electric cyan-blue rim fluorescence
          const wGlow = clamp(Math.pow(lum, 1.1) * 0.8 + edge * 0.75, 0, 1);
          nr = clamp(wGlow * 0.18, 0, 1);
          ng = clamp(wGlow * 0.86, 0, 1);
          nb = clamp(wGlow * 1.15, 0, 1);
        }
      }

      out[o] = clamp(Math.round(nr * 255), 0, 255);
      out[o + 1] = clamp(Math.round(ng * 255), 0, 255);
      out[o + 2] = clamp(Math.round(nb * 255), 0, 255);
      out[o + 3] = a;
    }
  }

  imgData.data.set(out);
  ctx.putImageData(imgData, 0, 0);
  processedCache[cacheKey] = canvas;
  return canvas;
}

/**
 * Renders a high-definition real photograph seamlessly across infinite 2D space
 * using 64-bit double-precision local modulo tiling + checkerboard edge-mirroring
 * so there are NEVER tile seams or high-zoom float32 jitter!
 */
export function drawSeamlessPhotoLayer(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  width: number,
  height: number,
  camLocalU: number,
  camLocalV: number,
  pxPerMm: number,
  tileWidthMm: number,
  worldRotationRad: number,
  alpha: number,
  brightness01: number,
  filterExtra = ''
): void {
  if (alpha <= 0.005) return;
  const aspect = img.height / img.width;
  const tileHeightMm = tileWidthMm * aspect;
  const tileWpx = tileWidthMm * pxPerMm;
  const tileHpx = tileHeightMm * pxPerMm;
  if (tileWpx < 16) return;

  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const viewRadMm = Math.hypot(halfW, halfH) / pxPerMm;

  // Offset by +0.5 so tile (0,0) centers cleanly on the anchor coordinate (0,0)!
  const shiftedU = camLocalU + tileWidthMm * 0.5;
  const shiftedV = camLocalV + tileHeightMm * 0.5;
  const i0 = Math.floor(shiftedU / tileWidthMm);
  const j0 = Math.floor(shiftedV / tileHeightMm);
  const fracU = shiftedU - i0 * tileWidthMm;
  const fracV = shiftedV - j0 * tileHeightMm;

  const colRange = Math.min(10, Math.ceil(viewRadMm / tileWidthMm) + 1);
  const rowRange = Math.min(10, Math.ceil(viewRadMm / tileHeightMm) + 1);

  ctx.save();
  ctx.translate(halfW, halfH);
  ctx.rotate(worldRotationRad);
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const exp = lerp(0.58, 1.18, brightness01);
  const filterStr = `${Math.abs(exp - 1) > 0.03 ? `brightness(${exp.toFixed(2)}) ` : ''}${filterExtra}`.trim();
  if (filterStr) ctx.filter = filterStr;

  for (let dj = -rowRange; dj <= rowRange; dj++) {
    const gy = j0 + dj;
    const flipY = (gy & 1) !== 0;
    const drawY = (dj * tileHeightMm - fracV) * pxPerMm;
    for (let di = -colRange; di <= colRange; di++) {
      const gx = i0 + di;
      const flipX = (gx & 1) !== 0;
      const drawX = (di * tileWidthMm - fracU) * pxPerMm;

      ctx.save();
      // Slight +1.5px overlap prevents hairline anti-alias cracks between mirrored tiles
      ctx.translate(drawX + (flipX ? tileWpx : 0), drawY + (flipY ? tileHpx : 0));
      ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
      ctx.drawImage(img, -0.75, -0.75, tileWpx + 1.5, tileHpx + 1.5);
      ctx.restore();
    }
  }

  ctx.filter = 'none';
  ctx.restore();
}

/**
 * Draws an image (within an already translated & rotated canvas context) cropped strictly
 * to the visible viewport bounds. Prevents Chromium/Skia from silently dropping massive
 * (>16384px) filtered `ctx.drawImage` calls at high microscope magnifications (e.g. 50x–200x).
 */
export function drawImageViewportCropped(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource & { width: number; height: number },
  destX: number,
  destY: number,
  destW: number,
  destH: number,
  originSx: number,
  originSy: number,
  rotationRad: number,
  viewW: number,
  viewH: number,
  padPx = 32
): void {
  if (destW <= 0 || destH <= 0 || img.width <= 0 || img.height <= 0) return;

  const cos = Math.cos(-rotationRad);
  const sin = Math.sin(-rotationRad);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const corners: Array<[number, number]> = [
    [-padPx, -padPx],
    [viewW + padPx, -padPx],
    [viewW + padPx, viewH + padPx],
    [-padPx, viewH + padPx],
  ];

  for (const [cx, cy] of corners) {
    const dx = cx - originSx;
    const dy = cy - originSy;
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    if (lx < minX) minX = lx;
    if (lx > maxX) maxX = lx;
    if (ly < minY) minY = ly;
    if (ly > maxY) maxY = ly;
  }

  const visX0 = Math.max(destX, minX);
  const visY0 = Math.max(destY, minY);
  const visX1 = Math.min(destX + destW, maxX);
  const visY1 = Math.min(destY + destH, maxY);
  if (visX1 <= visX0 || visY1 <= visY0) return;

  const sx = ((visX0 - destX) / destW) * img.width;
  const sy = ((visY0 - destY) / destH) * img.height;
  const sw = ((visX1 - visX0) / destW) * img.width;
  const sh = ((visY1 - visY0) / destH) * img.height;

  ctx.drawImage(img, sx, sy, sw, sh, visX0, visY0, visX1 - visX0, visY1 - visY0);
}
