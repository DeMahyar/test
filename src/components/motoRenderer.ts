import { FINISH, type RacePose } from '../game/race';
import { solveTwoBoneIK } from '../physics/ik';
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
import { traceWorldSpaceRoadDashes } from '../physics/riderMotion';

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

  // Bake angular shale fragments once; wrap across the edges of the tile.
  let seed = 71;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 620; i++) {
    const x = random()*tilePx, y = random()*tilePx;
    const r = (.012 + random()**3 * (i<65 ? .46 : .095))*scalePxPerM;
    const tone = random();
    for (const dx of [-tilePx,0,tilePx]) for (const dy of [-tilePx,0,tilePx]) {
      const cx=x+dx,cy=y+dy;
      if(cx+r<0||cx-r>tilePx||cy+r<0||cy-r>tilePx) continue;
      octx.fillStyle=tone>.77?'#ffd59b21':stage.soilPebbleColor;
      octx.beginPath();octx.moveTo(cx-r,cy);octx.lineTo(cx-r*.55,cy+r*.51);
      octx.lineTo(cx+r*.79,cy+r*.3);octx.lineTo(cx+r,cy-r*.18);
      octx.lineTo(cx-r*.42,cy-r*.46);octx.fill();
      if(r>6){octx.fillStyle='#160f2366';octx.beginPath();octx.moveTo(cx-r,cy);
        octx.lineTo(cx+r,cy-r*.18);octx.lineTo(cx-r*.42,cy-r*.46);octx.fill()}
    }
  }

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


const panoramaMap = new Map<StageId, HTMLImageElement>();
let panoramaCache: { image: HTMLImageElement; surface: HTMLCanvasElement } | undefined;
let hazeGradCache: { stageId: StageId; height: number; grad: CanvasGradient } | undefined;
const mistSpriteCache = new Map<string, HTMLCanvasElement>();

function getMistSprite(tint: string): HTMLCanvasElement | null {
  const existing = mistSpriteCache.get(tint);
  if (existing) return existing;
  if (typeof document === 'undefined') return null;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const mctx = c.getContext('2d');
  if (!mctx) return null;
  const r = size * 0.5;
  const g = mctx.createRadialGradient(r, r, 0, r, r, r);
  g.addColorStop(0, tint + '47');
  g.addColorStop(1, tint + '00');
  mctx.fillStyle = g;
  mctx.fillRect(0, 0, size, size);
  mistSpriteCache.set(tint, c);
  return c;
}

