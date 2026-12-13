/**
 * Pure, deterministic rider lean, detached crash tumble/slide + slope-alignment physics,
 * and world-space ground grass/road-marking placement helpers.
 * Zero DOM dependencies so every physical invariant is directly unit-testable.
 */
import type { Vec2Point } from './types';

export interface RiderLeanInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  grounded: boolean;
  forwardAccelMps2?: number;
  currentLeanRad: number;
  dt: number;
}

/**
 * Computes Jamshid's visual torso/sprite rotation angle (in Canvas Y-down radians,
 * where negative = leaning BACKWARD toward tail, positive = leaning FORWARD toward bars)
 * strictly pivoted around his hips/seat contact point.
 *
 * - Accelerating on ground: natural backward inertia lean (-5° to -10°)
 * - Braking on ground: subtle forward lean (+5° to +8°)
 * - Mid-air: smooth responsive tilt matching Gas/Brake balance inputs
 */
export function stepRiderVisualLeanRad(input: RiderLeanInput): number {
  const DEG = Math.PI / 180;
  let targetDeg = 0;

  const gas = Math.max(0, Math.min(1, input.throttle));
  const brake = Math.max(0, Math.min(1, input.brake));

  if (input.grounded) {
    if (gas > 0.05 && brake < 0.05) {
      const accelBoost = Math.max(0, Math.min(1, (input.forwardAccelMps2 ?? 3.5) / 8.0));
      targetDeg = -(5.5 + 4.0 * accelBoost) * gas;
    } else if (brake > 0.05 && gas < 0.05) {
      targetDeg = (5.5 + 2.0 * brake) * brake;
    } else {
      targetDeg = 0;
    }
  } else {
    if (gas > 0.05 && brake < 0.05) {
      targetDeg = -11.5 * gas;
    } else if (brake > 0.05 && gas < 0.05) {
      targetDeg = 10.5 * brake;
    } else {
      targetDeg = 0;
    }
  }

  const targetRad = targetDeg * DEG;
  const responseRate = input.grounded ? 8.5 : 10.0;
  const alpha = 1 - Math.exp(-responseRate * Math.max(0.001, input.dt));
  return input.currentLeanRad + (targetRad - input.currentLeanRad) * alpha;
}

export interface DetachedRiderBody {
  active: boolean;
  /** World-space position of sprawled rider center of mass (meters, Y-up). */
  x: number;
  y: number;
  /** World-space linear velocity (m/s). */
  vx: number;
  vy: number;
  /** World-space orientation (radians, Y-up CCW positive). Aligns to road tangent slope on landing. */
  angle: number;
  /** Angular tumble velocity (rad/s). */
  omega: number;
  /** Number of ground impacts experienced so far. */
  bounces: number;
  /** True while sliding or resting directly on the terrain surface. */
  grounded: boolean;
  /** Exact terrain tangent slope beneath the rider (radians, Y-up). */
  groundSlopeRad: number;
}

/** Vertical distance from sprawled rider center-of-mass down to his ground-contact belly/hands/shoes baseline. */
export const SPRAWLED_RIDER_HALF_HEIGHT_M = 0.23;

