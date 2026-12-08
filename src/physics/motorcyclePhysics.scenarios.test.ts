import test from 'node:test';
import assert from 'node:assert/strict';
import { MotorcycleWorld } from './motorcycleWorld';
import { buildArcadePhysicsConfig } from './stages';
import type { ControlInput } from './types';

const IDLE: ControlInput = { throttle: 0, brake: 0, lean: 0, pump: false };
const FIXED_DT = 1 / 60;

function makeBaseWorld(
  terrainFn?: (x: number) => number,
  stage: 'countryside' | 'desert' | 'moon' = 'countryside',
  upgrades = { engine: 2, suspension: 2, tires: 2, balance: 2 },
  dropHeightM = 0
): MotorcycleWorld {
  const cfg = buildArcadePhysicsConfig(upgrades, stage);
  const world = new MotorcycleWorld(cfg, stage);
  if (terrainFn) {
    world.setCustomTerrain(terrainFn, dropHeightM);
  } else if (dropHeightM > 0) {
    world.reset(dropHeightM);
  }
  return world;
}

function settle(world: MotorcycleWorld, steps = 45): void {
  for (let i = 0; i < steps; i++) {
    world.step(FIXED_DT, IDLE);
  }
}

test('Test A — Idle on Flat Terrain: settles stably without spontaneous motion or oscillation', () => {
  const world = makeBaseWorld(() => 0);
  for (let i = 0; i < 240; i++) {
    world.step(FIXED_DT, IDLE);
  }
  const d = world.getPhysicsDiagnostics();
  console.log(
    `[Test A] posX=${d.position.x.toFixed(3)}m vx=${d.linearVelocity.x.toFixed(3)}m/s pitch=${d.bodyAngleDeg.toFixed(2)}° omega=${d.angularVelocityRadSec.toFixed(3)}rad/s comX=${d.centerOfMassLocal.x.toFixed(3)}m comY=${d.centerOfMassLocal.y.toFixed(3)}m state=${d.vehicleState}`
  );

  assert.equal(d.crashed, false);
  assert.equal(d.frontWheelContact, true);
  assert.equal(d.rearWheelContact, true);
  assert.ok(Math.abs(d.bodyAngleDeg) < 8, `Idle pitch too high: ${d.bodyAngleDeg.toFixed(2)}°`);
  assert.ok(Math.abs(d.angularVelocityRadSec) < 0.12, `Idle omega oscillating: ${d.angularVelocityRadSec.toFixed(3)}`);
  assert.ok(Math.abs(d.linearVelocity.x) < 0.15, `Idle drift: ${d.linearVelocity.x.toFixed(3)} m/s`);
});

test('Test B — Gentle Acceleration (25% throttle): smooth forward pull with zero wheelie', () => {
  const world = makeBaseWorld(() => 0);
  settle(world);

  let maxPitchDeg = -90;
  let frontContactFrames = 0;
  const totalSteps = 180; // 3.0s
  for (let i = 0; i < totalSteps; i++) {
    world.step(FIXED_DT, { throttle: 0.25, brake: 0, lean: -0.25, pump: false });
    const d = world.getPhysicsDiagnostics();
    if (d.pitchRelativeToSlopeDeg > maxPitchDeg) maxPitchDeg = d.pitchRelativeToSlopeDeg;
    if (d.frontWheelContact) frontContactFrames++;
  }
  const d = world.getPhysicsDiagnostics();
  console.log(
    `[Test B] dist=${d.position.x.toFixed(2)}m speed=${d.speedKmh.toFixed(1)}km/h maxPitch=${maxPitchDeg.toFixed(1)}° frontContact=${((frontContactFrames / totalSteps) * 100).toFixed(0)}%`
  );

  assert.equal(d.crashed, false);
  assert.ok(d.position.x > 6, `Expected gentle forward travel > 6m, got ${d.position.x.toFixed(2)}m`);
  assert.ok(d.speedKmh > 12, `Expected speed > 12 km/h, got ${d.speedKmh.toFixed(1)} km/h`);
  assert.ok(maxPitchDeg < 14, `Gentle throttle caused wheelie (${maxPitchDeg.toFixed(1)}°)`);
  assert.ok(frontContactFrames / totalSteps > 0.9, 'Front wheel should remain solidly planted at 25% throttle');
});

