/**
 * Jamshid 2D Skeletal Rigging Controller & Forward Kinematics (FK) Engine
 * Framework-agnostic TypeScript runtime ready for 2D Canvas / PixiJS / Planck.js games.
 */

export type BoneId =
  | 'root'
  | 'pelvis'
  | 'spine'
  | 'neck'
  | 'head'
  | 'left_shoulder'
  | 'left_elbow'
  | 'left_wrist'
  | 'right_shoulder'
  | 'right_elbow'
  | 'right_wrist'
  | 'left_hip'
  | 'left_knee'
  | 'left_ankle'
  | 'right_hip'
  | 'right_knee'
  | 'right_ankle';

export type BoneGroup = 'core' | 'head' | 'right_arm' | 'left_arm' | 'right_leg' | 'left_leg';

export interface Vec2 {
  x: number;
  y: number;
}

export interface AngleLimits {
  min: number;
  max: number;
}

export interface BoneDefinition {
  id: BoneId;
  name: string;
  name_fa: string;
  parent: BoneId | null;
  group: BoneGroup;
  restLocalPos: Vec2;
  restLocalAngle: number;
  length: number;
  visualDirDeg: number;
  angleLimits: AngleLimits;
  color: string;
}

export interface SkeletonDefinition {
  schema_version: string;
  character: string;
  character_fa: string;
  coordinate_system: {
    units: string;
    x_axis: string;
    y_axis: string;
    angle_unit: string;
    positive_rotation: string;
    orientation: string;
    ground_y: number;
  };
  total_bones: number;
  bones: BoneDefinition[];
}

export interface AttachmentBinding {
  slotId: string;
  name_fa: string;
  boneId: BoneId;
  assetFile: string;
  pivot: Vec2;
  localOffset: Vec2;
  localRotation: number;
  scaleX: number;
  scaleY: number;
  renderPass?: 'back' | 'front';
  zOrder: number;
  overlapRadiusPx: number;
}

export interface ValidationPose {
  id: string;
  index: number;
  name: string;
  name_fa: string;
  description_fa: string;
  rootOffset: Vec2;
  angles: Record<BoneId, number>;
}

export interface RigConfigDefinition {
  schema_version: string;
  character: string;
  assets_base_path: string;
  attachments: AttachmentBinding[];
  validation_poses: ValidationPose[];
}

export interface RigPoseState {
  rootOffset: Vec2;
  angles: Record<BoneId, number>;
}

export interface WorldBoneTransform {
  id: BoneId;
  parent: BoneId | null;
  worldPos: Vec2;
  worldEndPos: Vec2;
  worldAngleDeg: number;
  localAngleDeg: number;
  length: number;
  color: string;
}

export interface ResolvedAttachment {
  slotId: string;
  name_fa: string;
  boneId: BoneId;
  assetFile: string;
  worldPos: Vec2;
  worldRotationDeg: number;
  pivot: Vec2;
  scaleX: number;
  scaleY: number;
  renderPass: 'back' | 'front';
  zOrder: number;
  visible: boolean;
  overlapRadiusPx: number;
}

export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

export function rotateVec2(v: Vec2, angleDeg: number): Vec2 {
  const rad = angleDeg * DEG_TO_RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    x: v.x * c - v.y * s,
    y: v.x * s + v.y * c,
  };
}

export function clampJointAngle(angleDeg: number, limits: AngleLimits): number {
  return Math.max(limits.min, Math.min(limits.max, angleDeg));
}

export function createNeutralPose(skeleton: SkeletonDefinition): RigPoseState {
  const angles = {} as Record<BoneId, number>;
  for (const bone of skeleton.bones) {
    angles[bone.id] = 0;
  }
  return {
    rootOffset: { x: 0, y: 0 },
    angles,
  };
}

/**
 * Solves exact 2D Forward Kinematics (FK) in topological parent-before-child order.
 */
