export interface Vec2Point {
  x: number;
  y: number;
}

export type TrackId = 'proving' | 'whoops' | 'hillclimb' | 'tabletop' | 'droprig';

export type PresetId = 'motocross' | 'trials' | 'enduro' | 'supermoto';

export type GameOverReason = 'DRIVER_DOWN' | 'OUT_OF_FUEL' | null;

export type JointId =
  | 'front_fork_slider'
  | 'front_fork_spring'
  | 'front_axle'
  | 'rear_swingarm_pivot'
  | 'rear_monoshock'
  | 'rear_axle'
  | 'rider_seat_spring'
  | 'rider_torso_hinge'
  | 'rider_neck_hinge'
  | 'rider_hand_grip'
  | 'rider_foot_peg';

export interface PhysicsConfig {
  sportFrame?: boolean;
  // 1. Chassis & Mass Distribution
  chassisMass: number; // kg (main frame + engine)
  comOffsetX: number; // m (-0.25 rear to +0.25 front)
  comOffsetY: number; // m (-0.25 lower to +0.15 higher)
  gravity: number; // m/s^2 (positive magnitude)

  // 2. Front Telescopic Fork (Slider + Spring)
  frontForkFreq: number; // Hz
  frontForkDamping: number; // Damping ratio zeta
  frontForkTravel: number; // m
  forkRakeDeg: number; // degrees from vertical

  // 3. Rear Swingarm & Monoshock
  rearShockFreq: number; // Hz
  rearShockDamping: number; // Damping ratio zeta
  rearSwingarmLimitDeg: number; // degrees

  // 4. Wheels, Traction & Drivetrain
  wheelFriction: number;
  rearMotorTorque: number; // N*m
  maxWheelSpeed: number; // rad/s
  wheelAngularDamping: number;

  // 5. Rider Ragdoll, Seat Suspension & Weight Shift
  riderTotalMass: number; // kg
  seatSpringFreq: number; // Hz
  seatSpringDamping: number; // zeta
  leanTorque: number; // N*m
  maxLeanDeg: number; // degrees
}

export interface OverlayOptions {
  showJoints: boolean;
  showForces: boolean;
  showCom: boolean;
  showIk: boolean;
  slowMotion: boolean;
}

export interface ControlInput {
  throttle: number; // 0..1 (GAS pedal / D / ArrowRight)
  brake: number; // 0..1 (BRAKE pedal / A / ArrowLeft)
  lean: number; // -1 (lean back / nose up) .. +1 (lean forward / nose down)
  pump: boolean;
}

export interface GameEvent {
  type: 'coin' | 'fuel' | 'stunt' | 'landing' | 'driverDown';
  stuntKind?: 'wheelie' | 'flip' | 'airtime';
  x: number;
  y: number;
  label?: string;
  value?: number;
  intensity?: number;
}

export interface TelemetrySnapshot {
  speedKmh: number;
  rpmRatio: number; // 0..1 for analog RPM dial
  boostSpeedRatio: number; // 0..1 for analog SPEED/BOOST dial
  pitchDeg: number;
  frontTravelPct: number;
  rearTravelPct: number;
  frontGrounded: boolean;
  rearGrounded: boolean;
  riderLeanDeg: number;
  combinedComLocalX: number;
  airTimeSec: number;
  flipsCount: number;
  wheeliesCount: number;
  distanceM: number;
  maxDistanceM: number;
  fuelPct: number; // 0..100
  outOfFuelTimer: number; // >0 when fuel==0 counting down to 3.0s
  runCoins: number;
  stuntBonusCoins: number;
  crashed: boolean;
  gameOverReason: GameOverReason;
  elbowAngleDeg: number;
  kneeAngleDeg: number;
  rearTorqueNm: number;
  frontSpringForceN: number;
  rearSpringForceN: number;
  seatCompressionPct: number;
}

export interface TrackMeta {
  id: TrackId;
  name: string;
  subtitle: string;
  lengthM: number;
}