test('Test C — Normal Acceleration (55% throttle): brisk, stable, natural acceleration', () => {
  const world = makeBaseWorld(() => 0);
  settle(world);

  let maxPitchDeg = -90;
  for (let i = 0; i < 180; i++) {
    world.step(FIXED_DT, { throttle: 0.55, brake: 0, lean: -0.55, pump: false });
    const d = world.getPhysicsDiagnostics();
    if (d.pitchRelativeToSlopeDeg > maxPitchDeg) maxPitchDeg = d.pitchRelativeToSlopeDeg;
  }
  const d = world.getPhysicsDiagnostics();
  console.log(
    `[Test C] dist=${d.position.x.toFixed(2)}m speed=${d.speedKmh.toFixed(1)}km/h maxPitch=${maxPitchDeg.toFixed(1)}°`
  );

  assert.equal(d.crashed, false);
  assert.ok(d.position.x > 16, `Expected normal acceleration travel > 16m, got ${d.position.x.toFixed(2)}m`);
  assert.ok(d.speedKmh > 30, `Expected speed > 30 km/h, got ${d.speedKmh.toFixed(1)} km/h`);
  assert.ok(maxPitchDeg < 24, `Normal throttle pitched excessively (${maxPitchDeg.toFixed(1)}°)`);
});

test('Test D — Full Acceleration (100% throttle): strong progressive pull without instant uncontrolled wheelie', () => {
  const world = makeBaseWorld(() => 0);
  settle(world);

  let maxPitchDeg = -90;
  let maxOmega = 0;
  for (let i = 0; i < 180; i++) {
    world.step(FIXED_DT, { throttle: 1.0, brake: 0, lean: -1.0, pump: false });
    const d = world.getPhysicsDiagnostics();
    if (d.pitchRelativeToSlopeDeg > maxPitchDeg) maxPitchDeg = d.pitchRelativeToSlopeDeg;
    if (d.angularVelocityRadSec > maxOmega) maxOmega = d.angularVelocityRadSec;
  }
  const d = world.getPhysicsDiagnostics();
  console.log(
    `[Test D] dist=${d.position.x.toFixed(2)}m speed=${d.speedKmh.toFixed(1)}km/h maxPitch=${maxPitchDeg.toFixed(1)}° maxOmega=${maxOmega.toFixed(2)}rad/s`
  );

  assert.equal(d.crashed, false);
  assert.ok(d.position.x > 26, `Expected strong full-throttle travel > 26m, got ${d.position.x.toFixed(2)}m`);
  assert.ok(d.speedKmh > 46, `Expected speed > 46 km/h, got ${d.speedKmh.toFixed(1)} km/h`);
  assert.ok(maxPitchDeg < 34, `Full throttle snapped into excessive wheelie (${maxPitchDeg.toFixed(1)}°)`);
});

test('Test E — Medium Uphill Slope (~16°): climbs cleanly with traction and stable pitch', () => {
  // Flat start pad [x <= 6], smooth transition to ~16° slope (tan 16° ≈ 0.287)
  const mediumHill = (x: number) => {
    if (x <= 6) return 0;
    const d = x - 6;
    const blend = Math.min(1, d / 8);
    return 0.287 * d * (0.5 + 0.5 * blend);
  };
  const world = makeBaseWorld(mediumHill);
  settle(world);

  let maxPitchRel = -90;
  for (let i = 0; i < 240; i++) {
    world.step(FIXED_DT, { throttle: 0.65, brake: 0, lean: -0.65, pump: false });
    const d = world.getPhysicsDiagnostics();
    if (d.pitchRelativeToSlopeDeg > maxPitchRel) maxPitchRel = d.pitchRelativeToSlopeDeg;
  }
  const d = world.getPhysicsDiagnostics();
  console.log(
    `[Test E] pos=(${d.position.x.toFixed(1)}, ${d.position.y.toFixed(1)}) speed=${d.speedKmh.toFixed(1)}km/h maxPitchRel=${maxPitchRel.toFixed(1)}°`
  );

  assert.equal(d.crashed, false);
  assert.ok(d.position.x > 22, `Expected uphill climb > 22m, got ${d.position.x.toFixed(1)}m`);
  assert.ok(d.position.y > 4.0, `Expected elevation gain > 4m, got ${d.position.y.toFixed(1)}m`);
  assert.ok(maxPitchRel < 32, `Excessive rearward pitch on medium hill (${maxPitchRel.toFixed(1)}°)`);
});

