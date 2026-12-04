import type { RenderSnapshot } from '../physics/motorcycleWorld';
import { STAGES } from '../physics/stages';
import {
  evaluateArcadeTerrainY,
  type CollectibleItem,
  type TerrainProp,
} from '../physics/terrain';
import type { Vec2Point } from '../physics/types';
import {
  getVisibleWorldGrassTufts,
  SPRAWLED_RIDER_HALF_HEIGHT_M,
} from '../physics/riderMotion';
import { formatPersianNumber } from '../utils/persian';
import {
  BIKE_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM,
  getSharedCustomMotoSprites,
  type CustomMotoSpriteBundle,
  type SuspensionLinkCanvas,
} from '../assets/customSpriteLoader';
import {
  bikePixelToChassisLocal,
  computeCalibratedRiderHipLocal,
} from '../assets/customSpriteProcessor';

export interface CameraState {
  x: number;
  y: number;
  zoom: number; // pixels per meter
  shakeX: number;
  shakeY: number;
  /** Responsive horizontal screen anchor fraction (0..1) */
  anchorXFrac?: number;
  /** Responsive vertical screen anchor fraction (0..1) */
  anchorYFrac?: number;
}

export interface PooledParticle {
  active: boolean;
  kind: 'dust' | 'exhaust' | 'spark' | 'coin' | 'fuel';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  maxAge: number;
  color: string;
}

export interface FloatingPopup {
  active: boolean;
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
  maxAge: number;
  scale: number;
}

/**
 * Zero-GC fixed-capacity particle & popup ring buffers for locked 60 FPS rendering.
 */
export class VisualFXPool {
  public readonly particles: PooledParticle[] = [];
  public readonly popups: FloatingPopup[] = [];
  private particleCursor = 0;
  private popupCursor = 0;

  constructor(particleCapacity = 120, popupCapacity = 24) {
    for (let i = 0; i < particleCapacity; i++) {
      this.particles.push({
        active: false,
        kind: 'dust',
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        radius: 0.08,
        age: 0,
        maxAge: 0.5,
        color: '#B58B5B',
      });
    }
    for (let i = 0; i < popupCapacity; i++) {
      this.popups.push({
        active: false,
        x: 0,
        y: 0,
        text: '',
        color: '#FACC15',
        age: 0,
        maxAge: 1.1,
        scale: 1,
      });
    }
  }

  public clear(): void {
    for (const p of this.particles) p.active = false;
    for (const pop of this.popups) pop.active = false;
  }

  public spawnParticle(
    kind: PooledParticle['kind'],
    x: number,
    y: number,
    vx: number,
    vy: number,
    radius: number,
    maxAge: number,
    color: string
  ): void {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    p.active = true;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.radius = radius;
    p.age = 0;
    p.maxAge = maxAge;
    p.color = color;
  }

  public spawnPopup(x: number, y: number, text: string, color: string, scale = 1): void {
    const pop = this.popups[this.popupCursor];
    this.popupCursor = (this.popupCursor + 1) % this.popups.length;
    pop.active = true;
    pop.x = x;
    pop.y = y;
    pop.text = text;
    pop.color = color;
    pop.age = 0;
    pop.maxAge = scale > 1.1 ? 1.45 : 0.95;
    pop.scale = scale;
  }

  public update(dt: number, gravity: number): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'exhaust') {
        p.vy += 1.4 * dt;
        p.vx *= 0.96;
        p.radius += 0.14 * dt;
      } else if (p.kind === 'spark' || p.kind === 'dust') {
        p.vy -= gravity * 0.42 * dt;
      } else {
        p.vy += 0.9 * dt;
      }
    }

    for (let i = 0; i < this.popups.length; i++) {
      const pop = this.popups[i];
      if (!pop.active) continue;
      pop.age += dt;
      if (pop.age >= pop.maxAge) {
        pop.active = false;
        continue;
      }
      pop.y += 1.05 * dt;
    }
  }
}

function drawCoilSpring(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  coils: number,
  radius: number,
  color: string,
  lineWidth: number
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 0.02) return;

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  ctx.save();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = lineWidth * 1.15;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();

  const lead = Math.min(0.05, len * 0.12);
  const usable = Math.max(0.02, len - lead * 2);
  const steps = coils * 2;

  const traceCoil = () => {
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax + ux * lead, ay + uy * lead);
    for (let i = 1; i <= steps; i++) {
      const t = i / (steps + 1);
      const along = lead + t * usable;
      const side = i % 2 === 1 ? radius : -radius;
      ctx.lineTo(ax + ux * along + nx * side, ay + uy * along + ny * side);
    }
    ctx.lineTo(bx - ux * lead, by - uy * lead);
    ctx.lineTo(bx, by);
  };

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  traceCoil();
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = lineWidth + 0.022;
  ctx.stroke();

  traceCoil();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.restore();
}

function drawLimbCapsule(
  ctx: CanvasRenderingContext2D,
  a: Vec2Point,
  b: Vec2Point,
  radius: number,
  fill: string,
  stroke = '#151B23'
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);

  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(angle);

  ctx.beginPath();
  ctx.arc(0, 0, radius, Math.PI * 0.5, Math.PI * 1.5);
  ctx.lineTo(len, -radius);
  ctx.arc(len, 0, radius, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.closePath();

  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 0.024;
  ctx.stroke();
  ctx.restore();
}

