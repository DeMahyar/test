/**
 * Pure physics-to-render interpolation utilities for silky-smooth frame pacing
 * across 60Hz, 90Hz, and 120Hz displays without modifying fixed-step Box2D physics.
 */

import type { Vec2Point } from './types';

export interface BodyPose2D {
  x: number;
  y: number;
  angle: number;
}

export interface LimbPose2D {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  angle: number;
  length: number;
}

export interface WorldPoseFrame {
  chassis: BodyPose2D;
  frontFork: BodyPose2D;
  frontWheel: BodyPose2D;
  rearSwingarm: BodyPose2D;
  rearWheel: BodyPose2D;
  pelvis: BodyPose2D;
  torso: BodyPose2D;
  head: BodyPose2D;
  riderVisualLeanRad: number;
  ragdollLimbs?: {
    upperArm: LimbPose2D;
    forearm: LimbPose2D;
    thigh: LimbPose2D;
    shin: LimbPose2D;
    leftUpperArm: LimbPose2D;
    leftForearm: LimbPose2D;
    leftThigh: LimbPose2D;
    leftShin: LimbPose2D;
  };
}

export function clampAlpha(alpha: number): number {
  if (!Number.isFinite(alpha)) return 1;
  return alpha <= 0 ? 0 : alpha >= 1 ? 1 : alpha;
}

export function lerpScalar(a: number, b: number, alpha: number): number {
  return a + (b - a) * alpha;
}

/**
 * Shortest-arc angular interpolation so wheel spins and 360-degree flips
 * never jump across the -PI/+PI discontinuity.
 */
export function lerpAngleShortest(prevRad: number, currRad: number, alpha: number): number {
  let diff = currRad - prevRad;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return prevRad + diff * alpha;
}

export function lerpVec2(prev: Vec2Point, curr: Vec2Point, alpha: number): Vec2Point {
  return {
    x: prev.x + (curr.x - prev.x) * alpha,
    y: prev.y + (curr.y - prev.y) * alpha,
  };
}

export function lerpBodyPose(prev: BodyPose2D, curr: BodyPose2D, alpha: number): BodyPose2D {
  return {
    x: lerpScalar(prev.x, curr.x, alpha),
    y: lerpScalar(prev.y, curr.y, alpha),
    angle: lerpAngleShortest(prev.angle, curr.angle, alpha),
  };
}

/** Transforms a local point by a 2D body pose (matches Box2D getWorldPoint). */
export function localToWorldPose(pose: BodyPose2D, local: Vec2Point): Vec2Point {
  const c = Math.cos(pose.angle);
  const s = Math.sin(pose.angle);
  return {
    x: pose.x + local.x * c - local.y * s,
    y: pose.y + local.x * s + local.y * c,
  };
}

export function lerpLimbPose(prev: LimbPose2D, curr: LimbPose2D, alpha: number): {
  start: Vec2Point;
  end: Vec2Point;
  angle: number;
  length: number;
} {
  return {
    start: {
      x: lerpScalar(prev.startX, curr.startX, alpha),
      y: lerpScalar(prev.startY, curr.startY, alpha),
    },
    end: {
      x: lerpScalar(prev.endX, curr.endX, alpha),
      y: lerpScalar(prev.endY, curr.endY, alpha),
    },
    angle: lerpAngleShortest(prev.angle, curr.angle, alpha),
    length: curr.length,
  };
}