export function loadPanorama(id:StageId){
  if(id==='moon'||typeof Image==='undefined') return;
  if(panoramaMap.has(id)) return;
  const img=new Image();
  img.decoding='async';
  img.src=`/${id==='tehran'?'sunset':id}.jpg`;
  panoramaMap.set(id, img);
  void img.decode().catch(()=>{});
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

  loadPanorama(stageId);
  const activePanorama = stageId === 'moon' ? undefined : panoramaMap.get(stageId);
  if(activePanorama?.complete && activePanorama.naturalWidth){
    const h = height*(stageId==='tehran'?1.04:.81);
    const w = Math.max(width,h*activePanorama.naturalWidth/activePanorama.naturalHeight);
    // Resample only when the scene or backing resolution changes.
    const scale = ctx.getTransform().a;
    const pw = Math.min(activePanorama.naturalWidth, Math.max(1, Math.ceil(w * scale)));
    const ph = Math.min(activePanorama.naturalHeight, Math.max(1, Math.ceil(h * scale)));
    if (panoramaCache?.image !== activePanorama || panoramaCache.surface.width !== pw || panoramaCache.surface.height !== ph) {
      const surface = panoramaCache?.surface ?? document.createElement('canvas');
      surface.width = pw;
      surface.height = ph;
      const layer = surface.getContext('2d', { alpha: false });
      if (layer) {
        layer.imageSmoothingQuality = 'high';
        layer.drawImage(activePanorama, 0, 0, pw, ph);
        panoramaCache = {image: activePanorama, surface};
      }
    }
    const top = -height*.052 + Math.tanh(camera.y*.075)*height*.048;
    const shift = camera.x * height*.009;
    const first = Math.floor(shift/w);
    ctx.fillStyle=stage.midHillColor;
    ctx.fillRect(0,top+h-1,width,height);
    for(let n=first;n<=first+1;n++){
      ctx.save();
      ctx.translate(n*w-shift+(n%2?w:0),top);
      if(n%2)ctx.scale(-1,1);
      ctx.drawImage(panoramaCache?.surface ?? activePanorama,0,0,w+1,h);
      ctx.restore();
    }
    // A narrow band of scattered light in the distance, behind the rider and road.
    const woodland=stageId==='forest';
    const dunes=stageId==='desert';
    const tint=woodland?'#d3f2ec':dunes?'#ffdb96':stageId==='tehran'?'#ff944f':'#c6efff';
    if (!hazeGradCache || hazeGradCache.stageId !== stageId || Math.abs(hazeGradCache.height - height) > 1) {
      const haze=ctx.createLinearGradient(0,height*.16,0,height*.74);
      haze.addColorStop(0,tint+'00');
      haze.addColorStop(.72,tint+(woodland?'63':dunes?'4c':'30'));
      haze.addColorStop(1,tint+'00');
      hazeGradCache = { stageId, height, grad: haze };
    }
    ctx.fillStyle=hazeGradCache.grad;
    ctx.fillRect(0,0,width,height*.75);
    if(woodland||dunes){
      const mistSprite=getMistSprite(tint);
      if(mistSprite){
        const span=width*1.8;
        const yScale=woodland?.16:.056;
        for(let i=0;i<6;i++){
          const dx=(i*.347*span+timeSec*height*(dunes?.095:.023)-shift*2.4);
          const x=((dx%span+span)%span)-width*.4;
          const y=height*(.35+(i*13%24)*.01);
          const r=width*(.27+.05*(i%3));
          const ry=r*yScale;
          ctx.drawImage(mistSprite,x-r,y-ry,r*2,ry*2);
        }
      }
    }
    return;
  }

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

  sampleTerrainArrayYAndSlope(terrain, prop.x, SCRATCH_SAMPLE);
  const groundY = SCRATCH_SAMPLE.y;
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
  } else if(prop.kind==='guardrail'){
    // Independently rooted steel posts; only the rail follows the road grade.
    ctx.translate(0,.12);
    const levels:number[]=[];
    for(let i=-2;i<=2;i++){
      const x=i*1.03;
      sampleTerrainArrayYAndSlope(terrain,prop.x+x,SCRATCH_SAMPLE);
      const y=SCRATCH_SAMPLE.y-groundY;
      levels.push(y);
      ctx.fillStyle='#46505b';ctx.fillRect(x-.048,y-.08,.096,.64);
      ctx.fillStyle='#c6ccd1';ctx.fillRect(x-.04,y,.03,.55);
    }
    for(const [offset,color,size] of [[.46,'#525865',.2],[.5,'#c3c9ce',.14],[.56,'#f7efdb',.03]] as const){
      ctx.beginPath();levels.forEach((y,i)=>ctx.lineTo((i-2)*1.03,y+offset));
      ctx.lineWidth=size;ctx.strokeStyle=color;ctx.stroke();
    }
    ctx.fillStyle='#e05d29';levels.forEach((y,i)=>ctx.fillRect((i-2)*1.03-.05,y+.44,.1,.1));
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
  // Reconstruct each chain from a shared joint after interpolation. Solver
  // error at impact must not become a visible gap between sleeves and wrists.
  const raw=snap.ragdollLimbs;
  const link=(part:RagdollLimbTransform,start:Vec2Point):RagdollLimbTransform=>({
    ...part,start,end:{x:start.x+Math.cos(part.angle)*part.length,y:start.y+Math.sin(part.angle)*part.length}
  });
  let limbs=raw;
  if(raw){
    const upperArm=link(raw.upperArm,ragLocalToWorld(snap.torsoPos,snap.torsoAngle,.03,.40));
    const leftUpperArm=link(raw.leftUpperArm??raw.upperArm,ragLocalToWorld(snap.torsoPos,snap.torsoAngle,.01,.38));
    const thigh=link(raw.thigh,snap.pelvisPos);
    const leftThigh=link(raw.leftThigh??raw.thigh,ragLocalToWorld(snap.pelvisPos,snap.pelvisAngle,-.02,.01));
    limbs={upperArm,leftUpperArm,thigh,leftThigh,forearm:link(raw.forearm,upperArm.end),
      leftForearm:link(raw.leftForearm??raw.forearm,leftUpperArm.end),shin:link(raw.shin,thigh.end),leftShin:link(raw.leftShin??raw.shin,leftThigh.end)};
  }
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

// Profile rectified to a 412 px axle span in the source art. Hip and bar
// coordinates are chassis-local; never infer them from compressing axles.
const sportScale=1.56/412;
const sportRider=.001185;
const BIKE_RENDER_METRICS: Record<PlayableBikeId, BikeRenderMetrics> = {
  suzuki1000: {
    bikeWorldS:sportScale/2,bikeOriginX:-296*sportScale,bikeOriginY:.39-293*sportScale,
    bikeDrawW:600*sportScale,bikeDrawH:412*sportScale,
    riderDrawX:-935*sportRider,riderDrawY:-1155*sportRider,
    riderDrawW:2400*sportRider,riderDrawH:1792*sportRider,
    restPitchRad:.41,hipLocalX:-.39,hipLocalY:.325,
    swingarmPivotLocal:{x:-.17,y:-.23},forkBootLocal:{x:.445,y:.37},wheelVisualRadius:.36,
  },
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
  bikeId: PlayableBikeId = 'cross125',
  compression = 0,
  reduceMotion = false,
  field?: RacePose[]
): void {
  const stage = STAGES[snap.stageId] ?? STAGES.countryside;

  // Crisp bilinear bitmap filtering with lower Android GPU stall than 'high' bicubic resampling
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const anchorScreenX = width * (camera.anchorXFrac ?? 0.34) + camera.shakeX;
  const anchorScreenY = height * (camera.anchorYFrac ?? 0.56) + camera.shakeY;

  // 1. Cached Sky + Batched Clouds + 3-Layer Parallax Hills
  drawParallaxBackground(ctx, width, height, camera, snap.stageId, reduceMotion ? 0 : timeSec);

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

      const depth = ctx.createLinearGradient(0,camera.y,0,camera.y-height*.48/camera.zoom);
      depth.addColorStop(0,'rgba(30,19,34,.18)');
      depth.addColorStop(1,'rgba(14,12,25,.89)');
      ctx.fillStyle=depth;
      ctx.fill();
      const paved=snap.stageId==='tehran'||snap.stageId==='countryside';
      const dry=snap.stageId==='desert';
      const urban=snap.stageId==='tehran';
      const band=(level:number,color:string,thickness:number)=>strokeTerrainRibbon(ctx,terrain,startIdx,endIdx,level,color,thickness);
      ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
      // Exposed strata, aggregate base, shoulder and riding surface.
      band(-.68,'#160e192f',.86);
      band(-.5,dry?'#8f4b2d':urban?'#3b3942':'#483b32',.55);
      band(-.32,dry?'#c37a42':urban?'#686872':'#705b40',.47);
      band(-.22,dry?'#e6a357':urban?'#93969a':'#526431',.35);
      band(-.18,dry?'#fccc7d':urban?'#434552':'#9da44b',.19);
      band(-.05,stage.surfaceOutline,.32);
      band(-.015,stage.surfaceColor,.285);
      band(.105,stage.surfaceHighlight,.048);
      band(-.11,'#100e183f',.065);
      if(paved){
        band(.055,urban?'#ffd345':'#e8c67d',.026);
        ctx.lineCap='butt';ctx.beginPath();
        traceWorldSpaceRoadDashes(ctx,terrain,startIdx,endIdx,-.028);
        ctx.strokeStyle='#f9f5e4';ctx.lineWidth=.047;ctx.stroke();
      }else{
        band(.009,dry?'#b76d345e':'#683b2470',.075);
        ctx.setLineDash([.17,.26,.05,.34]);
        ctx.lineDashOffset=terrain[startIdx].x;
        band(-.065,'#ffda9277',.035);
      }
      ctx.restore();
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

  if(field){
    if(viewLeft<FINISH && viewRight>FINISH){
      sampleTerrainArrayYAndSlope(terrain,FINISH,SCRATCH_SAMPLE);
      ctx.save();ctx.translate(FINISH,SCRATCH_SAMPLE.y);
      ctx.fillStyle='#232233';ctx.fillRect(-.036,0,.072,3.3);
      for(let row=0;row<4;row++)for(let col=0;col<7;col++){
        ctx.fillStyle=(row+col)%2?'#171822':'#fffbe9';ctx.fillRect(col*.17,3.13-row*.17,.172,.172);
      }
      ctx.restore();
    }
    for(const rival of field){
      const pos=rival.snap.chassisPos;
      if(pos.x<viewLeft-2.5||pos.x>viewRight+2.5)continue;
      ctx.save();ctx.translate(0,.017*rival.lane);
      if (!drawRaceBike(ctx, rival)) {
        drawMachine(ctx,rival.snap,rival.id,sprites,timeSec,0,rival.paint);
      }
      ctx.translate(pos.x, pos.y+1.42+rival.lane*.18);ctx.scale(1/camera.zoom,-1/camera.zoom);
      ctx.fillStyle='#171522e8';ctx.beginPath();ctx.roundRect(-26,-12,52,22,9);ctx.fill();
      ctx.fillStyle=rival.paint;ctx.font='900 13px Vazirmatn Variable, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(rival.name,0,0);
      ctx.restore();
    }
  }
  drawMachine(ctx,snap,bikeId,sprites,timeSec,compression);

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

function drawMachine(ctx:CanvasRenderingContext2D,snap:RenderSnapshot,bikeId:PlayableBikeId,sprites:CustomMotoSpriteBundle,timeSec:number,compression:number,paint?:string){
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

    if(activeBikeId==='suzuki1000'){
      drawLimbCapsule(ctx,snap.tripleClampWorld,snap.frontWheelPos,.04,'#efac48');
      drawLimbCapsule(ctx,snap.forkCollarWorld,snap.frontWheelPos,.056,'#48526b');
      drawLimbCapsule(ctx,snap.swingarmPivotWorld,snap.rearWheelPos,.072,'#34394a');
      drawLimbCapsule(ctx,snap.countershaftWorld,snap.rearWheelPos,.023,'#b5b6b9');
    }else{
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

    }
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
    if (!snap.crashed && !paint) {
      ctx.save();
      ctx.translate(bm.hipLocalX, -bm.hipLocalY);
      if(activeBikeId==='suzuki1000'){
        compression=Math.max(-.025,Math.min(.053,compression));
        ctx.rotate(bm.restPitchRad+Math.tanh(snap.riderVisualLeanRad)*.22+compression*.2);
      }else ctx.rotate(bm.restPitchRad + snap.riderVisualLeanRad + compression*.43);
      ctx.scale(1 + compression*.12,1-compression);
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

    if(paint && !snap.crashed)drawCompetitor(ctx,snap,paint);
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

}

function drawCompetitor(ctx:CanvasRenderingContext2D,s:RenderSnapshot,color:string){
  // Re-solve against the interpolated pose, not the previous simulation tick.
  const shoulder=s.shoulderWorld,hip=s.hipWorld,grip=s.handlebarGripWorld,peg=s.footpegWorld;
  const elbow=solveTwoBoneIK(shoulder,grip,.34,.32,-1).midPoint;
  const knee=solveTwoBoneIK(hip,peg,.42,.40,1).midPoint;
  const dark='#191d30',trim='#e5ecf8';
  const part=(a:Vec2Point,b:Vec2Point,r:number,fill:string)=>drawLimbCapsule(ctx,a,b,r,fill);
  const along=(a:Vec2Point,b:Vec2Point,k:number)=>({x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k});
  // Far arm and leg sit behind the near-side suit seams.
  const far=(point:Vec2Point)=>({x:point.x+.055,y:point.y+.041});
  part(shoulder,far(elbow),.079,dark);part(far(elbow),far(grip),.062,'#434461');
  part(hip,far(knee),.092,dark);part(far(knee),far(peg),.073,'#353a4e');
  part(shoulder,s.headPos,.085,dark);
  part(hip,shoulder,.151,dark);
  part(along(hip,shoulder,.32),shoulder,.146,color);
  part(along(hip,shoulder,.28),along(hip,shoulder,.32),.138,trim);
  part(along(hip,shoulder,.65),shoulder,.098,'#303044');
  part(hip,knee,.112,'#2c344e');
  part(along(hip,knee,.17),along(hip,knee,.83),.024,color);
  part(knee,peg,.083,dark);
  part(knee,along(knee,peg,.16),.092,color);
  const toe={x:peg.x+.16*Math.cos(s.chassisAngle),y:peg.y+.16*Math.sin(s.chassisAngle)};
  part(peg,toe,.072,'#444c62');
  part(shoulder,elbow,.092,color);part(elbow,grip,.073,dark);
  part(along(elbow,grip,.48),along(elbow,grip,.68),.074,trim);
  part(shoulder,along(shoulder,elbow,.22),.066,trim);
  part(along(shoulder,elbow,.63),elbow,.069,'#33364b');
  part(along(elbow,grip,.90),grip,.078,color);
  ctx.save();ctx.translate(s.headPos.x,s.headPos.y);ctx.rotate(s.headAngle);
  const shell=ctx.createLinearGradient(0,.29,0,-.22);
  shell.addColorStop(0,trim);shell.addColorStop(.29,color);shell.addColorStop(1,dark);
  ctx.fillStyle=shell;ctx.strokeStyle='#111523';ctx.lineWidth=.026;
  ctx.beginPath();ctx.ellipse(.025,.048,.273,.265,0,0,Math.PI*2);ctx.fill();ctx.stroke();
  ctx.fillStyle='#10192a';ctx.beginPath();ctx.roundRect(.013,-.029,.298,.148,.057);ctx.fill();ctx.stroke();
  ctx.fillStyle='#a8eaff';ctx.fillRect(.09,.066,.18,.021);
  ctx.fillStyle=trim;ctx.beginPath();ctx.moveTo(-.217,.114);ctx.lineTo(-.031,.17);ctx.lineTo(.14,.18);ctx.lineTo(-.028,.13);ctx.closePath();ctx.fill();
  ctx.fillStyle='#161828';ctx.fillRect(.115,-.106,.118,.035);
  ctx.fillStyle=color;ctx.beginPath();ctx.arc(-.055,.035,.045,0,Math.PI*2);ctx.fill();ctx.stroke();
  ctx.restore();
}

// The axle positions are measured in the transparent 550px source frames.
const liveries = {
  cross125: { frame: 0, rearX: 81, frontX: 466, axleY: 378, fork: '#ccd4df', restWheelbase: 1.56 },
  desert_beast: { frame: 2, rearX: 90, frontX: 449, axleY: 390, fork: '#ffbe43', restWheelbase: 1.56 },
  suzuki1000: { frame: 1, rearX: 87, frontX: 462, axleY: 410, fork: '#ecae35', restWheelbase: 1.56 },
};
const raceArt = new Map<number, (HTMLImageElement | ImageBitmap)[]>();
export function prepareRaceArt() {
  if (raceArt.size || typeof Image === 'undefined') return;
  for (const {frame} of Object.values(liveries)) {
    const layers: (HTMLImageElement | ImageBitmap)[] = ['body', 'wheel'].map((layer, idx) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = `/assets/baked/moto/rival${frame}_${layer}.webp`;
      void img.decode().then(async () => {
        if (typeof createImageBitmap === 'function') {
          try {
            const bmp = await createImageBitmap(img);
            const cur = raceArt.get(frame);
            if (cur) cur[idx] = bmp;
          } catch {
            // Keep decoded HTMLImageElement as fallback
          }
        }
      }).catch(() => {});
      return img;
    });
    raceArt.set(frame, layers);
  }
}

function isRaceLayerReady(src: HTMLImageElement | ImageBitmap): boolean {
  if (typeof ImageBitmap !== 'undefined' && src instanceof ImageBitmap) {
    return src.width > 0 && src.height > 0;
  }
  return src instanceof HTMLImageElement && src.complete && src.naturalWidth > 0;
}

function drawRaceBike(ctx: CanvasRenderingContext2D, rival: RacePose) {
  const s = rival.snap;
  const style = liveries[rival.id];
  const layers = raceArt.get(style.frame);
  if (!layers || layers.some(img => !isRaceLayerReady(img))) return false;
  const [body, wheel] = layers;
  const rear = s.rearWheelPos, front = s.frontWheelPos;
  const radius = BIKE_RENDER_METRICS[rival.id].wheelVisualRadius;
  drawCustomSpinningWheel(ctx,wheel,200,195,rear,s.rearWheelAngle,radius);
  drawCustomSpinningWheel(ctx,wheel,200,195,front,s.frontWheelAngle,radius);

  const dx = front.x - rear.x, dy = front.y - rear.y;
  const nativeSpan = style.frontX - style.rearX;
  const rawDist = Math.hypot(dx, dy);
  // Clamp wheelbase scale around rest geometry so landing compression doesn't squash/stretch the rider.
  const clampedDist = Math.max(style.restWheelbase * 0.92, Math.min(style.restWheelbase * 1.08, rawDist));
  const unit = clampedDist / nativeSpan;
  ctx.save();
  ctx.translate(rear.x, rear.y);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.scale(unit, -unit);
  ctx.translate(-style.rearX, -style.axleY);
  ctx.drawImage(body, 0, 0);
  const link = (x:number, ax:number, ay:number, color:string) => {
    ctx.beginPath();
    ctx.moveTo(x,style.axleY);
    ctx.lineTo(x+ax,style.axleY+ay);
    ctx.lineCap = 'round';
    ctx.lineWidth = 19;
    ctx.strokeStyle = '#13121e';ctx.stroke();
    ctx.lineWidth = 12;
    ctx.strokeStyle = color;ctx.stroke();
    ctx.beginPath();ctx.arc(x,style.axleY,5,0,Math.PI*2);
    ctx.fillStyle = '#191721';ctx.fill();
  };
  link(style.rearX,102,style.frame===0?12:-16,'#858596');
  link(style.frontX,-41,-86,style.fork);
  ctx.restore();
  return true;
}
