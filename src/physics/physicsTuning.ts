/**
 * Centralized, independently tunable 2D motorcycle physics configuration & pure controller math.
 *
 * Architecture overview:
 * - Drivetrain propulsion (progressive throttle ramp + arcade torque curve + rear-wheel motor +
 *   CoM-aligned tangential traction assist) is strictly separated from:
 * - Ground stability controller (terrain-slope-aware PD wheelie envelope, active ONLY while
 *   grounded and automatically faded during ramp takeoffs), and:
 * - Mid-air rotation controller (dedicated pitch torque + neutral momentum damping, active ONLY
 *   while completely airborne so ground stabilization can NEVER cancel air control).
 */

export type VehicleGroundState =
  | 'BOTH_GROUNDED'
  | 'REAR_ONLY'
  | 'FRONT_ONLY'
  | 'AIRBORNE'
  | 'LANDING_RECOVERY';

export interface VehicleTuning {
  chassisMass: number; // kg
  chassisInertiaFactor: number; // I = chassisMass * chassisInertiaFactor
  comOffsetX: number; // m relative to chassis origin (+ forward, - rearward)
  comOffsetY: number; // m relative to chassis origin (- lower, + higher)
  frontWheelMass: number; // kg
  rearWheelMass: number; // kg
  frontForkMass: number; // kg
  rearSwingarmMass: number; // kg
  wheelRadius: number; // m
  wheelbaseM: number; // m (nominal axle-to-axle spacing)
  riderTotalMass: number; // kg (distributed across pelvis/torso/head)
  torsoMotorMaxTorque: number; // N*m (gentle enough to avoid kicking chassis into wheelies)
}

export interface EngineTuning {
  maxEngineTorqueNm: number; // N*m total drivetrain output
  rearWheelMotorShare: number; // fraction [0..1] delivered as rear axle joint torque
  tractionAssistShare: number; // fraction [0..1] delivered as CoM-aligned ground tangent drive force
  throttleRampUpRate: number; // units/sec (0 -> 1 progressive throttle response)
  throttleRampDownRate: number; // units/sec (1 -> 0 release response)
  launchTorqueFactor: number; // torque multiplier at 0 speed (smooth launch)
  peakTorqueSpeedRatio: number; // speed ratio where torque peaks at 1.0
  highSpeedTorqueFloor: number; // torque multiplier near maxWheelSpeed
  maxWheelSpeedRadSec: number; // rad/s rear wheel angular velocity limit
  maxVehicleSpeedMps: number; // m/s soft speed ceiling for arcade feel
  groundTractionMultiplier: number; // scales available tangent drive force
  wheelSlipLimitRatio: number; // caps excessive rear wheel spin vs forward speed
  wheelieWeightTransferLeverM: number; // effective height lever arm (m) for progressive full-throttle weight transfer
}

export interface BrakingTuning {
  brakeRampUpRate: number; // units/sec
  brakeRampDownRate: number; // units/sec
  frontBrakeTorqueRatio: number; // fraction of maxEngineTorque applied to front brake
  rearBrakeTorqueRatio: number; // fraction of maxEngineTorque applied to rear brake
  engineBrakingTorqueNm: number; // mild drag when coasting off throttle
  reverseSpeedRadSec: number; // rad/s max reverse wheel speed
  reverseTorqueRatio: number; // fraction of maxEngineTorque in reverse
  brakeAntiStoppieGain: number; // prevents violent forward flip under hard braking
}

export interface SuspensionTuning {
  frontSpringFreqHz: number;
  frontDampingRatio: number;
  frontTravelM: number;
  frontForkRakeDeg: number;
  rearSpringFreqHz: number;
  rearDampingRatio: number;
  rearSwingarmLimitDeg: number;
  rearLeverRatio: number;
  tireRestitution: number;
  landingImpactExtraDamping: number; // temporary extra damping ratio during landing recovery
}

