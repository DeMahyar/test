import * as planck from 'planck';
import { computeCombinedCoM, solveTwoBoneIK, type TwoBoneIKResult } from './ik';
import { STAGES, type StageId } from './stages';
import {
  EndlessTerrainStream,
  evaluateArcadeTerrainY,
  type CollectibleItem,
  type TerrainProp,
} from './terrain';
import type {
  ControlInput,
  GameEvent,
  GameOverReason,
  JointId,
  PhysicsConfig,
  TelemetrySnapshot,
  TrackId,
  Vec2Point,
} from './types';
import {
  createDetachedRiderBody,
  stepDetachedRiderBody,
  stepRiderVisualLeanRad,
  type DetachedRiderBody,
} from './riderMotion';
import {
  BIKE_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM,
  computeCalibratedRiderHipLocal,
} from '../assets/customSpriteProcessor';
import { formatPersianNumber } from '../utils/persian';

const CALIBRATED_SEAT_HIP = computeCalibratedRiderHipLocal(
  BIKE_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM
);

const BIKE_GROUP_INDEX = -1;
const WHEEL_RADIUS = 0.36;
const UPPER_ARM_LEN = 0.34;
const FOREARM_LEN = 0.32;
const THIGH_LEN = 0.42;
const SHIN_LEN = 0.40;

export interface JointWorldMarker {
  id: JointId;
  label: string;
  type: 'Prismatic' | 'DistanceSpring' | 'Revolute';
  anchorA: Vec2Point;
  anchorB: Vec2Point;
  axis?: Vec2Point;
}

export interface RagdollLimbTransform {
  start: Vec2Point;
  end: Vec2Point;
  angle: number;
  length: number;
}

export interface RenderSnapshot {
  stageId: StageId;
  chassisPos: Vec2Point;
  chassisAngle: number;
  frontForkPos: Vec2Point;
  frontForkAngle: number;
  frontWheelPos: Vec2Point;
  frontWheelAngle: number;
  rearSwingarmPos: Vec2Point;
  rearSwingarmAngle: number;
  rearWheelPos: Vec2Point;
  rearWheelAngle: number;

  // Key structural anchor points in world space
  tripleClampWorld: Vec2Point;
  forkCollarWorld: Vec2Point;
  handlebarGripWorld: Vec2Point;
  footpegWorld: Vec2Point;
  seatMountWorld: Vec2Point;
  swingarmPivotWorld: Vec2Point;
  rearShockTopWorld: Vec2Point;
  rearShockBottomWorld: Vec2Point;
  countershaftWorld: Vec2Point;
  exhaustTipWorld: Vec2Point;

  // Rider physical rigid bodies
  pelvisPos: Vec2Point;
  pelvisAngle: number;
  torsoPos: Vec2Point;
  torsoAngle: number;
  headPos: Vec2Point;
  headAngle: number;
  shoulderWorld: Vec2Point;
  hipWorld: Vec2Point;

  // IK limbs (mounted) or physical ragdoll limbs (crashed)
  armIK: TwoBoneIKResult;
  legIK: TwoBoneIKResult;
  crashed: boolean;
  /** Smooth visual lean angle (Canvas Y-down radians) strictly around Jamshid's seat/hip pivot. */
  riderVisualLeanRad: number;
  /** Independent 2D ragdoll-like tumble body spawned on crash / head-hit separation. */
  detachedRider: DetachedRiderBody | null;
  ragdollLimbs?: {
    upperArm: RagdollLimbTransform;
    forearm: RagdollLimbTransform;
    thigh: RagdollLimbTransform;
    shin: RagdollLimbTransform;
  };

  // World & gameplay state
  combinedComWorld: Vec2Point;
  chassisComWorld: Vec2Point;
  joints: JointWorldMarker[];
  frontTravelRatio: number;
  rearTravelRatio: number;
  frontSpringForceVec: Vec2Point;
  rearSpringForceVec: Vec2Point;
  frontGrounded: boolean;
  rearGrounded: boolean;
  chainPhase: number;
  terrain: Vec2Point[];
  collectibles: CollectibleItem[];
  props: TerrainProp[];
  rpmRatio: number;
  throttleActive: boolean;
}

export class MotorcycleWorld {
  private world!: planck.World;
  private config: PhysicsConfig;
  private stageId: StageId;
  private trackId: TrackId = 'proving';
  private terrainStream!: EndlessTerrainStream;
  private groundChunks: Array<{ maxX: number; fixture: planck.Fixture }> = [];

  // Bike rigid bodies
  private chassis!: planck.Body;
  private frontFork!: planck.Body;
  private frontWheel!: planck.Body;
  private rearSwingarm!: planck.Body;
  private rearWheel!: planck.Body;
  private groundBody!: planck.Body;

  // Rider rigid bodies
  private pelvis!: planck.Body;
  private torso!: planck.Body;
  private head!: planck.Body;
  private ragdollBodies: {
    upperArm: planck.Body;
    forearm: planck.Body;
    thigh: planck.Body;
    shin: planck.Body;
  } | null = null;

  // Bike joints
  private frontSliderJoint!: planck.PrismaticJoint;
  private frontSpringJoint!: planck.DistanceJoint;
  private frontAxleJoint!: planck.RevoluteJoint;
  private rearPivotJoint!: planck.RevoluteJoint;
  private rearShockJoint!: planck.DistanceJoint;
  private rearAxleJoint!: planck.RevoluteJoint;

  // Rider joints
  private seatSliderJoint: planck.PrismaticJoint | null = null;
  private seatSpringJoint: planck.DistanceJoint | null = null;
  private handSpringJoint: planck.DistanceJoint | null = null;
  private torsoHingeJoint!: planck.RevoluteJoint;
  private neckHingeJoint!: planck.RevoluteJoint;

  // Derived local geometry anchors
  private tripleClampLocal = planck.Vec2(0.42, 0.34);
  private handlebarLocal = planck.Vec2(0.35, 0.44);
  private footpegLocal = planck.Vec2(-0.10, -0.34);
  private seatMountLocal = planck.Vec2(-0.29, 0.18);
  private swingarmPivotLocal = planck.Vec2(-0.18, -0.25);
  private rearShockTopLocal = planck.Vec2(-0.27, 0.15);
  private countershaftLocal = planck.Vec2(-0.14, -0.22);
  private exhaustTipLocal = planck.Vec2(-0.62, 0.08);
  private rearShockClevisLocalOnSwingarm = planck.Vec2(-0.26, -0.07);
  private rearAxleLocalOnSwingarm = planck.Vec2(-0.58, -0.17);
  private forkAxisLocal = planck.Vec2(-0.438, 0.899);
  private frontAxleRestLocal = planck.Vec2(0.78, -0.45);
  private frontSpringRestLen = 0.88;
  private rearShockRestLen = 0.50;
  private readonly rearLeverRatio = 2.85;

  // Contact, fuel, stunts & runtime tracking
  private frontContacts = 0;
  private rearContacts = 0;
  private chassisContacts = 0;
  private headImpactQueued = false;
  private crashed = false;
  private gameOverReason: GameOverReason = null;

  private fuelPct = 100;
  private outOfFuelTimer = 0;
  private runCoins = 0;
  private stuntBonusCoins = 0;
  private maxDistanceM = 0;

  private airTimeSec = 0;
  private wheelieTimeSec = 0;
  private wheelieAwardedSec = 0;
  private flipsCount = 0;
  private cumulativeAirAngle = 0;
  private lastChassisAngle = 0;
  private wasGrounded = true;
  private prevVelY = 0;
  private smoothRpm = 0.12;
  private lastThrottleActive = false;
  private riderVisualLeanRad = 0;
  private prevForwardVelX = 0;
  private detachedRider: DetachedRiderBody | null = null;

  private spawnX = 0;
  private chainPhase = 0;
  private lastRearTorqueNm = 0;
  private lastFrontSpringForceN = 0;
  private lastRearSpringForceN = 0;
  private currentArmIK!: TwoBoneIKResult;
  private currentLegIK!: TwoBoneIKResult;
  private simTime = 0;
  private eventQueue: GameEvent[] = [];

