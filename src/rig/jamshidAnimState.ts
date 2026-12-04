import type { BoneId, RigPoseState } from './jamshidRigController';
import { solveTwoBoneIK, type TwoBoneIKResult } from '../physics/ik';
import type { Vec2Point } from '../physics/types';

export type JamshidAnimStateName =
  | 'idle'
  | 'riding'
  | 'accelerating'
  | 'braking'
  | 'jumping'
  | 'falling'
  | 'landing'
  | 'crashed';

export interface JamshidAnimTelemetry {
  speedMs: number;
  verticalVel: number;
  throttle: number;
  brake: number;
  frontGrounded: boolean;
  rearGrounded: boolean;
  airTimeSec: number;
  rpmRatio: number;
  crashed: boolean;
  justLanded: boolean;
  landingIntensity: number; // 0..1
}

export interface JamshidAnimModulation {
  state: JamshidAnimStateName;
  label: string;
  torsoLeanOffsetRad: number; // +CCW (lean back), -CW (lean forward) in Y-up world
  headPitchOffsetRad: number;
  pelvisLiftM: number; // vertical shift along chassis up axis
  shoulderBobM: number; // subtle breathing / engine vibration
  ankleTiltRad: number;
  hairLagRad: number;
  landingCompression: number; // 0..1 damped envelope
}

export interface JamshidAnimRuntime {
  state: JamshidAnimStateName;
  stateTimeSec: number;
  totalTimeSec: number;
  landingTimerSec: number;
  landingPeakIntensity: number;
  smoothTorsoLeanRad: number;
  smoothHeadPitchRad: number;
  smoothPelvisLiftM: number;
  smoothAnkleTiltRad: number;
  smoothHairLagRad: number;
}

export const ANIM_STATE_LABELS: Record<JamshidAnimStateName, string> = {
  idle: 'Idle',
  riding: 'Riding',
  accelerating: 'Accelerating',
  braking: 'Braking',
  jumping: 'Jumping',
  falling: 'Falling',
  landing: 'Landing',
  crashed: 'Driver Down',
};

export const STUDIO_GAMEPLAY_STATES: Array<{
  id: Exclude<JamshidAnimStateName, 'crashed'>;
  label: string;
  labelFa: string;
  description: string;
}> = [
  {
    id: 'idle',
    label: 'Idle',
    labelFa: 'درجا (Idle)',
    description: 'Gentle breathing motion and engine-idle grip vibration while parked on the bike.',
  },
  {
    id: 'riding',
    label: 'Motorcycle Riding',
    labelFa: 'سواری عادی',
    description: 'Seated forward crouch with both hands gripping handlebars and feet on footpegs.',
  },
  {
    id: 'accelerating',
    label: 'Accelerating',
    labelFa: 'شتاب‌گیری (گاز)',
    description: 'Torso pulls back against drive torque, elbows open, chin lifts for hill climbs.',
  },
  {
    id: 'braking',
    label: 'Braking',
    labelFa: 'ترمزگیری',
    description: 'Body shifts forward over handlebars, elbows brace deeply, feet press pegs.',
  },
  {
    id: 'jumping',
    label: 'Jumping',
    labelFa: 'پرش (Jump)',
    description: 'Pelvis lifts slightly off saddle, chest opens, head tracks horizon at launch.',
  },
  {
    id: 'falling',
    label: 'Falling',
    labelFa: 'سقوط (Fall)',
    description: 'Airborne brace with tucked knees, forward lean, and secondary hair lag.',
  },
  {
    id: 'landing',
    label: 'Landing',
    labelFa: 'فرود (Landing)',
    description: 'Shock-absorbing compression cycle across spine, elbows, and knees on touchdown.',
  },
];

export function createJamshidAnimRuntime(): JamshidAnimRuntime {
  return {
    state: 'idle',
    stateTimeSec: 0,
    totalTimeSec: 0,
    landingTimerSec: 0,
    landingPeakIntensity: 0,
    smoothTorsoLeanRad: 0,
    smoothHeadPitchRad: 0,
    smoothPelvisLiftM: 0,
    smoothAnkleTiltRad: 0,
    smoothHairLagRad: 0,
  };
}

/**
 * Pure deterministic classifier mapping live Planck.js telemetry to Jamshid's animation state.
 */
