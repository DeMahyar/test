import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Coins,
  Flag,
  Fuel,
  Home,
  Pause,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MotorcycleWorld } from '../physics/motorcycleWorld';
import { MotoSoundEngine } from '../physics/soundEngine';
import { STAGES, type StageId } from '../physics/stages';
import { evaluateArcadeTerrainY } from '../physics/terrain';
import type {
  ControlInput,
  GameOverReason,
  PhysicsConfig,
  TelemetrySnapshot,
} from '../physics/types';
import { renderMotorcycleScene, VisualFXPool, type CameraState } from './motoRenderer';
import { getSharedCustomMotoSprites } from '../assets/customSpriteLoader';
import { ControlLayout } from './ControlLayout';
import { computeGameLayoutMetrics, type GameLayoutMetrics } from '../utils/responsiveLayout';
import {
  formatPersianDecimal,
  formatPersianNumber,
  formatPersianTimer,
} from '../utils/persian';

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
  resetSignal: number;
  onPauseRequest: () => void;
  onQuickRestart: () => void;
  onToggleSound?: () => void;
  onOpenGarage?: () => void;
  onGameOver: (summary: RunResultSummary) => void;
}

export const SimulationViewport: React.FC<SimulationViewportProps> = ({
  stageId,
  config,
  bestDistanceM,
  paused,
  soundMuted,
  resetSignal,
  onPauseRequest,
  onQuickRestart,
  onToggleSound,
  onOpenGarage,
  onGameOver,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<MotorcycleWorld | null>(null);
  const soundRef = useRef<MotoSoundEngine | null>(null);
  const fxRef = useRef<VisualFXPool>(new VisualFXPool(120, 24));

  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width || window.innerWidth));
      const h = Math.max(280, Math.round(rect.height || window.innerHeight));
      setViewportSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('orientationchange', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', measure);
    };
  }, []);

  const layoutMetrics = useMemo<GameLayoutMetrics>(
    () => computeGameLayoutMetrics(viewportSize.width, viewportSize.height),
    [viewportSize.width, viewportSize.height]
  );
  const layoutMetricsRef = useRef<GameLayoutMetrics>(layoutMetrics);
  layoutMetricsRef.current = layoutMetrics;

  // Direct DOM refs for locked 60 FPS zero-re-render HUD updates
  const fuelBarFillRef = useRef<HTMLDivElement | null>(null);
  const fuelWrapRef = useRef<HTMLDivElement | null>(null);
  const coinTextRef = useRef<HTMLSpanElement | null>(null);
  const distTextRef = useRef<HTMLSpanElement | null>(null);
  const timerTextRef = useRef<HTMLSpanElement | null>(null);
  const speedValueRef = useRef<HTMLSpanElement | null>(null);
  const speedInlineValueRef = useRef<HTMLSpanElement | null>(null);
  const speedBarFillRef = useRef<HTMLDivElement | null>(null);
  const outOfFuelBannerRef = useRef<HTMLDivElement | null>(null);
  const outOfFuelTimerTextRef = useRef<HTMLSpanElement | null>(null);
  const driverDownBannerRef = useRef<HTMLDivElement | null>(null);
  const brakeBtnRef = useRef<HTMLButtonElement | null>(null);
  const gasBtnRef = useRef<HTMLButtonElement | null>(null);

  const pausedRef = useRef(paused);
  const bestDistanceRef = useRef(bestDistanceM);
  const stageIdRef = useRef(stageId);
  const callbacksRef = useRef({
    onPauseRequest,
    onQuickRestart,
    onGameOver,
  });

  pausedRef.current = paused;
  bestDistanceRef.current = bestDistanceM;
  stageIdRef.current = stageId;
  callbacksRef.current = {
    onPauseRequest,
    onQuickRestart,
    onGameOver,
  };

  const keysRef = useRef({ gas: false, brake: false, pump: false });
  const touchRef = useRef({ gas: false, brake: false });
  const cameraRef = useRef<CameraState>({
    x: 0,
    y: 2.2,
    zoom: layoutMetrics.camera.baseZoom,
    shakeX: 0,
    shakeY: 0,
    anchorXFrac: layoutMetrics.camera.anchorXFrac,
    anchorYFrac: layoutMetrics.camera.anchorYFrac,
  });
  const traumaRef = useRef(0);
  const runEndedRef = useRef(false);
  const runTimerSecRef = useRef(0);
  const slowMoCrashTimerRef = useRef(0);
  const dustCooldownRef = useRef(0);
  const exhaustCooldownRef = useRef(0);
  const lastSoundMutedRef = useRef(soundMuted);
  const dirtyWhilePausedRef = useRef(true);

  const resumeLoopRef = useRef<(() => void) | null>(null);

  // Immediately re-frame camera cleanly when screen resizes or orientation flips
  useEffect(() => {
    const camCfg = layoutMetrics.camera;
    cameraRef.current.anchorXFrac = camCfg.anchorXFrac;
    cameraRef.current.anchorYFrac = camCfg.anchorYFrac;
    if (pausedRef.current) {
      cameraRef.current.zoom = camCfg.baseZoom;
    }
    dirtyWhilePausedRef.current = true;
    resumeLoopRef.current?.();
  }, [layoutMetrics]);

  useEffect(() => {
    dirtyWhilePausedRef.current = true;
    resumeLoopRef.current?.();
  }, [paused, config, stageId, resetSignal]);

  useEffect(() => {
    lastSoundMutedRef.current = soundMuted;
    soundRef.current?.setMuted(soundMuted);
  }, [soundMuted]);

  useEffect(() => {
    worldRef.current?.updateConfig(config, true);
  }, [config]);

  const syncPedalAttributes = useCallback(() => {
    const gas = keysRef.current.gas || touchRef.current.gas;
    const brake = keysRef.current.brake || touchRef.current.brake;
    if (gasBtnRef.current) gasBtnRef.current.dataset.pressed = String(gas);
    if (brakeBtnRef.current) brakeBtnRef.current.dataset.pressed = String(brake);
  }, []);

  const handleTouchControlChange = useCallback(
    (side: 'brake' | 'gas', active: boolean) => {
      touchRef.current[side] = active;
      syncPedalAttributes();
    },
    [syncPedalAttributes]
  );

  const handlePointerInteract = useCallback(() => {
    soundRef.current?.unlock();
  }, []);

  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    runEndedRef.current = false;
    runTimerSecRef.current = 0;
    slowMoCrashTimerRef.current = 0;
    traumaRef.current = 0;
    fxRef.current.clear();
    world.setStage(stageId, config);
    const snap = world.getRenderSnapshot();
    const camCfg = layoutMetricsRef.current.camera;
    cameraRef.current.x = snap.chassisPos.x + camCfg.lookAheadBaseM;
    cameraRef.current.y = snap.chassisPos.y + camCfg.verticalOffsetM;
    cameraRef.current.zoom = camCfg.baseZoom;
    cameraRef.current.anchorXFrac = camCfg.anchorXFrac;
    cameraRef.current.anchorYFrac = camCfg.anchorYFrac;
    if (timerTextRef.current) timerTextRef.current.textContent = formatPersianTimer(0);
    if (speedValueRef.current) speedValueRef.current.textContent = formatPersianNumber(0);
    if (speedInlineValueRef.current) speedInlineValueRef.current.textContent = formatPersianNumber(0);
    if (speedBarFillRef.current) speedBarFillRef.current.style.width = '0%';
    if (coinTextRef.current) coinTextRef.current.textContent = formatPersianNumber(0);
    if (distTextRef.current) {
      const compact = layoutMetricsRef.current.hud.compactTopLayout;
      distTextRef.current.textContent = compact
        ? `${formatPersianNumber(0)} متر`
        : `${formatPersianNumber(0)} متر · رکورد ${formatPersianNumber(Math.floor(bestDistanceRef.current))}`;
    }
    if (driverDownBannerRef.current) driverDownBannerRef.current.style.display = 'none';
    if (outOfFuelBannerRef.current) outOfFuelBannerRef.current.style.display = 'none';
  }, [stageId, resetSignal]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const world = new MotorcycleWorld(config, stageIdRef.current);
    worldRef.current = world;
    const customSprites = getSharedCustomMotoSprites();
    const unsubSprites = customSprites.subscribe(() => {
      dirtyWhilePausedRef.current = true;
      resumeLoopRef.current?.();
    });

    const sound = new MotoSoundEngine();
    sound.setMuted(lastSoundMutedRef.current);
    soundRef.current = sound;

    const initSnap = world.getRenderSnapshot();
    const initCamCfg = layoutMetricsRef.current.camera;
    cameraRef.current = {
      x: initSnap.chassisPos.x + initCamCfg.lookAheadBaseM,
      y: initSnap.chassisPos.y + initCamCfg.verticalOffsetM,
      zoom: initCamCfg.baseZoom,
      shakeX: 0,
      shakeY: 0,
      anchorXFrac: initCamCfg.anchorXFrac,
      anchorYFrac: initCamCfg.anchorYFrac,
    };

    const handleKeyDown = (e: KeyboardEvent) => {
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
      if (e.code === 'Space') {
        e.preventDefault();
        keysRef.current.pump = true;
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
      if (e.code === 'Space') {
        keysRef.current.pump = false;
      }
    };

    const handleBlur = () => {
      keysRef.current.gas = false;
      keysRef.current.brake = false;
      keysRef.current.pump = false;
      touchRef.current.gas = false;
      touchRef.current.brake = false;
      syncPedalAttributes();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    let rafId = 0;
    let yieldTimerId = 0;
    let loopRunning = false;
    let disposed = false;
    let lastTime = performance.now();
    let elapsedSec = 0;
    let accumulator = 0;
    const FIXED_DT = 1 / 60;

    const scheduleNextFrame = () => {
      if (disposed || loopRunning) return;
      loopRunning = true;
      rafId = window.requestAnimationFrame(tick);
    };

    resumeLoopRef.current = () => {
      lastTime = performance.now();
      scheduleNextFrame();
    };

    const lastHud = {
      fuelWidth: '',
      fuelColor: '',
      coins: -1,
      distText: '',
      timerText: '',
      speedInt: -1,
      speedBarWidth: '',
      oofVisible: false,
      oofText: '',
      lastPaintMs: 0,
      lastBoundsMs: 0,
    };

    const paintHudRefs = (tel: TelemetrySnapshot, nowMs: number) => {
      if (nowMs - lastHud.lastPaintMs < 32) return;
      lastHud.lastPaintMs = nowMs;

      if (fuelBarFillRef.current) {
        const pct = Math.max(0, Math.min(100, tel.fuelPct));
        const widthStr = `${Math.round(pct * 2) / 2}%`;
        const colorStr = pct > 50 ? '#34D399' : pct > 25 ? '#F5B841' : '#EF4444';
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

      const totalCoins = tel.runCoins + tel.stuntBonusCoins;
      if (coinTextRef.current && totalCoins !== lastHud.coins) {
        lastHud.coins = totalCoins;
        coinTextRef.current.textContent = formatPersianNumber(totalCoins);
      }

      const distInt = Math.max(0, Math.floor(tel.maxDistanceM));
      const bestInt = Math.max(Math.floor(bestDistanceRef.current), distInt);
      const compactTop = layoutMetricsRef.current.hud.compactTopLayout;
      const distStr = compactTop
        ? `${formatPersianNumber(distInt)} متر`
        : `${formatPersianNumber(distInt)} متر · رکورد ${formatPersianNumber(bestInt)}`;
      if (distTextRef.current && distStr !== lastHud.distText) {
        lastHud.distText = distStr;
        distTextRef.current.textContent = distStr;
      }

      const timerStr = formatPersianTimer(runTimerSecRef.current);
      if (timerTextRef.current && timerStr !== lastHud.timerText) {
        lastHud.timerText = timerStr;
        timerTextRef.current.textContent = timerStr;
      }

      const speedInt = Math.max(0, Math.round(tel.speedKmh));
      if (speedInt !== lastHud.speedInt) {
        lastHud.speedInt = speedInt;
        const persianSpeed = formatPersianNumber(speedInt);
        if (speedValueRef.current) speedValueRef.current.textContent = persianSpeed;
        if (speedInlineValueRef.current) speedInlineValueRef.current.textContent = persianSpeed;
      }

      if (speedBarFillRef.current) {
        const speedPct = Math.max(0, Math.min(100, Math.round((tel.speedKmh / 110) * 100)));
        const barStr = `${speedPct}%`;
        if (barStr !== lastHud.speedBarWidth) {
          lastHud.speedBarWidth = barStr;
          speedBarFillRef.current.style.width = barStr;
        }
      }

      if (outOfFuelBannerRef.current && outOfFuelTimerTextRef.current) {
        const showOof = tel.outOfFuelTimer > 0 && !tel.crashed && tel.gameOverReason === null;
        if (showOof !== lastHud.oofVisible) {
          lastHud.oofVisible = showOof;
          outOfFuelBannerRef.current.style.display = showOof ? 'flex' : 'none';
          outOfFuelBannerRef.current.classList.toggle('low-fuel-flash', showOof);
        }
        if (showOof) {
          const rem = Math.max(0, 3.0 - tel.outOfFuelTimer);
          const txt = `بنزین تموم شد! · ${formatPersianDecimal(rem, 1)} ثانیه`;
          if (txt !== lastHud.oofText) {
            lastHud.oofText = txt;
            outOfFuelTimerTextRef.current.textContent = txt;
          }
        }
      }
    };

    const tick = (now: number) => {
      loopRunning = false;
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
        // Gas -> -1 (CCW / nose UP / Backflip), Brake -> +1 (CW / nose DOWN / Frontflip)
        lean: (brakeHeld ? 1 : 0) - (gasHeld ? 1 : 0),
        pump: keysRef.current.pump,
      };

      const fx = fxRef.current;
      const stage = STAGES[stageIdRef.current];

      if (!isPaused) {
        let timeScale = 1.0;
        if (world.isCrashed() && !runEndedRef.current) {
          timeScale = 0.65;
          slowMoCrashTimerRef.current += rawDt;
          if (driverDownBannerRef.current) {
            driverDownBannerRef.current.style.display = 'flex';
          }
        } else if (!runEndedRef.current) {
          runTimerSecRef.current += rawDt;
        }

        elapsedSec += rawDt * timeScale;
        accumulator += rawDt * timeScale;

        let substeps = 0;
        while (accumulator >= FIXED_DT && substeps < 4) {
          world.step(FIXED_DT, input);
          accumulator -= FIXED_DT;
          substeps++;
        }

        const events = world.drainEvents();
        for (const ev of events) {
          if (ev.type === 'coin') {
            sound.playCoin();
            fx.spawnPopup(
              ev.x,
              ev.y + 0.35,
              ev.label ?? `+${formatPersianNumber(ev.value ?? 5)}`,
              '#FACC15',
              0.95
            );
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
            fx.spawnPopup(ev.x, ev.y + 0.45, 'بنزین پر شد!', '#4ADE80', 1.18);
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
            fx.spawnPopup(ev.x, ev.y + 0.8, ev.label ?? 'حرکت نمایشی!', '#38BDF8', 1.24);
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

        dustCooldownRef.current -= rawDt;
        if (
          snapNow.rearGrounded &&
          gasHeld &&
          telNow.fuelPct > 0.1 &&
          !telNow.crashed &&
          dustCooldownRef.current <= 0
        ) {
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
        sound.updateEngine(telNow.rpmRatio, input.throttle, telNow.fuelPct <= 0.05, telNow.crashed);

        // Responsive camera framing adapted to live viewport & aspect ratio (zero physics side-effects)
        const cam = cameraRef.current;
        const camCfg = layoutMetricsRef.current.camera;
        const speedMs = telNow.speedKmh / 3.6;
        const lookAheadX = snapNow.crashed
          ? 0.55
          : camCfg.lookAheadBaseM + Math.min(camCfg.lookAheadMaxExtraM, speedMs * 0.18);
        const focusX =
          snapNow.crashed && snapNow.detachedRider?.active
            ? snapNow.chassisPos.x * 0.42 + snapNow.detachedRider.x * 0.58
            : snapNow.chassisPos.x;
        const focusY =
          snapNow.crashed && snapNow.detachedRider?.active
            ? snapNow.chassisPos.y * 0.42 + snapNow.detachedRider.y * 0.58
            : snapNow.chassisPos.y;
        const targetX = focusX + lookAheadX;
        const targetY = focusY + camCfg.verticalOffsetM + Math.min(1.25, telNow.airTimeSec * 0.58);

        const speedZoomOut = Math.min(
          camCfg.maxSpeedZoomOut,
          speedMs * 0.55 + telNow.airTimeSec * 5.2
        );
        const targetZoom = Math.max(camCfg.minZoom, camCfg.baseZoom - speedZoomOut);

        const lerpAlpha = 1 - Math.exp(-6.5 * rawDt);
        cam.x += (targetX - cam.x) * lerpAlpha;
        cam.y += (targetY - cam.y) * (1 - Math.exp(-5.0 * rawDt));
        cam.zoom += (targetZoom - cam.zoom) * (1 - Math.exp(-3.4 * rawDt));
        cam.anchorXFrac = camCfg.anchorXFrac;
        cam.anchorYFrac = camCfg.anchorYFrac;

        if (traumaRef.current > 0.005) {
          const shake = traumaRef.current * traumaRef.current;
          cam.shakeX = (Math.random() * 2 - 1) * 14 * shake;
          cam.shakeY = (Math.random() * 2 - 1) * 14 * shake;
          traumaRef.current = Math.max(0, traumaRef.current - rawDt * 2.4);
        } else {
          cam.shakeX = 0;
          cam.shakeY = 0;
        }

        if (!runEndedRef.current) {
          const triggerFromCrash =
            telNow.gameOverReason === 'DRIVER_DOWN' && slowMoCrashTimerRef.current >= 1.85;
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

        paintHudRefs(telNow, now);
      }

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
          fxRef.current,
          bestDist,
          bestGroundY,
          elapsedSec,
          customSprites
        );
        ctx.restore();

        // Publish live projected screen bounding box of motorcycle + Jamshid for automated layout checks
        if (now - lastHud.lastBoundsMs >= 160 || sizeChanged) {
          lastHud.lastBoundsMs = now;
          const cam = cameraRef.current;
          const anchorX = rect.width * (cam.anchorXFrac ?? 0.34);
          const anchorY = rect.height * (cam.anchorYFrac ?? 0.56);
          const cx = anchorX + (snap.chassisPos.x - cam.x) * cam.zoom;
          const cy = anchorY - (snap.chassisPos.y - cam.y) * cam.zoom;
          const left = Math.round(cx - 1.15 * cam.zoom);
          const right = Math.round(cx + 1.18 * cam.zoom);
          const top = Math.round(cy - 1.35 * cam.zoom);
          const bottom = Math.round(cy + 0.50 * cam.zoom);
          canvas.dataset.bikeRect = `${left},${top},${right},${bottom}`;
        }
      }

      if (!pausedRef.current) {
        yieldTimerId = window.setTimeout(() => {
          if (!disposed && !pausedRef.current) {
            scheduleNextFrame();
          }
        }, 12);
      }
    };

    scheduleNextFrame();

    return () => {
      disposed = true;
      resumeLoopRef.current = null;
      unsubSprites();
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(yieldTimerId);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      sound.dispose();
    };
  }, [syncPedalAttributes]);

  const { hud, controls } = layoutMetrics;

  return (
    <div
      ref={containerRef}
      dir="ltr"
      className="relative flex-1 min-h-0 w-full h-full overflow-hidden bg-sky-300 select-none"
    >
      {/* Full-Viewport Canvas2D */}
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        className="block w-full h-full touch-none"
      />

      {/* Minimalist Safe-Area Responsive Gameplay HUD Overlay */}
      <div
        dir="ltr"
        data-testid="gameplay-hud"
        className="pointer-events-none absolute inset-0 z-10"
      >
        {/* TOP SAFE-AREA BAR: Single non-overlapping flex row */}
        <div
          style={{
            top: `calc(var(--safe-top) + ${hud.topPadding}px)`,
            left: `calc(var(--safe-left) + ${hud.sidePadding}px)`,
            right: `calc(var(--safe-right) + ${hud.sidePadding}px)`,
          }}
          className="absolute flex items-start justify-between gap-2"
        >
          {/* TOP-LEFT: Compact Telemetry Cluster (Coins, Distance, Fuel, + Inline Speed on narrow portrait) */}
          <div
            data-testid="hud-top-left"
            className="tehran-hud-chip rounded-2xl px-2 sm:px-3 py-1.5 flex flex-col gap-1.5 min-w-0"
          >
            {/* Row 1: Coins + Distance */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
              <div className="flex items-center gap-1 shrink-0">
                <Coins className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#F5B841] shrink-0" aria-hidden="true" />
                <span
                  ref={coinTextRef}
                  data-testid="hud-coins"
                  className="text-xs sm:text-sm font-extrabold text-[#FFF7E6] tabular-nums leading-none"
                >
                  {formatPersianNumber(0)}
                </span>
              </div>

              <span aria-hidden="true" className="w-px h-3 bg-[#F5ECDA]/20 shrink-0" />

              <div className="flex items-center gap-1 min-w-0">
                <Flag className="w-3.5 h-3.5 text-[#E6D9C2]/90 shrink-0" aria-hidden="true" />
                <span
                  ref={distTextRef}
                  dir="rtl"
                  data-testid="hud-distance"
                  className="text-xs sm:text-sm font-bold text-[#F6EFE2] tabular-nums leading-none whitespace-nowrap truncate"
                >
                  {hud.compactTopLayout
                    ? `${formatPersianNumber(0)} متر`
                    : `${formatPersianNumber(0)} متر · رکورد ${formatPersianNumber(bestDistanceM)}`}
                </span>
              </div>
            </div>

            {/* Row 2: Slim Fuel Gauge (+ Inline Speed on narrow portrait viewports) */}
            <div ref={fuelWrapRef} className="flex items-center gap-1.5 sm:gap-2">
              <Fuel className="w-3.5 h-3.5 text-red-400 shrink-0" aria-hidden="true" />
              <div
                style={{ width: `${hud.fuelBarWidth}px` }}
                className="h-2.5 rounded-full bg-[#120F0D]/90 border border-[#F5ECDA]/28 p-[1.5px] overflow-hidden shrink-0"
              >
                <div
                  ref={fuelBarFillRef}
                  data-testid="hud-fuel-fill"
                  className="h-full rounded-full bg-[#34D399] transition-[background-color] duration-200"
                  style={{ width: '100%' }}
                />
              </div>

              {hud.compactTopLayout && (
                <>
                  <span aria-hidden="true" className="w-px h-3 bg-[#F5ECDA]/20 shrink-0" />
                  <div className="flex items-baseline gap-1 shrink-0" dir="rtl" data-testid="hud-speedometer">
                    <span
                      ref={speedInlineValueRef}
                      data-testid="hud-speed-value"
                      className="text-xs font-black text-[#F5B841] tabular-nums leading-none"
                    >
                      {formatPersianNumber(0)}
                    </span>
                    <span className="text-[10px] font-semibold text-[#E6D9C2]/80 leading-none whitespace-nowrap">
                      کم/س
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* TOP-CENTER: Compact Digital Speed + Timer (Landscape / Tablet / Desktop only) */}
          {!hud.compactTopLayout && (
            <div
              data-testid="hud-top-center"
              className="tehran-hud-chip rounded-2xl px-3 py-1.5 flex items-center gap-3 shrink-0"
            >
              {/* Compact Speed Readout + Mini Progress Bar */}
              <div className="flex flex-col items-center gap-1 min-w-[68px]" data-testid="hud-speedometer">
                <div className="flex items-baseline gap-1" dir="rtl">
                  <span
                    ref={speedValueRef}
                    data-testid="hud-speed-value"
                    className="text-base sm:text-lg font-black text-[#FFF7E6] tabular-nums leading-none"
                  >
                    {formatPersianNumber(0)}
                  </span>
                  <span className="text-[10px] font-bold text-[#E6D9C2]/80 leading-none">
                    کم/س
                  </span>
                </div>
                <div className="w-full h-1 rounded-full bg-[#F5ECDA]/15 overflow-hidden">
                  <div
                    ref={speedBarFillRef}
                    className="h-full rounded-full bg-[#F5B841] transition-[width] duration-75"
                    style={{ width: '0%' }}
                  />
                </div>
              </div>

              <span aria-hidden="true" className="w-px h-6 bg-[#F5ECDA]/18 shrink-0" />

              {/* Timer */}
              <div className="flex items-center gap-1.5 shrink-0">
                <Timer className="w-4 h-4 text-[#E6D9C2]/80 shrink-0" aria-hidden="true" />
                <span
                  ref={timerTextRef}
                  data-testid="hud-timer"
                  className="text-xs sm:text-sm font-extrabold text-[#FFF7E6] tabular-nums min-w-[42px] text-center leading-none"
                >
                  {formatPersianTimer(0)}
                </span>
              </div>
            </div>
          )}

          {/* TOP-RIGHT: Compact Unified Action Controls */}
          <div
            data-testid="hud-top-right"
            style={{ gap: `${hud.actionGap}px` }}
            className="pointer-events-auto flex items-center shrink-0"
          >
            <button
              type="button"
              onClick={onToggleSound}
              aria-label={soundMuted ? 'وصل صدا' : 'قطع صدا'}
              style={{ width: `${hud.actionBtnSize}px`, height: `${hud.actionBtnSize}px` }}
              className="tehran-hud-chip rounded-xl flex items-center justify-center text-[#F6EFE2] hover:border-[#F5ECDA]/45 active:scale-95 transition-transform cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8A938]"
            >
              {soundMuted ? (
                <VolumeX className="w-4 h-4 text-rose-300" aria-hidden="true" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#F6EFE2]" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onQuickRestart}
              aria-label="شروع مجدد"
              style={{ width: `${hud.actionBtnSize}px`, height: `${hud.actionBtnSize}px` }}
              className="tehran-hud-chip rounded-xl flex items-center justify-center text-[#F6EFE2] hover:border-[#F5ECDA]/45 active:scale-95 transition-transform cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8A938]"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onOpenGarage}
              aria-label="بازگشت به گاراژ"
              style={{ width: `${hud.actionBtnSize}px`, height: `${hud.actionBtnSize}px` }}
              className="tehran-hud-chip rounded-xl flex items-center justify-center text-[#F6EFE2] hover:border-[#F5ECDA]/45 active:scale-95 transition-transform cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8A938]"
            >
              <Home className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onPauseRequest}
              aria-label="توقف بازی"
              style={{ width: `${hud.actionBtnSize}px`, height: `${hud.actionBtnSize}px` }}
              className="rounded-xl bg-[#E8A938] hover:bg-[#F3BA4E] border border-[#FFF7E6]/50 shadow-[0_4px_12px_rgba(0,0,0,0.35)] flex items-center justify-center text-[#1C1815] active:scale-95 transition-transform cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FFF7E6]"
            >
              <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* CENTER TRANSIENT ALERTS (Persian RTL) */}
        <div className="absolute inset-x-0 top-[28%] flex flex-col items-center justify-center pointer-events-none px-4">
          <div
            ref={outOfFuelBannerRef}
            dir="rtl"
            style={{ display: 'none' }}
            className="items-center gap-2 bg-[#7F1D1D]/92 border border-[#F5ECDA]/60 rounded-xl px-4 py-1.5 shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
          >
            <span
              ref={outOfFuelTimerTextRef}
              className="arcade-stroke-sm text-lg sm:text-2xl font-black text-[#FEF08A] tabular-nums"
            >
              بنزین تموم شد!
            </span>
          </div>

          <div
            ref={driverDownBannerRef}
            dir="rtl"
            style={{ display: 'none' }}
            className="items-center justify-center"
          >
            <span className="arcade-stroke text-4xl sm:text-6xl font-black text-[#EF4444]">
              کله کردی!
            </span>
          </div>
        </div>
      </div>

      {/* Dedicated Safe-Area Responsive Gas & Brake Controls */}
      <ControlLayout
        metrics={controls}
        brakeBtnRef={brakeBtnRef}
        gasBtnRef={gasBtnRef}
        onControlChange={handleTouchControlChange}
        onPointerInteract={handlePointerInteract}
      />
    </div>
  );
};
