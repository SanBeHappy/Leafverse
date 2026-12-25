import type { RegionId, Waypoint } from './types';

// ============================================================
// PATH A: BROADLEAF SPECIMEN GEOMETRY (matching public/assets/l0-leaf-whole.png, 1200x786)
// ============================================================
export const LEAF_ANGLE = -0.34; // ~ -19.5 deg diagonal composition
export const LEAF_COS = Math.cos(LEAF_ANGLE);
export const LEAF_SIN = Math.sin(LEAF_ANGLE);

export const LEAF_SPRITE_U_MIN = -62;
export const LEAF_SPRITE_W_MM = 112;
export const LEAF_SPRITE_H_MM = 73.36;

export const LEAF_U_MIN = -31;
export const LEAF_U_MAX = 49;
export const LEAF_LEN = LEAF_U_MAX - LEAF_U_MIN;

export function worldToLeafLocal(wx: number, wy: number): { u: number; v: number } {
  return {
    u: wx * LEAF_COS + wy * LEAF_SIN,
    v: -wx * LEAF_SIN + wy * LEAF_COS,
  };
}

export function leafLocalToWorld(u: number, v: number): { x: number; y: number } {
  return {
    x: u * LEAF_COS - v * LEAF_SIN,
    y: u * LEAF_SIN + v * LEAF_COS,
  };
}

/** Graceful organic centerline for the real Tilia leaf midrib */
export function leafMidribV(u: number): number {
  const t = Math.max(0, Math.min(1, (u - LEAF_U_MIN) / LEAF_LEN));
  return 2.2 * (1 - t) - 4.2 * t + 1.2 * Math.sin(t * Math.PI);
}

/** Exact half-width of the heart-shaped broadleaf blade at longitudinal coordinate u ∈ [LEAF_U_MIN, LEAF_U_MAX] */
export function leafHalfWidth(u: number): number {
  if (u <= LEAF_U_MIN || u >= LEAF_U_MAX) return 0;
  const t = (u - LEAF_U_MIN) / LEAF_LEN;
  const baseProfile = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.78);
  const tipTaper = 1 - 0.12 * Math.pow(t, 2.8);
  return 33.2 * baseProfile * tipTaper;
}

/** Signed distance approximation inside leaf: < 0 inside, > 0 outside */
export function leafSignedDistance(wx: number, wy: number): number {
  const { u, v } = worldToLeafLocal(wx, wy);
  if (u < LEAF_U_MIN) return LEAF_U_MIN - u + Math.abs(v);
  if (u > LEAF_U_MAX) return u - LEAF_U_MAX + Math.abs(v);
  const hw = leafHalfWidth(u);
  const dv = Math.abs(v - leafMidribV(u));
  return dv - hw;
}

export function isInsideLeaf(wx: number, wy: number, margin = 0): boolean {
  return leafSignedDistance(wx, wy) <= -margin;
}

// ============================================================
// PATH B: BLUE MORPHO BUTTERFLY (Morpho menelaus)
// ============================================================
export const BUTTERFLY_ORIGIN = { x: 5.8, y: -5.2 };
/** Butterfly local frame: -y is head/forward, +y is tail, ±x is right/left wing */
export const BUTTERFLY_ANGLE = 0.54; // ~ +31 deg clockwise so it faces upper-right toward sunlight
export const BUTTERFLY_COS = Math.cos(BUTTERFLY_ANGLE);
export const BUTTERFLY_SIN = Math.sin(BUTTERFLY_ANGLE);

export function worldToButterflyLocal(wx: number, wy: number): { bx: number; by: number } {
  const dx = wx - BUTTERFLY_ORIGIN.x;
  const dy = wy - BUTTERFLY_ORIGIN.y;
  return {
    bx: dx * BUTTERFLY_COS + dy * BUTTERFLY_SIN,
    by: -dx * BUTTERFLY_SIN + dy * BUTTERFLY_COS,
  };
}

export function butterflyLocalToWorld(bx: number, by: number): { x: number; y: number } {
  return {
    x: BUTTERFLY_ORIGIN.x + bx * BUTTERFLY_COS - by * BUTTERFLY_SIN,
    y: BUTTERFLY_ORIGIN.y + bx * BUTTERFLY_SIN + by * BUTTERFLY_COS,
  };
}

