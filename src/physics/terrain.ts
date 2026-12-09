import { STAGES, type StageId } from './stages';
import type { TrackId, Vec2Point } from './types';
import { formatPersianNumber } from '../utils/persian';

export interface CollectibleItem {
  id: number;
  kind: 'coin' | 'fuel';
  x: number;
  y: number;
  value: number; // 5, 25, 100, 500 for coins; 100 for fuel
  collected: boolean;
}

export interface TerrainProp {
  x: number;
  y: number;
  kind:
    | 'tree'
    | 'bush'
    | 'cactus'
    | 'rock'
    | 'crater'
    | 'signpost'
    | 'stage_sign'
    | 'guardrail'
    | 'teahouse'
    | 'pole'
    | 'palm'
    | 'highway_sign'
    | 'streetlamp'
    | 'cabin'
    | 'fern';
  scale: number;
  label?: string;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic pseudo-random helper for consistent props & coin arcs.
 */
function seededHash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Evaluates endless escalating arcade terrain height Y (meters, Box2D Y-up) at world X.
 * - Gentle rolling hills for the first 150m so early runs feel welcoming and fast.
 * - Progressively ramps up hill steepness, sharper crests, bumps, and blind drops beyond 150m.
 * - Preserves countryside and desert curves identically.
 */
export function evaluateArcadeTerrainY(stageId: StageId, x: number): number {
  if (x <= -16) {
    // Smooth left backstop wall so reversing never leaves the stage
    return Math.min(10, Math.pow((-16 - x) * 0.55, 1.8));
  }
  if (x <= 8) {
    // Guaranteed smooth flat start pad so the bike settles cleanly without input
    return 0;
  }

  const stage = STAGES[stageId];
  const dist = x - 8;
  const introRamp = smoothstep(8, 22, x);

  // Escalation factor: 1.0 near start -> ramps steadily up to ~3.2x by 1200m
  const difficulty = 1.0 + Math.min(2.2, Math.pow(Math.max(0, dist - 60) / 340, 1.12));
  const amp = stage.hillScale * (0.82 + 0.55 * difficulty);
  const rough = stage.roughnessScale * smoothstep(90, 260, x) * (0.4 + 0.45 * difficulty);

  // Stage-specific phase offsets (countryside=0 and desert=2.4 preserved bit-for-bit)
  const phase =
    stageId === 'countryside'
      ? 0
      : stageId === 'desert'
        ? 2.4
        : stageId === 'tehran'
          ? 1.25
          : stageId === 'forest'
            ? 3.65
            : 4.9;

  // Macro rolling hills (wavelength ~38m and ~75m)
  const macro1 = Math.sin(dist * 0.088 + phase) * 1.45 * amp;
  const macro2 = Math.sin(dist * 0.043 + phase * 1.7 + 1.1) * 2.35 * amp;

  // Medium steep climb crests & drops (wavelength ~17m)
  const medium = Math.sin(dist * 0.19 + phase * 0.6) * 0.72 * amp * smoothstep(25, 140, x);

  // Escalating bumpy chatter & sharp lips after 140m
  const bumps =
    (Math.sin(dist * 0.42 + phase) * 0.28 + Math.cos(dist * 0.67 + phase * 1.3) * 0.16) * rough;

  // Gradual uphill trend punctuated by exhilarating downhill plunges
  const elevationTrend =
    Math.sin(dist * 0.014 + phase * 0.3) * 5.2 * smoothstep(60, 200, x);

  return introRamp * (macro1 + macro2 + medium + bumps + elevationTrend);
}

/**
 * Generates endless terrain segment points, collectibles (coin arcs & fuel cans), and decorative props
 * for the interval [fromX, toX] with step size 0.65m.
 */
export class EndlessTerrainStream {
  public readonly stageId: StageId;
  public readonly stepM = 0.65;
  public points: Vec2Point[] = [];
  public collectibles: CollectibleItem[] = [];
  public props: TerrainProp[] = [];

  private nextGenerateX = -22;
  private nextFuelX: number;
  private nextCoinArcX = 16;
  private nextSignpostX = 100;
  private nextPropX = -8;
  private nextLandmarkX = 28;
  private spawnedEntranceSign = false;
  private nextCollectibleId = 1;

  constructor(stageId: StageId) {
    this.stageId = stageId;
    const stage = STAGES[stageId];
    this.nextFuelX = stage.fuelBaseSpacingM;
    this.ensureGeneratedTo(190);
  }

  public getGeneratedMaxX(): number {
    return this.nextGenerateX;
  }

