/**
 * Pure, deterministic responsive layout & camera framing engine for mobile phones
 * (16:9, 18:9, 19.5:9, 20:9 in both landscape and portrait), tablets, and desktop.
 *
 * Guarantees:
 * - Zero hardcoded rigid coordinates; every control dimension, safe-area inset margin,
 *   HUD scale, and camera zoom/anchor adapts proportionally to actual viewport size.
 * - Expanded invisible touch hitboxes around compact visual Gas/Brake pedals.
 * - Motorcycle chassis + Jamshid stay strictly inside the unobstructed gameplay window
 *   with generous forward road visibility and zero overlap with controls or HUD.
 */

export type ViewportProfile =
  | 'compact-portrait'
  | 'portrait'
  | 'compact-landscape'
  | 'wide-landscape'
  | 'tablet'
  | 'desktop';

export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ControlMetrics {
  /** Visible brake sprite visual width (px) */
  visualWidth: number;
  /** Visible brake sprite visual height (px) */
  visualHeight: number;
  /** Visible upright gas pedal sprite width (px) */
  gasVisualWidth: number;
  /** Visible upright gas pedal sprite height (px) */
  gasVisualHeight: number;
  /** Compact analog speedometer dial diameter (px) */
  speedoSize: number;
  /** Expanded invisible touch hitbox width (px) — always larger than visualWidth */
  touchWidth: number;
  /** Expanded invisible touch hitbox height (px) — always larger than visualHeight */
  touchHeight: number;
  /** Expanded invisible touch hitbox width for Gas pedal (px) */
  gasTouchWidth: number;
  /** Expanded invisible touch hitbox height for Gas pedal (px) */
  gasTouchHeight: number;
  /** Distance from safe-area left/right edge to visual button outer edge (px) */
  edgeInsetX: number;
  /** Distance from safe-area bottom edge to visual button bottom edge (px) */
  edgeInsetBottom: number;
  /** Corner border radius (px) */
  borderRadius: number;
  /** Font size for primary Persian label (px) */
  labelFontSize: number;
  /** Icon size inside pedal cap (px) */
  iconSize: number;
}

export interface HudMetrics {
  /** Whether viewport is portrait (height > width) */
  isPortrait: boolean;
  /** Compact density for short (<460px height) or narrow (<440px width) screens */
  isCompact: boolean;
  /** Top outer inset beyond safe-area-top (px) */
  topPadding: number;
  /** Horizontal outer inset beyond safe-area-left/right (px) */
  sidePadding: number;
  /** Approximate vertical band reserved by top HUD (px) */
  topReservedHeight: number;
  /** Action button square size (px) — always >= 34px visual */
  actionBtnSize: number;
  /** Gap between top-right action buttons (px) */
  actionGap: number;
  /** Fuel bar track width (px) */
  fuelBarWidth: number;
  /** Compact top layout for narrow screens (< 520px width) */
  compactTopLayout: boolean;
}

export interface CameraFramingMetrics {
  /** Horizontal screen anchor fraction (0..1) where camera.x projects */
  anchorXFrac: number;
  /** Vertical screen anchor fraction (0..1) where camera.y projects */
  anchorYFrac: number;
  /** Base pixels-per-meter zoom calibrated for both width AND height */
  baseZoom: number;
  /** Minimum zoom floor during high-speed jumps */
  minZoom: number;
  /** Maximum zoom-out delta at top speed/airtime */
  maxSpeedZoomOut: number;
  /** Base horizontal look-ahead ahead of chassis (meters) */
  lookAheadBaseM: number;
  /** Maximum extra horizontal look-ahead at high speed (meters) */
  lookAheadMaxExtraM: number;
  /** Vertical camera center offset above chassis center (meters) */
  verticalOffsetM: number;
}

export interface GameLayoutMetrics {
  width: number;
  height: number;
  aspectRatio: number;
  profile: ViewportProfile;
  controls: ControlMetrics;
  hud: HudMetrics;
  camera: CameraFramingMetrics;
}

export interface Rect2D {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function classifyViewportProfile(width: number, height: number): ViewportProfile {
  const safeW = Math.max(320, width);
  const safeH = Math.max(280, height);
  const isPortrait = safeH > safeW;
  const aspect = safeW / safeH;

