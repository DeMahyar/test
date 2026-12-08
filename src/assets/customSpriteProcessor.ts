/**
 * Lossless full-resolution RGBA image-processing pipeline for the custom
 * motorcycle and rider sprites. Pure TypedArray math (zero DOM dependency)
 * so every algorithm is fast, deterministic, and directly unit-testable.
 */

export interface FloodFillOptions {
  /** Minimum RGB channel value to consider a pixel part of the white background (default 234). */
  bgThreshold?: number;
  /** Maximum channel spread (max(r,g,b) - min(r,g,b)) for neutral white background (default 26). */
  maxChroma?: number;
  /**
   * When true, also seeds BFS from interior pure-white pockets (e.g., gaps between
   * motorcycle wheel spokes and frame tubes). MUST remain false for the rider sprite
   * so white eyes, white undershirt, and white sneakers remain 100% opaque.
   */
  removeEnclosedWhitePockets?: boolean;
  /** Stricter threshold used only for enclosed background pockets (default 242). */
  enclosedPocketThreshold?: number;
  /** Number of edge anti-aliasing / de-fringing passes around removed background (default 2). */
  defringePasses?: number;
}

export interface FloodFillStats {
  backgroundPixelsRemoved: number;
  defringedEdgePixels: number;
  opaqueForegroundPixels: number;
}

export interface BikeBlueprintGeometry {
  nativeWidth: number;
  nativeHeight: number;
  rearAxleX: number;
  rearAxleY: number;
  frontAxleX: number;
  frontAxleY: number;
  wheelRadiusPx: number;
  swingarmPivotX: number;
  swingarmPivotY: number;
  forkBootBottomX: number;
  forkBootBottomY: number;
  handlebarGripX: number;
  handlebarGripY: number;
  footpegX: number;
  footpegY: number;
  /** World-space scale matching the physics wheelbase (1.535 m / 1258 px). */
  metersPerPx: number;
  /** World-space chassis-local X of the midpoint between rear and front axles. */
  axleMidLocalX: number;
  /** World-space chassis-local Y of the resting axle line under static sag. */
  axleRestLocalY: number;
}

export interface RiderBlueprintGeometry {
  nativeWidth: number;
  nativeHeight: number;
  /** Rider hand grip center in standalone rider image pixels. */
  handGripX: number;
  handGripY: number;
  /** Rider hip / seat contact pivot in standalone rider image pixels. */
  hipPivotX: number;
  hipPivotY: number;
  /** Rider sneaker sole contact point in standalone rider image pixels. */
  footSoleX: number;
  footSoleY: number;
  /** Calibrated uniform scale aligning standalone rider onto the motorcycle per combined blueprint. */
  relativeScale: number;
  /** Target bike-image X coordinate where rider's hand grip anchors. */
  targetGripBikeX: number;
  /** Target bike-image Y coordinate where rider's hand grip anchors. */
  targetGripBikeY: number;
  /** Subtle forward posture pitch (radians, clockwise in image space) matching combined blueprint. */
  restPitchRad: number;
}

/**
 * Exact measured pixel geometry from Bike 1 — original 2400x1790 red dirt bike
 * ("کراس ۱۲۵ (ساده)") and calibrated Jamshid rider alignment.
 */
export const BIKE_BLUEPRINT_GEOM: BikeBlueprintGeometry = {
  nativeWidth: 2400,
  nativeHeight: 1790,
  rearAxleX: 619.5,
  rearAxleY: 1444.5,
  frontAxleX: 1877.5,
  frontAxleY: 1444.5,
  wheelRadiusPx: 311.5,
  swingarmPivotX: 1018,
  swingarmPivotY: 1346,
  forkBootBottomX: 1744,
  forkBootBottomY: 1212,
  handlebarGripX: 1437,
  handlebarGripY: 744,
  footpegX: 1152,
  footpegY: 1380,
  metersPerPx: 1.535 / (1877.5 - 619.5),
  axleMidLocalX: 0.01,
  axleRestLocalY: -0.395,
};

export const RIDER_BLUEPRINT_GEOM: RiderBlueprintGeometry = {
  nativeWidth: 2400,
  nativeHeight: 1792,
  handGripX: 1445,
  handGripY: 912,
  hipPivotX: 935,
  hipPivotY: 1155,
  footSoleX: 1150,
  footSoleY: 1565,
  relativeScale: 0.905,
  targetGripBikeX: 1432,
  targetGripBikeY: 734,
  restPitchRad: 0.015,
};

