import type { RenderSnapshot } from '../physics/motorcycleWorld';
import type { Vec2Point } from '../physics/types';
import {
  solveDualMountedIK,
  type DualLimbIKSolution,
  type JamshidAnimModulation,
} from './jamshidAnimState';

const ASSET_BASE = '/Jamshid_Character_Assets';

export const JAMSHID_ASSET_FILES: Record<string, string> = {
  arm_left_upper: 'Arms/arm_left_upper.png',
  arm_left_forearm: 'Arms/arm_left_forearm.png',
  hand_left: 'Hands/hand_left.png',
  leg_left_thigh: 'Legs/leg_left_thigh.png',
  leg_left_shin: 'Legs/leg_left_shin.png',
  shoe_left: 'Shoes/shoe_left.png',
  pelvis: 'Legs/pelvis.png',
  neck: 'Head/neck.png',
  torso_tshirt: 'Torso/torso_tshirt.png',
  torso_jacket: 'Torso/torso_jacket.png',
  head_base: 'Head/head_base.png',
  face: 'Head/face.png',
  hair: 'Head/hair.png',
  leg_right_thigh: 'Legs/leg_right_thigh.png',
  leg_right_shin: 'Legs/leg_right_shin.png',
  shoe_right: 'Shoes/shoe_right.png',
  arm_right_upper: 'Arms/arm_right_upper.png',
  arm_right_forearm: 'Arms/arm_right_forearm.png',
  hand_right: 'Hands/hand_right.png',
};

const BACK_PASS_SLOTS = new Set([
  'arm_left_upper',
  'arm_left_forearm',
  'hand_left',
  'leg_left_thigh',
  'leg_left_shin',
  'shoe_left',
]);

export interface CachedJamshidSprite {
  source: HTMLCanvasElement | HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
}

function bakeSpriteBitmap(img: HTMLImageElement, isBackPass: boolean): CachedJamshidSprite {
  const naturalWidth = img.naturalWidth;
  const naturalHeight = img.naturalHeight;
  if (typeof document === 'undefined' || naturalWidth === 0 || naturalHeight === 0) {
    return { source: img, naturalWidth, naturalHeight };
  }

  const maxDim = 256;
  const scale = Math.min(1, maxDim / Math.max(naturalWidth, naturalHeight));
  const w = Math.max(1, Math.round(naturalWidth * scale));
  const h = Math.max(1, Math.round(naturalHeight * scale));

  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const octx = off.getContext('2d');
  if (!octx) {
    return { source: img, naturalWidth, naturalHeight };
  }

  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(img, 0, 0, w, h);

  // Pre-bake subtle 2.5D depth darkening for far-side limbs once at load time (zero per-frame ctx.filter)
  if (isBackPass) {
    octx.globalCompositeOperation = 'source-atop';
    octx.fillStyle = 'rgba(10, 14, 24, 0.20)';
    octx.fillRect(0, 0, w, h);
    octx.globalCompositeOperation = 'source-over';
  }

  return { source: off, naturalWidth, naturalHeight };
}

/**
 * Shared singleton preloader for all 19 transparent Jamshid PNG-32 body parts.
 * Loads once, bakes fast GPU/CPU-friendly 256px offscreen bitmaps, and stays cached across views.
 */
export class JamshidSpriteAtlas {
  public readonly images = new Map<string, HTMLImageElement>();
  public readonly sprites = new Map<string, CachedJamshidSprite>();
  public loadedCount = 0;
  public readonly totalCount = Object.keys(JAMSHID_ASSET_FILES).length;
  private listeners = new Set<() => void>();