function drawWheel(
  ctx: CanvasRenderingContext2D,
  pos: Vec2Point,
  angle: number,
  radius: number,
  isRear: boolean
): void {
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(angle);

  const lugCount = 16;
  ctx.fillStyle = '#1E2530';
  ctx.strokeStyle = '#0F131A';
  ctx.lineWidth = 0.015;
  for (let i = 0; i < lugCount; i++) {
    const a = (i / lugCount) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.roundRect(radius - 0.032, -0.032, 0.042, 0.064, 0.012);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(0, 0, radius - 0.022, 0, Math.PI * 2);
  ctx.fillStyle = '#242C38';
  ctx.fill();
  ctx.strokeStyle = '#11161E';
  ctx.lineWidth = 0.024;
  ctx.stroke();

  const rimOuter = radius * 0.65;
  const rimInner = radius * 0.53;
  ctx.beginPath();
  ctx.arc(0, 0, rimOuter, 0, Math.PI * 2);
  ctx.fillStyle = '#E2E8F0';
  ctx.fill();
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.02;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, rimInner, 0, Math.PI * 2);
  ctx.fillStyle = '#334155';
  ctx.fill();

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 0.016;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * rimInner, Math.sin(a) * rimInner);
    ctx.stroke();
  }

  if (isRear) {
    ctx.beginPath();
    ctx.arc(0, 0, 0.125, 0, Math.PI * 2);
    ctx.fillStyle = '#EAB308';
    ctx.fill();
    ctx.strokeStyle = '#151B23';
    ctx.lineWidth = 0.018;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, 0.11, 0, Math.PI * 2);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 0.022;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(0, 0, 0.052, 0, Math.PI * 2);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.016;
  ctx.stroke();

  ctx.restore();
}

function drawParallaxBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: CameraState,
  stageId: RenderSnapshot['stageId'],
  timeSec: number
): void {
  const stage = STAGES[stageId];

  // 1. Vibrant Multi-Stop Atmospheric Sky Gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0, stage.skyTop);
  skyGrad.addColorStop(0.68, stage.skyBottom);
  skyGrad.addColorStop(
    1,
    stageId === 'countryside' ? '#ECFCCB' : stageId === 'desert' ? '#FDE68A' : '#1E293B'
  );
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  if (stage.isSpace) {
    ctx.save();
    for (let i = 0; i < 72; i++) {
      const sx =
        ((((i * 197.3 - camera.x * 5.5) % (width + 40)) + (width + 40)) % (width + 40)) - 20;
      const sy = (i * 89.7) % (height * 0.64);
      const twinkle = 0.52 + 0.48 * Math.sin(timeSec * 2.2 + i);
      ctx.fillStyle = `rgba(241, 245, 249, ${twinkle.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, (i % 3) * 0.6 + 0.9, 0, Math.PI * 2);
      ctx.fill();
    }

    const ex = width * 0.78 - ((camera.x * 1.1) % (width * 1.4));
    const ey = height * 0.22;
    const glow = ctx.createRadialGradient(ex, ey, 28, ex, ey, 64);
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(ex, ey, 64, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(ex, ey, 36, 0, Math.PI * 2);
    ctx.fillStyle = '#38BDF8';
    ctx.fill();
    ctx.fillStyle = '#22C55E';
    ctx.beginPath();
    ctx.arc(ex - 9, ey - 5, 13, 0, Math.PI * 2);
    ctx.arc(ex + 11, ey + 7, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(ex, ey, 36, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else {
    // Warm sunlit halo & stylized multi-depth cartoon clouds (0.06x parallax)
    ctx.save();
    const sunX = width * 0.82;
    const sunY = height * 0.19;
    const sunHalo = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 130);
    sunHalo.addColorStop(
      0,
      stageId === 'desert' ? 'rgba(255, 243, 196, 0.85)' : 'rgba(255, 252, 232, 0.72)'
    );
    sunHalo.addColorStop(1, 'rgba(255, 250, 220, 0)');
    ctx.fillStyle = sunHalo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 130, 0, Math.PI * 2);
    ctx.fill();

    const cloudSpan = 340;
    const shift = camera.x * 7.5;
    const firstIdx = Math.floor((shift - 180) / cloudSpan);
    const count = Math.ceil(width / cloudSpan) + 3;
    ctx.fillStyle =
      stageId === 'desert' ? 'rgba(255, 247, 224, 0.72)' : 'rgba(255, 255, 255, 0.86)';
    for (let i = 0; i < count; i++) {
      const idx = firstIdx + i;
      const cx = idx * cloudSpan - shift;
      const cy = 58 + Math.abs(Math.sin(idx * 2.3)) * 86;
      const s = 0.78 + Math.abs(Math.cos(idx * 1.7)) * 0.46;
      ctx.beginPath();
      ctx.arc(cx, cy, 24 * s, 0, Math.PI * 2);
      ctx.arc(cx + 22 * s, cy - 9 * s, 28 * s, 0, Math.PI * 2);
      ctx.arc(cx + 48 * s, cy - 2 * s, 23 * s, 0, Math.PI * 2);
      ctx.arc(cx + 25 * s, cy + 8 * s, 22 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 2. Ultra-Far Atmospheric Mountain Peaks (0.08x)
  ctx.save();
  const ridgeStep = 26;
  const peakBaseY = height * 0.59 + Math.max(-42, Math.min(54, camera.y * 1.4));
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let sx = 0; sx <= width + ridgeStep; sx += ridgeStep) {
    const wx = sx + camera.x * 9;
    const h =
      Math.sin(wx * 0.0031 + 0.5) * 66 +
      Math.cos(wx * 0.0074 + 1.9) * 34 +
      Math.sin(wx * 0.0017) * 26;
    ctx.lineTo(sx, peakBaseY - h);
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fillStyle =
    stageId === 'countryside'
      ? 'rgba(125, 174, 152, 0.45)'
      : stageId === 'desert'
        ? 'rgba(217, 154, 108, 0.42)'
        : 'rgba(30, 41, 59, 0.68)';
  ctx.fill();

  // 3. Distant Parallax Mountains (0.15x)
  const farBaseY = height * 0.67 + Math.max(-58, Math.min(68, camera.y * 2.5));
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let sx = 0; sx <= width + ridgeStep; sx += ridgeStep) {
    const wx = sx + camera.x * 16;
    const h =
      Math.sin(wx * 0.0042) * 56 +
      Math.sin(wx * 0.0091 + 1.4) * 30 +
      Math.cos(wx * 0.0021) * 26;
    ctx.lineTo(sx, farBaseY - h);
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fillStyle = stage.farHillColor;
  ctx.fill();

  // 4. Mid-ground Rolling Hills (0.30x)
  const midBaseY = height * 0.77 + Math.max(-72, Math.min(82, camera.y * 4.8));
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let sx = 0; sx <= width + ridgeStep; sx += ridgeStep) {
    const wx = sx + camera.x * 33;
    const h = Math.sin(wx * 0.0068 + 0.7) * 42 + Math.cos(wx * 0.0135 + 2.2) * 20;
    ctx.lineTo(sx, midBaseY - h);
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fillStyle = stage.midHillColor;
  ctx.fill();
  ctx.restore();
}

function drawStageProp(
  ctx: CanvasRenderingContext2D,
  prop: TerrainProp,
  stageId: RenderSnapshot['stageId']
): void {
  const s = prop.scale;
  // Sink prop base slightly into terrain crust (-0.12m) so nothing ever floats on slopes
  const groundY = evaluateArcadeTerrainY(stageId, prop.x);
  const slopeAngle = Math.atan2(
    evaluateArcadeTerrainY(stageId, prop.x + 0.25) - evaluateArcadeTerrainY(stageId, prop.x - 0.25),
    0.5
  );

  ctx.save();
  ctx.translate(prop.x, groundY - 0.12);

  if (prop.kind === 'signpost') {
    ctx.fillStyle = '#7C4F26';
    ctx.strokeStyle = '#1E150C';
    ctx.lineWidth = 0.032;
    ctx.fillRect(-0.06, -0.08, 0.12, 1.18);
    ctx.strokeRect(-0.06, -0.08, 0.12, 1.18);

    ctx.fillStyle = '#FFFDF7';
    ctx.beginPath();
    ctx.roundRect(-0.56, 0.76, 1.12, 0.44, 0.07);
    ctx.fill();
    ctx.stroke();

    ctx.scale(1, -1);
    ctx.fillStyle = '#1E293B';
    ctx.font = '800 0.22px "Vazirmatn", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(prop.label ?? '', 0, -0.98);
  } else if (prop.kind === 'tree') {
    // Slight natural tilt following gentle hills while remaining upright
    ctx.rotate(slopeAngle * 0.18);
    ctx.fillStyle = '#734521';
    ctx.strokeStyle = '#1E2914';
    ctx.lineWidth = 0.032;
    ctx.fillRect(-0.10 * s, -0.10, 0.20 * s, 1.08 * s);
    ctx.strokeRect(-0.10 * s, -0.10, 0.20 * s, 1.08 * s);

    ctx.fillStyle = '#4CA62A';
    ctx.beginPath();
    ctx.arc(0, 1.24 * s, 0.58 * s, 0, Math.PI * 2);
    ctx.arc(-0.36 * s, 0.98 * s, 0.42 * s, 0, Math.PI * 2);
    ctx.arc(0.36 * s, 1.00 * s, 0.44 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Soft sunlit canopy highlight
    ctx.fillStyle = 'rgba(190, 242, 100, 0.34)';
    ctx.beginPath();
    ctx.arc(-0.12 * s, 1.38 * s, 0.28 * s, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop.kind === 'bush') {
    ctx.rotate(slopeAngle * 0.65);
    ctx.fillStyle = '#53AF29';
    ctx.strokeStyle = '#1E2914';
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.arc(-0.24 * s, 0.16 * s, 0.25 * s, 0, Math.PI * 2);
    ctx.arc(0.05 * s, 0.26 * s, 0.32 * s, 0, Math.PI * 2);
    ctx.arc(0.33 * s, 0.15 * s, 0.23 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (prop.kind === 'cactus') {
    ctx.rotate(slopeAngle * 0.15);
    ctx.fillStyle = '#3B9648';
    ctx.strokeStyle = '#1D3319';
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.roundRect(-0.12 * s, -0.10, 0.24 * s, 1.26 * s, 0.1 * s);
    ctx.roundRect(-0.39 * s, 0.46 * s, 0.29 * s, 0.16 * s, 0.07 * s);
    ctx.roundRect(-0.39 * s, 0.46 * s, 0.16 * s, 0.44 * s, 0.07 * s);
    ctx.roundRect(0.10 * s, 0.58 * s, 0.27 * s, 0.15 * s, 0.07 * s);
    ctx.roundRect(0.22 * s, 0.58 * s, 0.15 * s, 0.38 * s, 0.07 * s);
    ctx.fill();
    ctx.stroke();
  } else if (prop.kind === 'rock' || prop.kind === 'crater') {
    ctx.rotate(slopeAngle * 0.78);
    ctx.fillStyle = stageId === 'moon' ? '#64748B' : '#9A6F44';
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 0.028;
    ctx.beginPath();
    ctx.ellipse(0, 0.08 * s, 0.40 * s, 0.22 * s, 0, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawBestFlag(ctx: CanvasRenderingContext2D, bestX: number, groundY: number): void {
  if (bestX < 12) return;
  ctx.save();
  ctx.translate(bestX, groundY - 0.08);

  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  ctx.moveTo(0, -0.05);
  ctx.lineTo(0, 1.9);
  ctx.stroke();
  ctx.strokeStyle = '#F8FAFC';
  ctx.lineWidth = 0.035;
  ctx.stroke();

  ctx.fillStyle = '#EF4444';
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  ctx.moveTo(0, 1.88);
  ctx.lineTo(1.06, 1.60);
  ctx.lineTo(0, 1.32);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.scale(1, -1);
  ctx.fillStyle = '#FEF08A';
  ctx.font = '800 0.22px "Vazirmatn", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('رکورد', 0.12, -1.60);

  ctx.restore();
}

function drawCollectible(
  ctx: CanvasRenderingContext2D,
  item: CollectibleItem,
  timeSec: number
): void {
  const bob = Math.sin(timeSec * 4.2 + item.id * 0.7) * 0.055;
  ctx.save();
  ctx.translate(item.x, item.y + bob);

  if (item.kind === 'fuel') {
    ctx.fillStyle = '#EF4444';
    ctx.strokeStyle = '#151B23';
    ctx.lineWidth = 0.038;
    ctx.beginPath();
    ctx.roundRect(-0.25, -0.28, 0.50, 0.56, 0.07);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#B91C1C';
    ctx.beginPath();
    ctx.roundRect(-0.14, 0.11, 0.20, 0.09, 0.03);
    ctx.fill();
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.roundRect(0.08, 0.25, 0.12, 0.09, 0.02);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(-0.18, -0.18, 0.36, 0.22, 0.03);
    ctx.fill();

    ctx.scale(1, -1);
    ctx.fillStyle = '#DC2626';
    ctx.font = '800 0.13px "Vazirmatn", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('بنزین', 0, 0.07);
  } else {
    const r =
      item.value >= 500 ? 0.27 : item.value >= 100 ? 0.24 : item.value >= 25 ? 0.21 : 0.19;
    const outerColor =
      item.value >= 500 ? '#34D399' : item.value >= 100 ? '#F59E0B' : '#FACC15';
    const innerColor =
      item.value >= 500 ? '#A7F3D0' : item.value >= 100 ? '#FDE047' : '#FEF08A';

    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = outerColor;
    ctx.fill();
    ctx.strokeStyle = '#151B23';
    ctx.lineWidth = 0.032;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = innerColor;
    ctx.fill();

    ctx.scale(1, -1);
    ctx.fillStyle = '#713F12';
    ctx.font = `800 ${(r * 0.85).toFixed(2)}px "Vazirmatn", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatPersianNumber(item.value), 0, 0.01);
  }

  ctx.restore();
}

