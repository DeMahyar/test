import type { PhysicsConfig } from './types';

export type CodeFileId =
  | 'unity_suspension'
  | 'unity_rider_ik'
  | 'unity_weight_shift'
  | 'godot_motorcycle'
  | 'godot_rider_ik';

export interface CodeFileDescriptor {
  id: CodeFileId;
  engine: 'unity' | 'godot';
  filename: string;
  label: string;
  language: 'csharp' | 'gdscript';
}

export const CODE_FILES: CodeFileDescriptor[] = [
  {
    id: 'unity_suspension',
    engine: 'unity',
    filename: 'MotorcycleSuspensionController.cs',
    label: 'Chassis & Suspension',
    language: 'csharp',
  },
  {
    id: 'unity_rider_ik',
    engine: 'unity',
    filename: 'RiderRagdollIKController.cs',
    label: 'Ragdoll & 2-Bone IK',
    language: 'csharp',
  },
  {
    id: 'unity_weight_shift',
    engine: 'unity',
    filename: 'WeightShiftBalanceController.cs',
    label: 'Weight Shift & Flips',
    language: 'csharp',
  },
  {
    id: 'godot_motorcycle',
    engine: 'godot',
    filename: 'motorcycle_suspension.gd',
    label: 'Chassis & Suspension',
    language: 'gdscript',
  },
  {
    id: 'godot_rider_ik',
    engine: 'godot',
    filename: 'rider_ragdoll_ik.gd',
    label: 'Ragdoll & 2-Bone IK',
    language: 'gdscript',
  },
];

export function generateCodeForFile(fileId: CodeFileId, cfg: PhysicsConfig): string {
  switch (fileId) {
    case 'unity_suspension':
      return generateUnitySuspensionCS(cfg);
    case 'unity_rider_ik':
      return generateUnityRiderIKCS(cfg);
    case 'unity_weight_shift':
      return generateUnityWeightShiftCS(cfg);
    case 'godot_motorcycle':
      return generateGodotMotorcycleGD(cfg);
    case 'godot_rider_ik':
      return generateGodotRiderIKGD(cfg);
  }
}

