import type { RagdollLimbTransform, RenderSnapshot } from '../physics/motorcycleWorld';
import { STAGES, type StageId } from '../physics/stages';
import type { CollectibleItem, TerrainProp } from '../physics/terrain';
import type { Vec2Point } from '../physics/types';
import { formatPersianNumber } from '../utils/persian';
import {
  BIKE_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM,
  getSharedCustomMotoSprites,
  type CustomMotoSpriteBundle,
  type RagdollPartSprite,
  type SuspensionLinkCanvas,
} from '../assets/customSpriteLoader';
import type { DrawableAssetSource } from '../assets/assetManager';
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
    for (let i = 0; i < this.particles.length; i++) this.particles[i].active = false;
    for (let i = 0; i < this.popups.length; i++) this.popups[i].active = false;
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

// ============================================================================
// Offscreen Sky Backdrop & Seamless World-Space Soil Pattern Caches
// Eliminates per-frame gradient allocations and O(width*height) pebble loops
// during rapid vertical jumps and camera zoom transitions.
// ============================================================================

interface SkyBackdropCache {
  stageId: StageId;
  width: number;
  height: number;
  canvas: HTMLCanvasElement;
}

let skyBackdropCache: SkyBackdropCache | null = null;
const soilPatternCache = new Map<StageId, { pattern: CanvasPattern | null; tileMeters: number }>();
const coinTextCache = new Map<number, string>();

function getPersianCoinText(value: number): string {
  let cached = coinTextCache.get(value);
  if (!cached) {
    cached = formatPersianNumber(value);
    coinTextCache.set(value, cached);
  }
  return cached;
}

function getSkyBackdropCanvas(
  stageId: StageId,
  width: number,
  height: number
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (
    skyBackdropCache &&
    skyBackdropCache.stageId === stageId &&
    skyBackdropCache.width === w &&
    skyBackdropCache.height === h
  ) {
    return skyBackdropCache.canvas;
  }

  const stage = STAGES[stageId];
  const off = skyBackdropCache?.canvas ?? document.createElement('canvas');
  off.width = w;
  off.height = h;
  const octx = off.getContext('2d');
  if (!octx) return null;

  const skyGrad = octx.createLinearGradient(0, 0, 0, h);
  skyGrad.addColorStop(0, stage.skyTop);
  skyGrad.addColorStop(0.68, stage.skyBottom);
  skyGrad.addColorStop(
    1,
    stageId === 'countryside' ? '#ECFCCB' : stageId === 'desert' ? '#FDE68A' : '#1E293B'
  );
  octx.fillStyle = skyGrad;
  octx.fillRect(0, 0, w, h);

  if (!stage.isSpace) {
    const sunX = w * 0.82;
    const sunY = h * 0.19;
    const sunHalo = octx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 130);
    sunHalo.addColorStop(
      0,
      stageId === 'desert' ? 'rgba(255, 243, 196, 0.85)' : 'rgba(255, 252, 232, 0.72)'
    );
    sunHalo.addColorStop(1, 'rgba(255, 250, 220, 0)');
    octx.fillStyle = sunHalo;
    octx.beginPath();
    octx.arc(sunX, sunY, 130, 0, Math.PI * 2);
    octx.fill();
  }

  skyBackdropCache = { stageId, width: w, height: h, canvas: off };
  return off;
}

/**
 * Generates a seamless world-space soil pebble & fleck tile once per stageId.
 * Anchored in world meter coordinates via CanvasPattern transform so subsoil textures
 * remain 100% stationary while rendering in a single GPU fill regardless of jump height.
 */