export function solveForwardKinematics(
  skeleton: SkeletonDefinition,
  pose: RigPoseState
): Map<BoneId, WorldBoneTransform> {
  const resolved = new Map<BoneId, WorldBoneTransform>();
  const boneMap = new Map<BoneId, BoneDefinition>();
  for (const b of skeleton.bones) {
    boneMap.set(b.id, b);
  }

  const resolveBone = (boneId: BoneId): WorldBoneTransform => {
    const existing = resolved.get(boneId);
    if (existing) return existing;

    const bone = boneMap.get(boneId);
    if (!bone) {
      throw new Error(`Unknown bone id: ${boneId}`);
    }

    const rawPoseAngle = pose.angles[bone.id] ?? 0;
    const clampedPoseAngle = clampJointAngle(rawPoseAngle, bone.angleLimits);

    if (bone.parent === null) {
      const worldPos: Vec2 = {
        x: bone.restLocalPos.x + pose.rootOffset.x,
        y: bone.restLocalPos.y + pose.rootOffset.y,
      };
      const worldAngleDeg = bone.restLocalAngle + clampedPoseAngle;
      const tipVec = rotateVec2({ x: bone.length, y: 0 }, worldAngleDeg + bone.visualDirDeg);
      const transform: WorldBoneTransform = {
        id: bone.id,
        parent: null,
        worldPos,
        worldEndPos: { x: worldPos.x + tipVec.x, y: worldPos.y + tipVec.y },
        worldAngleDeg,
        localAngleDeg: clampedPoseAngle,
        length: bone.length,
        color: bone.color,
      };
      resolved.set(bone.id, transform);
      return transform;
    }

    const parentTransform = resolveBone(bone.parent);
    const rotatedLocal = rotateVec2(bone.restLocalPos, parentTransform.worldAngleDeg);
    const worldPos: Vec2 = {
      x: parentTransform.worldPos.x + rotatedLocal.x,
      y: parentTransform.worldPos.y + rotatedLocal.y,
    };
    const worldAngleDeg = parentTransform.worldAngleDeg + bone.restLocalAngle + clampedPoseAngle;
    const tipVec = rotateVec2({ x: bone.length, y: 0 }, worldAngleDeg + bone.visualDirDeg);

    const transform: WorldBoneTransform = {
      id: bone.id,
      parent: bone.parent,
      worldPos,
      worldEndPos: { x: worldPos.x + tipVec.x, y: worldPos.y + tipVec.y },
      worldAngleDeg,
      localAngleDeg: clampedPoseAngle,
      length: bone.length,
      color: bone.color,
    };
    resolved.set(bone.id, transform);
    return transform;
  };

  for (const bone of skeleton.bones) {
    resolveBone(bone.id);
  }

  return resolved;
}

/**
 * Resolves all graphic attachments into world space, sorted strictly by controllable Z-order.
 */
export function resolveAttachments(
  config: RigConfigDefinition,
  worldBones: Map<BoneId, WorldBoneTransform>,
  zOrderOverrides?: Record<string, number>,
  hiddenSlots?: Set<string>
): ResolvedAttachment[] {
  const list: ResolvedAttachment[] = config.attachments.map((att) => {
    const bone = worldBones.get(att.boneId);
    if (!bone) {
      throw new Error(`Attachment ${att.slotId} bound to unknown bone ${att.boneId}`);
    }
    const rotatedOffset = rotateVec2(att.localOffset, bone.worldAngleDeg);
    return {
      slotId: att.slotId,
      name_fa: att.name_fa,
      boneId: att.boneId,
      assetFile: att.assetFile,
      worldPos: {
        x: bone.worldPos.x + rotatedOffset.x,
        y: bone.worldPos.y + rotatedOffset.y,
      },
      worldRotationDeg: bone.worldAngleDeg + att.localRotation,
      pivot: att.pivot,
      scaleX: att.scaleX,
      scaleY: att.scaleY,
      renderPass: att.renderPass ?? 'front',
      zOrder: zOrderOverrides?.[att.slotId] ?? att.zOrder,
      visible: !(hiddenSlots?.has(att.slotId) ?? false),
      overlapRadiusPx: att.overlapRadiusPx,
    };
  });

  return list.sort((a, b) => a.zOrder - b.zOrder);
}

/**
 * Smooth cubic ease-out interpolation between two rig poses.
 */
export function lerpPose(from: RigPoseState, to: RigPoseState, t: number): RigPoseState {
  const clamped = Math.max(0, Math.min(1, t));
  const eased = 1 - Math.pow(1 - clamped, 3);
  const angles = {} as Record<BoneId, number>;
  const keys = Object.keys(to.angles) as BoneId[];
  for (const k of keys) {
    const a = from.angles[k] ?? 0;
    const b = to.angles[k] ?? 0;
    angles[k] = a + (b - a) * eased;
  }
  return {
    rootOffset: {
      x: from.rootOffset.x + (to.rootOffset.x - from.rootOffset.x) * eased,
      y: from.rootOffset.y + (to.rootOffset.y - from.rootOffset.y) * eased,
    },
    angles,
  };
}

