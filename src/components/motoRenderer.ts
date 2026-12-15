import type { RagdollLimbTransform, RenderSnapshot } from '../physics/motorcycleWorld';
import { STAGES, type StageId } from '../physics/stages';
import type { CollectibleItem, TerrainProp } from '../physics/terrain';
import type { Vec2Point } from '../physics/types';
import { formatPersianNumber } from '../utils/persian';
import {
  BIKE_BLUEPRINT_GEOM,
  BIKE2_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM,
  RIDER2_BLUEPRINT_GEOM,
  getSharedCustomMotoSprites,
  type CustomMotoSpriteBundle,
  type RagdollPartSprite,
  type SuspensionLinkCanvas,
} from '../assets/customSpriteLoader';
import type { DrawableAssetSource, PlayableBikeId } from '../assets/assetManager';
import {
  bikePixelToChassisLocal,
  computeCalibratedRiderHipLocal,
  type BikeBlueprintGeometry,
  type RiderBlueprintGeometry,
} from '../assets/customSpriteProcessor';
import { BIKE_CATALOG } from '../physics/bikes';
import { ROAD_DASH_PERIOD_M, traceWorldSpaceRoadDashes } from '../physics/riderMotion';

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
  if (stageId === 'tehran') {
    skyGrad.addColorStop(0, '#3C365E');
    skyGrad.addColorStop(0.36, '#7E5778');
    skyGrad.addColorStop(0.68, '#E0885B');
    skyGrad.addColorStop(1, '#F8C67D');
  } else if (stageId === 'forest') {
    skyGrad.addColorStop(0, '#4F7E66');
    skyGrad.addColorStop(0.54, '#9FC2A8');
    skyGrad.addColorStop(1, '#DAE9D4');
  } else if (stageId === 'desert') {
    skyGrad.addColorStop(0, '#EB9643');
    skyGrad.addColorStop(0.58, '#F8CE7D');
    skyGrad.addColorStop(1, '#FEE9BA');
  } else if (stageId === 'countryside') {
    skyGrad.addColorStop(0, '#36A3E4');
    skyGrad.addColorStop(0.62, '#B6E6FC');
    skyGrad.addColorStop(1, '#E8F7EE');
  } else {
    skyGrad.addColorStop(0, stage.skyTop);
    skyGrad.addColorStop(0.68, stage.skyBottom);
    skyGrad.addColorStop(1, '#1E293B');
  }
  octx.fillStyle = skyGrad;
  octx.fillRect(0, 0, w, h);

  if (!stage.isSpace) {
    if (stageId === 'desert') {
      const sunX = w * 0.72;
      const sunY = h * 0.27;
      const sunHalo = octx.createRadialGradient(sunX, sunY, 18, sunX, sunY, 175);
      sunHalo.addColorStop(0, 'rgba(255, 252, 224, 0.96)');
      sunHalo.addColorStop(0.28, 'rgba(255, 240, 185, 0.72)');
      sunHalo.addColorStop(1, 'rgba(255, 224, 140, 0)');
      octx.fillStyle = sunHalo;
      octx.beginPath();
      octx.arc(sunX, sunY, 175, 0, Math.PI * 2);
      octx.fill();

      octx.fillStyle = '#FFF9DF';
      octx.beginPath();
      octx.arc(sunX, sunY, 44, 0, Math.PI * 2);
      octx.fill();
    } else if (stageId === 'tehran') {
      const sunX = w * 0.44;
      const sunY = h * 0.50;
      const duskGlow = octx.createRadialGradient(sunX, sunY, 16, sunX, sunY, 220);
      duskGlow.addColorStop(0, 'rgba(255, 232, 165, 0.85)');
      duskGlow.addColorStop(0.45, 'rgba(246, 152, 92, 0.36)');
      duskGlow.addColorStop(1, 'rgba(246, 152, 92, 0)');
      octx.fillStyle = duskGlow;
      octx.beginPath();
      octx.arc(sunX, sunY, 220, 0, Math.PI * 2);
      octx.fill();
    } else if (stageId === 'forest') {
      // Soft woodland sunbeams filtering through misty northern canopy
      octx.save();
      octx.fillStyle = 'rgba(255, 252, 232, 0.13)';
      for (let i = 0; i < 4; i++) {
        const bx = w * (0.18 + i * 0.22);
        octx.beginPath();
        octx.moveTo(bx, 0);
        octx.lineTo(bx + 76, 0);
        octx.lineTo(bx - 64, h);
        octx.lineTo(bx - 135, h);
        octx.closePath();
        octx.fill();
      }
      octx.restore();
    } else {
      const sunX = w * 0.82;
      const sunY = h * 0.19;
      const sunHalo = octx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 130);
      sunHalo.addColorStop(0, 'rgba(255, 252, 232, 0.78)');
      sunHalo.addColorStop(1, 'rgba(255, 250, 220, 0)');
      octx.fillStyle = sunHalo;
      octx.beginPath();
      octx.arc(sunX, sunY, 130, 0, Math.PI * 2);
      octx.fill();
    }
  }

  skyBackdropCache = { stageId, width: w, height: h, canvas: off };
  return off;
}

/**
 * Generates a seamless world-space soil pebble & strata tile once per stageId.
 */