test('Test F — Steep Uphill Slope (~26°): moderate vs full throttle shows controlled wheelie without unavoidable death', () => {
  // Smooth C2-monotonic transition from 0° (x <= 6) up to exact constant 26° incline (x >= 16, tan 26° ≈ 0.488)
  const steepHill = (x: number) => {
    if (x <= 6) return 0;
    const d = x - 6;
    if (d < 10) {
      const u = d / 10;
      return 0.488 * 10 * (u * u * u - 0.5 * u * u * u * u);
    }
    return 0.488 * 5 + 0.488 * (d - 10);
  };

  const runThrottle = (throttle: number) => {
    const w = makeBaseWorld(steepHill, 'countryside', { engine: 4, suspension: 2, tires: 4, balance: 2 });
    settle(w);
    let maxPitchRel = -90;
    let frontLiftedFrames = 0;
    for (let i = 0; i < 240; i++) {
      w.step(FIXED_DT, { throttle, brake: 0, lean: -throttle, pump: false });
      const d = w.getPhysicsDiagnostics();
      if (d.pitchRelativeToSlopeDeg > maxPitchRel) maxPitchRel = d.pitchRelativeToSlopeDeg;
      if (d.rearWheelContact && !d.frontWheelContact) frontLiftedFrames++;
    }
    return { end: w.getPhysicsDiagnostics(), maxPitchRel, frontLiftedFrames };
  };

  const mod = runThrottle(0.55);
  const full = runThrottle(1.0);
  console.log(
    `[Test F] mod(0.55): x=${mod.end.position.x.toFixed(1)}m y=${mod.end.position.y.toFixed(1)}m maxPitchRel=${mod.maxPitchRel.toFixed(1)}° liftFrames=${mod.frontLiftedFrames} | full(1.0): x=${full.end.position.x.toFixed(1)}m y=${full.end.position.y.toFixed(1)}m maxPitchRel=${full.maxPitchRel.toFixed(1)}° liftFrames=${full.frontLiftedFrames}`
  );

  assert.equal(mod.end.crashed, false, 'Moderate throttle on steep hill should not crash');
  assert.equal(full.end.crashed, false, 'Full throttle on steep hill should remain controllable without unavoidable instant death');
  assert.ok(full.end.position.x > mod.end.position.x + 2, 'Full throttle should climb farther than moderate throttle');
  assert.ok(
    full.maxPitchRel > mod.maxPitchRel,
    `Full throttle should lift nose more than moderate throttle (${full.maxPitchRel.toFixed(1)}° vs ${mod.maxPitchRel.toFixed(1)}°)`
  );
  assert.ok(
    full.frontLiftedFrames > 0 || full.maxPitchRel > 10,
    'Front wheel must still be physically capable of lifting under aggressive uphill throttle'
  );
});

