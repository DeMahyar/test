import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIKE_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM,
  bikePixelToChassisLocal,
  computeCalibratedRiderHipLocal,
  computeOpaqueBounds,
  extractCleanWheelBuffer,
  removeWhiteBackgroundFloodFill,
} from './customSpriteProcessor';

function makeSolidWhiteBuffer(w: number, h: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  buf.fill(255);
  return buf;
}

function setPx(
  buf: Uint8ClampedArray,
  w: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a = 255
): void {
  const i = (y * w + x) * 4;
  buf[i] = r;
  buf[i + 1] = g;
  buf[i + 2] = b;
  buf[i + 3] = a;
}

test('border-starting BFS flood-fill removes outer white while keeping enclosed white eyes/shirt/sneakers 100% opaque', () => {
  const w = 32;
  const h = 32;
  const buf = makeSolidWhiteBuffer(w, h);

  // Draw a closed black cartoon outline square (8..23, 8..23) with pure-white interior (like eye/shirt/sneaker)
  for (let y = 8; y <= 23; y++) {
    for (let x = 8; x <= 23; x++) {
      const isBorder = x <= 10 || x >= 21 || y <= 10 || y >= 21;
      if (isBorder) {
        setPx(buf, w, x, y, 18, 18, 22, 255);
      } else {
        // Pure white enclosed interior (must stay 100% opaque!)
        setPx(buf, w, x, y, 255, 255, 255, 255);
      }
    }
  }

  // Add a 1px anti-aliased light-grey white halo pixel outside the outline at (7, 15)
  setPx(buf, w, 7, 15, 215, 215, 215, 255);

  const stats = removeWhiteBackgroundFloodFill(buf, w, h, {
    removeEnclosedWhitePockets: false,
    defringePasses: 2,
  });

  // Outer corner must be fully transparent
  assert.equal(buf[3], 0, 'outer corner alpha should be 0');
  // Black outline must remain opaque
  assert.equal(buf[(9 * w + 9) * 4 + 3], 255, 'thick black outline should remain opaque');
  // Enclosed pure-white interior MUST remain 100% opaque (zero holes!)
  for (let y = 11; y <= 20; y++) {
    for (let x = 11; x <= 20; x++) {
      const i = (y * w + x) * 4;
      assert.equal(buf[i + 3], 255, `enclosed white pixel (${x},${y}) must remain 100% opaque`);
      assert.equal(buf[i], 255);
    }
  }
  // White halo pixel at (7, 15) must be de-fringed (low alpha & darkened color, no bright white fringe)
  const haloIdx = (15 * w + 7) * 4;
  assert.ok(buf[haloIdx + 3] < 90, `halo pixel alpha should be softly reduced, got ${buf[haloIdx + 3]}`);
  assert.ok(buf[haloIdx] < 100, `halo pixel RGB should be de-matted dark, got ${buf[haloIdx]}`);
  assert.ok(stats.backgroundPixelsRemoved > 400);
});

test('removeEnclosedWhitePockets clears enclosed spoke gaps only when explicitly enabled', () => {
  const w = 24;
  const h = 24;
  const buf = makeSolidWhiteBuffer(w, h);

  // Closed black ring around an enclosed pure-white spoke pocket
  for (let y = 5; y <= 18; y++) {
    for (let x = 5; x <= 18; x++) {
      const isRing = x <= 7 || x >= 16 || y <= 7 || y >= 16;
      if (isRing) setPx(buf, w, x, y, 20, 20, 24, 255);
    }
  }

  removeWhiteBackgroundFloodFill(buf, w, h, {
    removeEnclosedWhitePockets: true,
    defringePasses: 1,
  });

  // Interior spoke pocket should now be transparent
  assert.equal(buf[(11 * w + 11) * 4 + 3], 0);
  // Black ring remains opaque
  assert.equal(buf[(6 * w + 10) * 4 + 3], 255);
});