  constructor(config: PhysicsConfig, stageOrTrack: StageId | TrackId = 'countryside') {
    this.config = { ...config };
    if (stageOrTrack === 'countryside' || stageOrTrack === 'desert' || stageOrTrack === 'moon') {
      this.stageId = stageOrTrack;
    } else {
      this.trackId = stageOrTrack;
      this.stageId = stageOrTrack === 'tabletop' ? 'moon' : stageOrTrack === 'whoops' || stageOrTrack === 'hillclimb' ? 'desert' : 'countryside';
    }
    this.rebuildWorld(0, 0);
  }

  public getStageId(): StageId {
    return this.stageId;
  }

  public getTrackId(): TrackId {
    return this.trackId;
  }

  public getConfig(): PhysicsConfig {
    return { ...this.config };
  }

  public getTerrain(): Vec2Point[] {
    return this.terrainStream.points;
  }

  public isCrashed(): boolean {
    return this.crashed;
  }

  public drainEvents(): GameEvent[] {
    if (this.eventQueue.length === 0) return [];
    const copy = this.eventQueue;
    this.eventQueue = [];
    return copy;
  }

  public setStage(stageId: StageId, nextConfig?: PhysicsConfig): void {
    this.stageId = stageId;
    if (nextConfig) {
      this.config = { ...nextConfig };
    }
    this.rebuildWorld(0, 0);
  }

  public setTrack(trackId: TrackId): void {
    this.trackId = trackId;
    const mapped: StageId =
      trackId === 'tabletop' ? 'moon' : trackId === 'whoops' || trackId === 'hillclimb' ? 'desert' : 'countryside';
    this.stageId = mapped;
    this.rebuildWorld(0, 0);
  }

  public reset(dropHeightM = 0): void {
    this.rebuildWorld(0, dropHeightM);
  }

  public updateConfig(next: PhysicsConfig, preservePose = true): void {
    const prev = this.config;
    this.config = { ...next };

    const geometryChanged =
      Math.abs(prev.forkRakeDeg - next.forkRakeDeg) > 0.01 ||
      Math.abs(prev.frontForkTravel - next.frontForkTravel) > 0.001 ||
      Math.abs(prev.rearSwingarmLimitDeg - next.rearSwingarmLimitDeg) > 0.01;

    if (geometryChanged || !preservePose) {
      this.rebuildWorld(0, 0);
      return;
    }

    this.world.setGravity(planck.Vec2(0, -next.gravity));
    this.applyMassAndCoM();
    this.applyLiveJointParameters();
  }

  private setBodyMass(
    body: planck.Body,
    mass: number,
    center: planck.Vec2,
    inertiaAboutCom: number
  ): void {
    const iOrigin = inertiaAboutCom + mass * (center.x * center.x + center.y * center.y);
    body.setMassData({
      mass,
      center,
      I: Math.max(0.01, iOrigin),
    });
  }

  private applyMassAndCoM(): void {
    const chassisI = this.config.chassisMass * 0.34;
    this.setBodyMass(
      this.chassis,
      this.config.chassisMass,
      planck.Vec2(this.config.comOffsetX, this.config.comOffsetY),
      chassisI
    );

    const pelvisMass = this.config.riderTotalMass * 0.24;
    const torsoMass = this.config.riderTotalMass * 0.58;
    const headMass = this.config.riderTotalMass * 0.18;

    this.setBodyMass(this.pelvis, pelvisMass, planck.Vec2(0, 0), pelvisMass * 0.05);
    this.setBodyMass(this.torso, torsoMass, planck.Vec2(0, 0.22), torsoMass * 0.12);
    this.setBodyMass(this.head, headMass, planck.Vec2(0, 0), headMass * 0.025);
  }

  private applyLiveJointParameters(): void {
    this.frontSpringJoint.setFrequency(this.config.frontForkFreq * 1.15);
    this.frontSpringJoint.setDampingRatio(this.config.frontForkDamping);

    this.rearShockJoint.setFrequency(this.config.rearShockFreq * this.rearLeverRatio);
    this.rearShockJoint.setDampingRatio(this.config.rearShockDamping);

    if (this.seatSpringJoint) {
      this.seatSpringJoint.setFrequency(this.config.seatSpringFreq);
      this.seatSpringJoint.setDampingRatio(this.config.seatSpringDamping);
    }

    for (let f = this.frontWheel.getFixtureList(); f; f = f.getNext()) {
      f.setFriction(this.config.wheelFriction);
    }
    for (let f = this.rearWheel.getFixtureList(); f; f = f.getNext()) {
      f.setFriction(this.config.wheelFriction);
    }
    this.frontWheel.setAngularDamping(this.config.wheelAngularDamping);
    this.rearWheel.setAngularDamping(this.config.wheelAngularDamping);
  }

  private appendTerrainFixture(pts: Vec2Point[]): void {
    if (pts.length < 2) return;
    const stage = STAGES[this.stageId];
    const verts = pts.map((p) => planck.Vec2(p.x, p.y));
    const fixture = this.groundBody.createFixture({
      shape: new planck.ChainShape(verts, false),
      friction: 1.15 * stage.gripMultiplier,
      restitution: 0.04,
      userData: { tag: 'terrain' },
    });
    this.groundChunks.push({
      maxX: pts[pts.length - 1].x,
      fixture,
    });
  }

  private ensureEndlessTerrainAhead(): void {
    const bikeX = this.chassis.getPosition().x;
    if (bikeX + 120 > this.terrainStream.getGeneratedMaxX()) {
      const added = this.terrainStream.ensureGeneratedTo(bikeX + 190);
      this.appendTerrainFixture(added);

      // Prune far-behind ground fixtures and props to maintain constant memory
      const pruneX = bikeX - 110;
      while (this.groundChunks.length > 4 && this.groundChunks[0].maxX < pruneX) {
        const old = this.groundChunks.shift();
        if (old) {
          this.groundBody.destroyFixture(old.fixture);
        }
      }
      this.terrainStream.pruneBehind(pruneX);
    }
  }