test('Test G — Small Terrain Bumps: independent wheel suspension tracks bumps without violent instability', () => {
  const bumps = (x: number) => {
    if (x <= 8) return 0;
    const ramp = Math.min(1, (x - 8) / 4);
    return ramp * 0.20 * Math.sin((x - 8) * 1.45);
  };
  const world = makeBaseWorld(bumps);
  settle(world);

  let minFront = 100;
  let maxFront = 0;
  let minRear = 100;
  let maxRear = 0;
  let bumpFrames = 0;
  let groundedFrames = 0;
  let maxPitch = 0;
  const steps = 220;

  for (let i = 0; i < steps; i++) {
    world.step(FIXED_DT, { throttle: 0.45, brake: 0, lean: -0.45, pump: false });
    const d = world.getPhysicsDiagnostics();
    if (d.position.x > 10) {
      bumpFrames++;
      minFront = Math.min(minFront, d.frontSuspensionCompressionPct);
      maxFront = Math.max(maxFront, d.frontSuspensionCompressionPct);
      minRear = Math.min(minRear, d.rearSuspensionCompressionPct);
      maxRear = Math.max(maxRear, d.rearSuspensionCompressionPct);
      if (d.grounded) groundedFrames++;
      maxPitch = Math.max(maxPitch, Math.abs(d.bodyAngleDeg));
    }
  }
  const d = world.getPhysicsDiagnostics();
  const frontRange = maxFront - minFront;
  const rearRange = maxRear - minRear;
  const groundedPct = bumpFrames > 0 ? (groundedFrames / bumpFrames) * 100 : 0;
  console.log(
    `[Test G] dist=${d.position.x.toFixed(1)}m frontTravelRange=${frontRange.toFixed(1)}% rearTravelRange=${rearRange.toFixed(1)}% groundedPct=${groundedPct.toFixed(0)}% (${groundedFrames}/${bumpFrames}) maxPitch=${maxPitch.toFixed(1)}°`
  );

  assert.equal(d.crashed, false);
  assert.ok(frontRange > 8, `Front fork should actively compress/rebound over bumps (range=${frontRange.toFixed(1)}%)`);
  assert.ok(rearRange > 8, `Rear monoshock should actively compress/rebound over bumps (range=${rearRange.toFixed(1)}%)`);
  assert.ok(groundedPct > 55, `Motorcycle should track small bumps without bouncing wildly off ground (grounded=${groundedPct.toFixed(0)}%)`);
  assert.ok(maxPitch < 35, `Excessive pitch instability over small bumps (${maxPitch.toFixed(1)}°)`);
});

test('Test H — Ramp Jump: natural takeoff at multiple speeds with zero airborne ground-stab interference', () => {
  // 22m flat run-up, then a clean 9m launch ramp rising 3.4m (~21° kicker) dropping back to flat landing pad at y=0
  const rampTerrain = (x: number) => {
    if (x <= 22) return 0;
    if (x <= 31) {
      const t = (x - 22) / 9;
      return 3.4 * t * t * (2 - t); // smooth upward kicker lip
    }
    if (x <= 32.5) {
      const t = (x - 31) / 1.5;
      return 3.4 * (1 - t);
    }
    return 0;
  };

  const runJump = (throttle: number) => {
    const w = makeBaseWorld(rampTerrain, 'countryside', { engine: 4, suspension: 2, tires: 3, balance: 2 });
    settle(w);
    let maxAirTime = 0;
    let peakY = 0;
    let maxGroundStabInAir = 0;
    let launchSpeedX = 0;
    let airSpeedXSum = 0;
    let airSamples = 0;

    for (let i = 0; i < 300; i++) {
      const dBefore = w.getPhysicsDiagnostics();
      // Release throttle once airborne to test pure natural ballistic jump
      const input: ControlInput = dBefore.airborne
        ? IDLE
        : { throttle, brake: 0, lean: -throttle, pump: false };
      w.step(FIXED_DT, input);
      const d = w.getPhysicsDiagnostics();
      if (d.position.y > peakY) peakY = d.position.y;
      if (d.airborne) {
        if (airSamples === 0) launchSpeedX = d.linearVelocity.x;
        airSpeedXSum += d.linearVelocity.x;
        airSamples++;
        maxAirTime = Math.max(maxAirTime, d.airTimeSec);
        maxGroundStabInAir = Math.max(maxGroundStabInAir, Math.abs(d.groundStabilizationTorqueNm));
      }
    }
    return {
      maxAirTime,
      peakY,
      maxGroundStabInAir,
      launchSpeedX,
      avgAirSpeedX: airSamples > 0 ? airSpeedXSum / airSamples : 0,
      end: w.getPhysicsDiagnostics(),
    };
  };

  const med = runJump(0.55);
  const fast = runJump(1.0);
  console.log(
    `[Test H] med: peakY=${med.peakY.toFixed(2)}m air=${med.maxAirTime.toFixed(2)}s vxLaunch=${med.launchSpeedX.toFixed(1)} | fast: peakY=${fast.peakY.toFixed(2)}m air=${fast.maxAirTime.toFixed(2)}s vxLaunch=${fast.launchSpeedX.toFixed(1)} vxAirAvg=${fast.avgAirSpeedX.toFixed(1)} groundStabInAir=${fast.maxGroundStabInAir}`
  );

  assert.ok(fast.maxAirTime >= 0.45, `Ramp jump must achieve clear natural airtime >= 0.45s (got ${fast.maxAirTime.toFixed(2)}s)`);
  assert.ok(fast.peakY > 4.4, `Bike must launch clearly above the 3.4m ramp lip (peakY=${fast.peakY.toFixed(2)}m)`);
  assert.ok(fast.peakY > med.peakY + 0.15, 'Higher approach speed must produce a higher jump');
  assert.equal(fast.maxGroundStabInAir, 0, 'Ground stabilization MUST be strictly 0 while airborne');
  assert.ok(fast.avgAirSpeedX > fast.launchSpeedX * 0.85, 'Forward momentum must be preserved while airborne');
});