function normalizeAngleRad(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function createDetachedRiderBody(
  worldX: number,
  worldY: number,
  bikeVx: number,
  bikeVy: number,
  initialAngle: number,
  chassisAngularVel: number,
  groundYAtSpawn?: number
): DetachedRiderBody {
  const dir = bikeVx >= -0.4 ? 1 : -1;
  // Inherit motorcycle forward momentum + clean ejection impulse so Jamshid clearly separates from bike
  const launchVx = bikeVx * 0.94 + dir * (2.2 + Math.min(2.8, Math.abs(bikeVx) * 0.18));
  const launchVy = Math.max(2.6, bikeVy * 0.55 + 3.4);
  const spinSign = Math.abs(chassisAngularVel) > 0.6 ? Math.sign(chassisAngularVel) : -dir;
  const launchOmega = spinSign * (3.2 + Math.min(2.6, Math.abs(bikeVx) * 0.18));

  const safeStartY =
    groundYAtSpawn !== undefined
      ? Math.max(worldY + 0.14, groundYAtSpawn + SPRAWLED_RIDER_HALF_HEIGHT_M + 0.16)
      : worldY + 0.14;

  // Start near upright/sprawled orientation so the tumble transitions naturally onto his belly
  const startAngle = normalizeAngleRad(initialAngle) * 0.35;

  return {
    active: true,
    x: worldX,
    y: safeStartY,
    vx: launchVx,
    vy: launchVy,
    angle: startAngle,
    omega: launchOmega,
    bounces: 0,
    grounded: false,
    groundSlopeRad: 0,
  };
}

/**
 * Advances detached sprawled rider 2D crash physics:
 * - Airborne: gravity, light drag, free tumble spin.
 * - Impact & Slide: collides cleanly against the terrain contour across his body span so
 *   neither head nor sneakers sink into hills, bounces naturally on high-speed impact,
 *   slides along the road with ground friction, and smoothly aligns his rotation angle
 *   to match the exact terrain tangent slope beneath him as he comes to rest.
 */
export function stepDetachedRiderBody(
  body: DetachedRiderBody,
  dt: number,
  gravity: number,
  sampleGroundY: (worldX: number) => number
): void {
  if (!body.active) return;
  const safeDt = Math.min(Math.max(dt, 0.001), 1 / 30);

  // Gravity & light air drag
  body.vy -= gravity * safeDt;
  body.vx *= Math.max(0.92, 1 - 0.14 * safeDt);

  body.x += body.vx * safeDt;
  body.y += body.vy * safeDt;
  body.angle = normalizeAngleRad(body.angle + body.omega * safeDt);

  // Sample terrain across sprawled body length (~1.1m span) so head/torso/feet never sink on crests
  const halfSpan = 0.55;
  const gCenter = sampleGroundY(body.x);
  const gLeft = sampleGroundY(body.x - halfSpan);
  const gRight = sampleGroundY(body.x + halfSpan);

  const tx = halfSpan * 2;
  const ty = gRight - gLeft;
  const tLen = Math.hypot(tx, ty) || 1;
  const ux = tx / tLen;
  const uy = ty / tLen;
  const nx = -uy;
  const ny = ux;
  const slopeRad = Math.atan2(uy, ux);
  body.groundSlopeRad = slopeRad;

  // Support height accounts for both center and chord midpoint so convex hilltops don't clip his belly
  const supportGroundY = Math.max(gCenter, (gLeft + gRight) * 0.5);
  // Extra vertical clearance proportional to |sin(angle - slope)| while tumbling so head/legs don't clip ground
  const tiltDiff = Math.abs(Math.sin(normalizeAngleRad(body.angle - slopeRad)));
  const dynamicHalfH = SPRAWLED_RIDER_HALF_HEIGHT_M + tiltDiff * 0.24;
  const minCenterY = supportGroundY + dynamicHalfH;

  if (body.y <= minCenterY) {
    body.y = minCenterY;
    const vn = body.vx * nx + body.vy * ny;
    const vt = body.vx * ux + body.vy * uy;

    if (vn < -1.15 && body.bounces < 2) {
      // Natural damped ground impact bounce
      const restitution = body.bounces === 0 ? 0.34 : 0.16;
      const newVn = -vn * restitution;
      const newVt = vt * 0.78;
      body.vx = newVt * ux + newVn * nx;
      body.vy = newVt * uy + newVn * ny;
      body.omega *= 0.45;
      body.bounces += 1;
      body.grounded = false;
    } else {
      // Grounded road slide + smooth alignment flat to exact terrain tangent slope
      body.grounded = true;
      // Tangential friction sliding along road + mild gravity pull on steep slopes
      const frictionRate = 3.8;
      let nextVt = vt * Math.max(0, 1 - frictionRate * safeDt);
      // Tiny slope slide if hill is very steep, otherwise static friction holds him still
      if (Math.abs(uy) > 0.42 && Math.abs(nextVt) > 0.15) {
        nextVt -= gravity * uy * 0.32 * safeDt;
      }
      if (Math.abs(nextVt) < 0.06) {
        nextVt = 0;
      }

      body.vx = nextVt * ux;
      body.vy = nextVt * uy;

      // Smoothly rotate sprawled body to lie flat parallel to the road slope beneath him
      const angleErr = normalizeAngleRad(slopeRad - body.angle);
      const alignAlpha = 1 - Math.exp(-10.5 * safeDt);
      body.angle = normalizeAngleRad(body.angle + angleErr * alignAlpha);
      body.omega *= Math.max(0, 1 - 12.0 * safeDt);
    }
  } else {
    body.grounded = false;
    body.omega *= Math.max(0.92, 1 - 0.3 * safeDt);
  }
}

export interface WorldGrassTuft {
  id: number;
  worldX: number;
  scale: number;
  variant: 0 | 1 | 2;
}

/**
 * Generates strictly world-space anchored grass tuft positions within [viewLeft, viewRight].
 * Every tuft's worldX is a pure function of its integer cell index (completely independent
 * of camera.x or terrain array startIdx) so tufts never slide or crawl as the camera moves.
 */
export function getVisibleWorldGrassTufts(
  viewLeft: number,
  viewRight: number,
  spacingM = 2.35
): WorldGrassTuft[] {
  const tufts: WorldGrassTuft[] = [];
  const kStart = Math.floor(viewLeft / spacingM) - 1;
  const kEnd = Math.ceil(viewRight / spacingM) + 1;

  for (let k = kStart; k <= kEnd; k++) {
    const h1 = Math.sin(k * 127.1 + 311.7) * 43758.5453123;
    const f1 = h1 - Math.floor(h1);
    const h2 = Math.sin(k * 269.5 + 183.3) * 43758.5453123;
    const f2 = h2 - Math.floor(h2);

    const worldX = k * spacingM + (f1 - 0.5) * spacingM * 0.55;
    if (worldX < viewLeft - 0.5 || worldX > viewRight + 0.5) continue;

    tufts.push({
      id: k,
      worldX,
      scale: 0.78 + f2 * 0.52,
      variant: (Math.abs(k) % 3) as 0 | 1 | 2,
    });
  }
  return tufts;
}

export interface RoadPathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
}

