/**
 * Independent Death Animation State Machine for Jamshid's 2D Articulated Ragdoll.
 *
 * State flow:
 *   Alive -> CrashTriggered -> ImpactReaction -> Falling -> GroundContact -> Settling -> DeathComplete
 *
 * Guarantees:
 * - Death event triggers strictly ONCE per run (idempotent guard).
 * - Smooth progressive damping during Settling prevents ground micro-jitter.
 * - Adapts total duration naturally (~1.35s - 2.35s) to fall height & impact speed,
 *   with a hard safety ceiling so Game Over never stalls on steep slopes.
 * - Pure TypeScript with zero DOM dependencies for deterministic unit testing.
 */

export type DeathAnimPhase =
  | 'Alive'
  | 'CrashTriggered'
  | 'ImpactReaction'
  | 'Falling'
  | 'GroundContact'
  | 'Settling'
  | 'DeathComplete';

export interface DeathAnimState {
  phase: DeathAnimPhase;
  elapsedSec: number;
  phaseElapsedSec: number;
  impactCount: number;
  maxImpactSpeedMps: number;
  settleHoldSec: number;
  /** Progressive joint & body damping multiplier (1.0 in air -> up to 2.9 while settling). */
  ragdollDampingScale: number;
  /** Subtle brief hit-reaction slow-mo (0.68x for 0.25s) returning smoothly to 1.0x. */
  timeScale: number;
  /** True strictly once phase reaches DeathComplete. */
  readyForGameOver: boolean;
}

export interface DeathAnimStepInput {
  dt: number;
  /** True if any ragdoll body (pelvis/torso/head/limbs) is currently touching terrain. */
  anyBodyGrounded: boolean;
  /** Peak ground impact speed recorded on this step (m/s), 0 if no new impact. */
  newImpactSpeedMps: number;
  /** Current linear speed of the ragdoll torso/pelvis center (m/s). */
  bodyLinearSpeedMps: number;
  /** Current max angular speed across ragdoll core bodies (rad/s). */
  bodyAngularSpeedRadSec: number;
}

export const DEATH_ANIM_TUNING = {
  impactReactionDurationSec: 0.14,
  minTotalDurationSec: 1.35,
  maxTotalDurationSec: 2.35,
  settleSpeedThresholdMps: 0.42,
  settleOmegaThresholdRadSec: 0.85,
  settleHoldRequiredSec: 0.34,
  groundBounceToSettleSpeedMps: 1.55,
  slowMoDurationSec: 0.28,
  slowMoMinScale: 0.68,
} as const;

export function createInitialDeathAnimState(): DeathAnimState {
  return {
    phase: 'Alive',
    elapsedSec: 0,
    phaseElapsedSec: 0,
    impactCount: 0,
    maxImpactSpeedMps: 0,
    settleHoldSec: 0,
    ragdollDampingScale: 1.0,
    timeScale: 1.0,
    readyForGameOver: false,
  };
}

/**
 * Triggers the death state machine strictly once. Repeated calls while already
 * dead are safely ignored.
 */
export function triggerDeathAnim(state: DeathAnimState): boolean {
  if (state.phase !== 'Alive') return false;
  state.phase = 'CrashTriggered';
  state.elapsedSec = 0;
  state.phaseElapsedSec = 0;
  state.impactCount = 0;
  state.maxImpactSpeedMps = 0;
  state.settleHoldSec = 0;
  state.ragdollDampingScale = 1.0;
  state.timeScale = DEATH_ANIM_TUNING.slowMoMinScale;
  state.readyForGameOver = false;
  return true;
}

function transitionTo(state: DeathAnimState, next: DeathAnimPhase): void {
  if (state.phase === next) return;
  state.phase = next;
  state.phaseElapsedSec = 0;
}

/**
 * Advances the Death Animation State Machine by `dt` seconds based on live ragdoll telemetry.
 */