test('Test I — Mid-Air Rotation: responsive backflip, frontflip, and counter-input landing correction', () => {
  // High drop on countryside gravity (9.81 m/s²) gives ~1.3s of clean airborne time
  const backWorld = makeBaseWorld(() => 0, 'countryside', { engine: 2, suspension: 2, tires: 2, balance: 2 }, 9.0);
  let maxGroundStabBack = 0;
  for (let i = 0; i < 45; i++) {
    backWorld.step(FIXED_DT, { throttle: 1, brake: 0, lean: -1, pump: false });
    maxGroundStabBack = Math.max(maxGroundStabBack, Math.abs(backWorld.getPhysicsDiagnostics().groundStabilizationTorqueNm));
  }
  const backAngle = backWorld.getRenderSnapshot().chassisAngle;

  const frontWorld = makeBaseWorld(() => 0, 'countryside', { engine: 2, suspension: 2, tires: 2, balance: 2 }, 9.0);
  for (let i = 0; i < 45; i++) {
    frontWorld.step(FIXED_DT, { throttle: 0, brake: 1, lean: 1, pump: false });
  }
  const frontAngle = frontWorld.getRenderSnapshot().chassisAngle;

  // Counter-input recovery: rotate nose up for 0.35s, then reverse with Brake for 0.65s
  const recoverWorld = makeBaseWorld(() => 0, 'countryside', { engine: 2, suspension: 2, tires: 2, balance: 2 }, 13.0);
  for (let i = 0; i < 21; i++) {
    recoverWorld.step(FIXED_DT, { throttle: 1, brake: 0, lean: -1, pump: false });
  }
  const angleAtSwitch = recoverWorld.getRenderSnapshot().chassisAngle;
  let peakUpAngle = angleAtSwitch;
  for (let i = 0; i < 40; i++) {
    recoverWorld.step(FIXED_DT, { throttle: 0, brake: 1, lean: 1, pump: false });
    const a = recoverWorld.getRenderSnapshot().chassisAngle;
    if (a > peakUpAngle) peakUpAngle = a;
  }
  const recoveredAngle = recoverWorld.getRenderSnapshot().chassisAngle;
  const recoveredOmega = recoverWorld.getPhysicsDiagnostics().angularVelocityRadSec;
  console.log(
    `[Test I] backflip=${((backAngle * 180) / Math.PI).toFixed(1)}° frontflip=${((frontAngle * 180) / Math.PI).toFixed(1)}° recovery: switch=${((angleAtSwitch * 180) / Math.PI).toFixed(1)}° peak=${((peakUpAngle * 180) / Math.PI).toFixed(1)}° -> end=${((recoveredAngle * 180) / Math.PI).toFixed(1)}° (omega=${recoveredOmega.toFixed(2)}) groundStab=${maxGroundStabBack}`
  );

  assert.equal(maxGroundStabBack, 0, 'Ground stabilization must not act during mid-air rotation');
  assert.ok(backAngle > 1.1, `Mid-air Gas must rotate nose UP decisively (>1.1 rad, got ${backAngle.toFixed(2)})`);
  assert.ok(frontAngle < -1.0, `Mid-air Brake must rotate nose DOWN decisively (<-1.0 rad, got ${frontAngle.toFixed(2)})`);
  assert.ok(
    recoveredOmega < -1.2 && recoveredAngle < peakUpAngle - 0.35,
    `Player must be able to counter-rotate in air to level out before landing (peak=${peakUpAngle.toFixed(2)} -> end=${recoveredAngle.toFixed(2)}, omega=${recoveredOmega.toFixed(2)})`
  );
});