function chassisLocalToWorld(
  local: Vec2Point,
  chassisPos: Vec2Point,
  chassisAngle: number
): Vec2Point {
  const c = Math.cos(chassisAngle);
  const s = Math.sin(chassisAngle);
  return {
    x: chassisPos.x + local.x * c - local.y * s,
    y: chassisPos.y + local.x * s + local.y * c,
  };
}

function drawCustomSpinningWheel(
  ctx: CanvasRenderingContext2D,
  wheelCanvas: HTMLCanvasElement,
  wheelCenterPx: number,
  wheelRadiusPx: number,
  pos: Vec2Point,
  angle: number,
  worldRadius = 0.372
): void {
  const scale = worldRadius / wheelRadiusPx;
  const halfWorld = wheelCenterPx * scale;
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(angle);
  ctx.scale(1, -1);
  ctx.drawImage(wheelCanvas, -halfWorld, -halfWorld, halfWorld * 2, halfWorld * 2);
  ctx.restore();
}

function drawCustomSuspensionLink(
  ctx: CanvasRenderingContext2D,
  link: SuspensionLinkCanvas,
  pivotWorld: Vec2Point,
  axleWorld: Vec2Point,
  metersPerPx: number,
  stretchToSpan: boolean
): void {
  const worldDx = pivotWorld.x - axleWorld.x;
  const worldDy = pivotWorld.y - axleWorld.y;
  const worldAngle = Math.atan2(worldDy, worldDx);
  const worldDist = Math.hypot(worldDx, worldDy);

  const nativeDx = link.pivotX - link.axleX;
  const nativeDyUp = -(link.pivotY - link.axleY);
  const nativeAngle = Math.atan2(nativeDyUp, nativeDx);
  const nativeLenWorld = link.lengthPx * metersPerPx;
  const lengthScale =
    stretchToSpan && nativeLenWorld > 0.05
      ? Math.max(0.84, Math.min(1.16, worldDist / nativeLenWorld))
      : 1.0;

  ctx.save();
  ctx.translate(axleWorld.x, axleWorld.y);
  ctx.rotate(worldAngle - nativeAngle);
  ctx.scale(metersPerPx * lengthScale, -metersPerPx);
  ctx.drawImage(link.canvas, -link.axleX, -link.axleY);
  ctx.restore();
}

