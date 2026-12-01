import React, { useEffect, useRef, useState } from 'react';
import { MotorcycleWorld } from '../physics/motorcycleWorld';
import { MotoSoundEngine } from '../physics/soundEngine';
import { STAGES, type StageId } from '../physics/stages';
import { evaluateArcadeTerrainY } from '../physics/terrain';
import type {
  ControlInput,
  GameOverReason,
  JointId,
  OverlayOptions,
  PhysicsConfig,
  TelemetrySnapshot,
} from '../physics/types';
import { AnalogGauge } from './AnalogGauge';
import { renderMotorcycleScene, VisualFXPool, type CameraState } from './motoRenderer';

export interface RunResultSummary {
  reason: GameOverReason;
  stageId: StageId;
  distanceM: number;
  isNewBest: boolean;
  previousBestM: number;
  runCoins: number;
  stuntBonusCoins: number;
  flipsCount: number;
}

interface SimulationViewportProps {
  stageId: StageId;
  config: PhysicsConfig;
  bestDistanceM: number;
  paused: boolean;
  soundMuted: boolean;
  overlays: OverlayOptions;
  highlightedJoint: JointId | null;
  resetSignal: number;
  onPauseRequest: () => void;
  onQuickRestart: () => void;
  onToggleDevInspector: () => void;
  onGameOver: (summary: RunResultSummary) => void;
}

const FuelCanIcon: React.FC = () => (
  <svg viewBox="0 0 36 38" className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 drop-shadow-[0_2px_2px_rgba(0,0,0,0.45)]" aria-hidden="true">
    <path
      d="M7 9 L14 4 L25 4 L29 9 L29 33 Q29 35 27 35 L9 35 Q7 35 7 33 Z"
      fill="#EF4444"
      stroke="#11161E"
      strokeWidth="2.8"
      strokeLinejoin="round"
    />
    <rect x="21" y="2" width="6" height="5" rx="1.2" fill="#FACC15" stroke="#11161E" strokeWidth="2.2" />
    <rect x="11" y="8" width="8" height="4" rx="1.5" fill="#7F1D1D" stroke="#11161E" strokeWidth="1.6" />
    <path d="M12 17 L24 29 M24 17 L12 29" stroke="#991B1B" strokeWidth="2.8" strokeLinecap="round" />
  </svg>
);

const HudCoinIcon: React.FC = () => (
  <svg viewBox="0 0 32 32" className="w-7 h-7 sm:w-8 sm:h-8 shrink-0 drop-shadow-[0_2px_2px_rgba(0,0,0,0.45)]" aria-hidden="true">
    <circle cx="16" cy="16" r="14" fill="#FACC15" stroke="#11161E" strokeWidth="2.6" />
    <circle cx="16" cy="16" r="10" fill="#EAB308" stroke="#CA8A04" strokeWidth="1.5" />
    <polygon
      points="16,8 18.2,13 23.5,13.5 19.4,17.1 20.6,22.4 16,19.6 11.4,22.4 12.6,17.1 8.5,13.5 13.8,13"
      fill="#FEF08A"
      stroke="#B45309"
      strokeWidth="0.9"
      strokeLinejoin="round"
    />
  </svg>
);

const PedalHoles: React.FC = () => (
  <div className="grid grid-cols-3 gap-2 sm:gap-2.5 px-3 pt-2.5" aria-hidden="true">
    {Array.from({ length: 6 }, (_, i) => (
      <div
        key={i}
        className="w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-[#1E2530]/85 border-2 border-[#11161E] shadow-[inset_0_2px_3px_rgba(0,0,0,0.75)]"
      />
    ))}
  </div>
);

