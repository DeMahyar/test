import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDetachedRiderBody,
  getVisibleWorldGrassTufts,
  SPRAWLED_RIDER_HALF_HEIGHT_M,
  stepDetachedRiderBody,
  stepRiderVisualLeanRad,
} from './riderMotion';

test('stepRiderVisualLeanRad leans backward (-5° to -10°) on ground acceleration and forward on braking', () => {
  const DEG = Math.PI / 180;
  let lean = 0;

  for (let i = 0; i < 48; i++) {
    lean = stepRiderVisualLeanRad({
      throttle: 1,
      brake: 0,
      grounded: true,
      forwardAccelMps2: 5.0,
      currentLeanRad: lean,
      dt: 1 / 60,
    });
  }
  const accelDeg = lean / DEG;
  assert.ok(
    accelDeg <= -5.0 && accelDeg >= -10.0,
    `Expected backward inertia lean between -5° and -10°, got ${accelDeg.toFixed(2)}°`
  );

  for (let i = 0; i < 48; i++) {
    lean = stepRiderVisualLeanRad({
      throttle: 0,
      brake: 1,
      grounded: true,
      forwardAccelMps2: -4.0,
      currentLeanRad: lean,
      dt: 1 / 60,
    });
  }
  const brakeDeg = lean / DEG;
  assert.ok(
    brakeDeg >= 5.0 && brakeDeg <= 9.0,
    `Expected forward brake lean between +5° and +9°, got ${brakeDeg.toFixed(2)}°`
  );
});

test('detached rider launches off motorcycle, slides on sloped road without sinking, and aligns flat to slope', () => {
  // Uphill slope of ~16.7 degrees (tan(slope) = 0.30)
  const slopeFn = (wx: number) => wx * 0.3;
  const expectedSlopeRad = Math.atan(0.3);

  const body = createDetachedRiderBody(10, slopeFn(10) + 1.0, 9.5, 0.4, 0.8, -2.5, slopeFn(10));
  const startX = body.x;
  const startY = body.y;
  let maxY = body.y;
  let maxClearance = 0;

  // Simulate 3.5 seconds so Jamshid launches, bounces, slides, and settles flat onto the slope
  for (let i = 0; i < 210; i++) {
    stepDetachedRiderBody(body, 1 / 60, 9.81, slopeFn);
    const groundY = slopeFn(body.x);
    const clearance = body.y - groundY;
    if (body.y > maxY) maxY = body.y;
    if (clearance > maxClearance) maxClearance = clearance;
    assert.ok(
      clearance >= SPRAWLED_RIDER_HALF_HEIGHT_M - 0.01,
      `Rider must never sink below sloped road surface (clearance=${clearance.toFixed(3)}m)`
    );
  }

  assert.ok(maxY > startY + 0.45, `Rider visibly ejects upward off bike (dy=${(maxY - startY).toFixed(2)}m)`);
  assert.ok(maxClearance > 1.0, `Rider maintains clear separation above rising uphill road (peak clearance=${maxClearance.toFixed(2)}m)`);
  assert.ok(body.x > startX + 2.0, `Rider carries forward momentum along road (dx=${(body.x - startX).toFixed(2)}m)`);
  assert.equal(body.grounded, true, 'Rider comes to rest grounded on the road surface');

  const slopeDiffDeg = (Math.abs(body.angle - expectedSlopeRad) * 180) / Math.PI;
  assert.ok(
    slopeDiffDeg < 2.5,
    `Rider aligns flat to terrain tangent slope within 2.5° (diff=${slopeDiffDeg.toFixed(2)}°)`
  );
});

test('world-space grass tufts remain strictly stationary as camera scrolls across terrain', () => {
  const frameA = getVisibleWorldGrassTufts(10.0, 26.0);
  const frameB = getVisibleWorldGrassTufts(11.37, 27.37);

  const mapA = new Map(frameA.map((t) => [t.id, t.worldX]));
  let sharedCount = 0;
  for (const tuft of frameB) {
    if (mapA.has(tuft.id)) {
      sharedCount++;
      assert.equal(
        tuft.worldX,
        mapA.get(tuft.id),
        `Grass tuft #${tuft.id} must stay anchored at identical worldX regardless of camera scroll`
      );
    }
  }
  assert.ok(sharedCount >= 5, `Expected overlapping world-space tufts (got ${sharedCount})`);
});