/**
 * Exact measured pixel geometry from Bike 2 — heavy gold/black/orange motocross
 * ("هیولای طلایی کویر", 1376x768) with custom Jamshid seat-contact anchor:
 * - Rider scaled naturally (~0.62x in 1376px space, equivalent to ~0.73x proportional frame scale)
 * - Hips flush against seat padding (0px vertical gap), hands on handlebar grips, feet on footpegs.
 */
export const BIKE2_BLUEPRINT_GEOM: BikeBlueprintGeometry = {
  nativeWidth: 1376,
  nativeHeight: 768,
  rearAxleX: 305.5,
  rearAxleY: 561.5,
  frontAxleX: 1090.5,
  frontAxleY: 561.5,
  wheelRadiusPx: 188.5,
  swingarmPivotX: 578,
  swingarmPivotY: 502,
  forkBootBottomX: 1000,
  forkBootBottomY: 382,
  handlebarGripX: 812,
  handlebarGripY: 58,
  footpegX: 615,
  footpegY: 532,
  metersPerPx: 1.535 / (1090.5 - 305.5),
  axleMidLocalX: 0.01,
  axleRestLocalY: -0.395,
};

export const RIDER2_BLUEPRINT_GEOM: RiderBlueprintGeometry = {
  nativeWidth: 2400,
  nativeHeight: 1792,
  handGripX: 1445,
  handGripY: 912,
  hipPivotX: 935,
  hipPivotY: 1155,
  footSoleX: 1150,
  footSoleY: 1565,
  relativeScale: 0.675,
  targetGripBikeX: 822,
  targetGripBikeY: 74,
  restPitchRad: 0.032,
};

export interface PixelTransform {
  bikeOriginOffsetX: number;
  bikeOriginOffsetY: number;
  metersPerPx: number;
  hipLocalX: number;
  hipLocalY: number;
}

/**
 * Converts a pixel coordinate on the 2400x1790 motorcycle canvas into
 * chassis-local physics coordinates (meters, Y-up).
 */
export function bikePixelToChassisLocal(
  px: number,
  py: number,
  geom: BikeBlueprintGeometry = BIKE_BLUEPRINT_GEOM
): { x: number; y: number } {
  const axleMidPxX = (geom.rearAxleX + geom.frontAxleX) * 0.5;
  const axleMidPxY = (geom.rearAxleY + geom.frontAxleY) * 0.5;
  return {
    x: geom.axleMidLocalX + (px - axleMidPxX) * geom.metersPerPx,
    y: geom.axleRestLocalY - (py - axleMidPxY) * geom.metersPerPx,
  };
}

/**
 * Computes where the rider's hip pivot sits on the motorcycle canvas (and in
 * chassis-local meters) when calibrated against the combined riding blueprint.
 */
export function computeCalibratedRiderHipLocal(
  bikeGeom: BikeBlueprintGeometry = BIKE_BLUEPRINT_GEOM,
  riderGeom: RiderBlueprintGeometry = RIDER_BLUEPRINT_GEOM
): {
  hipBikePxX: number;
  hipBikePxY: number;
  hipLocalX: number;
  hipLocalY: number;
} {
  const dx = (riderGeom.hipPivotX - riderGeom.handGripX) * riderGeom.relativeScale;
  const dy = (riderGeom.hipPivotY - riderGeom.handGripY) * riderGeom.relativeScale;
  const cos = Math.cos(riderGeom.restPitchRad);
  const sin = Math.sin(riderGeom.restPitchRad);
  const hipBikePxX = riderGeom.targetGripBikeX + dx * cos - dy * sin;
  const hipBikePxY = riderGeom.targetGripBikeY + dx * sin + dy * cos;
  const local = bikePixelToChassisLocal(hipBikePxX, hipBikePxY, bikeGeom);
  return {
    hipBikePxX,
    hipBikePxY,
    hipLocalX: local.x,
    hipLocalY: local.y,
  };
}

function isNeutralWhite(
  r: number,
  g: number,
  b: number,
  threshold: number,
  maxChroma: number
): boolean {
  const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
  if (minC < threshold) return false;
  const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
  return maxC - minC <= maxChroma;
}