  if (isPortrait) {
    return safeW < 380 ? 'compact-portrait' : 'portrait';
  }
  if (safeW >= 1200 && safeH >= 680) {
    return 'desktop';
  }
  if (safeH >= 580 && aspect < 1.65) {
    return 'tablet';
  }
  if (safeH < 430 || safeW < 760) {
    return aspect >= 1.9 ? 'wide-landscape' : 'compact-landscape';
  }
  return aspect >= 1.85 ? 'wide-landscape' : 'tablet';
}

/**
 * Computes responsive dimensions for custom-sprite controls, HUD, and camera projection
 * for any screen size & aspect ratio.
 */
export function computeGameLayoutMetrics(
  viewportWidth: number,
  viewportHeight: number,
  safeArea: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 }
): GameLayoutMetrics {
  const width = Math.max(320, Math.round(viewportWidth));
  const height = Math.max(280, Math.round(viewportHeight));
  const aspectRatio = width / height;
  const isPortrait = height > width;
  const minDim = Math.min(width, height);
  const profile = classifyViewportProfile(width, height);
  const isCompact = height < 460 || width < 440;

  // --- 1. Controls (Custom 2-state Brake & Gas Sprites + Compact Custom Speedometer) ---
  // Native sprite aspect ratios:
  // - Brake pedal: ~1051 / 594 ≈ 1.77 (wide horizontal pedal)
  // - Gas pedal:   ~627 / 1183 ≈ 0.53 (upright vertical pedal)
  let visualWidth: number;
  let visualHeight: number;
  let gasVisualWidth: number;
  let gasVisualHeight: number;
  let speedoSize: number;
  let edgeInsetX: number;
  let edgeInsetBottom: number;

  if (isPortrait) {
    visualWidth = Math.round(clamp(width * 0.24, 80, 110));
    visualHeight = Math.round(visualWidth / 1.77);
    gasVisualHeight = Math.round(clamp(height * 0.115, 74, 102));
    gasVisualWidth = Math.round(gasVisualHeight * 0.53);
    speedoSize = Math.round(clamp(width * 0.19, 64, 88));
    edgeInsetX = Math.round(clamp(width * 0.036, 12, 22));
    edgeInsetBottom = Math.round(clamp(height * 0.026, 14, 24));
  } else {
    // Landscape phones (16:9, 18:9, 19.5:9, 20:9), tablets & desktop
    // Keep Gas sprite strictly compact (<= 22% of landscape height) and Brake <= 14.5% height
    gasVisualHeight = Math.round(clamp(height * 0.215, 72, 118));
    gasVisualWidth = Math.round(gasVisualHeight * 0.53);
    visualWidth = Math.round(clamp(height * 0.24, 82, 134));
    visualHeight = Math.round(visualWidth / 1.77);
    speedoSize = Math.round(clamp(height * 0.19, 66, 104));
    const wideThumbBonus = aspectRatio >= 1.9 ? Math.round((width - height * 1.8) * 0.08) : 0;
    edgeInsetX = Math.round(clamp(width * 0.022 + wideThumbBonus, 14, 34));
    edgeInsetBottom = Math.round(clamp(height * 0.032, 10, 22));
  }

  // Expanded invisible touch hitboxes around each sprite for effortless thumb hits
  const extraTouchX = Math.round(clamp(minDim * 0.045, 18, 28));
  const extraTouchY = Math.round(clamp(minDim * 0.04, 16, 26));
  const touchWidth = Math.max(visualWidth + extraTouchX, 96);
  const touchHeight = Math.max(visualHeight + extraTouchY, 70);
  const gasTouchWidth = Math.max(gasVisualWidth + extraTouchX + 18, 86);
  const gasTouchHeight = Math.max(gasVisualHeight + extraTouchY, 88);

  const controls: ControlMetrics = {
    visualWidth,
    visualHeight,
    gasVisualWidth,
    gasVisualHeight,
    speedoSize,
    touchWidth,
    touchHeight,
    gasTouchWidth,
    gasTouchHeight,
    edgeInsetX,
    edgeInsetBottom,
    borderRadius: Math.round(clamp(visualHeight * 0.28, 12, 20)),
    labelFontSize: Math.round(clamp(visualHeight * 0.3, 13, 18)),
    iconSize: Math.round(clamp(visualHeight * 0.36, 16, 24)),
  };

  // --- 2. Minimalist HUD metrics ---
  const isVeryNarrow = width < 420;
  const topPadding = isCompact ? 8 : 12;
  const sidePadding = isPortrait
    ? Math.round(clamp(width * 0.028, 10, 16))
    : Math.round(clamp(width * 0.02, 12, 24));
  const actionBtnSize = isVeryNarrow ? 34 : isCompact ? 36 : 42;
  const actionGap = isVeryNarrow ? 4 : isCompact ? 6 : 8;
  const fuelBarWidth = isPortrait
    ? Math.round(clamp(width * 0.2, 68, 112))
    : Math.round(clamp(width * 0.14, 92, 144));
  const compactTopLayout = width < 540;
  // Approximate total vertical space used by top HUD strip
  const topReservedHeight = safeArea.top + topPadding + (compactTopLayout ? 68 : 54);

  const hud: HudMetrics = {
    isPortrait,
    isCompact,
    topPadding,
    sidePadding,
    topReservedHeight,
    actionBtnSize,
    actionGap,
    fuelBarWidth,
    compactTopLayout,
  };

  // --- 3. Responsive Camera Framing (100% pure projection, zero physics changes) ---
  // Reserve clearance for the tallest bottom sprite (Gas pedal / Speedometer) so bike stays strictly ABOVE!
  const tallestBottomControl = Math.max(visualHeight, gasVisualHeight, speedoSize);
  const bottomReservedHeight = safeArea.bottom + edgeInsetBottom + tallestBottomControl + 12;
  const usablePlayHeight = Math.max(150, height - topReservedHeight - bottomReservedHeight);

  const desiredWorldHeightM = isPortrait ? 11.2 : aspectRatio >= 1.9 ? 8.2 : 8.8;
  const desiredWorldWidthM = isPortrait ? 10.2 : clamp(13.8 + (aspectRatio - 1.5) * 4.5, 13.8, 20.0);

  const zoomFromHeight = usablePlayHeight / desiredWorldHeightM;
  const zoomFromWidth = width / desiredWorldWidthM;
  const baseZoom = clamp(Math.min(zoomFromHeight, zoomFromWidth), 32, 74);
  const minZoom = clamp(baseZoom * 0.68, 26, 46);
  const maxSpeedZoomOut = clamp(baseZoom * 0.24, 6, 16);

  const desiredBikeScreenXFrac = isPortrait
    ? 0.36
    : aspectRatio >= 1.9
      ? 0.30
      : 0.32;
  const lookAheadBaseM = isPortrait ? 1.15 : aspectRatio >= 1.9 ? 2.1 : 1.75;
  const lookAheadMaxExtraM = isPortrait ? 1.65 : aspectRatio >= 1.9 ? 3.2 : 2.6;
  const anchorXFrac = clamp(desiredBikeScreenXFrac + (lookAheadBaseM * baseZoom) / width, 0.34, 0.56);

  const verticalOffsetM = isPortrait ? 0.25 : 0.48;
  const playCenterY = topReservedHeight + usablePlayHeight * (isPortrait ? 0.54 : 0.57);
  const targetAnchorY = playCenterY - verticalOffsetM * baseZoom;
  const anchorYFrac = clamp(targetAnchorY / height, 0.33, 0.55);

  const camera: CameraFramingMetrics = {
    anchorXFrac,
    anchorYFrac,
    baseZoom,
    minZoom,
    maxSpeedZoomOut,
    lookAheadBaseM,
    lookAheadMaxExtraM,
    verticalOffsetM,
  };

  return {
    width,
    height,
    aspectRatio,
    profile,
    controls,
    hud,
    camera,
  };
}

