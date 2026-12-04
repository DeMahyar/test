export type AssetCategory = 'Head' | 'Torso' | 'Arms' | 'Hands' | 'Legs' | 'Shoes';
export type CategoryFilter = 'All' | AssetCategory;
export type SortMode = 'anatomy' | 'z_order' | 'name';

export interface Vec2 {
  x: number;
  y: number;
}

export interface ChildJoint {
  name: string;
  target_part: string;
  normalized: Vec2;
  pixel: Vec2;
}

export interface RigPartMetadata {
  id: string;
  name: string;
  name_fa: string;
  category: AssetCategory;
  file: string;
  side: 'left' | 'right' | 'center';
  dimensions: {
    width: number;
    height: number;
  };
  pivot: {
    normalized: Vec2;
    pixel: Vec2;
  };
  parent_part: string | null;
  connection_joint: string;
  child_joints: ChildJoint[];
  z_order: number;
  overlap_notes: string;
}

export interface JointHierarchyEdge {
  joint: string;
  from: string;
  to: string;
}

export interface RigMetadataDocument {
  character: string;
  character_fa: string;
  style: string;
  orientation: string;
  master_rig_height_px: number;
  total_parts: number;
  format: string;
  folder_structure: string[];
  joint_hierarchy: JointHierarchyEdge[];
  parts: RigPartMetadata[];
}

export const CATEGORY_LABELS_FA: Record<CategoryFilter, string> = {
  All: 'همه قطعات',
  Head: 'سر و گردن',
  Torso: 'بالاتنه',
  Arms: 'دست‌ها (بازو و ساعد)',
  Hands: 'مچ و کف دست',
  Legs: 'پایین‌تنه و لگن',
  Shoes: 'کفش‌ها',
};

export const CATEGORY_ORDER: AssetCategory[] = [
  'Head',
  'Torso',
  'Arms',
  'Hands',
  'Legs',
  'Shoes',
];

export const ANATOMY_PART_ORDER: string[] = [
  'head_base',
  'hair',
  'face',
  'neck',
  'torso_jacket',
  'torso_tshirt',
  'arm_right_upper',
  'arm_right_forearm',
  'hand_right',
  'arm_left_upper',
  'arm_left_forearm',
  'hand_left',
  'pelvis',
  'leg_right_thigh',
  'leg_right_shin',
  'shoe_right',
  'leg_left_thigh',
  'leg_left_shin',
  'shoe_left',
];

export const REQUIRED_PART_IDS: string[] = [...ANATOMY_PART_ORDER];

export function filterAndSortParts(
  parts: RigPartMetadata[],
  category: CategoryFilter,
  query: string,
  sortMode: SortMode
): RigPartMetadata[] {
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = parts.filter((part) => {
    if (category !== 'All' && part.category !== category) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    return (
      part.name.toLowerCase().includes(normalizedQuery) ||
      part.name_fa.toLowerCase().includes(normalizedQuery) ||
      part.file.toLowerCase().includes(normalizedQuery) ||
      part.connection_joint.toLowerCase().includes(normalizedQuery) ||
      part.id.toLowerCase().includes(normalizedQuery)
    );
  });

  return [...filtered].sort((a, b) => {
    if (sortMode === 'z_order') {
      return a.z_order - b.z_order;
    }
    if (sortMode === 'name') {
      return a.name.localeCompare(b.name);
    }
    const idxA = ANATOMY_PART_ORDER.indexOf(a.id);
    const idxB = ANATOMY_PART_ORDER.indexOf(b.id);
    return (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB);
  });
}

export function getCategoryCounts(parts: RigPartMetadata[]): Record<CategoryFilter, number> {
  const counts: Record<CategoryFilter, number> = {
    All: parts.length,
    Head: 0,
    Torso: 0,
    Arms: 0,
    Hands: 0,
    Legs: 0,
    Shoes: 0,
  };
  for (const part of parts) {
    counts[part.category] = (counts[part.category] ?? 0) + 1;
  }
  return counts;
}

export function getPartAssetUrl(file: string): string {
  return `/Jamshid_Character_Assets/${file}`;
}

export function validateRigMetadata(doc: RigMetadataDocument): string[] {
  const errors: string[] = [];
  if (doc.parts.length !== REQUIRED_PART_IDS.length) {
    errors.push(`Expected ${REQUIRED_PART_IDS.length} parts, found ${doc.parts.length}`);
  }
  const seenIds = new Set<string>();
  const seenZ = new Set<number>();

  for (const part of doc.parts) {
    if (seenIds.has(part.id)) {
      errors.push(`Duplicate part id: ${part.id}`);
    }
    seenIds.add(part.id);

    if (seenZ.has(part.z_order)) {
      errors.push(`Duplicate z_order: ${part.z_order} on ${part.id}`);
    }
    seenZ.add(part.z_order);

    if (part.dimensions.width <= 0 || part.dimensions.height <= 0) {
      errors.push(`Invalid dimensions on ${part.id}`);
    }
    if (
      part.pivot.normalized.x < 0 ||
      part.pivot.normalized.x > 1 ||
      part.pivot.normalized.y < 0 ||
      part.pivot.normalized.y > 1
    ) {
      errors.push(`Pivot out of [0,1] bounds on ${part.id}`);
    }
  }

  for (const reqId of REQUIRED_PART_IDS) {
    if (!seenIds.has(reqId)) {
      errors.push(`Missing required part: ${reqId}`);
    }
  }

  for (const edge of doc.joint_hierarchy) {
    if (!seenIds.has(edge.from)) {
      errors.push(`Joint ${edge.joint} references unknown parent part ${edge.from}`);
    }
    if (!seenIds.has(edge.to)) {
      errors.push(`Joint ${edge.joint} references unknown child part ${edge.to}`);
    }
  }

  return errors;
}