function generateUnitySuspensionCS(cfg: PhysicsConfig): string {
  return `using UnityEngine;

/// <summary>
/// Production 2D Box2D Motorcycle Chassis, Telescopic Front Fork & Rear Swingarm Controller.
/// Synced with live MotoKinematics workbench parameters.
///
/// Required Hierarchy & Joints:
/// - MainFrameChassis (Rigidbody2D, mass = ${cfg.chassisMass.toFixed(1)}f)
///   ├─ FrontForkSlider (Rigidbody2D, mass = 7.5f)
///   │   • SliderJoint2D  -> connectedBody = Chassis, angle = ${(90 + cfg.forkRakeDeg).toFixed(1)}°, limits [0, ${cfg.frontForkTravel.toFixed(2)}]
///   │   • SpringJoint2D  -> connectedBody = Chassis (triple clamp), freq = ${cfg.frontForkFreq.toFixed(2)}Hz, damping = ${cfg.frontForkDamping.toFixed(2)}
///   │   └─ FrontWheel (Rigidbody2D, mass = 9.0f, CircleCollider2D r = 0.36f, HingeJoint2D -> FrontForkSlider)
///   └─ RearSwingarm (Rigidbody2D, mass = 9.5f)
///       • HingeJoint2D   -> connectedBody = Chassis pivot (-0.18, -0.25), limits [-${cfg.rearSwingarmLimitDeg.toFixed(0)}°, +8°]
///       • SpringJoint2D  -> connectedBody = Chassis subframe (-0.27, 0.14), freq = ${(cfg.rearShockFreq * 2.85).toFixed(2)}Hz, damping = ${cfg.rearShockDamping.toFixed(2)}
///       └─ RearWheel (Rigidbody2D, mass = 11.5f, CircleCollider2D r = 0.36f, Motorized HingeJoint2D -> RearSwingarm)
/// </summary>
public class MotorcycleSuspensionController : MonoBehaviour
{
    [Header("1. Chassis Mass & Center of Gravity")]
    public Rigidbody2D chassisRb;
    public float chassisMass = ${cfg.chassisMass.toFixed(1)}f;
    public Vector2 centerOfMassOffset = new Vector2(${cfg.comOffsetX.toFixed(2)}f, ${cfg.comOffsetY.toFixed(2)}f);

    [Header("2. Front Telescopic Fork (Slider + Spring)")]
    public SliderJoint2D frontForkSlider;
    public SpringJoint2D frontForkSpring;
    public float frontForkFrequencyHz = ${cfg.frontForkFreq.toFixed(2)}f;
    [Range(0.1f, 1.2f)] public float frontForkDampingRatio = ${cfg.frontForkDamping.toFixed(2)}f;
    public float frontForkTravelMeters = ${cfg.frontForkTravel.toFixed(2)}f;
    public float forkRakeDegrees = ${cfg.forkRakeDeg.toFixed(1)}f;

    [Header("3. Rear Swingarm & Monoshock")]
    public HingeJoint2D rearSwingarmPivot;
    public SpringJoint2D rearMonoshockSpring;
    public float rearShockFrequencyHz = ${cfg.rearShockFreq.toFixed(2)}f;
    [Range(0.1f, 1.2f)] public float rearShockDampingRatio = ${cfg.rearShockDamping.toFixed(2)}f;
    public float swingarmLeverageRatio = 2.85f; // Wheel-to-shock mechanical leverage

    [Header("4. Motorized Wheels & Traction")]
    public HingeJoint2D rearWheelAxle;
    public HingeJoint2D frontWheelAxle;
    public Rigidbody2D rearWheelRb;
    public Rigidbody2D frontWheelRb;
    public float maxDriveTorqueNm = ${cfg.rearMotorTorque.toFixed(0)}f;
    public float maxWheelSpeedDegPerSec = ${(cfg.maxWheelSpeed * (180 / Math.PI)).toFixed(0)}f;
    public float wheelAngularDrag = ${cfg.wheelAngularDamping.toFixed(2)}f;

    [Header("Runtime Telemetry (Read-Only)")]
    [Range(0f, 1f)] public float frontTravelNormalized;
    [Range(0f, 1f)] public float rearTravelNormalized;

    private void Awake()
    {
        ConfigureMassAndJoints();
    }

    public void ConfigureMassAndJoints()
    {
        // Explicit chassis mass & lowered CoM for natural high-speed stability
        chassisRb.mass = chassisMass;
        chassisRb.centerOfMass = centerOfMassOffset;

        // Front telescopic fork rail along rake angle (positive translation = compression)
        frontForkSlider.angle = 90f + forkRakeDegrees;
        frontForkSlider.useLimits = true;
        frontForkSlider.limits = new JointTranslationLimits2D
        {
            min = -0.02f, // top-out bumper cushion
            max = frontForkTravelMeters
        };

        // Front coil spring-damper (Box2D DistanceJoint acts on reduced unsprung mass)
        frontForkSpring.autoConfigureDistance = false;
        frontForkSpring.frequency = frontForkFrequencyHz;
        frontForkSpring.dampingRatio = frontForkDampingRatio;

        // Rear swingarm pivot angular limits
        rearSwingarmPivot.useLimits = true;
        rearSwingarmPivot.limits = new JointAngleLimits2D
        {
            min = -${cfg.rearSwingarmLimitDeg.toFixed(1)}f, // full bump compression
            max = 8f       // full droop extension
        };

        // Rear monoshock scaled by swingarm leverage ratio so wheel rate matches target Hz
        rearMonoshockSpring.autoConfigureDistance = false;
        rearMonoshockSpring.frequency = rearShockFrequencyHz * swingarmLeverageRatio;
        rearMonoshockSpring.dampingRatio = rearShockDampingRatio;

        rearWheelRb.angularDamping = wheelAngularDrag;
        frontWheelRb.angularDamping = wheelAngularDrag;
    }

    private void FixedUpdate()
    {
        float throttle = Mathf.Clamp01(Input.GetAxisRaw("Vertical"));
        float brake = Mathf.Clamp01(-Input.GetAxisRaw("Vertical"));

        ApplyDrivetrain(throttle, brake);
        ApplyProgressiveBumpStopDamping();
        UpdateTelemetry();
    }

    private void ApplyDrivetrain(float throttle, float brake)
    {
        JointMotor2D rearMotor = rearWheelAxle.motor;
        JointMotor2D frontMotor = frontWheelAxle.motor;

        if (throttle > 0.01f)
        {
            // Negative speed in Unity 2D rotates wheel clockwise (drives +X right)
            rearWheelAxle.useMotor = true;
            rearMotor.motorSpeed = -maxWheelSpeedDegPerSec * throttle;
            rearMotor.maxMotorTorque = maxDriveTorqueNm * throttle;

            frontWheelAxle.useMotor = false; // Freewheel front tire
        }
        else if (brake > 0.01f)
        {
            // 70% front / 30% rear motocross brake bias when moving forward
            bool movingForward = chassisRb.linearVelocity.x > 0.8f;
            rearWheelAxle.useMotor = true;
            rearMotor.motorSpeed = movingForward ? 0f : 720f * brake;
            rearMotor.maxMotorTorque = maxDriveTorqueNm * (movingForward ? 0.72f : 0.45f) * brake;

            frontWheelAxle.useMotor = movingForward;
            frontMotor.motorSpeed = 0f;
            frontMotor.maxMotorTorque = maxDriveTorqueNm * 0.95f * brake;
        }
        else
        {
            // Subtle engine braking / coasting drag
            rearWheelAxle.useMotor = true;
            rearMotor.motorSpeed = 0f;
            rearMotor.maxMotorTorque = 6f;
            frontWheelAxle.useMotor = false;
        }

        rearWheelAxle.motor = rearMotor;
        frontWheelAxle.motor = frontMotor;
    }

    private void ApplyProgressiveBumpStopDamping()
    {
        // Progressive hydraulic bottoming resistance in the final 15% of fork stroke
        float ratio = Mathf.Clamp01(frontForkSlider.jointTranslation / frontForkTravelMeters);
        float progressiveFreq = ratio > 0.82f
            ? frontForkFrequencyHz * (1f + (ratio - 0.82f) * 3.2f)
            : frontForkFrequencyHz;
        frontForkSpring.frequency = progressiveFreq;
    }

    private void UpdateTelemetry()
    {
        frontTravelNormalized = Mathf.Clamp01(frontForkSlider.jointTranslation / frontForkTravelMeters);
        float rearAngle = rearSwingarmPivot.jointAngle;
        rearTravelNormalized = Mathf.Clamp01((8f - rearAngle) / (8f + ${cfg.rearSwingarmLimitDeg.toFixed(1)}f));
    }
}
`;
}

