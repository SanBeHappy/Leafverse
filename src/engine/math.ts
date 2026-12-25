/** Clamps v to [min, max] */
export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Linear interpolation */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth Hermite interpolation between edge0 and edge1 */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Band-pass smoothstep: rises [fadeIn..peakIn], holds 1 [peakIn..peakOut], falls [peakOut..fadeOut] */
export function bandWeight(
  x: number,
  fadeIn: number,
  peakIn: number,
  peakOut: number,
  fadeOut: number
): number {
  if (x <= fadeIn || x >= fadeOut) return 0;
  const up = fadeIn === peakIn ? 1 : smoothstep(fadeIn, peakIn, x);
  const down = peakOut === fadeOut ? 1 : 1 - smoothstep(peakOut, fadeOut, x);
  return up * down;
}

/** Fast deterministic hash from integer coordinates to [0, 1) */
export function hash2D(ix: number, iy: number, seed = 0): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967296;
}

/** Deterministic hash from single integer to [0, 1) */
export function hash1D(i: number, seed = 0): number {
  let n = Math.imul(i ^ seed, 1103515245) + 12345;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Smooth 2D value noise in [0, 1] */
export function valueNoise2D(x: number, y: number, seed = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

/** 3-octave FBM noise in [0, 1] */
export function fbm2D(x: number, y: number, seed = 0): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < 3; o++) {
    sum += amp * valueNoise2D(x * freq, y * freq, seed + o * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/** Ease in-out cubic */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** Safe positive modulo */
export function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}
