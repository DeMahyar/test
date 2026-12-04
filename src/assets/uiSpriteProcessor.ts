/**
 * Lossless full-resolution UI sprite-sheet processor.
 * Pure TypedArray algorithms (zero DOM dependency) for:
 *  - Border-starting BFS white-background removal (zero internal holes)
 *  - Connected-component bounding-box segmentation
 *  - Zero-shift 2-state pedal frame normalization (locked centerX & bottomY)
 *  - Speedometer needle pivot-cap detection & speed-to-angle mapping
 */

import {
  removeWhiteBackgroundFloodFill,
  type FloodFillOptions,
  type FloodFillStats,
} from './customSpriteProcessor';

export interface RgbaBuffer {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface SpriteBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  pixelCount: number;
}

export interface SegmentOptions {
  /** Minimum alpha value to treat a pixel as foreground (default 20). */
  alphaThreshold?: number;
  /** Minimum pixel count to retain a component (filters dust speckles, default 400). */
  minPixels?: number;
  /** Row grouping vertical tolerance in pixels for reading-order sort (default 110). */
  rowTolerancePx?: number;
  /** Optional proximity gap to merge nearby fragments belonging to one icon (default 0). */
  mergeGapPx?: number;
}

export interface NormalizedPedalPair {
  normal: RgbaBuffer;
  pressed: RgbaBuffer;
  width: number;
  height: number;
  /** Shared horizontal center anchor in output pixel coordinates. */
  anchorCenterX: number;
  /** Shared bottom edge anchor in output pixel coordinates. */
  anchorBottomY: number;
  normalOffsetX: number;
  normalOffsetY: number;
  pressedOffsetX: number;
  pressedOffsetY: number;
}

export interface NeedlePivotMetrics {
  pivotX: number;
  pivotY: number;
  pivotNormX: number;
  pivotNormY: number;
  capRadiusPx: number;
}

/**
 * Strips solid white outer background from a UI sprite sheet at full native
 * resolution using border-starting BFS flood-fill + anti-aliased edge de-fringing.
 * Always keeps `removeEnclosedWhitePockets: false` so internal cream-white icons,
 * metallic highlights, and speedometer gauge markings remain 100% opaque.
 */
export function removeUiSheetWhiteBackground(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: Omit<FloodFillOptions, 'removeEnclosedWhitePockets'> = {}
): FloodFillStats {
  return removeWhiteBackgroundFloodFill(rgba, width, height, {
    bgThreshold: options.bgThreshold ?? 234,
    maxChroma: options.maxChroma ?? 24,
    defringePasses: options.defringePasses ?? 2,
    removeEnclosedWhitePockets: false,
  });
}

function boxesWithinGap(a: SpriteBox, b: SpriteBox, gap: number): boolean {
  return !(
    a.maxX + gap < b.minX ||
    b.maxX + gap < a.minX ||
    a.maxY + gap < b.minY ||
    b.maxY + gap < a.minY
  );
}

/**
 * Finds all distinct non-transparent sprites on a processed RGBA sprite sheet
 * via 4-connected component labeling, optionally merging close fragments, and
 * returns bounding boxes sorted in deterministic reading order.
 */