export function stepDeathAnimState(
  state: DeathAnimState,
  input: DeathAnimStepInput
): DeathAnimPhase {
  if (state.phase === 'Alive' || state.phase === 'DeathComplete') {
    return state.phase;
  }

  const dt = Math.min(Math.max(input.dt, 0.001), 0.05);
  state.elapsedSec += dt;
  state.phaseElapsedSec += dt;

  if (input.newImpactSpeedMps > 0.35) {
    state.impactCount += 1;
    if (input.newImpactSpeedMps > state.maxImpactSpeedMps) {
      state.maxImpactSpeedMps = input.newImpactSpeedMps;
    }
  }

  // Smooth brief impact slow-mo recovering to 1.0x so fall & slide feel crisp and dramatic
  if (state.elapsedSec < DEATH_ANIM_TUNING.slowMoDurationSec) {
    const t = state.elapsedSec / DEATH_ANIM_TUNING.slowMoDurationSec;
    state.timeScale =
      DEATH_ANIM_TUNING.slowMoMinScale + (1 - DEATH_ANIM_TUNING.slowMoMinScale) * (t * t);
  } else {
    state.timeScale = 1.0;
  }

  if (state.phase === 'CrashTriggered') {
    transitionTo(state, 'ImpactReaction');
  }

  if (state.phase === 'ImpactReaction') {
    state.ragdollDampingScale = 1.0;
    if (state.phaseElapsedSec >= DEATH_ANIM_TUNING.impactReactionDurationSec) {
      if (input.anyBodyGrounded && input.bodyLinearSpeedMps < DEATH_ANIM_TUNING.groundBounceToSettleSpeedMps) {
        transitionTo(state, 'GroundContact');
      } else {
        transitionTo(state, 'Falling');
      }
    }
  } else if (state.phase === 'Falling') {
    state.ragdollDampingScale = 1.0;
    if (input.anyBodyGrounded || input.newImpactSpeedMps > 0.4) {
      transitionTo(state, 'GroundContact');
    }
  } else if (state.phase === 'GroundContact') {
    state.ragdollDampingScale = 1.45;
    if (!input.anyBodyGrounded && state.phaseElapsedSec < 0.25 && input.bodyLinearSpeedMps > 2.4) {
      // Big bounce back into the air
      transitionTo(state, 'Falling');
    } else if (
      input.anyBodyGrounded &&
      (state.phaseElapsedSec >= 0.22 || input.bodyLinearSpeedMps < DEATH_ANIM_TUNING.groundBounceToSettleSpeedMps)
    ) {
      transitionTo(state, 'Settling');
    }
  } else if (state.phase === 'Settling') {
    // Progressive damping smooths out limb micro-oscillation so Jamshid comes to a clean rest
    const settleProgress = Math.min(1, state.phaseElapsedSec / 0.75);
    state.ragdollDampingScale = 1.65 + settleProgress * 1.25;

    const isLowEnergy =
      input.bodyLinearSpeedMps <= DEATH_ANIM_TUNING.settleSpeedThresholdMps &&
      input.bodyAngularSpeedRadSec <= DEATH_ANIM_TUNING.settleOmegaThresholdRadSec;

    if (isLowEnergy) {
      state.settleHoldSec += dt;
    } else {
      state.settleHoldSec = Math.max(0, state.settleHoldSec - dt * 0.5);
    }

    if (
      state.elapsedSec >= DEATH_ANIM_TUNING.minTotalDurationSec &&
      state.settleHoldSec >= DEATH_ANIM_TUNING.settleHoldRequiredSec
    ) {
      transitionTo(state, 'DeathComplete');
      state.readyForGameOver = true;
      state.timeScale = 1.0;
      return state.phase;
    }
  }

  // Hard safety completion cap so steep slopes or rolling wheels never stall Game Over
  if (state.elapsedSec >= DEATH_ANIM_TUNING.maxTotalDurationSec) {
    transitionTo(state, 'DeathComplete');
    state.readyForGameOver = true;
    state.timeScale = 1.0;
  }

  return state.phase;
}