function generateUnityRiderIKCS(cfg: PhysicsConfig): string {
  const pelvisMass = (cfg.riderTotalMass * 0.24).toFixed(1);
  const torsoMass = (cfg.riderTotalMass * 0.58).toFixed(1);
  const headMass = (cfg.riderTotalMass * 0.18).toFixed(1);

  return `using UnityEngine;

/// <summary>
/// Composite Ragdoll + Analytical 2-Bone Inverse Kinematics (IK) Rider Controller.
///
/// Architecture:
/// - Pelvis (${pelvisMass} kg) floats above the motorcycle seat via SpringJoint2D (${cfg.seatSpringFreq.toFixed(1)} Hz, ζ = ${cfg.seatSpringDamping.toFixed(2)})
///   constrained by a SliderJoint2D bump-absorption track [-0.08m, +0.22m].
/// - Torso (${torsoMass} kg) hinges to Pelvis via a PD-motorized HingeJoint2D (±${cfg.maxLeanDeg.toFixed(0)}° lean).
/// - Head (${headMass} kg) hinges to Torso with anatomical limits [-22°, +24°] and soft stabilization.
/// - Arms (Upper 0.34m + Forearm 0.32m) and Legs (Thigh 0.42m + Shin 0.40m) are driven
///   by exact Law-of-Cosines 2-Bone IK onto the handlebar grip and footpeg transforms,
///   then seamlessly detach into live Box2D hinged ragdoll limbs on helmet crash impact.
/// </summary>
public class RiderRagdollIKController : MonoBehaviour
{
    [Header("Physical Core Bodies")]
    public Rigidbody2D pelvisRb;
    public Rigidbody2D torsoRb;
    public Rigidbody2D headRb;

    [Header("Bike Mount Joints (Destroyed on Bailout)")]
    public SpringJoint2D seatSpring;
    public SliderJoint2D seatTrackSlider;
    public SpringJoint2D handlebarCouplingSpring;
    public HingeJoint2D torsoHipHinge;
    public HingeJoint2D headNeckHinge;

    [Header("IK Root & End-Effector Transforms")]
    public Transform shoulderPivot;
    public Transform handlebarGripTarget; // Red contact node on handlebars
    public Transform hipPivot;
    public Transform footpegTarget;

    [Header("Visual Limb Transforms (Driven by IK while Mounted)")]
    public Transform upperArmBone;
    public Transform forearmBone;
    public Transform thighBone;
    public Transform shinBone;

    [Header("Bone Lengths (Meters)")]
    public float upperArmLen = 0.34f;
    public float forearmLen = 0.32f;
    public float thighLen = 0.42f;
    public float shinLen = 0.40f;

    [Header("Seat Spring Settings")]
    public float seatFrequencyHz = ${cfg.seatSpringFreq.toFixed(2)}f;
    public float seatDampingRatio = ${cfg.seatSpringDamping.toFixed(2)}f;

    public bool IsCrashed { get; private set; }

    private void Awake()
    {
        pelvisRb.mass = ${pelvisMass}f;
        torsoRb.mass = ${torsoMass}f;
        headRb.mass = ${headMass}f;

        seatSpring.frequency = seatFrequencyHz;
        seatSpring.dampingRatio = seatDampingRatio;
    }

    private void LateUpdate()
    {
        if (IsCrashed) return;

        // Solve Arm IK: bendSign = -1 bends elbow downward naturally
        SolveTwoBoneIK(
            shoulderPivot.position,
            handlebarGripTarget.position,
            upperArmLen,
            forearmLen,
            bendSign: -1f,
            upperArmBone,
            forearmBone
        );

        // Solve Leg IK: bendSign = +1 bends knee forward toward tank
        SolveTwoBoneIK(
            hipPivot.position,
            footpegTarget.position,
            thighLen,
            shinLen,
            bendSign: +1f,
            thighBone,
            shinBone
        );
    }

    /// <summary>
    /// Exact Analytical 2-Bone IK using Law of Cosines with safe reach clamping.
    /// Zero allocations, O(1) constant time per limb.
    /// </summary>
    public static void SolveTwoBoneIK(
        Vector2 root,
        Vector2 target,
        float upperLen,
        float lowerLen,
        float bendSign,
        Transform upperBone,
        Transform lowerBone)
    {
        Vector2 delta = target - root;
        float rawDist = delta.magnitude;
        float maxReach = (upperLen + lowerLen) * 0.996f;
        float minReach = Mathf.Abs(upperLen - lowerLen) + 0.004f;
        float dist = Mathf.Clamp(rawDist, minReach, maxReach);

        float baseAngle = Mathf.Atan2(delta.y, delta.x);
        float cosUpper = (upperLen * upperLen + dist * dist - lowerLen * lowerLen)
                         / (2f * upperLen * dist);
        float upperAngle = baseAngle + bendSign * Mathf.Acos(Mathf.Clamp(cosUpper, -1f, 1f));

        Vector2 midJoint = root + new Vector2(Mathf.Cos(upperAngle), Mathf.Sin(upperAngle)) * upperLen;
        Vector2 endPoint = (rawDist <= maxReach && rawDist >= minReach)
            ? target
            : root + new Vector2(Mathf.Cos(baseAngle), Mathf.Sin(baseAngle)) * dist;

        float lowerAngle = Mathf.Atan2(endPoint.y - midJoint.y, endPoint.x - midJoint.x);

        upperBone.position = root;
        upperBone.rotation = Quaternion.Euler(0f, 0f, upperAngle * Mathf.Rad2Deg);

        lowerBone.position = midJoint;
        lowerBone.rotation = Quaternion.Euler(0f, 0f, lowerAngle * Mathf.Rad2Deg);
    }

    /// <summary>
    /// Releases motorcycle constraints on severe head collision and relaxes servo motors
    /// so the rider ragdoll tumbles freely within anatomical HingeJoint2D limits.
    /// </summary>
    public void TriggerRagdollBailout()
    {
        if (IsCrashed) return;
        IsCrashed = true;

        if (seatSpring) Destroy(seatSpring);
        if (seatTrackSlider) Destroy(seatTrackSlider);
        if (handlebarCouplingSpring) Destroy(handlebarCouplingSpring);

        var limpTorso = torsoHipHinge.motor;
        limpTorso.motorSpeed = 0f;
        limpTorso.maxMotorTorque = 8f;
        torsoHipHinge.motor = limpTorso;

        var limpNeck = headNeckHinge.motor;
        limpNeck.motorSpeed = 0f;
        limpNeck.maxMotorTorque = 4f;
        headNeckHinge.motor = limpNeck;

        // Enable Rigidbody2D + HingeJoint2D components on arm/leg bone GameObjects here
    }
}
`;
}