export function segmentConnectedSprites(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: SegmentOptions = {}
): SpriteBox[] {
  const alphaThreshold = options.alphaThreshold ?? 20;
  const minPixels = options.minPixels ?? 400;
  const rowTolerancePx = options.rowTolerancePx ?? 110;
  const mergeGapPx = options.mergeGapPx ?? 0;

  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const rawBoxes: SpriteBox[] = [];

  for (let i = 0; i < total; i++) {
    if (visited[i] !== 0) continue;
    if (rgba[i * 4 + 3] <= alphaThreshold) continue;

    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let pixelCount = 0;

    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    while (head < tail) {
      const cur = queue[head++];
      const cy = (cur / width) | 0;
      const cx = cur - cy * width;

      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
      pixelCount++;

      if (cx > 0) {
        const ni = cur - 1;
        if (visited[ni] === 0 && rgba[ni * 4 + 3] > alphaThreshold) {
          visited[ni] = 1;
          queue[tail++] = ni;
        }
      }
      if (cx + 1 < width) {
        const ni = cur + 1;
        if (visited[ni] === 0 && rgba[ni * 4 + 3] > alphaThreshold) {
          visited[ni] = 1;
          queue[tail++] = ni;
        }
      }
      if (cy > 0) {
        const ni = cur - width;
        if (visited[ni] === 0 && rgba[ni * 4 + 3] > alphaThreshold) {
          visited[ni] = 1;
          queue[tail++] = ni;
        }
      }
      if (cy + 1 < height) {
        const ni = cur + width;
        if (visited[ni] === 0 && rgba[ni * 4 + 3] > alphaThreshold) {
          visited[ni] = 1;
          queue[tail++] = ni;
        }
      }
    }

    if (pixelCount >= minPixels) {
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      rawBoxes.push({
        minX,
        minY,
        maxX,
        maxY,
        width: bw,
        height: bh,
        centerX: (minX + maxX) * 0.5,
        centerY: (minY + maxY) * 0.5,
        pixelCount,
      });
    }
  }

  let boxes = rawBoxes;
  if (mergeGapPx > 0 && boxes.length > 1) {
    let merged = true;
    while (merged) {
      merged = false;
      outer: for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          if (boxesWithinGap(boxes[i], boxes[j], mergeGapPx)) {
            const a = boxes[i];
            const b = boxes[j];
            const minX = Math.min(a.minX, b.minX);
            const minY = Math.min(a.minY, b.minY);
            const maxX = Math.max(a.maxX, b.maxX);
            const maxY = Math.max(a.maxY, b.maxY);
            boxes[i] = {
              minX,
              minY,
              maxX,
              maxY,
              width: maxX - minX + 1,
              height: maxY - minY + 1,
              centerX: (minX + maxX) * 0.5,
              centerY: (minY + maxY) * 0.5,
              pixelCount: a.pixelCount + b.pixelCount,
            };
            boxes.splice(j, 1);
            merged = true;
            break outer;
          }
        }
      }
    }
  }

  boxes.sort((a, b) => {
    if (Math.abs(a.minY - b.minY) > rowTolerancePx) {
      return a.minY - b.minY;
    }
    return a.minX - b.minX;
  });

  return boxes;
}

/**
 * Losslessly crops a bounding box region out of a full-resolution RGBA buffer.
 */
export function cropSpriteBuffer(
  srcRgba: Uint8ClampedArray,
  srcWidth: number,
  srcHeight: number,
  box: SpriteBox,
  padPx = 2
): RgbaBuffer {
  const x0 = Math.max(0, box.minX - padPx);
  const y0 = Math.max(0, box.minY - padPx);
  const x1 = Math.min(srcWidth - 1, box.maxX + padPx);
  const y1 = Math.min(srcHeight - 1, box.maxY + padPx);
  const outW = Math.max(1, x1 - x0 + 1);
  const outH = Math.max(1, y1 - y0 + 1);
  const out = new Uint8ClampedArray(outW * outH * 4);

  for (let y = 0; y < outH; y++) {
    const srcStart = ((y0 + y) * srcWidth + x0) * 4;
    const dstStart = y * outW * 4;
    out.set(srcRgba.subarray(srcStart, srcStart + outW * 4), dstStart);
  }

  return { rgba: out, width: outW, height: outH };
}

/**
 * Normalizes the cropped Normal (Left) and Pressed (Right) frames of a 2-state
 * pedal into identical pixel dimensions aligned strictly to the exact same
 * horizontal center (centerX) and bottom edge (bottomY). Swapping frames on
 * pointerdown/keydown happens strictly in-place with zero horizontal or vertical jump.
 */
