import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialDeathAnimState,
  stepDeathAnimState,
  triggerDeathAnim,
} from './deathAnimation';
import { MotorcycleWorld } from './motorcycleWorld';
import { DEFAULT_PHYSICS_CONFIG } from './types';
import { evaluateArcadeTerrainY } from './terrain';

test('Death State Machine transitions cleanly through all phases and triggers only once', () => {
  const s = createInitialDeathAnimState();
  assert.equal(s.phase, 'Alive');
  assert.equal(s.readyForGameOver, false);

  assert.equal(triggerDeathAnim(s), true);
  assert.equal(s.phase, 'CrashTriggered');
  // Duplicate trigger must be ignored
  assert.equal(triggerDeathAnim(s), false);

  // Step through ImpactReaction (0.14s)
  for (let i = 0; i < 6; i++) {
    stepDeathAnimState(s, {
      dt: 1 / 60,
      anyBodyGrounded: false,
      newImpactSpeedMps: 0,
      bodyLinearSpeedMps: 6.5,
      bodyAngularSpeedRadSec: 4.0,
    });
  }
  assert.equal(s.phase, 'ImpactReaction');
  assert.ok(s.timeScale < 1.0, 'brief slow-mo should be active during impact reaction');

  // Finish ImpactReaction -> Falling
  for (let i = 0; i < 6; i++) {
    stepDeathAnimState(s, {
      dt: 1 / 60,
      anyBodyGrounded: false,
      newImpactSpeedMps: 0,
      bodyLinearSpeedMps: 7.2,
      bodyAngularSpeedRadSec: 3.5,
    });
  }
  assert.equal(s.phase, 'Falling');

  // Hit ground -> GroundContact
  stepDeathAnimState(s, {
    dt: 1 / 60,
    anyBodyGrounded: true,
    newImpactSpeedMps: 5.2,
    bodyLinearSpeedMps: 4.5,
    bodyAngularSpeedRadSec: 2.5,
  });
  assert.equal(s.phase, 'GroundContact');
  assert.equal(s.impactCount, 1);

  // Slide down into Settling -> DeathComplete
  for (let i = 0; i < 110; i++) {
    stepDeathAnimState(s, {
      dt: 1 / 60,
      anyBodyGrounded: true,
      newImpactSpeedMps: 0,
      bodyLinearSpeedMps: i < 20 ? 1.2 : 0.12,
      bodyAngularSpeedRadSec: i < 20 ? 1.1 : 0.15,
    });
    if (s.phase === 'DeathComplete') break;
  }
  assert.equal(s.phase, 'DeathComplete');
  assert.equal(s.readyForGameOver, true);
  assert.equal(s.timeScale, 1.0);
  assert.ok(s.elapsedSec >= 1.35 && s.elapsedSec <= 2.4);
});

test('Death State Machine enforces safety completion cap even on endless steep slope slide', () => {
  const s = createInitialDeathAnimState();
  triggerDeathAnim(s);
  for (let i = 0; i < 200; i++) {
    stepDeathAnimState(s, {
      dt: 1 / 60,
      anyBodyGrounded: true,
      newImpactSpeedMps: 0,
      bodyLinearSpeedMps: 4.0,
      bodyAngularSpeedRadSec: 2.0,
    });
  }
  assert.equal(s.phase, 'DeathComplete');
  assert.equal(s.readyForGameOver, true);
});

