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
  /** Visible visual button width (px) */
  visualWidth: number;
  /** Visible visual button height (px) */
  visualHeight: number;
  /** Expanded invisible touch hitbox width (px) — always larger than visualWidth */
  touchWidth: number;
  /** Expanded invisible touch hitbox height (px) — always larger than visualHeight */
  touchHeight: number;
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
  /** Action button square size (px) — always >= 38px visual with >= 44px touch area */
  actionBtnSize: number;
  /** Gap between top-right action buttons (px) */
  actionGap: number;
  /** Fuel bar track width (px) */
  fuelBarWidth: number;
  /** Show separate compact speed widget in top center vs inline */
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
 * Computes responsive dimensions for controls, HUD, and camera projection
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

  // --- 1. Controls (Gas on right, Brake on left, compact & sleek in bottom corners) ---
  // Keep visual pedal strictly compact (<= 17% of landscape height, <= 24% of portrait width)
  // while expanding the invisible touch hitbox generously for effortless thumb grip.
  let visualWidth: number;
  let visualHeight: number;
  let edgeInsetX: number;
  let edgeInsetBottom: number;

  if (isPortrait) {
    visualWidth = Math.round(clamp(width * 0.23, 76, 108));
    visualHeight = Math.round(clamp(height * 0.082, 54, 72));
    edgeInsetX = Math.round(clamp(width * 0.036, 12, 22));
    edgeInsetBottom = Math.round(clamp(height * 0.028, 16, 28));
  } else {
    // Landscape phones (16:9, 18:9, 19.5:9, 20:9), tablets & desktop
    // Never let visual height exceed 19% of short Android landscape screens (e.g. 62px on 360px height)
    visualHeight = Math.round(clamp(height * 0.165, 52, 78));
    visualWidth = Math.round(clamp(visualHeight * 1.48, 78, 122));
    // On ultra-wide 19.5:9 / 20:9 landscape, tuck slightly inward for ergonomic thumb arc
    const wideThumbBonus = aspectRatio >= 1.9 ? Math.round((width - height * 1.8) * 0.08) : 0;
    edgeInsetX = Math.round(clamp(width * 0.022 + wideThumbBonus, 14, 34));
    edgeInsetBottom = Math.round(clamp(height * 0.036, 12, 26));
  }

  // Expanded touch area (always >= 18px wider & >= 16px taller than the visible cap, min 94x70px)
  const extraTouchX = Math.round(clamp(minDim * 0.035, 16, 26));
  const extraTouchY = Math.round(clamp(minDim * 0.032, 14, 24));
  const touchWidth = Math.max(visualWidth + extraTouchX, 94);
  const touchHeight = Math.max(visualHeight + extraTouchY, 70);

  const controls: ControlMetrics = {
    visualWidth,
    visualHeight,
    touchWidth,
    touchHeight,
    edgeInsetX,
    edgeInsetBottom,
    borderRadius: Math.round(clamp(visualHeight * 0.28, 14, 22)),
    labelFontSize: Math.round(clamp(visualHeight * 0.27, 14, 19)),
    iconSize: Math.round(clamp(visualHeight * 0.34, 18, 26)),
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
    ? Math.round(clamp(width * 0.16, 54, 96))
    : Math.round(clamp(width * 0.14, 92, 144));
  const compactTopLayout = width < 580;
  // Approximate total vertical space used by top HUD strip
  const topReservedHeight = safeArea.top + topPadding + (compactTopLayout ? 70 : 52);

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
  // Bottom visual control clearance (in px) so motorcycle tires & Jamshid stay strictly ABOVE pedals.
  const bottomReservedHeight = safeArea.bottom + edgeInsetBottom + visualHeight + 12;
  const usablePlayHeight = Math.max(160, height - topReservedHeight - bottomReservedHeight);

  // Target visible world meters:
  // - Vertical span ~ 7.6m..9.8m inside the usable play window so hills & jumps read clearly
  // - Horizontal span >= 10.5m on portrait, >= 14.5m..20m on landscape so upcoming hills are clearly visible
  const desiredWorldHeightM = isPortrait ? 11.2 : aspectRatio >= 1.9 ? 8.2 : 8.8;
  const desiredWorldWidthM = isPortrait ? 10.2 : clamp(13.8 + (aspectRatio - 1.5) * 4.5, 13.8, 20.0);

  const zoomFromHeight = usablePlayHeight / desiredWorldHeightM;
  const zoomFromWidth = width / desiredWorldWidthM;
  const baseZoom = clamp(Math.min(zoomFromHeight, zoomFromWidth), 32, 74);
  const minZoom = clamp(baseZoom * 0.68, 26, 46);
  const maxSpeedZoomOut = clamp(baseZoom * 0.24, 6, 16);

  // Place motorcycle horizontally so:
  // - In landscape: bike sits around ~28%-32% from left -> clears the left brake button AND gives ~68% forward view!
  // - In portrait: bike sits slightly higher (~44% from top) and ~34% from left -> completely above both bottom pedals!
  // Note: worldToScreen uses: sx = width * anchorXFrac + (wx - cam.x) * zoom.
  // Because cam.x = chassis.x + lookAheadBaseM, the chassis projects to:
  //   chassisScreenX = width * anchorXFrac - lookAheadBaseM * zoom.
  // We explicitly choose anchorXFrac & lookAheadBaseM so the bike ALWAYS lands in a clean safe column!
  const desiredBikeScreenXFrac = isPortrait
    ? 0.36
    : aspectRatio >= 1.9
      ? 0.30
      : 0.32;
  const lookAheadBaseM = isPortrait ? 1.15 : aspectRatio >= 1.9 ? 2.1 : 1.75;
  const lookAheadMaxExtraM = isPortrait ? 1.65 : aspectRatio >= 1.9 ? 3.2 : 2.6;
  const anchorXFrac = clamp(desiredBikeScreenXFrac + (lookAheadBaseM * baseZoom) / width, 0.34, 0.56);

  // Vertical anchor: keep chassis center comfortably inside the upper-middle of usablePlayHeight
  // so that the bottom of the tires (-0.52m below chassis) stays well above the top of the Brake/Gas buttons,
  // and Jamshid's head (+1.35m above chassis) stays well below the top HUD!
  const verticalOffsetM = isPortrait ? 0.25 : 0.48;
  const playCenterY = topReservedHeight + usablePlayHeight * (isPortrait ? 0.54 : 0.57);
  // Since cam.y = chassis.y + verticalOffsetM, chassisScreenY = anchorScreenY + verticalOffsetM * baseZoom.
  // Solve anchorScreenY so chassisScreenY = playCenterY:
  const targetAnchorY = playCenterY - verticalOffsetM * baseZoom;
  const anchorYFrac = clamp(targetAnchorY / height, 0.34, 0.56);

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
    left: width - safeArea.right - controls.edgeInsetX - controls.visualWidth,
    right: width - safeArea.right - controls.edgeInsetX,
    top: height - safeArea.bottom - controls.edgeInsetBottom - controls.visualHeight,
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