export function classifyJamshidAnimState(
  tel: JamshidAnimTelemetry,
  landingTimerSec: number
): JamshidAnimStateName {
  if (tel.crashed) return 'crashed';

  const grounded = tel.frontGrounded || tel.rearGrounded;
  if (!grounded && tel.airTimeSec > 0.08) {
    return tel.verticalVel > 0.65 ? 'jumping' : 'falling';
  }

  if (tel.justLanded || landingTimerSec > 0.01) {
    return 'landing';
  }

  if (tel.throttle > 0.1 && tel.brake < 0.1) {
    return 'accelerating';
  }

  if (tel.brake > 0.1 && tel.throttle < 0.1) {
    return 'braking';
  }

  if (Math.abs(tel.speedMs) < 1.1) {
    return 'idle';
  }

  return 'riding';
}

/**
 * Advances Jamshid's procedural animation state machine and outputs smoothly blended
 * body offsets layered over Planck.js physics and dual 2-bone IK.
 */
export function stepJamshidAnimState(
  runtime: JamshidAnimRuntime,
  tel: JamshidAnimTelemetry,
  dt: number
): { next: JamshidAnimRuntime; mod: JamshidAnimModulation } {
  const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
  const totalTimeSec = runtime.totalTimeSec + safeDt;

  let landingTimerSec = Math.max(0, runtime.landingTimerSec - safeDt);
  let landingPeakIntensity = runtime.landingPeakIntensity;

  if (tel.justLanded && !tel.crashed) {
    landingTimerSec = 0.32;
    landingPeakIntensity = Math.min(1, Math.max(0.28, tel.landingIntensity));
  }

  const nextState = classifyJamshidAnimState(tel, landingTimerSec);
  const stateTimeSec = nextState === runtime.state ? runtime.stateTimeSec + safeDt : 0;

  // Compute target procedural offsets for the active state (Y-up world coordinates)
  let targetTorsoLeanRad = 0;
  let targetHeadPitchRad = 0;
  let targetPelvisLiftM = 0;
  let targetAnkleTiltRad = 0;
  let targetHairLagRad = 0;
  let landingCompression = 0;

  const breath = Math.sin(totalTimeSec * Math.PI * 2 * 1.35);
  const engineVib = Math.sin(totalTimeSec * (32 + tel.rpmRatio * 48)) * (0.003 + tel.rpmRatio * 0.004);

  switch (nextState) {
    case 'idle': {
      targetTorsoLeanRad = breath * 0.028;
      targetHeadPitchRad = -breath * 0.035;
      targetPelvisLiftM = breath * 0.012;
      targetAnkleTiltRad = 0.02;
      targetHairLagRad = breath * 0.02;
      break;
    }
    case 'riding': {
      targetTorsoLeanRad = -0.05 + Math.sin(totalTimeSec * 8.5) * 0.018;
      targetHeadPitchRad = 0.04;
      targetPelvisLiftM = Math.sin(totalTimeSec * 9.0) * 0.008;
      targetAnkleTiltRad = -0.04;
      targetHairLagRad = Math.min(0.18, Math.abs(tel.speedMs) * 0.014);
      break;
    }
    case 'accelerating': {
      // Gas pulls rider back (+CCW), lifts chin slightly, sweeps mullet backward
      targetTorsoLeanRad = 0.14 * tel.throttle;
      targetHeadPitchRad = -0.06 * tel.throttle;
      targetPelvisLiftM = -0.014 * tel.throttle;
      targetAnkleTiltRad = 0.08 * tel.throttle;
      targetHairLagRad = 0.14 + Math.min(0.14, Math.abs(tel.speedMs) * 0.012);
      break;
    }
    case 'braking': {
      // Brake braces rider forward (-CW), tucks chin, presses sneakers forward on pegs
      targetTorsoLeanRad = -0.18 * tel.brake;
      targetHeadPitchRad = 0.11 * tel.brake;
      targetPelvisLiftM = -0.018 * tel.brake;
      targetAnkleTiltRad = -0.12 * tel.brake;
      targetHairLagRad = -0.08 * tel.brake;
      break;
    }
    case 'jumping': {
      // Upward launch extension: pelvis lifts lightly, chest opens, head tracks ahead
      const boost = Math.min(1, Math.max(0.25, tel.verticalVel / 6.5));
      targetTorsoLeanRad = 0.12 * boost;
      targetHeadPitchRad = -0.10 * boost;
      targetPelvisLiftM = 0.055 * boost;
      targetAnkleTiltRad = -0.16 * boost;
      targetHairLagRad = -0.16 * boost;
      break;
    }
    case 'falling': {
      // Falling anticipation: brace torso forward, knees tuck, hair lifts upward
      const drop = Math.min(1, Math.max(0.25, Math.abs(tel.verticalVel) / 8.0));
      targetTorsoLeanRad = -0.14 * drop;
      targetHeadPitchRad = 0.08 * drop;
      targetPelvisLiftM = 0.03 * drop;
      targetAnkleTiltRad = 0.14 * drop;
      targetHairLagRad = 0.22 * drop;
      break;
    }
    case 'landing': {
      // Smooth bell-shaped damped compression curve across 320ms
      const progress = 1 - landingTimerSec / 0.32;
      landingCompression = Math.sin(Math.min(1, Math.max(0, progress)) * Math.PI) * landingPeakIntensity;
      targetTorsoLeanRad = -0.24 * landingCompression;
      targetHeadPitchRad = 0.16 * landingCompression;
      targetPelvisLiftM = -0.065 * landingCompression;
      targetAnkleTiltRad = -0.14 * landingCompression;
      targetHairLagRad = -0.18 * landingCompression;
      break;
    }
    case 'crashed': {
      targetTorsoLeanRad = 0;
      targetHeadPitchRad = 0;
      targetPelvisLiftM = 0;
      targetAnkleTiltRad = 0;
      targetHairLagRad = 0;
      break;
    }
  }

  const blendRate = nextState === 'landing' || nextState === 'jumping' ? 18 : 11;
  const alpha = 1 - Math.exp(-blendRate * safeDt);

  const smoothTorsoLeanRad =
    runtime.smoothTorsoLeanRad + (targetTorsoLeanRad - runtime.smoothTorsoLeanRad) * alpha;
  const smoothHeadPitchRad =
    runtime.smoothHeadPitchRad + (targetHeadPitchRad - runtime.smoothHeadPitchRad) * alpha;
  const smoothPelvisLiftM =
    runtime.smoothPelvisLiftM + (targetPelvisLiftM - runtime.smoothPelvisLiftM) * alpha;
  const smoothAnkleTiltRad =
    runtime.smoothAnkleTiltRad + (targetAnkleTiltRad - runtime.smoothAnkleTiltRad) * alpha;
  const smoothHairLagRad =
    runtime.smoothHairLagRad + (targetHairLagRad - runtime.smoothHairLagRad) * alpha;

  const next: JamshidAnimRuntime = {
    state: nextState,
    stateTimeSec,
    totalTimeSec,
    landingTimerSec,
    landingPeakIntensity,
    smoothTorsoLeanRad,
    smoothHeadPitchRad,
    smoothPelvisLiftM,
    smoothAnkleTiltRad,
    smoothHairLagRad,
  };

  return {
    next,
    mod: {
      state: nextState,
      label: ANIM_STATE_LABELS[nextState],
      torsoLeanOffsetRad: smoothTorsoLeanRad,
      headPitchOffsetRad: smoothHeadPitchRad,
      pelvisLiftM: smoothPelvisLiftM,
      shoulderBobM: engineVib + (nextState === 'idle' ? breath * 0.008 : 0),
      ankleTiltRad: smoothAnkleTiltRad,
      hairLagRad: smoothHairLagRad,
      landingCompression,
    },
  };
}