  private rebuildWorld(spawnX: number, dropHeightM: number): void {
    this.world = new planck.World({
      gravity: planck.Vec2(0, -this.config.gravity),
    });

    this.terrainStream = new EndlessTerrainStream(this.stageId);
    this.groundChunks = [];
    this.spawnX = spawnX;
    this.frontContacts = 0;
    this.rearContacts = 0;
    this.chassisContacts = 0;
    this.headImpactQueued = false;
    this.crashed = false;
    this.gameOverReason = null;
    this.ragdollBodies = null;

    this.fuelPct = 100;
    this.outOfFuelTimer = 0;
    this.runCoins = 0;
    this.stuntBonusCoins = 0;
    this.maxDistanceM = 0;

    this.airTimeSec = 0;
    this.wheelieTimeSec = 0;
    this.wheelieAwardedSec = 0;
    this.flipsCount = 0;
    this.cumulativeAirAngle = 0;
    this.lastChassisAngle = 0;
    this.wasGrounded = true;
    this.prevVelY = 0;
    this.smoothRpm = 0.12;
    this.lastThrottleActive = false;
    this.riderVisualLeanRad = 0;
    this.prevForwardVelX = 0;
    this.detachedRider = null;
    this.chainPhase = 0;
    this.simTime = 0;
    this.eventQueue = [];

    // 1. Static endless terrain body
    this.groundBody = this.world.createBody({ type: 'static' });
    this.appendTerrainFixture(this.terrainStream.points);

    const groundY = evaluateArcadeTerrainY(this.stageId, spawnX);
    const baseY = groundY + 0.88 + dropHeightM;

    // 2. Main Chassis Rigid Body
    this.chassis = this.world.createBody({
      type: 'dynamic',
      position: planck.Vec2(spawnX, baseY),
      angularDamping: 0.35,
      linearDamping: 0.05,
      userData: { tag: 'chassis' },
    });

    this.chassis.createFixture({
      shape: new planck.PolygonShape([
        planck.Vec2(-0.46, 0.18),
        planck.Vec2(-0.26, -0.34),
        planck.Vec2(0.18, -0.34),
        planck.Vec2(0.42, -0.18),
        planck.Vec2(0.45, 0.36),
      ]),
      density: 1.0,
      friction: 0.45,
      restitution: 0.05,
      filterGroupIndex: BIKE_GROUP_INDEX,
      userData: { tag: 'chassis' },
    });

    // 3. Front Telescopic Fork
    const rakeRad = (this.config.forkRakeDeg * Math.PI) / 180;
    this.forkAxisLocal = planck.Vec2(-Math.sin(rakeRad), Math.cos(rakeRad));
    const stanchionLength = 0.86;
    this.frontAxleRestLocal = planck.Vec2(
      this.tripleClampLocal.x - this.forkAxisLocal.x * stanchionLength,
      this.tripleClampLocal.y - this.forkAxisLocal.y * stanchionLength
    );
    this.frontSpringRestLen = stanchionLength;

    const frontAxleWorld = this.chassis.getWorldPoint(this.frontAxleRestLocal);
    this.frontFork = this.world.createBody({
      type: 'dynamic',
      position: frontAxleWorld,
      angularDamping: 0.2,
      linearDamping: 0.05,
      userData: { tag: 'frontFork' },
    });
    this.frontFork.createFixture({
      shape: new planck.BoxShape(0.05, 0.22, planck.Vec2(-0.08, 0.18), rakeRad),
      density: 1.0,
      friction: 0.2,
      filterGroupIndex: BIKE_GROUP_INDEX,
      userData: { tag: 'frontFork' },
    });
    this.setBodyMass(this.frontFork, 11.0, planck.Vec2(0, 0), 0.65);

    this.frontSliderJoint = this.world.createJoint(
      new planck.PrismaticJoint(
        {
          enableLimit: true,
          lowerTranslation: -0.01,
          upperTranslation: Math.min(0.28, this.config.frontForkTravel * 0.90),
          collideConnected: false,
        },
        this.chassis,
        this.frontFork,
        frontAxleWorld,
        this.forkAxisLocal
      )
    )!;

    const tripleClampWorld = this.chassis.getWorldPoint(this.tripleClampLocal);
    this.frontSpringJoint = this.world.createJoint(
      new planck.DistanceJoint(
        {
          length: this.frontSpringRestLen,
          frequencyHz: this.config.frontForkFreq * 1.22,
          dampingRatio: Math.min(0.95, this.config.frontForkDamping + 0.08),
          collideConnected: false,
        },
        this.chassis,
        this.frontFork,
        tripleClampWorld,
        frontAxleWorld
      )
    )!;

    this.frontWheel = this.world.createBody({
      type: 'dynamic',
      position: frontAxleWorld,
      angularDamping: this.config.wheelAngularDamping,
      linearDamping: 0.03,
      userData: { tag: 'frontWheel' },
    });
    this.frontWheel.createFixture({
      shape: new planck.CircleShape(WHEEL_RADIUS),
      density: 1.0,
      friction: this.config.wheelFriction,
      restitution: 0.08,
      filterGroupIndex: BIKE_GROUP_INDEX,
      userData: { tag: 'frontWheel' },
    });
    this.setBodyMass(this.frontWheel, 10.5, planck.Vec2(0, 0), 10.5 * WHEEL_RADIUS * WHEEL_RADIUS * 0.65);

    this.frontAxleJoint = this.world.createJoint(
      new planck.RevoluteJoint(
        {
          enableMotor: true,
          motorSpeed: 0,
          maxMotorTorque: 0,
          collideConnected: false,
        },
        this.frontFork,
        this.frontWheel,
        frontAxleWorld
      )
    )!;

    // 4. Rear Swingarm + Monoshock + Motorized Rear Wheel
    const swingarmPivotWorld = this.chassis.getWorldPoint(this.swingarmPivotLocal);
    this.rearSwingarm = this.world.createBody({
      type: 'dynamic',
      position: swingarmPivotWorld,
      angularDamping: 0.25,
      linearDamping: 0.05,
      userData: { tag: 'rearSwingarm' },
    });
    this.rearSwingarm.createFixture({
      shape: new planck.BoxShape(0.28, 0.045, planck.Vec2(-0.29, -0.085), 0.28),
      density: 1.0,
      friction: 0.3,
      filterGroupIndex: BIKE_GROUP_INDEX,
      userData: { tag: 'rearSwingarm' },
    });
    this.setBodyMass(this.rearSwingarm, 9.5, planck.Vec2(-0.30, -0.09), 0.55);

    const maxSwingRad = (this.config.rearSwingarmLimitDeg * Math.PI) / 180;
    this.rearPivotJoint = this.world.createJoint(
      new planck.RevoluteJoint(
        {
          enableLimit: true,
          lowerAngle: -maxSwingRad,
          upperAngle: 0.14,
          collideConnected: false,
        },
        this.chassis,
        this.rearSwingarm,
        swingarmPivotWorld
      )
    )!;

    const rearShockTopWorld = this.chassis.getWorldPoint(this.rearShockTopLocal);
    const rearShockBottomWorld = this.rearSwingarm.getWorldPoint(
      this.rearShockClevisLocalOnSwingarm
    );
    this.rearShockRestLen = planck.Vec2.distance(rearShockTopWorld, rearShockBottomWorld);

    this.rearShockJoint = this.world.createJoint(
      new planck.DistanceJoint(
        {
          length: this.rearShockRestLen,
          frequencyHz: this.config.rearShockFreq * this.rearLeverRatio,
          dampingRatio: this.config.rearShockDamping,
          collideConnected: false,
        },
        this.chassis,
        this.rearSwingarm,
        rearShockTopWorld,
        rearShockBottomWorld
      )
    )!;

    const rearAxleWorld = this.rearSwingarm.getWorldPoint(this.rearAxleLocalOnSwingarm);
    this.rearWheel = this.world.createBody({
      type: 'dynamic',
      position: rearAxleWorld,
      angularDamping: this.config.wheelAngularDamping,
      linearDamping: 0.03,
      userData: { tag: 'rearWheel' },
    });
    this.rearWheel.createFixture({
      shape: new planck.CircleShape(WHEEL_RADIUS),
      density: 1.0,
      friction: this.config.wheelFriction,
      restitution: 0.08,
      filterGroupIndex: BIKE_GROUP_INDEX,
      userData: { tag: 'rearWheel' },
    });
    this.setBodyMass(this.rearWheel, 11.5, planck.Vec2(0, 0), 11.5 * WHEEL_RADIUS * WHEEL_RADIUS * 0.68);

    this.rearAxleJoint = this.world.createJoint(
      new planck.RevoluteJoint(
        {
          enableMotor: true,
          motorSpeed: 0,
          maxMotorTorque: 0,
          collideConnected: false,
        },
        this.rearSwingarm,
        this.rearWheel,
        rearAxleWorld
      )
    )!;

    // 5. Composite Rider Rigid Bodies (Pelvis + Torso + Expressive Bobbing Head)
    const seatWorld = this.chassis.getWorldPoint(this.seatMountLocal);
    const pelvisStart = planck.Vec2(seatWorld.x, seatWorld.y + 0.12);

    this.pelvis = this.world.createBody({
      type: 'dynamic',
      position: pelvisStart,
      angularDamping: 2.0,
      linearDamping: 0.3,
      userData: { tag: 'pelvis' },
    });
    this.pelvis.createFixture({
      shape: new planck.CircleShape(0.11),
      density: 1.0,
      friction: 0.4,
      filterGroupIndex: BIKE_GROUP_INDEX,
      userData: { tag: 'pelvis' },
    });

    this.seatSliderJoint = this.world.createJoint(
      new planck.PrismaticJoint(
        {
          enableLimit: true,
          lowerTranslation: -0.08,
          upperTranslation: 0.22,
          collideConnected: false,
        },
        this.chassis,
        this.pelvis,
        pelvisStart,
        planck.Vec2(0.12, 0.99)
      )
    )!;

    this.seatSpringJoint = this.world.createJoint(
      new planck.DistanceJoint(
        {
          length: 0.14,
          frequencyHz: this.config.seatSpringFreq,
          dampingRatio: this.config.seatSpringDamping,
          collideConnected: false,
        },
        this.chassis,
        this.pelvis,
        seatWorld,
        pelvisStart
      )
    )!;

    this.torso = this.world.createBody({
      type: 'dynamic',
      position: planck.Vec2(pelvisStart.x, pelvisStart.y + 0.04),
      angle: -0.22,
      angularDamping: 1.4,
      linearDamping: 0.15,
      userData: { tag: 'torso' },
    });
    this.torso.createFixture({
      shape: new planck.BoxShape(0.11, 0.24, planck.Vec2(0, 0.24), 0),
      density: 1.0,
      friction: 0.4,
      filterGroupIndex: BIKE_GROUP_INDEX,
      userData: { tag: 'torso' },
    });

    this.torsoHingeJoint = this.world.createJoint(
      new planck.RevoluteJoint(
        {
          enableLimit: true,
          lowerAngle: -0.68,
          upperAngle: 0.68,
          enableMotor: true,
          motorSpeed: 0,
          maxMotorTorque: 260,
          collideConnected: false,
        },
        this.pelvis,
        this.torso,
        pelvisStart
      )
    )!;

    const shoulderWorld = this.torso.getWorldPoint(planck.Vec2(0.03, 0.44));
    const handlebarWorld = this.chassis.getWorldPoint(this.handlebarLocal);
    const barDist = planck.Vec2.distance(shoulderWorld, handlebarWorld);
    this.handSpringJoint = this.world.createJoint(
      new planck.DistanceJoint(
        {
          length: Math.min(barDist, UPPER_ARM_LEN + FOREARM_LEN - 0.08),
          frequencyHz: 2.2,
          dampingRatio: 0.65,
          collideConnected: false,
        },
        this.chassis,
        this.torso,
        handlebarWorld,
        shoulderWorld
      )
    )!;

    const neckWorld = this.torso.getWorldPoint(planck.Vec2(0.02, 0.54));
    this.head = this.world.createBody({
      type: 'dynamic',
      position: planck.Vec2(neckWorld.x, neckWorld.y + 0.11),
      angularDamping: 1.4,
      linearDamping: 0.08,
      userData: { tag: 'head' },
    });
    this.head.createFixture({
      shape: new planck.CircleShape(0.145),
      density: 1.0,
      friction: 0.5,
      restitution: 0.15,
      filterGroupIndex: BIKE_GROUP_INDEX,
      userData: { tag: 'head' },
    });

    this.neckHingeJoint = this.world.createJoint(
      new planck.RevoluteJoint(
        {
          enableLimit: true,
          lowerAngle: -0.46,
          upperAngle: 0.48,
          enableMotor: true,
          motorSpeed: 0,
          maxMotorTorque: 24,
          collideConnected: false,
        },
        this.torso,
        this.head,
        neckWorld
      )
    )!;

    this.applyMassAndCoM();
    this.applyLiveJointParameters();

    // Contact listeners for traction & Driver Down head impact
    this.world.on('begin-contact', (contact) => {
      const tagA = (contact.getFixtureA().getUserData() as { tag?: string } | null)?.tag;
      const tagB = (contact.getFixtureB().getUserData() as { tag?: string } | null)?.tag;
      if ((tagA === 'frontWheel' && tagB === 'terrain') || (tagB === 'frontWheel' && tagA === 'terrain')) {
        this.frontContacts++;
      }
      if ((tagA === 'rearWheel' && tagB === 'terrain') || (tagB === 'rearWheel' && tagA === 'terrain')) {
        this.rearContacts++;
      }
      if ((tagA === 'chassis' && tagB === 'terrain') || (tagB === 'chassis' && tagA === 'terrain')) {
        this.chassisContacts++;
      }
      if ((tagA === 'head' && tagB === 'terrain') || (tagB === 'head' && tagA === 'terrain')) {
        if (this.simTime > 0.35 && !this.crashed) {
          this.headImpactQueued = true;
        }
      }
    });

    this.world.on('end-contact', (contact) => {
      const tagA = (contact.getFixtureA().getUserData() as { tag?: string } | null)?.tag;
      const tagB = (contact.getFixtureB().getUserData() as { tag?: string } | null)?.tag;
      if ((tagA === 'frontWheel' && tagB === 'terrain') || (tagB === 'frontWheel' && tagA === 'terrain')) {
        this.frontContacts = Math.max(0, this.frontContacts - 1);
      }
      if ((tagA === 'rearWheel' && tagB === 'terrain') || (tagB === 'rearWheel' && tagA === 'terrain')) {
        this.rearContacts = Math.max(0, this.rearContacts - 1);
      }
      if ((tagA === 'chassis' && tagB === 'terrain') || (tagB === 'chassis' && tagA === 'terrain')) {
        this.chassisContacts = Math.max(0, this.chassisContacts - 1);
      }
    });

    this.updateIKSolutions();
  }