  constructor() {
    if (typeof Image === 'undefined') return;
    for (const [slotId, relPath] of Object.entries(JAMSHID_ASSET_FILES)) {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        this.sprites.set(slotId, bakeSpriteBitmap(img, BACK_PASS_SLOTS.has(slotId)));
        this.loadedCount += 1;
        this.notify();
      };
      img.src = `${ASSET_BASE}/${relPath}`;
      this.images.set(slotId, img);
    }
  }

  public isReady(): boolean {
    return this.loadedCount >= this.totalCount;
  }

  public get(slotId: string): CachedJamshidSprite | null {
    const cached = this.sprites.get(slotId);
    if (cached) return cached;
    const img = this.images.get(slotId);
    if (!img || !img.complete || img.naturalWidth === 0) return null;
    const baked = bakeSpriteBitmap(img, BACK_PASS_SLOTS.has(slotId));
    this.sprites.set(slotId, baked);
    return baked;
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }
}

let sharedAtlas: JamshidSpriteAtlas | null = null;

export function getSharedJamshidAtlas(): JamshidSpriteAtlas {
  if (!sharedAtlas) {
    sharedAtlas = new JamshidSpriteAtlas();
  }
  return sharedAtlas;
}

// Canonical pixel-to-meter scale matching Jamshid's Hill Climb Racing proportions on the dirt bike
const BASE_M_PER_PX = 0.00182;

function localToWorld(origin: Vec2Point, angleRad: number, lx: number, ly: number): Vec2Point {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return {
    x: origin.x + lx * c - ly * s,
    y: origin.y + lx * s + ly * c,
  };
}

/**
 * Draws a PNG sprite upright inside a Y-up Canvas2D meter-space coordinate system.
 */
function drawWorldSprite(
  ctx: CanvasRenderingContext2D,
  sprite: CachedJamshidSprite | null,
  worldPos: Vec2Point,
  worldAngleRad: number,
  pivotX: number,
  pivotY: number,
  scaleX: number,
  scaleY: number
): void {
  if (!sprite) return;
  ctx.save();
  ctx.translate(worldPos.x, worldPos.y);
  ctx.rotate(worldAngleRad);
  // Flip local Y so Y-down PNG pixels draw upright inside Y-up physics world
  ctx.scale(scaleX, -scaleY);
  ctx.drawImage(
    sprite.source,
    -sprite.naturalWidth * pivotX,
    -sprite.naturalHeight * pivotY,
    sprite.naturalWidth,
    sprite.naturalHeight
  );
  ctx.restore();
}

/**
 * Draws a bilateral limb PNG (whose bone runs vertically downward in PNG pixels from pivotY to endPivotY)
 * connecting two Y-up world joints (start -> end) with exact length fit and zero joint gaps.
 */
function drawLimbSegmentSprite(
  ctx: CanvasRenderingContext2D,
  sprite: CachedJamshidSprite | null,
  start: Vec2Point,
  end: Vec2Point,
  pivotX: number,
  pivotY: number,
  endPivotY: number,
  widthScaleMultiplier: number
): void {
  if (!sprite) return;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const segLen = Math.max(0.05, Math.hypot(dx, dy));
  const segAngle = Math.atan2(dy, dx);
  // In Y-up world space after scale(sx, -sy), PNG +Y points along -Y (-PI/2)
  const worldAngle = segAngle + Math.PI * 0.5;

  const spanPx = Math.max(40, sprite.naturalHeight * (endPivotY - pivotY));
  const scaleY = segLen / spanPx;
  const scaleX = BASE_M_PER_PX * widthScaleMultiplier;

  drawWorldSprite(ctx, sprite, start, worldAngle, pivotX, pivotY, scaleX, scaleY);
}

export interface JamshidWorldPoseCache {
  ik: DualLimbIKSolution;
  pelvisWorld: Vec2Point;
  pelvisAngle: number;
  torsoWorld: Vec2Point;
  torsoAngle: number;
  neckWorld: Vec2Point;
  headWorld: Vec2Point;
  headAngle: number;
}

/**
 * Computes Jamshid's full mounted/crashed world transforms once per frame so Back Pass
 * and Front Pass share exact coordinates on either side of the motorcycle chassis.
 */