export interface DualLimbIKSolution {
  farShoulder: Vec2Point;
  nearShoulder: Vec2Point;
  farHip: Vec2Point;
  nearHip: Vec2Point;
  farHandlebar: Vec2Point;
  nearHandlebar: Vec2Point;
  farFootpeg: Vec2Point;
  nearFootpeg: Vec2Point;
  farArmIK: TwoBoneIKResult;
  nearArmIK: TwoBoneIKResult;
  farLegIK: TwoBoneIKResult;
  nearLegIK: TwoBoneIKResult;
}

function localToWorldYUp(origin: Vec2Point, angleRad: number, lx: number, ly: number): Vec2Point {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return {
    x: origin.x + lx * c - ly * s,
    y: origin.y + lx * s + ly * c,
  };
}

/**
 * Computes exact dual-sided (far left + near right) 2-bone IK solutions locking both hands
 * to the motorcycle handlebars and both sneakers to the footpegs in Y-up meter world space.
 */
export function solveDualMountedIK(
  chassisPos: Vec2Point,
  chassisAngle: number,
  torsoPos: Vec2Point,
  torsoAngle: number,
  pelvisPos: Vec2Point,
  pelvisAngle: number,
  mod: JamshidAnimModulation
): DualLimbIKSolution {
  const effTorsoAngle = torsoAngle + mod.torsoLeanOffsetRad;

  // Lift/dip pelvis & torso softly along chassis up axis for breathing, jump lift, and landing dip
  const liftOffset = localToWorldYUp({ x: 0, y: 0 }, chassisAngle, 0, mod.pelvisLiftM);
  const bobOffset = localToWorldYUp({ x: 0, y: 0 }, chassisAngle, 0, mod.shoulderBobM);

  const adjTorsoPos: Vec2Point = {
    x: torsoPos.x + liftOffset.x + bobOffset.x,
    y: torsoPos.y + liftOffset.y + bobOffset.y,
  };
  const adjPelvisPos: Vec2Point = {
    x: pelvisPos.x + liftOffset.x,
    y: pelvisPos.y + liftOffset.y,
  };

  // Shoulder sockets tucked cleanly inside Jamshid's leather jacket silhouette
  const farShoulder = localToWorldYUp(adjTorsoPos, effTorsoAngle, 0.075, 0.325);
  const nearShoulder = localToWorldYUp(adjTorsoPos, effTorsoAngle, -0.015, 0.315);

  // Hip sockets on Jamshid's pelvis
  const farHip = localToWorldYUp(adjPelvisPos, pelvisAngle, 0.05, -0.04);
  const nearHip = localToWorldYUp(adjPelvisPos, pelvisAngle, -0.04, -0.05);

  // Handlebar & footpeg sockets on the motorcycle chassis (subtle 2.5D depth stagger for far vs near)
  const farHandlebar = localToWorldYUp(chassisPos, chassisAngle, 0.38, 0.46);
  const nearHandlebar = localToWorldYUp(chassisPos, chassisAngle, 0.33, 0.43);
  const farFootpeg = localToWorldYUp(chassisPos, chassisAngle, -0.04, -0.29);
  const nearFootpeg = localToWorldYUp(chassisPos, chassisAngle, -0.10, -0.34);

  const upperArmLen = 0.325;
  const forearmLen = 0.305;
  const thighLen = 0.365;
  const shinLen = 0.36;

  const farArmIK = solveTwoBoneIK(farShoulder, farHandlebar, upperArmLen, forearmLen, -1);
  const nearArmIK = solveTwoBoneIK(nearShoulder, nearHandlebar, upperArmLen, forearmLen, -1);
  const farLegIK = solveTwoBoneIK(farHip, farFootpeg, thighLen, shinLen, 1);
  const nearLegIK = solveTwoBoneIK(nearHip, nearFootpeg, thighLen, shinLen, 1);

  return {
    farShoulder,
    nearShoulder,
    farHip,
    nearHip,
    farHandlebar,
    nearHandlebar,
    farFootpeg,
    nearFootpeg,
    farArmIK,
    nearArmIK,
    farLegIK,
    nearLegIK,
  };
}

