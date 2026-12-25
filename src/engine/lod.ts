import { bandWeight } from './math';
import type { RegionId } from './types';

export interface LodBand {
  id: 'L0' | 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
  label: string;
  range: [number, number, number, number]; // [fadeIn, peakIn, peakOut, fadeOut]
}

/**
 * 6-level logarithmic LOD definitions spanning zoomExp ∈ [0, 6]
 * (1x macro 10 cm → 1,000,000x nanoscale 100 nm)
 */
export const LOD_BANDS: Record<LodBand['id'], LodBand> = {
  L0: { id: 'L0', label: 'L0 宏观生态', range: [-0.6, 0.0, 0.9, 1.65] },
  L1: { id: 'L1', label: 'L1 微距形态', range: [0.5, 1.05, 1.85, 2.4] },
  L2: { id: 'L2', label: 'L2 光学显微', range: [1.35, 1.9, 3.05, 3.65] },
  L3: { id: 'L3', label: 'L3 细胞细微', range: [2.25, 2.75, 4.2, 4.75] },
  L4: { id: 'L4', label: 'L4 超微结构', range: [3.85, 4.35, 5.25, 5.85] },
  L5: { id: 'L5', label: 'L5 纳米光子/分子', range: [4.35, 4.8, 6.2, 6.8] },
};

export interface LodWeights {
  L0: number;
  L1: number;
  L2: number;
  L3: number;
  L4: number;
  L5: number;
}

export function computeLodWeights(zoomExp: number): LodWeights {
  return {
    L0: bandWeight(zoomExp, ...LOD_BANDS.L0.range),
    L1: bandWeight(zoomExp, ...LOD_BANDS.L1.range),
    L2: bandWeight(zoomExp, ...LOD_BANDS.L2.range),
    L3: bandWeight(zoomExp, ...LOD_BANDS.L3.range),
    L4: bandWeight(zoomExp, ...LOD_BANDS.L4.range),
    L5: bandWeight(zoomExp, ...LOD_BANDS.L5.range),
  };
}

export function getDominantLod(zoomExp: number): LodBand['id'] {
  if (zoomExp < 0.95) return 'L0';
  if (zoomExp < 1.82) return 'L1';
  if (zoomExp < 2.75) return 'L2';
  if (zoomExp < 4.15) return 'L3';
  if (zoomExp < 4.78) return 'L4';
  return 'L5';
}

/** Human-readable dynamic status label shown in the top-left HUD */
export function getDynamicLocationTitle(
  region: RegionId,
  zoomExp: number,
  zFocus: number
): { layerTag: string; subjectName: string } {
  const lod = getDominantLod(zoomExp);
  const layerNames: Record<LodBand['id'], string> = {
    L0: 'L0 宏观视界',
    L1: 'L1 微距探索',
    L2: 'L2 光学显微',
    L3: 'L3 细胞亚显微',
    L4: 'L4 电子超微',
    L5: 'L5 纳米尺度',
  };

  if (lod === 'L0') {
    const map: Record<RegionId, string> = {
      leaf: '热带阔叶 · 叶脉系统',
      butterfly_wing: '蓝闪蝶 · 虹彩双翼',
      butterfly_eye: '蓝闪蝶 · 头部复眼',
      butterfly_head: '蓝闪蝶 · 头部口器',
      dewdrop: '清晨露珠 · 表面张力',
      background: '共生微境全景',
    };
    return { layerTag: layerNames.L0, subjectName: map[region] };
  }

  if (region === 'butterfly_wing') {
    if (lod === 'L1') return { layerTag: layerNames.L1, subjectName: '蓝闪蝶 · 翅脉与鳞粉排列' };
    if (lod === 'L2') return { layerTag: layerNames.L2, subjectName: '蓝闪蝶 · 瓦片状翅鳞阵列' };
    if (lod === 'L3') return { layerTag: layerNames.L3, subjectName: '单枚翅鳞 · 纵向脊脉与横肋' };
    if (lod === 'L4') return { layerTag: layerNames.L4, subjectName: '几丁质脊脉 · 纳米光栅前缘' };
    return { layerTag: layerNames.L5, subjectName: '纳米光子晶体 · 450nm 蓝光相长干涉' };
  }

  if (region === 'butterfly_eye' || region === 'butterfly_head') {
    if (lod === 'L1') return { layerTag: layerNames.L1, subjectName: '蓝闪蝶 · 虹吸口器与触角' };
    if (lod === 'L2') return { layerTag: layerNames.L2, subjectName: '复眼 · 六边形小眼蜂窝阵列' };
    if (lod === 'L3') return { layerTag: layerNames.L3, subjectName: '复眼小眼 · 角膜透镜与感毛' };
    return { layerTag: layerNames[lod], subjectName: '复眼角膜 · 抗反射纳米乳突阵列' };
  }

  if (region === 'dewdrop') {
    if (lod === 'L1') return { layerTag: layerNames.L1, subjectName: '露珠弯月面 · 附着星形花粉' };
    if (lod === 'L2') return { layerTag: layerNames.L2, subjectName: '水下微生态 · 硅藻与水熊虫' };
    if (lod === 'L3') return { layerTag: layerNames.L3, subjectName: '水熊虫 · 八足爪钩与硅藻壳纹' };
    if (lod === 'L4') return { layerTag: layerNames.L4, subjectName: '花粉刺状外壁与液界微结构' };
    return { layerTag: layerNames.L5, subjectName: '水分子 H₂O · 动态氢键网络' };
  }

  if (region === 'leaf') {
    if (lod === 'L1') return { layerTag: layerNames.L1, subjectName: '叶片网状细脉与表皮微绒毛' };
    if (lod === 'L2') {
      return {
        layerTag: layerNames.L2,
        subjectName: zFocus > 62 ? '亚表皮 · 栅栏叶肉细胞预显' : '表皮拼图细胞与呼吸气孔',
      };
    }
    if (lod === 'L3') {
      return {
        layerTag: layerNames.L3,
        subjectName: zFocus < 32 ? '角质层表皮与保卫细胞深焦' : '叶肉细胞 · 叶绿体细胞质环流',
      };
    }
    if (lod === 'L4' || lod === 'L5') {
      return {
        layerTag: layerNames[lod],
        subjectName:
          zFocus < 50
            ? '疏水蜡质纳米乳突 · 荷叶效应微丘'
            : '类囊体堆叠片层 · 光合光子激发传递',
      };
    }
  }

  return { layerTag: layerNames[lod], subjectName: '共生微境探索中' };
}