export const ROAD_DASH_LENGTH_M = 0.75;
export const ROAD_DASH_GAP_M = 0.72;
export const ROAD_DASH_PERIOD_M = ROAD_DASH_LENGTH_M + ROAD_DASH_GAP_M;

function sampleYAtCursor(
  terrain: readonly Vec2Point[],
  cursor: number,
  endIdx: number,
  x: number
): number {
  const p0 = terrain[cursor];
  if (cursor >= endIdx) return p0.y;
  const p1 = terrain[cursor + 1];
  const dx = p1.x - p0.x;
  const t = dx > 1e-5 ? (x - p0.x) / dx : 0;
  return p0.y + (p1.y - p0.y) * Math.max(0, Math.min(1, t));
}

/**
 * Emits strictly world-space anchored road centerline dash segments along terrain[startIdx..endIdx]
 * into `sink` without heap allocations. Dash coordinates depend only on integer world indices
 * (never terrain slice startIdx), so road paint stays nailed in place as the motorcycle moves.
 */
export function traceWorldSpaceRoadDashes(
  sink: RoadPathSink,
  terrain: readonly Vec2Point[],
  startIdx: number,
  endIdx: number,
  yOffset = -0.015,
  dashLengthM = ROAD_DASH_LENGTH_M,
  periodM = ROAD_DASH_PERIOD_M
): void {
  if (terrain.length < 2) return;
  const safeStart = Math.max(0, startIdx);
  const safeEnd = Math.min(terrain.length - 1, endIdx);
  if (safeEnd <= safeStart) return;

  const minX = terrain[safeStart].x;
  const maxX = terrain[safeEnd].x;
  if (maxX <= minX) return;

  const kStart = Math.floor(minX / periodM);
  const kEnd = Math.floor(maxX / periodM);
  let tCursor = safeStart;

  for (let k = kStart; k <= kEnd; k++) {
    const xStart = k * periodM;
    const xEnd = xStart + dashLengthM;
    if (xEnd <= minX || xStart >= maxX) continue;

    const sx0 = xStart < minX ? minX : xStart;
    const sx1 = xEnd > maxX ? maxX : xEnd;
    if (sx1 <= sx0 + 1e-4) continue;

    while (tCursor + 1 <= safeEnd && terrain[tCursor + 1].x <= sx0) {
      tCursor++;
    }
    const sy0 = sampleYAtCursor(terrain, tCursor, safeEnd, sx0) + yOffset;
    sink.moveTo(sx0, sy0);

    while (tCursor + 1 <= safeEnd && terrain[tCursor + 1].x < sx1) {
      tCursor++;
      sink.lineTo(terrain[tCursor].x, terrain[tCursor].y + yOffset);
    }
    const sy1 = sampleYAtCursor(terrain, tCursor, safeEnd, sx1) + yOffset;
    sink.lineTo(sx1, sy1);
  }
}