const CALIBRATED_RIDER_HIP = computeCalibratedRiderHipLocal(
  BIKE_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM
);
const VISUAL_SWINGARM_PIVOT_LOCAL = bikePixelToChassisLocal(
  BIKE_BLUEPRINT_GEOM.swingarmPivotX,
  BIKE_BLUEPRINT_GEOM.swingarmPivotY,
  BIKE_BLUEPRINT_GEOM
);
const VISUAL_FORK_BOOT_LOCAL = bikePixelToChassisLocal(
  BIKE_BLUEPRINT_GEOM.forkBootBottomX,
  BIKE_BLUEPRINT_GEOM.forkBootBottomY,
  BIKE_BLUEPRINT_GEOM
);

/**
 * Renders the full-viewport cartoon arcade scene: 4-layer parallax hills, rich layered
 * terrain strata with strictly world-space grass/pebbles, grounded props, collectibles,
 * custom lossless motorcycle + hip-pivoted / crash-detached Jamshid sprite, particles,
 * and Vazirmatn Persian score popups.
 */
export function renderMotorcycleScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: CameraState,
  snap: RenderSnapshot,
  fx: VisualFXPool,
  bestDistanceM: number,
  bestGroundY: number,
  timeSec: number,
  sprites: CustomMotoSpriteBundle = getSharedCustomMotoSprites()
): void {
  const stage = STAGES[snap.stageId];

  const anchorScreenX = width * (camera.anchorXFrac ?? 0.34) + camera.shakeX;
  const anchorScreenY = height * (camera.anchorYFrac ?? 0.56) + camera.shakeY;

  const worldToScreen = (wx: number, wy: number) => ({
    sx: anchorScreenX + (wx - camera.x) * camera.zoom,
    sy: anchorScreenY - (wy - camera.y) * camera.zoom,
  });

  // 1. Multi-layer Parallax Sky, Sun/Stars, Clouds & Rolling Hills
  drawParallaxBackground(ctx, width, height, camera, snap.stageId, timeSec);

  // Enter world-space Y-up transform (1 unit = 1 meter)
  ctx.save();
  ctx.translate(anchorScreenX, anchorScreenY);
  ctx.scale(camera.zoom, -camera.zoom);
  ctx.translate(-camera.x, -camera.y);

  const leftMeters = anchorScreenX / camera.zoom;
  const rightMeters = (width - anchorScreenX) / camera.zoom;
  const halfH = height / camera.zoom;
  const viewLeft = camera.x - leftMeters - 4;
  const viewRight = camera.x + rightMeters + 4;
  const bottomY = camera.y - halfH - 10;

  // 2. Grounded Roadside Props & 100m Persian Signposts (behind terrain top lip)
  for (let i = 0; i < snap.props.length; i++) {
    const prop = snap.props[i];
    if (prop.x < viewLeft - 2 || prop.x > viewRight + 2) continue;
    drawStageProp(ctx, prop, snap.stageId);
  }

  // Personal Best Pennant Flag
  if (bestDistanceM >= 12 && bestDistanceM >= viewLeft - 2 && bestDistanceM <= viewRight + 2) {
    drawBestFlag(ctx, bestDistanceM, bestGroundY);
  }

  // 3. Rich Layered Cartoon Terrain + World-Space Stationary Grass Tufts
  const terrain = snap.terrain;
  if (terrain.length > 1) {
    let startIdx = 0;
    while (startIdx + 1 < terrain.length && terrain[startIdx + 1].x < viewLeft) {
      startIdx++;
    }
    let endIdx = startIdx;
    while (endIdx + 1 < terrain.length && terrain[endIdx].x <= viewRight) {
      endIdx++;
    }

    if (endIdx > startIdx) {
      let maxSurfaceY = -Infinity;
      for (let i = startIdx; i <= endIdx; i++) {
        if (terrain[i].y > maxSurfaceY) maxSurfaceY = terrain[i].y;
      }

      // Underground earth polygon with layered subsoil gradient
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y);
      for (let i = startIdx + 1; i <= endIdx; i++) {
        ctx.lineTo(terrain[i].x, terrain[i].y);
      }
      ctx.lineTo(terrain[endIdx].x, bottomY);
      ctx.lineTo(terrain[startIdx].x, bottomY);
      ctx.closePath();

      const soilGrad = ctx.createLinearGradient(0, maxSurfaceY, 0, bottomY);
      soilGrad.addColorStop(0, stage.soilColor);
      soilGrad.addColorStop(0.45, stage.soilColor);
      soilGrad.addColorStop(
        1,
        snap.stageId === 'countryside'
          ? '#4A2B16'
          : snap.stageId === 'desert'
            ? '#7C431C'
            : '#1E293B'
      );
      ctx.fillStyle = soilGrad;
      ctx.fill();

      // Clip inside terrain polygon for world-space underground strata & pebbles
      ctx.clip();

      // Subtle subsurface soil strata band following contour
      ctx.beginPath();
      ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y - 0.55);
      for (let i = startIdx + 1; i <= endIdx; i++) {
        ctx.lineTo(terrain[i].x, terrain[i].y - 0.55);
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.11)';
      ctx.lineWidth = 0.52;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Strictly world-space grid pebbles (anchored to gx/gy integers — zero camera drift)
      ctx.fillStyle = stage.soilPebbleColor;
      const cell = 1.85;
      const gx0 = Math.floor(viewLeft / cell) * cell;
      const gx1 = Math.ceil(viewRight / cell) * cell;
      const gy0 = Math.floor((camera.y - halfH - 1.5) / cell) * cell;
      const gy1 = Math.ceil((maxSurfaceY + 0.4) / cell) * cell;

      ctx.beginPath();
      for (let gx = gx0; gx <= gx1; gx += cell) {
        for (let gy = gy0; gy <= gy1; gy += cell) {
          const hash = Math.sin(gx * 12.9898 + gy * 78.233) * 43758.5453;
          const frac = hash - Math.floor(hash);
          const ox = (frac - 0.5) * 0.72;
          const oy = (hash * 1.7 - Math.floor(hash * 1.7) - 0.5) * 0.72;
          const rad = 0.22 + frac * 0.26;
          const px = gx + ox;
          const py = gy + oy;
          ctx.moveTo(px + rad, py);
          ctx.arc(px, py, rad, 0, Math.PI * 2);
        }
      }
      ctx.fill();

      // Secondary small highlight flecks in subsoil
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.beginPath();
      for (let gx = gx0; gx <= gx1; gx += cell * 1.5) {
        for (let gy = gy0; gy <= gy1; gy += cell * 1.5) {
          const h = Math.sin(gx * 45.1 + gy * 91.7) * 19381.4;
          const f = h - Math.floor(h);
          const px = gx + (f - 0.5) * 0.9;
          const py = gy + (Math.sin(gx + gy) * 0.45);
          const rad = 0.09 + f * 0.09;
          ctx.moveTo(px + rad, py);
          ctx.arc(px, py, rad, 0, Math.PI * 2);
        }
      }
      ctx.fill();

      // Soft dark ambient occlusion shadow band directly beneath the top crust
      ctx.beginPath();
      ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y - 0.22);
      for (let i = startIdx + 1; i <= endIdx; i++) {
        ctx.lineTo(terrain[i].x, terrain[i].y - 0.22);
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.26)';
      ctx.lineWidth = 0.26;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      // Thick organic surface crust (dark outline -> main grass/sand/regolith -> bright top curb)
      const traceSurface = (yOff: number) => {
        ctx.beginPath();
        ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y + yOff);
        for (let i = startIdx + 1; i <= endIdx; i++) {
          ctx.lineTo(terrain[i].x, terrain[i].y + yOff);
        }
      };

      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      traceSurface(-0.05);
      ctx.strokeStyle = stage.surfaceOutline;
      ctx.lineWidth = 0.30;
      ctx.stroke();

      traceSurface(-0.02);
      ctx.strokeStyle = stage.surfaceColor;
      ctx.lineWidth = 0.21;
      ctx.stroke();

      traceSurface(0.035);
      ctx.strokeStyle = stage.surfaceHighlight;
      ctx.lineWidth = 0.065;
      ctx.stroke();

      // Strictly World-Space Anchored Grass Tufts / Roadside Pebbles (100% invariant to camera.x)
      const worldTufts = getVisibleWorldGrassTufts(viewLeft, viewRight, 2.25);
      for (let t = 0; t < worldTufts.length; t++) {
        const tuft = worldTufts[t];
        const gy = evaluateArcadeTerrainY(snap.stageId, tuft.worldX);
        const slope = Math.atan2(
          evaluateArcadeTerrainY(snap.stageId, tuft.worldX + 0.2) -
            evaluateArcadeTerrainY(snap.stageId, tuft.worldX - 0.2),
          0.4
        );

        ctx.save();
        ctx.translate(tuft.worldX, gy + 0.02);
        ctx.rotate(slope * 0.72);
        const sc = tuft.scale;

        if (snap.stageId === 'countryside') {
          ctx.fillStyle = stage.surfaceColor;
          ctx.strokeStyle = stage.surfaceOutline;
          ctx.lineWidth = 0.022;
          ctx.beginPath();
          if (tuft.variant === 0) {
            ctx.moveTo(-0.15 * sc, -0.02);
            ctx.lineTo(-0.08 * sc, 0.20 * sc);
            ctx.lineTo(-0.01 * sc, 0.08 * sc);
            ctx.lineTo(0.06 * sc, 0.24 * sc);
            ctx.lineTo(0.15 * sc, -0.02);
          } else if (tuft.variant === 1) {
            ctx.moveTo(-0.18 * sc, -0.02);
            ctx.lineTo(-0.12 * sc, 0.16 * sc);
            ctx.lineTo(-0.04 * sc, 0.07 * sc);
            ctx.lineTo(0.02 * sc, 0.25 * sc);
            ctx.lineTo(0.08 * sc, 0.08 * sc);
            ctx.lineTo(0.15 * sc, 0.18 * sc);
            ctx.lineTo(0.18 * sc, -0.02);
          } else {
            ctx.moveTo(-0.13 * sc, -0.02);
            ctx.lineTo(-0.04 * sc, 0.22 * sc);
            ctx.lineTo(0.03 * sc, 0.10 * sc);
            ctx.lineTo(0.11 * sc, 0.19 * sc);
            ctx.lineTo(0.14 * sc, -0.02);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          // Grounded desert gravel pebbles / lunar regolith chips
          ctx.fillStyle = snap.stageId === 'desert' ? '#B47B3D' : '#64748B';
          ctx.strokeStyle = stage.surfaceOutline;
          ctx.lineWidth = 0.02;
          ctx.beginPath();
          ctx.ellipse(0, 0.01, 0.11 * sc, 0.055 * sc, 0, 0, Math.PI);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }

        ctx.restore();
      }
    }
  }

  // 4. Collectibles (Coins & Red Fuel Canisters)
  for (let i = 0; i < snap.collectibles.length; i++) {
    const item = snap.collectibles[i];
    if (item.collected) continue;
    if (item.x < viewLeft - 1 || item.x > viewRight + 1) continue;
    drawCollectible(ctx, item, timeSec);
  }

  // 5. Rear Exhaust & Dust Particles (behind bike)
  for (let i = 0; i < fx.particles.length; i++) {
    const p = fx.particles[i];
    if (!p.active) continue;
    const alpha = Math.max(0, 1 - p.age / p.maxAge);
    ctx.save();
    ctx.globalAlpha = alpha * (p.kind === 'exhaust' ? 0.55 : 0.85);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 6 & 7. Motorcycle + Rider Rendering
  const useCustomSprites =
    sprites.ready &&
    sprites.bikeChassisCanvas !== null &&
    sprites.wheelCanvas !== null &&
    sprites.riderCanvas !== null &&
    sprites.rearSwingarm !== null &&
    sprites.frontForkLeg !== null;

  if (useCustomSprites) {
    const s = BIKE_BLUEPRINT_GEOM.metersPerPx;
    const axleMidPxX = (BIKE_BLUEPRINT_GEOM.rearAxleX + BIKE_BLUEPRINT_GEOM.frontAxleX) * 0.5;
    const axleMidPxY = (BIKE_BLUEPRINT_GEOM.rearAxleY + BIKE_BLUEPRINT_GEOM.frontAxleY) * 0.5;
    const originX = BIKE_BLUEPRINT_GEOM.axleMidLocalX - axleMidPxX * s;
    const originY = -BIKE_BLUEPRINT_GEOM.axleRestLocalY - axleMidPxY * s;

    // 6A. Spinning Native-Artwork Rear & Front Wheels
    drawCustomSpinningWheel(
      ctx,
      sprites.wheelCanvas!,
      sprites.wheelCenterPx,
      sprites.wheelRadiusPx,
      snap.rearWheelPos,
      snap.rearWheelAngle,
      0.372
    );
    drawCustomSpinningWheel(
      ctx,
      sprites.wheelCanvas!,
      sprites.wheelCenterPx,
      sprites.wheelRadiusPx,
      snap.frontWheelPos,
      snap.frontWheelAngle,
      0.372
    );

    // 6B. Articulated Rear Monoshock Coil Spring + Front Telescopic Lower Fork Leg + Rear Swingarm
    drawCoilSpring(
      ctx,
      snap.rearShockTopWorld.x,
      snap.rearShockTopWorld.y,
      snap.rearShockBottomWorld.x,
      snap.rearShockBottomWorld.y,
      6,
      0.044,
      snap.rearTravelRatio > 0.84 ? '#EF4444' : '#94A3B8',
      0.024
    );

    const forkBootWorld = chassisLocalToWorld(
      VISUAL_FORK_BOOT_LOCAL,
      snap.chassisPos,
      snap.chassisAngle
    );
    drawCustomSuspensionLink(
      ctx,
      sprites.frontForkLeg!,
      forkBootWorld,
      snap.frontWheelPos,
      s,
      false
    );

    const swingarmPivotWorld = chassisLocalToWorld(
      VISUAL_SWINGARM_PIVOT_LOCAL,
      snap.chassisPos,
      snap.chassisAngle
    );
    drawCustomSuspensionLink(
      ctx,
      sprites.rearSwingarm!,
      swingarmPivotWorld,
      snap.rearWheelPos,
      s,
      true
    );

    // 6C. Lossless Full-Res Motorcycle Chassis
    ctx.save();
    ctx.translate(snap.chassisPos.x, snap.chassisPos.y);
    ctx.rotate(snap.chassisAngle);
    ctx.scale(1, -1);
    ctx.drawImage(
      sprites.bikeChassisCanvas!,
      originX,
      originY,
      sprites.bikeChassisCanvas!.width * s,
      sprites.bikeChassisCanvas!.height * s
    );

    // 7. Rider Character (Jamshid) — Firmly Planted on Seat Pivot with Natural Backward Acceleration Lean
    const rs = s * RIDER_BLUEPRINT_GEOM.relativeScale;
    if (!snap.crashed) {
      // Strictly lock hips/buttocks to the calibrated seat contact point (zero upward float)
      const hipX = CALIBRATED_RIDER_HIP.hipLocalX;
      const hipYUp = CALIBRATED_RIDER_HIP.hipLocalY;

      ctx.save();
      ctx.translate(hipX, -hipYUp);
      // In Y-down space, negative riderVisualLeanRad rotates CCW -> leaning BACKWARD on gas (-5°..-10°),
      // positive rotates CW -> slight FORWARD lean on braking (+5°..+8°), strictly around the seat pivot!
      ctx.rotate(RIDER_BLUEPRINT_GEOM.restPitchRad + snap.riderVisualLeanRad);
      ctx.drawImage(
        sprites.riderCanvas!,
        -RIDER_BLUEPRINT_GEOM.hipPivotX * rs,
        -RIDER_BLUEPRINT_GEOM.hipPivotY * rs,
        sprites.riderCanvas!.width * rs,
        sprites.riderCanvas!.height * rs
      );
      ctx.restore();
    }
    ctx.restore(); // End chassis local space

    // 7B. Dynamic Crash / Game Over Separation — Switch to Sprawled Crashed Sprite Aligned to Slope
    if (snap.crashed) {
      const detached = snap.detachedRider;
      const rx = detached && detached.active ? detached.x : snap.pelvisPos.x;
      const ry = detached && detached.active ? detached.y : snap.pelvisPos.y;
      const rAngle = detached && detached.active ? detached.angle : 0;

      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(rAngle);
      ctx.scale(1, -1);

      if (sprites.crashedRiderCanvas && sprites.crashedRiderBounds) {
        const bounds = sprites.crashedRiderBounds;
        // Uniform real-world scale (~1.62m full sprawled length matching Jamshid's proportions)
        const cs = 1.62 / Math.max(1, bounds.width);
        const drawX = -bounds.centerX * cs;
        // Pin exact bottom opaque row (hands, belly, jeans, sneakers) flush onto ground surface
        const drawY = SPRAWLED_RIDER_HALF_HEIGHT_M - bounds.maxY * cs;
        ctx.drawImage(
          sprites.crashedRiderCanvas,
          drawX,
          drawY,
          sprites.crashedRiderCanvas.width * cs,
          sprites.crashedRiderCanvas.height * cs
        );
      } else {
        ctx.rotate(RIDER_BLUEPRINT_GEOM.restPitchRad);
        ctx.drawImage(
          sprites.riderCanvas!,
          -RIDER_BLUEPRINT_GEOM.hipPivotX * rs,
          -RIDER_BLUEPRINT_GEOM.hipPivotY * rs,
          sprites.riderCanvas!.width * rs,
          sprites.riderCanvas!.height * rs
        );
      }
      ctx.restore();
    }
  } else {
    // Seamless procedural fallback during initial ~100ms sprite decode
    drawWheel(ctx, snap.rearWheelPos, snap.rearWheelAngle, 0.36, true);
    drawWheel(ctx, snap.frontWheelPos, snap.frontWheelAngle, 0.36, false);

    drawCoilSpring(
      ctx,
      snap.rearShockTopWorld.x,
      snap.rearShockTopWorld.y,
      snap.rearShockBottomWorld.x,
      snap.rearShockBottomWorld.y,
      6,
      0.052,
      snap.rearTravelRatio > 0.84 ? '#EF4444' : '#F97316',
      0.026
    );
    drawLimbCapsule(ctx, snap.swingarmPivotWorld, snap.rearWheelPos, 0.048, '#CBD5E1', '#151B23');
    drawCoilSpring(
      ctx,
      snap.tripleClampWorld.x,
      snap.tripleClampWorld.y,
      snap.forkCollarWorld.x,
      snap.forkCollarWorld.y,
      5,
      0.045,
      snap.frontTravelRatio > 0.84 ? '#EF4444' : '#F59E0B',
      0.024
    );
    drawLimbCapsule(ctx, snap.forkCollarWorld, snap.frontWheelPos, 0.048, '#334155', '#151B23');

    ctx.save();
    ctx.translate(snap.chassisPos.x, snap.chassisPos.y);
    ctx.rotate(snap.chassisAngle);
    ctx.fillStyle = '#DC2626';
    ctx.strokeStyle = '#151B23';
    ctx.lineWidth = 0.028;
    ctx.beginPath();
    ctx.moveTo(-0.70, 0.24);
    ctx.quadraticCurveTo(-0.38, 0.28, -0.04, 0.16);
    ctx.lineTo(0.36, 0.38);
    ctx.lineTo(0.46, 0.24);
    ctx.lineTo(0.14, 0.05);
    ctx.lineTo(-0.14, 0.04);
    ctx.lineTo(-0.56, 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore(); // Exit world-space Y-up transform

  // 8. Floating World-Space Persian Arcade Score Popups (drawn upright in screen space)
  for (let i = 0; i < fx.popups.length; i++) {
    const pop = fx.popups[i];
    if (!pop.active) continue;
    const { sx, sy } = worldToScreen(pop.x, pop.y);
    const t = pop.age / pop.maxAge;
    const alpha = t < 0.7 ? 1 : Math.max(0, 1 - (t - 0.7) / 0.3);
    const popScale = t < 0.14 ? 0.75 + (t / 0.14) * 0.35 : 1.0;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(sx, sy);
    ctx.scale(popScale * pop.scale, popScale * pop.scale);
    ctx.font = '800 22px "Vazirmatn", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#11161E';
    ctx.lineJoin = 'round';
    ctx.strokeText(pop.text, 0, 0);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, 0, 0);
    ctx.restore();
  }
}
