import type { RenderSnapshot } from '../physics/motorcycleWorld';
import { STAGES } from '../physics/stages';
import type { CollectibleItem, TerrainProp } from '../physics/terrain';
import type { JointId, OverlayOptions, Vec2Point } from '../physics/types';

export interface CameraState {
  x: number;
  y: number;
  zoom: number; // pixels per meter
  shakeX: number;
  shakeY: number;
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
  // Chrome damper rod
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = lineWidth * 1.15;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();

  // Dark outline behind coil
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

  // Knobby cartoon tire treads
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

  // Thick dark cartoon tire body
  ctx.beginPath();
  ctx.arc(0, 0, radius - 0.022, 0, Math.PI * 2);
  ctx.fillStyle = '#242C38';
  ctx.fill();
  ctx.strokeStyle = '#11161E';
  ctx.lineWidth = 0.024;
  ctx.stroke();

  // Bright silver alloy rim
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

  // Spokes
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 0.016;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * rimInner, Math.sin(a) * rimInner);
    ctx.stroke();
  }

  // Rear gold sprocket / front brake rotor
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

  // Hub bolt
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

  // 1. Vibrant Sky Gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0, stage.skyTop);
  skyGrad.addColorStop(1, stage.skyBottom);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  if (stage.isSpace) {
    // Twinkling stars + blue Earth crescent for Moon stage
    ctx.save();
    for (let i = 0; i < 65; i++) {
      const sx = (((i * 197.3 - camera.x * 6) % (width + 40)) + (width + 40)) % (width + 40) - 20;
      const sy = ((i * 89.7) % (height * 0.62));
      const twinkle = 0.55 + 0.45 * Math.sin(timeSec * 2.2 + i);
      ctx.fillStyle = `rgba(241, 245, 249, ${twinkle.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, (i % 3) * 0.6 + 0.9, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distant Earth in lunar sky
    const ex = width * 0.78 - ((camera.x * 1.2) % (width * 1.4));
    const ey = height * 0.22;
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
    // Stylized Cartoon Clouds (parallax 0.08x)
    ctx.save();
    const cloudSpan = 340;
    const shift = camera.x * 8;
    const firstIdx = Math.floor((shift - 180) / cloudSpan);
    const count = Math.ceil(width / cloudSpan) + 3;
    ctx.fillStyle = stageId === 'desert' ? 'rgba(255, 247, 224, 0.78)' : 'rgba(255, 255, 255, 0.88)';
    for (let i = 0; i < count; i++) {
      const idx = firstIdx + i;
      const cx = idx * cloudSpan - shift;
      const cy = 62 + (Math.abs(Math.sin(idx * 2.3)) * 88);
      const s = 0.8 + (Math.abs(Math.cos(idx * 1.7)) * 0.45);
      ctx.beginPath();
      ctx.arc(cx, cy, 24 * s, 0, Math.PI * 2);
      ctx.arc(cx + 22 * s, cy - 9 * s, 28 * s, 0, Math.PI * 2);
      ctx.arc(cx + 48 * s, cy - 2 * s, 23 * s, 0, Math.PI * 2);
      ctx.arc(cx + 25 * s, cy + 8 * s, 22 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 2. Distant Parallax Mountains (0.14x)
  ctx.save();
  const farBaseY = height * 0.66 + Math.max(-60, Math.min(70, camera.y * 2.5));
  ctx.beginPath();
  ctx.moveTo(0, height);
  const farStep = 28;
  for (let sx = 0; sx <= width + farStep; sx += farStep) {
    const wx = sx + camera.x * 16;
    const h =
      Math.sin(wx * 0.0042) * 58 +
      Math.sin(wx * 0.0091 + 1.4) * 32 +
      Math.cos(wx * 0.0021) * 28;
    ctx.lineTo(sx, farBaseY - h);
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fillStyle = stage.farHillColor;
  ctx.fill();

  // 3. Mid-ground Rolling Hills (0.30x)
  const midBaseY = height * 0.76 + Math.max(-75, Math.min(85, camera.y * 5.0));
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let sx = 0; sx <= width + farStep; sx += farStep) {
    const wx = sx + camera.x * 34;
    const h =
      Math.sin(wx * 0.0068 + 0.7) * 44 +
      Math.cos(wx * 0.0135 + 2.2) * 22;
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
  ctx.save();
  ctx.translate(prop.x, prop.y);
  const s = prop.scale;

  if (prop.kind === 'signpost') {
    // Classic wooden 100m distance signpost
    ctx.fillStyle = '#85572C';
    ctx.strokeStyle = '#1E150C';
    ctx.lineWidth = 0.03;
    ctx.fillRect(-0.055, -0.04, 0.11, 1.05);
    ctx.strokeRect(-0.055, -0.04, 0.11, 1.05);

    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.roundRect(-0.46, 0.68, 0.92, 0.42, 0.06);
    ctx.fill();
    ctx.stroke();

    // Flip Y locally to draw upright text in Y-up world space
    ctx.scale(1, -1);
    ctx.fillStyle = '#1E293B';
    ctx.font = '800 0.24px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(prop.label ?? '', 0, -0.89);
  } else if (prop.kind === 'tree') {
    ctx.fillStyle = '#7C4D25';
    ctx.strokeStyle = '#1E2914';
    ctx.lineWidth = 0.03;
    ctx.fillRect(-0.09 * s, -0.05, 0.18 * s, 0.95 * s);
    ctx.strokeRect(-0.09 * s, -0.05, 0.18 * s, 0.95 * s);

    ctx.fillStyle = '#4CA62A';
    ctx.beginPath();
    ctx.arc(0, 1.2 * s, 0.56 * s, 0, Math.PI * 2);
    ctx.arc(-0.34 * s, 0.95 * s, 0.4 * s, 0, Math.PI * 2);
    ctx.arc(0.34 * s, 0.98 * s, 0.42 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (prop.kind === 'bush') {
    ctx.fillStyle = '#5BB82D';
    ctx.strokeStyle = '#1E2914';
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.arc(-0.22 * s, 0.16 * s, 0.24 * s, 0, Math.PI * 2);
    ctx.arc(0.05 * s, 0.25 * s, 0.3 * s, 0, Math.PI * 2);
    ctx.arc(0.32 * s, 0.15 * s, 0.22 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (prop.kind === 'cactus') {
    ctx.fillStyle = '#3B9648';
    ctx.strokeStyle = '#1D3319';
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.roundRect(-0.11 * s, -0.04, 0.22 * s, 1.15 * s, 0.1 * s);
    ctx.roundRect(-0.38 * s, 0.42 * s, 0.28 * s, 0.16 * s, 0.07 * s);
    ctx.roundRect(-0.38 * s, 0.42 * s, 0.16 * s, 0.42 * s, 0.07 * s);
    ctx.roundRect(0.10 * s, 0.54 * s, 0.26 * s, 0.15 * s, 0.07 * s);
    ctx.roundRect(0.22 * s, 0.54 * s, 0.15 * s, 0.36 * s, 0.07 * s);
    ctx.fill();
    ctx.stroke();
  } else if (prop.kind === 'rock' || prop.kind === 'crater') {
    ctx.fillStyle = stageId === 'moon' ? '#64748B' : '#9A6F44';
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 0.028;
    ctx.beginPath();
    ctx.ellipse(0, 0.1 * s, 0.36 * s, 0.2 * s, 0, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawBestFlag(ctx: CanvasRenderingContext2D, bestX: number, groundY: number): void {
  if (bestX < 12) return;
  ctx.save();
  ctx.translate(bestX, groundY);

  // Flagpole
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  ctx.moveTo(0, -0.05);
  ctx.lineTo(0, 1.85);
  ctx.stroke();
  ctx.strokeStyle = '#F8FAFC';
  ctx.lineWidth = 0.035;
  ctx.stroke();

  // Red & Gold Pennant Flag
  ctx.fillStyle = '#EF4444';
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  ctx.moveTo(0, 1.82);
  ctx.lineTo(0.95, 1.56);
  ctx.lineTo(0, 1.28);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.scale(1, -1);
  ctx.fillStyle = '#FEF08A';
  ctx.font = '800 0.24px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('BEST', 0.1, -1.56);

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
    // Iconic Red Fuel Canister matching Hill Climb Racing
    ctx.fillStyle = '#EF4444';
    ctx.strokeStyle = '#151B23';
    ctx.lineWidth = 0.038;
    ctx.beginPath();
    ctx.roundRect(-0.24, -0.28, 0.48, 0.56, 0.07);
    ctx.fill();
    ctx.stroke();

    // Top handle cutout & yellow cap
    ctx.fillStyle = '#B91C1C';
    ctx.beginPath();
    ctx.roundRect(-0.14, 0.11, 0.20, 0.09, 0.03);
    ctx.fill();
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.roundRect(0.08, 0.25, 0.12, 0.09, 0.02);
    ctx.fill();
    ctx.stroke();

    // White emblem band
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(-0.16, -0.18, 0.32, 0.22, 0.03);
    ctx.fill();

    ctx.scale(1, -1);
    ctx.fillStyle = '#DC2626';
    ctx.font = '800 0.16px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FUEL', 0, 0.07);
  } else {
    // Coin (distinct size & color by denomination: 5, 25, 100, 500)
    const r = item.value >= 500 ? 0.27 : item.value >= 100 ? 0.24 : item.value >= 25 ? 0.21 : 0.19;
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
    ctx.font = `800 ${(r * 0.95).toFixed(2)}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(item.value), 0, 0.01);
  }

  ctx.restore();
}