export function normalizeTwoStatePedalFrames(
  normal: RgbaBuffer,
  pressed: RgbaBuffer
): NormalizedPedalPair {
  const outW = Math.max(normal.width, pressed.width);
  const outH = Math.max(normal.height, pressed.height);

  const blitAligned = (src: RgbaBuffer): { buf: RgbaBuffer; offsetX: number; offsetY: number } => {
    const out = new Uint8ClampedArray(outW * outH * 4);
    const offsetX = Math.round((outW - src.width) * 0.5);
    const offsetY = outH - src.height;

    for (let y = 0; y < src.height; y++) {
      const dstY = offsetY + y;
      if (dstY < 0 || dstY >= outH) continue;
      const srcRowStart = y * src.width * 4;
      const dstRowStart = (dstY * outW + offsetX) * 4;
      out.set(src.rgba.subarray(srcRowStart, srcRowStart + src.width * 4), dstRowStart);
    }

    return {
      buf: { rgba: out, width: outW, height: outH },
      offsetX,
      offsetY,
    };
  };

  const normPlaced = blitAligned(normal);
  const pressPlaced = blitAligned(pressed);

  return {
    normal: normPlaced.buf,
    pressed: pressPlaced.buf,
    width: outW,
    height: outH,
    anchorCenterX: outW * 0.5,
    anchorBottomY: outH,
    normalOffsetX: normPlaced.offsetX,
    normalOffsetY: normPlaced.offsetY,
    pressedOffsetX: pressPlaced.offsetX,
    pressedOffsetY: pressPlaced.offsetY,
  };
}

/**
 * Detects the geometric center of the circular pivot cap at the bottom of a
 * vertical speedometer needle sprite so CSS `transform-origin` pins the cap
 * dead-center (`50% 50%`) on the speedometer dial.
 */
export function detectNeedlePivotCap(needle: RgbaBuffer): NeedlePivotMetrics {
  const { rgba, width, height } = needle;
  const scanStartY = Math.floor(height * 0.72);

  let capMinX = width;
  let capMaxX = 0;
  let capMinY = height;
  let capMaxY = 0;
  let found = false;

  for (let y = scanStartY; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const a = rgba[(row + x) * 4 + 3];
      if (a > 160) {
        if (x < capMinX) capMinX = x;
        if (x > capMaxX) capMaxX = x;
        if (y < capMinY) capMinY = y;
        if (y > capMaxY) capMaxY = y;
        found = true;
      }
    }
  }

  if (!found || capMaxX <= capMinX) {
    const fallbackX = width * 0.5;
    const fallbackY = height - width * 0.5;
    return {
      pivotX: fallbackX,
      pivotY: Math.max(0, fallbackY),
      pivotNormX: fallbackX / Math.max(1, width),
      pivotNormY: Math.max(0, fallbackY) / Math.max(1, height),
      capRadiusPx: width * 0.5,
    };
  }

  const capDiameter = capMaxX - capMinX + 1;
  const capRadiusPx = capDiameter * 0.5;
  const pivotX = (capMinX + capMaxX) * 0.5;
  // Circular cap touches capMaxY at the bottom, so its geometric center sits capRadiusPx above capMaxY
  const pivotY = Math.max(capMinY, Math.min(capMaxY, capMaxY - capRadiusPx + 0.5));

  return {
    pivotX,
    pivotY,
    pivotNormX: pivotX / width,
    pivotNormY: pivotY / height,
    capRadiusPx,
  };
}

/**
 * Maps live vehicle speed (km/h) smoothly to the speedometer needle rotation
 * angle in degrees. The dial's green-to-amber-to-red arc spans from -90°
 * (9 o'clock, 0 km/h) through 0° (12 o'clock) to +90° (3 o'clock, max speed).
 */
export function speedToNeedleAngleDeg(
  speedKmh: number,
  maxSpeedKmh = 120,
  minAngleDeg = -90,
  maxAngleDeg = 90
): number {
  if (!Number.isFinite(speedKmh) || maxSpeedKmh <= 0) return minAngleDeg;
  const ratio = Math.max(0, Math.min(1, speedKmh / maxSpeedKmh));
  return minAngleDeg + ratio * (maxAngleDeg - minAngleDeg);
}

/**
 * Formats elapsed run time in seconds as fixed-width MM:SS for the Top-Center stopwatch capsule.
 */
export function formatRunTimer(elapsedSec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(elapsedSec) ? elapsedSec : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