function getStageSoilPattern(
  ctx: CanvasRenderingContext2D,
  stageId: StageId
): { pattern: CanvasPattern | null; tileMeters: number } {
  const cached = soilPatternCache.get(stageId);
  if (cached) return cached;

  const tileMeters = 5.55; // 3x3 pebble cells (1.85m each)
  if (typeof document === 'undefined') {
    return { pattern: null, tileMeters };
  }

  const stage = STAGES[stageId];
  const tilePx = 256;
  const scalePxPerM = tilePx / tileMeters;
  const off = document.createElement('canvas');
  off.width = tilePx;
  off.height = tilePx;
  const octx = off.getContext('2d');
  if (!octx) {
    return { pattern: null, tileMeters };
  }

  octx.fillStyle = stage.soilColor;
  octx.fillRect(0, 0, tilePx, tilePx);

  // Subtle organic earth pebbles tiled seamlessly across borders
  const cell = 1.85;
  octx.fillStyle = stage.soilPebbleColor;
  octx.beginPath();
  for (let ix = 0; ix < 3; ix++) {
    for (let iy = 0; iy < 3; iy++) {
      const gx = ix * cell;
      const gy = iy * cell;
      const hash = Math.sin((ix + 1) * 12.9898 + (iy + 1) * 78.233) * 43758.5453;
      const frac = hash - Math.floor(hash);
      const px = ((gx + (frac - 0.5) * 0.72 + tileMeters) % tileMeters) * scalePxPerM;
      const py =
        ((gy + (hash * 1.7 - Math.floor(hash * 1.7) - 0.5) * 0.72 + tileMeters) % tileMeters) *
        scalePxPerM;
      const rad = (0.22 + frac * 0.24) * scalePxPerM;
      // Wrap at tile boundaries for seamless repeat
      for (const ox of [-tilePx, 0, tilePx]) {
        for (const oy of [-tilePx, 0, tilePx]) {
          const cx = px + ox;
          const cy = py + oy;
          if (cx + rad < 0 || cx - rad > tilePx || cy + rad < 0 || cy - rad > tilePx) continue;
          octx.moveTo(cx + rad, cy);
          octx.arc(cx, cy, rad, 0, Math.PI * 2);
        }
      }
    }
  }
  octx.fill();

  // Secondary small mineral flecks
  octx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  octx.beginPath();
  for (let ix = 0; ix < 2; ix++) {
    for (let iy = 0; iy < 2; iy++) {
      const h = Math.sin((ix + 3) * 45.1 + (iy + 5) * 91.7) * 19381.4;
      const f = h - Math.floor(h);
      const px = ((ix * 2.775 + f * 1.8) % tileMeters) * scalePxPerM;
      const py = ((iy * 2.775 + ((f * 3.7) % 1) * 1.8) % tileMeters) * scalePxPerM;
      const rad = (0.09 + f * 0.09) * scalePxPerM;
      octx.moveTo(px + rad, py);
      octx.arc(px, py, rad, 0, Math.PI * 2);
    }
  }
  octx.fill();

  const pattern = ctx.createPattern(off, 'repeat');
  if (pattern && typeof DOMMatrix !== 'undefined') {
    const inv = tileMeters / tilePx;
    pattern.setTransform(new DOMMatrix().scale(inv, inv));
  }
  const entry = { pattern, tileMeters };
  soilPatternCache.set(stageId, entry);
  return entry;
}

// ============================================================================
// Fast O(log N) Terrain Lookup (replaces repeated O(N) scans & trig evaluations)
// ============================================================================

