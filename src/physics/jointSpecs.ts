import { computeSpringDamperMetrics } from './ik';
import type { JointId, PhysicsConfig } from './types';

export type EngineTarget = 'unity' | 'godot';

export interface JointSpecItem {
  id: JointId;
  subsystem: 'Chassis & Front Fork' | 'Rear Swingarm & Drive' | 'Rider Ragdoll & IK';
  name: string;
  bodyA: string;
  bodyB: string;
  unityComponent: string;
  godotNode: string;
  keyParameters: Array<{ label: string; value: string }>;
  setupNote: string;
}

export interface RigidBodySpecItem {
  name: string;
  role: string;
  massKg: string;
  collider: string;
  notes: string;
}

export function buildRigidBodySpecs(cfg: PhysicsConfig): RigidBodySpecItem[] {
  const pelvisMass = (cfg.riderTotalMass * 0.24).toFixed(1);
  const torsoMass = (cfg.riderTotalMass * 0.58).toFixed(1);
  const headMass = (cfg.riderTotalMass * 0.18).toFixed(1);

  return [
    {
      name: 'MainFrameChassis',
      role: 'Central sprung mass & engine block',
      massKg: `${cfg.chassisMass.toFixed(0)} kg`,
      collider: 'PolygonCollider2D (5-vertex chamfered hull)',
      notes: `Explicit Center of Mass at (${cfg.comOffsetX.toFixed(2)}m, ${cfg.comOffsetY.toFixed(2)}m); angular drag 0.35`,
    },
    {
      name: 'FrontForkSlider',
      role: 'Unsprung telescopic lower fork leg',
      massKg: '7.5 kg',
      collider: 'BoxCollider2D (0.10 x 0.44m, rake aligned)',
      notes: `Constrained along ${cfg.forkRakeDeg.toFixed(0)}° steering head axis; collision layer ignores chassis`,
    },
    {
      name: 'FrontWheel',
      role: 'High-grip front tire & rim',
      massKg: '9.0 kg',
      collider: 'CircleCollider2D (r = 0.36m)',
      notes: `PhysicsMaterial2D friction = ${cfg.wheelFriction.toFixed(2)}; angular drag = ${cfg.wheelAngularDamping.toFixed(2)}`,
    },
    {
      name: 'RearSwingarm',
      role: 'Pivoted rear suspension linkage arm',
      massKg: '9.5 kg',
      collider: 'BoxCollider2D (0.56 x 0.09m)',
      notes: `2.85:1 mechanical shock leverage ratio from axle (0.60m) to shock clevis (0.28m)`,
    },
    {
      name: 'RearWheel',
      role: 'Driven rear knobby tire & sprocket',
      massKg: '11.5 kg',
      collider: 'CircleCollider2D (r = 0.36m)',
      notes: `Friction = ${cfg.wheelFriction.toFixed(2)}; receives up to ${cfg.rearMotorTorque.toFixed(0)} N·m drive torque`,
    },
    {
      name: 'RiderPelvis',
      role: 'Seat-suspended lower body root',
      massKg: `${pelvisMass} kg`,
      collider: 'CircleCollider2D (r = 0.11m)',
      notes: 'Holds hip IK roots; floats on seat spring-damper to absorb hard landing impulses',
    },
    {
      name: 'RiderTorso',
      role: 'Primary weight-shift mass',
      massKg: `${torsoMass} kg`,
      collider: 'CapsuleCollider2D (0.22 x 0.48m)',
      notes: `Motorized ±${cfg.maxLeanDeg.toFixed(0)}° lean shifts combined CoM fore/aft`,
    },
    {
      name: 'RiderHead',
      role: 'Helmet mass & crash detector',
      massKg: `${headMass} kg`,
      collider: 'CircleCollider2D (r = 0.135m)',
      notes: 'Triggers ragdoll joint detachment when colliding directly with terrain layer',
    },
  ];
}