  public triggerRagdollBailout(): void {
    if (this.crashed) return;
    this.crashed = true;
    if (!this.gameOverReason) {
      this.gameOverReason = 'DRIVER_DOWN';
    }

    const headPos = this.head.getPosition();
    this.eventQueue.push({
      type: 'driverDown',
      x: headPos.x,
      y: headPos.y,
      label: 'کله کردی!',
    });

    // Spawn detached 2D crash body cleanly above road at Jamshid's body world position
    const seatHipWorld = this.chassis.getWorldPoint(
      planck.Vec2(CALIBRATED_SEAT_HIP.hipLocalX, CALIBRATED_SEAT_HIP.hipLocalY)
    );
    const bikeVel = this.chassis.getLinearVelocity();
    const groundYAtSpawn = evaluateArcadeTerrainY(this.stageId, seatHipWorld.x);
    this.detachedRider = createDetachedRiderBody(
      seatHipWorld.x,
      seatHipWorld.y,
      bikeVel.x,
      bikeVel.y,
      this.chassis.getAngle() - this.riderVisualLeanRad,
      this.chassis.getAngularVelocity(),
      groundYAtSpawn
    );

    if (this.seatSliderJoint) {
      this.world.destroyJoint(this.seatSliderJoint);
      this.seatSliderJoint = null;
    }
    if (this.seatSpringJoint) {
      this.world.destroyJoint(this.seatSpringJoint);
      this.seatSpringJoint = null;
    }
    if (this.handSpringJoint) {
      this.world.destroyJoint(this.handSpringJoint);
      this.handSpringJoint = null;
    }

    this.torsoHingeJoint.setMaxMotorTorque(6);
    this.torsoHingeJoint.setMotorSpeed(0);
    this.neckHingeJoint.setMaxMotorTorque(3);
    this.neckHingeJoint.setMotorSpeed(0);

    const shoulder = this.torso.getWorldPoint(planck.Vec2(0.03, 0.44));
    const hip = this.pelvis.getWorldPoint(planck.Vec2(0, 0));
    const riderVel = this.torso.getLinearVelocity();

    const makeLimb = (start: Vec2Point, end: Vec2Point, mass: number, radius: number): planck.Body => {
      const mid = planck.Vec2((start.x + end.x) * 0.5, (start.y + end.y) * 0.5);
      const len = Math.max(0.1, Math.hypot(end.x - start.x, end.y - start.y));
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const body = this.world.createBody({
        type: 'dynamic',
        position: mid,
        angle,
        linearVelocity: riderVel.clone(),
        angularDamping: 0.6,
        linearDamping: 0.1,
      });
      body.createFixture({
        shape: new planck.BoxShape(len * 0.48, radius),
        density: 1.0,
        friction: 0.6,
        restitution: 0.15,
        filterGroupIndex: BIKE_GROUP_INDEX,
      });
      this.setBodyMass(body, mass, planck.Vec2(0, 0), (mass * len * len) / 12);
      return body;
    };

    const upperArm = makeLimb(shoulder, this.currentArmIK.midPoint, 3.2, 0.055);
    const forearm = makeLimb(this.currentArmIK.midPoint, this.currentArmIK.endPoint, 2.4, 0.048);
    const thigh = makeLimb(hip, this.currentLegIK.midPoint, 6.2, 0.07);
    const shin = makeLimb(this.currentLegIK.midPoint, this.currentLegIK.endPoint, 4.4, 0.055);

    this.world.createJoint(
      new planck.RevoluteJoint(
        { enableLimit: true, lowerAngle: -1.8, upperAngle: 1.4, collideConnected: false },
        this.torso,
        upperArm,
        planck.Vec2(shoulder.x, shoulder.y)
      )
    );
    this.world.createJoint(
      new planck.RevoluteJoint(
        { enableLimit: true, lowerAngle: -0.1, upperAngle: 2.3, collideConnected: false },
        upperArm,
        forearm,
        planck.Vec2(this.currentArmIK.midPoint.x, this.currentArmIK.midPoint.y)
      )
    );
    this.world.createJoint(
      new planck.RevoluteJoint(
        { enableLimit: true, lowerAngle: -1.4, upperAngle: 1.5, collideConnected: false },
        this.pelvis,
        thigh,
        planck.Vec2(hip.x, hip.y)
      )
    );
    this.world.createJoint(
      new planck.RevoluteJoint(
        { enableLimit: true, lowerAngle: -2.2, upperAngle: 0.1, collideConnected: false },
        thigh,
        shin,
        planck.Vec2(this.currentLegIK.midPoint.x, this.currentLegIK.midPoint.y)
      )
    );

    this.ragdollBodies = { upperArm, forearm, thigh, shin };
  }