test('MotorcycleWorld spawns full bilateral 11-body ragdoll that separates, stays above terrain, and settles to DeathComplete', () => {
  const world = new MotorcycleWorld(DEFAULT_PHYSICS_CONFIG, 'countryside');
  const neutral = { throttle: 0, brake: 0, lean: 0, pump: false };
  const gas = { throttle: 1, brake: 0, lean: -1, pump: false };

  // Build speed for 2 seconds
  for (let i = 0; i < 120; i++) {
    world.step(1 / 60, gas);
  }
  const beforeSnap = world.getRenderSnapshot(false);
  assert.equal(beforeSnap.crashed, false);
  assert.equal(beforeSnap.deathAnim.phase, 'Alive');

  // Trigger crash ejection at speed
  world.triggerRagdollBailout();
  const initialCrashSnap = world.getRenderSnapshot(false);
  assert.equal(initialCrashSnap.crashed, true);
  assert.ok(initialCrashSnap.ragdollLimbs, 'ragdoll limbs must be spawned');
  assert.ok(initialCrashSnap.ragdollLimbs.upperArm && initialCrashSnap.ragdollLimbs.leftUpperArm, 'both near & far arms must exist');
  assert.ok(initialCrashSnap.ragdollLimbs.thigh && initialCrashSnap.ragdollLimbs.leftThigh, 'both near & far legs must exist');

  // Step 2.6 seconds of ragdoll tumble & settle
  let maxSeparation = 0;
  let limbMoved = false;
  const initArmAngle = initialCrashSnap.ragdollLimbs.upperArm.angle;
  for (let i = 0; i < 160; i++) {
    world.step(1 / 60, neutral);
    const snap = world.getRenderSnapshot(false);
    assert.ok(Number.isFinite(snap.torsoPos.x) && Number.isFinite(snap.torsoPos.y), 'torso must remain finite');
    assert.ok(Number.isFinite(snap.headPos.x) && Number.isFinite(snap.headPos.y), 'head must remain finite');

    const sep = Math.hypot(
      snap.torsoPos.x - snap.chassisPos.x,
      snap.torsoPos.y - snap.chassisPos.y
    );
    if (sep > maxSeparation) maxSeparation = sep;
    if (snap.ragdollLimbs && Math.abs(snap.ragdollLimbs.upperArm.angle - initArmAngle) > 0.25) {
      limbMoved = true;
    }

    // Verify no tunneling deep below terrain
    const groundAtTorso = evaluateArcadeTerrainY('countryside', snap.torsoPos.x);
    assert.ok(
      snap.torsoPos.y > groundAtTorso - 0.65,
      `torso tunneled below terrain: y=${snap.torsoPos.y} vs ground=${groundAtTorso}`
    );
  }

  const endSnap = world.getRenderSnapshot(false);
  assert.equal(endSnap.deathAnim.phase, 'DeathComplete');
  assert.equal(endSnap.deathAnim.readyForGameOver, true);
  assert.ok(limbMoved, 'articulated ragdoll arm must rotate independently during tumble');
  assert.ok(maxSeparation > 0.4, `rider should visibly separate from bike (maxSep=${maxSeparation.toFixed(2)}m)`);
});

test('Repeated crash and reset cycles leave zero stale ragdoll state or NaN bodies', () => {
  const world = new MotorcycleWorld(DEFAULT_PHYSICS_CONFIG, 'desert');
  for (let cycle = 0; cycle < 4; cycle++) {
    for (let i = 0; i < 45; i++) {
      world.step(1 / 60, { throttle: 1, brake: 0, lean: -1, pump: false });
    }
    world.triggerRagdollBailout();
    for (let i = 0; i < 90; i++) {
      world.step(1 / 60, { throttle: 0, brake: 0, lean: 0, pump: false });
    }
    const crashedSnap = world.getRenderSnapshot(false);
    assert.equal(crashedSnap.crashed, true);
    assert.ok(Number.isFinite(crashedSnap.torsoPos.x));

    // Clean reset
    world.setStage('desert', DEFAULT_PHYSICS_CONFIG);
    const resetSnap = world.getRenderSnapshot(false);
    assert.equal(resetSnap.crashed, false);
    assert.equal(resetSnap.deathAnim.phase, 'Alive');
    assert.equal(resetSnap.deathAnim.readyForGameOver, false);
    assert.equal(resetSnap.ragdollLimbs, undefined);
    assert.ok(Number.isFinite(resetSnap.chassisPos.x) && Number.isFinite(resetSnap.chassisPos.y));
  }
});
