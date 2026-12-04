import {
  DEG_TO_RAD,
  type BoneDefinition,
  type BoneId,
  type ResolvedAttachment,
  type SkeletonDefinition,
  type Vec2,
  type WorldBoneTransform,
} from './jamshidRigController';

export interface RigViewportTransform {
  originX: number;
  originY: number;
  scale: number;
}

export interface RigRenderOptions {
  showSkeleton: boolean;
  showAngleLimits: boolean;
  xrayMode: boolean;
  showMotorcycleGuide?: boolean;
  selectedBoneId: BoneId | null;
  hoveredBoneId: BoneId | null;
  zoom: number;
}

export function computeViewportTransform(
  canvasWidth: number,
  canvasHeight: number,
  zoom: number,
  showMotorcycleGuide = false
): RigViewportTransform {
  const refW = showMotorcycleGuide ? 960 : 640;
  const refH = showMotorcycleGuide ? 1020 : 1080;
  const baseScale = Math.min(canvasWidth / refW, canvasHeight / refH);
  const scale = Math.max(0.25, baseScale * (zoom / 100));
  return {
    originX: canvasWidth * (showMotorcycleGuide ? 0.47 : 0.5),
    originY: canvasHeight * 0.87,
    scale,
  };
}

export function canvasToWorld(
  canvasX: number,
  canvasY: number,
  vp: RigViewportTransform
): Vec2 {
  return {
    x: (canvasX - vp.originX) / vp.scale,
    y: (canvasY - vp.originY) / vp.scale,
  };
}

export function pickBoneAtWorldPoint(
  worldPt: Vec2,
  bones: Map<BoneId, WorldBoneTransform>,
  hitRadiusWorld = 28
): BoneId | null {
  let bestId: BoneId | null = null;
  let bestDist = hitRadiusWorld;

  for (const [id, tr] of bones) {
    const dJoint = Math.hypot(worldPt.x - tr.worldPos.x, worldPt.y - tr.worldPos.y);
    if (dJoint < bestDist) {
      bestDist = dJoint;
      bestId = id;
    }
  }
  return bestId;
}