function findTerrainIndexAtOrBefore(terrain: Vec2Point[], x: number): number {
  let lo = 0;
  let hi = terrain.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (terrain[mid].x <= x) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function sampleTerrainArrayYAndSlope(
  terrain: Vec2Point[],
  x: number,
  out: { y: number; slope: number }
): void {
  const n = terrain.length;
  if (n < 2) {
    out.y = 0;
    out.slope = 0;
    return;
  }
  if (x <= terrain[0].x) {
    out.y = terrain[0].y;
    out.slope = Math.atan2(terrain[1].y - terrain[0].y, terrain[1].x - terrain[0].x);
    return;
  }
  if (x >= terrain[n - 1].x) {
    out.y = terrain[n - 1].y;
    out.slope = Math.atan2(
      terrain[n - 1].y - terrain[n - 2].y,
      terrain[n - 1].x - terrain[n - 2].x
    );
    return;
  }
  const idx = findTerrainIndexAtOrBefore(terrain, x);
  const p0 = terrain[idx];
  const p1 = terrain[Math.min(n - 1, idx + 1)];
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const t = dx > 1e-5 ? (x - p0.x) / dx : 0;
  out.y = p0.y + dy * t;
  out.slope = Math.atan2(dy, dx || 1);
}

const SCRATCH_SAMPLE = { y: 0, slope: 0 };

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

function drawWheelFallback(
  ctx: CanvasRenderingContext2D,
  pos: Vec2Point,
  angle: number,
  radius: number,
  isRear: boolean
): void {
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#242C38';
  ctx.fill();
  ctx.strokeStyle = '#11161E';
  ctx.lineWidth = 0.024;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.62, 0, Math.PI * 2);
  ctx.fillStyle = isRear ? '#EAB308' : '#E2E8F0';
  ctx.fill();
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

  // 1. Pre-rendered cached Sky Gradient + Sun Halo (1 GPU blit per frame)
  const skyCache = getSkyBackdropCanvas(stageId, width, height);
  if (skyCache) {
    ctx.drawImage(skyCache, 0, 0, width, height);
  } else {
    ctx.fillStyle = stage.skyTop;
    ctx.fillRect(0, 0, width, height);
  }

  if (stage.isSpace) {
    // Lightweight twinkling stars using fast fillRect (zero arc tessellation overhead)
    ctx.fillStyle = '#F1F5F9';
    for (let i = 0; i < 48; i++) {
      const sx =
        ((((i * 197.3 - camera.x * 5.5) % (width + 40)) + (width + 40)) % (width + 40)) - 20;
      const sy = (i * 89.7) % (height * 0.64);
      const sz = (i % 3) + 1.5;
      ctx.globalAlpha = 0.45 + 0.48 * Math.sin(timeSec * 2.2 + i);
      ctx.fillRect(sx, sy, sz, sz);
    }
    ctx.globalAlpha = 1;

    const ex = width * 0.78 - ((camera.x * 1.1) % (width * 1.4));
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
  } else {
    // Stylized multi-depth cartoon clouds batched into ONE path fill
    const cloudSpan = 340;
    const shift = camera.x * 7.5;
    const firstIdx = Math.floor((shift - 180) / cloudSpan);
    const count = Math.ceil(width / cloudSpan) + 3;
    ctx.fillStyle =
      stageId === 'desert' ? 'rgba(255, 247, 224, 0.72)' : 'rgba(255, 255, 255, 0.86)';
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const idx = firstIdx + i;
      const cx = idx * cloudSpan - shift;
      const cy = 58 + Math.abs(Math.sin(idx * 2.3)) * 86;
      const s = 0.78 + Math.abs(Math.cos(idx * 1.7)) * 0.46;
      const r1 = 24 * s;
      const r2 = 28 * s;
      const r3 = 23 * s;
      const r4 = 22 * s;
      ctx.moveTo(cx + r1, cy);
      ctx.arc(cx, cy, r1, 0, Math.PI * 2);
      ctx.moveTo(cx + 22 * s + r2, cy - 9 * s);
      ctx.arc(cx + 22 * s, cy - 9 * s, r2, 0, Math.PI * 2);
      ctx.moveTo(cx + 48 * s + r3, cy - 2 * s);
      ctx.arc(cx + 48 * s, cy - 2 * s, r3, 0, Math.PI * 2);
      ctx.moveTo(cx + 25 * s + r4, cy + 8 * s);
      ctx.arc(cx + 25 * s, cy + 8 * s, r4, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  // 2-4. Three Atmospheric Parallax Hill Bands (smooth clamped vertical parallax)
  const ridgeStep = 34;
  const camYClampedPeak = Math.max(-42, Math.min(54, camera.y * 1.4));
  const peakBaseY = height * 0.59 + camYClampedPeak;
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
}

function drawStageProp(
  ctx: CanvasRenderingContext2D,
  prop: TerrainProp,
  stageId: RenderSnapshot['stageId'],
  terrain: Vec2Point[]
): void {
  const s = prop.scale;
  sampleTerrainArrayYAndSlope(terrain, prop.x, SCRATCH_SAMPLE);
  const groundY = SCRATCH_SAMPLE.y;
  const slopeAngle = SCRATCH_SAMPLE.slope;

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
    ctx.fillText(getPersianCoinText(item.value), 0, 0.01);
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
  wheelCanvas: DrawableAssetSource,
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

  const linkMetersPerPx = metersPerPx / Math.max(0.05, link.scaleFactor);
  const nativeDx = link.pivotX - link.axleX;
  const nativeDyUp = -(link.pivotY - link.axleY);
  const nativeAngle = Math.atan2(nativeDyUp, nativeDx);
  const nativeLenWorld = link.lengthPx * linkMetersPerPx;
  const lengthScale =
    stretchToSpan && nativeLenWorld > 0.05
      ? Math.max(0.84, Math.min(1.16, worldDist / nativeLenWorld))
      : 1.0;

  ctx.save();
  ctx.translate(axleWorld.x, axleWorld.y);
  ctx.rotate(worldAngle - nativeAngle);
  ctx.scale(linkMetersPerPx * lengthScale, -linkMetersPerPx);
  ctx.drawImage(link.canvas, -link.axleX, -link.axleY);
  ctx.restore();
}

// ============================================================================
// Full Bilateral Articulated 2D Ragdoll Death Renderer
// Driven live by the 11 independent Planck.js bodies (pelvis, torso, head,
// left/right upperArm, forearm, thigh, shin) using Jamshid's 19 pre-baked
// transparent body-part WebP sprites. Zero static rotating plank!
// ============================================================================

const RAGDOLL_M_PER_PX = 0.00188;

function ragLocalToWorld(origin: Vec2Point, angleRad: number, lx: number, ly: number): Vec2Point {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return {
    x: origin.x + lx * c - ly * s,
    y: origin.y + lx * s + ly * c,
  };
}

function drawRagdollPart(
  ctx: CanvasRenderingContext2D,
  part: RagdollPartSprite | null | undefined,
  worldPos: Vec2Point,
  worldAngleRad: number,
  pivotX: number,
  pivotY: number,
  scaleX: number,
  scaleY: number
): void {
  if (!part) return;
  ctx.save();
  ctx.translate(worldPos.x, worldPos.y);
  ctx.rotate(worldAngleRad);
  ctx.scale(scaleX, -scaleY);
  ctx.drawImage(
    part.source,
    -part.nativeWidth * pivotX,
    -part.nativeHeight * pivotY,
    part.nativeWidth,
    part.nativeHeight
  );
  ctx.restore();
}

function drawRagdollLimb(
  ctx: CanvasRenderingContext2D,
  part: RagdollPartSprite | null | undefined,
  limb: RagdollLimbTransform,
  pivotX: number,
  pivotY: number,
  endPivotY: number,
  widthScaleMultiplier: number
): void {
  if (!part) return;
  const dx = limb.end.x - limb.start.x;
  const dy = limb.end.y - limb.start.y;
  const segLen = Math.max(0.05, Math.hypot(dx, dy));
  const segAngle = Math.atan2(dy, dx);
  const worldAngle = segAngle + Math.PI * 0.5;

  const spanPx = Math.max(40, part.nativeHeight * (endPivotY - pivotY));
  const scaleY = segLen / spanPx;
  const scaleX = RAGDOLL_M_PER_PX * widthScaleMultiplier;

  drawRagdollPart(ctx, part, limb.start, worldAngle, pivotX, pivotY, scaleX, scaleY);
}

function drawArticulatedJamshidRagdoll(
  ctx: CanvasRenderingContext2D,
  snap: RenderSnapshot,
  parts: Record<string, RagdollPartSprite | null>,
  timeSec: number
): void {
  const limbs = snap.ragdollLimbs;
  const hasSpriteParts =
    Boolean(parts.torso_jacket) &&
    Boolean(parts.head_base) &&
    Boolean(parts.pelvis) &&
    Boolean(parts.arm_right_upper) &&
    Boolean(parts.leg_right_thigh);

  if (!hasSpriteParts || !limbs) {
    // Graceful articulated procedural fallback (still true multi-limb ragdoll, never a static plank!)
    if (limbs) {
      drawLimbCapsule(ctx, limbs.thigh.start, limbs.thigh.end, 0.068, '#1E3A8A');
      drawLimbCapsule(ctx, limbs.shin.start, limbs.shin.end, 0.055, '#1D4ED8');
      drawLimbCapsule(ctx, limbs.upperArm.start, limbs.upperArm.end, 0.054, '#18181B');
      drawLimbCapsule(ctx, limbs.forearm.start, limbs.forearm.end, 0.045, '#27272A');
    }
    const neckFallback = ragLocalToWorld(snap.torsoPos, snap.torsoAngle, 0.02, 0.44);
    drawLimbCapsule(ctx, snap.pelvisPos, neckFallback, 0.11, '#18181B');
    ctx.beginPath();
    ctx.arc(snap.headPos.x, snap.headPos.y, 0.145, 0, Math.PI * 2);
    ctx.fillStyle = '#FDBA74';
    ctx.fill();
    ctx.strokeStyle = '#151B23';
    ctx.lineWidth = 0.025;
    ctx.stroke();
    return;
  }

  const leftArmUpper = limbs.leftUpperArm ?? limbs.upperArm;
  const leftArmForearm = limbs.leftForearm ?? limbs.forearm;
  const leftLegThigh = limbs.leftThigh ?? limbs.thigh;
  const leftLegShin = limbs.leftShin ?? limbs.shin;

  // PASS 1: Far-side (Left) pre-shaded limbs for clean 2.5D depth
  drawRagdollLimb(ctx, parts.arm_left_upper, leftArmUpper, 0.5, 0.16, 0.84, 0.84);
  drawRagdollPart(
    ctx,
    parts.hand_left,
    leftArmForearm.end,
    leftArmForearm.angle,
    0.22,
    0.5,
    RAGDOLL_M_PER_PX * 0.62,
    RAGDOLL_M_PER_PX * 0.62
  );
  drawRagdollLimb(ctx, parts.arm_left_forearm, leftArmForearm, 0.5, 0.15, 0.87, 0.82);

  drawRagdollLimb(ctx, parts.leg_left_thigh, leftLegThigh, 0.5, 0.16, 0.85, 0.84);
  drawRagdollPart(
    ctx,
    parts.shoe_left,
    leftLegShin.end,
    leftLegShin.angle + Math.PI * 0.5,
    0.34,
    0.26,
    RAGDOLL_M_PER_PX * 0.82,
    RAGDOLL_M_PER_PX * 0.82
  );
  drawRagdollLimb(ctx, parts.leg_left_shin, leftLegShin, 0.48, 0.14, 0.86, 0.84);

  // PASS 2: Core body (Pelvis -> Neck -> T-shirt -> Leather Jacket -> Head -> Face -> Mullet Hair)
  const pelvisPos = snap.pelvisPos;
  const pelvisAngle = snap.pelvisAngle;
  const torsoPos = snap.torsoPos;
  const torsoAngle = snap.torsoAngle;
  const neckPos = ragLocalToWorld(torsoPos, torsoAngle, 0.025, 0.40);
  const headPos = snap.headPos;
  const headAngle = snap.headAngle;

  drawRagdollPart(
    ctx,
    parts.pelvis,
    pelvisPos,
    pelvisAngle,
    0.5,
    0.36,
    RAGDOLL_M_PER_PX * 0.86,
    RAGDOLL_M_PER_PX * 0.82
  );
  drawRagdollPart(
    ctx,
    parts.neck,
    neckPos,
    torsoAngle + (headAngle - torsoAngle) * 0.45,
    0.5,
    0.8,
    RAGDOLL_M_PER_PX * 0.72,
    RAGDOLL_M_PER_PX * 0.72
  );

  const tshirtPos = ragLocalToWorld(torsoPos, torsoAngle, 0.044, -0.01);
  drawRagdollPart(
    ctx,
    parts.torso_tshirt,
    tshirtPos,
    torsoAngle,
    0.5,
    0.86,
    RAGDOLL_M_PER_PX * 0.56,
    RAGDOLL_M_PER_PX * 0.82
  );

  const jacketPos = ragLocalToWorld(torsoPos, torsoAngle, 0, -0.012);
  drawRagdollPart(
    ctx,
    parts.torso_jacket,
    jacketPos,
    torsoAngle,
    0.5,
    0.86,
    RAGDOLL_M_PER_PX * 0.84,
    RAGDOLL_M_PER_PX * 0.84
  );

  const headBasePos = ragLocalToWorld(headPos, headAngle, 0.006, -0.014);
  drawRagdollPart(
    ctx,
    parts.head_base,
    headBasePos,
    headAngle,
    0.44,
    0.86,
    RAGDOLL_M_PER_PX * 0.90,
    RAGDOLL_M_PER_PX * 0.90
  );

  const facePos = ragLocalToWorld(headPos, headAngle, 0.072, 0.158);
  drawRagdollPart(
    ctx,
    parts.face,
    facePos,
    headAngle,
    0.5,
    0.5,
    RAGDOLL_M_PER_PX * 0.68,
    RAGDOLL_M_PER_PX * 0.68
  );

  // Dynamic mullet hair flutter during fall, decaying smoothly as Jamshid settles
  const flutterAmp = snap.deathAnim.phase === 'Settling' || snap.deathAnim.phase === 'DeathComplete' ? 0.02 : 0.11;
  const hairFlutter = Math.sin(timeSec * 14) * flutterAmp;
  const hairPos = ragLocalToWorld(headPos, headAngle, 0.02, 0.198);
  drawRagdollPart(
    ctx,
    parts.hair,
    hairPos,
    headAngle + hairFlutter,
    0.56,
    0.48,
    RAGDOLL_M_PER_PX * 0.94,
    RAGDOLL_M_PER_PX * 0.94
  );

  // PASS 3: Near-side (Right) leg & arm in crisp foreground
  drawRagdollLimb(ctx, parts.leg_right_thigh, limbs.thigh, 0.5, 0.16, 0.85, 0.88);
  drawRagdollPart(
    ctx,
    parts.shoe_right,
    limbs.shin.end,
    limbs.shin.angle + Math.PI * 0.5,
    0.34,
    0.26,
    RAGDOLL_M_PER_PX * 0.86,
    RAGDOLL_M_PER_PX * 0.86
  );
  drawRagdollLimb(ctx, parts.leg_right_shin, limbs.shin, 0.48, 0.14, 0.86, 0.88);

  drawRagdollLimb(ctx, parts.arm_right_upper, limbs.upperArm, 0.5, 0.16, 0.84, 0.88);
  drawRagdollPart(
    ctx,
    parts.hand_right,
    limbs.forearm.end,
    limbs.forearm.angle,
    0.22,
    0.5,
    RAGDOLL_M_PER_PX * 0.64,
    RAGDOLL_M_PER_PX * 0.64
  );
  drawRagdollLimb(ctx, parts.arm_right_forearm, limbs.forearm, 0.5, 0.15, 0.87, 0.86);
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

const BIKE_WORLD_S = BIKE_BLUEPRINT_GEOM.metersPerPx;
const BIKE_ORIGIN_X =
  BIKE_BLUEPRINT_GEOM.axleMidLocalX -
  (BIKE_BLUEPRINT_GEOM.rearAxleX + BIKE_BLUEPRINT_GEOM.frontAxleX) * 0.5 * BIKE_WORLD_S;
const BIKE_ORIGIN_Y =
  -BIKE_BLUEPRINT_GEOM.axleRestLocalY -
  (BIKE_BLUEPRINT_GEOM.rearAxleY + BIKE_BLUEPRINT_GEOM.frontAxleY) * 0.5 * BIKE_WORLD_S;
const BIKE_DRAW_W = BIKE_BLUEPRINT_GEOM.nativeWidth * BIKE_WORLD_S;
const BIKE_DRAW_H = BIKE_BLUEPRINT_GEOM.nativeHeight * BIKE_WORLD_S;

const RIDER_WORLD_S = BIKE_WORLD_S * RIDER_BLUEPRINT_GEOM.relativeScale;
const RIDER_DRAW_X = -RIDER_BLUEPRINT_GEOM.hipPivotX * RIDER_WORLD_S;
const RIDER_DRAW_Y = -RIDER_BLUEPRINT_GEOM.hipPivotY * RIDER_WORLD_S;
const RIDER_DRAW_W = RIDER_BLUEPRINT_GEOM.nativeWidth * RIDER_WORLD_S;
const RIDER_DRAW_H = RIDER_BLUEPRINT_GEOM.nativeHeight * RIDER_WORLD_S;

/**
 * Renders the full-viewport cartoon arcade scene at locked 60 FPS with:
 * - Pre-cached sky backdrop + seamless world-space tiled subsoil pattern (zero vertical zoom stutter)
 * - O(log N) binary-searched terrain slice & single-path batched world-space grass tufts
 * - Pre-baked GPU ImageBitmap motorcycle & seated rider sprites
 * - Full 11-body bilateral articulated 2D ragdoll death animation (zero static lying plank)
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
  const stage = STAGES[snap.stageId] ?? STAGES.countryside;

  // Enforce high-quality subpixel sprite filtering every frame (prevents pixelation/shimmering)
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const anchorScreenX = width * (camera.anchorXFrac ?? 0.34) + camera.shakeX;
  const anchorScreenY = height * (camera.anchorYFrac ?? 0.56) + camera.shakeY;

  // 1. Cached Sky + Batched Clouds + 3-Layer Parallax Hills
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

  const terrain = snap.terrain;

  // 2. Grounded Roadside Props & 100m Persian Signposts (frustum-culled, O(log N) height)
  for (let i = 0; i < snap.props.length; i++) {
    const prop = snap.props[i];
    if (prop.x < viewLeft - 2 || prop.x > viewRight + 2) continue;
    drawStageProp(ctx, prop, snap.stageId, terrain);
  }

  // Personal Best Pennant Flag
  if (bestDistanceM >= 12 && bestDistanceM >= viewLeft - 2 && bestDistanceM <= viewRight + 2) {
    drawBestFlag(ctx, bestDistanceM, bestGroundY);
  }

  // 3. Layered Cartoon Terrain with Single-Fill Tiled World-Space Subsoil + Batched Grass Tufts
  if (terrain.length > 1) {
    const startIdx = Math.max(0, findTerrainIndexAtOrBefore(terrain, viewLeft) - 1);
    const endIdx = Math.min(terrain.length - 1, findTerrainIndexAtOrBefore(terrain, viewRight) + 2);

    if (endIdx > startIdx) {
      // Underground earth polygon filled ONCE with world-space tiled subsoil pebble pattern
      ctx.beginPath();
      ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y);
      for (let i = startIdx + 1; i <= endIdx; i++) {
        ctx.lineTo(terrain[i].x, terrain[i].y);
      }
      ctx.lineTo(terrain[endIdx].x, bottomY);
      ctx.lineTo(terrain[startIdx].x, bottomY);
      ctx.closePath();

      const soilPat = getStageSoilPattern(ctx, snap.stageId);
      ctx.fillStyle = soilPat.pattern ?? stage.soilColor;
      ctx.fill();

      // Subtle subsurface shadow band & ambient occlusion directly beneath top crust (no ctx.clip needed!)
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      ctx.beginPath();
      ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y - 0.55);
      for (let i = startIdx + 1; i <= endIdx; i++) {
        ctx.lineTo(terrain[i].x, terrain[i].y - 0.55);
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.11)';
      ctx.lineWidth = 0.50;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y - 0.22);
      for (let i = startIdx + 1; i <= endIdx; i++) {
        ctx.lineTo(terrain[i].x, terrain[i].y - 0.22);
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.lineWidth = 0.24;
      ctx.stroke();

      // Thick organic surface crust (dark outline -> main grass/sand/regolith -> bright top curb)
      ctx.beginPath();
      ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y - 0.05);
      for (let i = startIdx + 1; i <= endIdx; i++) {
        ctx.lineTo(terrain[i].x, terrain[i].y - 0.05);
      }
      ctx.strokeStyle = stage.surfaceOutline;
      ctx.lineWidth = 0.30;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y - 0.02);
      for (let i = startIdx + 1; i <= endIdx; i++) {
        ctx.lineTo(terrain[i].x, terrain[i].y - 0.02);
      }
      ctx.strokeStyle = stage.surfaceColor;
      ctx.lineWidth = 0.21;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y + 0.035);
      for (let i = startIdx + 1; i <= endIdx; i++) {
        ctx.lineTo(terrain[i].x, terrain[i].y + 0.035);
      }
      ctx.strokeStyle = stage.surfaceHighlight;
      ctx.lineWidth = 0.065;
      ctx.stroke();

      // Strictly World-Space Anchored Grass Tufts / Pebbles batched into ONE path (zero allocations!)
      const spacingM = 2.25;
      const kStart = Math.floor(viewLeft / spacingM) - 1;
      const kEnd = Math.ceil(viewRight / spacingM) + 1;
      const isCountryside = snap.stageId === 'countryside';

      ctx.fillStyle = isCountryside
        ? stage.surfaceColor
        : snap.stageId === 'desert'
          ? '#B47B3D'
          : '#64748B';
      ctx.strokeStyle = stage.surfaceOutline;
      ctx.lineWidth = isCountryside ? 0.022 : 0.02;
      ctx.beginPath();

      for (let k = kStart; k <= kEnd; k++) {
        const h1 = Math.sin(k * 127.1 + 311.7) * 43758.5453123;
        const f1 = h1 - Math.floor(h1);
        const worldX = k * spacingM + (f1 - 0.5) * spacingM * 0.55;
        if (worldX < viewLeft - 0.5 || worldX > viewRight + 0.5) continue;

        const h2 = Math.sin(k * 269.5 + 183.3) * 43758.5453123;
        const sc = 0.78 + (h2 - Math.floor(h2)) * 0.52;

        sampleTerrainArrayYAndSlope(terrain, worldX, SCRATCH_SAMPLE);
        const gy = SCRATCH_SAMPLE.y + 0.02;
        const rot = SCRATCH_SAMPLE.slope * 0.72;
        const cs = Math.cos(rot);
        const sn = Math.sin(rot);

        if (isCountryside) {
          const variant = Math.abs(k) % 3;
          const pt = (lx: number, ly: number, move: boolean) => {
            const wx = worldX + lx * cs - ly * sn;
            const wy = gy + lx * sn + ly * cs;
            if (move) ctx.moveTo(wx, wy);
            else ctx.lineTo(wx, wy);
          };
          if (variant === 0) {
            pt(-0.15 * sc, -0.02, true);
            pt(-0.08 * sc, 0.20 * sc, false);
            pt(-0.01 * sc, 0.08 * sc, false);
            pt(0.06 * sc, 0.24 * sc, false);
            pt(0.15 * sc, -0.02, false);
          } else if (variant === 1) {
            pt(-0.18 * sc, -0.02, true);
            pt(-0.12 * sc, 0.16 * sc, false);
            pt(-0.04 * sc, 0.07 * sc, false);
            pt(0.02 * sc, 0.25 * sc, false);
            pt(0.08 * sc, 0.08 * sc, false);
            pt(0.15 * sc, 0.18 * sc, false);
            pt(0.18 * sc, -0.02, false);
          } else {
            pt(-0.13 * sc, -0.02, true);
            pt(-0.04 * sc, 0.22 * sc, false);
            pt(0.03 * sc, 0.10 * sc, false);
            pt(0.11 * sc, 0.19 * sc, false);
            pt(0.14 * sc, -0.02, false);
          }
          ctx.closePath();
        } else {
          ctx.moveTo(worldX + 0.11 * sc, gy + 0.01);
          ctx.ellipse(worldX, gy + 0.01, 0.11 * sc, 0.055 * sc, rot, 0, Math.PI);
          ctx.closePath();
        }
      }
      ctx.fill();
      ctx.stroke();
    }
  }

  // 4. Collectibles (Coins & Red Fuel Canisters, frustum-culled)
  for (let i = 0; i < snap.collectibles.length; i++) {
    const item = snap.collectibles[i];
    if (item.collected) continue;
    if (item.x < viewLeft - 1 || item.x > viewRight + 1) continue;
    drawCollectible(ctx, item, timeSec);
  }

  // 5. Pooled Exhaust & Dust Particles (zero per-particle save/restore!)
  for (let i = 0; i < fx.particles.length; i++) {
    const p = fx.particles[i];
    if (!p.active) continue;
    if (p.x < viewLeft - 1 || p.x > viewRight + 1) continue;
    const alpha = Math.max(0, 1 - p.age / p.maxAge);
    ctx.globalAlpha = alpha * (p.kind === 'exhaust' ? 0.55 : 0.85);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 6 & 7. Motorcycle + Rider Rendering
  const useCustomSprites =
    sprites.ready &&
    sprites.bikeChassisCanvas !== null &&
    sprites.wheelCanvas !== null &&
    sprites.riderCanvas !== null &&
    sprites.rearSwingarm !== null &&
    sprites.frontForkLeg !== null;

  if (useCustomSprites) {
    // 6A. Spinning Pre-Baked Native-Artwork Rear & Front Wheels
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

    // 6B. Articulated Rear Monoshock Coil Spring + Front Telescopic Fork + Rear Swingarm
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
      BIKE_WORLD_S,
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
      BIKE_WORLD_S,
      true
    );

    // 6C. Pre-Baked GPU-Ready Motorcycle Chassis
    ctx.save();
    ctx.translate(snap.chassisPos.x, snap.chassisPos.y);
    ctx.rotate(snap.chassisAngle);
    ctx.scale(1, -1);
    ctx.drawImage(
      sprites.bikeChassisCanvas!,
      BIKE_ORIGIN_X,
      BIKE_ORIGIN_Y,
      BIKE_DRAW_W,
      BIKE_DRAW_H
    );

    // 7A. Mounted Rider (Jamshid) — Firmly Planted on Seat Pivot with Natural Backward Lean
    if (!snap.crashed) {
      ctx.save();
      ctx.translate(CALIBRATED_RIDER_HIP.hipLocalX, -CALIBRATED_RIDER_HIP.hipLocalY);
      ctx.rotate(RIDER_BLUEPRINT_GEOM.restPitchRad + snap.riderVisualLeanRad);
      ctx.drawImage(
        sprites.riderCanvas!,
        RIDER_DRAW_X,
        RIDER_DRAW_Y,
        RIDER_DRAW_W,
        RIDER_DRAW_H
      );
      ctx.restore();
    }
    ctx.restore(); // End chassis local space

    // 7B. Full Bilateral Articulated 2D Ragdoll Death Animation (11 independent Planck bodies)
    if (snap.crashed) {
      drawArticulatedJamshidRagdoll(ctx, snap, sprites.ragdollParts, timeSec);
    }
  } else {
    // Lightweight fallback only if Readiness Gate was bypassed in headless unit tests
    drawWheelFallback(ctx, snap.rearWheelPos, snap.rearWheelAngle, 0.36, true);
    drawWheelFallback(ctx, snap.frontWheelPos, snap.frontWheelAngle, 0.36, false);
    drawLimbCapsule(ctx, snap.swingarmPivotWorld, snap.rearWheelPos, 0.048, '#CBD5E1');
    drawLimbCapsule(ctx, snap.forkCollarWorld, snap.frontWheelPos, 0.048, '#334155');
    if (snap.crashed) {
      drawArticulatedJamshidRagdoll(ctx, snap, sprites.ragdollParts, timeSec);
    }
  }

  ctx.restore(); // Exit world-space Y-up transform

  // 8. Floating World-Space Persian Arcade Score Popups (drawn upright in screen space)
  let hasActivePopup = false;
  for (let i = 0; i < fx.popups.length; i++) {
    if (fx.popups[i].active) {
      hasActivePopup = true;
      break;
    }
  }
  if (hasActivePopup) {
    ctx.font = '800 22px "Vazirmatn", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#11161E';
    ctx.lineJoin = 'round';

    for (let i = 0; i < fx.popups.length; i++) {
      const pop = fx.popups[i];
      if (!pop.active) continue;
      const sx = anchorScreenX + (pop.x - camera.x) * camera.zoom;
      const sy = anchorScreenY - (pop.y - camera.y) * camera.zoom;
      const t = pop.age / pop.maxAge;
      const alpha = t < 0.7 ? 1 : Math.max(0, 1 - (t - 0.7) / 0.3);
      const popScale = t < 0.14 ? 0.75 + (t / 0.14) * 0.35 : 1.0;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(sx, sy);
      ctx.scale(popScale * pop.scale, popScale * pop.scale);
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }
  }
}