test('Test J — Neutral Airborne Behavior: preserves momentum without runaway spinning', () => {
  const world = makeBaseWorld(() => 0, 'moon', { engine: 2, suspension: 2, tires: 2, balance: 2 }, 14.0);
  // Spin up gently for 0.25s then release all input
  for (let i = 0; i < 15; i++) {
    world.step(FIXED_DT, { throttle: 1, brake: 0, lean: -1, pump: false });
  }
  const omegaAtRelease = world.getPhysicsDiagnostics().angularVelocityRadSec;
  const angleAtRelease = world.getRenderSnapshot().chassisAngle;

  // Coast neutrally for 0.1s (should preserve momentum) and 1.2s (should gently damp down)
  for (let i = 0; i < 6; i++) {
    world.step(FIXED_DT, IDLE);
  }
  const omegaShort = world.getPhysicsDiagnostics().angularVelocityRadSec;
  for (let i = 0; i < 66; i++) {
    world.step(FIXED_DT, IDLE);
  }
  const omegaLater = world.getPhysicsDiagnostics().angularVelocityRadSec;
  const angleLater = world.getRenderSnapshot().chassisAngle;
  console.log(
    `[Test J] releaseOmega=${omegaAtRelease.toFixed(2)} -> +0.1s=${omegaShort.toFixed(2)} -> +1.2s=${omegaLater.toFixed(2)} deltaAngle=${(((angleLater - angleAtRelease) * 180) / Math.PI).toFixed(1)}°`
  );

  assert.ok(omegaAtRelease > 1.2, 'Should have clear initial spin at release');
  assert.ok(omegaShort > omegaAtRelease * 0.6, 'Should preserve rotational momentum right after releasing input (not snap-stop)');
  assert.ok(omegaLater < omegaAtRelease * 0.82 && omegaLater > 0, 'Neutral air damping should gradually tame spin without reversing it');
  assert.ok(angleLater > angleAtRelease + 0.4, 'Bike should carry smooth angular momentum after input release');
});

test('Test K — Different Landing Conditions: level, rear-first, and front-first landings absorb impact smoothly', () => {
  const runLanding = (label: string, preInput: ControlInput, preSteps: number) => {
    const w = makeBaseWorld(() => 0, 'countryside', { engine: 2, suspension: 2, tires: 2, balance: 2 }, 2.6);
    for (let i = 0; i < preSteps; i++) {
      w.step(FIXED_DT, preInput);
    }
    let peakFront = 0;
    let peakRear = 0;
    let recoveryActivated = false;
    let maxPostTouchReboundVy = 0;
    let touchedDown = false;

    for (let i = 0; i < 160; i++) {
      w.step(FIXED_DT, IDLE);
      const d = w.getPhysicsDiagnostics();
      if (d.grounded) touchedDown = true;
      if (d.vehicleState === 'LANDING_RECOVERY') recoveryActivated = true;
      peakFront = Math.max(peakFront, d.frontSuspensionCompressionPct);
      peakRear = Math.max(peakRear, d.rearSuspensionCompressionPct);
      if (touchedDown && d.linearVelocity.y > maxPostTouchReboundVy) {
        maxPostTouchReboundVy = d.linearVelocity.y;
      }
    }
    const end = w.getPhysicsDiagnostics();
    console.log(
      `[Test K - ${label}] crashed=${end.crashed} frontPeak=${peakFront.toFixed(0)}% rearPeak=${peakRear.toFixed(0)}% recovery=${recoveryActivated} maxReboundVy=${maxPostTouchReboundVy.toFixed(2)}m/s finalPitch=${end.bodyAngleDeg.toFixed(1)}°`
    );
    return { end, peakFront, peakRear, recoveryActivated, maxPostTouchReboundVy };
  };

  const level = runLanding('level', IDLE, 0);
  const rearFirst = runLanding('rear-first', { throttle: 1, brake: 0, lean: -1, pump: false }, 14);
  const frontFirst = runLanding('front-first', { throttle: 0, brake: 1, lean: 1, pump: false }, 11);

  for (const res of [level, rearFirst, frontFirst]) {
    assert.equal(res.end.crashed, false, 'Recoverable landing must not crash');
    assert.equal(res.recoveryActivated, true, 'Landing recovery shock absorption should activate');
    assert.ok(res.peakFront > 25 || res.peakRear > 25, 'Suspension must compress to absorb impact');
    assert.ok(res.maxPostTouchReboundVy < 2.6, `Excessive pogo rebound (${res.maxPostTouchReboundVy.toFixed(2)} m/s)`);
    assert.ok(Math.abs(res.end.bodyAngleDeg) < 12, `Bike should settle smoothly upright (${res.end.bodyAngleDeg.toFixed(1)}°)`);
  }
});

