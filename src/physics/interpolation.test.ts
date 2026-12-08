import test from 'node:test';
import assert from 'node:assert/strict';
import {
  lerpAngleShortest,
  lerpBodyPose,
  localToWorldPose,
} from './interpolation';
import { MotorcycleWorld } from './motorcycleWorld';
import { DEFAULT_PHYSICS_CONFIG } from './types';

test('lerpAngleShortest crosses the +/-PI boundary smoothly without snapping', () => {
  const prev = Math.PI - 0.1;
  const curr = -Math.PI + 0.1;
  const mid = lerpAngleShortest(prev, curr, 0.5);
  // Midpoint between +3.04 and -3.04 across PI is ~PI (distance ~0 from PI, NOT 0)
  const distToPi = Math.abs(Math.abs(mid) - Math.PI);
  assert.ok(distToPi < 1e-5, `expected angle near PI, got ${mid}`);
});

test('lerpBodyPose and localToWorldPose preserve rigid attachment between frames', () => {
  const p0 = { x: 1, y: 2, angle: 0 };
  const p1 = { x: 3, y: 4, angle: Math.PI / 2 };
  const mid = lerpBodyPose(p0, p1, 0.5);
  assert.ok(Math.abs(mid.x - 2) < 1e-6);
  assert.ok(Math.abs(mid.y - 3) < 1e-6);
  assert.ok(Math.abs(mid.angle - Math.PI / 4) < 1e-6);

  const worldPt = localToWorldPose({ x: 10, y: 5, angle: Math.PI / 2 }, { x: 1, y: 0 });
  assert.ok(Math.abs(worldPt.x - 10) < 1e-6);
  assert.ok(Math.abs(worldPt.y - 6) < 1e-6);
});

test('MotorcycleWorld.getInterpolatedRenderSnapshot produces smooth intermediate transforms', () => {
  const sim = new MotorcycleWorld(DEFAULT_PHYSICS_CONFIG, 'countryside');
  for (let i = 0; i < 40; i++) {
    sim.step(1 / 60, { throttle: 1, brake: 0, lean: -1, pump: false });
  }
  const snap0 = sim.getInterpolatedRenderSnapshot(0, false);
  const snapHalf = sim.getInterpolatedRenderSnapshot(0.5, false);
  const snap1 = sim.getInterpolatedRenderSnapshot(1, false);

  assert.ok(snap1.chassisPos.x > snap0.chassisPos.x, 'bike moved forward during physics step');
  assert.ok(
    snapHalf.chassisPos.x > snap0.chassisPos.x && snapHalf.chassisPos.x < snap1.chassisPos.x,
    `alpha=0.5 must sit strictly between prev (${snap0.chassisPos.x}) and curr (${snap1.chassisPos.x})`
  );
  const expectedMidX = (snap0.chassisPos.x + snap1.chassisPos.x) * 0.5;
  assert.ok(Math.abs(snapHalf.chassisPos.x - expectedMidX) < 1e-5);
});