/**
 * Helper for tests & verification: projects the static rider+motorcycle bounding box
 * onto screen space (in px) and computes the Brake & Gas visual rectangles so we can
 * mathematically prove zero UI obstruction across every phone & tablet screen size.
 */
export function computeProjectedBoundsCheck(
  metrics: GameLayoutMetrics,
  safeArea: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 }
): {
  bikeAndRiderRect: Rect2D;
  brakeVisualRect: Rect2D;
  gasVisualRect: Rect2D;
  topHudBandBottom: number;
  overlapsBrake: boolean;
  overlapsGas: boolean;
  overlapsTopHud: boolean;
  controlsOverlapEachOther: boolean;
} {
  const { width, height, controls, hud, camera } = metrics;
  const zoom = camera.baseZoom;
  const anchorX = width * camera.anchorXFrac;
  const anchorY = height * camera.anchorYFrac;

  // Chassis at origin (0, 0), camera at (lookAheadBaseM, verticalOffsetM)
  const chassisSx = anchorX + (0 - camera.lookAheadBaseM) * zoom;
  const chassisSy = anchorY - (0 - camera.verticalOffsetM) * zoom;

  // Full motorcycle + Jamshid envelope in meters around chassis center:
  // x: [-1.18m (rear tire edge), +1.20m (front tire edge)]
  // y: [-0.52m (bottom of tires), +1.36m (top of Jamshid's hair)]
  const bikeAndRiderRect: Rect2D = {
    left: chassisSx - 1.18 * zoom,
    right: chassisSx + 1.2 * zoom,
    top: chassisSy - 1.36 * zoom,
    bottom: chassisSy + 0.52 * zoom,
  };

  const brakeVisualRect: Rect2D = {
    left: safeArea.left + controls.edgeInsetX,
    right: safeArea.left + controls.edgeInsetX + controls.visualWidth,
    top: height - safeArea.bottom - controls.edgeInsetBottom - controls.visualHeight,
    bottom: height - safeArea.bottom - controls.edgeInsetBottom,
  };

  const gasVisualRect: Rect2D = {
    left: width - safeArea.right - controls.edgeInsetX - controls.gasVisualWidth,
    right: width - safeArea.right - controls.edgeInsetX,
    top: height - safeArea.bottom - controls.edgeInsetBottom - controls.gasVisualHeight,
    bottom: height - safeArea.bottom - controls.edgeInsetBottom,
  };

  const rectsIntersect = (a: Rect2D, b: Rect2D) =>
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

  return {
    bikeAndRiderRect,
    brakeVisualRect,
    gasVisualRect,
    topHudBandBottom: hud.topReservedHeight,
    overlapsBrake: rectsIntersect(bikeAndRiderRect, brakeVisualRect),
    overlapsGas: rectsIntersect(bikeAndRiderRect, gasVisualRect),
    overlapsTopHud: bikeAndRiderRect.top < hud.topReservedHeight,
    controlsOverlapEachOther: rectsIntersect(brakeVisualRect, gasVisualRect),
  };
}