test('Test L — Braking & Reverse: smooth deceleration without backward pitch, followed by clean reverse', () => {
  const world = makeBaseWorld(() => 0);
  settle(world);

  // Build speed to ~45 km/h
  for (let i = 0; i < 150; i++) {
    world.step(FIXED_DT, { throttle: 0.85, brake: 0, lean: -0.85, pump: false });
  }
  const speedBeforeBrake = world.getPhysicsDiagnostics().speedKmh;

  // Apply full brake for 2.2s
  let maxPitchAbs = 0;
  let speedAfter1s = 0;
  for (let i = 0; i < 132; i++) {
    world.step(FIXED_DT, { throttle: 0, brake: 1, lean: 1, pump: false });
    const d = world.getPhysicsDiagnostics();
    maxPitchAbs = Math.max(maxPitchAbs, Math.abs(d.bodyAngleDeg));
    if (i === 60) speedAfter1s = d.linearVelocity.x * 3.6;
  }
  const afterBrake = world.getPhysicsDiagnostics();

  // Hold brake another 1.5s to verify reverse gear engages cleanly
  for (let i = 0; i < 90; i++) {
    world.step(FIXED_DT, { throttle: 0, brake: 1, lean: 1, pump: false });
  }
  const inReverse = world.getPhysicsDiagnostics();
  console.log(
    `[Test L] before=${speedBeforeBrake.toFixed(1)}km/h -> +1s=${speedAfter1s.toFixed(1)}km/h -> +2.2s vx=${afterBrake.linearVelocity.x.toFixed(2)}m/s -> reverse vx=${inReverse.linearVelocity.x.toFixed(2)}m/s maxPitchAbs=${maxPitchAbs.toFixed(1)}°`
  );

  assert.equal(inReverse.crashed, false);
  assert.ok(speedBeforeBrake > 35, 'Should reach cruising speed before brake test');
  assert.ok(speedAfter1s < speedBeforeBrake * 0.65, 'Braking should progressively decelerate');
  assert.ok(afterBrake.linearVelocity.x < 1.5, 'Braking should bring bike near stop smoothly');
  assert.ok(inReverse.linearVelocity.x < -1.0, `Holding brake when stopped should engage reverse (got ${inReverse.linearVelocity.x.toFixed(2)} m/s)`);
  assert.ok(maxPitchAbs < 26, `Braking must not trigger violent stoppie or backward flip (maxPitch=${maxPitchAbs.toFixed(1)}°)`);
});