  public step(dt: number, input: ControlInput): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 1 / 30);
    this.simTime += safeDt;

    if (this.headImpactQueued) {
      this.headImpactQueued = false;
      this.triggerRagdollBailout();
    }

    // Check inverted chassis crush onto driver
    if (!this.crashed && this.simTime > 0.5 && this.chassisContacts > 0) {
      let deg = ((this.chassis.getAngle() * 180) / Math.PI) % 360;
      if (deg > 180) deg -= 360;
      if (deg < -180) deg += 360;
      if (Math.abs(deg) > 132) {
        this.triggerRagdollBailout();
      }
    }

    const frontGrounded = this.frontContacts > 0;
    const rearGrounded = this.rearContacts > 0;
    const anyGrounded = frontGrounded || rearGrounded;
    const hasFuel = this.fuelPct > 0.05;
    const activeRun = !this.crashed && this.gameOverReason === null;

    // 1. Fuel drain & Out-of-Fuel coasting countdown (3.0s grace period)
    if (activeRun) {
      const drainRate = input.throttle > 0.05 ? 4.1 : 2.55;
      this.fuelPct = Math.max(0, this.fuelPct - drainRate * safeDt);

      if (this.fuelPct <= 0.05) {
        this.outOfFuelTimer += safeDt;
        if (this.outOfFuelTimer >= 3.0) {
          this.gameOverReason = 'OUT_OF_FUEL';
        }
      } else {
        this.outOfFuelTimer = 0;
      }
    }

    const effectiveThrottle = activeRun && hasFuel ? input.throttle : 0;
    const effectiveBrake = activeRun ? input.brake : 0;
    this.lastThrottleActive = effectiveThrottle > 0.05;

    // Arcade dual-action pitch: Gas -> nose UP / Backflip (-1), Brake -> nose DOWN / Frontflip (+1)
    let effectiveLean = input.lean;
    if (Math.abs(effectiveLean) < 0.01 && activeRun) {
      if (effectiveThrottle > 0.05 && effectiveBrake < 0.05) {
        effectiveLean = -1.0 * effectiveThrottle; // Gas -> nose up / backflip (CCW on screen)
      } else if (effectiveBrake > 0.05 && effectiveThrottle < 0.05) {
        effectiveLean = 1.0 * effectiveBrake; // Brake -> nose down / frontflip (CW on screen)
      }
    }

    // Keep chassis angular damping low in mid-air so 360° flips complete smoothly without sluggishness
    this.chassis.setAngularDamping(anyGrounded ? 0.36 : 0.08);

    // 2. Drivetrain & Arcade Torque
    if (activeRun) {
      if (effectiveThrottle > 0.01) {
        const targetOmega = -this.config.maxWheelSpeed * effectiveThrottle;
        const torque = this.config.rearMotorTorque * effectiveThrottle;
        this.rearAxleJoint.setMotorSpeed(targetOmega);
        this.rearAxleJoint.setMaxMotorTorque(torque);
        this.frontAxleJoint.setMotorSpeed(0);
        this.frontAxleJoint.setMaxMotorTorque(2);
        this.lastRearTorqueNm = torque;
      } else if (effectiveBrake > 0.01) {
        const vx = this.chassis.getLinearVelocity().x;
        if (vx > 0.8) {
          this.rearAxleJoint.setMotorSpeed(0);
          this.rearAxleJoint.setMaxMotorTorque(this.config.rearMotorTorque * 0.72 * effectiveBrake);
          this.frontAxleJoint.setMotorSpeed(0);
          this.frontAxleJoint.setMaxMotorTorque(this.config.rearMotorTorque * 0.92 * effectiveBrake);
          this.lastRearTorqueNm = -this.config.rearMotorTorque * 0.72 * effectiveBrake;
        } else if (hasFuel) {
          // Reverse gear when stopped (if fuel remains)
          this.rearAxleJoint.setMotorSpeed(15 * effectiveBrake);
          this.rearAxleJoint.setMaxMotorTorque(this.config.rearMotorTorque * 0.5 * effectiveBrake);
          this.frontAxleJoint.setMotorSpeed(0);
          this.frontAxleJoint.setMaxMotorTorque(2);
          this.lastRearTorqueNm = -this.config.rearMotorTorque * 0.5 * effectiveBrake;
        } else {
          this.rearAxleJoint.setMotorSpeed(0);
          this.rearAxleJoint.setMaxMotorTorque(4);
          this.frontAxleJoint.setMaxMotorTorque(4);
          this.lastRearTorqueNm = 0;
        }
      } else {
        // Freewheel coasting (crucial when coasting out of fuel into a fuel can!)
        this.rearAxleJoint.setMotorSpeed(0);
        this.rearAxleJoint.setMaxMotorTorque(3);
        this.frontAxleJoint.setMotorSpeed(0);
        this.frontAxleJoint.setMaxMotorTorque(1.5);
        this.lastRearTorqueNm = 0;
      }

      // 3. Rider Torso PD Servo & Expressive Bobbing Head
      const maxLeanRad = (this.config.maxLeanDeg * Math.PI) / 180;
      const targetTorsoAngle = -effectiveLean * maxLeanRad;
      const torsoErr = targetTorsoAngle - this.torsoHingeJoint.getJointAngle();
      this.torsoHingeJoint.setMotorSpeed(Math.max(-9, Math.min(9, torsoErr * 10.5)));
      this.torsoHingeJoint.setMaxMotorTorque(260);

      // Expressive springy head bob (softer neck motor so head visibly nods over crests!)
      const headErr = -this.neckHingeJoint.getJointAngle();
      this.neckHingeJoint.setMotorSpeed(Math.max(-5, Math.min(5, headErr * 5.8)));
      this.neckHingeJoint.setMaxMotorTorque(22);

      if (this.seatSpringJoint) {
        this.seatSpringJoint.setLength(input.pump ? 0.05 : 0.14);
      }

      // Weight-shift & mid-air flip pitch control torque (Planck Y-up: +torque = CCW on screen = Backflip)
      if (Math.abs(effectiveLean) > 0.01) {
        const mult = anyGrounded ? 0.85 : effectiveLean < 0 ? 1.95 : 1.85;
        this.chassis.applyTorque(-effectiveLean * this.config.leanTorque * mult, true);

        const omega = this.chassis.getAngularVelocity();
        if (!anyGrounded && Math.abs(omega) > 8.4) {
          this.chassis.setAngularVelocity(Math.sign(omega) * 8.4);
        }
      } else if (!anyGrounded) {
        // Gentle mid-air rotational stability without killing flip momentum
        this.chassis.applyTorque(-this.chassis.getAngularVelocity() * 3.5, true);
      }

      if (input.pump && anyGrounded) {
        const vel = this.chassis.getLinearVelocity();
        if (vel.y < 1.8) {
          this.chassis.applyForceToCenter(planck.Vec2(0, this.config.chassisMass * 12), true);
        }
      }
    } else {
      this.rearAxleJoint.setMaxMotorTorque(3);
      this.frontAxleJoint.setMaxMotorTorque(3);
      this.lastRearTorqueNm = 0;
    }

    // 4. Step Box2D World with high solver iterations so front fork & wheel joints never separate
    const prevVy = this.chassis.getLinearVelocity().y;
    this.world.step(safeDt, 16, 12);
    this.enforceFrontWheelConstraint();

    // 4B. Update Jamshid's seat-pivot inertia lean (while mounted) or detached 2D tumble physics (when crashed)
    const curVelX = this.chassis.getLinearVelocity().x;
    const forwardAccel = (curVelX - this.prevForwardVelX) / safeDt;
    this.prevForwardVelX = curVelX;
    if (!this.crashed) {
      this.riderVisualLeanRad = stepRiderVisualLeanRad({
        throttle: effectiveThrottle,
        brake: effectiveBrake,
        grounded: anyGrounded,
        forwardAccelMps2: forwardAccel,
        currentLeanRad: this.riderVisualLeanRad,
        dt: safeDt,
      });
    } else if (this.detachedRider?.active) {
      stepDetachedRiderBody(
        this.detachedRider,
        safeDt,
        this.config.gravity,
        (wx) => evaluateArcadeTerrainY(this.stageId, wx)
      );
    }

    // 5. Stream endless terrain ahead of motorcycle
    this.ensureEndlessTerrainAhead();

    // 6. Advance chain phase & smooth RPM needle readout
    const wheelOmega = Math.abs(this.rearWheel.getAngularVelocity());
    this.chainPhase += this.rearWheel.getAngularVelocity() * safeDt * WHEEL_RADIUS;
    const targetRpm = !activeRun || !hasFuel
      ? 0.04
      : Math.min(1, 0.12 + effectiveThrottle * 0.42 + (wheelOmega / Math.max(15, this.config.maxWheelSpeed)) * 0.56);
    this.smoothRpm += (targetRpm - this.smoothRpm) * (1 - Math.exp(-safeDt * 11));

    // 7. Distance tracking
    const dist = Math.max(0, this.chassis.getPosition().x - this.spawnX);
    if (dist > this.maxDistanceM) {
      this.maxDistanceM = dist;
    }

    // 8. Landing impact, Airtime, Flips & Wheelie stunt detection
    const chassisPos = this.chassis.getPosition();
    const chassisAngle = this.chassis.getAngle();

    if (anyGrounded && !this.wasGrounded) {
      // Just touched down from a jump!
      const impactSpeed = Math.max(0, -prevVy);
      if (impactSpeed > 2.6) {
        this.eventQueue.push({
          type: 'landing',
          x: chassisPos.x,
          y: chassisPos.y - 0.55,
          intensity: Math.min(1, (impactSpeed - 2.2) / 9),
        });
      }
      if (!this.crashed && this.airTimeSec >= 1.2) {
        const airBonus = Math.min(2500, Math.round(this.airTimeSec * 800 / 100) * 100);
        this.runCoins += airBonus;
        this.stuntBonusCoins += airBonus;
        this.eventQueue.push({
          type: 'stunt',
          x: chassisPos.x,
          y: chassisPos.y + 1.1,
          label: `پرواز بلند! +${formatPersianNumber(airBonus)}`,
          value: airBonus,
        });
      }
      this.airTimeSec = 0;
      this.cumulativeAirAngle = 0;
    }

    if (!anyGrounded && activeRun) {
      this.airTimeSec += safeDt;
      const dAngle = chassisAngle - this.lastChassisAngle;
      this.cumulativeAirAngle += dAngle;

      if (Math.abs(this.cumulativeAirAngle) >= Math.PI * 1.82) {
        const isBackflip = this.cumulativeAirAngle > 0; // CCW (+angle) = backflip in Y-up facing +X
        this.flipsCount += 1;
        this.cumulativeAirAngle = 0;
        const bonus = 1000;
        this.runCoins += bonus;
        this.stuntBonusCoins += bonus;
        this.eventQueue.push({
          type: 'stunt',
          x: chassisPos.x,
          y: chassisPos.y + 1.25,
          label: isBackflip
            ? `پشتک! +${formatPersianNumber(bonus)}`
            : `وارو! +${formatPersianNumber(bonus)}`,
          value: bonus,
        });
      }
    }

    // Wheelie streak detection (rear wheel grounded, front wheel lifted, moving forward)
    if (activeRun && rearGrounded && !frontGrounded && this.chassis.getLinearVelocity().x > 2.2) {
      this.wheelieTimeSec += safeDt;
      if (this.wheelieTimeSec - this.wheelieAwardedSec >= 2.0) {
        this.wheelieAwardedSec = this.wheelieTimeSec;
        const bonus = 500;
        this.runCoins += bonus;
        this.stuntBonusCoins += bonus;
        this.eventQueue.push({
          type: 'stunt',
          x: chassisPos.x,
          y: chassisPos.y + 1.15,
          label: `تک‌چرخ! +${formatPersianNumber(bonus)}`,
          value: bonus,
        });
      }
    } else {
      this.wheelieTimeSec = 0;
      this.wheelieAwardedSec = 0;
    }

    this.wasGrounded = anyGrounded;
    this.lastChassisAngle = chassisAngle;
    this.prevVelY = prevVy;

    // 9. Collectibles Collision (Coins & Red Fuel Canisters)
    this.checkCollectibles();

    // 10. Spring reaction forces for diagnostics
    const frontAnchorA = this.chassis.getWorldPoint(this.tripleClampLocal);
    const frontAnchorB = this.frontFork.getPosition();
    const frontDeflection = Math.max(0, this.frontSpringRestLen - planck.Vec2.distance(frontAnchorA, frontAnchorB));
    const frontK = 14.5 * Math.pow(2 * Math.PI * this.config.frontForkFreq, 2);
    this.lastFrontSpringForceN = frontK * frontDeflection;

    const rearAnchorA = this.chassis.getWorldPoint(this.rearShockTopLocal);
    const rearAnchorB = this.rearSwingarm.getWorldPoint(this.rearShockClevisLocalOnSwingarm);
    const rearDeflection = Math.max(0, this.rearShockRestLen - planck.Vec2.distance(rearAnchorA, rearAnchorB));
    const rearK = 15.0 * Math.pow(2 * Math.PI * this.config.rearShockFreq * this.rearLeverRatio, 2);
    this.lastRearSpringForceN = rearK * rearDeflection;

    // 11. Analytical 2-Bone IK
    this.updateIKSolutions();
  }

  /**
   * Prevents Box2D constraint slop from ever letting the front fork or front wheel
   * separate/float away from the telescopic stanchion during violent upside-down crashes.
   */
  private enforceFrontWheelConstraint(): void {
    const restWorld = this.chassis.getWorldPoint(this.frontAxleRestLocal);
    const axisWorld = this.chassis.getWorldVector(this.forkAxisLocal);
    const forkPos = this.frontFork.getPosition();

    const dx = forkPos.x - restWorld.x;
    const dy = forkPos.y - restWorld.y;
    const along = dx * axisWorld.x + dy * axisWorld.y;
    const maxTravel = Math.min(0.28, this.config.frontForkTravel * 0.92);
    const clampedAlong = Math.max(-0.015, Math.min(maxTravel, along));

    const targetForkX = restWorld.x + axisWorld.x * clampedAlong;
    const targetForkY = restWorld.y + axisWorld.y * clampedAlong;
    const forkDrift = Math.hypot(forkPos.x - targetForkX, forkPos.y - targetForkY);

    if (forkDrift > 0.008) {
      this.frontFork.setTransform(planck.Vec2(targetForkX, targetForkY), this.chassis.getAngle());
    }

    const clampedForkPos = this.frontFork.getPosition();
    const wheelPos = this.frontWheel.getPosition();
    const axleDrift = Math.hypot(wheelPos.x - clampedForkPos.x, wheelPos.y - clampedForkPos.y);
    if (axleDrift > 0.01) {
      this.frontWheel.setTransform(
        planck.Vec2(clampedForkPos.x, clampedForkPos.y),
        this.frontWheel.getAngle()
      );
    }
  }

  private checkCollectibles(): void {
    const cPos = this.chassis.getPosition();
    const fPos = this.frontWheel.getPosition();
    const rPos = this.rearWheel.getPosition();
    const tPos = this.torso.getPosition();

    const list = this.terrainStream.collectibles;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (item.collected) continue;
      if (Math.abs(item.x - cPos.x) > 3.0) continue;

      const pickupR = item.kind === 'fuel' ? 1.05 : 0.92;
      const rSq = pickupR * pickupR;

      const hit =
        distSq(item.x, item.y, cPos.x, cPos.y) < rSq ||
        distSq(item.x, item.y, fPos.x, fPos.y) < rSq * 0.72 ||
        distSq(item.x, item.y, rPos.x, rPos.y) < rSq * 0.72 ||
        distSq(item.x, item.y, tPos.x, tPos.y) < rSq * 0.82;

      if (hit) {
        item.collected = true;
        if (item.kind === 'fuel') {
          this.fuelPct = 100;
          this.outOfFuelTimer = 0;
          this.eventQueue.push({
            type: 'fuel',
            x: item.x,
            y: item.y,
            label: 'بنزین پر شد!',
            value: 100,
          });
        } else {
          this.runCoins += item.value;
          this.eventQueue.push({
            type: 'coin',
            x: item.x,
            y: item.y,
            label: `+${formatPersianNumber(item.value)}`,
            value: item.value,
          });
        }
      }
    }
  }

  private updateIKSolutions(): void {
    const shoulder = this.torso.getWorldPoint(planck.Vec2(0.03, 0.44));
    const handlebar = this.chassis.getWorldPoint(this.handlebarLocal);
    const hip = this.pelvis.getWorldPoint(planck.Vec2(0.01, -0.02));
    const footpeg = this.chassis.getWorldPoint(this.footpegLocal);

    this.currentArmIK = solveTwoBoneIK(
      { x: shoulder.x, y: shoulder.y },
      { x: handlebar.x, y: handlebar.y },
      UPPER_ARM_LEN,
      FOREARM_LEN,
      -1
    );
    this.currentLegIK = solveTwoBoneIK(
      { x: hip.x, y: hip.y },
      { x: footpeg.x, y: footpeg.y },
      THIGH_LEN,
      SHIN_LEN,
      1
    );
  }

  private getCompositeCoM(): Vec2Point {
    const bodies = [
      this.chassis,
      this.frontFork,
      this.frontWheel,
      this.rearSwingarm,
      this.rearWheel,
      this.pelvis,
      this.torso,
      this.head,
    ];
    const com = computeCombinedCoM(
      bodies.map((b) => {
        const c = b.getWorldCenter();
        return { x: c.x, y: c.y, mass: b.getMass() };
      })
    );
    return { x: com.x, y: com.y };
  }

  public getTelemetry(): TelemetrySnapshot {
    const vel = this.chassis.getLinearVelocity();
    const speedMps = Math.hypot(vel.x, vel.y);
    const speedKmh = speedMps * 3.6;

    let pitchDeg = ((this.chassis.getAngle() * 180) / Math.PI) % 360;
    if (pitchDeg > 180) pitchDeg -= 360;
    if (pitchDeg < -180) pitchDeg += 360;

    const frontTrans = this.frontSliderJoint.getJointTranslation();
    const frontTravelPct = Math.min(
      100,
      Math.max(0, (frontTrans / Math.max(0.05, this.config.frontForkTravel)) * 100)
    );

    const maxSwingRad = (this.config.rearSwingarmLimitDeg * Math.PI) / 180;
    const rearAngle = this.rearPivotJoint.getJointAngle();
    const rearTravelPct = Math.min(
      100,
      Math.max(0, ((0.14 - rearAngle) / (0.14 + maxSwingRad)) * 100)
    );

    const riderLeanDeg = -((this.torsoHingeJoint.getJointAngle() * 180) / Math.PI);
    const comWorld = this.getCompositeCoM();
    const comLocal = this.chassis.getLocalPoint(planck.Vec2(comWorld.x, comWorld.y));

    let seatCompressionPct = 0;
    if (this.seatSliderJoint) {
      const seatTrans = this.seatSliderJoint.getJointTranslation();
      seatCompressionPct = Math.min(100, Math.max(0, ((0.22 - seatTrans) / 0.30) * 100));
    }

    return {
      speedKmh,
      rpmRatio: this.smoothRpm,
      boostSpeedRatio: Math.min(1, speedKmh / 92),
      pitchDeg,
      frontTravelPct,
      rearTravelPct,
      frontGrounded: this.frontContacts > 0,
      rearGrounded: this.rearContacts > 0,
      riderLeanDeg,
      combinedComLocalX: comLocal.x,
      airTimeSec: this.airTimeSec,
      flipsCount: this.flipsCount,
      distanceM: Math.max(0, this.chassis.getPosition().x - this.spawnX),
      maxDistanceM: this.maxDistanceM,
      fuelPct: this.fuelPct,
      outOfFuelTimer: this.outOfFuelTimer,
      runCoins: this.runCoins,
      stuntBonusCoins: this.stuntBonusCoins,
      crashed: this.crashed,
      gameOverReason: this.gameOverReason,
      elbowAngleDeg: this.currentArmIK.bendAngleDeg,
      kneeAngleDeg: this.currentLegIK.bendAngleDeg,
      rearTorqueNm: this.lastRearTorqueNm,
      frontSpringForceN: this.lastFrontSpringForceN,
      rearSpringForceN: this.lastRearSpringForceN,
      seatCompressionPct,
    };
  }

  public getRenderSnapshot(): RenderSnapshot {
    const tripleClampWorld = this.chassis.getWorldPoint(this.tripleClampLocal);
    const handlebarGripWorld = this.chassis.getWorldPoint(this.handlebarLocal);
    const footpegWorld = this.chassis.getWorldPoint(this.footpegLocal);
    const seatMountWorld = this.chassis.getWorldPoint(this.seatMountLocal);
    const swingarmPivotWorld = this.chassis.getWorldPoint(this.swingarmPivotLocal);
    const rearShockTopWorld = this.chassis.getWorldPoint(this.rearShockTopLocal);
    const rearShockBottomWorld = this.rearSwingarm.getWorldPoint(
      this.rearShockClevisLocalOnSwingarm
    );
    const countershaftWorld = this.chassis.getWorldPoint(this.countershaftLocal);
    const exhaustTipWorld = this.chassis.getWorldPoint(this.exhaustTipLocal);

    const frontWheelPos = this.frontWheel.getPosition();
    const rearWheelPos = this.rearWheel.getPosition();
    const frontForkPos = this.frontFork.getPosition();

    const forkDirX = tripleClampWorld.x - frontForkPos.x;
    const forkDirY = tripleClampWorld.y - frontForkPos.y;
    const forkDist = Math.max(0.001, Math.hypot(forkDirX, forkDirY));
    const forkUx = forkDirX / forkDist;
    const forkUy = forkDirY / forkDist;
    const forkCollarWorld: Vec2Point = {
      x: frontForkPos.x + forkUx * Math.min(0.44, forkDist * 0.72),
      y: frontForkPos.y + forkUy * Math.min(0.44, forkDist * 0.72),
    };

    const shoulderWorld = this.torso.getWorldPoint(planck.Vec2(0.03, 0.44));
    const hipWorld = this.pelvis.getWorldPoint(planck.Vec2(0.01, -0.02));
    const neckWorld = this.torso.getWorldPoint(planck.Vec2(0.02, 0.54));

    const combinedComWorld = this.getCompositeCoM();
    const chassisComWorld = this.chassis.getWorldCenter();

    const frontTrans = this.frontSliderJoint.getJointTranslation();
    const frontTravelRatio = Math.min(
      1,
      Math.max(0, frontTrans / Math.max(0.05, this.config.frontForkTravel))
    );
    const maxSwingRad = (this.config.rearSwingarmLimitDeg * Math.PI) / 180;
    const rearTravelRatio = Math.min(
      1,
      Math.max(0, (0.14 - this.rearPivotJoint.getJointAngle()) / (0.14 + maxSwingRad))
    );

    const forceScale = 0.00038;
    const frontSpringForceVec: Vec2Point = {
      x: forkUx * Math.min(1.1, this.lastFrontSpringForceN * forceScale),
      y: forkUy * Math.min(1.1, this.lastFrontSpringForceN * forceScale),
    };
    const shockDx = rearShockTopWorld.x - rearShockBottomWorld.x;
    const shockDy = rearShockTopWorld.y - rearShockBottomWorld.y;
    const shockDist = Math.max(0.001, Math.hypot(shockDx, shockDy));
    const rearSpringForceVec: Vec2Point = {
      x: (shockDx / shockDist) * Math.min(1.1, this.lastRearSpringForceN * forceScale * 0.55),
      y: (shockDy / shockDist) * Math.min(1.1, this.lastRearSpringForceN * forceScale * 0.55),
    };

    const forkAxisWorld = this.chassis.getWorldVector(this.forkAxisLocal);

    const joints: JointWorldMarker[] = [
      {
        id: 'front_fork_slider',
        label: 'Front Telescopic Slider',
        type: 'Prismatic',
        anchorA: { x: frontForkPos.x, y: frontForkPos.y },
        anchorB: { x: tripleClampWorld.x, y: tripleClampWorld.y },
        axis: { x: forkAxisWorld.x, y: forkAxisWorld.y },
      },
      {
        id: 'front_fork_spring',
        label: 'Front Fork Coil Spring',
        type: 'DistanceSpring',
        anchorA: { x: tripleClampWorld.x, y: tripleClampWorld.y },
        anchorB: { x: forkCollarWorld.x, y: forkCollarWorld.y },
      },
      {
        id: 'front_axle',
        label: 'Front Wheel Axle Hinge',
        type: 'Revolute',
        anchorA: { x: frontWheelPos.x, y: frontWheelPos.y },
        anchorB: { x: frontWheelPos.x, y: frontWheelPos.y },
      },
      {
        id: 'rear_swingarm_pivot',
        label: 'Rear Swingarm Pivot',
        type: 'Revolute',
        anchorA: { x: swingarmPivotWorld.x, y: swingarmPivotWorld.y },
        anchorB: { x: swingarmPivotWorld.x, y: swingarmPivotWorld.y },
      },
      {
        id: 'rear_monoshock',
        label: 'Rear Monoshock Spring',
        type: 'DistanceSpring',
        anchorA: { x: rearShockTopWorld.x, y: rearShockTopWorld.y },
        anchorB: { x: rearShockBottomWorld.x, y: rearShockBottomWorld.y },
      },
      {
        id: 'rear_axle',
        label: 'Rear Motorized Drive Axle',
        type: 'Revolute',
        anchorA: { x: rearWheelPos.x, y: rearWheelPos.y },
        anchorB: { x: rearWheelPos.x, y: rearWheelPos.y },
      },
      {
        id: 'rider_seat_spring',
        label: 'Pelvis Seat Spring-Damper',
        type: 'DistanceSpring',
        anchorA: { x: seatMountWorld.x, y: seatMountWorld.y },
        anchorB: { x: hipWorld.x, y: hipWorld.y },
      },
      {
        id: 'rider_torso_hinge',
        label: 'Torso Weight-Shift Hinge',
        type: 'Revolute',
        anchorA: { x: hipWorld.x, y: hipWorld.y },
        anchorB: { x: hipWorld.x, y: hipWorld.y },
      },
      {
        id: 'rider_neck_hinge',
        label: 'Helmet Neck Hinge',
        type: 'Revolute',
        anchorA: { x: neckWorld.x, y: neckWorld.y },
        anchorB: { x: neckWorld.x, y: neckWorld.y },
      },
      {
        id: 'rider_hand_grip',
        label: 'Handlebar IK Grip Anchor',
        type: 'DistanceSpring',
        anchorA: { x: handlebarGripWorld.x, y: handlebarGripWorld.y },
        anchorB: { x: shoulderWorld.x, y: shoulderWorld.y },
      },
      {
        id: 'rider_foot_peg',
        label: 'Footpeg IK Ankle Anchor',
        type: 'Revolute',
        anchorA: { x: footpegWorld.x, y: footpegWorld.y },
        anchorB: { x: footpegWorld.x, y: footpegWorld.y },
      },
    ];

    let ragdollLimbs: RenderSnapshot['ragdollLimbs'];
    if (this.crashed && this.ragdollBodies) {
      const readLimb = (body: planck.Body, len: number): RagdollLimbTransform => {
        const half = len * 0.5;
        const p = body.getPosition();
        const a = body.getAngle();
        const c = Math.cos(a) * half;
        const s = Math.sin(a) * half;
        return {
          start: { x: p.x - c, y: p.y - s },
          end: { x: p.x + c, y: p.y + s },
          angle: a,
          length: len,
        };
      };
      ragdollLimbs = {
        upperArm: readLimb(this.ragdollBodies.upperArm, UPPER_ARM_LEN),
        forearm: readLimb(this.ragdollBodies.forearm, FOREARM_LEN),
        thigh: readLimb(this.ragdollBodies.thigh, THIGH_LEN),
        shin: readLimb(this.ragdollBodies.shin, SHIN_LEN),
      };
    }

    return {
      stageId: this.stageId,
      chassisPos: { x: this.chassis.getPosition().x, y: this.chassis.getPosition().y },
      chassisAngle: this.chassis.getAngle(),
      frontForkPos: { x: frontForkPos.x, y: frontForkPos.y },
      frontForkAngle: this.frontFork.getAngle(),
      frontWheelPos: { x: frontWheelPos.x, y: frontWheelPos.y },
      frontWheelAngle: this.frontWheel.getAngle(),
      rearSwingarmPos: {
        x: this.rearSwingarm.getPosition().x,
        y: this.rearSwingarm.getPosition().y,
      },
      rearSwingarmAngle: this.rearSwingarm.getAngle(),
      rearWheelPos: { x: rearWheelPos.x, y: rearWheelPos.y },
      rearWheelAngle: this.rearWheel.getAngle(),

      tripleClampWorld: { x: tripleClampWorld.x, y: tripleClampWorld.y },
      forkCollarWorld,
      handlebarGripWorld: { x: handlebarGripWorld.x, y: handlebarGripWorld.y },
      footpegWorld: { x: footpegWorld.x, y: footpegWorld.y },
      seatMountWorld: { x: seatMountWorld.x, y: seatMountWorld.y },
      swingarmPivotWorld: { x: swingarmPivotWorld.x, y: swingarmPivotWorld.y },
      rearShockTopWorld: { x: rearShockTopWorld.x, y: rearShockTopWorld.y },
      rearShockBottomWorld: { x: rearShockBottomWorld.x, y: rearShockBottomWorld.y },
      countershaftWorld: { x: countershaftWorld.x, y: countershaftWorld.y },
      exhaustTipWorld: { x: exhaustTipWorld.x, y: exhaustTipWorld.y },

      pelvisPos: { x: this.pelvis.getPosition().x, y: this.pelvis.getPosition().y },
      pelvisAngle: this.pelvis.getAngle(),
      torsoPos: { x: this.torso.getPosition().x, y: this.torso.getPosition().y },
      torsoAngle: this.torso.getAngle(),
      headPos: { x: this.head.getPosition().x, y: this.head.getPosition().y },
      headAngle: this.head.getAngle(),
      shoulderWorld: { x: shoulderWorld.x, y: shoulderWorld.y },
      hipWorld: { x: hipWorld.x, y: hipWorld.y },

      armIK: this.currentArmIK,
      legIK: this.currentLegIK,
      crashed: this.crashed,
      riderVisualLeanRad: this.riderVisualLeanRad,
      detachedRider: this.detachedRider ? { ...this.detachedRider } : null,
      ragdollLimbs,

      combinedComWorld,
      chassisComWorld: { x: chassisComWorld.x, y: chassisComWorld.y },
      joints,
      frontTravelRatio,
      rearTravelRatio,
      frontSpringForceVec,
      rearSpringForceVec,
      frontGrounded: this.frontContacts > 0,
      rearGrounded: this.rearContacts > 0,
      chainPhase: this.chainPhase,
      terrain: this.terrainStream.points,
      collectibles: this.terrainStream.collectibles,
      props: this.terrainStream.props,
      rpmRatio: this.smoothRpm,
      throttleActive: this.lastThrottleActive,
    };
  }
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}