/**
 * Removes the outer solid white background using a border-starting BFS Flood-Fill
 * followed by smooth anti-aliased edge de-fringing (white-matte un-premultiplication).
 *
 * Because BFS only walks from the image borders (unless `removeEnclosedWhitePockets`
 * is explicitly enabled for spoke/frame gaps), enclosed white details like eyes,
 * undershirts, and white sneakers remain 100% opaque with zero internal holes.
 */
export function removeWhiteBackgroundFloodFill(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: FloodFillOptions = {}
): FloodFillStats {
  const bgThreshold = options.bgThreshold ?? 232;
  const maxChroma = options.maxChroma ?? 26;
  const removeEnclosed = options.removeEnclosedWhitePockets ?? false;
  const enclosedThreshold = options.enclosedPocketThreshold ?? 242;
  const defringePasses = options.defringePasses ?? 2;

  const total = width * height;
  const bgMask = new Uint8Array(total); // 1 = background removed
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (idx: number, threshold: number, chroma: number): void => {
    if (bgMask[idx] !== 0) return;
    const p = idx * 4;
    if (isNeutralWhite(rgba[p], rgba[p + 1], rgba[p + 2], threshold, chroma)) {
      bgMask[idx] = 1;
      queue[tail++] = idx;
    }
  };

  // 1. Seed all 4 border edges
  for (let x = 0; x < width; x++) {
    trySeed(x, bgThreshold, maxChroma);
    trySeed((height - 1) * width + x, bgThreshold, maxChroma);
  }
  for (let y = 1; y < height - 1; y++) {
    trySeed(y * width, bgThreshold, maxChroma);
    trySeed(y * width + (width - 1), bgThreshold, maxChroma);
  }

  // 2. Border-starting 4-connected BFS flood fill
  const runBfs = (threshold: number, chroma: number): void => {
    while (head < tail) {
      const cur = queue[head++];
      const cy = (cur / width) | 0;
      const cx = cur - cy * width;

      if (cx > 0) trySeed(cur - 1, threshold, chroma);
      if (cx + 1 < width) trySeed(cur + 1, threshold, chroma);
      if (cy > 0) trySeed(cur - width, threshold, chroma);
      if (cy + 1 < height) trySeed(cur + width, threshold, chroma);
    }
  };

  runBfs(bgThreshold, maxChroma);

  // 2B. Optional enclosed white pockets (used ONLY for motorcycle spoke/frame gaps)
  if (removeEnclosed) {
    for (let idx = 0; idx < total; idx++) {
      if (bgMask[idx] !== 0) continue;
      const p = idx * 4;
      if (isNeutralWhite(rgba[p], rgba[p + 1], rgba[p + 2], enclosedThreshold, 16)) {
        bgMask[idx] = 1;
        queue[tail++] = idx;
        runBfs(bgThreshold, maxChroma);
      }
    }
  }

  // Clear alpha of all flooded background pixels
  let backgroundPixelsRemoved = 0;
  for (let idx = 0; idx < total; idx++) {
    if (bgMask[idx] === 1) {
      const p = idx * 4;
      rgba[p] = 0;
      rgba[p + 1] = 0;
      rgba[p + 2] = 0;
      rgba[p + 3] = 0;
      backgroundPixelsRemoved++;
    }
  }

  // 3. Anti-aliased edge de-fringing (de-matte 1-2px border halo against white)
  let defringedEdgePixels = 0;
  let edgeFrontier = new Uint8Array(bgMask);

  for (let pass = 0; pass < defringePasses; pass++) {
    const nextFrontier = new Uint8Array(edgeFrontier);
    const strength = pass === 0 ? 1.0 : 0.65;

    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const idx = row + x;
        if (edgeFrontier[idx] !== 0) continue;

        // Check if 8-adjacent to already-removed background or previous edge shell
        let touchesBg = false;
        const y0 = y > 0 ? y - 1 : 0;
        const y1 = y + 1 < height ? y + 1 : height - 1;
        const x0 = x > 0 ? x - 1 : 0;
        const x1 = x + 1 < width ? x + 1 : width - 1;
        for (let ny = y0; ny <= y1 && !touchesBg; ny++) {
          const nRow = ny * width;
          for (let nx = x0; nx <= x1; nx++) {
            if (edgeFrontier[nRow + nx] === 1) {
              touchesBg = true;
              break;
            }
          }
        }
        if (!touchesBg) continue;

        const p = idx * 4;
        const r = rgba[p];
        const g = rgba[p + 1];
        const b = rgba[p + 2];
        const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
        const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
        const chroma = maxC - minC;
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;

        // Only de-fringe bright/neutral anti-aliased white-blended outline pixels
        if (luma > 92 && chroma < 48) {
          // Estimate true dark-outline coverage blended over white (255)
          const rawAlpha = Math.max(0, Math.min(1, (248 - luma) / (248 - 42)));
          const blendedAlpha = 1 - (1 - rawAlpha) * strength;

          if (blendedAlpha <= 0.06) {
            rgba[p] = 0;
            rgba[p + 1] = 0;
            rgba[p + 2] = 0;
            rgba[p + 3] = 0;
            nextFrontier[idx] = 1;
            backgroundPixelsRemoved++;
          } else {
            // Un-premultiply color against pure white (255,255,255) to strip white fringe
            const invA = 1 / blendedAlpha;
            const bgContrib = (1 - blendedAlpha) * 255;
            rgba[p] = Math.max(0, Math.min(255, Math.round((r - bgContrib) * invA)));
            rgba[p + 1] = Math.max(0, Math.min(255, Math.round((g - bgContrib) * invA)));
            rgba[p + 2] = Math.max(0, Math.min(255, Math.round((b - bgContrib) * invA)));
            rgba[p + 3] = Math.max(0, Math.min(255, Math.round(blendedAlpha * 255)));
            nextFrontier[idx] = 1;
            defringedEdgePixels++;
          }
        }
      }
    }
    edgeFrontier = nextFrontier;
  }

  let opaqueForegroundPixels = 0;
  for (let idx = 0; idx < total; idx++) {
    if (rgba[idx * 4 + 3] > 200) opaqueForegroundPixels++;
  }

  return {
    backgroundPixelsRemoved,
    defringedEdgePixels,
    opaqueForegroundPixels,
  };
}