test('Test M — Overturning & Fair Crash Detection: airborne 360° flip survives, grounded inverted slam crashes', () => {
  // Part 1: Full airborne 360° backflip passes through 180° inverted without crashing!
  const airFlip = makeBaseWorld(() => 0, 'moon', { engine: 2, suspension: 2, tires: 2, balance: 6 }, 12.0);
  let sawInvertedInAir = false;
  for (let i = 0; i < 90; i++) {
    airFlip.step(FIXED_DT, { throttle: 1, brake: 0, lean: -1, pump: false });
    const d = airFlip.getPhysicsDiagnostics();
    if (d.airborne && Math.abs(d.bodyAngleDeg) > 150) {
      sawInvertedInAir = true;
      assert.equal(d.crashed, false, 'Temporary airborne inversion MUST NOT kill player');
    }
  }
  assert.equal(sawInvertedInAir, true, 'Bike should complete inverted phase of airborne backflip');

  // Part 2: Deliberate inverted head/chassis slam into ground triggers fair crash
  const crashSim = makeBaseWorld(() => 0, 'countryside', { engine: 2, suspension: 2, tires: 2, balance: 5 }, 5.2);
  for (let i = 0; i < 140; i++) {
    crashSim.step(FIXED_DT, { throttle: 1, brake: 0, lean: -1, pump: false });
  }
  const cd = crashSim.getPhysicsDiagnostics();
  console.log(
    `[Test M] sawInvertedInAir=${sawInvertedInAir} airFlipCrashed=${airFlip.isCrashed()} | invertedSlamCrashed=${cd.crashed} reason=${cd.crashReason}`
  );
  assert.equal(cd.crashed, true, 'Genuine upside-down ground crash must be detected');
  assert.equal(cd.crashReason, 'DRIVER_DOWN');
});

test('Test N — Frame-Rate Consistency (30 / 60 / 120 FPS fixed-timestep accumulator) & Zero Tunneling', () => {
  const bumpsAndHill = (x: number) => {
    if (x <= 8) return 0;
    return 0.35 * Math.sin((x - 8) * 0.5) + 0.14 * Math.sin((x - 8) * 1.6);
  };

  const simulateAtRenderFps = (renderFps: number) => {
    const w = makeBaseWorld(bumpsAndHill);
    const frameDt = 1 / renderFps;
    let accumulator = 0;
    const totalFrames = Math.round(3.0 * renderFps);
    const input: ControlInput = { throttle: 0.8, brake: 0, lean: -0.8, pump: false };

    for (let f = 0; f < totalFrames; f++) {
      accumulator += frameDt;
      let substeps = 0;
      while (accumulator >= FIXED_DT - 1e-9 && substeps < 5) {
        w.step(FIXED_DT, input);
        accumulator -= FIXED_DT;
        substeps++;
      }
      const d = w.getPhysicsDiagnostics();
      const groundY = bumpsAndHill(d.position.x);
      assert.ok(Number.isFinite(d.position.x) && Number.isFinite(d.position.y), 'Positions must remain finite');
      assert.ok(d.position.y > groundY - 0.1, `Collision tunneling detected at ${renderFps} FPS (y=${d.position.y.toFixed(2)} vs ground=${groundY.toFixed(2)})`);
    }
    return w.getPhysicsDiagnostics();
  };

  const r30 = simulateAtRenderFps(30);
  const r60 = simulateAtRenderFps(60);
  const r120 = simulateAtRenderFps(120);
  console.log(
    `[Test N] 30fps: x=${r30.position.x.toFixed(3)}m v=${r30.speedKmh.toFixed(2)}km/h | 60fps: x=${r60.position.x.toFixed(3)}m v=${r60.speedKmh.toFixed(2)}km/h | 120fps: x=${r120.position.x.toFixed(3)}m v=${r120.speedKmh.toFixed(2)}km/h`
  );

  assert.ok(Math.abs(r30.position.x - r60.position.x) < 0.05, '30 FPS and 60 FPS simulation trajectories must match');
  assert.ok(Math.abs(r120.position.x - r60.position.x) < 0.05, '120 FPS and 60 FPS simulation trajectories must match');
  assert.ok(Math.abs(r30.speedKmh - r60.speedKmh) < 0.25, '30 FPS and 60 FPS speeds must match');
  assert.ok(Math.abs(r120.speedKmh - r60.speedKmh) < 0.25, '120 FPS and 60 FPS speeds must match');
});