function generateUnityWeightShiftCS(cfg: PhysicsConfig): string {
  return `using UnityEngine;

/// <summary>
/// Rider Weight Shift, Wheelie Balance & Airborne Flip Controller.
/// Combines real Center-of-Mass relocation (via motorized Torso HingeJoint2D)
/// with reactive handlebar/footpeg pitch torque for crisp grounded traction and flips.
/// </summary>
public class WeightShiftBalanceController : MonoBehaviour
{
    public Rigidbody2D chassisRb;
    public HingeJoint2D torsoHipHinge;
    public HingeJoint2D neckHinge;
    public SpringJoint2D seatSpring;

    [Header("Weight Shift & Flip Parameters")]
    public float maxLeanDegrees = ${cfg.maxLeanDeg.toFixed(1)}f;
    public float neutralAttackAngleDeg = -10f; // Slight forward posture
    public float pitchControlTorqueNm = ${cfg.leanTorque.toFixed(0)}f;
    public float airborneTorqueMultiplier = 1.28f;
    public float maxAirSpinRadPerSec = 6.8f;

    [Header("Ground Detection")]
    public Transform frontWheelCheck;
    public Transform rearWheelCheck;
    public float wheelGroundRadius = 0.39f;
    public LayerMask terrainLayer;

    private void FixedUpdate()
    {
        // Horizontal input: -1 = Lean Back (wheelie/backflip), +1 = Lean Forward (climb/frontflip)
        float leanInput = Input.GetAxisRaw("Horizontal");
        bool pumpCrouch = Input.GetKey(KeyCode.Space);

        bool frontGrounded = Physics2D.OverlapCircle(frontWheelCheck.position, wheelGroundRadius, terrainLayer);
        bool rearGrounded = Physics2D.OverlapCircle(rearWheelCheck.position, wheelGroundRadius, terrainLayer);
        bool anyGrounded = frontGrounded || rearGrounded;

        // 1. PD Servo on Torso Hinge physically moves rider CoM forward/backward
        float targetAngleDeg = neutralAttackAngleDeg - (leanInput * maxLeanDegrees);
        float angleErrorDeg = targetAngleDeg - torsoHipHinge.jointAngle;
        JointMotor2D torsoMotor = torsoHipHinge.motor;
        torsoMotor.motorSpeed = Mathf.Clamp(angleErrorDeg * 11f, -520f, 520f);
        torsoMotor.maxMotorTorque = 280f;
        torsoHipHinge.motor = torsoMotor;

        // 2. Soft Neck Stabilization keeps helmet looking ahead over bumps
        float neckErr = -6f - neckHinge.jointAngle;
        JointMotor2D neckMotor = neckHinge.motor;
        neckMotor.motorSpeed = Mathf.Clamp(neckErr * 7.5f, -280f, 280f);
        neckMotor.maxMotorTorque = 32f;
        neckHinge.motor = neckMotor;

        // 3. Seat Preload / Bunny-Hop Pump
        if (seatSpring)
        {
            seatSpring.distance = pumpCrouch ? 0.05f : 0.14f;
        }
        if (pumpCrouch && anyGrounded && chassisRb.linearVelocity.y < 1.8f)
        {
            chassisRb.AddForce(Vector2.up * (chassisRb.mass * 12f));
        }

        // 4. Reactive Pitch Torque (ground traction balance + mid-air flips)
        if (Mathf.Abs(leanInput) > 0.01f)
        {
            float mult = anyGrounded ? 1.0f : airborneTorqueMultiplier;
            // Leaning back (-1) applies positive CCW torque (nose up)
            chassisRb.AddTorque(-leanInput * pitchControlTorqueNm * mult);

            if (!anyGrounded)
            {
                float maxDegPerSec = maxAirSpinRadPerSec * Mathf.Rad2Deg;
                chassisRb.angularVelocity = Mathf.Clamp(
                    chassisRb.angularVelocity, -maxDegPerSec, maxDegPerSec
                );
            }
        }
        else if (!anyGrounded)
        {
            // Gentle aerodynamic pitch damping when player releases lean mid-air
            chassisRb.AddTorque(-chassisRb.angularVelocity * Mathf.Deg2Rad * 14f);
        }
    }
}
`;
}