export interface OpaqueBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

/**
 * Computes the tight opaque bounding box (alpha >= alphaThreshold) of an RGBA buffer
 * so sprites such as the sprawled crashed rider can be anchored flush to the ground baseline.
 */
export function computeOpaqueBounds(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold = 32
): OpaqueBounds {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (rgba[(row + x) * 4 + 3] >= alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return {
      minX: 0,
      minY: 0,
      maxX: width - 1,
      maxY: height - 1,
      width,
      height,
      centerX: width * 0.5,
      centerY: height * 0.5,
    };
  }

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: bw,
    height: bh,
    centerX: (minX + maxX) * 0.5,
    centerY: (minY + maxY) * 0.5,
  };
}

export interface ExtractedWheelBuffer {
  rgba: Uint8ClampedArray;
  size: number;
  center: number;
  radiusPx: number;
}

/**
 * Reconstructs a clean, seamless 360-degree rotating knobby wheel sprite at full
 * native resolution from the unobstructed sectors of the front wheel, mirroring
 * the 180-degree opposite clean sector across the narrow upper-left fork-leg overlap.
 */
export function extractCleanWheelBuffer(
  bikeRgba: Uint8ClampedArray,
  bikeWidth: number,
  bikeHeight: number,
  geom: BikeBlueprintGeometry = BIKE_BLUEPRINT_GEOM
): ExtractedWheelBuffer {
  const radiusPx = geom.wheelRadiusPx;
  const pad = 8;
  const half = Math.ceil(radiusPx) + pad;
  const size = half * 2;
  const out = new Uint8ClampedArray(size * size * 4);

  const cx = geom.frontAxleX;
  const cy = geom.frontAxleY;
  const maxR = radiusPx + 4;
  const maxR2 = maxR * maxR;

  // Front fork lower leg enters from roughly (forkBootBottom -> frontAxle)
  const fx = geom.forkBootBottomX - cx;
  const fy = geom.forkBootBottomY - cy;
  const fLen = Math.hypot(fx, fy) || 1;
  const fux = fx / fLen;
  const fuy = fy / fLen;

  // Resolution-scaled fork corridor tolerance (works identically on 1376px and 2400px artwork)
  const resScale = Math.max(0.25, radiusPx / 311.5);
  const forkPerpTol = Math.max(14, 62 * resScale);
  const forkProjBack = Math.max(8, 28 * resScale);

  for (let y = 0; y < size; y++) {
    const dy = y - half;
    for (let x = 0; x < size; x++) {
      const dx = x - half;
      const dist2 = dx * dx + dy * dy;
      if (dist2 > maxR2) continue;

      // Detect whether (dx, dy) falls on the upper-left fork-leg corridor (plus mudguard/caliper)
      const proj = dx * fux + dy * fuy;
      const perp = Math.abs(-dx * fuy + dy * fux);
      const onForkCorridor = proj > -forkProjBack && proj < radiusPx + 14 && perp < forkPerpTol;
      // Also mirror the upper-left fork/caliper sector cleanly from its exact 180° opposite sector
      const angle = Math.atan2(dy, dx); // screen Y-down: -PI/2 is 12 o'clock, -2.03 is 10:30, PI is 9 o'clock
      const inOccludedArc =
        onForkCorridor || (angle > -2.92 && angle < -1.35) || angle > 2.45;

      // Sample cleanly from unobstructed sector, or exact 180° opposite clean sector!
      const sx = Math.round(inOccludedArc ? cx - dx : cx + dx);
      const sy = Math.round(inOccludedArc ? cy - dy : cy + dy);

      if (sx >= 0 && sx < bikeWidth && sy >= 0 && sy < bikeHeight) {
        const si = (sy * bikeWidth + sx) * 4;
        const di = (y * size + x) * 4;
        out[di] = bikeRgba[si];
        out[di + 1] = bikeRgba[si + 1];
        out[di + 2] = bikeRgba[si + 2];
        out[di + 3] = bikeRgba[si + 3];
      }
    }
  }

  return { rgba: out, size, center: half, radiusPx };
}

