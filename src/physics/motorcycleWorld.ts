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
  createInitialDeathAnimState,
  stepDeathAnimState,
  triggerDeathAnim,
  type DeathAnimState,
} from './deathAnimation';
import {
  BIKE_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM,
  computeCalibratedRiderHipLocal,
} from '../assets/customSpriteProcessor';
import { formatPersianNumber } from '../utils/persian';
import { APP_STRINGS } from '../i18n/strings';
import {
  clampAlpha,
  lerpBodyPose,
  lerpLimbPose,
  lerpScalar,
  localToWorldPose,
  type LimbPose2D,
  type WorldPoseFrame,
} from './interpolation';
import {
  DEFAULT_MOTORCYCLE_TUNING,
  classifyVehicleGroundState,
  clampNumber,
  computeAirControlTorque,
  computeGroundStabilityTorque,
  evaluateEngineTorqueCurve,
  normalizeAngleRad,
  stepInputRamp,
  type MotorcyclePhysicsTuning,
  type PhysicsDiagnosticsSnapshot,
  type VehicleGroundState,
} from './physicsTuning';

export const ROAD_COIN_VALUE = 5;
export const WHEELIE_REWARD_COINS = 20;
export const FLIP_REWARD_COINS = 25;
export const AIRTIME_REWARD_COINS = 15;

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
  /** Independent 2D ragdoll-like tumble body kept for backward compatibility. */
  detachedRider: DetachedRiderBody | null;
  /** Live 7-phase Death Animation State Machine snapshot. */
  deathAnim: DeathAnimState;
  ragdollLimbs?: {
    upperArm: RagdollLimbTransform;
    forearm: RagdollLimbTransform;
    thigh: RagdollLimbTransform;
    shin: RagdollLimbTransform;
    leftUpperArm?: RagdollLimbTransform;
    leftForearm?: RagdollLimbTransform;
    leftThigh?: RagdollLimbTransform;
    leftShin?: RagdollLimbTransform;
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
  private tuning: MotorcyclePhysicsTuning;
  private stageId: StageId;
  private trackId: TrackId = 'proving';
  private terrainStream!: EndlessTerrainStream;
  private customTerrainFn: ((x: number) => number) | null = null;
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
  private readonly limbLengths = new WeakMap<planck.Body, number>();
  private ragdollBodies: {
    upperArm: planck.Body;
    forearm: planck.Body;
    thigh: planck.Body;
    shin: planck.Body;
    leftUpperArm: planck.Body;
    leftForearm: planck.Body;
    leftThigh: planck.Body;
    leftShin: planck.Body;
  } | null = null;
  private ragdollJoints: planck.RevoluteJoint[] = [];
  private ragdollGroundContacts = 0;
  private pendingRagdollImpactSpeed = 0;
  private ragdollDustCooldown = 0;
  private deathAnim: DeathAnimState = createInitialDeathAnimState();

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

  // Contact, ground state, fuel, stunts & runtime tracking
  private frontContacts = 0;
  private rearContacts = 0;
  private chassisContacts = 0;
  private headContacts = 0;
  private headContactTimer = 0;
  private overturnTimer = 0;
  private headImpactQueued = false;
  private crashed = false;
  private gameOverReason: GameOverReason = null;

  private vehicleState: VehicleGroundState = 'BOTH_GROUNDED';
  private landingRecoveryTimer = 0;
  private landingDampingActive = false;
  private throttleSmoothed = 0;
  private brakeSmoothed = 0;
  private airLeanSmoothed = 0;
  private lastTerrainSlopeRad = 0;

  private fuelPct = 100;
  private outOfFuelTimer = 0;
  private runCoins = 0;
  private stuntBonusCoins = 0;
  private maxDistanceM = 0;

  private airTimeSec = 0;
  private wheelieTimeSec = 0;
  private wheelieAwardedThisLift = false;
  private wheelieTouchdownSec = 0;
  private lastWheelieRewardTime = -10;
  private wheeliesCount = 0;
  private flipsCount = 0;
  private cumulativeAirAngle = 0;
  private lastChassisAngle = 0;
  private wasGrounded = true;
  private smoothRpm = 0.12;
  private lastThrottleActive = false;
  private riderVisualLeanRad = 0;
  private prevForwardVelX = 0;
  private detachedRider: DetachedRiderBody | null = null;
  private prevPose: WorldPoseFrame | null = null;

  private spawnX = 0;
  private chainPhase = 0;
  private lastRearTorqueNm = 0;
  private lastEngineTorqueNm = 0;
  private lastTractionAssistN = 0;
  private lastBrakeTorqueNm = 0;
  private lastGroundStabTorqueNm = 0;
  private lastAirControlTorqueNm = 0;
  private lastFrontSpringForceN = 0;
  private lastRearSpringForceN = 0;
  private currentArmIK!: TwoBoneIKResult;
  private currentLegIK!: TwoBoneIKResult;
  private simTime = 0;
  private eventQueue: GameEvent[] = [];

  constructor(
    config: PhysicsConfig,
    stageOrTrack: StageId | TrackId = 'countryside',
    tuningOverride?: Partial<MotorcyclePhysicsTuning>
  ) {
    this.config = { ...config };
    this.tuning = this.mergeTuning(DEFAULT_MOTORCYCLE_TUNING, tuningOverride);
    if (
      stageOrTrack === 'countryside' ||
      stageOrTrack === 'desert' ||
      stageOrTrack === 'tehran' ||
      stageOrTrack === 'forest' ||
      stageOrTrack === 'moon'
    ) {
      this.stageId = stageOrTrack;
    } else {
      this.trackId = stageOrTrack;
      this.stageId = stageOrTrack === 'tabletop' ? 'moon' : stageOrTrack === 'whoops' || stageOrTrack === 'hillclimb' ? 'desert' : 'countryside';
    }
    this.rebuildWorld(0, 0);
  }

  private mergeTuning(
    base: MotorcyclePhysicsTuning,
    override?: Partial<MotorcyclePhysicsTuning>
  ): MotorcyclePhysicsTuning {
    if (!override) {
      return {
        ...base,
        vehicle: { ...base.vehicle },
        engine: { ...base.engine },
        braking: { ...base.braking },
        suspension: { ...base.suspension },
        groundStability: { ...base.groundStability },
        airControl: { ...base.airControl },
        landing: { ...base.landing },
        crashDetection: { ...base.crashDetection },
      };
    }
    return {
      ...base,
      ...override,
      vehicle: { ...base.vehicle, ...override.vehicle },
      engine: { ...base.engine, ...override.engine },
      braking: { ...base.braking, ...override.braking },
      suspension: { ...base.suspension, ...override.suspension },
      groundStability: { ...base.groundStability, ...override.groundStability },
      airControl: { ...base.airControl, ...override.airControl },
      landing: { ...base.landing, ...override.landing },
      crashDetection: { ...base.crashDetection, ...override.crashDetection },
    };
  }

  public getTuning(): MotorcyclePhysicsTuning {
    return this.mergeTuning(this.tuning);
  }

  public updateTuning(override: Partial<MotorcyclePhysicsTuning>): void {
    this.tuning = this.mergeTuning(this.tuning, override);
    this.applyMassAndCoM();
    this.applyLiveJointParameters();
  }

  /**
   * Installs an analytical terrain height profile (primarily for automated calibration &
   * physics test scenarios: flat, slopes, bumps, launch ramps). Pass `null` to restore
   * standard endless stage terrain.
   */
  public setCustomTerrain(fn: ((x: number) => number) | null, dropHeightM = 0): void {
    this.customTerrainFn = fn;
    this.rebuildWorld(0, dropHeightM);
  }

  private sampleTerrainY(worldX: number): number {
    return this.customTerrainFn
      ? this.customTerrainFn(worldX)
      : evaluateArcadeTerrainY(this.stageId, worldX);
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

  public settleOnGrid(x=0) {
    if (x!==0) this.rebuildWorld(x,0);
    for(let i=0;i<38;i++)this.step(1/60,{throttle:0,brake:0,lean:0,pump:false});
    this.fuelPct=100;
    this.maxDistanceM=0;
    this.drainEvents();
  }

  public reset(dropHeightM = 0): void {
    this.rebuildWorld(0, dropHeightM);
  }

  public updateConfig(next: PhysicsConfig, preservePose = true): void {
    const prev = this.config;
    this.config = { ...next };

    const geometryChanged = prev.sportFrame !== next.sportFrame ||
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
    const chassisI = this.config.chassisMass * this.tuning.vehicle.chassisInertiaFactor;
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

  private applyLiveJointParameters(extraLandingDamping = 0): void {
    const frontDamp = Math.min(0.95, this.config.frontForkDamping + extraLandingDamping);
    const rearDamp = Math.min(0.96, this.config.rearShockDamping + extraLandingDamping);

    this.frontSpringJoint.setFrequency(this.config.frontForkFreq * 1.15);
    this.frontSpringJoint.setDampingRatio(frontDamp);

    this.rearShockJoint.setFrequency(this.config.rearShockFreq * this.rearLeverRatio);
    this.rearShockJoint.setDampingRatio(rearDamp);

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
    if (this.customTerrainFn) return;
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
    const sport = this.config.sportFrame;
    this.tripleClampLocal = sport ? planck.Vec2(.445,.37) : planck.Vec2(.42,.34);
    this.seatMountLocal = sport ? planck.Vec2(-.39,.155) : planck.Vec2(-.29,.18);
    this.handlebarLocal = sport ? planck.Vec2(.29,.31) : planck.Vec2(.35,.44);
    this.footpegLocal = sport ? planck.Vec2(-.235,-.225) : planck.Vec2(-.10,-.34);
    this.swingarmPivotLocal = sport ? planck.Vec2(-.17,-.23) : planck.Vec2(-.18,-.25);
    this.rearAxleLocalOnSwingarm = sport ? planck.Vec2(-.61,-.19) : planck.Vec2(-.58,-.17);
    this.world = new planck.World({
      gravity: planck.Vec2(0, -this.config.gravity),
    });

    this.terrainStream = new EndlessTerrainStream(this.stageId);
    if (this.customTerrainFn) {
      const customPts: Vec2Point[] = [];
      for (let x = -24; x <= 320; x += 0.5) {
        customPts.push({ x: Number(x.toFixed(3)), y: Number(this.customTerrainFn(x).toFixed(4)) });
      }
      this.terrainStream.points = customPts;
      this.terrainStream.collectibles = [];
      this.terrainStream.props = [];
    }

    this.groundChunks = [];
    this.spawnX = spawnX;
    this.frontContacts = 0;
    this.rearContacts = 0;
    this.chassisContacts = 0;
    this.headContacts = 0;
    this.headContactTimer = 0;
    this.overturnTimer = 0;
    this.headImpactQueued = false;
    this.crashed = false;
    this.gameOverReason = null;
    this.ragdollBodies = null;
    this.ragdollJoints = [];
    this.ragdollGroundContacts = 0;
    this.pendingRagdollImpactSpeed = 0;
    this.ragdollDustCooldown = 0;
    this.deathAnim = createInitialDeathAnimState();

    this.vehicleState = dropHeightM > 0.15 ? 'AIRBORNE' : 'BOTH_GROUNDED';
    this.landingRecoveryTimer = 0;
    this.landingDampingActive = false;
    this.throttleSmoothed = 0;
    this.brakeSmoothed = 0;
    this.airLeanSmoothed = 0;
    this.lastTerrainSlopeRad = 0;

    this.fuelPct = 100;
    this.outOfFuelTimer = 0;
    this.runCoins = 0;
    this.stuntBonusCoins = 0;
    this.maxDistanceM = 0;

    this.airTimeSec = 0;
    this.wheelieTimeSec = 0;
    this.wheelieAwardedThisLift = false;
    this.wheelieTouchdownSec = 0;
    this.lastWheelieRewardTime = -10;
    this.wheeliesCount = 0;
    this.flipsCount = 0;
    this.cumulativeAirAngle = 0;
    this.lastChassisAngle = 0;
    this.wasGrounded = dropHeightM <= 0.15;
    this.smoothRpm = 0.12;
    this.lastThrottleActive = false;
    this.riderVisualLeanRad = 0;
    this.prevForwardVelX = 0;
    this.detachedRider = null;
    this.chainPhase = 0;
    this.lastRearTorqueNm = 0;
    this.lastEngineTorqueNm = 0;
    this.lastTractionAssistN = 0;
    this.lastBrakeTorqueNm = 0;
    this.lastGroundStabTorqueNm = 0;
    this.lastAirControlTorqueNm = 0;
    this.simTime = 0;
    this.eventQueue = [];

    // 1. Static endless terrain body
    this.groundBody = this.world.createBody({ type: 'static' });
    this.appendTerrainFixture(this.terrainStream.points);

    const groundY = this.sampleTerrainY(spawnX);
    const baseY = groundY + 0.88 + dropHeightM;

    // 2. Main Chassis Rigid Body
    this.chassis = this.world.createBody({
      type: 'dynamic',
      position: planck.Vec2(spawnX, baseY),
      angularDamping: this.tuning.groundStability.groundedAngularDamping,
      linearDamping: 0.04,
      bullet: true,
      userData: { tag: 'chassis' },
    });

    this.chassis.createFixture({
      shape: new planck.PolygonShape(sport ? [
        planck.Vec2(-.54,.24),planck.Vec2(-.33,-.38),planck.Vec2(.31,-.39),
        planck.Vec2(.48,.26),planck.Vec2(.15,.42),
      ] : [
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
      linearDamping: 0.025,
      bullet: true,
      userData: { tag: 'frontWheel' },
    });
    this.frontWheel.createFixture({
      shape: new planck.CircleShape(WHEEL_RADIUS),
      density: 1.0,
      friction: this.config.wheelFriction,
      restitution: this.tuning.suspension.tireRestitution,
      filterGroupIndex: BIKE_GROUP_INDEX,
      userData: { tag: 'frontWheel' },
    });
    this.setBodyMass(
      this.frontWheel,
      this.tuning.vehicle.frontWheelMass,
      planck.Vec2(0, 0),
      this.tuning.vehicle.frontWheelMass * WHEEL_RADIUS * WHEEL_RADIUS * 0.65
    );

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
      linearDamping: 0.025,
      bullet: true,
      userData: { tag: 'rearWheel' },
    });
    this.rearWheel.createFixture({
      shape: new planck.CircleShape(WHEEL_RADIUS),
      density: 1.0,
      friction: this.config.wheelFriction,
      restitution: this.tuning.suspension.tireRestitution,
      filterGroupIndex: BIKE_GROUP_INDEX,
      userData: { tag: 'rearWheel' },
    });
    this.setBodyMass(
      this.rearWheel,
      this.tuning.vehicle.rearWheelMass,
      planck.Vec2(0, 0),
      this.tuning.vehicle.rearWheelMass * WHEEL_RADIUS * WHEEL_RADIUS * 0.68
    );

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
          lowerAngle: -0.58,
          upperAngle: 0.58,
          enableMotor: true,
          motorSpeed: 0,
          maxMotorTorque: this.tuning.vehicle.torsoMotorMaxTorque,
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

    const isRagdollTag = (tag?: string): boolean =>
      tag === 'ragdoll' || tag === 'head' || tag === 'torso' || tag === 'pelvis';

    // Contact listeners for wheel traction, chassis overturn, fair head-impact, and ragdoll ground hits
    this.world.on('begin-contact', (contact) => {
      const fixA = contact.getFixtureA();
      const fixB = contact.getFixtureB();
      const tagA = (fixA.getUserData() as { tag?: string } | null)?.tag;
      const tagB = (fixB.getUserData() as { tag?: string } | null)?.tag;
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
        this.headContacts++;
        if (this.simTime > this.tuning.crashDetection.startupGraceSec && !this.crashed) {
          const hv = this.head.getLinearVelocity();
          const impactSpeed = Math.hypot(hv.x, hv.y);
          if (impactSpeed >= this.tuning.crashDetection.headHardImpactSpeedMps) {
            this.headImpactQueued = true;
          }
        }
      }
      if (this.crashed) {
        const riderHitA = isRagdollTag(tagA) && tagB === 'terrain';
        const riderHitB = isRagdollTag(tagB) && tagA === 'terrain';
        if (riderHitA || riderHitB) {
          this.ragdollGroundContacts++;
          const body = riderHitA ? fixA.getBody() : fixB.getBody();
          const v = body.getLinearVelocity();
          const spd = Math.hypot(v.x, v.y);
          if (spd > this.pendingRagdollImpactSpeed) {
            this.pendingRagdollImpactSpeed = spd;
          }
          if (spd > 2.1 && this.ragdollDustCooldown <= 0) {
            this.ragdollDustCooldown = 0.16;
            const p = body.getPosition();
            this.eventQueue.push({
              type: 'landing',
              x: p.x,
              y: p.y,
              intensity: Math.min(0.85, (spd - 1.6) / 8),
            });
          }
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
      if ((tagA === 'head' && tagB === 'terrain') || (tagB === 'head' && tagA === 'terrain')) {
        this.headContacts = Math.max(0, this.headContacts - 1);
      }
      if (
        (isRagdollTag(tagA) && tagB === 'terrain') ||
        (isRagdollTag(tagB) && tagA === 'terrain')
      ) {
        this.ragdollGroundContacts = Math.max(0, this.ragdollGroundContacts - 1);
      }
    });

    this.updateIKSolutions();
    this.prevPose = this.capturePoseFrame();
  }

  public getDeathAnimState(): DeathAnimState {
    return { ...this.deathAnim };
  }

  public triggerRagdollBailout(): void {
    if (this.crashed) return;
    this.crashed = true;
    triggerDeathAnim(this.deathAnim);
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

    // Keep detachedRider telemetry updated for existing physics/riderMotion consumers
    const seatHipWorld = this.chassis.getWorldPoint(
      this.config.sportFrame ? planck.Vec2(-.39,.285) : planck.Vec2(CALIBRATED_SEAT_HIP.hipLocalX, CALIBRATED_SEAT_HIP.hipLocalY)
    );
    const bikeVel = this.chassis.getLinearVelocity();
    const groundYAtSpawn = this.sampleTerrainY(seatHipWorld.x);
    this.detachedRider = createDetachedRiderBody(
      seatHipWorld.x,
      seatHipWorld.y,
      bikeVel.x,
      bikeVel.y,
      this.chassis.getAngle() - this.riderVisualLeanRad,
      this.chassis.getAngularVelocity(),
      groundYAtSpawn
    );

    // 1. Cleanly detach rider from motorcycle seat & handlebars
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

    // 2. Relax waist & neck into damped ragdoll joints with anatomical limits
    this.torsoHingeJoint.setLimits(-0.95, 1.05);
    this.torsoHingeJoint.setMaxMotorTorque(4.5);
    this.torsoHingeJoint.setMotorSpeed(0);
    this.neckHingeJoint.setLimits(-0.68, 0.72);
    this.neckHingeJoint.setMaxMotorTorque(2.8);
    this.neckHingeJoint.setMotorSpeed(0);

    // 3. Inherit motorcycle momentum + natural separation ejection impulse away from chassis
    const dir = bikeVel.x >= -0.4 ? 1 : -1;
    const ejectVx = bikeVel.x * 0.96 + dir * (1.55 + Math.min(2.2, Math.abs(bikeVel.x) * 0.14));
    const ejectVy = Math.max(1.85, bikeVel.y * 0.45 + 2.35);
    const bikeOmega = this.chassis.getAngularVelocity();
    const baseSpin = clampNumber(
      Math.abs(bikeOmega) > 0.6 ? bikeOmega * 0.85 : -dir * (2.6 + Math.min(2.2, Math.abs(bikeVel.x) * 0.15)),
      -6.5,
      6.5
    );

    const coreBodies = [this.pelvis, this.torso, this.head];
    for (const b of coreBodies) {
      b.setLinearVelocity(planck.Vec2(ejectVx, ejectVy));
      b.setAngularDamping(0.85);
      b.setLinearDamping(0.14);
    }
    this.pelvis.setAngularVelocity(baseSpin * 0.85);
    this.torso.setAngularVelocity(baseSpin * 1.05);
    this.head.setAngularVelocity(baseSpin * 1.25);

    // 4. Spawn full bilateral articulated limbs (near right + far left arms & legs)
    const shoulder = this.torso.getWorldPoint(planck.Vec2(0.03, 0.42));
    const hip = this.pelvis.getWorldPoint(planck.Vec2(0, 0));
    const leftShoulder = this.torso.getWorldPoint(planck.Vec2(0.01, 0.40));
    const leftHip = this.pelvis.getWorldPoint(planck.Vec2(-0.02, 0.01));

    const makeLimb = (
      start: Vec2Point,
      end: Vec2Point,
      mass: number,
      radius: number,
      extraOmega: number
    ): planck.Body => {
      const mid = planck.Vec2((start.x + end.x) * 0.5, (start.y + end.y) * 0.5);
      const len = Math.max(0.12, Math.hypot(end.x - start.x, end.y - start.y));
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const body = this.world.createBody({
        type: 'dynamic',
        position: mid,
        angle,
        linearVelocity: planck.Vec2(ejectVx, ejectVy),
        angularVelocity: clampNumber(baseSpin + extraOmega, -8.5, 8.5),
        angularDamping: 0.9,
        linearDamping: 0.15,
      });
      body.createFixture({
        shape: new planck.BoxShape(len * 0.46, radius),
        density: 1.0,
        friction: 0.72,
        restitution: 0.12,
        filterGroupIndex: BIKE_GROUP_INDEX,
        userData: { tag: 'ragdoll' },
      });
      this.limbLengths.set(body, Math.hypot(end.x-start.x,end.y-start.y));
      this.setBodyMass(body, mass, planck.Vec2(0, 0), (mass * len * len) / 11);
      return body;
    };

    const addRagdollJoint = (
      bodyA: planck.Body,
      bodyB: planck.Body,
      anchor: Vec2Point,
      lowerAngle: number,
      upperAngle: number,
      dampingTorque: number
    ): planck.RevoluteJoint => {
      const j = this.world.createJoint(
        new planck.RevoluteJoint(
          {
            enableLimit: true,
            lowerAngle,
            upperAngle,
            enableMotor: true,
            motorSpeed: 0,
            maxMotorTorque: dampingTorque,
            collideConnected: false,
          },
          bodyA,
          bodyB,
          planck.Vec2(anchor.x, anchor.y)
        )
      )!;
      this.ragdollJoints.push(j);
      return j;
    };

    // Near-side (Right) arm & leg with natural asymmetric flail reaction
    const upperArm = makeLimb(shoulder, this.currentArmIK.midPoint, 2.6, 0.052, 2.4 * dir);
    const forearm = makeLimb(this.currentArmIK.midPoint, this.currentArmIK.endPoint, 2.0, 0.045, 3.1 * dir);
    const thigh = makeLimb(hip, this.currentLegIK.midPoint, 4.8, 0.068, -1.8 * dir);
    const shin = makeLimb(this.currentLegIK.midPoint, this.currentLegIK.endPoint, 3.6, 0.054, -2.5 * dir);

    // Far-side (Left) arm & leg staggered slightly so both pairs swing independently on impact
    const leftElbow: Vec2Point = {
      x: this.currentArmIK.midPoint.x - 0.05,
      y: this.currentArmIK.midPoint.y + 0.04,
    };
    const leftWrist: Vec2Point = {
      x: this.currentArmIK.endPoint.x - 0.06,
      y: this.currentArmIK.endPoint.y + 0.03,
    };
    const leftKnee: Vec2Point = {
      x: this.currentLegIK.midPoint.x - 0.06,
      y: this.currentLegIK.midPoint.y + 0.03,
    };
    const leftAnkle: Vec2Point = {
      x: this.currentLegIK.endPoint.x - 0.07,
      y: this.currentLegIK.endPoint.y + 0.02,
    };

    const leftUpperArm = makeLimb(leftShoulder, leftElbow, 2.4, 0.05, -2.1 * dir);
    const leftForearm = makeLimb(leftElbow, leftWrist, 1.9, 0.044, -2.8 * dir);
    const leftThigh = makeLimb(leftHip, leftKnee, 4.5, 0.065, 2.0 * dir);
    const leftShin = makeLimb(leftKnee, leftAnkle, 3.4, 0.052, 2.4 * dir);

    this.ragdollJoints = [];
    // Right joints
    addRagdollJoint(this.torso, upperArm, shoulder, -1.9, 1.5, 2.6);
    addRagdollJoint(upperArm, forearm, this.currentArmIK.midPoint, -0.15, 2.25, 1.8);
    addRagdollJoint(this.pelvis, thigh, hip, -1.45, 1.55, 3.4);
    addRagdollJoint(thigh, shin, this.currentLegIK.midPoint, -2.2, 0.12, 2.4);
    // Left joints
    addRagdollJoint(this.torso, leftUpperArm, leftShoulder, -1.9, 1.5, 2.4);
    addRagdollJoint(leftUpperArm, leftForearm, leftElbow, -0.15, 2.25, 1.7);
    addRagdollJoint(this.pelvis, leftThigh, leftHip, -1.45, 1.55, 3.2);
    addRagdollJoint(leftThigh, leftShin, leftKnee, -2.2, 0.12, 2.2);

    this.ragdollBodies = {
      upperArm,
      forearm,
      thigh,
      shin,
      leftUpperArm,
      leftForearm,
      leftThigh,
      leftShin,
    };
  }

  public step(dt: number, input: ControlInput): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 1 / 30);
    // Capture pre-step rigid body transforms for exact sub-frame render interpolation
    this.prevPose = this.capturePoseFrame();
    this.simTime += safeDt;

    const frontGrounded = this.frontContacts > 0;
    const rearGrounded = this.rearContacts > 0;
    const anyGrounded = frontGrounded || rearGrounded;

    // Sample local terrain tangent beneath motorcycle
    const bikePosNow = this.chassis.getPosition();
    const gL = this.sampleTerrainY(bikePosNow.x - 0.78);
    const gR = this.sampleTerrainY(bikePosNow.x + 0.78);
    const terrainSlopeRad = Math.atan2(gR - gL, 1.56);
    this.lastTerrainSlopeRad = terrainSlopeRad;
    const pitchRelSlopeRad = normalizeAngleRad(this.chassis.getAngle() - terrainSlopeRad);
    const pitchRelSlopeDeg = (pitchRelSlopeRad * 180) / Math.PI;

    // 0. Fair & predictable crash / death detection (NEVER kills for temporary airborne flips!)
    const crashCfg = this.tuning.crashDetection;
    if (!this.crashed && this.simTime > crashCfg.startupGraceSec) {
      if (this.headContacts > 0) {
        this.headContactTimer += safeDt;
        if (this.headImpactQueued || this.headContactTimer >= crashCfg.headContactGraceSec) {
          this.headImpactQueued = false;
          this.triggerRagdollBailout();
        }
      } else {
        this.headContactTimer = 0;
        if (this.headImpactQueued) {
          this.headImpactQueued = false;
          this.triggerRagdollBailout();
        }
      }

      if (!this.crashed && this.chassisContacts > 0 && Math.abs(pitchRelSlopeDeg) > crashCfg.invertedAngleDeg) {
        this.overturnTimer += safeDt;
        const downImpactSpeed = Math.max(0, -this.chassis.getLinearVelocity().y);
        if (
          this.overturnTimer >= crashCfg.sustainedOverturnSec ||
          downImpactSpeed >= crashCfg.hardInvertedImpactVyMps
        ) {
          this.triggerRagdollBailout();
        }
      } else {
        this.overturnTimer = Math.max(0, this.overturnTimer - safeDt * 2.5);
      }
    } else {
      this.headImpactQueued = false;
    }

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

    // 2. Landing recovery state & progressive damping management
    if (this.landingRecoveryTimer > 0) {
      this.landingRecoveryTimer = Math.max(0, this.landingRecoveryTimer - safeDt);
      if (this.landingRecoveryTimer <= 0 && this.landingDampingActive) {
        this.landingDampingActive = false;
        this.applyLiveJointParameters(0);
      }
    }
    if (!anyGrounded && this.landingDampingActive && (!this.config.sportFrame || this.airTimeSec > .085)) {
      this.landingRecoveryTimer = 0;
      this.landingDampingActive = false;
      this.applyLiveJointParameters(0);
    }

    this.vehicleState = classifyVehicleGroundState(
      frontGrounded,
      rearGrounded,
      this.landingRecoveryTimer
    );

    const rawThrottle = activeRun && hasFuel ? clampNumber(input.throttle, 0, 1) : 0;
    const rawBrake = activeRun ? clampNumber(input.brake, 0, 1) : 0;

    // Smooth progressive throttle & brake ramps (eliminates harsh binary torque spikes)
    this.throttleSmoothed = stepInputRamp(
      this.throttleSmoothed,
      rawThrottle,
      this.tuning.engine.throttleRampUpRate,
      this.tuning.engine.throttleRampDownRate,
      safeDt
    );
    this.brakeSmoothed = stepInputRamp(
      this.brakeSmoothed,
      rawBrake,
      this.tuning.braking.brakeRampUpRate,
      this.tuning.braking.brakeRampDownRate,
      safeDt
    );
    this.lastThrottleActive = this.throttleSmoothed > 0.05;

    // Arcade dual-action pitch intent: Gas -> nose UP / Backflip (-1), Brake -> nose DOWN / Frontflip (+1)
    let effectiveLean = input.lean;
    if (Math.abs(effectiveLean) < 0.01 && activeRun) {
      if (rawThrottle > 0.05 && rawBrake < 0.05) {
        effectiveLean = -rawThrottle;
      } else if (rawBrake > 0.05 && rawThrottle < 0.05) {
        effectiveLean = rawBrake;
      }
    }

    // Fast responsive air-control input ramp (active immediately when airborne)
    const airLeanTarget = !anyGrounded && activeRun ? clampNumber(effectiveLean, -1, 1) : 0;
    const airAlpha = 1 - Math.exp(-this.tuning.airControl.inputRampRate * safeDt);
    this.airLeanSmoothed += (airLeanTarget - this.airLeanSmoothed) * airAlpha;

    // State-aware chassis angular damping (low in air to preserve flip momentum, firm on ground & landing)
    if (this.vehicleState === 'AIRBORNE') {
      this.chassis.setAngularDamping(this.tuning.airControl.airborneAngularDamping);
    } else if (this.vehicleState === 'LANDING_RECOVERY') {
      this.chassis.setAngularDamping(this.tuning.landing.landingAngularDamping);
    } else {
      this.chassis.setAngularDamping(this.tuning.groundStability.groundedAngularDamping);
    }

    // Reset per-step diagnostics accumulators
    this.lastEngineTorqueNm = 0;
    this.lastTractionAssistN = 0;
    this.lastBrakeTorqueNm = 0;
    this.lastGroundStabTorqueNm = 0;
    this.lastAirControlTorqueNm = 0;

    // 3. Separated Drivetrain, Braking/Reverse, Rider Torso, Ground Stability, and Mid-Air Control
    const chassisVel = this.chassis.getLinearVelocity();
    const cosSlope = Math.cos(terrainSlopeRad);
    const sinSlope = Math.sin(terrainSlopeRad);
    const forwardTangentSpeed = chassisVel.x * cosSlope + chassisVel.y * sinSlope;

    if (activeRun) {
      const engCfg = this.tuning.engine;
      const brkCfg = this.tuning.braking;

      if (this.throttleSmoothed > 0.01 && rawBrake < 0.05) {
        const speedRatio = clampNumber(
          Math.max(0, forwardTangentSpeed) / Math.max(8, engCfg.maxVehicleSpeedMps),
          0,
          1.15
        );
        const torqueCurveMult = evaluateEngineTorqueCurve(speedRatio, engCfg);
        const totalDriveTorque = this.config.rearMotorTorque * this.throttleSmoothed * torqueCurveMult;
        this.lastEngineTorqueNm = totalDriveTorque;

        // Progressive wheelie torque softening ONLY if already high in a wheelie on rear wheel
        const wheelieSoften =
          rearGrounded && !frontGrounded && pitchRelSlopeRad > 0.42
            ? Math.max(0.58, 1 - (pitchRelSlopeRad - 0.42) * 0.65)
            : 1.0;

        // 3A. Rear-wheel axle motor (produces authentic wheel spin & moderate natural weight transfer)
        const rearWheelMotorTorque = totalDriveTorque * engCfg.rearWheelMotorShare * wheelieSoften;
        let targetWheelOmega = -this.config.maxWheelSpeed * Math.max(0.35, this.throttleSmoothed);
        if (rearGrounded) {
          const groundMatchedOmega = -(Math.max(2.2, Math.abs(forwardTangentSpeed)) / WHEEL_RADIUS);
          const slipCappedOmega = groundMatchedOmega * engCfg.wheelSlipLimitRatio - 8.5;
          targetWheelOmega = Math.max(targetWheelOmega, slipCappedOmega);
        }

        this.rearAxleJoint.setMotorSpeed(targetWheelOmega);
        this.rearAxleJoint.setMaxMotorTorque(rearWheelMotorTorque);
        this.frontAxleJoint.setMotorSpeed(0);
        this.frontAxleJoint.setMaxMotorTorque(1.5);
        this.lastRearTorqueNm = rearWheelMotorTorque;

        // 3B. CoM-aligned tangential traction force (strictly when rear wheel grips ground!)
        // Delivers crisp Hill Climb Racing acceleration & hill-climbing punch without dumping
        // unrealistic excessive reaction torque into backward chassis rotation.
        if (rearGrounded) {
          const gripFactor = clampNumber(this.config.wheelFriction / 1.68, 0.55, 1.45);
          const normalFactor = clampNumber(cosSlope, 0.45, 1.0);
          const speedLimitFade =
            forwardTangentSpeed > engCfg.maxVehicleSpeedMps * 0.92
              ? clampNumber(
                  1 - (forwardTangentSpeed - engCfg.maxVehicleSpeedMps * 0.92) / 3.5,
                  0.15,
                  1
                )
              : 1.0;
          const tangentForceN =
            ((totalDriveTorque * engCfg.tractionAssistShare) / WHEEL_RADIUS) *
            gripFactor *
            normalFactor *
            engCfg.groundTractionMultiplier *
            speedLimitFade;
          this.chassis.applyForceToCenter(
            planck.Vec2(cosSlope * tangentForceN, sinSlope * tangentForceN),
            true
          );
          // Progressive real-world tire-patch weight transfer (scales quadratically with throttle so
          // gentle/normal throttle stays planted while pinned full throttle & steep climbs lift the front naturally;
          // slope-aware ceiling + high-pitch fadeout ensures high Engine upgrades (lvl 1-10) deliver stronger
          // forward acceleration without overwhelming the wheelie envelope on flat terrain)
          const uphillTransferBonus = clampNumber((sinSlope - 0.10) / 0.35, 0, 1);
          const weightTransferCapNm = 260 + uphillTransferBonus * 210;
          const pitchTransferFade =
            pitchRelSlopeRad > 0.22
              ? clampNumber(1 - (pitchRelSlopeRad - 0.22) / 0.28, 0, 1)
              : 1.0;
          const transferScale = this.throttleSmoothed * this.throttleSmoothed * wheelieSoften * pitchTransferFade;
          const weightTransferTorqueNm = Math.min(
            weightTransferCapNm,
            tangentForceN * engCfg.wheelieWeightTransferLeverM * transferScale
          );
          if (weightTransferTorqueNm > 0.5) {
            this.chassis.applyTorque(weightTransferTorqueNm, true);
          }
          this.lastTractionAssistN = tangentForceN;
        }
      } else if (this.brakeSmoothed > 0.01) {
        if (forwardTangentSpeed > 0.55) {
          // Progressive front+rear wheel braking (reduces front bias if nose dips to prevent stoppie flip)
          const antiStoppieScale =
            pitchRelSlopeRad < -0.08
              ? clampNumber(1 - Math.abs(pitchRelSlopeRad + 0.08) * 2.2, 0.35, 1)
              : 1.0;
          const rearBrakeNm = this.config.rearMotorTorque * brkCfg.rearBrakeTorqueRatio * this.brakeSmoothed;
          const frontBrakeNm =
            this.config.rearMotorTorque *
            brkCfg.frontBrakeTorqueRatio *
            this.brakeSmoothed *
            antiStoppieScale;

          this.rearAxleJoint.setMotorSpeed(0);
          this.rearAxleJoint.setMaxMotorTorque(rearBrakeNm);
          this.frontAxleJoint.setMotorSpeed(0);
          this.frontAxleJoint.setMaxMotorTorque(frontBrakeNm);
          this.lastRearTorqueNm = -rearBrakeNm;
          this.lastBrakeTorqueNm = rearBrakeNm + frontBrakeNm;

          // Smooth CoM-aligned ground braking drag so deceleration is crisp and predictable
          if (anyGrounded) {
            const wheelContactCount = (frontGrounded ? 0.5 : 0) + (rearGrounded ? 0.5 : 0);
            const brakeDragN =
              this.config.chassisMass * 5.6 * this.brakeSmoothed * wheelContactCount * clampNumber(cosSlope, 0.45, 1);
            this.chassis.applyForceToCenter(
              planck.Vec2(-cosSlope * brakeDragN, -sinSlope * brakeDragN),
              true
            );
          }
        } else if (hasFuel) {
          // Clean reverse gear when nearly stopped (never conflicts with forward drivetrain)
          const revTorque = this.config.rearMotorTorque * brkCfg.reverseTorqueRatio * this.brakeSmoothed;
          this.rearAxleJoint.setMotorSpeed(brkCfg.reverseSpeedRadSec * this.brakeSmoothed);
          this.rearAxleJoint.setMaxMotorTorque(revTorque);
          this.frontAxleJoint.setMotorSpeed(0);
          this.frontAxleJoint.setMaxMotorTorque(1.5);
          this.lastRearTorqueNm = -revTorque;
          this.lastBrakeTorqueNm = revTorque;
        } else {
          this.rearAxleJoint.setMotorSpeed(0);
          this.rearAxleJoint.setMaxMotorTorque(brkCfg.engineBrakingTorqueNm);
          this.frontAxleJoint.setMotorSpeed(0);
          this.frontAxleJoint.setMaxMotorTorque(brkCfg.engineBrakingTorqueNm);
          this.lastRearTorqueNm = 0;
        }
      } else {
        // Freewheel coasting with gentle engine braking (allows coasting out of fuel into fuel cans)
        this.rearAxleJoint.setMotorSpeed(0);
        this.rearAxleJoint.setMaxMotorTorque(brkCfg.engineBrakingTorqueNm);
        this.frontAxleJoint.setMotorSpeed(0);
        this.frontAxleJoint.setMaxMotorTorque(1.5);
        this.lastRearTorqueNm = 0;
      }

      // 3C. Rider Torso PD Servo & Expressive Bobbing Head (gentler torque avoids chassis kickback)
      const maxLeanRad = (this.config.maxLeanDeg * Math.PI) / 180;
      const targetTorsoAngle = -effectiveLean * maxLeanRad * (anyGrounded ? 0.35 : 0.22);
      const torsoErr = targetTorsoAngle - this.torsoHingeJoint.getJointAngle();
      this.torsoHingeJoint.setMotorSpeed(clampNumber(torsoErr * 6.5, -5.5, 5.5));
      this.torsoHingeJoint.setMaxMotorTorque(this.tuning.vehicle.torsoMotorMaxTorque);

      const headErr = -this.neckHingeJoint.getJointAngle();
      this.neckHingeJoint.setMotorSpeed(clampNumber(headErr * 5.8, -5, 5));
      this.neckHingeJoint.setMaxMotorTorque(20);

      if (this.seatSpringJoint) {
        this.seatSpringJoint.setLength(input.pump ? 0.05 : 0.14);
      }

      // 3D. Strictly Separated Pitch Control: Air Control (AIRBORNE) vs Ground Stability (GROUNDED)
      const omega = this.chassis.getAngularVelocity();
      if (!anyGrounded) {
        const airTorque = computeAirControlTorque(
          {
            airborne: true,
            leanInput: this.airLeanSmoothed,
            angularVelRadSec: omega,
            airTorqueScaleNm: this.config.leanTorque,
            airTimeSec: this.airTimeSec,
          },
          this.tuning.airControl
        );
        if (Math.abs(airTorque) > 0.01) {
          this.chassis.applyTorque(airTorque, true);
        }
        this.lastAirControlTorqueNm = airTorque;
        this.lastGroundStabTorqueNm = 0;
      } else {
        const gAhead = this.sampleTerrainY(bikePosNow.x + 2.1);
        const slopeAheadRad = Math.atan2(gAhead - gR, 1.32);
        const crestDropRad = Math.max(0, terrainSlopeRad - slopeAheadRad);
        const normalVelMps = -chassisVel.x * sinSlope + chassisVel.y * cosSlope;

        const engineScale = Math.max(1, this.config.rearMotorTorque / 340);
        const scaledStabTuning =
          engineScale > 1.02
            ? {
                ...this.tuning.groundStability,
                wheelieProportionalGain: this.tuning.groundStability.wheelieProportionalGain * engineScale,
                wheelieHardGain: this.tuning.groundStability.wheelieHardGain * engineScale,
                maxCorrectionTorqueNm: this.tuning.groundStability.maxCorrectionTorqueNm * engineScale,
              }
            : this.tuning.groundStability;

        const stabTorque = computeGroundStabilityTorque(
          {
            frontGrounded,
            rearGrounded,
            pitchRelativeToSlopeRad: pitchRelSlopeRad,
            terrainSlopeRad,
            crestDropRad,
            angularVelRadSec: omega,
            normalVelMps,
            throttleSmoothed: this.throttleSmoothed,
            brakeSmoothed: this.brakeSmoothed,
            leanInput: effectiveLean,
            leanTorqueNm: this.config.leanTorque,
          },
          scaledStabTuning
        );
        if (Math.abs(stabTorque) > 0.01) {
          this.chassis.applyTorque(stabTorque, true);
        }
        this.lastGroundStabTorqueNm = stabTorque;
        this.lastAirControlTorqueNm = 0;
      }

      if (input.pump && anyGrounded) {
        if (chassisVel.y < 1.8) {
          this.chassis.applyForceToCenter(planck.Vec2(0, this.config.chassisMass * 12), true);
        }
      }
    } else {
      this.rearAxleJoint.setMaxMotorTorque(3);
      this.frontAxleJoint.setMaxMotorTorque(3);
      this.lastRearTorqueNm = 0;
    }

    // 4. Step Box2D World with high solver iterations for rock-solid joints & terrain collision
    const prevVy = this.chassis.getLinearVelocity().y;
    this.world.step(
      safeDt,
      this.tuning.velocityIterations,
      this.tuning.positionIterations + (this.crashed ? 4 : 0)
    );
    this.enforceFrontWheelConstraint();

    // 4B. Update Jamshid's seat-pivot inertia lean (while mounted) or detached 2D tumble physics (when crashed)
    const curVelX = this.chassis.getLinearVelocity().x;
    const forwardAccel = (curVelX - this.prevForwardVelX) / safeDt;
    this.prevForwardVelX = curVelX;
    if (!this.crashed) {
      this.riderVisualLeanRad = stepRiderVisualLeanRad({
        throttle: this.throttleSmoothed,
        brake: this.brakeSmoothed,
        grounded: anyGrounded,
        forwardAccelMps2: forwardAccel,
        currentLeanRad: this.riderVisualLeanRad,
        dt: safeDt,
      });
    } else {
      if (this.ragdollDustCooldown > 0) {
        this.ragdollDustCooldown = Math.max(0, this.ragdollDustCooldown - safeDt);
      }
      if (this.detachedRider?.active) {
        stepDetachedRiderBody(
          this.detachedRider,
          safeDt,
          this.config.gravity,
          (wx) => this.sampleTerrainY(wx)
        );
      }
      // Step 7-phase Death Animation State Machine & apply anti-jitter damping + omega caps to ragdoll
      const tv = this.torso.getLinearVelocity();
      const pv = this.pelvis.getLinearVelocity();
      const bodySpeed = Math.max(Math.hypot(tv.x, tv.y), Math.hypot(pv.x, pv.y));
      const bodyOmega = Math.max(
        Math.abs(this.torso.getAngularVelocity()),
        Math.abs(this.pelvis.getAngularVelocity()),
        Math.abs(this.head.getAngularVelocity())
      );
      stepDeathAnimState(this.deathAnim, {
        dt: safeDt,
        anyBodyGrounded: this.ragdollGroundContacts > 0,
        newImpactSpeedMps: this.pendingRagdollImpactSpeed,
        bodyLinearSpeedMps: bodySpeed,
        bodyAngularSpeedRadSec: bodyOmega,
      });
      this.pendingRagdollImpactSpeed = 0;

      const dampScale = this.deathAnim.ragdollDampingScale;
      const allRagBodies: planck.Body[] = this.ragdollBodies
        ? [
            this.pelvis,
            this.torso,
            this.head,
            this.ragdollBodies.upperArm,
            this.ragdollBodies.forearm,
            this.ragdollBodies.thigh,
            this.ragdollBodies.shin,
            this.ragdollBodies.leftUpperArm,
            this.ragdollBodies.leftForearm,
            this.ragdollBodies.leftThigh,
            this.ragdollBodies.leftShin,
          ]
        : [this.pelvis, this.torso, this.head];

      const maxLimbOmega = Math.max(3.5, 9.5 / Math.sqrt(Math.max(1,dampScale)));
      for (let i = 0; i < allRagBodies.length; i++) {
        const b = allRagBodies[i];
        b.setAngularDamping(0.9 * dampScale);
        b.setLinearDamping(0.14 * dampScale);
        const w = b.getAngularVelocity();
        if (w > maxLimbOmega) b.setAngularVelocity(maxLimbOmega);
        else if (w < -maxLimbOmega) b.setAngularVelocity(-maxLimbOmega);
      }
      if (dampScale > 1.35) {
        const jTorque = 3.2 * dampScale;
        this.torsoHingeJoint.setMaxMotorTorque(4.5 * dampScale);
        this.neckHingeJoint.setMaxMotorTorque(2.8 * dampScale);
        for (let i = 0; i < this.ragdollJoints.length; i++) {
          this.ragdollJoints[i].setMaxMotorTorque(jTorque);
        }
      }
    }

    // 5. Stream endless terrain ahead of motorcycle
    this.ensureEndlessTerrainAhead();

    // 6. Advance chain phase & smooth RPM needle readout
    const wheelOmega = Math.abs(this.rearWheel.getAngularVelocity());
    this.chainPhase += this.rearWheel.getAngularVelocity() * safeDt * WHEEL_RADIUS;
    const targetRpm = !activeRun || !hasFuel
      ? 0.04
      : Math.min(1, 0.12 + this.throttleSmoothed * 0.42 + (wheelOmega / Math.max(15, this.config.maxWheelSpeed)) * 0.56);
    this.smoothRpm += (targetRpm - this.smoothRpm) * (1 - Math.exp(-safeDt * 11));

    // 7. Distance tracking
    const dist = Math.max(0, this.chassis.getPosition().x - this.spawnX);
    if (dist > this.maxDistanceM) {
      this.maxDistanceM = dist;
    }

    // 8. Landing impact absorption, Airtime, Flips & Wheelie stunt detection
    const chassisPos = this.chassis.getPosition();
    const chassisAngle = this.chassis.getAngle();
    const postFrontGrounded = this.frontContacts > 0;
    const postRearGrounded = this.rearContacts > 0;
    const postAnyGrounded = postFrontGrounded || postRearGrounded;

    if (postAnyGrounded && !this.wasGrounded) {
      // Just touched down from a jump!
      const impactSpeed = Math.max(0, -prevVy);
      const landCfg = this.tuning.landing;

      if (this.airTimeSec >= landCfg.minAirTimeForRecoverySec) {
        // Trigger smooth physical landing shock absorption (never snaps or teleports!)
        this.landingRecoveryTimer = landCfg.recoveryDurationSec * (this.config.sportFrame ? 1.35 : 1);
        if (!this.landingDampingActive) {
          this.landingDampingActive = true;
          this.applyLiveJointParameters(this.tuning.suspension.landingImpactExtraDamping);
        }

        // Absorb excessive landing pitch angular velocity smoothly
        const curOmega = this.chassis.getAngularVelocity();
        if (Math.abs(curOmega) > 1.8) {
          this.chassis.setAngularVelocity(curOmega * (1 - landCfg.impactOmegaDampFactor));
        }

        // Prevent exaggerated upward rebound bounce after flat impact
        const postVel = this.chassis.getLinearVelocity();
        if (impactSpeed > 2.2 && postVel.y > landCfg.maxLandingReboundVyMps) {
          this.chassis.setLinearVelocity(
            planck.Vec2(postVel.x, landCfg.maxLandingReboundVyMps)
          );
        }
      }

      if (impactSpeed > 2.6) {
        this.eventQueue.push({
          type: 'landing',
          x: chassisPos.x,
          y: chassisPos.y - 0.55,
          intensity: Math.min(1, (impactSpeed - 2.2) / 9),
        });
      }
      if (!this.crashed && this.airTimeSec >= 1.4) {
        const airBonus = AIRTIME_REWARD_COINS;
        this.runCoins += airBonus;
        this.stuntBonusCoins += airBonus;
        this.eventQueue.push({
          type: 'stunt',
          stuntKind: 'airtime',
          x: chassisPos.x,
          y: chassisPos.y + 1.1,
          label: `${APP_STRINGS.hud.airtimePopup} +${formatPersianNumber(airBonus)}`,
          value: airBonus,
        });
      }
      this.airTimeSec = 0;
      this.cumulativeAirAngle = 0;
    }

    if (!postAnyGrounded) {
      this.vehicleState = 'AIRBORNE';
      this.lastGroundStabTorqueNm = 0;
    } else {
      this.vehicleState = classifyVehicleGroundState(
        postFrontGrounded,
        postRearGrounded,
        this.landingRecoveryTimer
      );
    }

    if (!postAnyGrounded && activeRun) {
      this.airTimeSec += safeDt;
      const dAngle = chassisAngle - this.lastChassisAngle;
      this.cumulativeAirAngle += dAngle;

      if (Math.abs(this.cumulativeAirAngle) >= Math.PI * 1.82) {
        const isBackflip = this.cumulativeAirAngle > 0; // CCW (+angle) = backflip in Y-up facing +X
        this.flipsCount += 1;
        this.cumulativeAirAngle = 0;
        const bonus = FLIP_REWARD_COINS;
        this.runCoins += bonus;
        this.stuntBonusCoins += bonus;
        this.eventQueue.push({
          type: 'stunt',
          stuntKind: 'flip',
          x: chassisPos.x,
          y: chassisPos.y + 1.25,
          label: isBackflip
            ? `${APP_STRINGS.hud.backflipPopup} +${formatPersianNumber(bonus)}`
            : `${APP_STRINGS.hud.frontflipPopup} +${formatPersianNumber(bonus)}`,
          value: bonus,
        });
      }
    }

    // Rebalanced single-shot wheelie detection:
    // Rear wheel grounded, front wheel cleanly lifted (>= 7.5° nose-up vs slope), moving forward.
    // Awards strictly 20 coins ONCE per sustained wheelie with cooldown & touchdown reset.
    const postPitchRelSlopeDeg =
      (normalizeAngleRad(chassisAngle - this.lastTerrainSlopeRad) * 180) / Math.PI;
    const isWheeliePosture =
      activeRun &&
      postRearGrounded &&
      !postFrontGrounded &&
      postPitchRelSlopeDeg >= 7.5 &&
      this.chassis.getLinearVelocity().x > 1.8;

    if (isWheeliePosture) {
      this.wheelieTouchdownSec = 0;
      this.wheelieTimeSec += safeDt;
      if (
        !this.wheelieAwardedThisLift &&
        this.wheelieTimeSec >= 1.15 &&
        this.simTime - this.lastWheelieRewardTime >= 2.0
      ) {
        this.wheelieAwardedThisLift = true;
        this.lastWheelieRewardTime = this.simTime;
        this.wheeliesCount += 1;
        const bonus = WHEELIE_REWARD_COINS;
        this.runCoins += bonus;
        this.stuntBonusCoins += bonus;
        this.eventQueue.push({
          type: 'stunt',
          stuntKind: 'wheelie',
          x: chassisPos.x,
          y: chassisPos.y + 1.15,
          label: `${APP_STRINGS.hud.wheeliePopup} +${formatPersianNumber(bonus)}`,
          value: bonus,
        });
      }
    } else if (postFrontGrounded || !activeRun) {
      this.wheelieTouchdownSec += safeDt;
      if (this.wheelieTouchdownSec >= 0.25 || !activeRun) {
        this.wheelieTimeSec = 0;
        this.wheelieAwardedThisLift = false;
      }
    } else {
      // Briefly airborne from a crest — pause timer without re-triggering
      this.wheelieTimeSec = Math.max(0, this.wheelieTimeSec - safeDt * 0.6);
    }

    this.wasGrounded = postAnyGrounded;
    this.lastChassisAngle = chassisAngle;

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
   * Prevents Box2D constraint slop from letting the front wheel detach during violent crashes,
   * while leaving normal along-axis telescopic fork compression & rebound 100% physically free!
   */
  private enforceFrontWheelConstraint(): void {
    const restWorld = this.chassis.getWorldPoint(this.frontAxleRestLocal);
    const axisWorld = this.chassis.getWorldVector(this.forkAxisLocal);
    const forkPos = this.frontFork.getPosition();

    const dx = forkPos.x - restWorld.x;
    const dy = forkPos.y - restWorld.y;
    const along = dx * axisWorld.x + dy * axisWorld.y;
    const perpX = dx - axisWorld.x * along;
    const perpY = dy - axisWorld.y * along;
    const perpDrift = Math.hypot(perpX, perpY);

    const maxTravel = Math.min(0.28, this.config.frontForkTravel * 0.94);
    const outOfTravel = along < -0.024 || along > maxTravel + 0.018;
    const offAxisExceeded = perpDrift > (this.crashed ? 0.012 : 0.028);

    if (outOfTravel || offAxisExceeded) {
      const clampedAlong = clampNumber(along, -0.018, maxTravel);
      const targetForkX = restWorld.x + axisWorld.x * clampedAlong;
      const targetForkY = restWorld.y + axisWorld.y * clampedAlong;
      this.frontFork.setTransform(planck.Vec2(targetForkX, targetForkY), this.chassis.getAngle());
    }

    const clampedForkPos = this.frontFork.getPosition();
    const wheelPos = this.frontWheel.getPosition();
    const axleDrift = Math.hypot(wheelPos.x - clampedForkPos.x, wheelPos.y - clampedForkPos.y);
    if (axleDrift > 0.014) {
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
            label: APP_STRINGS.hud.fuelRefilled,
            value: 100,
          });
        } else {
          const coinVal = ROAD_COIN_VALUE;
          this.runCoins += coinVal;
          this.eventQueue.push({
            type: 'coin',
            x: item.x,
            y: item.y,
            label: `+${formatPersianNumber(coinVal)}`,
            value: coinVal,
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
      wheeliesCount: this.wheeliesCount,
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

  /**
   * Comprehensive developer-only physics diagnostics snapshot for automated calibration,
   * telemetry logging, and root-cause verification (kept completely separate from production UI).
   */
  public getPhysicsDiagnostics(): PhysicsDiagnosticsSnapshot {
    const pos = this.chassis.getPosition();
    const vel = this.chassis.getLinearVelocity();
    const comWorld = this.getCompositeCoM();
    const comLocal = this.chassis.getLocalPoint(planck.Vec2(comWorld.x, comWorld.y));
    const bodyAngleDeg = (normalizeAngleRad(this.chassis.getAngle()) * 180) / Math.PI;
    const terrainSlopeDeg = (this.lastTerrainSlopeRad * 180) / Math.PI;
    const pitchRelativeToSlopeDeg =
      (normalizeAngleRad(this.chassis.getAngle() - this.lastTerrainSlopeRad) * 180) / Math.PI;

    const frontTrans = this.frontSliderJoint.getJointTranslation();
    const frontSuspensionCompressionPct = clampNumber(
      (frontTrans / Math.max(0.05, this.config.frontForkTravel)) * 100,
      0,
      100
    );
    const maxSwingRad = (this.config.rearSwingarmLimitDeg * Math.PI) / 180;
    const rearSuspensionCompressionPct = clampNumber(
      ((0.14 - this.rearPivotJoint.getJointAngle()) / (0.14 + maxSwingRad)) * 100,
      0,
      100
    );

    const frontWheelContact = this.frontContacts > 0;
    const rearWheelContact = this.rearContacts > 0;
    const grounded = frontWheelContact || rearWheelContact;

    return {
      simTimeSec: this.simTime,
      position: { x: pos.x, y: pos.y },
      linearVelocity: { x: vel.x, y: vel.y },
      speedKmh: Math.hypot(vel.x, vel.y) * 3.6,
      angularVelocityRadSec: this.chassis.getAngularVelocity(),
      bodyAngleDeg,
      terrainSlopeDeg,
      pitchRelativeToSlopeDeg,
      centerOfMassWorld: { x: comWorld.x, y: comWorld.y },
      centerOfMassLocal: { x: comLocal.x, y: comLocal.y },
      frontWheelContact,
      rearWheelContact,
      chassisContact: this.chassisContacts > 0,
      headContact: this.headContacts > 0,
      grounded,
      airborne: !grounded,
      vehicleState: this.vehicleState,
      airTimeSec: this.airTimeSec,
      landingRecoveryRemainingSec: this.landingRecoveryTimer,
      frontSuspensionCompressionPct,
      rearSuspensionCompressionPct,
      frontSuspensionForceN: this.lastFrontSpringForceN,
      rearSuspensionForceN: this.lastRearSpringForceN,
      throttleSmoothed: this.throttleSmoothed,
      brakeSmoothed: this.brakeSmoothed,
      engineTorqueNm: this.lastEngineTorqueNm,
      rearWheelMotorTorqueNm: this.lastRearTorqueNm,
      tractionAssistForceN: this.lastTractionAssistN,
      brakeTorqueNm: this.lastBrakeTorqueNm,
      groundStabilizationTorqueNm: this.lastGroundStabTorqueNm,
      airControlTorqueNm: this.lastAirControlTorqueNm,
      overturnTimerSec: this.overturnTimer,
      headContactTimerSec: this.headContactTimer,
      crashed: this.crashed,
      crashReason: this.gameOverReason,
    };
  }

  public getRenderSnapshot(includeJoints = true): RenderSnapshot {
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

    const joints: JointWorldMarker[] = !includeJoints ? [] : [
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
        len=this.limbLengths.get(body) ?? len;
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
        leftUpperArm: readLimb(this.ragdollBodies.leftUpperArm, UPPER_ARM_LEN),
        leftForearm: readLimb(this.ragdollBodies.leftForearm, FOREARM_LEN),
        leftThigh: readLimb(this.ragdollBodies.leftThigh, THIGH_LEN),
        leftShin: readLimb(this.ragdollBodies.leftShin, SHIN_LEN),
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
      deathAnim: { ...this.deathAnim },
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

  private capturePoseFrame(): WorldPoseFrame {
    const readBody = (b: planck.Body) => {
      const p = b.getPosition();
      return { x: p.x, y: p.y, angle: b.getAngle() };
    };
    const readLimb = (b: planck.Body, len: number): LimbPose2D => {
      len=this.limbLengths.get(b) ?? len;
      const p = b.getPosition();
      const a = b.getAngle();
      const half = len * 0.5;
      const c = Math.cos(a) * half;
      const s = Math.sin(a) * half;
      return {
        startX: p.x - c,
        startY: p.y - s,
        endX: p.x + c,
        endY: p.y + s,
        angle: a,
        length: len,
      };
    };

    const frame: WorldPoseFrame = {
      chassis: readBody(this.chassis),
      frontFork: readBody(this.frontFork),
      frontWheel: readBody(this.frontWheel),
      rearSwingarm: readBody(this.rearSwingarm),
      rearWheel: readBody(this.rearWheel),
      pelvis: readBody(this.pelvis),
      torso: readBody(this.torso),
      head: readBody(this.head),
      riderVisualLeanRad: this.riderVisualLeanRad,
    };

    if (this.crashed && this.ragdollBodies) {
      frame.ragdollLimbs = {
        upperArm: readLimb(this.ragdollBodies.upperArm, UPPER_ARM_LEN),
        forearm: readLimb(this.ragdollBodies.forearm, FOREARM_LEN),
        thigh: readLimb(this.ragdollBodies.thigh, THIGH_LEN),
        shin: readLimb(this.ragdollBodies.shin, SHIN_LEN),
        leftUpperArm: readLimb(this.ragdollBodies.leftUpperArm, UPPER_ARM_LEN),
        leftForearm: readLimb(this.ragdollBodies.leftForearm, FOREARM_LEN),
        leftThigh: readLimb(this.ragdollBodies.leftThigh, THIGH_LEN),
        leftShin: readLimb(this.ragdollBodies.leftShin, SHIN_LEN),
      };
    }

    return frame;
  }

  /**
   * Returns a smoothly interpolated RenderSnapshot for sub-frame rendering (`alpha` in [0, 1]).
   * Keeps fixed-step Box2D physics 100% unchanged while eliminating micro-stutter on 60/90/120Hz displays.
   */
  public getInterpolatedRenderSnapshot(alpha: number, includeJoints = false): RenderSnapshot {
    const a = clampAlpha(alpha);
    const snap = this.getRenderSnapshot(includeJoints);
    const prev = this.prevPose;
    if (!prev || a >= 0.999) {
      return snap;
    }

    const curr = this.capturePoseFrame();
    const chassis = lerpBodyPose(prev.chassis, curr.chassis, a);
    const frontFork = lerpBodyPose(prev.frontFork, curr.frontFork, a);
    const frontWheel = lerpBodyPose(prev.frontWheel, curr.frontWheel, a);
    const rearSwingarm = lerpBodyPose(prev.rearSwingarm, curr.rearSwingarm, a);
    const rearWheel = lerpBodyPose(prev.rearWheel, curr.rearWheel, a);
    const pelvis = lerpBodyPose(prev.pelvis, curr.pelvis, a);
    const torso = lerpBodyPose(prev.torso, curr.torso, a);
    const head = lerpBodyPose(prev.head, curr.head, a);

    // Recompute rigidly attached world anchors from interpolated chassis & swingarm
    // so forks, shocks, handlebars, exhaust, and rider hip never drift apart between frames!
    const tripleClampWorld = localToWorldPose(chassis, this.tripleClampLocal);
    const handlebarGripWorld = localToWorldPose(chassis, this.handlebarLocal);
    const footpegWorld = localToWorldPose(chassis, this.footpegLocal);
    const seatMountWorld = localToWorldPose(chassis, this.seatMountLocal);
    const swingarmPivotWorld = localToWorldPose(chassis, this.swingarmPivotLocal);
    const rearShockTopWorld = localToWorldPose(chassis, this.rearShockTopLocal);
    const rearShockBottomWorld = localToWorldPose(rearSwingarm, this.rearShockClevisLocalOnSwingarm);
    const countershaftWorld = localToWorldPose(chassis, this.countershaftLocal);
    const exhaustTipWorld = localToWorldPose(chassis, this.exhaustTipLocal);

    const forkDirX = tripleClampWorld.x - frontFork.x;
    const forkDirY = tripleClampWorld.y - frontFork.y;
    const forkDist = Math.max(0.001, Math.hypot(forkDirX, forkDirY));
    const forkCollarWorld: Vec2Point = {
      x: frontFork.x + (forkDirX / forkDist) * Math.min(0.44, forkDist * 0.72),
      y: frontFork.y + (forkDirY / forkDist) * Math.min(0.44, forkDist * 0.72),
    };

    const shoulderWorld = localToWorldPose(torso, { x: 0.03, y: 0.44 });
    const hipWorld = localToWorldPose(pelvis, { x: 0.01, y: -0.02 });

    let ragdollLimbs = snap.ragdollLimbs;
    if (this.crashed && prev.ragdollLimbs && curr.ragdollLimbs) {
      ragdollLimbs = {
        upperArm: lerpLimbPose(prev.ragdollLimbs.upperArm, curr.ragdollLimbs.upperArm, a),
        forearm: lerpLimbPose(prev.ragdollLimbs.forearm, curr.ragdollLimbs.forearm, a),
        thigh: lerpLimbPose(prev.ragdollLimbs.thigh, curr.ragdollLimbs.thigh, a),
        shin: lerpLimbPose(prev.ragdollLimbs.shin, curr.ragdollLimbs.shin, a),
        leftUpperArm: lerpLimbPose(prev.ragdollLimbs.leftUpperArm, curr.ragdollLimbs.leftUpperArm, a),
        leftForearm: lerpLimbPose(prev.ragdollLimbs.leftForearm, curr.ragdollLimbs.leftForearm, a),
        leftThigh: lerpLimbPose(prev.ragdollLimbs.leftThigh, curr.ragdollLimbs.leftThigh, a),
        leftShin: lerpLimbPose(prev.ragdollLimbs.leftShin, curr.ragdollLimbs.leftShin, a),
      };
    }

    return {
      ...snap,
      chassisPos: { x: chassis.x, y: chassis.y },
      chassisAngle: chassis.angle,
      frontForkPos: { x: frontFork.x, y: frontFork.y },
      frontForkAngle: frontFork.angle,
      frontWheelPos: { x: frontWheel.x, y: frontWheel.y },
      frontWheelAngle: frontWheel.angle,
      rearSwingarmPos: { x: rearSwingarm.x, y: rearSwingarm.y },
      rearSwingarmAngle: rearSwingarm.angle,
      rearWheelPos: { x: rearWheel.x, y: rearWheel.y },
      rearWheelAngle: rearWheel.angle,
      tripleClampWorld,
      forkCollarWorld,
      handlebarGripWorld,
      footpegWorld,
      seatMountWorld,
      swingarmPivotWorld,
      rearShockTopWorld,
      rearShockBottomWorld,
      countershaftWorld,
      exhaustTipWorld,
      pelvisPos: { x: pelvis.x, y: pelvis.y },
      pelvisAngle: pelvis.angle,
      torsoPos: { x: torso.x, y: torso.y },
      torsoAngle: torso.angle,
      headPos: { x: head.x, y: head.y },
      headAngle: head.angle,
      shoulderWorld,
      hipWorld,
      riderVisualLeanRad: lerpScalar(prev.riderVisualLeanRad, curr.riderVisualLeanRad, a),
      ragdollLimbs,
    };
  }
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}
