import {
  LEAF_LEN,
  LEAF_U_MAX,
  LEAF_U_MIN,
  leafHalfWidth,
  leafMidribV,
} from './world';
import { clamp, fbm2D, hash2D, lerp, smoothstep, valueNoise2D } from './math';
import type { ImagingMode } from './types';

// ============================================================
// PROCEDURAL PBR / NORMAL-MAPPED OFFSCREEN TEXTURE SYNTHESIZER
// 100% mathematical, zero external images — delivers genuine
// macro-photography & cinema-grade organic surface materiality!
// ============================================================

export interface LeafSpriteBounds {
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
  widthPx: number;
  heightPx: number;
  canvas: HTMLCanvasElement;
}

const LEAF_TEX_U_MIN = LEAF_U_MIN - 14; // includes curved petiole
const LEAF_TEX_U_MAX = LEAF_U_MAX + 3;
const LEAF_TEX_V_MIN = -28;
const LEAF_TEX_V_MAX = 28;
const LEAF_TEX_W = 860;
const LEAF_TEX_H = 440;

const leafTextureCache: Partial<Record<ImagingMode, LeafSpriteBounds>> = {};

interface VeinSeg {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  r0: number;
  r1: number;
  order: number; // 0 = midrib, 1 = secondary, 2 = tertiary
}

