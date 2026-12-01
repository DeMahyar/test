import type { Vec2Point } from './types';

export interface TwoBoneIKResult {
  midPoint: Vec2Point;
  endPoint: Vec2Point;
  upperAngleRad: number;
  lowerAngleRad: number;
  bendAngleDeg: number;
  extensionRatio: number; // 0..1 (1 = fully extended)
}

/**
 * Analytical 2-Bone Inverse Kinematics solver (Law of Cosines) in 2D Y-up world coordinates.
 *
 * @param root       World position of the root joint (shoulder or hip)
 * @param target     World position of the end effector target (handlebar grip or footpeg)
 * @param upperLen   Length of the proximal bone (upper arm or thigh)
 * @param lowerLen   Length of the distal bone (forearm or shin)
 * @param bendSign   +1 bends counter-clockwise from root->target vector (e.g. knee bending forward),
 *                   -1 bends clockwise from root->target vector (e.g. elbow bending downward)
 */
export function solveTwoBoneIK(
  root: Vec2Point,
  target: Vec2Point,
  upperLen: number,
  lowerLen: number,
  bendSign: 1 | -1
): TwoBoneIKResult {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const rawDist = Math.hypot(dx, dy);

  const maxReach = Math.max(0.001, (upperLen + lowerLen) * 0.996);
  const minReach = Math.max(0.001, Math.abs(upperLen - lowerLen) + 0.004);
  const clampedDist = Math.min(Math.max(rawDist, minReach), maxReach);

  const baseAngle = rawDist > 1e-6 ? Math.atan2(dy, dx) : 0;

  // Law of cosines for the angle between root->target and upper bone
  const cosShoulder =
    (upperLen * upperLen + clampedDist * clampedDist - lowerLen * lowerLen) /
    (2 * upperLen * clampedDist);
  const safeCosShoulder = Math.min(1, Math.max(-1, cosShoulder));
  const shoulderOffset = Math.acos(safeCosShoulder);

  const upperAngleRad = baseAngle + bendSign * shoulderOffset;

  const midPoint: Vec2Point = {
    x: root.x + Math.cos(upperAngleRad) * upperLen,
    y: root.y + Math.sin(upperAngleRad) * upperLen,
  };

  // End point placed along exact distance (matches target when within reach)
  const endPoint: Vec2Point =
    rawDist <= maxReach && rawDist >= minReach
      ? { x: target.x, y: target.y }
      : {
          x: root.x + Math.cos(baseAngle) * clampedDist,
          y: root.y + Math.sin(baseAngle) * clampedDist,
        };

  const lowerAngleRad = Math.atan2(endPoint.y - midPoint.y, endPoint.x - midPoint.x);

  // Interior joint flexion angle (180° = fully straight, smaller = deeper bend)
  const cosJoint =
    (upperLen * upperLen + lowerLen * lowerLen - clampedDist * clampedDist) /
    (2 * upperLen * lowerLen);
  const safeCosJoint = Math.min(1, Math.max(-1, cosJoint));
  const bendAngleDeg = (Math.acos(safeCosJoint) * 180) / Math.PI;

  const extensionRatio = Math.min(1, Math.max(0, clampedDist / (upperLen + lowerLen)));

  return {
    midPoint,
    endPoint,
    upperAngleRad,
    lowerAngleRad,
    bendAngleDeg,
    extensionRatio,
  };
}

export interface SpringDamperMetrics {
  stiffnessK: number; // N/m
  dampingC: number; // N*s/m
  omegaRadPerSec: number; // rad/s
  naturalPeriodSec: number; // s
  regime: 'Underdamped' | 'Critically Damped' | 'Overdamped';
}

/**
 * Converts Box2D / Unity SpringJoint2D parameters (effective mass, frequencyHz, dampingRatio)
 * into classical physical spring-mass-damper constants:
 *   omega = 2 * pi * f
 *   k = m * omega^2
 *   c = 2 * zeta * m * omega
 */
export function computeSpringDamperMetrics(
  effectiveMassKg: number,
  frequencyHz: number,
  dampingRatio: number
): SpringDamperMetrics {
  const safeMass = Math.max(0.1, effectiveMassKg);
  const safeFreq = Math.max(0.1, frequencyHz);
  const safeZeta = Math.max(0, dampingRatio);

  const omegaRadPerSec = 2 * Math.PI * safeFreq;
  const stiffnessK = safeMass * omegaRadPerSec * omegaRadPerSec;
  const dampingC = 2 * safeZeta * safeMass * omegaRadPerSec;
  const naturalPeriodSec = 1 / safeFreq;

  let regime: SpringDamperMetrics['regime'] = 'Underdamped';
  if (Math.abs(safeZeta - 1.0) <= 0.05) {
    regime = 'Critically Damped';
  } else if (safeZeta > 1.05) {
    regime = 'Overdamped';
  }

  return {
    stiffnessK,
    dampingC,
    omegaRadPerSec,
    naturalPeriodSec,
    regime,
  };
}

export interface WeightedMassPoint {
  x: number;
  y: number;
  mass: number;
}

/**
 * Computes exact composite center of mass across multiple rigid bodies.
 */
export function computeCombinedCoM(bodies: WeightedMassPoint[]): Vec2Point & { totalMass: number } {
  let totalMass = 0;
  let sumX = 0;
  let sumY = 0;

  for (const body of bodies) {
    if (body.mass > 0 && Number.isFinite(body.x) && Number.isFinite(body.y)) {
      totalMass += body.mass;
      sumX += body.x * body.mass;
      sumY += body.y * body.mass;
    }
  }

  if (totalMass <= 0) {
    return { x: 0, y: 0, totalMass: 0 };
  }

  return {
    x: sumX / totalMass,
    y: sumY / totalMass,
    totalMass,
  };
}