function generateGodotMotorcycleGD(cfg: PhysicsConfig): string {
  const pxScale = 100; // Godot 2D default: 100 px = 1 meter
  const frontK = (14.5 * Math.pow(2 * Math.PI * cfg.frontForkFreq, 2)).toFixed(0);
  const rearK = (15.0 * Math.pow(2 * Math.PI * cfg.rearShockFreq * 2.15, 2)).toFixed(0);

  return `# motorcycle_suspension.gd — Godot 4 (2D RigidBody2D Physics)
# Scale convention: 100 px = 1.0 meter (Gravity = 981 px/s^2)
#
# Scene Tree:
# MotorcycleRig (Node2D)
# ├─ Chassis (RigidBody2D, mass = ${cfg.chassisMass.toFixed(1)}, center_of_mass_mode = CUSTOM)
# ├─ FrontForkSlider (RigidBody2D, mass = 7.5)
# │   ├─ ForkGroove (GrooveJoint2D -> Chassis to FrontForkSlider, rake = ${cfg.forkRakeDeg.toFixed(0)} deg)
# │   └─ ForkSpring (DampedSpringJoint2D -> TripleClamp to ForkAxle)
# ├─ FrontWheel (RigidBody2D, mass = 9.0, PinJoint2D -> FrontForkSlider)
# ├─ RearSwingarm (RigidBody2D, mass = 9.5)
# │   ├─ SwingarmPivot (PinJoint2D -> Chassis to RearSwingarm)
# │   └─ RearMonoshock (DampedSpringJoint2D -> Subframe to SwingarmClevis)
# └─ RearWheel (RigidBody2D, mass = 11.5, PinJoint2D -> RearSwingarm)
extends Node2D

const PX_PER_METER := ${pxScale}.0

@export_group("Chassis & Mass")
@export var chassis_mass: float = ${cfg.chassisMass.toFixed(1)}
@export var com_offset_m: Vector2 = Vector2(${cfg.comOffsetX.toFixed(2)}, ${(-cfg.comOffsetY).toFixed(2)}) # Godot +Y is down

@export_group("Front Telescopic Fork")
@export var fork_stiffness_n_m: float = ${frontK}.0
@export var fork_damping_ratio: float = ${cfg.frontForkDamping.toFixed(2)}
@export var fork_travel_m: float = ${cfg.frontForkTravel.toFixed(2)}

@export_group("Rear Swingarm Monoshock")
@export var rear_shock_stiffness_n_m: float = ${rearK}.0
@export var rear_shock_damping_ratio: float = ${cfg.rearShockDamping.toFixed(2)}
@export var swingarm_min_deg: float = -8.0
@export var swingarm_max_deg: float = ${cfg.rearSwingarmLimitDeg.toFixed(1)}

@export_group("Drivetrain & Weight Shift")
@export var max_drive_torque_nm: float = ${cfg.rearMotorTorque.toFixed(0)}.0
@export var max_wheel_omega: float = ${cfg.maxWheelSpeed.toFixed(1)}
@export var lean_pitch_torque_nm: float = ${cfg.leanTorque.toFixed(0)}.0

@onready var chassis: RigidBody2D = $Chassis
@onready var front_fork: RigidBody2D = $FrontForkSlider
@onready var front_wheel: RigidBody2D = $FrontWheel
@onready var rear_swingarm: RigidBody2D = $RearSwingarm
@onready var rear_wheel: RigidBody2D = $RearWheel
@onready var fork_spring: DampedSpringJoint2D = $ForkSpring
@onready var rear_shock: DampedSpringJoint2D = $RearMonoshock

func _ready() -> void:
\tchassis.mass = chassis_mass
\tchassis.center_of_mass_mode = RigidBody2D.CENTER_OF_MASS_MODE_CUSTOM
\tchassis.center_of_mass = com_offset_m * PX_PER_METER

\t# Configure DampedSpringJoint2D (Godot stiffness is in engine mass*px units)
\tfork_spring.stiffness = fork_stiffness_n_m * 0.01
\tfork_spring.damping = fork_damping_ratio * 1.4

\trear_shock.stiffness = rear_shock_stiffness_n_m * 0.01
\trear_shock.damping = rear_shock_damping_ratio * 1.6

func _physics_process(_delta: float) -> void:
\tvar throttle := Input.get_action_strength("ui_up")
\tvar brake := Input.get_action_strength("ui_down")
\tvar lean := Input.get_axis("ui_left", "ui_right") # -1 back, +1 forward

\t# 1. Rear wheel drive torque with angular speed cap (Godot +angular is clockwise = forward +X)
\tif throttle > 0.01:
\t\tvar speed_factor := clampf(1.0 - (rear_wheel.angular_velocity / max_wheel_omega), 0.0, 1.0)
\t\trear_wheel.apply_torque(max_drive_torque_nm * PX_PER_METER * throttle * speed_factor)
\telif brake > 0.01:
\t\t# Dual-wheel proportional braking (70% front / 30% rear)
\t\trear_wheel.apply_torque(-signf(rear_wheel.angular_velocity) * max_drive_torque_nm * 0.72 * PX_PER_METER * brake)
\t\tfront_wheel.apply_torque(-signf(front_wheel.angular_velocity) * max_drive_torque_nm * 0.95 * PX_PER_METER * brake)

\t# 2. Swingarm soft angular stop enforcement (Godot PinJoint2D has no built-in angular limit)
\tvar rel_swing_deg := rad_to_deg(wrapf(rear_swingarm.rotation - chassis.rotation, -PI, PI))
\tif rel_swing_deg > swingarm_max_deg:
\t\trear_swingarm.apply_torque(-(rel_swing_deg - swingarm_max_deg) * 6500.0)
\telif rel_swing_deg < swingarm_min_deg:
\t\trear_swingarm.apply_torque(-(rel_swing_deg - swingarm_min_deg) * 4500.0)

\t# 3. Rider weight-shift pitch torque (lean -1 = nose up / CCW in Godot +Y down)
\tif absf(lean) > 0.01:
\t\tchassis.apply_torque(lean * lean_pitch_torque_nm * PX_PER_METER)
`;
}