  /**
   * Generates new terrain vertices, coin arcs, fuel canisters, and props up to targetX.
   * Returns newly created terrain points (including overlap anchor) for Box2D fixture appending.
   */
  public ensureGeneratedTo(targetX: number): Vec2Point[] {
    if (targetX <= this.nextGenerateX) return [];

    const added: Vec2Point[] = [];
    if (this.points.length > 0) {
      added.push(this.points[this.points.length - 1]);
    }

    while (this.nextGenerateX <= targetX) {
      const x = Number(this.nextGenerateX.toFixed(3));
      const y = Number(evaluateArcadeTerrainY(this.stageId, x).toFixed(4));
      const pt: Vec2Point = { x, y };
      this.points.push(pt);
      added.push(pt);
      this.nextGenerateX += this.stepM;
    }

    const stage = STAGES[this.stageId];

    // Spawn iconic grounded Persian stage entrance road sign right ahead of the start pad
    if (!this.spawnedEntranceSign && this.nextGenerateX > 10) {
      this.spawnedEntranceSign = true;
      const sx = 6.2;
      this.props.push({
        x: sx,
        y: evaluateArcadeTerrainY(this.stageId, sx),
        kind: this.stageId === 'tehran' ? 'highway_sign' : 'stage_sign',
        scale: 1,
        label: stage.signLabel,
      });
    }

    // Spawn Fuel Canisters reliably every ~135–185m (scaling slightly farther at high distance)
    while (this.nextFuelX < this.nextGenerateX - 6) {
      const fx = this.nextFuelX;
      const fy = evaluateArcadeTerrainY(this.stageId, fx) + 0.68;
      this.collectibles.push({
        id: this.nextCollectibleId++,
        kind: 'fuel',
        x: fx,
        y: fy,
        value: 100,
        collected: false,
      });
      // Slight distance scaling: +10m per 600m traveled, capped to remain always reachable
      const extraGap = Math.min(36, Math.floor(fx / 450) * 8);
      const jitter = (seededHash(fx * 0.13) - 0.5) * 14;
      this.nextFuelX += stage.fuelBaseSpacingM + extraGap + jitter;
    }

    // Spawn Coin Arcs (values strictly 5 coins each)
    while (this.nextCoinArcX < this.nextGenerateX - 12) {
      const arcStart = this.nextCoinArcX;
      // Avoid crowding directly on top of a fuel canister
      const nearFuel = this.collectibles.some(
        (c) => c.kind === 'fuel' && Math.abs(c.x - (arcStart + 5)) < 6
      );
      if (!nearFuel) {
        const count = 4 + Math.floor(seededHash(arcStart) * 3); // 4..6 coins per arc
        const spacing = 2.0;
        const isJumpArc = seededHash(arcStart * 1.7) > 0.62;
        const value = this.pickCoinValue(arcStart);

        for (let i = 0; i < count; i++) {
          const cx = arcStart + i * spacing;
          const groundY = evaluateArcadeTerrainY(this.stageId, cx);
          const arch = isJumpArc ? Math.sin((i / Math.max(1, count - 1)) * Math.PI) * 1.15 : 0;
          this.collectibles.push({
            id: this.nextCollectibleId++,
            kind: 'coin',
            x: cx,
            y: groundY + 0.72 + arch,
            value,
            collected: false,
          });
        }
      }
      this.nextCoinArcX += 20 + seededHash(arcStart * 0.37) * 14;
    }

    // Spawn 100m distance signposts
    while (this.nextSignpostX < this.nextGenerateX - 4) {
      const sx = this.nextSignpostX;
      this.props.push({
        x: sx,
        y: evaluateArcadeTerrainY(this.stageId, sx),
        kind: 'signpost',
        scale: 1,
        label: `${formatPersianNumber(sx)} متر`,
      });
      this.nextSignpostX += 100;
    }

    // Spawn iconic grounded regional landmarks every ~48-70m
    while (this.nextLandmarkX < this.nextGenerateX - 6) {
      const lx = this.nextLandmarkX;
      const h = seededHash(lx * 0.43);
      if (this.stageId === 'countryside') {
        this.props.push({
          x: lx,
          y: evaluateArcadeTerrainY(this.stageId, lx),
          kind: h > 0.42 ? 'teahouse' : 'guardrail',
          scale: 0.95 + h * 0.16,
          label: h > 0.42 ? 'قهوه‌خانه' : undefined,
        });
      } else if (this.stageId === 'desert') {
        this.props.push({
          x: lx,
          y: evaluateArcadeTerrainY(this.stageId, lx),
          kind: h > 0.48 ? 'pole' : 'palm',
          scale: 0.92 + h * 0.22,
        });
      } else if (this.stageId === 'tehran') {
        this.props.push({
          x: lx,
          y: evaluateArcadeTerrainY(this.stageId, lx),
          kind: h > 0.68 ? 'highway_sign' : 'streetlamp',
          scale: 1,
          label: h > 0.68 ? stage.signLabel : undefined,
        });
      } else if (this.stageId === 'forest') {
        this.props.push({
          x: lx,
          y: evaluateArcadeTerrainY(this.stageId, lx),
          kind: h > 0.45 ? 'cabin' : 'stage_sign',
          scale: 0.95 + h * 0.16,
          label: h <= 0.45 ? stage.signLabel : undefined,
        });
      }
      this.nextLandmarkX += 46 + seededHash(lx * 1.19) * 26;
    }

    // Spawn decorative foreground/midground grounded stage props
    while (this.nextPropX < this.nextGenerateX - 4) {
      const px = this.nextPropX;
      if (Math.abs(px) > 4.2 && Math.abs(px - 6.2) > 2.2) {
        const h = seededHash(px * 0.91);
        let kind: TerrainProp['kind'];
        if (this.stageId === 'countryside') {
          kind = h > 0.66 ? 'guardrail' : h > 0.32 ? 'tree' : 'bush';
        } else if (this.stageId === 'desert') {
          kind = h > 0.68 ? 'pole' : h > 0.40 ? 'palm' : h > 0.22 ? 'cactus' : 'rock';
        } else if (this.stageId === 'tehran') {
          kind = h > 0.44 ? 'streetlamp' : 'guardrail';
        } else if (this.stageId === 'forest') {
          kind = h > 0.56 ? 'tree' : h > 0.28 ? 'fern' : 'rock';
        } else {
          kind = h > 0.45 ? 'crater' : 'rock';
        }
        this.props.push({
          x: px,
          y: evaluateArcadeTerrainY(this.stageId, px),
          kind,
          scale: 0.78 + seededHash(px * 2.1) * 0.52,
        });
      }
      this.nextPropX += this.stageId === 'tehran' ? 11 + seededHash(px * 0.53) * 6 : 7.5 + seededHash(px * 0.53) * 9.5;
    }

    return added;
  }