// Exact pixel-calibrated compound eye coordinates matching public/assets/l0-morpho.png (1280x984).
// From dorsal view only the right compound eye is clearly exposed; the left eye is occluded behind palps/head tuft.
export const BUTTERFLY_LEFT_EYE = { bx: -0.52, by: -3.88, r: 0.18 };
export const BUTTERFLY_RIGHT_EYE = { bx: 0.2, by: -4.02, r: 0.34 };

/** Check whether butterfly-local point (bx, by) lies inside the visible exposed compound eye */
export function isInsideCompoundEyeLocal(bx: number, by: number): boolean {
  const dr = Math.hypot(bx - BUTTERFLY_RIGHT_EYE.bx, by - BUTTERFLY_RIGHT_EYE.by);
  return dr <= BUTTERFLY_RIGHT_EYE.r * 1.08;
}

export function isInsideButterflyHeadLocal(bx: number, by: number): boolean {
  if (isInsideCompoundEyeLocal(bx, by)) return true;
  return Math.hypot(bx + 0.15, by + 4.1) <= 1.25;
}

/** Smooth analytic SDF-like wing mask in butterfly-local coordinates (symmetric in |bx|) */
export function isInsideButterflyWingLocal(bx: number, by: number): boolean {
  const ax = Math.abs(bx);
  if (ax < 0.85 || ax > 20.6) return false;

  // Forewing bounding silhouette
  if (by >= -12.6 && by <= 2.4) {
    const t = (ax - 0.85) / 19.2; // 0..1 from thorax to wingtip
    if (t >= 0 && t <= 1.02) {
      // Leading edge rises sharply from (-2.6) to (-11.8)
      const topEdge = -2.4 - 9.8 * Math.pow(t, 0.72) + 1.8 * Math.pow(t, 3.2);
      // Trailing edge drops slightly from (+1.4) to (+1.6) then sweeps up near tip
      const botEdge =
        1.55 +
        0.9 * Math.sin(t * Math.PI) -
        10.5 * Math.pow(Math.max(0, (t - 0.72) / 0.28), 1.8);
      if (by >= topEdge && by <= botEdge) return true;
    }
  }

  // Hindwing bounding silhouette
  if (by >= -0.4 && by <= 14.5 && ax <= 14.6) {
    const cx = 6.2;
    const cy = 6.1;
    const nx = (ax - cx) / 7.8;
    const ny = (by - cy) / 7.7;
    // Slight scalloped pear shape
    const angle = Math.atan2(ny, nx);
    const r = Math.hypot(nx, ny);
    const scallop = 1 + 0.032 * Math.sin(angle * 7);
    if (r <= scallop && ax >= 0.9) return true;
  }

  return false;
}

// ============================================================
// PATH C: MORNING DEWDROPS (Path C Symbiotic Micro-Ecosystem)
// ============================================================
export interface DewdropAnchor {
  id: string;
  x: number;
  y: number;
  radius: number; // in mm
  hasTardigrade: boolean;
  pollenCount: number;
  seed: number;
}

const primaryDewPos = leafLocalToWorld(-14.5, 14.5);
const secondaryDewPos = leafLocalToWorld(26.5, 10.8);
const satDew1 = leafLocalToWorld(-21.5, 20.5);
const satDew2 = leafLocalToWorld(35.8, -3.2);
const satDew3 = leafLocalToWorld(-4.5, 22.8);

export const DEWDROPS: DewdropAnchor[] = [
  {
    id: 'dew-primary',
    x: primaryDewPos.x,
    y: primaryDewPos.y,
    radius: 4.5,
    hasTardigrade: true,
    pollenCount: 5,
    seed: 101,
  },
  {
    id: 'dew-secondary',
    x: secondaryDewPos.x,
    y: secondaryDewPos.y,
    radius: 2.95,
    hasTardigrade: false,
    pollenCount: 4,
    seed: 202,
  },
  {
    id: 'dew-sat-1',
    x: satDew1.x,
    y: satDew1.y,
    radius: 1.65,
    hasTardigrade: false,
    pollenCount: 2,
    seed: 303,
  },
  {
    id: 'dew-sat-2',
    x: satDew2.x,
    y: satDew2.y,
    radius: 1.3,
    hasTardigrade: false,
    pollenCount: 2,
    seed: 404,
  },
  {
    id: 'dew-sat-3',
    x: satDew3.x,
    y: satDew3.y,
    radius: 1.15,
    hasTardigrade: false,
    pollenCount: 1,
    seed: 505,
  },
];

