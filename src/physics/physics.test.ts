import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCombinedCoM, computeSpringDamperMetrics, solveTwoBoneIK } from './ik';
import { EndlessTerrainStream, generateTerrainPoints, sampleTerrainHeight } from './terrain';
import { MotorcycleWorld } from './motorcycleWorld';
import { buildArcadePhysicsConfig, getUpgradeCost, STAGES } from './stages';
import { DEFAULT_PHYSICS_CONFIG } from './types';

test('solveTwoBoneIK accurately solves reachable arm and knee triangles', () => {
  const root = { x: 0, y: 0 };
  const target = { x: 0.5, y: 0 };
  const upperLen = 0.35;
  const lowerLen = 0.35;

  const armDown = solveTwoBoneIK(root, target, upperLen, lowerLen, -1);
  assert.ok(armDown.midPoint.y < 0, 'elbow with bendSign -1 should bend downward');
  const distRootMid = Math.hypot(armDown.midPoint.x - root.x, armDown.midPoint.y - root.y);
  const distMidEnd = Math.hypot(
    armDown.endPoint.x - armDown.midPoint.x,
    armDown.endPoint.y - armDown.midPoint.y
  );
  assert.ok(Math.abs(distRootMid - upperLen) < 1e-4, 'upper bone length preserved');
  assert.ok(Math.abs(distMidEnd - lowerLen) < 1e-4, 'lower bone length preserved');

  const kneeForward = solveTwoBoneIK(root, { x: 0, y: -0.55 }, 0.42, 0.40, 1);
  assert.ok(kneeForward.midPoint.x > 0, 'knee with bendSign +1 should bend forward (+X)');
});

test('solveTwoBoneIK clamps gracefully when target exceeds maximum reach', () => {
  const res = solveTwoBoneIK({ x: 0, y: 0 }, { x: 5, y: 0 }, 0.34, 0.32, -1);
  assert.ok(Number.isFinite(res.midPoint.x) && Number.isFinite(res.midPoint.y));
  assert.ok(res.extensionRatio > 0.98 && res.extensionRatio <= 1.0);
});

test('computeSpringDamperMetrics computes exact k, c, and damping regimes', () => {
  const under = computeSpringDamperMetrics(15, 4.0, 0.5);
  assert.equal(under.regime, 'Underdamped');
  assert.equal(computeSpringDamperMetrics(20, 3.0, 1.0).regime, 'Critically Damped');
  assert.equal(computeSpringDamperMetrics(20, 3.0, 1.25).regime, 'Overdamped');
});

test('computeCombinedCoM computes exact mass-weighted center', () => {
  const com = computeCombinedCoM([
    { x: 0, y: 0, mass: 75 },
    { x: 1, y: 2, mass: 25 },
  ]);
  assert.equal(com.totalMass, 100);
  assert.ok(Math.abs(com.x - 0.25) < 1e-6);
  assert.ok(Math.abs(com.y - 0.5) < 1e-6);
});

test('EndlessTerrainStream generates endless chunks with reliable fuel canisters & coin arcs', () => {
  const stream = new EndlessTerrainStream('countryside');
  assert.equal(sampleTerrainHeight(stream.points, 0), 0, 'flat start pad at X=0');
  const firstFuels = stream.collectibles.filter((c) => c.kind === 'fuel');
  assert.ok(firstFuels.length >= 1, 'spawns initial fuel canister within first 190m');
  assert.ok(
    firstFuels[0].x >= 120 && firstFuels[0].x <= 185,
    `first fuel placed reliably around 130-180m (got ${firstFuels[0].x.toFixed(1)}m)`
  );

  stream.ensureGeneratedTo(600);
  const allFuels = stream.collectibles.filter((c) => c.kind === 'fuel');
  const allCoins = stream.collectibles.filter((c) => c.kind === 'coin');
  assert.ok(allFuels.length >= 3, 'spawns recurring fuel canisters every ~150m');
  assert.ok(allCoins.length >= 25, 'spawns coin arcs across hills');
  assert.ok(generateTerrainPoints('proving').length > 100, 'legacy track generator preserved');
});

test('buildArcadePhysicsConfig maps Garage upgrades and stage gravity/grip accurately', () => {
  const lvl1 = buildArcadePhysicsConfig(
    { engine: 1, suspension: 1, tires: 1, balance: 1 },
    'countryside'
  );
  const lvl5 = buildArcadePhysicsConfig(
    { engine: 5, suspension: 5, tires: 5, balance: 5 },
    'countryside'
  );
  const moon = buildArcadePhysicsConfig(
    { engine: 1, suspension: 1, tires: 1, balance: 1 },
    'moon'
  );

  assert.ok(lvl5.rearMotorTorque > lvl1.rearMotorTorque, 'Engine upgrade increases torque');
  assert.ok(lvl5.frontForkDamping > lvl1.frontForkDamping, 'Suspension upgrade increases damping');
  assert.ok(lvl5.wheelFriction > lvl1.wheelFriction, 'Tires upgrade increases grip');
  assert.ok(lvl5.leanTorque > lvl1.leanTorque, 'Balance upgrade increases pitch torque');
  assert.equal(moon.gravity, STAGES.moon.gravity, 'Moon applies low lunar gravity');
  assert.ok(getUpgradeCost(3) > getUpgradeCost(1), 'Upgrade costs escalate cleanly');
  assert.equal(getUpgradeCost(10), 0, 'Max level cost is 0');
});

