import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  STUDIO_GAMEPLAY_STATES,
  classifyJamshidAnimState,
  createJamshidAnimRuntime,
  evaluateStudioGameplayStatePose,
  solveDualMountedIK,
  stepJamshidAnimState,
  type JamshidAnimTelemetry,
} from './jamshidAnimState';
import {
  solveForwardKinematics,
  type RigConfigDefinition,
  type SkeletonDefinition,
} from './jamshidRigController';

const RIG_ROOT = path.join(process.cwd(), 'Jamshid_Rig');
const skeleton: SkeletonDefinition = JSON.parse(
  fs.readFileSync(path.join(RIG_ROOT, 'Skeleton/jamshid_skeleton.json'), 'utf8')
);
const config: RigConfigDefinition = JSON.parse(
  fs.readFileSync(path.join(RIG_ROOT, 'Rig_Config/jamshid_rig_config.json'), 'utf8')
);

function makeTelemetry(overrides: Partial<JamshidAnimTelemetry> = {}): JamshidAnimTelemetry {
  return {
    speedMs: 0,
    verticalVel: 0,
    throttle: 0,
    brake: 0,
    frontGrounded: true,
    rearGrounded: true,
    airTimeSec: 0,
    rpmRatio: 0.1,
    crashed: false,
    justLanded: false,
    landingIntensity: 0,
    ...overrides,
  };
}

test('classifyJamshidAnimState accurately classifies all 8 gameplay states', () => {
  assert.equal(classifyJamshidAnimState(makeTelemetry(), 0), 'idle');
  assert.equal(classifyJamshidAnimState(makeTelemetry({ speedMs: 8 }), 0), 'riding');
  assert.equal(classifyJamshidAnimState(makeTelemetry({ speedMs: 6, throttle: 1 }), 0), 'accelerating');
  assert.equal(classifyJamshidAnimState(makeTelemetry({ speedMs: 6, brake: 1 }), 0), 'braking');
  assert.equal(
    classifyJamshidAnimState(
      makeTelemetry({ frontGrounded: false, rearGrounded: false, airTimeSec: 0.25, verticalVel: 3.2 }),
      0
    ),
    'jumping'
  );
  assert.equal(
    classifyJamshidAnimState(
      makeTelemetry({ frontGrounded: false, rearGrounded: false, airTimeSec: 0.45, verticalVel: -2.4 }),
      0
    ),
    'falling'
  );
  assert.equal(classifyJamshidAnimState(makeTelemetry({ justLanded: true, landingIntensity: 0.8 }), 0), 'landing');
  assert.equal(classifyJamshidAnimState(makeTelemetry({ crashed: true, speedMs: 12 }), 0), 'crashed');
});

test('stepJamshidAnimState blends torso lean opposite for accelerating vs braking and decays landing compression', () => {
  let rt = createJamshidAnimRuntime();
  let lastMod = stepJamshidAnimState(rt, makeTelemetry(), 1 / 60).mod;

  // Accelerate for 0.5s -> positive CCW torso lean (lean back)
  for (let i = 0; i < 30; i++) {
    const res = stepJamshidAnimState(rt, makeTelemetry({ speedMs: 9, throttle: 1, rpmRatio: 0.8 }), 1 / 60);
    rt = res.next;
    lastMod = res.mod;
  }
  assert.equal(lastMod.state, 'accelerating');
  assert.ok(lastMod.torsoLeanOffsetRad > 0.08, `Expected lean back > 0.08, got ${lastMod.torsoLeanOffsetRad}`);

  // Brake for 0.5s -> negative CW torso lean (lean forward)
  for (let i = 0; i < 30; i++) {
    const res = stepJamshidAnimState(rt, makeTelemetry({ speedMs: 7, brake: 1, rpmRatio: 0.3 }), 1 / 60);
    rt = res.next;
    lastMod = res.mod;
  }
  assert.equal(lastMod.state, 'braking');
  assert.ok(lastMod.torsoLeanOffsetRad < -0.1, `Expected lean forward < -0.1, got ${lastMod.torsoLeanOffsetRad}`);

  // Landing impulse triggers compression then decays back to riding/idle
  const hit = stepJamshidAnimState(rt, makeTelemetry({ speedMs: 5, justLanded: true, landingIntensity: 0.9 }), 1 / 60);
  rt = hit.next;
  assert.equal(hit.mod.state, 'landing');
  assert.ok(rt.landingTimerSec > 0.25);

  for (let i = 0; i < 25; i++) {
    const res = stepJamshidAnimState(rt, makeTelemetry({ speedMs: 5 }), 1 / 60);
    rt = res.next;
    lastMod = res.mod;
  }
  assert.equal(rt.landingTimerSec, 0);
  assert.equal(lastMod.state, 'riding');
});

test('solveDualMountedIK locks both hands near handlebars and both feet near footpegs with finite joints', () => {
  const rt = createJamshidAnimRuntime();
  const { mod } = stepJamshidAnimState(rt, makeTelemetry({ speedMs: 7, throttle: 0.8 }), 1 / 60);
  const sol = solveDualMountedIK(
    { x: 10, y: 2 },
    0.05,
    { x: 9.72, y: 2.34 },
    -0.08,
    { x: 9.71, y: 2.18 },
    0.05,
    mod
  );

  for (const pt of [
    sol.farShoulder,
    sol.nearShoulder,
    sol.farArmIK.midPoint,
    sol.farArmIK.endPoint,
    sol.nearArmIK.midPoint,
    sol.nearArmIK.endPoint,
    sol.farLegIK.midPoint,
    sol.farLegIK.endPoint,
    sol.nearLegIK.midPoint,
    sol.nearLegIK.endPoint,
  ]) {
    assert.equal(Number.isFinite(pt.x), true);
    assert.equal(Number.isFinite(pt.y), true);
  }

  // Hands must reach close to handlebar targets and feet close to footpegs
  const nearHandErr = Math.hypot(
    sol.nearArmIK.endPoint.x - sol.nearHandlebar.x,
    sol.nearArmIK.endPoint.y - sol.nearHandlebar.y
  );
  const nearFootErr = Math.hypot(
    sol.nearLegIK.endPoint.x - sol.nearFootpeg.x,
    sol.nearLegIK.endPoint.y - sol.nearFootpeg.y
  );
  assert.ok(nearHandErr < 0.14, `Near hand too far from handlebar: ${nearHandErr}`);
  assert.ok(nearFootErr < 0.14, `Near foot too far from footpeg: ${nearFootErr}`);
});

test('evaluateStudioGameplayStatePose produces valid FK skeletons for all 7 Rig Studio animation states', () => {
  const ridingPreset = config.validation_poses.find((p) => p.id === 'motorcycle_riding')!;
  assert.ok(ridingPreset);
  const basePose = { rootOffset: ridingPreset.rootOffset, angles: ridingPreset.angles };

  assert.equal(STUDIO_GAMEPLAY_STATES.length, 7);
  for (const st of STUDIO_GAMEPLAY_STATES) {
    for (const t of [0, 0.25, 0.6]) {
      const animated = evaluateStudioGameplayStatePose(basePose, st.id, t);
      const bones = solveForwardKinematics(skeleton, animated);
      assert.equal(bones.size, 17);
      for (const [, tr] of bones) {
        assert.equal(Number.isFinite(tr.worldPos.x), true, `${st.id}@${t} produced non-finite x`);
        assert.equal(Number.isFinite(tr.worldPos.y), true, `${st.id}@${t} produced non-finite y`);
      }
    }
  }
});
