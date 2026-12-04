import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cropSpriteBuffer,
  detectNeedlePivotCap,
  formatRunTimer,
  normalizeTwoStatePedalFrames,
  removeUiSheetWhiteBackground,
  segmentConnectedSprites,
  speedToNeedleAngleDeg,
  type RgbaBuffer,
} from './uiSpriteProcessor';

function createSolidWhiteSheet(w: number, h: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = 255;
    buf[i * 4 + 1] = 255;
    buf[i * 4 + 2] = 255;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

function paintRect(
  rgba: Uint8ClampedArray,
  w: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r: number,
  g: number,
  b: number,
  a = 255
): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const p = (y * w + x) * 4;
      rgba[p] = r;
      rgba[p + 1] = g;
      rgba[p + 2] = b;
      rgba[p + 3] = a;
    }
  }
}

test('border-starting BFS removes outer white background while preserving internal cream-white icon pixels', () => {
  const w = 40;
  const h = 40;
  const sheet = createSolidWhiteSheet(w, h);

  // Dark warm-charcoal button frame with pure-white/cream icon inside
  paintRect(sheet, w, 6, 6, 33, 33, 42, 36, 31, 255);
  paintRect(sheet, w, 14, 14, 25, 25, 252, 248, 240, 255); // enclosed bright cream icon

  removeUiSheetWhiteBackground(sheet, w, h);

  // Outer corner must be 100% transparent
  assert.equal(sheet[3], 0);
  assert.equal(sheet[((h - 1) * w + (w - 1)) * 4 + 3], 0);

  // Enclosed bright cream icon center MUST remain 100% opaque (zero internal holes!)
  const centerAlpha = sheet[(20 * w + 20) * 4 + 3];
  assert.equal(centerAlpha, 255);
});

test('connected bounding-box segmentation isolates multiple sprites in reading order', () => {
  const w = 120;
  const h = 80;
  const sheet = createSolidWhiteSheet(w, h);

  // Row 1: two square buttons
  paintRect(sheet, w, 8, 8, 32, 32, 50, 44, 40, 255);
  paintRect(sheet, w, 60, 10, 86, 34, 228, 174, 77, 255);
  // Row 2: one wide button
  paintRect(sheet, w, 20, 50, 96, 70, 46, 189, 131, 255);

  removeUiSheetWhiteBackground(sheet, w, h, { defringePasses: 0 });
  const boxes = segmentConnectedSprites(sheet, w, h, { minPixels: 100, rowTolerancePx: 15 });

  assert.equal(boxes.length, 3);
  assert.equal(boxes[0].minX, 8);
  assert.equal(boxes[1].minX, 60);
  assert.equal(boxes[2].minY, 50);
  assert.equal(boxes[2].width, 77);
});

test('normalizeTwoStatePedalFrames guarantees identical dimensions and locked centerX / bottomY', () => {
  // Simulate Gas pedal: Normal is taller (100x180), Pressed is compressed vertically (98x160)
  const normal: RgbaBuffer = {
    width: 100,
    height: 180,
    rgba: new Uint8ClampedArray(100 * 180 * 4),
  };
  const pressed: RgbaBuffer = {
    width: 98,
    height: 160,
    rgba: new Uint8ClampedArray(98 * 160 * 4),
  };
  // Fill opaque bottom center marker in both frames
  paintRect(normal.rgba, 100, 0, 0, 99, 179, 80, 75, 70, 255);
  paintRect(pressed.rgba, 98, 0, 0, 97, 159, 60, 140, 80, 255);

  const pair = normalizeTwoStatePedalFrames(normal, pressed);

  // Identical output pixel dimensions
  assert.equal(pair.normal.width, pair.pressed.width);
  assert.equal(pair.normal.height, pair.pressed.height);
  assert.equal(pair.width, 100);
  assert.equal(pair.height, 180);

  // Bottom row of BOTH frames must be opaque (strictly aligned to bottomY)
  const normalBottomCenterAlpha = pair.normal.rgba[((179 * 100) + 50) * 4 + 3];
  const pressedBottomCenterAlpha = pair.pressed.rgba[((179 * 100) + 50) * 4 + 3];
  assert.equal(normalBottomCenterAlpha, 255);
  assert.equal(pressedBottomCenterAlpha, 255);

  // Top rows of Pressed frame are transparent padding (top depresses downward, bottom stays locked!)
  const pressedTopCenterAlpha = pair.pressed.rgba[(5 * 100 + 50) * 4 + 3];
  assert.equal(pressedTopCenterAlpha, 0);
  assert.equal(pair.pressedOffsetY, 20);
  assert.equal(pair.pressedOffsetX, 1);
});

test('detectNeedlePivotCap locates exact center of circular pivot cap at needle base', () => {
  const w = 40;
  const h = 200;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Thin tapered shaft from y=0..160
  paintRect(rgba, w, 17, 0, 22, 165, 240, 190, 60, 255);
  // Circular pivot cap centered at (19.5, 180) with radius 18 (spanning x=2..37, y=162..198)
  const cx = 19.5;
  const cy = 180;
  const r = 18;
  for (let y = 160; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
        const p = (y * w + x) * 4;
        rgba[p] = 35;
        rgba[p + 1] = 30;
        rgba[p + 2] = 28;
        rgba[p + 3] = 255;
      }
    }
  }

  const pivot = detectNeedlePivotCap({ rgba, width: w, height: h });
  assert.ok(Math.abs(pivot.pivotX - 19.5) <= 1.0, `pivotX=${pivot.pivotX}`);
  assert.ok(Math.abs(pivot.pivotY - 180) <= 1.5, `pivotY=${pivot.pivotY}`);
  assert.ok(pivot.pivotNormY > 0.85 && pivot.pivotNormY < 0.95);
});

test('speedToNeedleAngleDeg and formatRunTimer clamp and format cleanly', () => {
  assert.equal(speedToNeedleAngleDeg(0, 120), -90);
  assert.equal(speedToNeedleAngleDeg(60, 120), 0);
  assert.equal(speedToNeedleAngleDeg(120, 120), 90);
  assert.equal(speedToNeedleAngleDeg(200, 120), 90);
  assert.equal(speedToNeedleAngleDeg(-10, 120), -90);

  assert.equal(formatRunTimer(0), '00:00');
  assert.equal(formatRunTimer(65.9), '01:05');
  assert.equal(formatRunTimer(-4), '00:00');
});

test('cropSpriteBuffer preserves exact pixels without scaling', () => {
  const w = 20;
  const h = 20;
  const sheet = createSolidWhiteSheet(w, h);
  paintRect(sheet, w, 5, 6, 12, 14, 180, 90, 30, 255);
  removeUiSheetWhiteBackground(sheet, w, h, { defringePasses: 0 });
  const boxes = segmentConnectedSprites(sheet, w, h, { minPixels: 10 });
  assert.equal(boxes.length, 1);
  const cropped = cropSpriteBuffer(sheet, w, h, boxes[0], 0);
  assert.equal(cropped.width, 8);
  assert.equal(cropped.height, 9);
  assert.equal(cropped.rgba[0], 180);
  assert.equal(cropped.rgba[1], 90);
  assert.equal(cropped.rgba[2], 30);
  assert.equal(cropped.rgba[3], 255);
});
