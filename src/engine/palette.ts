import { clamp, hash1D, hash2D, lerp } from './math';
import { getCinemaFilmGrainCanvas } from './textures';
import type { ImagingMode } from './types';

export interface MorphoIridescence {
  hue: number;
  accentHue: number;
  primary: string;
  bright: string;
  deep: string;
  reflectedNm: number;
}

/**
 * Physically inspired angle-dependent Blue Morpho iridescence.
 * lightAngle ∈ [-60, +60] deg shifts structural color from royal cobalt-indigo (-60°)
 * through electric Morpho sapphire (0°) to luminous cyan-turquoise (+60°).
 */
export function computeMorphoColor(
  mode: ImagingMode,
  lightAngleDeg: number,
  lightIntensity01: number
): MorphoIridescence {
  const normAngle = clamp(lightAngleDeg / 60, -1, 1);
  const reflectedNm = Math.round(452 + normAngle * 28);

  if (mode === 'sem') {
    const lum = Math.round(lerp(56, 76, lightIntensity01));
    return {
      hue: 210,
      accentHue: 210,
      primary: `hsl(210, 6%, ${lum}%)`,
      bright: `hsl(210, 8%, ${Math.min(96, lum + 24)}%)`,
      deep: `hsl(215, 8%, 14%)`,
      reflectedNm,
    };
  }

  if (mode === 'fluorescence') {
    const hue = 258 - normAngle * 52;
    const accentHue = hue - 32;
    const lum = Math.round(lerp(40, 62, lightIntensity01));
    return {
      hue,
      accentHue,
      primary: `hsl(${hue}, 94%, ${lum}%)`,
      bright: `hsl(${accentHue}, 100%, ${Math.min(86, lum + 22)}%)`,
      deep: `hsl(${hue + 18}, 84%, 13%)`,
      reflectedNm,
    };
  }

  // Filmic natural-history Morpho sapphire (richer, deeper, less neon than cartoon RGB blue!)
  const hue = 216 - normAngle * 28;
  const accentHue = hue - 18;
  const sat = Math.round(lerp(76, 94, lightIntensity01));
  const lum = Math.round(lerp(32, 50, lightIntensity01));
  return {
    hue,
    accentHue,
    primary: `hsl(${hue}, ${sat}%, ${lum}%)`,
    bright: `hsl(${accentHue}, 98%, ${Math.min(78, lum + 22)}%)`,
    deep: `hsl(${hue + 16}, 86%, ${Math.max(10, lum - 24)}%)`,
    reflectedNm,
  };
}

let cachedSemGrainPattern: CanvasPattern | null = null;
let cachedSemCanvas: HTMLCanvasElement | null = null;
let cachedFilmGrainPattern: CanvasPattern | null = null;

export function getSemGrainCanvas(): HTMLCanvasElement {
  if (cachedSemCanvas) return cachedSemCanvas;
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      const scanMod = y % 2 === 0 ? 1.0 : 0.84;
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const n = hash2D(x, y, 777) * 0.72 + hash2D(x >> 1, y, 313) * 0.28;
        const v = Math.round(clamp(n * 255 * scanMod, 0, 255));
        data[idx] = v;
        data[idx + 1] = v;
        data[idx + 2] = Math.min(255, v + 4);
        data[idx + 3] = 30;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  cachedSemCanvas = canvas;
  return canvas;
}