export function computeJamshidWorldPose(
  snap: RenderSnapshot,
  mod: JamshidAnimModulation
): JamshidWorldPoseCache {
  const liftOffset = snap.crashed
    ? { x: 0, y: 0 }
    : localToWorld({ x: 0, y: 0 }, snap.chassisAngle, 0, mod.pelvisLiftM);
  const bobOffset = snap.crashed
    ? { x: 0, y: 0 }
    : localToWorld({ x: 0, y: 0 }, snap.chassisAngle, 0, mod.shoulderBobM);

  const pelvisWorld: Vec2Point = {
    x: snap.pelvisPos.x + liftOffset.x,
    y: snap.pelvisPos.y + liftOffset.y,
  };
  const pelvisAngle = snap.pelvisAngle;

  const torsoWorld: Vec2Point = {
    x: snap.torsoPos.x + liftOffset.x + bobOffset.x,
    y: snap.torsoPos.y + liftOffset.y + bobOffset.y,
  };
  const torsoAngle = snap.crashed ? snap.torsoAngle : snap.torsoAngle + mod.torsoLeanOffsetRad;

  const neckWorld = localToWorld(torsoWorld, torsoAngle, 0.025, 0.40);
  const headWorld: Vec2Point = snap.crashed
    ? snap.headPos
    : localToWorld(neckWorld, torsoAngle, 0.015, 0.055);
  const headAngle = snap.crashed ? snap.headAngle : snap.headAngle + mod.headPitchOffsetRad;

  const ik = solveDualMountedIK(
    snap.chassisPos,
    snap.chassisAngle,
    snap.torsoPos,
    snap.torsoAngle,
    snap.pelvisPos,
    snap.pelvisAngle,
    mod
  );

  return {
    ik,
    pelvisWorld,
    pelvisAngle,
    torsoWorld,
    torsoAngle,
    neckWorld,
    headWorld,
    headAngle,
  };
}

/**
 * PASS 1 (BEHIND MOTORCYCLE FRAME):
 * Renders Jamshid's far-side arm (left) and far-side leg (left) behind the bike's tank,
 * saddle, and engine with subtle depth darkening for crisp 2.5D straddling depth.
 */