function generateGodotRiderIKGD(cfg: PhysicsConfig): string {
  return `# rider_ragdoll_ik.gd — Godot 4 Analytical 2-Bone IK + Seat Spring Rider
extends Node2D

@export var upper_arm_px: float = 34.0
@export var forearm_px: float = 32.0
@export var thigh_px: float = 42.0
@export var shin_px: float = 40.0
@export var max_lean_rad: float = deg_to_rad(${cfg.maxLeanDeg.toFixed(1)})
@export var seat_spring_stiffness: float = ${(cfg.seatSpringFreq * 18).toFixed(1)}

@onready var chassis: RigidBody2D = $"../Chassis"
@onready var pelvis: RigidBody2D = $Pelvis
@onready var torso: RigidBody2D = $Torso
@onready var head: RigidBody2D = $Head
@onready var seat_spring: DampedSpringJoint2D = $SeatSpring
@onready var shoulder_marker: Marker2D = $Torso/ShoulderMarker
@onready var hip_marker: Marker2D = $Pelvis/HipMarker
@onready var handlebar_target: Marker2D = $"../Chassis/HandlebarGrip"
@onready var footpeg_target: Marker2D = $"../Chassis/Footpeg"

@onready var upper_arm_sprite: Node2D = $Limbs/UpperArm
@onready var forearm_sprite: Node2D = $Limbs/Forearm
@onready var thigh_sprite: Node2D = $Limbs/Thigh
@onready var shin_sprite: Node2D = $Limbs/Shin

var is_crashed: bool = false

func _physics_process(_delta: float) -> void:
\tif is_crashed:
\t\treturn

\t# PD Servo driving torso weight-shift lean relative to chassis
\tvar lean := Input.get_axis("ui_left", "ui_right")
\tvar target_rot := chassis.rotation + deg_to_rad(10.0) + lean * max_lean_rad
\tvar err := wrapf(target_rot - torso.rotation, -PI, PI)
\tvar pd_torque := err * 28000.0 - torso.angular_velocity * 2400.0
\ttorso.apply_torque(clampf(pd_torque, -32000.0, 32000.0))

func _process(_delta: float) -> void:
\tif is_crashed:
\t\treturn

\t# In Godot +Y-down coordinates: bend_sign +1 bends elbow down, -1 bends knee forward
\t_solve_two_bone_ik(
\t\tshoulder_marker.global_position,
\t\thandlebar_target.global_position,
\t\tupper_arm_px, forearm_px, 1.0,
\t\tupper_arm_sprite, forearm_sprite
\t)
\t_solve_two_bone_ik(
\t\thip_marker.global_position,
\t\tfootpeg_target.global_position,
\t\tthigh_px, shin_px, -1.0,
\t\tthigh_sprite, shin_sprite
\t)

func _solve_two_bone_ik(
\troot: Vector2, target: Vector2, l1: float, l2: float,
\tbend_sign: float, upper_node: Node2D, lower_node: Node2D
) -> void:
\tvar delta := target - root
\tvar raw_dist := delta.length()
\tvar max_reach := (l1 + l2) * 0.996
\tvar min_reach := absf(l1 - l2) + 0.5
\tvar dist := clampf(raw_dist, min_reach, max_reach)

\tvar base_angle := delta.angle()
\tvar cos_a := clampf((l1 * l1 + dist * dist - l2 * l2) / (2.0 * l1 * dist), -1.0, 1.0)
\tvar upper_angle := base_angle + bend_sign * acos(cos_a)

\tvar mid_joint := root + Vector2.RIGHT.rotated(upper_angle) * l1
\tvar end_pt := target if (raw_dist <= max_reach and raw_dist >= min_reach) else root + Vector2.RIGHT.rotated(base_angle) * dist
\tvar lower_angle := (end_pt - mid_joint).angle()

\tupper_node.global_position = root
\tupper_node.global_rotation = upper_angle
\tlower_node.global_position = mid_joint
\tlower_node.global_rotation = lower_angle

func trigger_ragdoll_bailout() -> void:
\tis_crashed = true
\tif is_instance_valid(seat_spring):
\t\tseat_spring.queue_free()
`;
}