export interface GroundStabilityTuning {
  groundedAngularDamping: number;
  wheelieFreeZoneRad: number; // radians above slope with zero anti-wheelie interference (~11°)
  wheelieSoftLimitRad: number; // radians above slope where progressive resistance ramps up (~28°)
  wheelieProportionalGain: number; // N*m/rad in controlled zone
  wheelieHardGain: number; // N*m/rad beyond soft limit
  wheelieDerivativeGain: number; // N*m/(rad/s) opposing rapid backward pitch rate
  maxCorrectionTorqueNm: number; // N*m hard cap on ground stabilization
  takeoffSlopeFadeStartRad: number; // uphill slope where takeoff fade begins
  takeoffVerticalVelFadeMps: number; // upward vy where takeoff fade begins
  groundedBrakeSettleTorqueRatio: number; // nose-down settle factor when pressing brake on ground
}

export interface AirControlTuning {
  airborneAngularDamping: number; // low Box2D damping so momentum is preserved
  airTorqueBaseNm: number; // base pitch torque (scaled by Balance upgrade)
  backflipTorqueMult: number; // Gas -> nose UP (CCW) multiplier
  frontflipTorqueMult: number; // Brake -> nose DOWN (CW) multiplier
  maxAngularVelRadSec: number; // smooth ceiling on mid-air spin speed
  softOmegaCapRatio: number; // fraction of maxAngularVel where torque begins tapering
  neutralAngularDampingNmSec: number; // gentle torque damping when player releases input in air
  inputRampRate: number; // fast responsive ramp-in for crisp air corrections
}

export interface LandingTuning {
  minAirTimeForRecoverySec: number; // airborne duration required to trigger landing recovery
  recoveryDurationSec: number; // shock-absorption & pitch-damping window on touchdown
  landingAngularDamping: number; // extra chassis angular damping during recovery
  impactOmegaDampFactor: number; // fraction of excessive angular velocity absorbed at touchdown
  maxLandingReboundVyMps: number; // prevents exaggerated pogo bounce on hard flat landings
}

export interface CrashDetectionTuning {
  startupGraceSec: number; // grace period after spawn/reset
  invertedAngleDeg: number; // pitch offset from terrain considered inverted
  sustainedOverturnSec: number; // time chassis must stay inverted on terrain before crash
  hardInvertedImpactVyMps: number; // immediate crash if slamming inverted faster than this
  headContactGraceSec: number; // brief grace for grazing head contact if low impact velocity
  headHardImpactSpeedMps: number; // immediate crash if head strikes terrain faster than this
}

export interface MotorcyclePhysicsTuning {
  fixedTimeStepSec: number;
  velocityIterations: number;
  positionIterations: number;
  vehicle: VehicleTuning;
  engine: EngineTuning;
  braking: BrakingTuning;
  suspension: SuspensionTuning;
  groundStability: GroundStabilityTuning;
  airControl: AirControlTuning;
  landing: LandingTuning;
  crashDetection: CrashDetectionTuning;
}

export interface PhysicsDiagnosticsSnapshot {
  simTimeSec: number;
  position: { x: number; y: number };
  linearVelocity: { x: number; y: number };
  speedKmh: number;
  angularVelocityRadSec: number;
  bodyAngleDeg: number;
  terrainSlopeDeg: number;
  pitchRelativeToSlopeDeg: number;
  centerOfMassWorld: { x: number; y: number };
  centerOfMassLocal: { x: number; y: number };
  frontWheelContact: boolean;
  rearWheelContact: boolean;
  chassisContact: boolean;
  headContact: boolean;
  grounded: boolean;
  airborne: boolean;
  vehicleState: VehicleGroundState;
  airTimeSec: number;
  landingRecoveryRemainingSec: number;
  frontSuspensionCompressionPct: number;
  rearSuspensionCompressionPct: number;
  frontSuspensionForceN: number;
  rearSuspensionForceN: number;
  throttleSmoothed: number;
  brakeSmoothed: number;
  engineTorqueNm: number;
  rearWheelMotorTorqueNm: number;
  tractionAssistForceN: number;
  brakeTorqueNm: number;
  groundStabilizationTorqueNm: number;
  airControlTorqueNm: number;
  overturnTimerSec: number;
  headContactTimerSec: number;
  crashed: boolean;
  crashReason: string | null;
}