export function getDewdropAt(wx: number, wy: number, padFactor = 1.0): DewdropAnchor | null {
  for (const drop of DEWDROPS) {
    const d = Math.hypot(wx - drop.x, wy - drop.y);
    if (d <= drop.radius * padFactor) return drop;
  }
  return null;
}

// ============================================================
// UNIFIED REGION DETECTION
// ============================================================
export function detectRegion(wx: number, wy: number): RegionId {
  if (getDewdropAt(wx, wy, 1.05)) return 'dewdrop';

  const { bx, by } = worldToButterflyLocal(wx, wy);
  if (isInsideCompoundEyeLocal(bx, by)) return 'butterfly_eye';
  if (isInsideButterflyHeadLocal(bx, by)) return 'butterfly_head';
  if (isInsideButterflyWingLocal(bx, by)) return 'butterfly_wing';

  if (isInsideLeaf(wx, wy, -0.5)) return 'leaf';
  return 'background';
}

// ============================================================
// FEATURED WAYPOINTS (6 Autopilot Destinations + Science Cards)
// ============================================================
// Exact leaf stomata coordinate aligned nicely to an unobstructed blade zone
export const STOMATA_ANCHOR = leafLocalToWorld(-13.5, -9.5);
// Exact leaf mesophyll / chloroplast zone on lower-middle sunlit lamina
export const CHLOROPLAST_ANCHOR = leafLocalToWorld(-1.5, 16.5);
// Exact Morpho right forewing iridescent center
export const MORPHO_WING_ANCHOR = butterflyLocalToWorld(9.8, -4.1);
// Exact Morpho right compound eye center
export const MORPHO_EYE_ANCHOR = butterflyLocalToWorld(
  BUTTERFLY_RIGHT_EYE.bx,
  BUTTERFLY_RIGHT_EYE.by
);
// Exact primary dewdrop tardigrade center (slightly offset inside drop)
export const TARDIGRADE_ANCHOR = {
  x: DEWDROPS[0].x + 0.15,
  y: DEWDROPS[0].y - 0.1,
};