export function buildJointSpecs(cfg: PhysicsConfig): JointSpecItem[] {
  const frontMetrics = computeSpringDamperMetrics(14.5, cfg.frontForkFreq, cfg.frontForkDamping);
  const rearMetrics = computeSpringDamperMetrics(15.0, cfg.rearShockFreq * 2.85, cfg.rearShockDamping);
  const seatMetrics = computeSpringDamperMetrics(
    cfg.riderTotalMass * 0.24,
    cfg.seatSpringFreq,
    cfg.seatSpringDamping
  );

  return [
    {
      id: 'front_fork_slider',
      subsystem: 'Chassis & Front Fork',
      name: 'Front Telescopic Fork Slider',
      bodyA: 'MainFrameChassis',
      bodyB: 'FrontForkSlider',
      unityComponent: 'SliderJoint2D',
      godotNode: 'GrooveJoint2D',
      keyParameters: [
        { label: 'Angle (Rake)', value: `${(90 + cfg.forkRakeDeg).toFixed(0)}° (rake ${cfg.forkRakeDeg.toFixed(0)}°)` },
        { label: 'Limits', value: `min -0.02 m · max +${cfg.frontForkTravel.toFixed(2)} m` },
        { label: 'Use Motor', value: 'Off (pure travel rail)' },
      ],
      setupNote:
        'Constrains the front wheel strictly along the telescopic stanchion axis and enforces mechanical top-out and bottom-out stops.',
    },
    {
      id: 'front_fork_spring',
      subsystem: 'Chassis & Front Fork',
      name: 'Front Fork Coil Spring',
      bodyA: 'MainFrameChassis (Triple Clamp)',
      bodyB: 'FrontForkSlider (Axle)',
      unityComponent: 'SpringJoint2D',
      godotNode: 'DampedSpringJoint2D',
      keyParameters: [
        { label: 'Frequency / Stiffness', value: `${cfg.frontForkFreq.toFixed(1)} Hz · ${(frontMetrics.stiffnessK / 1000).toFixed(1)} kN/m` },
        { label: 'Damping Ratio ζ', value: `${cfg.frontForkDamping.toFixed(2)} (${frontMetrics.regime})` },
        { label: 'Rest Distance', value: '0.86 m (auto-configured off)' },
      ],
      setupNote:
        'Provides progressive spring-mass-damper rebound along the fork slider. Box2D computes stiffness on reduced mass m_eff = (m1·m2)/(m1+m2).',
    },
    {
      id: 'front_axle',
      subsystem: 'Chassis & Front Fork',
      name: 'Front Wheel Axle Hinge',
      bodyA: 'FrontForkSlider',
      bodyB: 'FrontWheel',
      unityComponent: 'HingeJoint2D',
      godotNode: 'PinJoint2D',
      keyParameters: [
        { label: 'Limits', value: 'Disabled (free 360° spin)' },
        { label: 'Brake Motor', value: `Target 0 rad/s · max ${(cfg.rearMotorTorque * 0.95).toFixed(0)} N·m` },
        { label: 'Tire Friction', value: `μ = ${cfg.wheelFriction.toFixed(2)}` },
      ],
      setupNote:
        'Free-rolling hub during acceleration; activates high-torque zero-speed motor during front braking (70% front brake bias).',
    },
    {
      id: 'rear_swingarm_pivot',
      subsystem: 'Rear Swingarm & Drive',
      name: 'Rear Swingarm Frame Pivot',
      bodyA: 'MainFrameChassis',
      bodyB: 'RearSwingarm',
      unityComponent: 'HingeJoint2D',
      godotNode: 'PinJoint2D + angular clamp',
      keyParameters: [
        { label: 'Anchor', value: '(-0.18 m, -0.25 m) behind engine' },
        { label: 'Angle Limits', value: `-${cfg.rearSwingarmLimitDeg.toFixed(0)}° bump to +8° droop` },
        { label: 'Collide Connected', value: 'false' },
      ],
      setupNote:
        'Allows the rear wheel to track terrain bumps along a realistic arc around the countershaft pivot, preserving chain tension.',
    },
    {
      id: 'rear_monoshock',
      subsystem: 'Rear Swingarm & Drive',
      name: 'Rear Monoshock Coil Spring',
      bodyA: 'MainFrameChassis (Subframe)',
      bodyB: 'RearSwingarm (Lower Clevis)',
      unityComponent: 'SpringJoint2D (or WheelJoint2D)',
      godotNode: 'DampedSpringJoint2D',
      keyParameters: [
        { label: 'Frequency / Lever k', value: `${cfg.rearShockFreq.toFixed(1)} Hz · ${(rearMetrics.stiffnessK / 1000).toFixed(1)} kN/m` },
        { label: 'Damping Ratio ζ', value: `${cfg.rearShockDamping.toFixed(2)} (${rearMetrics.regime})` },
        { label: 'Leverage Ratio', value: '2.85 : 1 (wheel : shock)' },
      ],
      setupNote:
        'Mounted diagonally from subframe to swingarm clevis. Effective joint frequency is multiplied by the 2.85× linkage leverage ratio.',
    },
    {
      id: 'rear_axle',
      subsystem: 'Rear Swingarm & Drive',
      name: 'Rear Motorized Drive Axle',
      bodyA: 'RearSwingarm',
      bodyB: 'RearWheel',
      unityComponent: 'HingeJoint2D (Motorized)',
      godotNode: 'PinJoint2D + apply_torque',
      keyParameters: [
        { label: 'Max Motor Torque', value: `${cfg.rearMotorTorque.toFixed(0)} N·m` },
        { label: 'Max Angular Speed', value: `${cfg.maxWheelSpeed.toFixed(0)} rad/s` },
        { label: 'Rolling Damping', value: `${cfg.wheelAngularDamping.toFixed(2)}` },
      ],
      setupNote:
        'Drives the rear wheel with a velocity-capped motor. Reaction torque naturally compresses the rear monoshock (anti-squat) and lifts the front wheel.',
    },
    {
      id: 'rider_seat_spring',
      subsystem: 'Rider Ragdoll & IK',
      name: 'Pelvis-to-Seat Spring-Damper',
      bodyA: 'MainFrameChassis (Saddle)',
      bodyB: 'RiderPelvis',
      unityComponent: 'SpringJoint2D + SliderJoint2D',
      godotNode: 'DampedSpringJoint2D + GrooveJoint2D',
      keyParameters: [
        { label: 'Frequency / Stiffness', value: `${cfg.seatSpringFreq.toFixed(1)} Hz · ${(seatMetrics.stiffnessK / 1000).toFixed(1)} kN/m` },
        { label: 'Damping Ratio ζ', value: `${cfg.seatSpringDamping.toFixed(2)}` },
        { label: 'Squat Travel', value: '-0.08 m compress to +0.22 m stand' },
      ],
      setupNote:
        'Lets the rider’s hips float above the saddle, compressing on heavy landings and extending when pumping or standing into attack position.',
    },
    {
      id: 'rider_torso_hinge',
      subsystem: 'Rider Ragdoll & IK',
      name: 'Torso Weight-Shift Hinge',
      bodyA: 'RiderPelvis',
      bodyB: 'RiderTorso',
      unityComponent: 'HingeJoint2D (PD Servo Motor)',
      godotNode: 'PinJoint2D + PD torque script',
      keyParameters: [
        { label: 'Lean Range', value: `±${cfg.maxLeanDeg.toFixed(0)}° (neutral -10° forward)` },
        { label: 'Weight-Shift Torque', value: `${cfg.leanTorque.toFixed(0)} N·m` },
        { label: 'Bailout Behavior', value: 'Drop torque to 8 N·m on crash' },
      ],
      setupNote:
        'Drives torso pitch toward the player’s lean target, physically relocating 58% of rider mass fore/aft to control climbs, wheelies, and flips.',
    },
    {
      id: 'rider_neck_hinge',
      subsystem: 'Rider Ragdoll & IK',
      name: 'Helmet Neck Stabilization Hinge',
      bodyA: 'RiderTorso',
      bodyB: 'RiderHead',
      unityComponent: 'HingeJoint2D',
      godotNode: 'PinJoint2D',
      keyParameters: [
        { label: 'Angle Limits', value: '-22° flex to +24° extend' },
        { label: 'Stabilizer Motor', value: 'Soft PD (max 32 N·m)' },
        { label: 'Impact Trigger', value: 'Detaches rider joints on ground hit' },
      ],
      setupNote:
        'Gives the helmet organic inertia bob over whoops while preventing unnatural 180° neck snap during ragdoll tumbles.',
    },
    {
      id: 'rider_hand_grip',
      subsystem: 'Rider Ragdoll & IK',
      name: 'Handlebar IK Grip & Coupling',
      bodyA: 'MainFrameChassis (Red Bar Node)',
      bodyB: 'RiderTorso / Hand Effector',
      unityComponent: 'SpringJoint2D + 2-Bone Analytical IK',
      godotNode: 'DampedSpringJoint2D + 2-Bone IK',
      keyParameters: [
        { label: 'Upper / Forearm Len', value: '0.34 m / 0.32 m (bend down -1)' },
        { label: 'Shoulder Coupling', value: '2.2 Hz · ζ = 0.65 elastic brace' },
        { label: 'Crash Detach', value: 'Spawns hinged Box2D arm ragdoll' },
      ],
      setupNote:
        'Locks the gloved hand onto the red handlebar contact point via Law-of-Cosines IK while the shoulder spring transmits bar push/pull forces.',
    },
    {
      id: 'rider_foot_peg',
      subsystem: 'Rider Ragdoll & IK',
      name: 'Footpeg Ankle IK Anchor',
      bodyA: 'MainFrameChassis (Footpeg)',
      bodyB: 'RiderPelvis / Boot Effector',
      unityComponent: '2-Bone Analytical IK + Breakable Ragdoll',
      godotNode: '2-Bone IK + PinJoint2D on bailout',
      keyParameters: [
        { label: 'Thigh / Shin Len', value: '0.42 m / 0.40 m (knee forward +1)' },
        { label: 'Peg Local Anchor', value: '(-0.14 m, -0.35 m)' },
        { label: 'Knee Flexion', value: 'Dynamic ~75°–145° over seat travel' },
      ],
      setupNote:
        'Dynamically flexes the rider’s knee as the seat spring compresses or extends, keeping boots planted on the pegs until crash detach.',
    },
  ];
}