export const DEFAULT_MOTORCYCLE_TUNING: MotorcyclePhysicsTuning = {
  fixedTimeStepSec: 1 / 60,
  velocityIterations: 16,
  positionIterations: 12,
  vehicle: {
    chassisMass: 80,
    chassisInertiaFactor: 0.42,
    comOffsetX: 0.04,
    comOffsetY: -0.15,
    frontWheelMass: 10.5,
    rearWheelMass: 11.5,
    frontForkMass: 10.5,
    rearSwingarmMass: 9.5,
    wheelRadius: 0.36,
    wheelbaseM: 1.54,
    riderTotalMass: 48,
    torsoMotorMaxTorque: 75,
  },
  engine: {
    maxEngineTorqueNm: 340,
    rearWheelMotorShare: 0.62,
    tractionAssistShare: 0.78,
    throttleRampUpRate: 5.2,
    throttleRampDownRate: 10.5,
    launchTorqueFactor: 0.76,
    peakTorqueSpeedRatio: 0.28,
    highSpeedTorqueFloor: 0.52,
    maxWheelSpeedRadSec: 46,
    maxVehicleSpeedMps: 24.5,
    groundTractionMultiplier: 1.28,
    wheelSlipLimitRatio: 1.7,
    wheelieWeightTransferLeverM: 0.36,
  },
  braking: {
    brakeRampUpRate: 6.5,
    brakeRampDownRate: 11.0,
    frontBrakeTorqueRatio: 0.52,
    rearBrakeTorqueRatio: 0.62,
    engineBrakingTorqueNm: 4.0,
    reverseSpeedRadSec: 15.0,
    reverseTorqueRatio: 0.46,
    brakeAntiStoppieGain: 0.42,
  },
  suspension: {
    frontSpringFreqHz: 4.3,
    frontDampingRatio: 0.56,
    frontTravelM: 0.30,
    frontForkRakeDeg: 26,
    rearSpringFreqHz: 4.7,
    rearDampingRatio: 0.58,
    rearSwingarmLimitDeg: 27,
    rearLeverRatio: 2.85,
    tireRestitution: 0.04,
    landingImpactExtraDamping: 0.24,
  },
  groundStability: {
    groundedAngularDamping: 0.62,
    wheelieFreeZoneRad: 0.21, // ~12° free natural nose lightness
    wheelieSoftLimitRad: 0.46, // ~26.4° upper end of controlled wheelie band
    wheelieProportionalGain: 300,
    wheelieHardGain: 760,
    wheelieDerivativeGain: 135,
    maxCorrectionTorqueNm: 420,
    takeoffSlopeFadeStartRad: 0.08, // convex crest drop (slopeHere - slopeAhead) threshold
    takeoffVerticalVelFadeMps: 1.25, // surface-normal launch velocity threshold
    groundedBrakeSettleTorqueRatio: 0.45,
  },
  airControl: {
    airborneAngularDamping: 0.12,
    airTorqueBaseNm: 185,
    backflipTorqueMult: 3.10,
    frontflipTorqueMult: 3.05,
    maxAngularVelRadSec: 7.8,
    softOmegaCapRatio: 0.72,
    neutralAngularDampingNmSec: 26.0,
    inputRampRate: 24.0,
  },
  landing: {
    minAirTimeForRecoverySec: 0.18,
    recoveryDurationSec: 0.24,
    landingAngularDamping: 1.45,
    impactOmegaDampFactor: 0.38,
    maxLandingReboundVyMps: 2.2,
  },
  crashDetection: {
    startupGraceSec: 0.45,
    invertedAngleDeg: 126,
    sustainedOverturnSec: 0.28,
    hardInvertedImpactVyMps: 5.5,
    headContactGraceSec: 0.08,
    headHardImpactSpeedMps: 1.8,
  },
};