/** Format magnification nicely: 1×, 12.4×, 425×, 42,500×, 1,000,000× */
export function formatMagnification(zoomExp: number): string {
  const mag = Math.pow(10, zoomExp);
  if (mag < 10) return `${mag.toFixed(1)}×`;
  if (mag < 100) return `${Math.round(mag)}×`;
  return `${Math.round(mag).toLocaleString('en-US')}×`;
}

export interface ScaleBarInfo {
  pixelWidth: number;
  label: string;
}

const NICE_MM_STEPS: Array<{ mm: number; label: string }> = [
  { mm: 50, label: '5 cm' },
  { mm: 20, label: '2 cm' },
  { mm: 10, label: '1 cm' },
  { mm: 5, label: '5 mm' },
  { mm: 2, label: '2 mm' },
  { mm: 1, label: '1 mm' },
  { mm: 0.5, label: '500 μm' },
  { mm: 0.2, label: '200 μm' },
  { mm: 0.1, label: '100 μm' },
  { mm: 0.05, label: '50 μm' },
  { mm: 0.02, label: '20 μm' },
  { mm: 0.01, label: '10 μm' },
  { mm: 0.005, label: '5 μm' },
  { mm: 0.002, label: '2 μm' },
  { mm: 0.001, label: '1 μm' },
  { mm: 0.0005, label: '500 nm' },
  { mm: 0.0002, label: '200 nm' },
  { mm: 0.0001, label: '100 nm' },
  { mm: 0.00005, label: '50 nm' },
  { mm: 0.00002, label: '20 nm' },
  { mm: 0.00001, label: '10 nm' },
  { mm: 0.000005, label: '5 nm' },
];

/** Pick clean scientific scale bar length around 70–155 px */
export function computeScaleBar(pxPerMm: number): ScaleBarInfo {
  const targetPx = 112;
  let best = NICE_MM_STEPS[0];
  let bestDist = Infinity;

  for (const step of NICE_MM_STEPS) {
    const px = step.mm * pxPerMm;
    if (px >= 56 && px <= 176) {
      const dist = Math.abs(px - targetPx);
      if (dist < bestDist) {
        bestDist = dist;
        best = step;
      }
    }
  }
  if (bestDist === Infinity) {
    // Fallback to nearest
    for (const step of NICE_MM_STEPS) {
      const px = step.mm * pxPerMm;
      const dist = Math.abs(Math.log(px / targetPx));
      if (dist < bestDist) {
        bestDist = dist;
        best = step;
      }
    }
  }
  return {
    pixelWidth: Math.max(40, Math.min(180, best.mm * pxPerMm)),
    label: best.label,
  };
}