export const TRACKS: TrackMeta[] = [
  {
    id: 'proving',
    name: 'Proving Grounds',
    subtitle: 'Mixed rollers, tabletop jump, whoops, and slope test',
    lengthM: 220,
  },
  {
    id: 'whoops',
    name: 'Whoops & Rhythm',
    subtitle: 'High-frequency bumps for fork & monoshock damping',
    lengthM: 190,
  },
  {
    id: 'hillclimb',
    name: 'Steep Hill Climb',
    subtitle: '18° to 40° incline testing CoM weight shift & traction',
    lengthM: 180,
  },
  {
    id: 'tabletop',
    name: 'Big Air Tabletop',
    subtitle: 'Launch ramps for airborne flip torque & landing sag',
    lengthM: 210,
  },
  {
    id: 'droprig',
    name: 'Flat Drop Rig',
    subtitle: 'Level test slab for drop-test spring oscillation analysis',
    lengthM: 120,
  },
];

export const DEFAULT_PHYSICS_CONFIG: PhysicsConfig = {
  chassisMass: 80,
  comOffsetX: 0.05,
  comOffsetY: -0.15,
  gravity: 9.81,

  frontForkFreq: 4.3,
  frontForkDamping: 0.56,
  frontForkTravel: 0.30,
  forkRakeDeg: 26,

  rearShockFreq: 4.7,
  rearShockDamping: 0.58,
  rearSwingarmLimitDeg: 27,

  wheelFriction: 1.72,
  rearMotorTorque: 340,
  maxWheelSpeed: 44,
  wheelAngularDamping: 0.42,

  riderTotalMass: 48,
  seatSpringFreq: 4.0,
  seatSpringDamping: 0.58,
  leanTorque: 185,
  maxLeanDeg: 28,
};

export const PHYSICS_PRESETS: Record<PresetId, { label: string; description: string; config: PhysicsConfig }> = {
  motocross: {
    label: 'Motocross',
    description: 'Balanced long-travel suspension for jumps and whoops',
    config: { ...DEFAULT_PHYSICS_CONFIG },
  },
  trials: {
    label: 'Trials',
    description: 'Lightweight agile frame, snappy rebound, ultra-high tire grip',
    config: {
      ...DEFAULT_PHYSICS_CONFIG,
      chassisMass: 58,
      comOffsetX: -0.02,
      comOffsetY: -0.14,
      frontForkFreq: 5.2,
      frontForkDamping: 0.46,
      frontForkTravel: 0.22,
      forkRakeDeg: 23,
      rearShockFreq: 5.6,
      rearShockDamping: 0.48,
      wheelFriction: 2.35,
      rearMotorTorque: 310,
      maxWheelSpeed: 34,
      seatSpringFreq: 4.6,
      leanTorque: 210,
    },
  },
  enduro: {
    label: 'Enduro',
    description: 'Plush compliant springs tuned to soak up rocky chatter',
    config: {
      ...DEFAULT_PHYSICS_CONFIG,
      chassisMass: 84,
      comOffsetX: 0.02,
      comOffsetY: -0.09,
      frontForkFreq: 3.5,
      frontForkDamping: 0.68,
      frontForkTravel: 0.33,
      forkRakeDeg: 28,
      rearShockFreq: 3.8,
      rearShockDamping: 0.72,
      wheelFriction: 1.85,
      rearMotorTorque: 375,
      maxWheelSpeed: 44,
      seatSpringFreq: 3.2,
      seatSpringDamping: 0.64,
    },
  },
  supermoto: {
    label: 'Supermoto',
    description: 'Stiff, short-travel asphalt suspension with fast gearing',
    config: {
      ...DEFAULT_PHYSICS_CONFIG,
      chassisMass: 82,
      comOffsetX: 0.08,
      comOffsetY: -0.15,
      frontForkFreq: 6.4,
      frontForkDamping: 0.76,
      frontForkTravel: 0.19,
      forkRakeDeg: 24,
      rearShockFreq: 6.8,
      rearShockDamping: 0.78,
      rearSwingarmLimitDeg: 20,
      wheelFriction: 2.1,
      rearMotorTorque: 410,
      maxWheelSpeed: 58,
      seatSpringFreq: 4.8,
      seatSpringDamping: 0.70,
    },
  },
};