function getStageSoilPattern(
  ctx: CanvasRenderingContext2D,
  stageId: StageId
): { pattern: CanvasPattern | null; tileMeters: number } {
  const cached = soilPatternCache.get(stageId);
  if (cached) return cached;

  const tileMeters = 5.55; // 3x3 cells (1.85m each)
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

  // Subtle horizontal sedimentary / rocky strata lines + surface aggregate grains
  if (stageId === 'desert') {
    octx.fillStyle = 'rgba(235, 178, 92, 0.22)';
    octx.fillRect(0, 38, tilePx, 26);
    octx.fillRect(0, 148, tilePx, 32);
    octx.fillStyle = 'rgba(110, 62, 22, 0.16)';
    octx.fillRect(0, 96, tilePx, 14);
  } else if (stageId === 'countryside') {
    octx.fillStyle = 'rgba(130, 122, 114, 0.26)';
    octx.fillRect(0, 28, tilePx, 32);
    octx.fillRect(0, 134, tilePx, 28);
    octx.fillStyle = 'rgba(72, 56, 42, 0.22)';
    octx.fillRect(0, 88, tilePx, 16);
  } else if (stageId === 'tehran') {
    // Subsurface concrete utility bands, aggregate bed & pipe silhouette
    octx.fillStyle = 'rgba(28, 26, 28, 0.28)';
    octx.fillRect(0, 74, tilePx, 22);
    octx.fillStyle = 'rgba(148, 163, 184, 0.26)';
    octx.fillRect(0, 178, tilePx, 14);
    octx.fillStyle = 'rgba(84, 92, 102, 0.20)';
    octx.fillRect(0, 22, tilePx, 18);
  } else if (stageId === 'forest') {
    octx.fillStyle = 'rgba(48, 36, 24, 0.26)';
    octx.fillRect(0, 44, tilePx, 24);
    octx.fillRect(0, 162, tilePx, 28);
  }

  // Seamless organic earth rocks / pebbles across tile boundaries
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
      const rad = (0.24 + frac * 0.26) * scalePxPerM;
      for (const ox of [-tilePx, 0, tilePx]) {
        for (const oy of [-tilePx, 0, tilePx]) {
          const cx = px + ox;
          const cy = py + oy;
          if (cx + rad < 0 || cx - rad > tilePx || cy + rad < 0 || cy - rad > tilePx) continue;
          octx.moveTo(cx + rad, cy);
          octx.ellipse(cx, cy, rad * 1.18, rad * 0.78, (frac - 0.5) * 0.4, 0, Math.PI * 2);
        }
      }
    }
  }
  octx.fill();

  // Secondary mineral highlights / roots
  octx.fillStyle = stageId === 'forest' ? 'rgba(145, 108, 72, 0.14)' : 'rgba(255, 255, 255, 0.06)';
  octx.beginPath();
  for (let ix = 0; ix < 2; ix++) {
    for (let iy = 0; iy < 2; iy++) {
      const h = Math.sin((ix + 3) * 45.1 + (iy + 5) * 91.7) * 19381.4;
      const f = h - Math.floor(h);
      const px = ((ix * 2.775 + f * 1.8) % tileMeters) * scalePxPerM;
      const py = ((iy * 2.775 + ((f * 3.7) % 1) * 1.8) % tileMeters) * scalePxPerM;
      const rad = (0.10 + f * 0.10) * scalePxPerM;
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

function strokeTerrainRibbon(
  ctx: CanvasRenderingContext2D,
  terrain: Vec2Point[],
  startIdx: number,
  endIdx: number,
  yOffset: number,
  strokeStyle: string,
  lineWidth: number
): void {
  ctx.beginPath();
  ctx.moveTo(terrain[startIdx].x, terrain[startIdx].y + yOffset);
  for (let i = startIdx + 1; i <= endIdx; i++) {
    ctx.lineTo(terrain[i].x, terrain[i].y + yOffset);
  }
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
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
  } else if (stageId !== 'forest') {
    // Stylized multi-depth clouds batched into ONE path fill
    const cloudSpan = 340;
    const shift = camera.x * 7.5;
    const firstIdx = Math.floor((shift - 180) / cloudSpan);
    const count = Math.ceil(width / cloudSpan) + 3;
    ctx.fillStyle =
      stageId === 'desert'
        ? 'rgba(255, 245, 214, 0.56)'
        : stageId === 'tehran'
          ? 'rgba(235, 166, 146, 0.34)'
          : 'rgba(255, 255, 255, 0.86)';
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const idx = firstIdx + i;
      const cx = idx * cloudSpan - shift;
      const cy = 54 + Math.abs(Math.sin(idx * 2.3)) * 78;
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

  const ridgeStep = 34;
  const camYClampedPeak = Math.max(-42, Math.min(54, camera.y * 1.4));
  const peakBaseY = height * 0.58 + camYClampedPeak;
  const farBaseY = height * 0.67 + Math.max(-58, Math.min(68, camera.y * 2.5));
  const midBaseY = height * 0.77 + Math.max(-72, Math.min(82, camera.y * 4.8));

  // STAGE-SPECIFIC ICONIC IRANIAN HORIZONS
  if (stageId === 'countryside') {
    // 1. Snow-capped Alborz Mountain Peaks
    const peakSpan = 260;
    const pShift = camera.x * 8.5;
    const pStart = Math.floor((pShift - 180) / peakSpan);
    const pCount = Math.ceil(width / peakSpan) + 3;
    ctx.fillStyle = '#73A6B8';
    ctx.beginPath();
    ctx.moveTo(-40, height);
    for (let i = 0; i < pCount; i++) {
      const idx = pStart + i;
      const mx = idx * peakSpan - pShift;
      const mh = 115 + Math.abs(Math.sin(idx * 1.9 + 0.4)) * 78;
      ctx.lineTo(mx - peakSpan * 0.52, peakBaseY + 28);
      ctx.lineTo(mx, peakBaseY - mh);
      ctx.lineTo(mx + peakSpan * 0.52, peakBaseY + 28);
    }
    ctx.lineTo(width + 40, height);
    ctx.closePath();
    ctx.fill();

    // Crisp Alborz Snow Caps
    ctx.fillStyle = 'rgba(248, 252, 255, 0.88)';
    ctx.beginPath();
    for (let i = 0; i < pCount; i++) {
      const idx = pStart + i;
      const mx = idx * peakSpan - pShift;
      const mh = 115 + Math.abs(Math.sin(idx * 1.9 + 0.4)) * 78;
      const topY = peakBaseY - mh;
      const snowH = mh * 0.36;
      ctx.moveTo(mx, topY);
      ctx.lineTo(mx - snowH * 0.72, topY + snowH);
      ctx.lineTo(mx - snowH * 0.22, topY + snowH * 0.82);
      ctx.lineTo(mx, topY + snowH * 1.05);
      ctx.lineTo(mx + snowH * 0.28, topY + snowH * 0.84);
      ctx.lineTo(mx + snowH * 0.74, topY + snowH);
      ctx.closePath();
    }
    ctx.fill();
  } else if (stageId === 'desert') {
    // Iconic Lut Kaluts (flat-topped eroded desert monoliths)
    const kalutSpan = 310;
    const kShift = camera.x * 11;
    const kStart = Math.floor((kShift - 200) / kalutSpan);
    const kCount = Math.ceil(width / kalutSpan) + 3;
    ctx.fillStyle = '#C97F46';
    ctx.beginPath();
    ctx.moveTo(-40, height);
    for (let i = 0; i < kCount; i++) {
      const idx = kStart + i;
      const kx = idx * kalutSpan - kShift;
      const kw = 64 + Math.abs(Math.sin(idx * 2.1)) * 52;
      const kh = 84 + Math.abs(Math.cos(idx * 1.3)) * 56;
      ctx.lineTo(kx - kw * 0.88, peakBaseY + 34);
      ctx.lineTo(kx - kw * 0.48, peakBaseY - kh);
      ctx.lineTo(kx + kw * 0.45, peakBaseY - kh * 0.96);
      ctx.lineTo(kx + kw * 0.86, peakBaseY + 34);
    }
    ctx.lineTo(width + 40, height);
    ctx.closePath();
    ctx.fill();

    // Distant mud-brick Caravanserai fortress silhouette
    const carSpan = 920;
    const cShift = camera.x * 17;
    const cStart = Math.floor((cShift - 260) / carSpan);
    const cCount = Math.ceil(width / carSpan) + 2;
    ctx.fillStyle = '#B8723B';
    for (let i = 0; i < cCount; i++) {
      const cx = (cStart + i) * carSpan - cShift + 260;
      const cy = farBaseY - 12;
      ctx.fillRect(cx - 56, cy - 30, 112, 42);
      ctx.fillRect(cx - 24, cy - 52, 48, 64);
      ctx.fillRect(cx - 64, cy - 38, 16, 50);
      ctx.fillRect(cx + 48, cy - 38, 16, 50);
      // Arched iwan gate
      ctx.fillStyle = '#7A4620';
      ctx.beginPath();
      ctx.arc(cx, cy - 16, 12, Math.PI, 0);
      ctx.lineTo(cx + 12, cy + 8);
      ctx.lineTo(cx - 12, cy + 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#B8723B';
    }
  } else if (stageId === 'tehran') {
    // 1. Snow-capped Alborz wall behind Tehran dusk skyline
    const peakSpan = 280;
    const pShift = camera.x * 7;
    const pStart = Math.floor((pShift - 180) / peakSpan);
    const pCount = Math.ceil(width / peakSpan) + 3;
    ctx.fillStyle = 'rgba(138, 102, 134, 0.72)';
    ctx.beginPath();
    ctx.moveTo(-40, height);
    for (let i = 0; i < pCount; i++) {
      const idx = pStart + i;
      const mx = idx * peakSpan - pShift;
      const mh = 95 + Math.abs(Math.sin(idx * 1.7 + 0.5)) * 70;
      ctx.lineTo(mx - peakSpan * 0.55, peakBaseY + 26);
      ctx.lineTo(mx, peakBaseY - mh);
      ctx.lineTo(mx + peakSpan * 0.55, peakBaseY + 26);
    }
    ctx.lineTo(width + 40, height);
    ctx.closePath();
    ctx.fill();

    // Warm sunset-lit Alborz snow caps
    ctx.fillStyle = 'rgba(255, 232, 214, 0.78)';
    ctx.beginPath();
    for (let i = 0; i < pCount; i++) {
      const idx = pStart + i;
      const mx = idx * peakSpan - pShift;
      const mh = 95 + Math.abs(Math.sin(idx * 1.7 + 0.5)) * 70;
      const topY = peakBaseY - mh;
      const snowH = mh * 0.34;
      ctx.moveTo(mx, topY);
      ctx.lineTo(mx - snowH * 0.7, topY + snowH);
      ctx.lineTo(mx, topY + snowH * 0.85);
      ctx.lineTo(mx + snowH * 0.7, topY + snowH);
      ctx.closePath();
    }
    ctx.fill();

    // 2. Iconic Tehran Landmarks: Milad Tower + Azadi Tower + City Skyline
    const citySpan = 760;
    const tShift = camera.x * 13;
    const tStart = Math.floor((tShift - 240) / citySpan);
    const tCount = Math.ceil(width / citySpan) + 2;
    const baseCityY = farBaseY + 26;

    for (let i = 0; i < tCount; i++) {
      const ox = (tStart + i) * citySpan - tShift;

      // Milad Tower (برج میلاد)
      const miladX = ox + 150;
      ctx.fillStyle = '#6E536E';
      ctx.beginPath();
      ctx.moveTo(miladX - 9, baseCityY);
      ctx.lineTo(miladX - 5, baseCityY - 148);
      ctx.lineTo(miladX + 5, baseCityY - 148);
      ctx.lineTo(miladX + 9, baseCityY);
      ctx.closePath();
      ctx.fill();
      // Milad pod & spire
      ctx.beginPath();
      ctx.moveTo(miladX - 18, baseCityY - 148);
      ctx.lineTo(miladX - 24, baseCityY - 164);
      ctx.lineTo(miladX - 12, baseCityY - 176);
      ctx.lineTo(miladX + 12, baseCityY - 176);
      ctx.lineTo(miladX + 24, baseCityY - 164);
      ctx.lineTo(miladX + 18, baseCityY - 148);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(miladX - 1.8, baseCityY - 228, 3.6, 54);
      ctx.fillStyle = '#FCD34D';
      ctx.fillRect(miladX - 16, baseCityY - 163, 32, 3);

      // Azadi Tower (برج آزادی)
      const azadiX = ox + 390;
      ctx.fillStyle = '#84657C';
      ctx.beginPath();
      ctx.moveTo(azadiX - 38, baseCityY);
      ctx.lineTo(azadiX - 18, baseCityY - 82);
      ctx.lineTo(azadiX + 18, baseCityY - 82);
      ctx.lineTo(azadiX + 38, baseCityY);
      ctx.lineTo(azadiX + 22, baseCityY);
      ctx.quadraticCurveTo(azadiX, baseCityY - 62, azadiX - 22, baseCityY);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#F7C986';
      ctx.fillRect(azadiX - 16, baseCityY - 82, 32, 4);

      // Tehran skyline towers with warm dusk windows
      const buildings = [
        [30, 56, 78],
        [94, 42, 62],
        [220, 48, 86],
        [278, 52, 68],
        [470, 54, 92],
        [536, 46, 72],
        [596, 62, 108],
        [670, 54, 66],
      ];
      for (let b = 0; b < buildings.length; b++) {
        const [bx, bw, bh] = buildings[b];
        ctx.fillStyle = b % 2 === 0 ? '#5D4864' : '#4E3D58';
        ctx.fillRect(ox + bx, baseCityY - bh, bw, bh + 45);
        ctx.fillStyle = 'rgba(253, 211, 106, 0.45)';
        for (let wy = baseCityY - bh + 10; wy < baseCityY - 12; wy += 14) {
          for (let wx = ox + bx + 8; wx < ox + bx + bw - 10; wx += 12) {
            if ((wx + wy + b) % 3 !== 0) {
              ctx.fillRect(wx, wy, 5, 6);
            }
          }
        }
      }
    }

    // Sweeping concrete Tehran highway flyover viaduct
    const flyY = midBaseY - 18;
    ctx.fillStyle = '#42364C';
    ctx.fillRect(0, flyY, width, 16);
    ctx.fillStyle = '#6B5873';
    ctx.fillRect(0, flyY, width, 4);
    const pierSpan = 160;
    const pierShift = camera.x * 24;
    const pierStart = Math.floor((pierShift - 80) / pierSpan);
    const pierCount = Math.ceil(width / pierSpan) + 2;
    ctx.fillStyle = '#382D42';
    for (let i = 0; i < pierCount; i++) {
      const px = (pierStart + i) * pierSpan - pierShift;
      ctx.fillRect(px, flyY + 14, 18, height - flyY);
    }
  } else if (stageId === 'forest') {
    // Misty Hyrcanian Forest Layers & Tall Distant Pine Trunks
    const treeSpan = 96;
    const fShift = camera.x * 18;
    const fStart = Math.floor((fShift - 120) / treeSpan);
    const fCount = Math.ceil(width / treeSpan) + 3;
    ctx.fillStyle = 'rgba(62, 102, 76, 0.52)';
    for (let i = 0; i < fCount; i++) {
      const idx = fStart + i;
      const tx = idx * treeSpan - fShift;
      const tw = 14 + Math.abs(Math.sin(idx * 2.7)) * 12;
      ctx.fillRect(tx, height * 0.14, tw, height);
    }
    // Soft white morning mist band
    const mistGrad = ctx.createLinearGradient(0, height * 0.45, 0, height * 0.85);
    mistGrad.addColorStop(0, 'rgba(225, 240, 224, 0)');
    mistGrad.addColorStop(0.55, 'rgba(225, 240, 224, 0.34)');
    mistGrad.addColorStop(1, 'rgba(225, 240, 224, 0)');
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, height * 0.45, width, height * 0.4);
  }

  // Far & Mid Atmospheric Parallax Hill Bands
  if (stageId !== 'tehran') {
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let sx = 0; sx <= width + ridgeStep; sx += ridgeStep) {
      const wx = sx + camera.x * 16;
      const h =
        Math.sin(wx * 0.0042) * 52 +
        Math.sin(wx * 0.0091 + 1.4) * 26 +
        Math.cos(wx * 0.0021) * 22;
      ctx.lineTo(sx, farBaseY - h);
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = stage.farHillColor;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let sx = 0; sx <= width + ridgeStep; sx += ridgeStep) {
      const wx = sx + camera.x * 33;
      const h = Math.sin(wx * 0.0068 + 0.7) * 38 + Math.cos(wx * 0.0135 + 2.2) * 18;
      ctx.lineTo(sx, midBaseY - h);
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = stage.midHillColor;
    ctx.fill();
  }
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
    ctx.font = '800 0.22px "Peyda", "Vazirmatn Variable", "Vazirmatn", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(prop.label ?? '', 0, -0.98);
  } else if (prop.kind === 'stage_sign') {
    const isChalus = stageId === 'countryside';
    const isForest = stageId === 'forest';
    // Dual sturdy grounded posts
    ctx.fillStyle = isChalus ? '#94A3B8' : '#6B4423';
    ctx.strokeStyle = '#1A1612';
    ctx.lineWidth = 0.032;
    ctx.fillRect(-0.52, -0.10, 0.09, 1.15);
    ctx.strokeRect(-0.52, -0.10, 0.09, 1.15);
    ctx.fillRect(0.43, -0.10, 0.09, 1.15);
    ctx.strokeRect(0.43, -0.10, 0.09, 1.15);

    // Regional Iranian road signboard
    ctx.fillStyle = isChalus ? '#1E5A9E' : isForest ? '#26593B' : '#78502C';
    ctx.beginPath();
    ctx.roundRect(-0.88, 0.82, 1.76, 0.68, 0.08);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = isChalus ? '#F8FAFC' : '#E7D5B8';
    ctx.lineWidth = 0.024;
    ctx.beginPath();
    ctx.roundRect(-0.81, 0.89, 1.62, 0.54, 0.05);
    ctx.stroke();

    ctx.scale(1, -1);
    ctx.fillStyle = '#FFFDF7';
    ctx.font = '800 0.26px "Peyda", "Vazirmatn Variable", "Vazirmatn", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(prop.label ?? '', 0, -1.16);
  } else if (prop.kind === 'highway_sign') {
    // Tall steel gantry frame + emerald Tehran highway sign
    ctx.fillStyle = '#94A3B8';
    ctx.strokeStyle = '#181E27';
    ctx.lineWidth = 0.032;
    ctx.fillRect(-0.10, -0.12, 0.16, 2.72);
    ctx.strokeRect(-0.10, -0.12, 0.16, 2.72);
    ctx.fillRect(-0.10, 2.24, 1.72, 0.14);
    ctx.strokeRect(-0.10, 2.24, 1.72, 0.14);

    ctx.fillStyle = '#1E6F46';
    ctx.beginPath();
    ctx.roundRect(0.06, 1.72, 1.88, 0.82, 0.07);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#F8FAFC';
    ctx.lineWidth = 0.025;
    ctx.beginPath();
    ctx.roundRect(0.13, 1.79, 1.74, 0.68, 0.04);
    ctx.stroke();

    ctx.scale(1, -1);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 0.22px "Peyda", "Vazirmatn Variable", "Vazirmatn", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(prop.label ?? 'بزرگراه همت تهران', 1.0, -2.14);
  } else if (prop.kind === 'guardrail') {
    ctx.rotate(slopeAngle * 0.85);
    ctx.strokeStyle = '#1A1F26';
    ctx.lineWidth = 0.028;
    // Vertical steel posts grounded in slope
    ctx.fillStyle = '#64748B';
    for (const px of [-0.92, 0, 0.92]) {
      ctx.fillRect(px - 0.04, -0.14, 0.08, 0.62);
      ctx.strokeRect(px - 0.04, -0.14, 0.08, 0.62);
    }
    // Horizontal rail beam
    ctx.fillStyle = stageId === 'tehran' ? '#CBD5E1' : '#F8FAFC';
    ctx.beginPath();
    ctx.roundRect(-1.12, 0.28, 2.24, 0.22, 0.04);
    ctx.fill();
    ctx.stroke();

    if (stageId === 'countryside') {
      // Classic red-and-white Chalous mountain guardrail stripes
      ctx.fillStyle = '#DC2626';
      for (const sx of [-0.88, -0.22, 0.44]) {
        ctx.fillRect(sx, 0.30, 0.36, 0.18);
      }
    }
  } else if (prop.kind === 'streetlamp') {
    ctx.fillStyle = '#64748B';
    ctx.strokeStyle = '#141920';
    ctx.lineWidth = 0.03;
    ctx.fillRect(-0.06, -0.10, 0.12, 3.15);
    ctx.strokeRect(-0.06, -0.10, 0.12, 3.15);
    ctx.beginPath();
    ctx.moveTo(0, 3.04);
    ctx.quadraticCurveTo(0.32, 3.25, 0.72, 3.12);
    ctx.lineWidth = 0.09;
    ctx.strokeStyle = '#475569';
    ctx.stroke();
    // Warm glowing amber highway bulb + halo
    ctx.fillStyle = 'rgba(253, 224, 71, 0.26)';
    ctx.beginPath();
    ctx.arc(0.72, 3.04, 0.54, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath();
    ctx.ellipse(0.72, 3.08, 0.16, 0.07, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop.kind === 'teahouse') {
    // Cozy roadside Iranian Qahveh-Khaneh (قهوه‌خانه)
    ctx.fillStyle = '#A88964';
    ctx.strokeStyle = '#1F1812';
    ctx.lineWidth = 0.036;
    ctx.fillRect(-1.15 * s, -0.10, 2.30 * s, 1.52 * s);
    ctx.strokeRect(-1.15 * s, -0.10, 2.30 * s, 1.52 * s);
    // Sloped corrugated roof + awning
    ctx.fillStyle = '#8C522E';
    ctx.beginPath();
    ctx.moveTo(-1.42 * s, 1.38 * s);
    ctx.lineTo(1.38 * s, 1.56 * s);
    ctx.lineTo(1.24 * s, 1.84 * s);
    ctx.lineTo(-1.32 * s, 1.66 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Warm lit window + doorway
    ctx.fillStyle = '#F6C667';
    ctx.fillRect(-0.78 * s, 0.56 * s, 0.58 * s, 0.48 * s);
    ctx.strokeRect(-0.78 * s, 0.56 * s, 0.58 * s, 0.48 * s);
    ctx.fillStyle = '#4A311E';
    ctx.fillRect(0.22 * s, 0.02, 0.52 * s, 1.02 * s);
    ctx.strokeRect(0.22 * s, 0.02, 0.52 * s, 1.02 * s);
    // Small roof sign
    ctx.fillStyle = '#FFFDF5';
    ctx.fillRect(-0.56 * s, 1.58 * s, 1.12 * s, 0.34 * s);
    ctx.strokeRect(-0.56 * s, 1.58 * s, 1.12 * s, 0.34 * s);
    ctx.scale(1, -1);
    ctx.fillStyle = '#2B1F16';
    ctx.font = '800 0.20px "Peyda", "Vazirmatn Variable", "Vazirmatn", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(prop.label ?? 'قهوه‌خانه', 0, -1.75 * s);
  } else if (prop.kind === 'cabin') {
    // Northern Hyrcanian wooden forest cabin with warm lit window
    ctx.fillStyle = '#6E4A2E';
    ctx.strokeStyle = '#1B130C';
    ctx.lineWidth = 0.036;
    ctx.fillRect(-1.10 * s, -0.10, 2.20 * s, 1.34 * s);
    ctx.strokeRect(-1.10 * s, -0.10, 2.20 * s, 1.34 * s);
    // Pitched timber roof
    ctx.fillStyle = '#473121';
    ctx.beginPath();
    ctx.moveTo(-1.38 * s, 1.22 * s);
    ctx.lineTo(0, 2.02 * s);
    ctx.lineTo(1.38 * s, 1.22 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Warm glowing cottage window
    ctx.fillStyle = '#FCD34D';
    ctx.fillRect(-0.68 * s, 0.45 * s, 0.46 * s, 0.46 * s);
    ctx.strokeRect(-0.68 * s, 0.45 * s, 0.46 * s, 0.46 * s);
    ctx.fillStyle = '#3B2616';
    ctx.fillRect(0.24 * s, 0.02, 0.48 * s, 0.96 * s);
    ctx.strokeRect(0.24 * s, 0.02, 0.48 * s, 0.96 * s);
  } else if (prop.kind === 'pole') {
    // Weathered wooden Lut Desert utility pole
    ctx.fillStyle = '#6A4728';
    ctx.strokeStyle = '#22150A';
    ctx.lineWidth = 0.03;
    ctx.fillRect(-0.07 * s, -0.10, 0.14 * s, 2.65 * s);
    ctx.strokeRect(-0.07 * s, -0.10, 0.14 * s, 2.65 * s);
    ctx.fillRect(-0.56 * s, 2.22 * s, 1.12 * s, 0.11 * s);
    ctx.strokeRect(-0.56 * s, 2.22 * s, 1.12 * s, 0.11 * s);
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(-0.46 * s, 2.33 * s, 0.07 * s, 0.10 * s);
    ctx.fillRect(0.39 * s, 2.33 * s, 0.07 * s, 0.10 * s);
  } else if (prop.kind === 'palm') {
    ctx.rotate(slopeAngle * 0.18);
    ctx.strokeStyle = '#24180D';
    ctx.lineWidth = 0.03;
    ctx.fillStyle = '#855832';
    ctx.beginPath();
    ctx.moveTo(-0.09 * s, -0.10);
    ctx.quadraticCurveTo(0.06 * s, 0.8 * s, 0.16 * s, 1.68 * s);
    ctx.lineTo(0.28 * s, 1.66 * s);
    ctx.quadraticCurveTo(0.20 * s, 0.78 * s, 0.09 * s, -0.10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#538239';
    const topX = 0.22 * s;
    const topY = 1.66 * s;
    for (const ang of [-2.4, -1.7, -0.9, -0.25, 0.35, 1.0]) {
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.quadraticCurveTo(
        topX + Math.cos(ang) * 0.45 * s,
        topY + Math.sin(ang) * 0.42 * s + 0.18 * s,
        topX + Math.cos(ang) * 0.85 * s,
        topY + Math.sin(ang) * 0.65 * s - 0.12 * s
      );
      ctx.quadraticCurveTo(
        topX + Math.cos(ang) * 0.42 * s,
        topY + Math.sin(ang) * 0.25 * s + 0.04 * s,
        topX,
        topY
      );
      ctx.fill();
    }
  } else if (prop.kind === 'fern') {
    ctx.rotate(slopeAngle * 0.68);
    ctx.fillStyle = '#3C8C40';
    ctx.strokeStyle = '#183319';
    ctx.lineWidth = 0.025;
    for (const dx of [-0.34, -0.12, 0.14, 0.36]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(dx * 0.7 * s, 0.42 * s, dx * 1.45 * s, 0.26 * s);
      ctx.quadraticCurveTo(dx * 0.65 * s, 0.16 * s, 0, 0);
      ctx.fill();
      ctx.stroke();
    }
  } else if (prop.kind === 'tree') {
    ctx.rotate(slopeAngle * 0.16);
    ctx.fillStyle = '#6B4223';
    ctx.strokeStyle = '#1B2413';
    ctx.lineWidth = 0.032;
    ctx.fillRect(-0.10 * s, -0.10, 0.20 * s, 1.15 * s);
    ctx.strokeRect(-0.10 * s, -0.10, 0.20 * s, 1.15 * s);

    // Tall layered Hyrcanian / Alborz evergreen pine silhouette
    ctx.fillStyle = stageId === 'forest' ? '#2F6F3E' : '#3C8A38';
    for (let tier = 0; tier < 3; tier++) {
      const baseY = (0.68 + tier * 0.46) * s;
      const halfW = (0.72 - tier * 0.15) * s;
      const topY = baseY + 0.78 * s;
      ctx.beginPath();
      ctx.moveTo(-halfW, baseY);
      ctx.lineTo(0, topY);
      ctx.lineTo(halfW, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (prop.kind === 'bush') {
    ctx.rotate(slopeAngle * 0.65);
    ctx.fillStyle = '#4CA635';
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
    ctx.fillStyle = stageId === 'forest' ? '#5E685C' : stageId === 'moon' ? '#64748B' : '#9A6F44';
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 0.028;
    ctx.beginPath();
    ctx.ellipse(0, 0.08 * s, 0.42 * s, 0.23 * s, 0, 0, Math.PI);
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
  ctx.font = '800 0.22px "Peyda", "Vazirmatn Variable", "Vazirmatn", sans-serif';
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
    ctx.font = '800 0.13px "Vazirmatn Variable", "Vazirmatn", "Peyda", sans-serif';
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
    ctx.font = `800 ${(r * 0.85).toFixed(2)}px "Vazirmatn Variable", "Vazirmatn", "Peyda", sans-serif`;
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

interface BikeRenderMetrics {
  bikeWorldS: number;
  bikeOriginX: number;
  bikeOriginY: number;
  bikeDrawW: number;
  bikeDrawH: number;
  riderDrawX: number;
  riderDrawY: number;
  riderDrawW: number;
  riderDrawH: number;
  restPitchRad: number;
  hipLocalX: number;
  hipLocalY: number;
  swingarmPivotLocal: Vec2Point;
  forkBootLocal: Vec2Point;
  wheelVisualRadius: number;
}

function buildBikeRenderMetrics(
  bikeGeom: BikeBlueprintGeometry,
  riderGeom: RiderBlueprintGeometry,
  wheelVisualRadius: number
): BikeRenderMetrics {
  const hip = computeCalibratedRiderHipLocal(bikeGeom, riderGeom);
  const bikeWorldS = bikeGeom.metersPerPx;
  const riderWorldS = bikeWorldS * riderGeom.relativeScale;
  return {
    bikeWorldS,
    bikeOriginX:
      bikeGeom.axleMidLocalX - (bikeGeom.rearAxleX + bikeGeom.frontAxleX) * 0.5 * bikeWorldS,
    bikeOriginY:
      -bikeGeom.axleRestLocalY - (bikeGeom.rearAxleY + bikeGeom.frontAxleY) * 0.5 * bikeWorldS,
    bikeDrawW: bikeGeom.nativeWidth * bikeWorldS,
    bikeDrawH: bikeGeom.nativeHeight * bikeWorldS,
    riderDrawX: -riderGeom.hipPivotX * riderWorldS,
    riderDrawY: -riderGeom.hipPivotY * riderWorldS,
    riderDrawW: riderGeom.nativeWidth * riderWorldS,
    riderDrawH: riderGeom.nativeHeight * riderWorldS,
    restPitchRad: riderGeom.restPitchRad,
    hipLocalX: hip.hipLocalX,
    hipLocalY: hip.hipLocalY,
    swingarmPivotLocal: bikePixelToChassisLocal(
      bikeGeom.swingarmPivotX,
      bikeGeom.swingarmPivotY,
      bikeGeom
    ),
    forkBootLocal: bikePixelToChassisLocal(
      bikeGeom.forkBootBottomX,
      bikeGeom.forkBootBottomY,
      bikeGeom
    ),
    wheelVisualRadius,
  };
}

const BIKE_RENDER_METRICS: Record<PlayableBikeId, BikeRenderMetrics> = {
  cross125: buildBikeRenderMetrics(
    BIKE_BLUEPRINT_GEOM,
    RIDER_BLUEPRINT_GEOM,
    BIKE_CATALOG.cross125.physics.wheelVisualRadius
  ),
  desert_beast: buildBikeRenderMetrics(
    BIKE2_BLUEPRINT_GEOM,
    RIDER2_BLUEPRINT_GEOM,
    BIKE_CATALOG.desert_beast.physics.wheelVisualRadius
  ),
};

/**
 * Renders the full-viewport cartoon arcade scene at locked 60 FPS with:
 * - Pre-cached sky backdrop + seamless world-space tiled subsoil pattern
 * - O(log N) binary-searched terrain slice & single-path batched world-space grass tufts
 * - Pre-baked GPU ImageBitmap motorcycle & seated rider sprites (per-bike calibrated)
 * - Full 11-body bilateral articulated 2D ragdoll death animation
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
  sprites: CustomMotoSpriteBundle = getSharedCustomMotoSprites(),
  bikeId: PlayableBikeId = 'cross125'
): void {
  const stage = STAGES[snap.stageId] ?? STAGES.countryside;

  // Crisp bilinear bitmap filtering with lower Android GPU stall than 'high' bicubic resampling
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium';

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

      // Subtle subsurface shadow band, embankment ballast & top roadbed layering
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      strokeTerrainRibbon(ctx, terrain, startIdx, endIdx, -0.55, 'rgba(0, 0, 0, 0.12)', 0.50);
      strokeTerrainRibbon(
        ctx,
        terrain,
        startIdx,
        endIdx,
        -0.29,
        snap.stageId === 'tehran'
          ? 'rgba(118, 126, 138, 0.32)'
          : snap.stageId === 'desert'
            ? 'rgba(184, 116, 52, 0.30)'
            : snap.stageId === 'forest'
              ? 'rgba(72, 52, 32, 0.36)'
              : 'rgba(148, 134, 114, 0.28)',
        0.22
      );
      strokeTerrainRibbon(ctx, terrain, startIdx, endIdx, -0.20, 'rgba(0, 0, 0, 0.25)', 0.22);

      // Thick stage-distinct road/ground surface crust
      strokeTerrainRibbon(ctx, terrain, startIdx, endIdx, -0.06, stage.surfaceOutline, 0.36);
      strokeTerrainRibbon(ctx, terrain, startIdx, endIdx, -0.02, stage.surfaceColor, 0.26);

      if (snap.stageId === 'countryside' || snap.stageId === 'tehran') {
        // Worn central tire-track band & upper road shoulder lip
        strokeTerrainRibbon(
          ctx,
          terrain,
          startIdx,
          endIdx,
          -0.045,
          snap.stageId === 'tehran' ? 'rgba(22, 25, 32, 0.34)' : 'rgba(34, 38, 44, 0.28)',
          0.11
        );
        strokeTerrainRibbon(ctx, terrain, startIdx, endIdx, 0.052, stage.surfaceHighlight, 0.066);
        // Crisp warm fog-line / highway edge stripe
        strokeTerrainRibbon(
          ctx,
          terrain,
          startIdx,
          endIdx,
          0.022,
          snap.stageId === 'tehran' ? 'rgba(250, 204, 21, 0.78)' : 'rgba(245, 200, 108, 0.56)',
          0.025
        );

        // World-space anchored dashed white asphalt lane markings (invariant when camera moves)
        ctx.save();
        ctx.lineCap = 'butt';
        ctx.beginPath();
        traceWorldSpaceRoadDashes(ctx, terrain, startIdx, endIdx, -0.015);
        ctx.strokeStyle =
          snap.stageId === 'tehran' ? 'rgba(255, 252, 240, 0.90)' : 'rgba(248, 250, 252, 0.84)';
        ctx.lineWidth = snap.stageId === 'tehran' ? 0.048 : 0.044;
        ctx.stroke();

        // Batched world-space cat's-eye road reflectors & asphalt expansion seams
        const studPeriodM = ROAD_DASH_PERIOD_M * 4;
        const studStart = Math.floor(viewLeft / studPeriodM) - 1;
        const studEnd = Math.ceil(viewRight / studPeriodM) + 1;
        ctx.fillStyle = snap.stageId === 'tehran' ? '#FCD34D' : '#FDE68A';
        ctx.beginPath();
        for (let sIdx = studStart; sIdx <= studEnd; sIdx++) {
          const sx = sIdx * studPeriodM - 0.36;
          if (sx < viewLeft - 0.5 || sx > viewRight + 0.5) continue;
          sampleTerrainArrayYAndSlope(terrain, sx, SCRATCH_SAMPLE);
          const sy = SCRATCH_SAMPLE.y - 0.015;
          ctx.moveTo(sx + 0.036, sy);
          ctx.arc(sx, sy, 0.036, 0, Math.PI * 2);
        }
        ctx.fill();

        const seamStepM = 3.2;
        const seamStart = Math.floor(viewLeft / seamStepM) - 1;
        const seamEnd = Math.ceil(viewRight / seamStepM) + 1;
        ctx.strokeStyle = 'rgba(20, 24, 28, 0.42)';
        ctx.lineWidth = 0.024;
        ctx.beginPath();
        for (let cm = seamStart; cm <= seamEnd; cm++) {
          const cx = cm * seamStepM + (snap.stageId === 'tehran' ? 0 : 0.45);
          if (cx < viewLeft - 0.5 || cx > viewRight + 0.5) continue;
          sampleTerrainArrayYAndSlope(terrain, cx, SCRATCH_SAMPLE);
          const sy = SCRATCH_SAMPLE.y;
          ctx.moveTo(cx, sy + 0.068);
          ctx.lineTo(cx - Math.sin(SCRATCH_SAMPLE.slope) * 0.14, sy - 0.09);
        }
        ctx.stroke();
        ctx.restore();
      } else {
        // Desert sand ripples / Forest mossy trail wear & top rim
        if (snap.stageId === 'desert') {
          strokeTerrainRibbon(ctx, terrain, startIdx, endIdx, -0.09, 'rgba(138, 72, 24, 0.32)', 0.11);
        } else if (snap.stageId === 'forest') {
          strokeTerrainRibbon(ctx, terrain, startIdx, endIdx, -0.035, 'rgba(116, 82, 48, 0.42)', 0.11);
        }
        strokeTerrainRibbon(ctx, terrain, startIdx, endIdx, 0.048, stage.surfaceHighlight, 0.068);

        // World-space anchored sand wind-ripples (Lut) or draping woodland moss scallops (Forest)
        const featStepM = snap.stageId === 'desert' ? 1.85 : 1.55;
        const fStart = Math.floor(viewLeft / featStepM) - 1;
        const fEnd = Math.ceil(viewRight / featStepM) + 1;
        if (snap.stageId === 'desert') {
          ctx.strokeStyle = 'rgba(255, 241, 200, 0.42)';
          ctx.lineWidth = 0.022;
          ctx.beginPath();
          for (let fi = fStart; fi <= fEnd; fi++) {
            const fx = fi * featStepM;
            if (fx < viewLeft - 0.5 || fx > viewRight + 0.5) continue;
            sampleTerrainArrayYAndSlope(terrain, fx, SCRATCH_SAMPLE);
            const fy = SCRATCH_SAMPLE.y + 0.005;
            const cs = Math.cos(SCRATCH_SAMPLE.slope);
            const sn = Math.sin(SCRATCH_SAMPLE.slope);
            ctx.moveTo(fx - 0.28 * cs, fy - 0.28 * sn);
            ctx.lineTo(fx + 0.28 * cs, fy + 0.28 * sn);
          }
          ctx.stroke();
        } else if (snap.stageId === 'forest') {
          ctx.fillStyle = '#4A8B34';
          ctx.beginPath();
          for (let fi = fStart; fi <= fEnd; fi++) {
            const h = Math.sin(fi * 91.7 + 14.3) * 43758.5;
            const frac = h - Math.floor(h);
            const fx = fi * featStepM + (frac - 0.5) * 0.4;
            if (fx < viewLeft - 0.5 || fx > viewRight + 0.5) continue;
            sampleTerrainArrayYAndSlope(terrain, fx, SCRATCH_SAMPLE);
            const rad = 0.08 + frac * 0.07;
            ctx.moveTo(fx + rad, SCRATCH_SAMPLE.y - 0.04);
            ctx.arc(fx, SCRATCH_SAMPLE.y - 0.04, rad, Math.PI, Math.PI * 2);
          }
          ctx.fill();
        }
      }

      // Strictly World-Space Anchored Grass Tufts / Roadside Pebbles batched into ONE path
      if (snap.stageId !== 'tehran') {
        const spacingM = 2.25;
        const kStart = Math.floor(viewLeft / spacingM) - 1;
        const kEnd = Math.ceil(viewRight / spacingM) + 1;
        const isGrassy = snap.stageId === 'countryside' || snap.stageId === 'forest';

        ctx.fillStyle =
          snap.stageId === 'forest'
            ? '#64A338'
            : snap.stageId === 'countryside'
              ? '#5BA832'
              : snap.stageId === 'desert'
                ? '#C68B41'
                : '#64748B';
        ctx.strokeStyle = stage.surfaceOutline;
        ctx.lineWidth = isGrassy ? 0.022 : 0.02;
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

          if (isGrassy) {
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

        // Subtle batched roadside wildflowers on Chalous & Forest grass tufts
        if (isGrassy) {
          ctx.fillStyle = snap.stageId === 'countryside' ? '#FBBF24' : '#F87171';
          ctx.beginPath();
          for (let k = kStart; k <= kEnd; k++) {
            if (Math.abs(k) % 3 !== 1) continue;
            const h1 = Math.sin(k * 127.1 + 311.7) * 43758.5453123;
            const f1 = h1 - Math.floor(h1);
            const worldX = k * spacingM + (f1 - 0.5) * spacingM * 0.55;
            if (worldX < viewLeft - 0.5 || worldX > viewRight + 0.5) continue;
            sampleTerrainArrayYAndSlope(terrain, worldX, SCRATCH_SAMPLE);
            const fy = SCRATCH_SAMPLE.y + 0.21;
            ctx.moveTo(worldX + 0.032, fy);
            ctx.arc(worldX, fy, 0.032, 0, Math.PI * 2);
          }
          ctx.fill();
        }
      }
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

  // 6 & 7. Motorcycle + Rider Rendering (dynamic per-bike selection)
  const activeBikeSet = sprites.bikes[bikeId]?.ready
    ? sprites.bikes[bikeId]
    : sprites.bikes.cross125;
  const activeBikeId: PlayableBikeId = sprites.bikes[bikeId]?.ready ? bikeId : 'cross125';
  const bm = BIKE_RENDER_METRICS[activeBikeId];

  const useCustomSprites =
    activeBikeSet.ready &&
    activeBikeSet.bikeChassisCanvas !== null &&
    activeBikeSet.wheelCanvas !== null &&
    sprites.riderCanvas !== null &&
    activeBikeSet.rearSwingarm !== null &&
    activeBikeSet.frontForkLeg !== null;

  if (useCustomSprites) {
    // 6A. Spinning Pre-Baked Native-Artwork Rear & Front Wheels
    drawCustomSpinningWheel(
      ctx,
      activeBikeSet.wheelCanvas!,
      activeBikeSet.wheelCenterPx,
      activeBikeSet.wheelRadiusPx,
      snap.rearWheelPos,
      snap.rearWheelAngle,
      bm.wheelVisualRadius
    );
    drawCustomSpinningWheel(
      ctx,
      activeBikeSet.wheelCanvas!,
      activeBikeSet.wheelCenterPx,
      activeBikeSet.wheelRadiusPx,
      snap.frontWheelPos,
      snap.frontWheelAngle,
      bm.wheelVisualRadius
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
      snap.rearTravelRatio > 0.84 ? '#EF4444' : activeBikeId === 'desert_beast' ? '#F5B841' : '#94A3B8',
      0.024
    );

    const forkBootWorld = chassisLocalToWorld(
      bm.forkBootLocal,
      snap.chassisPos,
      snap.chassisAngle
    );
    drawCustomSuspensionLink(
      ctx,
      activeBikeSet.frontForkLeg!,
      forkBootWorld,
      snap.frontWheelPos,
      bm.bikeWorldS,
      false
    );

    const swingarmPivotWorld = chassisLocalToWorld(
      bm.swingarmPivotLocal,
      snap.chassisPos,
      snap.chassisAngle
    );
    drawCustomSuspensionLink(
      ctx,
      activeBikeSet.rearSwingarm!,
      swingarmPivotWorld,
      snap.rearWheelPos,
      bm.bikeWorldS,
      true
    );

    // 6C. Pre-Baked GPU-Ready Motorcycle Chassis
    ctx.save();
    ctx.translate(snap.chassisPos.x, snap.chassisPos.y);
    ctx.rotate(snap.chassisAngle);
    ctx.scale(1, -1);
    ctx.drawImage(
      activeBikeSet.bikeChassisCanvas!,
      bm.bikeOriginX,
      bm.bikeOriginY,
      bm.bikeDrawW,
      bm.bikeDrawH
    );

    // 7A. Mounted Rider (Jamshid) — Firmly Planted on Calibrated Seat Pivot
    if (!snap.crashed) {
      ctx.save();
      ctx.translate(bm.hipLocalX, -bm.hipLocalY);
      ctx.rotate(bm.restPitchRad + snap.riderVisualLeanRad);
      ctx.drawImage(
        sprites.riderCanvas!,
        bm.riderDrawX,
        bm.riderDrawY,
        bm.riderDrawW,
        bm.riderDrawH
      );
      ctx.restore();
    }
    ctx.restore(); // End chassis local space

    // 7B. Full Bilateral Articulated 2D Ragdoll Death Animation (11 independent Planck bodies)
    if (snap.crashed) {
      drawArticulatedJamshidRagdoll(ctx, snap, sprites.ragdollParts, timeSec);
    }
  } else {
    drawWheelFallback(ctx, snap.rearWheelPos, snap.rearWheelAngle, 0.36, true);
    drawWheelFallback(ctx, snap.frontWheelPos, snap.frontWheelAngle, 0.36, false);
    drawLimbCapsule(ctx, snap.swingarmPivotWorld, snap.rearWheelPos, 0.048, '#CBD5E1');
    drawLimbCapsule(ctx, snap.forkCollarWorld, snap.frontWheelPos, 0.048, '#334155');
    if (snap.crashed) {
      drawArticulatedJamshidRagdoll(ctx, snap, sprites.ragdollParts, timeSec);
    }
  }

  ctx.restore(); // Exit world-space Y-up transform

  // 8. Refined Floating World-Space Persian Score & Milestone Popups
  let hasActivePopup = false;
  for (let i = 0; i < fx.popups.length; i++) {
    if (fx.popups[i].active) {
      hasActivePopup = true;
      break;
    }
  }
  if (hasActivePopup) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    for (let i = 0; i < fx.popups.length; i++) {
      const pop = fx.popups[i];
      if (!pop.active) continue;
      const sx = anchorScreenX + (pop.x - camera.x) * camera.zoom;
      const sy = anchorScreenY - (pop.y - camera.y) * camera.zoom;
      const t = pop.age / pop.maxAge;
      const alpha =
        t < 0.12
          ? t / 0.12
          : t < 0.72
            ? 1
            : Math.max(0, 1 - (t - 0.72) / 0.28);
      // Smooth ease-out settle (zero harsh bounce)
      const easeIn = Math.min(1, t / 0.16);
      const popScale = 0.84 + (1 - Math.pow(1 - easeIn, 3)) * 0.16;
      const isFeaturePopup = pop.scale >= 1.15;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(sx, sy);
      ctx.scale(popScale, popScale);

      if (isFeaturePopup) {
        ctx.rotate(-0.06);
        ctx.font = '900 18px "Peyda", "Vazirmatn Variable", "Vazirmatn", sans-serif';
        const textW = ctx.measureText(pop.text).width;
        const padX = 16;
        const boxW = textW + padX * 2 + 12;
        const boxH = 34;
        const r = 10;

        // Metallic-frosted gold-rimmed stunt plaque matching reference art
        ctx.beginPath();
        ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, r);
        ctx.fillStyle = 'rgba(72, 66, 59, 0.90)';
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = '#F5B841';
        ctx.stroke();

        // Subtle gold star glyph on left side of badge
        ctx.fillStyle = '#F5B841';
        ctx.beginPath();
        ctx.arc(-boxW * 0.5 + 13, 0, 4.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFDF7';
        ctx.fillText(pop.text, 5, 1);
      } else {
        ctx.font = '900 17px "Peyda", "Vazirmatn Variable", "Vazirmatn", sans-serif';
        ctx.lineWidth = 3.8;
        ctx.strokeStyle = 'rgba(18, 14, 10, 0.92)';
        ctx.strokeText(pop.text, 0, 0);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, 0, 0);
      }
      ctx.restore();
    }
  }
}