export interface SeparatedSuspensionLink {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  /** Pivot end (swingarm pivot or fork collar) in local buffer pixels. */
  pivotX: number;
  pivotY: number;
  /** Axle end in local buffer pixels. */
  axleX: number;
  axleY: number;
  /** Native distance in pixels between pivot and axle. */
  lengthPx: number;
}

function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { dist: number; t: number } {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2));
  const cx = ax + vx * t;
  const cy = ay + vy * t;
  return { dist: Math.hypot(px - cx, py - cy), t };
}

function extractCapsuleLink(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  halfWidthStart: number,
  halfWidthEnd: number
): SeparatedSuspensionLink {
  const pad = Math.ceil(Math.max(halfWidthStart, halfWidthEnd)) + 12;
  const minX = Math.max(0, Math.floor(Math.min(ax, bx) - pad));
  const maxX = Math.min(srcW - 1, Math.ceil(Math.max(ax, bx) + pad));
  const minY = Math.max(0, Math.floor(Math.min(ay, by) - pad));
  const maxY = Math.min(srcH - 1, Math.ceil(Math.max(ay, by) + pad));
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  const out = new Uint8ClampedArray(width * height * 4);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const { dist, t } = pointToSegmentDist(x, y, ax, ay, bx, by);
      const allowedR = halfWidthStart + (halfWidthEnd - halfWidthStart) * t;
      if (dist > allowedR + 2) continue;

      const si = (y * srcW + x) * 4;
      const a = srcRgba[si + 3];
      if (a === 0) continue;

      // Soft 2px outer feather on capsule mask edge
      const maskAlpha = dist <= allowedR ? 1 : Math.max(0, 1 - (dist - allowedR) / 2);
      const di = ((y - minY) * width + (x - minX)) * 4;
      out[di] = srcRgba[si];
      out[di + 1] = srcRgba[si + 1];
      out[di + 2] = srcRgba[si + 2];
      out[di + 3] = Math.round(a * maskAlpha);
    }
  }

  return {
    rgba: out,
    width,
    height,
    pivotX: ax - minX,
    pivotY: ay - minY,
    axleX: bx - minX,
    axleY: by - minY,
    lengthPx: Math.hypot(bx - ax, by - ay),
  };
}

export interface SeparatedBikeBuffers {
  chassisRgba: Uint8ClampedArray;
  wheel: ExtractedWheelBuffer;
  rearSwingarm: SeparatedSuspensionLink;
  frontForkLeg: SeparatedSuspensionLink;
}

/**
 * Separates the background-removed motorcycle into:
 * 1) Clean rotating wheel sprite (no fork/swingarm artifacts)
 * 2) Articulated rear swingarm & front lower fork leg sprites
 * 3) Chassis sprite with static wheels & moving lower links cleanly masked out
 *    while preserving the red rear side panel, fender, exhaust, engine, tank,
 *    seat, handlebars, fork accordion gaiter, and front mudguard.
 */