test('extractCleanWheelBuffer reconstructs occluded fork-leg sector from unobstructed 180-degree opposite sector', () => {
  const w = 120;
  const h = 120;
  const buf = new Uint8ClampedArray(w * h * 4);
  const cx = 60;
  const cy = 60;
  const r = 40;

  // Paint dark tire ring (r=30..40)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d >= 30 && d <= r) {
        setPx(buf, w, x, y, 40, 42, 46, 255);
      }
    }
  }
  // Paint bright silver fork leg artifact on the upper-left sector (10:30 o'clock)
  for (let y = 20; y <= 55; y++) {
    for (let x = 35; x <= 55; x++) {
      setPx(buf, w, x, y, 200, 200, 205, 255);
    }
  }

  const wheel = extractCleanWheelBuffer(buf, w, h, {
    ...BIKE_BLUEPRINT_GEOM,
    frontAxleX: cx,
    frontAxleY: cy,
    forkBootBottomX: 44,
    forkBootBottomY: 22,
    wheelRadiusPx: r,
  });

  // Check point at 10:30 inside the wheel (r=35, dx=-18, dy=-30): should be dark tire (40), NOT silver fork (200)!
  const testX = wheel.center - 18;
  const testY = wheel.center - 30;
  const ti = (testY * wheel.size + testX) * 4;
  assert.equal(wheel.rgba[ti], 40, 'occluded upper-left sector must be reconstructed from clean tire');
  assert.equal(wheel.rgba[ti + 3], 255);
});

test('blueprint coordinate transform maps both motorcycle axles onto physics wheel positions and seats rider accurately', () => {
  const rearLocal = bikePixelToChassisLocal(BIKE_BLUEPRINT_GEOM.rearAxleX, BIKE_BLUEPRINT_GEOM.rearAxleY);
  const frontLocal = bikePixelToChassisLocal(BIKE_BLUEPRINT_GEOM.frontAxleX, BIKE_BLUEPRINT_GEOM.frontAxleY);

  // Wheelbase should match physics wheelbase (~1.535m) and axles should be level
  const wheelbase = frontLocal.x - rearLocal.x;
  assert.ok(Math.abs(wheelbase - 1.535) < 0.005, `wheelbase should be ~1.535m, got ${wheelbase}`);
  assert.ok(Math.abs(rearLocal.y - frontLocal.y) < 0.001, 'axles must be level');
  assert.ok(Math.abs(rearLocal.x - -0.7575) < 0.02, `rear axle X should align near -0.76m, got ${rearLocal.x}`);
  assert.ok(Math.abs(frontLocal.x - 0.7775) < 0.02, `front axle X should align near +0.78m, got ${frontLocal.x}`);

  // Rider hip pivot should sit squarely over the motocross saddle seat (x ~ -0.35..-0.28, y ~ +0.10..+0.25)
  const hip = computeCalibratedRiderHipLocal(BIKE_BLUEPRINT_GEOM, RIDER_BLUEPRINT_GEOM);
  assert.ok(hip.hipLocalX > -0.45 && hip.hipLocalX < -0.22, `hipLocalX expected on seat, got ${hip.hipLocalX}`);
  assert.ok(hip.hipLocalY > 0.08 && hip.hipLocalY < 0.28, `hipLocalY expected on seat, got ${hip.hipLocalY}`);
});

test('computeOpaqueBounds detects tight horizontal span and ground baseline of a sprawled sprite after BFS removal', () => {
  const w = 64;
  const h = 40;
  const buf = makeSolidWhiteBuffer(w, h);

  // Paint a wide horizontal sprawled silhouette (x: 6..58, y: 12..30) with white inner detail (undershirt/sneakers)
  for (let y = 12; y <= 30; y++) {
    for (let x = 6; x <= 58; x++) {
      const isBorder = x <= 8 || x >= 56 || y <= 14 || y >= 28;
      if (isBorder) {
        setPx(buf, w, x, y, 20, 20, 24, 255);
      } else {
        setPx(buf, w, x, y, 255, 255, 255, 255);
      }
    }
  }

  removeWhiteBackgroundFloodFill(buf, w, h, {
    removeEnclosedWhitePockets: false,
    defringePasses: 2,
  });

  const bounds = computeOpaqueBounds(buf, w, h);
  assert.equal(bounds.minX, 6);
  assert.equal(bounds.maxX, 58);
  assert.equal(bounds.minY, 12);
  assert.equal(bounds.maxY, 30);
  assert.equal(bounds.width, 53);
  assert.equal(bounds.height, 19);
  assert.equal(bounds.centerX, 32);
  assert.equal(bounds.centerY, 21);
});