  /**
   * Prunes far-behind collectibles & props to keep memory bounded during long runs.
   */
  public pruneBehind(minX: number): void {
    if (this.collectibles.length > 180) {
      this.collectibles = this.collectibles.filter((c) => c.x >= minX && !c.collected);
    }
    if (this.props.length > 160) {
      this.props = this.props.filter((p) => p.x >= minX);
    }
    if (this.points.length > 900) {
      const firstKeep = this.points.findIndex((p) => p.x >= minX);
      if (firstKeep > 80) {
        this.points = this.points.slice(firstKeep);
      }
    }
  }

  private pickCoinValue(_x: number): number {
    // Rebalanced economy: every road coin pickup is worth exactly 5 coins
    return 5;
  }
}

/**
 * Samples terrain height at an arbitrary world X coordinate via linear interpolation.
 */
export function sampleTerrainHeight(points: Vec2Point[], worldX: number): number {
  if (points.length === 0) return 0;
  if (worldX <= points[0].x) return points[0].y;
  const last = points[points.length - 1];
  if (worldX >= last.x) return last.y;

  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].x <= worldX) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const p0 = points[lo];
  const p1 = points[hi];
  const span = p1.x - p0.x;
  if (span <= 1e-6) return p0.y;
  const t = (worldX - p0.x) / span;
  return p0.y + (p1.y - p0.y) * t;
}

/**
 * Legacy fixed-track generator kept intact for Dev Physics Inspector test courses & unit tests.
 */
export function generateTerrainPoints(trackId: TrackId): Vec2Point[] {
  const stageMap: Record<TrackId, StageId> = {
    proving: 'countryside',
    whoops: 'desert',
    hillclimb: 'desert',
    tabletop: 'moon',
    droprig: 'countryside',
  };
  const points: Vec2Point[] = [];
  const step = 0.6;
  points.push({ x: -24, y: 8 });
  points.push({ x: -20, y: 3.5 });
  points.push({ x: -18, y: 0 });
  for (let x = -18 + step; x <= 180; x += step) {
    let y = 0;
    if (x > 10) {
      if (trackId === 'droprig') {
        y = 0;
      } else if (trackId === 'hillclimb') {
        const t = Math.min(1, (x - 10) / 135);
        y = 26 * Math.pow(t, 1.5);
      } else {
        y = evaluateArcadeTerrainY(stageMap[trackId], x);
      }
    }
    points.push({ x: Number(x.toFixed(3)), y: Number(y.toFixed(4)) });
  }
  return points;
}