export function drawModeBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mode: ImagingMode,
  lightIntensity01: number,
  zoomExp: number,
  time: number,
  lightAngleDeg = 12
): void {
  if (mode === 'fluorescence') {
    ctx.fillStyle = '#010306';
    ctx.fillRect(0, 0, width, height);
    const grad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.08,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.76
    );
    grad.addColorStop(0, 'rgba(6, 16, 26, 0.42)');
    grad.addColorStop(1, 'rgba(1, 2, 5, 0.98)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    return;
  }

  if (mode === 'sem') {
    const grad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      20,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.78
    );
    grad.addColorStop(0, '#161a20');
    grad.addColorStop(0.62, '#0c0f14');
    grad.addColorStop(1, '#05070a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    return;
  }

  // Brightfield: Cinematic shallow-DoF Misty Rainforest Studio Backdrop!
  const l = lerp(0.5, 1.12, lightIntensity01);
  const grad = ctx.createRadialGradient(
    width * 0.36,
    height * 0.34,
    20,
    width * 0.5,
    height * 0.52,
    Math.max(width, height) * 0.84
  );
  grad.addColorStop(0, `rgb(${Math.round(18 * l)}, ${Math.round(36 * l)}, ${Math.round(28 * l)})`);
  grad.addColorStop(0.42, `rgb(${Math.round(9 * l)}, ${Math.round(22 * l)}, ${Math.round(18 * l)})`);
  grad.addColorStop(0.8, `rgb(${Math.round(4 * l)}, ${Math.round(11 * l)}, ${Math.round(11 * l)})`);
  grad.addColorStop(1, '#020607');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Shallow-DoF Cinematic Rainforest Optical Bokeh Discs + Morning Canopy Sunbeams (Macro L0-L1)
  if (zoomExp < 1.85) {
    const macroFade = clamp(1 - zoomExp / 1.85, 0, 1);
    const rayRad = (lightAngleDeg * Math.PI) / 180;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // 1) Diagonal Volumetric Tyndall Morning Sunbeams filtering through distant foliage!
    for (let s = 0; s < 4; s++) {
      const sx = width * (0.14 + s * 0.24) + Math.sin(time * 0.12 + s) * 20;
      const beamW = width * (0.09 + (s % 2) * 0.05);
      const endX = sx + Math.sin(rayRad) * height * 0.85;
      const beamGrad = ctx.createLinearGradient(sx, 0, endX, height);
      const a = macroFade * lerp(0.025, 0.09, lightIntensity01);
      beamGrad.addColorStop(0, `rgba(218, 242, 190, ${a})`);
      beamGrad.addColorStop(0.45, `rgba(142, 205, 150, ${a * 0.45})`);
      beamGrad.addColorStop(1, 'rgba(60, 130, 100, 0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(sx - beamW * 0.45, 0);
      ctx.lineTo(sx + beamW * 0.45, 0);
      ctx.lineTo(endX + beamW * 1.15, height);
      ctx.lineTo(endX - beamW * 1.15, height);
      ctx.closePath();
      ctx.fill();
    }

    // 2) Authentic Camera-Lens Circular Bokeh Discs (subtle crisp outer optical ring!)
    for (let i = 0; i < 14; i++) {
      const bx = width * (0.06 + hash1D(i, 42) * 0.88) + Math.sin(time * 0.14 + i) * 14;
      const by = height * (0.08 + hash1D(i, 53) * 0.84) + Math.cos(time * 0.11 + i * 1.3) * 10;
      const br = Math.min(width, height) * (0.035 + hash1D(i, 61) * 0.095);
      const hue = 85 + hash1D(i, 73) * 75; // sunlit gold-lime to misty forest emerald
      const bAlpha = macroFade * lerp(0.04, 0.15, lightIntensity01) * (0.5 + hash1D(i, 89) * 0.5);

      const orb = ctx.createRadialGradient(bx, by, br * 0.55, bx, by, br);
      orb.addColorStop(0, `hsla(${hue}, 48%, 54%, ${bAlpha * 0.55})`);
      orb.addColorStop(0.78, `hsla(${hue}, 52%, 58%, ${bAlpha * 0.72})`);
      orb.addColorStop(0.92, `hsla(${hue - 8}, 60%, 66%, ${bAlpha * 0.95})`);
      orb.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = orb;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3) Slow-Drifting Sunlit Atmospheric Pollen / Forest Dust Motes!
    for (let m = 0; m < 22; m++) {
      const mx = ((hash1D(m, 191) * width + time * (4 + hash1D(m, 193) * 8)) % (width + 40)) - 20;
      const my =
        ((hash1D(m, 197) * height - time * (2 + hash1D(m, 199) * 4) + Math.sin(time * 0.6 + m) * 14) %
          (height + 40) +
          height +
          40) %
          (height + 40) -
        20;
      const mr = 1.2 + hash1D(m, 211) * 2.6;
      const twinkle = 0.45 + 0.55 * Math.sin(time * 1.4 + m * 2.3);
      const mAlpha = macroFade * lerp(0.08, 0.36, lightIntensity01) * twinkle;

      const mg = ctx.createRadialGradient(mx, my, 0, mx, my, mr * 2.4);
      mg.addColorStop(0, `rgba(248, 250, 210, ${mAlpha})`);
      mg.addColorStop(0.45, `rgba(200, 238, 175, ${mAlpha * 0.4})`);
      mg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(mx, my, mr * 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}

/** Cinematic optical post-processing pass (35mm film grain / FE-SEM detector noise + optical vignette) */
export function drawModePostOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mode: ImagingMode,
  time: number
): void {
  if (mode === 'sem') {
    const tile = getSemGrainCanvas();
    if (!cachedSemGrainPattern) {
      cachedSemGrainPattern = ctx.createPattern(tile, 'repeat');
    }
    if (cachedSemGrainPattern) {
      ctx.save();
      const ox = (Math.floor(time * 24) * 37) % 192;
      const oy = (Math.floor(time * 24) * 53) % 192;
      ctx.translate(-ox, -oy);
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = cachedSemGrainPattern;
      ctx.fillRect(ox, oy, width + 192, height + 192);
      ctx.restore();
    }
    const vig = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.3,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.54)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
    return;
  }

  // Subtle 35mm cinema film / optical CMOS grain (breaks up digital smoothness for organic photographic feel!)
  const filmTile = getCinemaFilmGrainCanvas();
  if (!cachedFilmGrainPattern) {
    cachedFilmGrainPattern = ctx.createPattern(filmTile, 'repeat');
  }
  if (cachedFilmGrainPattern) {
    ctx.save();
    const ox = (Math.floor(time * 18) * 67) % 256;
    const oy = (Math.floor(time * 18) * 97) % 256;
    ctx.translate(-ox, -oy);
    ctx.globalCompositeOperation = 'overlay';
    ctx.fillStyle = cachedFilmGrainPattern;
    ctx.fillRect(ox, oy, width + 256, height + 256);
    ctx.restore();
  }

  // Authentic Macro Optical Lens Vignette + subtle cinematic depth framing
  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    Math.min(width, height) * 0.34,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.74
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(0.7, mode === 'fluorescence' ? 'rgba(0, 2, 6, 0.24)' : 'rgba(2, 6, 7, 0.22)');
  vig.addColorStop(1, mode === 'fluorescence' ? 'rgba(0, 0, 0, 0.65)' : 'rgba(1, 5, 6, 0.56)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);
}