export function drawJamshidBackPass(
  ctx: CanvasRenderingContext2D,
  snap: RenderSnapshot,
  mod: JamshidAnimModulation,
  pose: JamshidWorldPoseCache,
  atlas: JamshidSpriteAtlas
): void {
  const { ik } = pose;

  if (snap.crashed && snap.ragdollLimbs) {
    // Subtle staggered far-side ragdoll limbs trailing the near ragdoll limbs
    const ox = 0.05;
    const oy = 0.03;
    const shift = (p: Vec2Point): Vec2Point => ({ x: p.x + ox, y: p.y + oy });

    drawLimbSegmentSprite(
      ctx,
      atlas.get('arm_left_upper'),
      shift(snap.ragdollLimbs.upperArm.start),
      shift(snap.ragdollLimbs.upperArm.end),
      0.5,
      0.16,
      0.84,
      0.84
    );
    drawWorldSprite(
      ctx,
      atlas.get('hand_left'),
      shift(snap.ragdollLimbs.forearm.end),
      snap.ragdollLimbs.forearm.angle,
      0.22,
      0.5,
      BASE_M_PER_PX * 0.62,
      BASE_M_PER_PX * 0.62
    );
    drawLimbSegmentSprite(
      ctx,
      atlas.get('arm_left_forearm'),
      shift(snap.ragdollLimbs.forearm.start),
      shift(snap.ragdollLimbs.forearm.end),
      0.5,
      0.15,
      0.87,
      0.82
    );
    drawLimbSegmentSprite(
      ctx,
      atlas.get('leg_left_thigh'),
      shift(snap.ragdollLimbs.thigh.start),
      shift(snap.ragdollLimbs.thigh.end),
      0.5,
      0.16,
      0.85,
      0.84
    );
    drawWorldSprite(
      ctx,
      atlas.get('shoe_left'),
      shift(snap.ragdollLimbs.shin.end),
      snap.ragdollLimbs.shin.angle + Math.PI * 0.5,
      0.34,
      0.26,
      BASE_M_PER_PX * 0.82,
      BASE_M_PER_PX * 0.82
    );
    drawLimbSegmentSprite(
      ctx,
      atlas.get('leg_left_shin'),
      shift(snap.ragdollLimbs.shin.start),
      shift(snap.ragdollLimbs.shin.end),
      0.48,
      0.14,
      0.86,
      0.84
    );
    return;
  }

  // Far Arm (Z: 01 -> 03): Upper arm -> Hand gripping far bar -> Forearm cuff over wrist
  drawLimbSegmentSprite(
    ctx,
    atlas.get('arm_left_upper'),
    ik.farShoulder,
    ik.farArmIK.midPoint,
    0.5,
    0.16,
    0.84,
    0.84
  );
  drawWorldSprite(
    ctx,
    atlas.get('hand_left'),
    ik.farArmIK.endPoint,
    ik.farArmIK.lowerAngleRad - 0.12,
    0.22,
    0.5,
    BASE_M_PER_PX * 0.64,
    BASE_M_PER_PX * 0.64
  );
  drawLimbSegmentSprite(
    ctx,
    atlas.get('arm_left_forearm'),
    ik.farArmIK.midPoint,
    ik.farArmIK.endPoint,
    0.5,
    0.15,
    0.87,
    0.82
  );

  // Far Leg (Z: 04 -> 06): Thigh -> Sneaker on far peg -> Shin denim cuff over sneaker collar
  drawLimbSegmentSprite(
    ctx,
    atlas.get('leg_left_thigh'),
    ik.farHip,
    ik.farLegIK.midPoint,
    0.5,
    0.16,
    0.85,
    0.84
  );
  drawWorldSprite(
    ctx,
    atlas.get('shoe_left'),
    ik.farLegIK.endPoint,
    snap.chassisAngle + mod.ankleTiltRad,
    0.34,
    0.26,
    BASE_M_PER_PX * 0.82,
    BASE_M_PER_PX * 0.82
  );
  drawLimbSegmentSprite(
    ctx,
    atlas.get('leg_left_shin'),
    ik.farLegIK.midPoint,
    ik.farLegIK.endPoint,
    0.48,
    0.14,
    0.86,
    0.84
  );
}

/**
 * PASS 2 (IN FRONT OF MOTORCYCLE FRAME):
 * Renders Jamshid's pelvis, neck, white t-shirt & gold chain, leather jacket torso,
 * expressive head/face/mullet hair, near leg (right), and near arm (right) gripping handlebars.
 */