test('MotorcycleWorld settles stably without input and maintains realistic static sag', () => {
  const cfg = buildArcadePhysicsConfig(
    { engine: 1, suspension: 1, tires: 1, balance: 1 },
    'countryside'
  );
  const sim = new MotorcycleWorld(cfg, 'countryside');
  const idle = { throttle: 0, brake: 0, lean: 0, pump: false };

  for (let i = 0; i < 240; i++) {
    sim.step(1 / 60, idle);
  }

  const tel = sim.getTelemetry();
  const snap = sim.getRenderSnapshot();

  assert.equal(tel.crashed, false, 'bike survives idle settle without crashing');
  assert.equal(tel.gameOverReason, null);
  assert.ok(Number.isFinite(snap.chassisPos.x) && Number.isFinite(snap.chassisPos.y));
  assert.ok(Math.abs(tel.pitchDeg) < 12, `pitch stays level at rest (got ${tel.pitchDeg.toFixed(1)}°)`);
  assert.equal(tel.frontGrounded, true);
  assert.equal(tel.rearGrounded, true);
  assert.ok(tel.fuelPct < 100 && tel.fuelPct > 80, 'fuel drains smoothly over time');
});

test('MotorcycleWorld accelerates smoothly, collects coins, and streams endless terrain', () => {
  const sim = new MotorcycleWorld(DEFAULT_PHYSICS_CONFIG, 'countryside');
  for (let i = 0; i < 60; i++) {
    sim.step(1 / 60, { throttle: 0, brake: 0, lean: 0, pump: false });
  }

  // Drive forward for 4 seconds with arcade gas + gentle balance
  for (let i = 0; i < 240; i++) {
    sim.step(1 / 60, { throttle: 1, brake: 0, lean: 0.15, pump: false });
  }
  const tel = sim.getTelemetry();
  assert.ok(tel.speedKmh > 18, `bike accelerates smoothly (got ${tel.speedKmh.toFixed(1)} km/h)`);
  assert.ok(tel.maxDistanceM > 14, `bike travels down the hills (got ${tel.maxDistanceM.toFixed(1)} m)`);
  assert.ok(tel.rpmRatio > 0.35, `RPM needle rises under throttle (got ${tel.rpmRatio.toFixed(2)})`);
});

test('MotorcycleWorld handles drop test and Driver Down ragdoll cleanly', () => {
  const sim = new MotorcycleWorld(DEFAULT_PHYSICS_CONFIG, 'countryside');
  sim.reset(2.0);
  let peakFrontTravel = 0;

  for (let i = 0; i < 180; i++) {
    sim.step(1 / 60, { throttle: 0, brake: 0, lean: 0, pump: false });
    peakFrontTravel = Math.max(peakFrontTravel, sim.getTelemetry().frontTravelPct);
  }

  assert.ok(peakFrontTravel > 35, `2m drop compresses front fork (peak ${peakFrontTravel.toFixed(1)}%)`);
  assert.equal(sim.getTelemetry().crashed, false);

  sim.triggerRagdollBailout();
  assert.equal(sim.isCrashed(), true);
  assert.equal(sim.getTelemetry().gameOverReason, 'DRIVER_DOWN');
  for (let i = 0; i < 40; i++) {
    sim.step(1 / 60, { throttle: 0, brake: 0, lean: 0, pump: false });
  }
  const snap = sim.getRenderSnapshot();
  assert.ok(snap.ragdollLimbs && Number.isFinite(snap.ragdollLimbs.forearm.end.x));
  assert.ok(snap.detachedRider && snap.detachedRider.active, 'detached sprawled rider body activates on crash');
});