function drawComMarker(
  ctx: CanvasRenderingContext2D,
  pos: Vec2Point,
  radius: number,
  accent: string
): void {
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#0B1018';
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, radius, 0, Math.PI * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, radius, Math.PI, Math.PI * 1.5);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 0.018;
  ctx.stroke();
  ctx.restore();
}

function drawForceArrow(
  ctx: CanvasRenderingContext2D,
  origin: Vec2Point,
  vec: Vec2Point,
  color: string
): void {
  const len = Math.hypot(vec.x, vec.y);
  if (len < 0.05) return;
  const ex = origin.x + vec.x;
  const ey = origin.y + vec.y;
  const angle = Math.atan2(vec.y, vec.x);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 0.026;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(origin.x, origin.y);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  const head = 0.09;
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - Math.cos(angle - 0.45) * head, ey - Math.sin(angle - 0.45) * head);
  ctx.lineTo(ex - Math.cos(angle + 0.45) * head, ey - Math.sin(angle + 0.45) * head);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Renders the full-viewport cartoon arcade scene, parallax hills, pebbled terrain,
 * collectibles, motocross bike + IK driver, particles, floating popups, and optional Dev overlays.
 */
export function renderMotorcycleScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: CameraState,
  snap: RenderSnapshot,
  overlays: OverlayOptions,
  highlightedJoint: JointId | null,
  fx: VisualFXPool,
  bestDistanceM: number,
  bestGroundY: number,
  timeSec: number
): void {
  const stage = STAGES[snap.stageId];

  // Camera screen anchor places the bike around left-third (0.31 X) so upcoming hills are clearly visible!
  const anchorScreenX = width * 0.34 + camera.shakeX;
  const anchorScreenY = height * 0.56 + camera.shakeY;

  const worldToScreen = (wx: number, wy: number) => ({
    sx: anchorScreenX + (wx - camera.x) * camera.zoom,
    sy: anchorScreenY - (wy - camera.y) * camera.zoom,
  });

  // 1. Multi-layer Parallax Sky, Clouds/Stars & Rolling Hills
  drawParallaxBackground(ctx, width, height, camera, snap.stageId, timeSec);

  // Enter world-space Y-up transform (1 unit = 1 meter)
  ctx.save();
  ctx.translate(anchorScreenX, anchorScreenY);
  ctx.scale(camera.zoom, -camera.zoom);
  ctx.translate(-camera.x, -camera.y);

  const halfW = width / camera.zoom;
  const halfH = height / camera.zoom;
  const viewLeft = camera.x - halfW * 0.55 - 4;
  const viewRight = camera.x + halfW * 0.85 + 4;
  const bottomY = camera.y - halfH - 10;

  // 2. Decorative Background Props & 100m Signposts (behind terrain top lip)
  for (let i = 0; i < snap.props.length; i++) {
    const prop = snap.props[i];
    if (prop.x < viewLeft - 2 || prop.x > viewRight + 2) continue;
    drawStageProp(ctx, prop, snap.stageId);
  }

  // Personal Best Pennant Flag
  if (bestDistanceM >= 12 && bestDistanceM >= viewLeft - 2 && bestDistanceM <= viewRight + 2) {
    drawBestFlag(ctx, bestDistanceM, bestGroundY);
  }

  // 3. Cartoon Terrain: Pebbled Underground + Thick Outlined Surface Crust + Grass Tufts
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
      // Underground earth polygon
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y);
      for (let i = startIdx + 1; i <= endIdx; i++) {
        ctx.lineTo(terrain[i].x, terrain[i].y);
      }
      ctx.lineTo(terrain[endIdx].x, bottomY);
      ctx.lineTo(terrain[startIdx].x, bottomY);
      ctx.closePath();

      ctx.fillStyle = stage.soilColor;
      ctx.fill();

      // Clip inside terrain polygon for signature Hill Climb Racing underground pebbles/dimples!
      ctx.clip();
      ctx.fillStyle = stage.soilPebbleColor;
      const cell = 1.85;
      const gx0 = Math.floor(viewLeft / cell) * cell;
      const gx1 = Math.ceil(viewRight / cell) * cell;
      let maxSurfaceY = -Infinity;
      for (let i = startIdx; i <= endIdx; i++) {
        if (terrain[i].y > maxSurfaceY) maxSurfaceY = terrain[i].y;
      }
      const gy0 = Math.floor((camera.y - halfH - 1.5) / cell) * cell;
      const gy1 = Math.ceil((maxSurfaceY + 0.4) / cell) * cell;

      ctx.beginPath();
      for (let gx = gx0; gx <= gx1; gx += cell) {
        for (let gy = gy0; gy <= gy1; gy += cell) {
          const hash = Math.sin(gx * 12.9898 + gy * 78.233) * 43758.5453;
          const frac = hash - Math.floor(hash);
          const ox = (frac - 0.5) * 0.72;
          const oy = (hash * 1.7 - Math.floor(hash * 1.7) - 0.5) * 0.72;
          const rad = 0.24 + frac * 0.27;
          const px = gx + ox;
          const py = gy + oy;
          ctx.moveTo(px + rad, py);
          ctx.arc(px, py, rad, 0, Math.PI * 2);
        }
      }
      ctx.fill();

      // Soft dark shadow band directly beneath the grass/sand crust
      ctx.beginPath();
      ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y - 0.20);
      for (let i = startIdx + 1; i <= endIdx; i++) {
        ctx.lineTo(terrain[i].x, terrain[i].y - 0.20);
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.lineWidth = 0.24;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      // Thick cartoon surface crust (dark outline -> main grass/sand/regolith -> bright top highlight)
      const traceSurface = (yOff: number) => {
        ctx.beginPath();
        ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y + yOff);
        for (let i = startIdx + 1; i <= endIdx; i++) {
          ctx.lineTo(terrain[i].x, terrain[i].y + yOff);
        }
      };

      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      traceSurface(-0.04);
      ctx.strokeStyle = stage.surfaceOutline;
      ctx.lineWidth = 0.28;
      ctx.stroke();

      traceSurface(-0.02);
      ctx.strokeStyle = stage.surfaceColor;
      ctx.lineWidth = 0.20;
      ctx.stroke();

      traceSurface(0.03);
      ctx.strokeStyle = stage.surfaceHighlight;
      ctx.lineWidth = 0.06;
      ctx.stroke();

      // Cute little grass tufts on Countryside stage matching screenshot 2!
      if (snap.stageId === 'countryside') {
        ctx.fillStyle = stage.surfaceColor;
        ctx.strokeStyle = stage.surfaceOutline;
        ctx.lineWidth = 0.022;
        for (let i = startIdx; i <= endIdx; i += 4) {
          const p = terrain[i];
          ctx.beginPath();
          ctx.moveTo(p.x - 0.14, p.y + 0.03);
          ctx.lineTo(p.x - 0.06, p.y + 0.19);
          ctx.lineTo(p.x, p.y + 0.08);
          ctx.lineTo(p.x + 0.07, p.y + 0.22);
          ctx.lineTo(p.x + 0.14, p.y + 0.03);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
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

  // 6. Motorcycle Hardware (Cartoon Outlined Motocross Bike)
  drawWheel(ctx, snap.rearWheelPos, snap.rearWheelAngle, 0.36, true);
  drawWheel(ctx, snap.frontWheelPos, snap.frontWheelAngle, 0.36, false);

  // Moving drive chain
  ctx.save();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 0.032;
  ctx.setLineDash([0.05, 0.035]);
  ctx.lineDashOffset = -snap.chainPhase;
  ctx.beginPath();
  ctx.moveTo(snap.countershaftWorld.x, snap.countershaftWorld.y + 0.06);
  ctx.lineTo(snap.rearWheelPos.x, snap.rearWheelPos.y + 0.115);
  ctx.stroke();
  ctx.lineDashOffset = snap.chainPhase;
  ctx.beginPath();
  ctx.moveTo(snap.countershaftWorld.x, snap.countershaftWorld.y - 0.06);
  ctx.lineTo(snap.rearWheelPos.x, snap.rearWheelPos.y - 0.115);
  ctx.stroke();
  ctx.restore();

  // Rear Monoshock Coil Spring (vibrant orange cartoon shock matching Garage Tune icon!)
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

  // Rear Swingarm Beam
  drawLimbCapsule(ctx, snap.swingarmPivotWorld, snap.rearWheelPos, 0.048, '#CBD5E1', '#151B23');

  // Front Telescopic Fork (Orange/Gold spring + crimson collar + dark lower leg)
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

  // Fork dust collar
  const fdx = snap.tripleClampWorld.x - snap.frontWheelPos.x;
  const fdy = snap.tripleClampWorld.y - snap.frontWheelPos.y;
  const fAngle = Math.atan2(fdy, fdx);
  ctx.save();
  ctx.translate(snap.forkCollarWorld.x, snap.forkCollarWorld.y);
  ctx.rotate(fAngle);
  ctx.fillStyle = '#EF4444';
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.02;
  ctx.beginPath();
  ctx.roundRect(-0.04, -0.058, 0.08, 0.116, 0.02);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Main Motorcycle Frame, Engine, Exhaust & Bright Motocross Plastics (Chassis Local Space)
  ctx.save();
  ctx.translate(snap.chassisPos.x, snap.chassisPos.y);
  ctx.rotate(snap.chassisAngle);

  // Exhaust Pipe & Chrome Muffler
  ctx.fillStyle = '#94A3B8';
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.024;
  ctx.beginPath();
  ctx.roundRect(-0.63, 0.03, 0.42, 0.095, 0.03);
  ctx.fill();
  ctx.stroke();

  // Engine Crankcase & Cylinder Block
  ctx.fillStyle = '#475569';
  ctx.beginPath();
  ctx.roundRect(-0.19, -0.30, 0.40, 0.35, 0.05);
  ctx.fill();
  ctx.stroke();

  // Engine side cover circle
  ctx.fillStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.arc(0.01, -0.17, 0.10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Chrome tubular cradle
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.068;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-0.18, -0.34);
  ctx.lineTo(0.24, -0.34);
  ctx.lineTo(0.41, -0.14);
  ctx.lineTo(0.42, 0.28);
  ctx.stroke();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 0.034;
  ctx.stroke();

  // Vibrant Sky-Blue Motocross Bodywork (Rear Fender + Tank + Front Fender matching screenshot 3!)
  ctx.fillStyle = '#0EA5E9';
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.028;
  ctx.beginPath();
  ctx.moveTo(-0.70, 0.24); // rear fender tip
  ctx.quadraticCurveTo(-0.38, 0.28, -0.04, 0.16);
  ctx.lineTo(0.36, 0.38); // tank shroud
  ctx.lineTo(0.46, 0.24);
  ctx.lineTo(0.14, 0.05);
  ctx.lineTo(-0.14, 0.04);
  ctx.lineTo(-0.56, 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Front High Motocross Mudguard Fender
  ctx.beginPath();
  ctx.moveTo(0.44, 0.22);
  ctx.quadraticCurveTo(0.72, 0.27, 0.88, 0.12);
  ctx.quadraticCurveTo(0.68, 0.17, 0.42, 0.14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // White racing number plate & black saddle seat
  ctx.fillStyle = '#1E293B';
  ctx.beginPath();
  ctx.moveTo(-0.46, 0.21);
  ctx.quadraticCurveTo(-0.24, 0.27, -0.02, 0.18);
  ctx.lineTo(-0.10, 0.12);
  ctx.lineTo(-0.44, 0.16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Steering head & handlebars
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.052;
  ctx.beginPath();
  ctx.moveTo(0.40, 0.34);
  ctx.lineTo(0.35, 0.44);
  ctx.stroke();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 0.024;
  ctx.stroke();

  // Footpeg
  ctx.fillStyle = '#CBD5E1';
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.02;
  ctx.beginPath();
  ctx.roundRect(-0.16, -0.38, 0.12, 0.055, 0.015);
  ctx.fill();
  ctx.stroke();

  ctx.restore(); // End chassis local space

  // 7. Cartoon IK / Ragdoll Driver (Red Cap, Red Jersey, Denim Pants, Expressive Head!)
  const torsoBase = snap.hipWorld;
  const torsoTop = {
    x: snap.torsoPos.x - Math.sin(snap.torsoAngle) * 0.48,
    y: snap.torsoPos.y + Math.cos(snap.torsoAngle) * 0.48,
  };

  // Red jersey torso
  drawLimbCapsule(ctx, torsoBase, torsoTop, 0.105, '#DC2626', '#151B23');

  // Denim leg (IK or Ragdoll)
  const thighStart = snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.thigh.start : snap.hipWorld;
  const kneePos = snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.thigh.end : snap.legIK.midPoint;
  const shinStart = snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.shin.start : snap.legIK.midPoint;
  const footPos = snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.shin.end : snap.legIK.endPoint;

  drawLimbCapsule(ctx, shinStart, footPos, 0.062, '#2563EB', '#151B23');
  // Boot
  ctx.save();
  ctx.translate(footPos.x, footPos.y);
  ctx.rotate(snap.crashed ? (snap.ragdollLimbs?.shin.angle ?? 0) + Math.PI * 0.5 : snap.chassisAngle);
  ctx.fillStyle = '#1E293B';
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.024;
  ctx.beginPath();
  ctx.roundRect(-0.05, -0.04, 0.19, 0.09, 0.03);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  drawLimbCapsule(ctx, thighStart, kneePos, 0.078, '#2563EB', '#151B23');

  // Driver Arm (Red sleeve + forearm + gloved hand on bars)
  const armStart =
    snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.upperArm.start : snap.shoulderWorld;
  const elbowPos =
    snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.upperArm.end : snap.armIK.midPoint;
  const forearmStart =
    snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.forearm.start : snap.armIK.midPoint;
  const handPos =
    snap.crashed && snap.ragdollLimbs ? snap.ragdollLimbs.forearm.end : snap.armIK.endPoint;

  drawLimbCapsule(ctx, forearmStart, handPos, 0.048, '#F5CBA7', '#151B23');
  drawLimbCapsule(ctx, armStart, elbowPos, 0.056, '#EF4444', '#151B23');

  // Gloved hand gripping red bar grip
  ctx.beginPath();
  ctx.arc(handPos.x, handPos.y, 0.058, 0, Math.PI * 2);
  ctx.fillStyle = '#1E293B';
  ctx.fill();
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.02;
  ctx.stroke();

  // Expressive Cartoon Head & Iconic Red Baseball Cap (matching Hill Climb Racing screenshots!)
  ctx.save();
  ctx.translate(snap.headPos.x, snap.headPos.y);
  ctx.rotate(snap.headAngle);

  // Face
  ctx.beginPath();
  ctx.arc(0, 0, 0.145, 0, Math.PI * 2);
  ctx.fillStyle = '#F7C9A6';
  ctx.fill();
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.026;
  ctx.stroke();

  // Cartoon nose
  ctx.beginPath();
  ctx.arc(0.145, -0.015, 0.032, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.fillStyle = '#F7C9A6';
  ctx.fill();
  ctx.stroke();

  // Eye (turns into X when Driver Down!)
  if (snap.crashed) {
    ctx.strokeStyle = '#151B23';
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.moveTo(0.05, 0.04);
    ctx.lineTo(0.10, -0.01);
    ctx.moveTo(0.10, 0.04);
    ctx.lineTo(0.05, -0.01);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0.08, 0.025, 0.032, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#151B23';
    ctx.lineWidth = 0.014;
    ctx.stroke();
    ctx.fillStyle = '#151B23';
    ctx.beginPath();
    ctx.arc(0.092, 0.025, 0.015, 0, Math.PI * 2);
    ctx.fill();
  }

  // Red Baseball Cap dome & brim facing forward
  ctx.fillStyle = '#DC2626';
  ctx.strokeStyle = '#151B23';
  ctx.lineWidth = 0.026;
  ctx.beginPath();
  ctx.arc(-0.01, 0.03, 0.15, Math.PI * 0.06, Math.PI * 1.12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cap visor brim
  ctx.beginPath();
  ctx.moveTo(0.02, 0.095);
  ctx.lineTo(0.24, 0.08);
  ctx.lineTo(0.22, 0.045);
  ctx.lineTo(0.02, 0.045);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();

  // 8. Optional Dev Physics Inspector Overlays (only visible when toggled via Pause -> Dev Inspector)
  if (overlays.showJoints || highlightedJoint) {
    for (const j of snap.joints) {
      const isHighlighted = highlightedJoint === j.id;
      if (!overlays.showJoints && !isHighlighted) continue;
      const color = isHighlighted
        ? '#FACC15'
        : j.type === 'Prismatic'
          ? '#38BDF8'
          : j.type === 'DistanceSpring'
            ? '#34D399'
            : '#F59E0B';
      ctx.save();
      if (j.type === 'Prismatic' || j.type === 'DistanceSpring') {
        ctx.strokeStyle = color;
        ctx.lineWidth = isHighlighted ? 0.035 : 0.02;
        ctx.setLineDash([0.05, 0.035]);
        ctx.beginPath();
        ctx.moveTo(j.anchorA.x, j.anchorA.y);
        ctx.lineTo(j.anchorB.x, j.anchorB.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(j.anchorA.x, j.anchorA.y, isHighlighted ? 0.09 : 0.048, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = isHighlighted ? 0.03 : 0.02;
      ctx.stroke();
      ctx.restore();
    }
  }

  if (overlays.showForces) {
    drawForceArrow(ctx, snap.frontWheelPos, snap.frontSpringForceVec, '#10B981');
    drawForceArrow(ctx, snap.rearShockBottomWorld, snap.rearSpringForceVec, '#10B981');
  }

  if (overlays.showIk && !snap.crashed) {
    ctx.save();
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 0.022;
    ctx.setLineDash([0.035, 0.03]);
    ctx.beginPath();
    ctx.moveTo(snap.shoulderWorld.x, snap.shoulderWorld.y);
    ctx.lineTo(snap.armIK.midPoint.x, snap.armIK.midPoint.y);
    ctx.lineTo(snap.armIK.endPoint.x, snap.armIK.endPoint.y);
    ctx.stroke();

    ctx.strokeStyle = '#A855F7';
    ctx.beginPath();
    ctx.moveTo(snap.hipWorld.x, snap.hipWorld.y);
    ctx.lineTo(snap.legIK.midPoint.x, snap.legIK.midPoint.y);
    ctx.lineTo(snap.legIK.endPoint.x, snap.legIK.endPoint.y);
    ctx.stroke();
    ctx.restore();
  }

  if (overlays.showCom) {
    drawComMarker(ctx, snap.chassisComWorld, 0.07, '#94A3B8');
    drawComMarker(ctx, snap.combinedComWorld, 0.10, '#F59E0B');
  }

  ctx.restore(); // Exit world-space Y-up transform

  // 9. Floating World-Space Arcade Score Popups (drawn upright in screen space!)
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
    ctx.font = '800 22px "Barlow Condensed", sans-serif';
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

  // 10. Highlighted Joint Label (Dev Inspector only)
  if (highlightedJoint) {
    const marker = snap.joints.find((j) => j.id === highlightedJoint);
    if (marker) {
      const { sx, sy } = worldToScreen(marker.anchorA.x, marker.anchorA.y);
      const text = `${marker.label} (${marker.type})`;
      ctx.save();
      ctx.font = '600 12px "DM Sans", sans-serif';
      const boxW = ctx.measureText(text).width + 20;
      const boxH = 26;
      const bx = Math.min(width - boxW - 12, Math.max(12, sx - boxW * 0.5));
      const by = Math.max(12, sy - 44);
      ctx.fillStyle = 'rgba(11, 16, 24, 0.94)';
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FEF08A';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + 10, by + boxH * 0.5);
      ctx.restore();
    }
  }
}