/**
 * Generates live animated pixel-space poses for the Rig Studio's 6 gameplay state previews
 * anchored around Jamshid's dedicated Phase 3 Motorcycle Riding Pose.
 */
export function evaluateStudioGameplayStatePose(
  baseRidingPose: RigPoseState,
  stateId: Exclude<JamshidAnimStateName, 'crashed'>,
  timeSec: number
): RigPoseState {
  const angles: Record<BoneId, number> = { ...baseRidingPose.angles };
  const rootOffset = { ...baseRidingPose.rootOffset };

  const wave = Math.sin(timeSec * Math.PI * 2 * 1.4);
  const fastWave = Math.sin(timeSec * Math.PI * 2 * 3.8);

  switch (stateId) {
    case 'idle': {
      // Calm breathing cycle + subtle head & shoulder float
      rootOffset.y += wave * 6;
      angles.spine += wave * 2.5;
      angles.neck -= wave * 2;
      angles.head -= wave * 2.5;
      angles.left_shoulder -= wave * 2;
      angles.right_shoulder -= wave * 2;
      angles.left_elbow += wave * 3;
      angles.right_elbow += wave * 3;
      break;
    }
    case 'riding': {
      // Rhythmic trail suspension bounce
      const bounce = Math.sin(timeSec * Math.PI * 2 * 2.4);
      rootOffset.y += bounce * 10;
      angles.pelvis += bounce * 2;
      angles.spine += 2 + bounce * 3.5;
      angles.head -= bounce * 4;
      angles.left_hip -= bounce * 4;
      angles.right_hip -= bounce * 4;
      angles.left_knee += bounce * 7;
      angles.right_knee += bounce * 7;
      angles.left_shoulder += bounce * 4;
      angles.right_shoulder += bounce * 4;
      angles.left_elbow -= bounce * 5;
      angles.right_elbow -= bounce * 5;
      break;
    }
    case 'accelerating': {
      // Leaning back under hard throttle, elbows opening, chin lifted
      const surge = 0.72 + 0.28 * Math.sin(timeSec * 4.5);
      rootOffset.x -= 14 * surge;
      rootOffset.y += 4 * surge;
      angles.pelvis -= 8 * surge;
      angles.spine -= 14 * surge;
      angles.neck += 4 * surge;
      angles.head += 6 * surge;
      angles.left_shoulder -= 12 * surge;
      angles.right_shoulder -= 12 * surge;
      angles.left_elbow += 22 * surge;
      angles.right_elbow += 18 * surge;
      angles.left_hip += 6 * surge;
      angles.right_hip += 6 * surge;
      break;
    }
    case 'braking': {
      // Leaning forward over handlebars, deep elbow bend, bracing legs
      const brace = 0.75 + 0.25 * Math.sin(timeSec * 4.0);
      rootOffset.x += 16 * brace;
      rootOffset.y += 12 * brace;
      angles.pelvis += 8 * brace;
      angles.spine += 14 * brace;
      angles.neck -= 8 * brace;
      angles.head -= 8 * brace;
      angles.left_shoulder += 14 * brace;
      angles.right_shoulder += 14 * brace;
      angles.left_elbow -= 18 * brace;
      angles.right_elbow -= 22 * brace;
      angles.left_ankle += 10 * brace;
      angles.right_ankle += 10 * brace;
      break;
    }
    case 'jumping': {
      // Rising airborne extension off the saddle
      const arc = 0.65 + 0.35 * Math.sin(timeSec * 3.4);
      rootOffset.y -= 36 * arc;
      angles.pelvis -= 6 * arc;
      angles.spine -= 10 * arc;
      angles.head -= 6 * arc;
      angles.left_shoulder -= 8 * arc;
      angles.right_shoulder -= 10 * arc;
      angles.left_elbow += 14 * arc;
      angles.right_elbow += 14 * arc;
      angles.left_hip += 14 * arc;
      angles.right_hip += 14 * arc;
      angles.left_knee -= 16 * arc;
      angles.right_knee -= 16 * arc;
      angles.left_ankle += 14 * arc;
      angles.right_ankle += 14 * arc;
      break;
    }
    case 'falling': {
      // Airborne descent brace with tucked knees & forward tilt
      const hover = Math.sin(timeSec * 3.8);
      rootOffset.y -= 18 - hover * 10;
      angles.pelvis += 6;
      angles.spine += 10 + fastWave * 2;
      angles.neck -= 6;
      angles.head -= 4 + hover * 3;
      angles.left_hip -= 12;
      angles.right_hip -= 12;
      angles.left_knee += 16;
      angles.right_knee += 16;
      angles.left_ankle -= 10;
      angles.right_ankle -= 10;
      break;
    }
    case 'landing': {
      // Repeating damped shock-absorption impact cycle
      const cycle = (timeSec * 1.1) % 1;
      const impact = cycle < 0.45 ? Math.sin((cycle / 0.45) * Math.PI) : 0;
      rootOffset.y += 32 * impact;
      angles.pelvis += 10 * impact;
      angles.spine += 16 * impact;
      angles.neck -= 10 * impact;
      angles.head += 10 * impact;
      angles.left_shoulder += 14 * impact;
      angles.right_shoulder += 14 * impact;
      angles.left_elbow -= 20 * impact;
      angles.right_elbow -= 20 * impact;
      angles.left_hip -= 14 * impact;
      angles.right_hip -= 14 * impact;
      angles.left_knee += 20 * impact;
      angles.right_knee += 20 * impact;
      break;
    }
  }

  return { rootOffset, angles };
}