test('Mid-air Gas pitches nose UP (Backflip CCW) and Brake pitches nose DOWN (Frontflip CW)', () => {
  const cfgLowBal = buildArcadePhysicsConfig(
    { engine: 1, suspension: 1, tires: 1, balance: 1 },
    'moon'
  );
  const cfgHighBal = buildArcadePhysicsConfig(
    { engine: 1, suspension: 1, tires: 1, balance: 10 },
    'moon'
  );

  // 1. Mid-air Gas (throttle: 1, lean: -1) -> Positive CCW angle (front wheel UP -> Backflip)
  const simGas = new MotorcycleWorld(cfgLowBal, 'moon');
  const compositeComX = simGas.getTelemetry().combinedComLocalX;
  assert.ok(
    compositeComX >= -0.10 && compositeComX <= 0.08,
    `Expected neutrally balanced composite bike+rider CoM near wheelbase center, got ${compositeComX.toFixed(3)}m`
  );
  simGas.reset(8.0);
  for (let i = 0; i < 45; i++) {
    simGas.step(1 / 60, { throttle: 1, brake: 0, lean: -1, pump: false });
  }
  const gasAngle = simGas.getRenderSnapshot().chassisAngle;
  assert.ok(
    gasAngle > 0.65,
    `Pressing Gas mid-air must pitch front wheel UP (CCW +angle) for backflip, got ${gasAngle.toFixed(2)} rad`
  );

  // 2. Mid-air Brake (brake: 1, lean: +1) -> Negative CW angle (front wheel DOWN -> Frontflip)
  const simBrake = new MotorcycleWorld(cfgLowBal, 'moon');
  simBrake.reset(8.0);
  for (let i = 0; i < 45; i++) {
    simBrake.step(1 / 60, { throttle: 0, brake: 1, lean: 1, pump: false });
  }
  const brakeAngle = simBrake.getRenderSnapshot().chassisAngle;
  assert.ok(
    brakeAngle < -0.65,
    `Pressing Brake mid-air must pitch front wheel DOWN (CW -angle) for frontflip, got ${brakeAngle.toFixed(2)} rad`
  );

  // 3. Higher Balance upgrade rotates faster in mid-air
  const simHighBal = new MotorcycleWorld(cfgHighBal, 'moon');
  simHighBal.reset(8.0);
  for (let i = 0; i < 45; i++) {
    simHighBal.step(1 / 60, { throttle: 1, brake: 0, lean: -1, pump: false });
  }
  const highBalAngle = simHighBal.getRenderSnapshot().chassisAngle;
  assert.ok(
    highBalAngle > gasAngle + 0.25,
    `Higher Balance upgrade must produce faster mid-air flip (${highBalAngle.toFixed(2)} vs ${gasAngle.toFixed(2)} rad)`
  );
});

test('Front wheel stays strictly locked to front fork during hard upside-down crashes', () => {
  const cfg = buildArcadePhysicsConfig(
    { engine: 3, suspension: 2, tires: 2, balance: 5 },
    'countryside'
  );
  const sim = new MotorcycleWorld(cfg, 'countryside');
  sim.reset(5.5);

  // Spin inverted mid-air then slam into ground upside-down
  for (let i = 0; i < 150; i++) {
    sim.step(1 / 60, { throttle: 1, brake: 0, lean: -1, pump: false });
    const snap = sim.getRenderSnapshot();
    const axleGap = Math.hypot(
      snap.frontWheelPos.x - snap.frontForkPos.x,
      snap.frontWheelPos.y - snap.frontForkPos.y
    );
    assert.ok(
      axleGap <= 0.025,
      `Front wheel must never separate from front fork during crash (gap=${axleGap.toFixed(4)}m at step ${i})`
    );
  }
});

test('Holding full Gas on the ground accelerates smoothly without flipping into an instant wheelie', () => {
  const cfg = buildArcadePhysicsConfig(
    { engine: 4, suspension: 2, tires: 3, balance: 2 },
    'countryside'
  );
  const sim = new MotorcycleWorld(cfg, 'countryside');

  // Settle cleanly first
  for (let i = 0; i < 35; i++) {
    sim.step(1 / 60, { throttle: 0, brake: 0, lean: 0, pump: false });
  }

  let maxGroundPitchDeg = 0;
  for (let i = 0; i < 150; i++) {
    // Same exact input SimulationViewport sends when holding Gas
    sim.step(1 / 60, { throttle: 1, brake: 0, lean: -1, pump: false });
    const diag = sim.getPhysicsDiagnostics();
    if (diag.grounded && diag.pitchRelativeToSlopeDeg > maxGroundPitchDeg) {
      maxGroundPitchDeg = diag.pitchRelativeToSlopeDeg;
    }
  }

  const tel = sim.getTelemetry();
  assert.equal(tel.crashed, false, 'Holding full Gas on rolling terrain must not flip Jamshid onto his head');
  assert.ok(tel.maxDistanceM > 14, `Bike should accelerate strongly forward (dist=${tel.maxDistanceM.toFixed(1)}m)`);
  assert.ok(
    maxGroundPitchDeg < 35,
    `Holding Gas on ground should stay controlled without violent wheelie snap (maxGroundPitch=${maxGroundPitchDeg.toFixed(1)}°)`
  );
});

