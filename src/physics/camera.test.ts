import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRASH_INITIAL_TRAUMA,
  stepSmoothCamera,
  type CameraFollowConfig,
  type CameraPose,
} from './camera';

const CFG: CameraFollowConfig = {
  lookAheadBaseM: 2.0,
  lookAheadMaxExtraM: 2.5,
  verticalOffsetM: 0.55,
  baseZoom: 76,
  minZoom: 58,
  maxSpeedZoomOut: 14,
  anchorXFrac: 0.34,
  anchorYFrac: 0.56,
};

test('Crash camera uses bounded smooth damped shake without violent jitter', () => {
  const cam: CameraPose = { x: 10, y: 2, zoom: 74, shakeX: 0, shakeY: 0 };
  let trauma = CRASH_INITIAL_TRAUMA;
  let maxShake = 0;
  let maxStepDeltaX = 0;
  let prevShakeX = 0;

  for (let i = 0; i < 60; i++) {
    const t = i / 60;
    const prevX = cam.x;
    const res = stepSmoothCamera(cam, {
      dt: 1 / 60,
      elapsedSec: t,
      crashed: true,
      speedKmh: 18 * Math.max(0, 1 - t),
      airTimeSec: 0,
      chassisX: 10 + t * 2,
      chassisY: 1.5,
      // Simulate ragdoll bouncing up/down slightly
      torsoX: 10 + t * 2.4,
      torsoY: 1.5 + Math.abs(Math.sin(t * 14)) * 0.6,
      trauma,
      cfg: CFG,
    });
    trauma = res.nextTrauma;
    maxShake = Math.max(maxShake, Math.hypot(cam.shakeX, cam.shakeY));
    maxStepDeltaX = Math.max(maxStepDeltaX, Math.abs(cam.x - prevX));
    // Shake must evolve smoothly without wild frame-to-frame sign inversions
    if (i > 0) {
      assert.ok(
        Math.abs(cam.shakeX - prevShakeX) < 1.2,
        `shakeX jumped too sharply (${Math.abs(cam.shakeX - prevShakeX).toFixed(2)}px)`
      );
    }
    prevShakeX = cam.shakeX;
  }

  assert.ok(maxShake <= 1.2, `crash shake should stay subtle (<= 1.2px, got ${maxShake.toFixed(2)}px)`);
  assert.ok(maxStepDeltaX < 0.2, `camera X motion must stay smooth (max step ${maxStepDeltaX.toFixed(3)}m)`);
  assert.equal(trauma, 0, 'crash trauma fully decays within 1 second');
  assert.equal(cam.shakeX, 0);
  assert.equal(cam.shakeY, 0);
});