export const SimulationViewport: React.FC<SimulationViewportProps> = ({
  stageId,
  config,
  bestDistanceM,
  paused,
  soundMuted,
  overlays,
  highlightedJoint,
  resetSignal,
  onPauseRequest,
  onQuickRestart,
  onToggleDevInspector,
  onGameOver,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<MotorcycleWorld | null>(null);
  const soundRef = useRef<MotoSoundEngine | null>(null);
  const fxRef = useRef<VisualFXPool>(new VisualFXPool(120, 24));

  // Direct DOM/SVG refs for locked 60 FPS zero-re-render HUD updates
  const fuelBarFillRef = useRef<HTMLDivElement | null>(null);
  const fuelWrapRef = useRef<HTMLDivElement | null>(null);
  const coinTextRef = useRef<HTMLSpanElement | null>(null);
  const distTextRef = useRef<HTMLSpanElement | null>(null);
  const progressMarkerRef = useRef<HTMLDivElement | null>(null);
  const bestFlagRef = useRef<HTMLDivElement | null>(null);
  const rpmNeedleRef = useRef<SVGGElement | null>(null);
  const boostNeedleRef = useRef<SVGGElement | null>(null);
  const outOfFuelBannerRef = useRef<HTMLDivElement | null>(null);
  const outOfFuelTimerTextRef = useRef<HTMLSpanElement | null>(null);
  const driverDownBannerRef = useRef<HTMLDivElement | null>(null);
  const brakeBtnRef = useRef<HTMLButtonElement | null>(null);
  const gasBtnRef = useRef<HTMLButtonElement | null>(null);

  // Discrete React state ONLY for pedal visual highlight if needed (we also set data-pressed directly)
  const [pedalVisual, setPedalVisual] = useState<{ gas: boolean; brake: boolean }>({
    gas: false,
    brake: false,
  });

  // Live refs so rAF loop never tears down on prop updates
  const pausedRef = useRef(paused);
  const overlaysRef = useRef(overlays);
  const highlightedJointRef = useRef(highlightedJoint);
  const bestDistanceRef = useRef(bestDistanceM);
  const stageIdRef = useRef(stageId);
  const callbacksRef = useRef({
    onPauseRequest,
    onQuickRestart,
    onToggleDevInspector,
    onGameOver,
  });

  pausedRef.current = paused;
  overlaysRef.current = overlays;
  highlightedJointRef.current = highlightedJoint;
  bestDistanceRef.current = bestDistanceM;
  stageIdRef.current = stageId;
  callbacksRef.current = {
    onPauseRequest,
    onQuickRestart,
    onToggleDevInspector,
    onGameOver,
  };

  // Input state tracked in refs for immediate zero-latency Box2D response
  const keysRef = useRef({ gas: false, brake: false });
  const touchRef = useRef({ gas: false, brake: false });
  const cameraRef = useRef<CameraState>({ x: 0, y: 2.2, zoom: 76, shakeX: 0, shakeY: 0 });
  const traumaRef = useRef(0);
  const runEndedRef = useRef(false);
  const slowMoCrashTimerRef = useRef(0);
  const dustCooldownRef = useRef(0);
  const exhaustCooldownRef = useRef(0);
  const lastSoundMutedRef = useRef(soundMuted);
  const dirtyWhilePausedRef = useRef(true);

  useEffect(() => {
    dirtyWhilePausedRef.current = true;
  }, [paused, overlays, highlightedJoint, config, stageId, resetSignal]);

  // Sync mute state
  useEffect(() => {
    lastSoundMutedRef.current = soundMuted;
    soundRef.current?.setMuted(soundMuted);
  }, [soundMuted]);

  // Sync live physics config edits from Dev Inspector or Garage
  useEffect(() => {
    worldRef.current?.updateConfig(config, true);
  }, [config]);

  // Reset run when stageId or resetSignal changes
  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    runEndedRef.current = false;
    slowMoCrashTimerRef.current = 0;
    traumaRef.current = 0;
    fxRef.current.clear();
    world.setStage(stageId, config);
    const snap = world.getRenderSnapshot();
    cameraRef.current.x = snap.chassisPos.x + 1.8;
    cameraRef.current.y = snap.chassisPos.y + 0.55;
    cameraRef.current.zoom = 76;
    if (driverDownBannerRef.current) driverDownBannerRef.current.style.display = 'none';
    if (outOfFuelBannerRef.current) outOfFuelBannerRef.current.style.display = 'none';
  }, [stageId, resetSignal]);

  // Helper to update pedal pressed attribute cleanly
  const syncPedalAttributes = () => {
    const gas = keysRef.current.gas || touchRef.current.gas;
    const brake = keysRef.current.brake || touchRef.current.brake;
    if (gasBtnRef.current) gasBtnRef.current.dataset.pressed = String(gas);
    if (brakeBtnRef.current) brakeBtnRef.current.dataset.pressed = String(brake);
  };

  // Main physics + canvas animation loop (mounted ONCE)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const world = new MotorcycleWorld(config, stageIdRef.current);
    worldRef.current = world;

    const sound = new MotoSoundEngine();
    sound.setMuted(lastSoundMutedRef.current);
    soundRef.current = sound;

    const initSnap = world.getRenderSnapshot();
    cameraRef.current = {
      x: initSnap.chassisPos.x + 1.8,
      y: initSnap.chassisPos.y + 0.55,
      zoom: 76,
      shakeX: 0,
      shakeY: 0,
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'F9') {
        e.preventDefault();
        callbacksRef.current.onToggleDevInspector();
        return;
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        callbacksRef.current.onPauseRequest();
        return;
      }
      if (e.code === 'KeyR' && !e.repeat) {
        e.preventDefault();
        callbacksRef.current.onQuickRestart();
        return;
      }
      if (e.code === 'KeyD' || e.code === 'ArrowRight' || e.code === 'KeyW' || e.code === 'ArrowUp') {
        e.preventDefault();
        sound.unlock();
        keysRef.current.gas = true;
        syncPedalAttributes();
      }
      if (e.code === 'KeyA' || e.code === 'ArrowLeft' || e.code === 'KeyS' || e.code === 'ArrowDown') {
        e.preventDefault();
        sound.unlock();
        keysRef.current.brake = true;
        syncPedalAttributes();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyD' || e.code === 'ArrowRight' || e.code === 'KeyW' || e.code === 'ArrowUp') {
        keysRef.current.gas = false;
        syncPedalAttributes();
      }
      if (e.code === 'KeyA' || e.code === 'ArrowLeft' || e.code === 'KeyS' || e.code === 'ArrowDown') {
        keysRef.current.brake = false;
        syncPedalAttributes();
      }
    };

    const handleBlur = () => {
      keysRef.current.gas = false;
      keysRef.current.brake = false;
      touchRef.current.gas = false;
      touchRef.current.brake = false;
      syncPedalAttributes();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    let rafId = 0;
    let yieldTimerId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsedSec = 0;
    let accumulator = 0;
    const FIXED_DT = 1 / 60;

    const lastHud = {
      fuelWidth: '',
      fuelColor: '',
      coins: -1,
      distText: '',
      progressLeft: '',
      bestLeft: '',
      rpmDeg: '',
      boostDeg: '',
      oofVisible: false,
      oofText: '',
    };

    const paintHudRefs = (tel: TelemetrySnapshot) => {
      // 1. Fuel Gauge Bar (green -> yellow -> red + flash < 25%)
      if (fuelBarFillRef.current) {
        const pct = Math.max(0, Math.min(100, tel.fuelPct));
        const widthStr = `${Math.round(pct * 2) / 2}%`;
        const colorStr = pct > 50 ? '#22C55E' : pct > 25 ? '#FACC15' : '#EF4444';
        if (widthStr !== lastHud.fuelWidth) {
          lastHud.fuelWidth = widthStr;
          fuelBarFillRef.current.style.width = widthStr;
        }
        if (colorStr !== lastHud.fuelColor) {
          lastHud.fuelColor = colorStr;
          fuelBarFillRef.current.style.backgroundColor = colorStr;
        }
      }
      if (fuelWrapRef.current) {
        if (tel.fuelPct < 25 && !tel.crashed && tel.gameOverReason === null) {
          fuelWrapRef.current.classList.add('low-fuel-flash');
          sound.playLowFuelBeep();
        } else {
          fuelWrapRef.current.classList.remove('low-fuel-flash');
        }
      }

      // 2. Coins & Integer Distance
      const totalCoins = tel.runCoins + tel.stuntBonusCoins;
      if (coinTextRef.current && totalCoins !== lastHud.coins) {
        lastHud.coins = totalCoins;
        coinTextRef.current.textContent = totalCoins.toLocaleString();
      }
      const distInt = Math.max(0, Math.floor(tel.maxDistanceM));
      const bestInt = Math.max(Math.floor(bestDistanceRef.current), distInt);
      const distStr = `${distInt}m / Best: ${bestInt}m`;
      if (distTextRef.current && distStr !== lastHud.distText) {
        lastHud.distText = distStr;
        distTextRef.current.textContent = distStr;
      }

      // 3. Top-Center Progress Bar & BEST Flag
      const spanM = Math.max(200, Math.ceil((Math.max(distInt, bestDistanceRef.current) + 80) / 100) * 100);
      if (progressMarkerRef.current) {
        const pctStr = `${Math.min(100, Math.max(0, (distInt / spanM) * 100)).toFixed(1)}%`;
        if (pctStr !== lastHud.progressLeft) {
          lastHud.progressLeft = pctStr;
          progressMarkerRef.current.style.left = pctStr;
        }
      }
      if (bestFlagRef.current) {
        if (bestDistanceRef.current > 0) {
          const pctStr = `${Math.min(100, Math.max(0, (bestDistanceRef.current / spanM) * 100)).toFixed(1)}%`;
          if (pctStr !== lastHud.bestLeft) {
            lastHud.bestLeft = pctStr;
            bestFlagRef.current.style.display = 'flex';
            bestFlagRef.current.style.left = pctStr;
          }
        } else if (lastHud.bestLeft !== 'none') {
          lastHud.bestLeft = 'none';
          bestFlagRef.current.style.display = 'none';
        }
      }

      // 4. Analog RPM & BOOST Needles (-125° to +125°)
      if (rpmNeedleRef.current) {
        const deg = Math.round(-125 + Math.max(0, Math.min(1, tel.rpmRatio)) * 250);
        const degStr = `rotate(${deg} 54 54)`;
        if (degStr !== lastHud.rpmDeg) {
          lastHud.rpmDeg = degStr;
          rpmNeedleRef.current.setAttribute('transform', degStr);
        }
      }
      if (boostNeedleRef.current) {
        const deg = Math.round(-125 + Math.max(0, Math.min(1, tel.boostSpeedRatio)) * 250);
        const degStr = `rotate(${deg} 54 54)`;
        if (degStr !== lastHud.boostDeg) {
          lastHud.boostDeg = degStr;
          boostNeedleRef.current.setAttribute('transform', degStr);
        }
      }

      // 5. Out-of-Fuel 3s Grace Countdown Banner
      if (outOfFuelBannerRef.current && outOfFuelTimerTextRef.current) {
        const showOof = tel.outOfFuelTimer > 0 && !tel.crashed && tel.gameOverReason === null;
        if (showOof !== lastHud.oofVisible) {
          lastHud.oofVisible = showOof;
          outOfFuelBannerRef.current.style.display = showOof ? 'flex' : 'none';
          outOfFuelBannerRef.current.classList.toggle('low-fuel-flash', showOof);
        }
        if (showOof) {
          const rem = Math.max(0, 3.0 - tel.outOfFuelTimer);
          const txt = `OUT OF FUEL · ${rem.toFixed(1)}s`;
          if (txt !== lastHud.oofText) {
            lastHud.oofText = txt;
            outOfFuelTimerTextRef.current.textContent = txt;
          }
        }
      }
    };

    const tick = (now: number) => {
      if (disposed) return;

      const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const isPaused = pausedRef.current;
      sound.setEngineActive(!isPaused && !runEndedRef.current);

      const gasHeld = keysRef.current.gas || touchRef.current.gas;
      const brakeHeld = keysRef.current.brake || touchRef.current.brake;
      const input: ControlInput = {
        throttle: gasHeld ? 1 : 0,
        brake: brakeHeld ? 1 : 0,
        lean: (gasHeld ? 1 : 0) - (brakeHeld ? 1 : 0),
        pump: false,
      };

      const fx = fxRef.current;
      const stage = STAGES[stageIdRef.current];

      if (!isPaused) {
        // Apply 0.32x slow-motion for dramatic Driver Down beat or Dev Inspector slowMo
        let timeScale = overlaysRef.current.slowMotion ? 0.3 : 1.0;
        if (world.isCrashed() && !runEndedRef.current) {
          timeScale = 0.32;
          slowMoCrashTimerRef.current += rawDt;
          if (driverDownBannerRef.current) {
            driverDownBannerRef.current.style.display = 'flex';
          }
        }

        elapsedSec += rawDt * timeScale;
        accumulator += rawDt * timeScale;

        let substeps = 0;
        while (accumulator >= FIXED_DT && substeps < 4) {
          world.step(FIXED_DT, input);
          accumulator -= FIXED_DT;
          substeps++;
        }

        // Drain physics gameplay events for SFX, particles, popups & camera shake
        const events = world.drainEvents();
        for (const ev of events) {
          if (ev.type === 'coin') {
            sound.playCoin();
            fx.spawnPopup(ev.x, ev.y + 0.35, ev.label ?? `+${ev.value ?? 5}`, '#FACC15', 0.95);
            for (let k = 0; k < 6; k++) {
              const ang = (k / 6) * Math.PI * 2;
              fx.spawnParticle(
                'coin',
                ev.x,
                ev.y,
                Math.cos(ang) * 2.4,
                Math.sin(ang) * 2.4 + 0.8,
                0.06,
                0.38,
                '#FDE047'
              );
            }
          } else if (ev.type === 'fuel') {
            sound.playFuelRefill();
            fx.spawnPopup(ev.x, ev.y + 0.45, 'FUEL FULL!', '#4ADE80', 1.2);
            for (let k = 0; k < 10; k++) {
              const ang = (k / 10) * Math.PI * 2;
              fx.spawnParticle(
                'fuel',
                ev.x,
                ev.y,
                Math.cos(ang) * 3.1,
                Math.sin(ang) * 3.1 + 1.2,
                0.08,
                0.48,
                k % 2 === 0 ? '#4ADE80' : '#EF4444'
              );
            }
          } else if (ev.type === 'stunt') {
            sound.playStuntChime();
            fx.spawnPopup(ev.x, ev.y + 0.8, ev.label ?? 'STUNT +500', '#38BDF8', 1.28);
          } else if (ev.type === 'landing') {
            const intensity = ev.intensity ?? 0.4;
            sound.playLandingThud(intensity);
            traumaRef.current = Math.min(1, traumaRef.current + intensity * 0.65);
            const count = Math.round(5 + intensity * 8);
            for (let k = 0; k < count; k++) {
              const vx = (Math.random() - 0.5) * 5.2;
              const vy = 0.8 + Math.random() * 2.8 * intensity;
              fx.spawnParticle(
                intensity > 0.65 && k % 3 === 0 ? 'spark' : 'dust',
                ev.x + (Math.random() - 0.5) * 0.5,
                ev.y - 0.25,
                vx,
                vy,
                intensity > 0.65 && k % 3 === 0 ? 0.045 : 0.08 + Math.random() * 0.05,
                0.42 + Math.random() * 0.2,
                intensity > 0.65 && k % 3 === 0 ? '#FDE047' : stage.dustColor
              );
            }
          } else if (ev.type === 'driverDown') {
            sound.playDriverDown();
            traumaRef.current = 0.85;
          }
        }

        const snapNow = world.getRenderSnapshot();
        const telNow = world.getTelemetry();

        // Rear tire dirt kickup under throttle
        dustCooldownRef.current -= rawDt;
        if (snapNow.rearGrounded && gasHeld && telNow.fuelPct > 0.1 && dustCooldownRef.current <= 0) {
          dustCooldownRef.current = 0.045;
          fx.spawnParticle(
            'dust',
            snapNow.rearWheelPos.x - 0.16,
            snapNow.rearWheelPos.y - 0.30,
            -2.4 - Math.random() * 2.2,
            0.9 + Math.random() * 1.4,
            0.075 + Math.random() * 0.05,
            0.42,
            stage.dustColor
          );
        }

        // Exhaust smoke puffs proportional to RPM
        exhaustCooldownRef.current -= rawDt;
        if (!telNow.crashed && telNow.fuelPct > 0.1 && exhaustCooldownRef.current <= 0) {
          exhaustCooldownRef.current = Math.max(0.055, 0.22 - telNow.rpmRatio * 0.15);
          fx.spawnParticle(
            'exhaust',
            snapNow.exhaustTipWorld.x,
            snapNow.exhaustTipWorld.y,
            -1.4 - telNow.rpmRatio * 1.6,
            0.35 + Math.random() * 0.45,
            0.065,
            0.48,
            '#E2E8F0'
          );
        }

        fx.update(rawDt * timeScale, stage.gravity);

        // Live Web Audio engine rumble
        sound.updateEngine(telNow.rpmRatio, input.throttle, telNow.fuelPct <= 0.05, telNow.crashed);

        // Smooth spring-damped forward look-ahead camera + dynamic zoom-out
        const cam = cameraRef.current;
        const speedMs = telNow.speedKmh / 3.6;
        const lookAheadX = 1.6 + Math.min(3.4, speedMs * 0.22);
        const targetX = snapNow.chassisPos.x + lookAheadX;
        const targetY = snapNow.chassisPos.y + 0.55 + Math.min(1.4, telNow.airTimeSec * 0.65);

        const baseZoom = Math.min(82, Math.max(54, (canvas.clientWidth || 1200) * 0.056));
        const speedZoomOut = Math.min(18, speedMs * 0.72 + telNow.airTimeSec * 6.5);
        const targetZoom = Math.max(42, baseZoom - speedZoomOut);

        const lerpAlpha = 1 - Math.exp(-6.5 * rawDt);
        cam.x += (targetX - cam.x) * lerpAlpha;
        cam.y += (targetY - cam.y) * (1 - Math.exp(-5.0 * rawDt));
        cam.zoom += (targetZoom - cam.zoom) * (1 - Math.exp(-3.2 * rawDt));

        // Quadratic camera trauma shake
        if (traumaRef.current > 0.005) {
          const shake = traumaRef.current * traumaRef.current;
          cam.shakeX = (Math.random() * 2 - 1) * 14 * shake;
          cam.shakeY = (Math.random() * 2 - 1) * 14 * shake;
          traumaRef.current = Math.max(0, traumaRef.current - rawDt * 2.4);
        } else {
          cam.shakeX = 0;
          cam.shakeY = 0;
        }

        // Check Game Over transition (after 0.68s dramatic slow-mo beat on Driver Down, or immediately on Out of Fuel)
        if (!runEndedRef.current) {
          const triggerFromCrash = telNow.gameOverReason === 'DRIVER_DOWN' && slowMoCrashTimerRef.current >= 0.68;
          const triggerFromFuel = telNow.gameOverReason === 'OUT_OF_FUEL';
          if (triggerFromCrash || triggerFromFuel) {
            runEndedRef.current = true;
            if (driverDownBannerRef.current) driverDownBannerRef.current.style.display = 'none';
            if (outOfFuelBannerRef.current) outOfFuelBannerRef.current.style.display = 'none';
            const prevBest = Math.floor(bestDistanceRef.current);
            const finalDist = Math.max(0, Math.floor(telNow.maxDistanceM));
            callbacksRef.current.onGameOver({
              reason: telNow.gameOverReason,
              stageId: stageIdRef.current,
              distanceM: finalDist,
              isNewBest: finalDist > prevBest && finalDist > 0,
              previousBestM: prevBest,
              runCoins: telNow.runCoins,
              stuntBonusCoins: telNow.stuntBonusCoins,
              flipsCount: telNow.flipsCount,
            });
          }
        }

        paintHudRefs(telNow);
      }

      // Render Canvas2D frame (skip redundant 60Hz repaints while paused unless state/size changed)
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      const sizeChanged = canvas.width !== targetW || canvas.height !== targetH;
      if (sizeChanged) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      if (!isPaused || dirtyWhilePausedRef.current || sizeChanged) {
        dirtyWhilePausedRef.current = false;
        ctx.save();
        ctx.scale(dpr, dpr);
        const snap = world.getRenderSnapshot();
        const bestDist = bestDistanceRef.current;
        const bestGroundY = bestDist > 0 ? evaluateArcadeTerrainY(stageIdRef.current, bestDist) : 0;
        renderMotorcycleScene(
          ctx,
          rect.width,
          rect.height,
          cameraRef.current,
          snap,
          overlaysRef.current,
          highlightedJointRef.current,
          fxRef.current,
          bestDist,
          bestGroundY,
          elapsedSec
        );
        ctx.restore();
      }

      // Yield cleanly between frames (100ms idle poll when paused so paused CPU usage is ~0%)
      yieldTimerId = window.setTimeout(() => {
        if (!disposed) {
          rafId = window.requestAnimationFrame(tick);
        }
      }, isPaused ? 100 : 4);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(yieldTimerId);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      sound.dispose();
    };
  }, []);

  // Multi-touch / mouse pointer handlers for BRAKE & GAS metal pedals
  const bindPedal = (side: 'brake' | 'gas') => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      soundRef.current?.unlock();
      touchRef.current[side] = true;
      syncPedalAttributes();
      setPedalVisual({ gas: touchRef.current.gas, brake: touchRef.current.brake });
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      touchRef.current[side] = false;
      syncPedalAttributes();
      setPedalVisual({ gas: touchRef.current.gas, brake: touchRef.current.brake });
    },
    onPointerCancel: () => {
      touchRef.current[side] = false;
      syncPedalAttributes();
      setPedalVisual({ gas: touchRef.current.gas, brake: touchRef.current.brake });
    },
    onLostPointerCapture: () => {
      touchRef.current[side] = false;
      syncPedalAttributes();
      setPedalVisual({ gas: touchRef.current.gas, brake: touchRef.current.brake });
    },
  });

  return (
    <div className="relative w-full h-full overflow-hidden bg-sky-300 select-none">
      {/* Full-Viewport Canvas2D */}
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        className="block w-full h-full touch-none"
      />

      {/* Arcade HUD Overlay (pointer-events-none root, zero backdrop-blur) */}
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3 sm:p-5">
        {/* TOP HUD ROW */}
        <div className="flex items-start justify-between gap-3">
          {/* Top-Left: Fuel Bar + Gold Coin Counter + Distance */}
          <div className="flex flex-col gap-1.5 sm:gap-2">
            {/* Fuel Bar matching Screenshot 2 */}
            <div ref={fuelWrapRef} className="flex items-center gap-2">
              <FuelCanIcon />
              <div className="w-36 sm:w-48 h-6 sm:h-7 rounded-[4px] bg-[#1E293B] border-[3px] border-[#11161E] shadow-[0_3px_0_rgba(0,0,0,0.4)] p-[2px] overflow-hidden">
                <div
                  ref={fuelBarFillRef}
                  data-testid="hud-fuel-fill"
                  className="h-full rounded-[2px] bg-[#22C55E] shadow-[inset_0_2px_0_rgba(255,255,255,0.45)]"
                  style={{ width: '100%' }}
                />
              </div>
            </div>

            {/* Gold Coin Counter */}
            <div className="flex items-center gap-2 pl-0.5">
              <HudCoinIcon />
              <span
                ref={coinTextRef}
                data-testid="hud-coins"
                className="arcade-stroke text-2xl sm:text-3xl font-black text-white tabular-nums leading-none"
              >
                0
              </span>
            </div>

            {/* Distance Readout */}
            <div className="pl-1">
              <span
                ref={distTextRef}
                data-testid="hud-distance"
                className="arcade-stroke-sm text-lg sm:text-xl font-extrabold text-white tabular-nums tracking-wide"
              >
                0m / Best: {bestDistanceM}m
              </span>
            </div>
          </div>

          {/* Top-Center: Progress Distance Track + BEST Pennant matching Screenshot 2 */}
          <div className="hidden md:flex flex-col items-center pt-1.5 w-80 lg:w-[420px]">
            <div className="relative w-full h-2.5 bg-[#CBD5E1]/95 border-2 border-[#11161E] rounded-full shadow-[0_2px_0_rgba(0,0,0,0.35)]">
              {/* Segment tick notches */}
              <div className="absolute inset-y-0 left-1/4 w-[2px] bg-[#11161E]/55" />
              <div className="absolute inset-y-0 left-2/4 w-[2px] bg-[#11161E]/55" />
              <div className="absolute inset-y-0 left-3/4 w-[2px] bg-[#11161E]/55" />

              {/* Current Rider Triangle Marker */}
              <div
                ref={progressMarkerRef}
                className="absolute top-2.5 -translate-x-1/2 flex flex-col items-center"
                style={{ left: '0%' }}
              >
                <div className="w-0 h-0 border-l-[6px] border-r-[6px] border-b-[9px] border-l-transparent border-r-transparent border-b-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.85)]" />
              </div>

              {/* BEST Red Pennant Flag Marker */}
              <div
                ref={bestFlagRef}
                className="absolute top-2.5 -translate-x-1/2 flex-col items-center"
                style={{ left: '0%', display: bestDistanceM > 0 ? 'flex' : 'none' }}
              >
                <svg viewBox="0 0 24 28" className="w-5 h-6" aria-hidden="true">
                  <line x1="5" y1="2" x2="7" y2="26" stroke="#FDE68A" strokeWidth="3" strokeLinecap="round" />
                  <polygon points="6,3 22,9 6,16" fill="#EF4444" stroke="#11161E" strokeWidth="2" strokeLinejoin="round" />
                </svg>
              </div>
            </div>
          </div>

          {/* Top-Right: Crisp Cartoon Pause Button matching Screenshot 2 */}
          <button
            type="button"
            onClick={onPauseRequest}
            aria-label="Pause Game"
            className="pointer-events-auto h-11 w-11 sm:h-12 sm:w-12 rounded-lg flex items-center justify-center gap-1.5 cursor-pointer hover:scale-105 active:scale-95 transition-transform"
          >
            <span className="w-3 h-8 sm:w-3.5 sm:h-9 rounded-[2px] bg-white border-[2.5px] border-[#11161E] shadow-[0_3px_0_rgba(0,0,0,0.45)]" />
            <span className="w-3 h-8 sm:w-3.5 sm:h-9 rounded-[2px] bg-white border-[2.5px] border-[#11161E] shadow-[0_3px_0_rgba(0,0,0,0.45)]" />
          </button>
        </div>

        {/* CENTER TRANSIENT ALERTS (Out of Fuel countdown / Driver Down slow-mo stamp) */}
        <div className="flex flex-col items-center justify-center pointer-events-none">
          <div
            ref={outOfFuelBannerRef}
            style={{ display: 'none' }}
            className="items-center gap-2 bg-[#7F1D1D] border-[3px] border-[#11161E] rounded-lg px-5 py-2 shadow-[0_5px_0_#11161E]"
          >
            <span
              ref={outOfFuelTimerTextRef}
              className="arcade-stroke text-2xl sm:text-3xl font-black uppercase tracking-wider text-[#FEF08A] tabular-nums"
            >
              OUT OF FUEL · 3.0s
            </span>
          </div>

          <div
            ref={driverDownBannerRef}
            style={{ display: 'none' }}
            className="items-center justify-center"
          >
            <span className="arcade-stroke text-5xl sm:text-7xl font-black uppercase tracking-wider text-[#EF4444]">
              DRIVER DOWN!
            </span>
          </div>
        </div>

        {/* BOTTOM HUD ROW: BRAKE Pedal (Left), Twin Analog Gauges (Center), GAS Pedal (Right) */}
        <div className="flex items-end justify-between gap-2 pb-1">
          {/* Bottom-Left: Tactile Metal BRAKE Pedal */}
          <button
            ref={brakeBtnRef}
            type="button"
            aria-label="Brake and Lean Back"
            data-pressed={String(pedalVisual.brake)}
            {...bindPedal('brake')}
            className="pointer-events-auto metal-pedal w-[108px] h-[116px] sm:w-[132px] sm:h-[140px] rounded-xl flex flex-col items-center justify-between pb-2.5 cursor-pointer"
          >
            <PedalHoles />
            <span className="font-display text-xl sm:text-2xl font-black tracking-wider text-[#1E2530] uppercase leading-none">
              BRAKE
            </span>
          </button>

          {/* Bottom-Center: Twin Analog Gauges (RPM & BOOST) matching Screenshot 2 */}
          <div className="flex items-end gap-2 sm:gap-5 pb-0.5">
            <AnalogGauge label="RPM" needleRef={rpmNeedleRef} />
            <AnalogGauge label="BOOST" needleRef={boostNeedleRef} />
          </div>

          {/* Bottom-Right: Tactile Metal GAS Pedal */}
          <button
            ref={gasBtnRef}
            type="button"
            aria-label="Gas and Lean Forward"
            data-pressed={String(pedalVisual.gas)}
            {...bindPedal('gas')}
            className="pointer-events-auto metal-pedal w-[108px] h-[116px] sm:w-[132px] sm:h-[140px] rounded-xl flex flex-col items-center justify-between pb-2.5 cursor-pointer"
          >
            <PedalHoles />
            <span className="font-display text-xl sm:text-2xl font-black tracking-wider text-[#1E2530] uppercase leading-none">
              GAS
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