/** Minimum distance & parametric t from point (px, py) to segment (x0,y0)-(x1,y1) */
function distToSeg(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { dist: number; t: number } {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return { dist: Math.hypot(px - x0, py - y0), t: 0 };
  const t = clamp(((px - x0) * dx + (py - y0) * dy) / lenSq, 0, 1);
  const cx = x0 + dx * t;
  const cy = y0 + dy * t;
  return { dist: Math.hypot(px - cx, py - cy), t };
}

/** Build deterministic organic 1st + 2nd + 3rd order leaf venation skeleton in leaf-local (u, v) mm */
function buildLeafVeinSkeleton(): VeinSeg[] {
  const segs: VeinSeg[] = [];

  // 0) Curved petiole + primary midrib
  const midSteps = 34;
  for (let i = 0; i < midSteps; i++) {
    const t0 = i / midSteps;
    const t1 = (i + 1) / midSteps;
    const u0 = LEAF_U_MIN + t0 * LEAF_LEN;
    const u1 = LEAF_U_MIN + t1 * LEAF_LEN;
    segs.push({
      x0: u0,
      y0: leafMidribV(u0),
      x1: u1,
      y1: leafMidribV(u1),
      r0: 1.45 * Math.pow(1 - t0, 1.05) + 0.14,
      r1: 1.45 * Math.pow(1 - t1, 1.05) + 0.14,
      order: 0,
    });
  }

  // Petiole stem segments
  const stemSteps = 8;
  const baseV = leafMidribV(LEAF_U_MIN);
  for (let i = 0; i < stemSteps; i++) {
    const f0 = i / stemSteps;
    const f1 = (i + 1) / stemSteps;
    const u0 = LEAF_U_MIN - f0 * 12.5;
    const u1 = LEAF_U_MIN - f1 * 12.5;
    const v0 = baseV + f0 * f0 * 4.4;
    const v1 = baseV + f1 * f1 * 4.4;
    segs.push({
      x0: u0,
      y0: v0,
      x1: u1,
      y1: v1,
      r0: lerp(1.5, 2.0, f0),
      r1: lerp(1.5, 2.0, f1),
      order: 0,
    });
  }

  // 1) 11 Pairs of gracefully curving secondary lateral veins (brochidodromous arching toward apex)
  const pairs = 11;
  for (let p = 0; p < pairs; p++) {
    const tp = 0.06 + (p / (pairs - 1)) * 0.81;
    const baseU = LEAF_U_MIN + tp * LEAF_LEN;

    for (const side of [-1, 1] as const) {
      const startU = baseU + (side === 1 ? 1.8 : 0);
      if (startU > LEAF_U_MAX - 3.5) continue;
      const startV = leafMidribV(startU);

      // Sample curving arc along 6 segments
      const arcSteps = 6;
      const reachU = lerp(18.5, 6.2, tp);
      let prevU = startU;
      let prevV = startV;
      const baseR = lerp(0.58, 0.2, tp);

      for (let s = 1; s <= arcSteps; s++) {
        const f = s / arcSteps;
        const curU = Math.min(LEAF_U_MAX - 1.2, startU + reachU * Math.pow(f, 0.92));
        const hw = leafHalfWidth(curU);
        const curV = leafMidribV(curU) + side * hw * Math.pow(f, 0.78) * 0.94;
        segs.push({
          x0: prevU,
          y0: prevV,
          x1: curU,
          y1: curV,
          r0: baseR * (1 - (s - 1) / arcSteps * 0.75),
          r1: baseR * (1 - f * 0.78),
          order: 1,
        });

        // 2) Fine branching tertiary cross-veins sprouting organically from secondary veins
        if (s >= 2 && s <= 5 && hw > 6) {
          const branchSide = s % 2 === 0 ? 1 : -1;
          const bU = Math.min(LEAF_U_MAX - 1.5, curU + (branchSide > 0 ? 3.8 : 2.1));
          const bHw = leafHalfWidth(bU);
          const bV = clamp(
            curV + side * (branchSide > 0 ? 3.1 : -2.6),
            leafMidribV(bU) - bHw * 0.92,
            leafMidribV(bU) + bHw * 0.92
          );
          segs.push({
            x0: curU,
            y0: curV,
            x1: bU,
            y1: bV,
            r0: baseR * 0.36,
            r1: baseR * 0.12,
            order: 2,
          });
        }

        prevU = curU;
        prevV = curV;
      }
    }
  }

  return segs;
}

let cachedLeafHeightAndMasks: {
  alphaMask: Float32Array;
  veinMask: Float32Array;
  heightMap: Float32Array;
  edgeDist: Float32Array;
  pigmentVar: Float32Array;
} | null = null;

function ensureLeafFieldMaps() {
  if (cachedLeafHeightAndMasks) return cachedLeafHeightAndMasks;

  const w = LEAF_TEX_W;
  const h = LEAF_TEX_H;
  const len = w * h;
  const alphaMask = new Float32Array(len);
  const veinMask = new Float32Array(len);
  const heightMap = new Float32Array(len);
  const edgeDist = new Float32Array(len);
  const pigmentVar = new Float32Array(len);

  const segs = buildLeafVeinSkeleton();
  // Precompute segment AABBs for rapid spatial skip per pixel
  const segBoxes = segs.map((s) => {
    const pad = Math.max(s.r0, s.r1) + 2.2;
    return {
      minX: Math.min(s.x0, s.x1) - pad,
      maxX: Math.max(s.x0, s.x1) + pad,
      minY: Math.min(s.y0, s.y1) - pad,
      maxY: Math.max(s.y0, s.y1) + pad,
      seg: s,
    };
  });

  const uSpan = LEAF_TEX_U_MAX - LEAF_TEX_U_MIN;
  const vSpan = LEAF_TEX_V_MAX - LEAF_TEX_V_MIN;

  for (let py = 0; py < h; py++) {
    const v = LEAF_TEX_V_MIN + (py / (h - 1)) * vSpan;
    for (let px = 0; px < w; px++) {
      const idx = py * w + px;
      const u = LEAF_TEX_U_MIN + (px / (w - 1)) * uSpan;

      // Leaf blade SDF
      const midV = leafMidribV(clamp(u, LEAF_U_MIN, LEAF_U_MAX));
      const hw = leafHalfWidth(u);
      // Micro organic margin irregularity (real leaves aren't mathematically sterile)
      const edgeNoise = (valueNoise2D(u * 0.45, v * 0.45, 19) - 0.5) * 0.55;
      const bladeSdf =
        u >= LEAF_U_MIN && u <= LEAF_U_MAX
          ? Math.abs(v - midV) - (hw + edgeNoise)
          : 999;

      // Petiole SDF
      let stemSdf = 999;
      if (u <= LEAF_U_MIN + 2.5 && u >= LEAF_U_MIN - 13) {
        const f = clamp((LEAF_U_MIN - u) / 12.5, 0, 1);
        const sv = leafMidribV(LEAF_U_MIN) + f * f * 4.4;
        const sr = lerp(1.45, 1.95, f);
        stemSdf = Math.abs(v - sv) - sr;
      }

      const sdf = Math.min(bladeSdf, stemSdf);
      if (sdf > 0.65) {
        alphaMask[idx] = 0;
        continue;
      }

      alphaMask[idx] = clamp(1 - smoothstep(-0.32, 0.32, sdf), 0, 1);
      edgeDist[idx] = Math.max(0, -sdf);

      // Compute exact venation field (embossed veins + sunken/raised interveinal bullate pillows!)
      let maxVein = 0;
      let pillowDip = 0;

      for (let k = 0; k < segBoxes.length; k++) {
        const b = segBoxes[k];
        if (u < b.minX || u > b.maxX || v < b.minY || v > b.maxY) continue;
        const s = b.seg;
        const { dist, t } = distToSeg(u, v, s.x0, s.y0, s.x1, s.y1);
        const r = lerp(s.r0, s.r1, t);
        if (dist < r * 1.45) {
          const core = 1 - smoothstep(r * 0.25, r * 1.38, dist);
          const weight = s.order === 0 ? 1.0 : s.order === 1 ? 0.78 : 0.42;
          if (core * weight > maxVein) maxVein = core * weight;
        }
        // Subtle bullate channel depression flanking major veins (gives real leaf 3D tactile puffiness!)
        if (s.order <= 1 && dist < r + 2.1) {
          const groove = Math.exp(-Math.pow((dist - r * 1.15) / 1.15, 2));
          pillowDip = Math.max(pillowDip, groove * (s.order === 0 ? 0.48 : 0.34));
        }
      }

      // Fine 4th-order cellular reticulate veinlet texture via dual ridged noise!
      const n1 = Math.abs(fbm2D(u * 0.58, v * 0.58, 71) - 0.5) * 2;
      const n2 = Math.abs(fbm2D(u * 1.35 + 17, v * 1.35 - 9, 137) - 0.5) * 2;
      const microVein = (1 - smoothstep(0.0, 0.14, n1)) * 0.24 + (1 - smoothstep(0.0, 0.12, n2)) * 0.14;

      const totalVein = clamp(Math.max(maxVein, microVein), 0, 1);
      veinMask[idx] = totalVein;

      // Global organic 3D arch across the leaf blade (curved gently along midrib + convex lamina pillows!)
      const crossFrac = hw > 0.5 ? clamp((v - midV) / hw, -1, 1) : 0;
      const bladeArch = Math.cos(crossFrac * Math.PI * 0.48) * 1.15 - Math.abs(crossFrac) * 0.25;
      const microRough = (fbm2D(u * 2.4, v * 2.4, 211) - 0.5) * 0.22;

      // Real tropical leaves have gently raised convex pillows between depressed vein grooves,
      // while the thick midrib itself protrudes cleanly!
      const hVal =
        bladeArch +
        (maxVein > 0.55 ? maxVein * 0.48 : -pillowDip * 0.65 - microVein * 0.14) +
        microRough;
      heightMap[idx] = hVal;

      // Organic chlorophyll density mottling (natural blotchy botanical variation!)
      pigmentVar[idx] = fbm2D(u * 0.14, v * 0.14, 331) * 0.65 + fbm2D(u * 0.62, v * 0.62, 419) * 0.35;
    }
  }

  cachedLeafHeightAndMasks = { alphaMask, veinMask, heightMap, edgeDist, pigmentVar };
  return cachedLeafHeightAndMasks;
}

/**
 * Generates (and caches) a photorealistic PBR normal-mapped tropical leaf sprite
 * with subsurface scattering, 4-order venation, waxy cuticle micro-specularity, and botanical mottling!
 */
export function getPhotorealisticLeafSprite(mode: ImagingMode): LeafSpriteBounds {
  const existing = leafTextureCache[mode];
  if (existing) return existing;

  const maps = ensureLeafFieldMaps();
  const w = LEAF_TEX_W;
  const h = LEAF_TEX_H;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const data = img.data;

  // Cinematic key light from upper-left + cool sky fill + warm subsurface backlight
  const lx = -0.52;
  const ly = -0.62;
  const lz = 0.588;
  // Half-vector for Blinn-Phong waxy cuticle specular highlight
  const hx = lx * 0.5;
  const hy = ly * 0.5;
  const hz = (lz + 1) * 0.5;
  const hLen = Math.hypot(hx, hy, hz);
  const nhx = hx / hLen;
  const nhy = hy / hLen;
  const nhz = hz / hLen;

  for (let py = 0; py < h; py++) {
    const py0 = Math.max(0, py - 1);
    const py1 = Math.min(h - 1, py + 1);
    for (let px = 0; px < w; px++) {
      const idx = py * w + px;
      const a = maps.alphaMask[idx];
      if (a <= 0.002) continue;

      const px0 = Math.max(0, px - 1);
      const px1 = Math.min(w - 1, px + 1);

      // Finite-difference surface normal from our procedural bullate leaf heightfield!
      const dhdx = (maps.heightMap[py * w + px1] - maps.heightMap[py * w + px0]) * 3.8;
      const dhdy = (maps.heightMap[py1 * w + px] - maps.heightMap[py0 * w + px]) * 3.8;
      const nLen = Math.hypot(dhdx, dhdy, 1);
      const nx = -dhdx / nLen;
      const ny = -dhdy / nLen;
      const nz = 1 / nLen;

      const ndotl = clamp(nx * lx + ny * ly + nz * lz, 0, 1);
      const ndoth = clamp(nx * nhx + ny * nhy + nz * nhz, 0, 1);
      const spec = Math.pow(ndoth, 34) * 0.55 + Math.pow(ndoth, 9) * 0.14;
      const rim = Math.pow(1 - clamp(nz, 0, 1), 2.1);

      const vein = maps.veinMask[idx];
      const pig = maps.pigmentVar[idx];
      const edge = maps.edgeDist[idx];
      const thinMargin = 1 - smoothstep(0, 7.5, edge);
      // Fine micro-grain cuticle roughness
      const microGrain = (hash2D(px, py, 907) - 0.5) * 0.045;

      let r = 0;
      let g = 0;
      let b = 0;

      if (mode === 'brightfield') {
        // Authentic BBC Earth botanical colors: deep viridian-olive chlorophyll + golden-lime translucent veins!
        const baseR = lerp(14, 34, pig) + vein * 62 + thinMargin * 16;
        const baseG = lerp(48, 86, pig) + vein * 72 + thinMargin * 24;
        const baseB = lerp(22, 36, pig) + vein * 14 - thinMargin * 4;

        // Diffuse + wrap lighting + glowing warm-emerald Subsurface Scattering (SSS) through thin lamina!
        const wrapDiffuse = clamp(ndotl * 0.78 + 0.24, 0, 1);
        const sss = (1 - vein * 0.65) * (0.22 + thinMargin * 0.32 + Math.pow(ndotl, 1.4) * 0.35);

        r = baseR * wrapDiffuse + sss * 46 + spec * 175 + microGrain * 255;
        g = baseG * wrapDiffuse + sss * 74 + spec * 195 + microGrain * 255;
        b = baseB * wrapDiffuse + sss * 16 + spec * 155 + microGrain * 255;

        // Subtle dark botanical margin edge bevel
        const edgeShade = smoothstep(0, 1.6, edge);
        r *= lerp(0.68, 1.0, edgeShade);
        g *= lerp(0.76, 1.0, edgeShade);
        b *= lerp(0.7, 1.0, edgeShade);
      } else if (mode === 'fluorescence') {
        // Confocal autofluorescence: deep rich crimson-magenta chlorophyll parenchyma + electric cyan vascular xylem veins!
        const chloro = (1 - vein * 0.85) * (0.35 + pig * 0.65) * (0.45 + ndotl * 0.55);
        const vasc = Math.pow(vein, 0.72) * (0.55 + ndotl * 0.45) + (1 - smoothstep(0, 1.8, edge)) * 0.65;
        r = chloro * 220 + vasc * 28 + spec * 40;
        g = chloro * 20 + vasc * 215 + spec * 90;
        b = chloro * 92 + vasc * 255 + spec * 110;
      } else {
        // Field-Emission Scanning Electron Microscope (FE-SEM):
        // Electron-beam backscatter intensifies dramatically on steep slopes & fine vein edges (rim effect)!
        const edgeBackscatter = Math.pow(1 - smoothstep(0, 2.2, edge), 1.4) * 145;
        const slopeBright = rim * 165 + Math.abs(dhdx) * 32 + Math.abs(dhdy) * 32;
        const baseVal =
          28 +
          ndotl * 64 +
          vein * 76 +
          slopeBright +
          edgeBackscatter +
          spec * 95 +
          (pig - 0.5) * 26 +
          microGrain * 48;
        r = baseVal * 0.96;
        g = baseVal * 0.99;
        b = baseVal * 1.04;
      }

      const o = idx * 4;
      data[o] = clamp(Math.round(r), 0, 255);
      data[o + 1] = clamp(Math.round(g), 0, 255);
      data[o + 2] = clamp(Math.round(b), 0, 255);
      data[o + 3] = clamp(Math.round(a * 255), 0, 255);
    }
  }

  ctx.putImageData(img, 0, 0);

  const bounds: LeafSpriteBounds = {
    uMin: LEAF_TEX_U_MIN,
    uMax: LEAF_TEX_U_MAX,
    vMin: LEAF_TEX_V_MIN,
    vMax: LEAF_TEX_V_MAX,
    widthPx: w,
    heightPx: h,
    canvas,
  };
  leafTextureCache[mode] = bounds;
  return bounds;
}

// ============================================================
// PROCEDURAL PHOTOREALISTIC MORPHO BUTTERFLY MICRO-SCALE GRAIN
// & FEATHERED VELVET MARGIN GENERATOR
// ============================================================
let cachedWingScaleGrain: HTMLCanvasElement | null = null;

/** Seamless microscopic iridescent wing-scale grain pattern for photorealistic macro satin texture */
export function getWingSatinGrainCanvas(): HTMLCanvasElement {
  if (cachedWingScaleGrain) return cachedWingScaleGrain;
  const size = 160;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / 3);
    const rowStagger = (row & 1) === 0 ? 0 : 2;
    for (let x = 0; x < size; x++) {
      // Micro shingle periodicity at 4×3 px giving authentic shimmering silk/scale grain
      const sx = (x + rowStagger) % 4;
      const sy = y % 3;
      const cellX = Math.floor((x + rowStagger) / 4);
      const scaleSparkle = hash2D(cellX, row, 521);
      const ridge = sx === 1 || sx === 2 ? 1.0 : 0.42;
      const overlapShadow = sy === 0 ? 0.52 : 1.0;
      const val = clamp(ridge * overlapShadow * (0.58 + scaleSparkle * 0.72) * 255, 0, 255);
      const o = (y * size + x) * 4;
      d[o] = val;
      d[o + 1] = val;
      d[o + 2] = Math.min(255, val + 12);
      d[o + 3] = 68;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedWingScaleGrain = c;
  return c;
}

// ============================================================
// PROCEDURAL ORGANIC NOISE / CYTOPLASM MICRO-TEXTURE TILE
// Eliminates flat solid-color fills inside biological cells & optics!
// ============================================================
let cachedBioGrainCanvas: HTMLCanvasElement | null = null;

export function getBioMicroGrainCanvas(): HTMLCanvasElement {
  if (cachedBioGrainCanvas) return cachedBioGrainCanvas;
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Multi-frequency organic cytoplasm & optical noise grain
      const n1 = fbm2D(x * 0.08, y * 0.08, 1301);
      const n2 = valueNoise2D(x * 0.35, y * 0.35, 1327);
      const speckle = hash2D(x, y, 1361);
      const v = clamp((n1 * 0.55 + n2 * 0.3 + speckle * 0.15) * 255, 0, 255);
      const o = (y * size + x) * 4;
      d[o] = v;
      d[o + 1] = v;
      d[o + 2] = v;
      d[o + 3] = 36;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedBioGrainCanvas = canvas;
  return canvas;
}

// ============================================================
// PROCEDURAL 35MM CINEMA FILM GRAIN / OPTICAL SENSOR TEXTURE
// ============================================================
let cachedFilmGrainCanvas: HTMLCanvasElement | null = null;

export function getCinemaFilmGrainCanvas(): HTMLCanvasElement {
  if (cachedFilmGrainCanvas) return cachedFilmGrainCanvas;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Gaussian-like fine film grain centered around 128 for soft-light/overlay compositing
      const g1 = hash2D(x, y, 1601) + hash2D(x, y, 1607) - 1;
      const lum = clamp(128 + g1 * 56, 0, 255);
      const o = (y * size + x) * 4;
      d[o] = lum;
      d[o + 1] = lum;
      d[o + 2] = lum;
      d[o + 3] = 24;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedFilmGrainCanvas = canvas;
  return canvas;
}