/**
 * Validates structural integrity of the skeleton & attachment rig configuration.
 */
export function validateRigIntegrity(
  skeleton: SkeletonDefinition,
  config: RigConfigDefinition
): string[] {
  const errors: string[] = [];
  const boneIds = new Set(skeleton.bones.map((b) => b.id));

  const requiredBones: BoneId[] = [
    'root',
    'pelvis',
    'spine',
    'neck',
    'head',
    'left_shoulder',
    'left_elbow',
    'left_wrist',
    'right_shoulder',
    'right_elbow',
    'right_wrist',
    'left_hip',
    'left_knee',
    'left_ankle',
    'right_hip',
    'right_knee',
    'right_ankle',
  ];

  for (const req of requiredBones) {
    if (!boneIds.has(req)) {
      errors.push(`Missing required bone: ${req}`);
    }
  }

  for (const bone of skeleton.bones) {
    if (bone.parent !== null && !boneIds.has(bone.parent)) {
      errors.push(`Bone ${bone.id} references unknown parent ${bone.parent}`);
    }
    if (bone.angleLimits.min > bone.angleLimits.max) {
      errors.push(`Bone ${bone.id} has inverted angle limits`);
    }
  }

  // Cycle detection
  const boneMap = new Map(skeleton.bones.map((b) => [b.id, b]));
  for (const bone of skeleton.bones) {
    const visited = new Set<BoneId>([bone.id]);
    let cur = bone.parent;
    while (cur !== null) {
      if (visited.has(cur)) {
        errors.push(`Cycle detected in bone hierarchy at ${bone.id}`);
        break;
      }
      visited.add(cur);
      cur = boneMap.get(cur)?.parent ?? null;
    }
  }

  if (config.attachments.length !== 19) {
    errors.push(`Expected 19 Stage-1 PNG attachments, got ${config.attachments.length}`);
  }
  for (const att of config.attachments) {
    if (!boneIds.has(att.boneId)) {
      errors.push(`Attachment ${att.slotId} bound to unknown bone ${att.boneId}`);
    }
  }

  if (config.validation_poses.length < 8) {
    errors.push(`Expected at least 8 validation poses, got ${config.validation_poses.length}`);
  }

  return errors;
}

/**
 * Stateful controller wrapper for game engines or preview tools.
 */
export class JamshidRigController {
  public readonly skeleton: SkeletonDefinition;
  public readonly config: RigConfigDefinition;
  public pose: RigPoseState;
  public zOrderOverrides: Record<string, number> = {};
  public hiddenSlots: Set<string> = new Set();

  constructor(skeleton: SkeletonDefinition, config: RigConfigDefinition) {
    this.skeleton = skeleton;
    this.config = config;
    const defaultPreset = config.validation_poses[0];
    this.pose = defaultPreset
      ? { rootOffset: { ...defaultPreset.rootOffset }, angles: { ...defaultPreset.angles } }
      : createNeutralPose(skeleton);
  }

  public setBoneAngle(boneId: BoneId, angleDeg: number): void {
    const def = this.skeleton.bones.find((b) => b.id === boneId);
    if (!def) return;
    this.pose.angles[boneId] = clampJointAngle(angleDeg, def.angleLimits);
  }

  public setRootOffset(x: number, y: number): void {
    this.pose.rootOffset = { x, y };
  }

  public applyPosePreset(poseId: string): boolean {
    const preset = this.config.validation_poses.find((p) => p.id === poseId);
    if (!preset) return false;
    this.pose = {
      rootOffset: { ...preset.rootOffset },
      angles: { ...preset.angles },
    };
    return true;
  }

  public resetPose(): void {
    this.applyPosePreset('natural_standing');
  }

  public setSlotZOrder(slotId: string, zOrder: number): void {
    this.zOrderOverrides[slotId] = zOrder;
  }

  public toggleSlotVisibility(slotId: string): void {
    if (this.hiddenSlots.has(slotId)) {
      this.hiddenSlots.delete(slotId);
    } else {
      this.hiddenSlots.add(slotId);
    }
  }

  public evaluate(): {
    bones: Map<BoneId, WorldBoneTransform>;
    attachments: ResolvedAttachment[];
  } {
    const bones = solveForwardKinematics(this.skeleton, this.pose);
    const attachments = resolveAttachments(
      this.config,
      bones,
      this.zOrderOverrides,
      this.hiddenSlots
    );
    return { bones, attachments };
  }
}