export function clampNumber(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function normalizeAngleRad(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Progressive throttle/brake smoothing so binary keyboard/touch controls deliver
 * silky, progressive engine response rather than violent instant torque spikes.
 */
export function stepInputRamp(
  current: number,
  target: number,
  rampUpRate: number,
  rampDownRate: number,
  dt: number
): number {
  const clampedTarget = clampNumber(target, 0, 1);
  if (clampedTarget > current) {
    return Math.min(clampedTarget, current + rampUpRate * dt);
  }
  return Math.max(clampedTarget, current - rampDownRate * dt);
}

/**
 * Evaluates a smooth arcade engine torque multiplier (0..1) as a function of speed ratio (0..1).
 * - Starts smoothly at `launchTorqueFactor` at 0 speed to prevent instant wheelie snap.
 * - Rises to 1.0 at `peakTorqueSpeedRatio` for punchy acceleration and hill climbing.
 * - Tapers gracefully down to `highSpeedTorqueFloor` at top speed.
 */
export function evaluateEngineTorqueCurve(
  speedRatio: number,
  engine: EngineTuning
): number {
  const r = clampNumber(speedRatio, 0, 1.2);
  const peak = Math.max(0.05, engine.peakTorqueSpeedRatio);
  if (r <= peak) {
    const t = r / peak;
    const smooth = t * t * (3 - 2 * t);
    return engine.launchTorqueFactor + (1 - engine.launchTorqueFactor) * smooth;
  }
  const t = clampNumber((r - peak) / Math.max(0.1, 1 - peak), 0, 1);
  return 1 - (1 - engine.highSpeedTorqueFloor) * t;
}

/**
 * Classifies the motorcycle's physical contact state for clean transitions between
 * ground traction/stability, ramp takeoff, airborne pitch control, and landing recovery.
 */
export function classifyVehicleGroundState(
  frontGrounded: boolean,
  rearGrounded: boolean,
  landingRecoveryTimerSec: number
): VehicleGroundState {
  if (!frontGrounded && !rearGrounded) {
    return 'AIRBORNE';
  }
  if (landingRecoveryTimerSec > 0.001) {
    return 'LANDING_RECOVERY';
  }
  if (frontGrounded && rearGrounded) {
    return 'BOTH_GROUNDED';
  }
  return rearGrounded ? 'REAR_ONLY' : 'FRONT_ONLY';
}

export interface GroundStabilityInput {
  frontGrounded: boolean;
  rearGrounded: boolean;
  pitchRelativeToSlopeRad: number;
  terrainSlopeRad: number;
  /** Convex crest drop ahead: positive when terrain ahead slopes downward relative to current slope (ramp lip!) */
  crestDropRad: number;
  angularVelRadSec: number;
  /** Velocity perpendicular (away) from terrain surface; ~0 when climbing straight uphill, >0 when launching off a ramp */
  normalVelMps: number;
  throttleSmoothed: number;
  brakeSmoothed: number;
  leanInput: number;
  leanTorqueNm: number;
}

/**
 * Ground-aware adaptive PD pitch stability controller.
 *
 * Guarantees:
 * 1. Returns strictly 0 N*m when AIRBORNE (never fights or cancels mid-air rotation!).
 * 2. Smoothly fades out ONLY when genuinely cresting/launching off a convex ramp lip
 *    (positive crest drop or outward surface-normal velocity), NOT while climbing a continuous uphill!
 * 3. Preserves a natural wheelie free-zone (~12°) and controlled wheelie band (~12°..26°)
 *    while preventing violent snap-back flips during normal and steep uphill acceleration.
 */
export function computeGroundStabilityTorque(
  input: GroundStabilityInput,
  tuning: GroundStabilityTuning
): number {
  if (!input.frontGrounded && !input.rearGrounded) {
    return 0;
  }

  // Genuine ramp-lip takeoff fade: only fade stabilization when the terrain ahead crests away
  // or the motorcycle has genuine upward normal launch velocity off the surface.
  let takeoffFade = 1.0;
  if (input.rearGrounded && !input.frontGrounded) {
    const crestFactor =
      input.crestDropRad > tuning.takeoffSlopeFadeStartRad
        ? clampNumber((input.crestDropRad - tuning.takeoffSlopeFadeStartRad) / 0.25, 0, 0.8)
        : 0;
    const normalLaunchFactor =
      input.normalVelMps > tuning.takeoffVerticalVelFadeMps
        ? clampNumber((input.normalVelMps - tuning.takeoffVerticalVelFadeMps) / 2.2, 0, 0.85)
        : 0;
    takeoffFade = Math.max(0.15, 1 - Math.max(crestFactor, normalLaunchFactor));
  }

  let torqueNm = 0;

  // 1. Controlled anti-wheelie envelope (only resists excessive backward/CCW nose-up pitch)
  const excessFree = Math.max(0, input.pitchRelativeToSlopeRad - tuning.wheelieFreeZoneRad);
  const excessHard = Math.max(0, input.pitchRelativeToSlopeRad - tuning.wheelieSoftLimitRad);

  if (excessFree > 0 || (input.angularVelRadSec > 0.75 && input.pitchRelativeToSlopeRad > 0.08)) {
    const posOmega = Math.max(0, input.angularVelRadSec - 0.35);
    const pTerm =
      excessFree * tuning.wheelieProportionalGain + excessHard * tuning.wheelieHardGain;
    const dTerm = posOmega * tuning.wheelieDerivativeGain;
    const rawAntiWheelie = (pTerm + dTerm) * takeoffFade;
    torqueNm -= clampNumber(rawAntiWheelie, 0, tuning.maxCorrectionTorqueNm);
  }

  // 2. Grounded brake nose-settle: pressing brake smoothly lowers a lifted front wheel
  //    without violently pitching the bike into a forward stoppie when both wheels are down
  if (input.brakeSmoothed > 0.05 && input.throttleSmoothed < 0.05) {
    if (input.pitchRelativeToSlopeRad > 0.06) {
      torqueNm -= input.brakeSmoothed * input.leanTorqueNm * tuning.groundedBrakeSettleTorqueRatio;
    } else if (input.frontGrounded && !input.rearGrounded && input.pitchRelativeToSlopeRad < -0.18) {
      // Gentle anti-stoppie protection under hard front braking
      const stoppieExcess = Math.abs(input.pitchRelativeToSlopeRad) - 0.18;
      torqueNm += clampNumber(stoppieExcess * 240 + Math.max(0, -input.angularVelRadSec) * 75, 0, 220);
    }
  }

  return torqueNm;
}

export interface AirControlInput {
  airborne: boolean;
  leanInput: number; // -1 (Gas / Backflip CCW) .. +1 (Brake / Frontflip CW)
  angularVelRadSec: number;
  airTorqueScaleNm: number;
  /** Elapsed airborne seconds (blends in air torque cleanly over the first ~0.07s to ignore micro-chatter) */
  airTimeSec?: number;
}

/**
 * Dedicated mid-air pitch rotation controller.
 * Active ONLY when airborne; delivers immediate, controllable, momentum-preserving rotation
 * in both backflip (CCW, +torque) and frontflip (CW, -torque) directions, plus crisp
 * counter-rotation authority for landing alignment and gentle neutral damping on release.
 */
export function computeAirControlTorque(
  input: AirControlInput,
  tuning: AirControlTuning
): number {
  if (!input.airborne) {
    return 0;
  }

  const omega = input.angularVelRadSec;
  const maxOmega = Math.max(2.0, tuning.maxAngularVelRadSec);
  const softCap = maxOmega * tuning.softOmegaCapRatio;

  if (Math.abs(input.leanInput) > 0.02) {
    // lean < 0 => Gas => Backflip => positive CCW torque in Planck Y-up
    // lean > 0 => Brake => Frontflip => negative CW torque in Planck Y-up
    const desiredDir = input.leanInput < 0 ? 1 : -1;
    const mult = desiredDir > 0 ? tuning.backflipTorqueMult : tuning.frontflipTorqueMult;
    const rawTorque = -input.leanInput * input.airTorqueScaleNm * mult;

    // Gentle 0.07s takeoff blend prevents 1-2 tick bump micro-hops on steep climbs from
    // firing full backflip torque, while real jumps get 100% authority almost immediately!
    const airTime = input.airTimeSec ?? 0.2;
    const takeoffBlend = clampNumber(0.30 + (airTime / 0.075) * 0.70, 0.30, 1.0);

    // Taper smoothly when ALREADY spinning fast in the SAME direction;
    // apply crisp 1.85x counter-rotation authority when actively reversing spin to level out for landing!
    const sameDirOmega = omega * desiredDir;
    let authority = 1.0;
    if (sameDirOmega > softCap) {
      authority = clampNumber(1 - (sameDirOmega - softCap) / Math.max(0.5, maxOmega - softCap), 0, 1);
    } else if (sameDirOmega < -0.15) {
      authority = 1.85;
    }
    return rawTorque * authority * takeoffBlend;
  }

  // Neutral input in mid-air: gentle velocity-proportional damping preserves flip momentum
  // without causing permanent uncontrolled spinning
  return -omega * tuning.neutralAngularDampingNmSec;
}
