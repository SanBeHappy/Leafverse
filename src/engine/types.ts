export type ImagingMode = 'brightfield' | 'fluorescence' | 'sem';

export type RegionId =
  | 'leaf'
  | 'butterfly_wing'
  | 'butterfly_eye'
  | 'butterfly_head'
  | 'dewdrop'
  | 'background';

export interface LabControls {
  /** 0 to 100 (%): affects stomatal opening, chloroplast streaming speed, O2 bubbles, scene brightness */
  lightIntensity: number;
  /** -60 to +60 (deg): affects Morpho structural iridescence hue, shadows, specular angle, L5 wave incidence */
  lightAngle: number;
  /** 0 to 100 (%): shifts focal plane from leaf epidermis/cuticle (0) to mesophyll/chloroplasts/thylakoids (100) */
  zFocus: number;
}

export interface CameraState {
  /** World X in mm (64-bit double) */
  x: number;
  /** World Y in mm (64-bit double) */
  y: number;
  /** Logarithmic zoom exponent in [0, 6]; magnification = 10^zoomExp */
  zoomExp: number;
}

export interface Waypoint {
  id: string;
  keyIndex: number;
  label: string;
  targetX: number;
  targetY: number;
  targetZoomExp: number;
  idealZFocus?: number;
  science: {
    zhName: string;
    latinName: string;
    scaleSize: string;
    layerBadge: string;
    regionName: string;
    explanation: string;
    labTip: string;
  };
}

export interface RenderFrameContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  /** Base pixels per mm at zoomExp = 0 (1x) */
  basePxPerMm: number;
  /** Current pixels per mm = basePxPerMm * 10^zoomExp */
  pxPerMm: number;
  camera: CameraState;
  mode: ImagingMode;
  controls: LabControls;
  /** Elapsed time in seconds */
  time: number;
  /** Frame delta in seconds */
  dt: number;
}
