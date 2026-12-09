/**
 * Smooth Gameplay & Crash Camera Step Math.
 *
 * Replaces chaotic 60Hz Math.random() screen vibration with a smooth,
 * critically-damped low-frequency impact wave and gentle cinematic follow
 * during crashes so falling/tumbling feels weighty and readable with zero jitter.
 */

export interface CameraFollowConfig {
  lookAheadBaseM: number;
  lookAheadMaxExtraM: number;
  verticalOffsetM: number;
  baseZoom: number;
  minZoom: number;
  maxSpeedZoomOut: number;
  anchorXFrac: number;
  anchorYFrac: number;
}

export interface CameraPose {
  x: number;
  y: number;
  zoom: number;
  shakeX: number;
  shakeY: number;
  anchorXFrac?: number;
  anchorYFrac?: number;
}

export interface CameraStepInput {
  dt: number;
  elapsedSec: number;
  crashed: boolean;
  speedKmh: number;
  airTimeSec: number;
  chassisX: number;
  chassisY: number;
  torsoX: number;
  torsoY: number;
  trauma: number;
  cfg: CameraFollowConfig;
}

export interface CameraStepResult {
  nextTrauma: number;
}

export const CRASH_INITIAL_TRAUMA = 0.34;
export const LANDING_TRAUMA_SCALE = 0.42;

/**
 * Advances `cam` in-place for one frame and returns the decayed trauma level.
 */
export function stepSmoothCamera(
  cam: CameraPose,
  input: CameraStepInput
): CameraStepResult {
  const { dt, elapsedSec, crashed, speedKmh, airTimeSec, chassisX, chassisY, torsoX, torsoY, cfg } =
    input;
  const speedMs = speedKmh / 3.6;

  // During a crash, softly blend chassis and torso and reduce follow stiffness
  // so ragdoll ground bounces never cause jerky camera oscillation.
  const lookAheadX = crashed
    ? 0.32
    : cfg.lookAheadBaseM + Math.min(cfg.lookAheadMaxExtraM, speedMs * 0.18);

  const focusX = crashed ? chassisX * 0.48 + torsoX * 0.52 : chassisX;
  const focusY = crashed ? chassisY * 0.52 + torsoY * 0.48 : chassisY;

  const targetX = focusX + lookAheadX;
  const targetY =
    focusY +
    cfg.verticalOffsetM +
    (crashed ? 0.18 : Math.min(1.15, airTimeSec * 0.52));

  const speedZoomOut = crashed
    ? Math.min(cfg.maxSpeedZoomOut * 0.45, 3.6)
    : Math.min(cfg.maxSpeedZoomOut, speedMs * 0.52 + airTimeSec * 4.6);
  const targetZoom = Math.max(cfg.minZoom, cfg.baseZoom - speedZoomOut);

  const dampX = crashed ? 2.4 : 7.0;
  const dampY = crashed ? 2.0 : airTimeSec > 0.25 ? 4.4 : 5.5;
  const dampZoom = crashed ? 1.9 : 3.8;

  const lerpX = 1 - Math.exp(-dampX * dt);
  const lerpY = 1 - Math.exp(-dampY * dt);
  const lerpZoom = 1 - Math.exp(-dampZoom * dt);

  cam.x += (targetX - cam.x) * lerpX;
  cam.y += (targetY - cam.y) * lerpY;
  cam.zoom += (targetZoom - cam.zoom) * lerpZoom;
  cam.anchorXFrac = cfg.anchorXFrac;
  cam.anchorYFrac = cfg.anchorYFrac;

  // Smooth damped low-frequency thump (zero high-frequency random jitter!)
  let nextTrauma = input.trauma;
  if (nextTrauma > 0.005) {
    const energy = nextTrauma * nextTrauma;
    const maxAmp = crashed ? 4.8 : 6.2;
    cam.shakeX = Math.sin(elapsedSec * 22.0) * Math.cos(elapsedSec * 13.0) * maxAmp * energy;
    cam.shakeY = Math.cos(elapsedSec * 19.0) * maxAmp * 0.82 * energy;
    const decayRate = crashed ? 3.8 : 2.9;
    nextTrauma = Math.max(0, nextTrauma - dt * decayRate);
  } else {
    cam.shakeX = 0;
    cam.shakeY = 0;
    nextTrauma = 0;
  }

  return { nextTrauma };
}