export function drawJamshidFrontPass(
  ctx: CanvasRenderingContext2D,
  snap: RenderSnapshot,
  mod: JamshidAnimModulation,
  pose: JamshidWorldPoseCache,
  atlas: JamshidSpriteAtlas
): void {
  const { ik, pelvisWorld, pelvisAngle, torsoWorld, torsoAngle, neckWorld, headWorld, headAngle } = pose;

  // Z:11 Pelvis (seated squarely on saddle)
  drawWorldSprite(
    ctx,
    atlas.get('pelvis'),
    pelvisWorld,
    pelvisAngle,
    0.5,
    0.36,
    BASE_M_PER_PX * 0.86,
    BASE_M_PER_PX * 0.82
  );

  // Z:12 Neck
  drawWorldSprite(
    ctx,
    atlas.get('neck'),
    neckWorld,
    torsoAngle + (headAngle - torsoAngle) * 0.45,
    0.5,
    0.8,
    BASE_M_PER_PX * 0.72,
    BASE_M_PER_PX * 0.72
  );

  // Z:13 White T-Shirt & Gold Chain (calibrated inner chest fit inside jacket lapels)
  const tshirtPos = localToWorld(torsoWorld, torsoAngle, 0.044, -0.01);
  drawWorldSprite(
    ctx,
    atlas.get('torso_tshirt'),
    tshirtPos,
    torsoAngle,
    0.5,
    0.86,
    BASE_M_PER_PX * 0.56,
    BASE_M_PER_PX * 0.82
  );

  // Z:14 Black Leather Biker Jacket Torso
  const jacketPos = localToWorld(torsoWorld, torsoAngle, 0, -0.012);
  drawWorldSprite(
    ctx,
    atlas.get('torso_jacket'),
    jacketPos,
    torsoAngle,
    0.5,
    0.86,
    BASE_M_PER_PX * 0.84,
    BASE_M_PER_PX * 0.84
  );

  // Z:15 Head Base
  const headBasePos = localToWorld(headWorld, headAngle, 0.006, -0.014);
  drawWorldSprite(
    ctx,
    atlas.get('head_base'),
    headBasePos,
    headAngle,
    0.44,
    0.86,
    BASE_M_PER_PX * 0.9,
    BASE_M_PER_PX * 0.9
  );

  // Z:16 Face (Eyebrows, Eyes, Nose, Mustache)
  const facePos = localToWorld(headWorld, headAngle, 0.072, 0.158);
  drawWorldSprite(
    ctx,
    atlas.get('face'),
    facePos,
    headAngle,
    0.5,
    0.5,
    BASE_M_PER_PX * 0.68,
    BASE_M_PER_PX * 0.68
  );

  // Z:17 Mullet Hair (subtle secondary hair lag during jumps, landings & high speed)
  const hairPos = localToWorld(headWorld, headAngle, 0.02, 0.198);
  drawWorldSprite(
    ctx,
    atlas.get('hair'),
    hairPos,
    headAngle + mod.hairLagRad * 0.22,
    0.56,
    0.48,
    BASE_M_PER_PX * 0.94,
    BASE_M_PER_PX * 0.94
  );

  // Near Leg (Z:18 -> 20) & Near Arm (Z:21 -> 23)
  const thighStart = snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.thigh.start : ik.nearHip;
  const kneePos = snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.thigh.end : ik.nearLegIK.midPoint;
  const shinStart = snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.shin.start : ik.nearLegIK.midPoint;
  const footPos = snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.shin.end : ik.nearLegIK.endPoint;
  const shoeAngle =
    snap.crashed && snap.ragdollLimbs
      ? snap.ragdollLimbs.shin.angle + Math.PI * 0.5
      : snap.chassisAngle + mod.ankleTiltRad;

  drawLimbSegmentSprite(
    ctx,
    atlas.get('leg_right_thigh'),
    thighStart,
    kneePos,
    0.5,
    0.16,
    0.85,
    0.88
  );
  drawWorldSprite(
    ctx,
    atlas.get('shoe_right'),
    footPos,
    shoeAngle,
    0.34,
    0.26,
    BASE_M_PER_PX * 0.86,
    BASE_M_PER_PX * 0.86
  );
  drawLimbSegmentSprite(
    ctx,
    atlas.get('leg_right_shin'),
    shinStart,
    footPos,
    0.48,
    0.14,
    0.86,
    0.88
  );

  const armStart = snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.upperArm.start : ik.nearShoulder;
  const elbowPos = snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.upperArm.end : ik.nearArmIK.midPoint;
  const forearmStart = snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.forearm.start : ik.nearArmIK.midPoint;
  const handPos = snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.forearm.end : ik.nearArmIK.endPoint;
  const handAngle =
    snap.crashed && snap.ragdollLimbs
      ? snap.ragdollLimbs.forearm.angle
      : ik.nearArmIK.lowerAngleRad - 0.14;

  drawLimbSegmentSprite(
    ctx,
    atlas.get('arm_right_upper'),
    armStart,
    elbowPos,
    0.5,
    0.16,
    0.84,
    0.88
  );
  drawWorldSprite(
    ctx,
    atlas.get('hand_right'),
    handPos,
    handAngle,
    0.22,
    0.5,
    BASE_M_PER_PX * 0.64,
    BASE_M_PER_PX * 0.64
  );
  drawLimbSegmentSprite(
    ctx,
    atlas.get('arm_right_forearm'),
    forearmStart,
    handPos,
    0.5,
    0.15,
    0.87,
    0.86
  );
}