function drawAttachmentItem(
  ctx: CanvasRenderingContext2D,
  att: ResolvedAttachment,
  images: Map<string, HTMLImageElement>,
  options: RigRenderOptions,
  dimForBackPass: boolean
): void {
  if (!att.visible) return;
  const img = images.get(att.slotId);
  if (!img || !img.complete || img.naturalWidth === 0) return;

  ctx.save();
  ctx.globalAlpha = options.xrayMode ? 0.68 : dimForBackPass ? 0.9 : 1.0;
  ctx.translate(att.worldPos.x, att.worldPos.y);
  ctx.rotate(att.worldRotationDeg * DEG_TO_RAD);
  ctx.scale(att.scaleX, att.scaleY);
  ctx.drawImage(
    img,
    -img.naturalWidth * att.pivot.x,
    -img.naturalHeight * att.pivot.y
  );

  // Subtle joint overlap ring in X-Ray mode so artist verifies zero gaps
  if (options.xrayMode) {
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2 / Math.max(att.scaleX, 0.5);
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, att.overlapRadiusPx, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

export function renderJamshidRigCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  skeleton: SkeletonDefinition,
  bones: Map<BoneId, WorldBoneTransform>,
  attachments: ResolvedAttachment[],
  images: Map<string, HTMLImageElement>,
  options: RigRenderOptions
): RigViewportTransform {
  ctx.clearRect(0, 0, width, height);

  const showBike = Boolean(options.showMotorcycleGuide);
  const vp = computeViewportTransform(width, height, options.zoom, showBike);

  // 1. Studio subtle technical grid & ground plane
  ctx.save();
  ctx.translate(vp.originX, vp.originY);
  ctx.scale(vp.scale, vp.scale);

  drawStudioGrid(ctx);

  // Subtle ground shadow
  const pelvis = bones.get('pelvis');
  if (showBike) {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.44)';
    ctx.beginPath();
    ctx.ellipse(35, 6, 365, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (pelvis) {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(pelvis.worldPos.x, 4, 150, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. Render all 19 Stage-1 transparent PNGs in exact controllable Z-Order
  // When Motorcycle Guide is active, split into Back Pass -> Bike -> Front Pass
  if (showBike) {
    for (const att of attachments) {
      if (att.renderPass === 'back') {
        drawAttachmentItem(ctx, att, images, options, true);
      }
    }

    drawStudioMotorcycleGuide(ctx, options.xrayMode);

    for (const att of attachments) {
      if (att.renderPass !== 'back') {
        drawAttachmentItem(ctx, att, images, options, false);
      }
    }
  } else {
    for (const att of attachments) {
      drawAttachmentItem(ctx, att, images, options, false);
    }
  }

  // 3. Optional Angle Limit Fan for selected bone
  if (options.showAngleLimits && options.selectedBoneId) {
    const boneDef = skeleton.bones.find((b) => b.id === options.selectedBoneId);
    const boneTr = bones.get(options.selectedBoneId);
    if (boneDef && boneTr) {
      const parentWorldAngle =
        boneDef.parent ? (bones.get(boneDef.parent)?.worldAngleDeg ?? 0) : 0;
      drawAngleLimitArc(ctx, boneDef, boneTr, parentWorldAngle);
    }
  }

  // 4. Optional 2D Skeleton Bones & Joint Pivots Overlay
  if (options.showSkeleton) {
    drawSkeletonOverlay(ctx, skeleton, bones, options.selectedBoneId, options.hoveredBoneId);
  }

  ctx.restore();
  return vp;
}

/**
 * Draws the calibrated side-view crimson dirt bike silhouette in studio pixel coordinates
 * (ground at Y = 0, saddle under Pelvis, handlebars at wrists, footpegs at sneakers).
 */
function drawStudioMotorcycleGuide(ctx: CanvasRenderingContext2D, xrayMode: boolean): void {
  ctx.save();
  ctx.globalAlpha = xrayMode ? 0.55 : 0.96;

  const rearAxle = { x: -215, y: -132 };
  const frontAxle = { x: 278, y: -132 };
  const wheelR = 130;

  const drawWheel = (cx: number, cy: number) => {
    ctx.save();
    ctx.translate(cx, cy);

    // Knobby tire
    ctx.fillStyle = '#181c22';
    ctx.strokeStyle = '#090b0e';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(0, 0, wheelR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Knobby lugs
    ctx.fillStyle = '#111418';
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.fillRect(wheelR - 5, -9, 12, 18);
      ctx.restore();
    }

    // Steel rim
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, wheelR * 0.68, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner opening
    ctx.fillStyle = '#0b1018';
    ctx.beginPath();
    ctx.arc(0, 0, wheelR * 0.57, 0, Math.PI * 2);
    ctx.fill();

    // Spokes
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * wheelR * 0.57, Math.sin(a) * wheelR * 0.57);
      ctx.stroke();
    }

    // Hub
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  drawWheel(rearAxle.x, rearAxle.y);
  drawWheel(frontAxle.x, frontAxle.y);

  // Rear swingarm & twin shock
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(rearAxle.x, rearAxle.y);
  ctx.lineTo(-42, -138);
  ctx.stroke();

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(rearAxle.x + 26, rearAxle.y - 12);
  ctx.lineTo(-104, -242);
  ctx.stroke();

  // Exhaust muffler
  ctx.fillStyle = '#475569';
  ctx.strokeStyle = '#090b0e';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-258, -198);
  ctx.lineTo(-75, -172);
  ctx.lineTo(-68, -138);
  ctx.lineTo(-266, -156);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Engine crankcase & air-cooled cylinder fins
  ctx.fillStyle = '#64748b';
  ctx.strokeStyle = '#090b0e';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.roundRect(-55, -238, 175, 138, 18);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 4;
  for (let fy = -220; fy <= -144; fy += 14) {
    ctx.beginPath();
    ctx.moveTo(10, fy);
    ctx.lineTo(108, fy);
    ctx.stroke();
  }

  // Front telescopic fork
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(frontAxle.x, frontAxle.y);
  ctx.lineTo(196, -396);
  ctx.stroke();
  ctx.strokeStyle = '#090b0e';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(frontAxle.x - 6, frontAxle.y - 2);
  ctx.lineTo(190, -398);
  ctx.stroke();

  // Front high crimson fender
  ctx.fillStyle = '#dc2626';
  ctx.strokeStyle = '#090b0e';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(175, -268);
  ctx.quadraticCurveTo(286, -304, 376, -248);
  ctx.lineTo(366, -230);
  ctx.quadraticCurveTo(282, -274, 174, -244);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Rear crimson tail fender
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.moveTo(-298, -282);
  ctx.quadraticCurveTo(-210, -296, -112, -252);
  ctx.lineTo(-120, -228);
  ctx.quadraticCurveTo(-212, -266, -294, -260);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Crimson fuel tank
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.moveTo(22, -252);
  ctx.quadraticCurveTo(96, -346, 198, -326);
  ctx.lineTo(190, -244);
  ctx.quadraticCurveTo(104, -234, 22, -252);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Fuel tank specular highlight
  ctx.fillStyle = 'rgba(254, 202, 202, 0.35)';
  ctx.beginPath();
  ctx.ellipse(115, -298, 44, 11, -0.18, 0, Math.PI * 2);
  ctx.fill();

  // Black stitched saddle directly beneath Jamshid's pelvis
  ctx.fillStyle = '#181c22';
  ctx.strokeStyle = '#090b0e';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(-175, -266);
  ctx.quadraticCurveTo(-68, -246, 36, -268);
  ctx.lineTo(28, -232);
  ctx.quadraticCurveTo(-68, -216, -172, -238);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Round chrome headlight
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#090b0e';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(238, -338, 20, 26, 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Handlebar stem + grips (aligned to Jamshid's wrist sockets)
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(196, -396);
  ctx.lineTo(206, -388);
  ctx.stroke();

  ctx.fillStyle = '#111418';
  ctx.strokeStyle = '#090b0e';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(204, -384, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Footpeg pin (aligned beneath Jamshid's sneakers, cleanly clear of Ground Y=0)
  ctx.fillStyle = '#cbd5e1';
  ctx.strokeStyle = '#090b0e';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(-24, -88, 56, 16, 6);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawStudioGrid(ctx: CanvasRenderingContext2D): void {
  const minX = -700;
  const maxX = 700;
  const minY = -1150;
  const maxY = 180;
  const step = 100;

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = minX; x <= maxX; x += step) {
    ctx.moveTo(x, minY);
    ctx.lineTo(x, maxY);
  }
  for (let y = -1100; y <= maxY; y += step) {
    ctx.moveTo(minX, y);
    ctx.lineTo(maxX, y);
  }
  ctx.stroke();

  // Center vertical reference axis
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(0, minY);
  ctx.lineTo(0, maxY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Ground line (Y = 0)
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(minX, 0);
  ctx.lineTo(maxX, 0);
  ctx.stroke();
}

function drawAngleLimitArc(
  ctx: CanvasRenderingContext2D,
  boneDef: BoneDefinition,
  boneTr: WorldBoneTransform,
  parentWorldAngleDeg: number
): void {
  const baseDir = parentWorldAngleDeg + boneDef.restLocalAngle + boneDef.visualDirDeg;
  const minRad = (baseDir + boneDef.angleLimits.min) * DEG_TO_RAD;
  const maxRad = (baseDir + boneDef.angleLimits.max) * DEG_TO_RAD;
  const curRad = (boneTr.worldAngleDeg + boneDef.visualDirDeg) * DEG_TO_RAD;
  const radius = Math.min(95, Math.max(52, boneDef.length * 0.65));

  ctx.save();
  ctx.translate(boneTr.worldPos.x, boneTr.worldPos.y);

  ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, radius, minRad, maxRad, false);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Current angle pointer needle
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(Math.cos(curRad) * (radius + 10), Math.sin(curRad) * (radius + 10));
  ctx.stroke();

  ctx.restore();
}

function drawSkeletonOverlay(
  ctx: CanvasRenderingContext2D,
  skeleton: SkeletonDefinition,
  bones: Map<BoneId, WorldBoneTransform>,
  selectedBoneId: BoneId | null,
  hoveredBoneId: BoneId | null
): void {
  // Parent-to-child dashed connector links
  ctx.save();
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 5]);
  for (const def of skeleton.bones) {
    if (!def.parent) continue;
    const child = bones.get(def.id);
    const parent = bones.get(def.parent);
    if (!child || !parent) continue;
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.beginPath();
    ctx.moveTo(parent.worldPos.x, parent.worldPos.y);
    ctx.lineTo(child.worldPos.x, child.worldPos.y);
    ctx.stroke();
  }
  ctx.restore();

  // Tapered diamond bone wedges
  for (const def of skeleton.bones) {
    const tr = bones.get(def.id);
    if (!tr) continue;
    const isSelected = def.id === selectedBoneId;
    const isHovered = def.id === hoveredBoneId;

    const dx = tr.worldEndPos.x - tr.worldPos.x;
    const dy = tr.worldEndPos.y - tr.worldPos.y;
    const len = Math.hypot(dx, dy);
    if (len > 4) {
      const ux = dx / len;
      const uy = dy / len;
      const px = -uy;
      const py = ux;
      const shoulderOffset = Math.min(20, len * 0.22);
      const halfW = isSelected ? 11 : 8;
      const mx = tr.worldPos.x + ux * shoulderOffset;
      const my = tr.worldPos.y + uy * shoulderOffset;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(tr.worldPos.x, tr.worldPos.y);
      ctx.lineTo(mx + px * halfW, my + py * halfW);
      ctx.lineTo(tr.worldEndPos.x, tr.worldEndPos.y);
      ctx.lineTo(mx - px * halfW, my - py * halfW);
      ctx.closePath();

      ctx.fillStyle = isSelected
        ? 'rgba(245, 158, 11, 0.42)'
        : isHovered
          ? 'rgba(255, 255, 255, 0.28)'
          : 'rgba(15, 23, 42, 0.42)';
      ctx.strokeStyle = isSelected ? '#fbbf24' : def.color;
      ctx.lineWidth = isSelected ? 3.5 : 2.2;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Joint Pivot Circles drawn cleanly on top
  for (const def of skeleton.bones) {
    const tr = bones.get(def.id);
    if (!tr) continue;
    const isSelected = def.id === selectedBoneId;
    const isHovered = def.id === hoveredBoneId;
    const r = isSelected ? 12 : isHovered ? 10 : 8;

    ctx.save();
    ctx.beginPath();
    ctx.arc(tr.worldPos.x, tr.worldPos.y, r, 0, Math.PI * 2);
    ctx.fillStyle = isSelected ? '#f59e0b' : '#0f172a';
    ctx.strokeStyle = isSelected ? '#fef3c7' : def.color;
    ctx.lineWidth = isSelected ? 3.5 : 2.5;
    ctx.fill();
    ctx.stroke();

    // Inner dot
    ctx.beginPath();
    ctx.arc(tr.worldPos.x, tr.worldPos.y, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = isSelected ? '#0f172a' : def.color;
    ctx.fill();
    ctx.restore();
  }
}