export function separateBikeLayers(
  bikeRgba: Uint8ClampedArray,
  width: number,
  height: number,
  geom: BikeBlueprintGeometry = BIKE_BLUEPRINT_GEOM
): SeparatedBikeBuffers {
  const wheel = extractCleanWheelBuffer(bikeRgba, width, height, geom);

  const resScale = Math.max(0.25, geom.wheelRadiusPx / 311.5);
  const swingarmHalfW = Math.round(42 * resScale);
  const forkHalfW = Math.round(42 * resScale);

  // Extract articulated rear swingarm (pivot -> rear axle)
  const rearSwingarm = extractCapsuleLink(
    bikeRgba,
    width,
    height,
    geom.swingarmPivotX,
    geom.swingarmPivotY,
    geom.rearAxleX,
    geom.rearAxleY,
    swingarmHalfW,
    Math.round(38 * resScale)
  );

  // Extract articulated front lower fork leg (USD fork collar -> front axle)
  const frontForkLeg = extractCapsuleLink(
    bikeRgba,
    width,
    height,
    geom.forkBootBottomX,
    geom.forkBootBottomY,
    geom.frontAxleX,
    geom.frontAxleY,
    forkHalfW,
    Math.round(40 * resScale)
  );

  // Clone bike buffer for chassis and cleanly mask out static wheel disks + moving lower links
  const chassisRgba = new Uint8ClampedArray(bikeRgba);
  const wheelMaskR = geom.wheelRadiusPx + Math.round(5 * resScale);
  const wheelMaskR2 = wheelMaskR * wheelMaskR;

  // Protect rear fender/side-panel/exhaust on Bike 1 (2400px) and exhaust header on Bike 2 (1376px)
  const isLegacyRedBike = geom.nativeWidth >= 2000;
  const isProtectedRearBody = (x: number, y: number): boolean => {
    if (isLegacyRedBike) {
      if (x >= 490 && x <= 685 && y <= 1142 && y >= 995) {
        const maxY = 1090 + (x - 515) * 0.42;
        if (y <= maxY) return true;
      }
      if (x >= 400 && x <= 990) {
        let curveY = 1000;
        if (x < 635) {
          curveY = 1015 + ((x - 400) / 235) * 35;
        } else if (x < 785) {
          curveY = 1050 + ((x - 635) / 150) * 172;
        } else {
          curveY = 1222;
        }
        if (y <= curveY) return true;
      }
      return false;
    }
    return (
      x >= geom.rearAxleX + geom.wheelRadiusPx * 0.56 &&
      x <= geom.swingarmPivotX &&
      y <= geom.rearAxleY - geom.wheelRadiusPx * 0.85
    );
  };

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      const p = idx * 4;
      if (chassisRgba[p + 3] === 0) continue;

      // 1. Mask static front wheel disk + static lower fork leg inside wheel zone
      const fdx = x - geom.frontAxleX;
      const fdy = y - geom.frontAxleY;
      if (fdx * fdx + fdy * fdy <= wheelMaskR2) {
        chassisRgba[p + 3] = 0;
        continue;
      }
      const forkDist = pointToSegmentDist(
        x,
        y,
        geom.forkBootBottomX + Math.round(6 * resScale),
        geom.forkBootBottomY + Math.round(10 * resScale),
        geom.frontAxleX,
        geom.frontAxleY
      );
      if (forkDist.t > 0.08 && forkDist.dist <= forkHalfW + 1) {
        chassisRgba[p + 3] = 0;
        continue;
      }

      // 2. Mask static rear wheel disk (protecting rear panel/muffler above)
      const rdx = x - geom.rearAxleX;
      const rdy = y - geom.rearAxleY;
      if (rdx * rdx + rdy * rdy <= wheelMaskR2 && !isProtectedRearBody(x, y)) {
        chassisRgba[p + 3] = 0;
        continue;
      }

      // 3. Mask static swingarm beam outside wheel disk so articulated swingarm doesn't double up
      const swDist = pointToSegmentDist(
        x,
        y,
        geom.swingarmPivotX - Math.round(12 * resScale),
        geom.swingarmPivotY + Math.round(3 * resScale),
        geom.rearAxleX,
        geom.rearAxleY
      );
      if (swDist.t > 0.05 && swDist.dist <= swingarmHalfW + 1 && !isProtectedRearBody(x, y)) {
        chassisRgba[p + 3] = 0;
      }
    }
  }

  return {
    chassisRgba,
    wheel,
    rearSwingarm,
    frontForkLeg,
  };
}