export const WAYPOINTS: Waypoint[] = [
  {
    id: 'panorama',
    keyIndex: 1,
    label: '全景共生',
    targetX: 5.5,
    targetY: 1.8,
    targetZoomExp: 0.0,
    idealZFocus: 35,
    science: {
      zhName: '热带叶片微生态全景',
      latinName: 'Phyllosphere Symbiosis',
      scaleSize: '~10 cm (1×)',
      layerBadge: 'L0 宏观视界',
      regionName: '植物 · 昆虫 · 水滴共生系统',
      explanation:
        '一片舒展的阔叶表面，是一个跨越六个数量级的微型宇宙：叶片依靠气孔与叶绿体捕获太阳能，蓝闪蝶以纳米级几丁质光栅折射出永不褪色的物理蓝，而清晨露珠则托起一整个悬浮的水下微观王国。',
      labTip: '滚轮可沿鼠标指针精准潜行至 1,000,000×，或按数字键 1–6 一键飞跃航点。',
    },
  },
  {
    id: 'stomata',
    keyIndex: 2,
    label: '呼吸的气孔',
    targetX: STOMATA_ANCHOR.x,
    targetY: STOMATA_ANCHOR.y,
    targetZoomExp: 2.28,
    idealZFocus: 18,
    science: {
      zhName: '植物表皮气孔',
      latinName: 'Stomata & Guard Cells',
      scaleSize: '30 – 50 μm',
      layerBadge: 'L2 光学显微',
      regionName: '路径 A · 植物叶片表皮',
      explanation:
        '嵌在拼图状表皮细胞之间的肾形保卫细胞，通过主动泵入钾离子调节渗透压与膨压：见光时吸水膨胀向外弯曲，打开微米级孔隙吸入 CO₂ 并蒸腾水汽；黑暗时失水闭合以锁住珍贵水分。',
      labTip: '拖动右侧「光照强度」滑块，实时观察气孔开合与水蒸气释放变化；继续放大可见疏水蜡质纳米乳突。',
    },
  },
  {
    id: 'chloroplasts',
    keyIndex: 3,
    label: '流动的叶绿体',
    targetX: CHLOROPLAST_ANCHOR.x,
    targetY: CHLOROPLAST_ANCHOR.y,
    targetZoomExp: 2.92,
    idealZFocus: 86,
    science: {
      zhName: '叶绿体与细胞质环流',
      latinName: 'Chloroplasts · Cytoplasmic Streaming',
      scaleSize: '5 – 8 μm',
      layerBadge: 'L3 细胞亚显微',
      regionName: '路径 A · 叶肉细胞内部',
      explanation:
        '肌球蛋白分子马达沿着肌动蛋白微丝高速牵引细胞质，带动颗颗翡翠般饱满的叶绿体沿细胞壁循环巡游，既最大化采光效率又加速氧气与营养扩散。再深入放大可见类囊体膜堆叠片层上的光子激发。',
      labTip: '切换「荧光显微」可看到叶绿素标志性的洋红自发荧光；调节「Z 轴焦距」可在表皮与叶肉间穿行。',
    },
  },
  {
    id: 'morpho-nano',
    keyIndex: 4,
    label: '蝶翼纳米结构色',
    targetX: MORPHO_WING_ANCHOR.x,
    targetY: MORPHO_WING_ANCHOR.y,
    targetZoomExp: 4.86,
    idealZFocus: 45,
    science: {
      zhName: '蓝闪蝶纳米光子晶体',
      latinName: 'Morpho menelaus · Photonic Lamellae',
      scaleSize: '180 – 220 nm (层间距)',
      layerBadge: 'L5 纳米光学',
      regionName: '路径 B · 蓝闪蝶翅翼脊脉',
      explanation:
        '蓝闪蝶翅膀其实并无蓝色色素！其鳞片脊脉横截面呈精密的“圣诞树状”几丁质多层结构，约 200 nm 的空气-几丁质交替片层使红黄长波光发生相消干涉或被黑色素吸收，唯独约 450 nm 蓝光同相叠加产生强烈相长干涉。',
      labTip: '拖动「光源入射角 (-60°~+60°)」实时观察入射/反射光波路径与物理结构色偏转。',
    },
  },
  {
    id: 'compound-eye',
    keyIndex: 5,
    label: '六边形复眼',
    targetX: MORPHO_EYE_ANCHOR.x,
    targetY: MORPHO_EYE_ANCHOR.y,
    targetZoomExp: 2.72,
    idealZFocus: 35,
    science: {
      zhName: '鳞翅目六边形复眼小眼',
      latinName: 'Compound Eye · Ommatidia',
      scaleSize: '25 – 32 μm / 小眼',
      layerBadge: 'L2-L3 显微结构',
      regionName: '路径 B · 蓝闪蝶头部',
      explanation:
        '蝴蝶的球形复眼由上万枚紧密排布的六边形小眼（Ommatidia）拼合而成，每枚小眼都拥有独立的微凸角膜晶状体与感光视网膜，赋予蝴蝶接近 360° 的超宽视野与极高的高速运动捕捉能力，角膜表层更覆盖抗反射纳米乳突。',
      labTip: '切换至「扫描电镜 SEM」可感受令人震撼的微凸蜂窝几何与小眼间感毛，或继续缩放探索抗反射纳米阵列。',
    },
  },
  {
    id: 'tardigrade',
    keyIndex: 6,
    label: '露珠里的水熊虫',
    targetX: TARDIGRADE_ANCHOR.x,
    targetY: TARDIGRADE_ANCHOR.y,
    targetZoomExp: 2.04,
    idealZFocus: 50,
    science: {
      zhName: '缓步动物（水熊虫）与硅藻',
      latinName: 'Hypsibius exemplaris & Bacillariophyta',
      scaleSize: '220 – 350 μm',
      layerBadge: 'L2-L3 露珠水下生态',
      regionName: '路径 C · 清晨露珠内部',
      explanation:
        '一滴仅数毫米的露珠内藏勃勃生机：玻璃雕花般的硅藻在水中静静悬浮，而地球上生命力最顽强的多细胞微动物——水熊虫，正摆动八条带微爪的胖足悠然漫步。遇极端干旱时它能脱水进入“隐生”态扛过太空辐射。',
      labTip: '继续放大至 100,000× 以上，还可潜入露珠液界观赏水分子 H₂O 随热运动震颤的动态氢键网络！',
    },
  },
];
