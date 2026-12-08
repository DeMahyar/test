import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotorcycleWorld } from '../physics/motorcycleWorld';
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
import { getSharedUiSprites, type UiSpriteBundle } from '../assets/uiSpriteLoader';
import { speedToNeedleAngleDeg } from '../assets/uiSpriteProcessor';
import { ControlLayout } from './ControlLayout';
import { computeGameLayoutMetrics, type GameLayoutMetrics } from '../utils/responsiveLayout';
import {
  formatPersianDecimal,
  formatPersianNumber,
  formatPersianTimer,
} from '../utils/persian';
import { APP_STRINGS, type DialogueEventType } from '../i18n/strings';
import { getSharedAudioManager } from '../audio/audioManager';
import { getSharedDialogueManager } from '../game/dialogueSystem';

export interface RunResultSummary {
  reason: GameOverReason;
  stageId: StageId;
  distanceM: number;
  isNewBest: boolean;
  previousBestM: number;
  runCoins: number;
  stuntBonusCoins: number;
  flipsCount: number;
  wheeliesCount: number;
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

function triggerJamshidReaction(event: DialogueEventType): void {
  const active = getSharedDialogueManager().trigger(event);
  if (active) {
    getSharedAudioManager().playJamshidVoice(active.line);
  }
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
  const fxRef = useRef<VisualFXPool>(new VisualFXPool(120, 24));
  const recordBrokenThisRunRef = useRef(false);

  const [uiSprites, setUiSprites] = useState<UiSpriteBundle>(() => getSharedUiSprites());
  const [, setUiTick] = useState(0);

  useEffect(() => {
    const bundle = getSharedUiSprites();
    setUiSprites(bundle);
    return bundle.subscribe(() => {
      setUiSprites(bundle);
      setUiTick((n) => n + 1);
    });
  }, []);

  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));

  const viewportSizeRef = useRef<{ width: number; height: number }>(viewportSize);
  viewportSizeRef.current = viewportSize;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width || window.innerWidth));
      const h = Math.max(280, Math.round(rect.height || window.innerHeight));
      viewportSizeRef.current = { width: w, height: h };
      dirtyWhilePausedRef.current = true;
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
  const speedoNeedleRef = useRef<HTMLImageElement | null>(null);
  const speedValueRef = useRef<HTMLSpanElement | null>(null);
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
  const dustCooldownRef = useRef(0);
  const exhaustCooldownRef = useRef(0);
  const lastSoundMutedRef = useRef(soundMuted);
  const dirtyWhilePausedRef = useRef(true);
  const bestGroundCacheRef = useRef<{ stageId: StageId; bestDist: number; y: number }>({
    stageId,
    bestDist: -1,
    y: 0,
  });

  const resumeLoopRef = useRef<(() => void) | null>(null);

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
    getSharedAudioManager().setMuted(soundMuted);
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
    getSharedAudioManager().unlock();
  }, []);

  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    runEndedRef.current = false;
    recordBrokenThisRunRef.current = false;
    runTimerSecRef.current = 0;
    traumaRef.current = 0;
    fxRef.current.clear();
    world.setStage(stageId, config);
    const snap = world.getRenderSnapshot(false);
    const camCfg = layoutMetricsRef.current.camera;
    cameraRef.current.x = snap.chassisPos.x + camCfg.lookAheadBaseM;
    cameraRef.current.y = snap.chassisPos.y + camCfg.verticalOffsetM;
    cameraRef.current.zoom = camCfg.baseZoom;
    cameraRef.current.anchorXFrac = camCfg.anchorXFrac;
    cameraRef.current.anchorYFrac = camCfg.anchorYFrac;
    if (timerTextRef.current) timerTextRef.current.textContent = formatPersianTimer(0);
    if (speedValueRef.current) speedValueRef.current.textContent = formatPersianNumber(0);
    if (speedoNeedleRef.current) speedoNeedleRef.current.style.transform = 'rotate(-90deg)';
    if (coinTextRef.current) coinTextRef.current.textContent = formatPersianNumber(0);
    if (distTextRef.current) {
      const compact = layoutMetricsRef.current.hud.compactTopLayout;
      distTextRef.current.textContent = compact
        ? `${formatPersianNumber(0)} ${APP_STRINGS.roads.meterUnit}`
        : `${formatPersianNumber(0)} ${APP_STRINGS.roads.meterUnit} · ${APP_STRINGS.hud.recordPrefix} ${formatPersianNumber(Math.floor(bestDistanceRef.current))}`;
    }
    if (driverDownBannerRef.current) driverDownBannerRef.current.style.display = 'none';
    if (outOfFuelBannerRef.current) outOfFuelBannerRef.current.style.display = 'none';

    const audio = getSharedAudioManager();
    audio.playEngineStart();
    triggerJamshidReaction('start');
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

    const audio = getSharedAudioManager();
    audio.setMuted(lastSoundMutedRef.current);
    audio.playEngineStart();
    triggerJamshidReaction('start');

    const initSnap = world.getRenderSnapshot(false);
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
        audio.unlock();
        keysRef.current.gas = true;
        syncPedalAttributes();
      }
      if (e.code === 'KeyA' || e.code === 'ArrowLeft' || e.code === 'KeyS' || e.code === 'ArrowDown') {
        e.preventDefault();
        audio.unlock();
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
    let loopRunning = false;
    let disposed = false;
    let lastTime = performance.now();
    let elapsedSec = 0;
    let accumulator = 0;
    let smoothedAngleDeg = -90;
    const FIXED_DT = 1 / 60;

    // Zero-allocation developer profiling ring buffer (no visible UI)
    const PERF_CAP = 360;
    const frameIntervalBuf = new Float64Array(PERF_CAP);
    const physicsMsBuf = new Float64Array(PERF_CAP);
    const renderMsBuf = new Float64Array(PERF_CAP);
    let perfWriteIdx = 0;
    let perfCount = 0;
    let lastDeathPhase = 'Alive';

    const readPerfSummary = () => {
      const n = Math.min(perfCount, PERF_CAP);
      if (n === 0) {
        return {
          samples: 0,
          avgFps: 0,
          p50Ms: 0,
          p95Ms: 0,
          p99Ms: 0,
          maxFrameMs: 0,
          avgPhysicsMs: 0,
          avgRenderMs: 0,
          spikesOver35ms: 0,
          spikesOver50ms: 0,
          deathPhase: lastDeathPhase,
        };
      }
      const frames: number[] = [];
      let sumFrame = 0;
      let sumPhys = 0;
      let sumRend = 0;
      let spikes35 = 0;
      let spikes50 = 0;
      for (let i = 0; i < n; i++) {
        const fi = frameIntervalBuf[i];
        frames.push(fi);
        sumFrame += fi;
        sumPhys += physicsMsBuf[i];
        sumRend += renderMsBuf[i];
        if (fi > 35) spikes35++;
        if (fi > 50) spikes50++;
      }
      frames.sort((a, b) => a - b);
      const pct = (p: number) => frames[Math.min(n - 1, Math.floor(p * n))];
      const avgFrame = sumFrame / n;
      return {
        samples: n,
        avgFps: avgFrame > 0 ? +(1000 / avgFrame).toFixed(1) : 0,
        p50Ms: +pct(0.5).toFixed(2),
        p95Ms: +pct(0.95).toFixed(2),
        p99Ms: +pct(0.99).toFixed(2),
        maxFrameMs: +frames[n - 1].toFixed(2),
        avgPhysicsMs: +(sumPhys / n).toFixed(3),
        avgRenderMs: +(sumRend / n).toFixed(3),
        spikesOver35ms: spikes35,
        spikesOver50ms: spikes50,
        deathPhase: lastDeathPhase,
      };
    };

    const perfWin = window as unknown as {
      __GAME_PERF__?: {
        getSummary: () => ReturnType<typeof readPerfSummary>;
        reset: () => void;
        triggerTestCrash: () => void;
        getWorldState: () => {
          crashed: boolean;
          deathPhase: string;
          readyForGameOver: boolean;
          chassisX: number;
          chassisY: number;
          torsoX: number;
          torsoY: number;
          headY: number;
          ragdollLimbsPresent: boolean;
        };
      };
    };
    perfWin.__GAME_PERF__ = {
      getSummary: readPerfSummary,
      reset: () => {
        perfWriteIdx = 0;
        perfCount = 0;
      },
      triggerTestCrash: () => {
        world.triggerRagdollBailout();
      },
      getWorldState: () => {
        const s = world.getRenderSnapshot(false);
        return {
          crashed: s.crashed,
          deathPhase: s.deathAnim.phase,
          readyForGameOver: s.deathAnim.readyForGameOver,
          chassisX: +s.chassisPos.x.toFixed(2),
          chassisY: +s.chassisPos.y.toFixed(2),
          torsoX: +s.torsoPos.x.toFixed(2),
          torsoY: +s.torsoPos.y.toFixed(2),
          headY: +s.headPos.y.toFixed(2),
          ragdollLimbsPresent: Boolean(s.ragdollLimbs?.leftUpperArm && s.ragdollLimbs?.upperArm),
        };
      },
    };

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
      needleTransform: '',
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
          audio.playLowFuelBeep();
        } else {
          fuelWrapRef.current.classList.remove('low-fuel-flash');
        }
      }

      // Single-count runCoins (already includes road coins + wheelie/stunt bonuses!)
      const totalCoins = tel.runCoins;
      if (coinTextRef.current && totalCoins !== lastHud.coins) {
        lastHud.coins = totalCoins;
        coinTextRef.current.textContent = formatPersianNumber(totalCoins);
      }

      const distInt = Math.max(0, Math.floor(tel.maxDistanceM));
      const bestInt = Math.max(Math.floor(bestDistanceRef.current), distInt);
      const compactTop = layoutMetricsRef.current.hud.compactTopLayout;
      const distStr = compactTop
        ? `${formatPersianNumber(distInt)} ${APP_STRINGS.roads.meterUnit}`
        : `${formatPersianNumber(distInt)} ${APP_STRINGS.roads.meterUnit} · ${APP_STRINGS.hud.recordPrefix} ${formatPersianNumber(bestInt)}`;
      if (distTextRef.current && distStr !== lastHud.distText) {
        lastHud.distText = distStr;
        distTextRef.current.textContent = distStr;
      }

      const timerStr = formatPersianTimer(runTimerSecRef.current);
      if (timerTextRef.current && timerStr !== lastHud.timerText) {
        lastHud.timerText = timerStr;
        timerTextRef.current.textContent = timerStr;
      }

      const targetDeg = speedToNeedleAngleDeg(tel.speedKmh, 120, -90, 90);
      smoothedAngleDeg += (targetDeg - smoothedAngleDeg) * 0.35;
      const needleTransform = `rotate(${smoothedAngleDeg.toFixed(1)}deg)`;
      if (speedoNeedleRef.current && needleTransform !== lastHud.needleTransform) {
        lastHud.needleTransform = needleTransform;
        speedoNeedleRef.current.style.transform = needleTransform;
      }

      const speedInt = Math.max(0, Math.round(tel.speedKmh));
      if (speedValueRef.current && speedInt !== lastHud.speedInt) {
        lastHud.speedInt = speedInt;
        speedValueRef.current.textContent = formatPersianNumber(speedInt);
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
          const txt = `${APP_STRINGS.hud.outOfFuelAlert} · ${formatPersianDecimal(rem, 1)} ${APP_STRINGS.hud.secondsUnit}`;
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

      const frameIntervalMs = Math.max(0.5, now - lastTime);
      const rawDt = Math.min(0.05, Math.max(0.001, frameIntervalMs / 1000));
      lastTime = now;

      const isPaused = pausedRef.current;
      audio.setEngineActive(!isPaused && !runEndedRef.current);

      const gasHeld = keysRef.current.gas || touchRef.current.gas;
      const brakeHeld = keysRef.current.brake || touchRef.current.brake;
      const input: ControlInput = {
        throttle: gasHeld ? 1 : 0,
        brake: brakeHeld ? 1 : 0,
        // Gas -> -1 (CCW / nose UP / Backflip mid-air), Brake -> +1 (CW / nose DOWN / Frontflip)
        lean: (brakeHeld ? 1 : 0) - (gasHeld ? 1 : 0),
        pump: keysRef.current.pump,
      };

      const fx = fxRef.current;
      const stage = STAGES[stageIdRef.current] ?? STAGES.countryside;
      let physDurationMs = 0;
      let snapForFrame: ReturnType<MotorcycleWorld['getRenderSnapshot']> | null = null;

      if (!isPaused) {
        const physT0 = performance.now();
        let timeScale = 1.0;
        if (world.isCrashed() && !runEndedRef.current) {
          timeScale = world.getDeathAnimState().timeScale;
          if (driverDownBannerRef.current && driverDownBannerRef.current.style.display !== 'flex') {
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
        physDurationMs = performance.now() - physT0;

        const events = world.drainEvents();
        for (let ei = 0; ei < events.length; ei++) {
          const ev = events[ei];
          if (ev.type === 'coin') {
            audio.playCoin();
            triggerJamshidReaction('coin');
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
            audio.playFuelRefill();
            fx.spawnPopup(ev.x, ev.y + 0.45, APP_STRINGS.hud.fuelRefilled, '#4ADE80', 1.18);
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
            if (ev.stuntKind === 'wheelie') {
              audio.playWheelieReward();
              triggerJamshidReaction('wheelie');
            } else {
              audio.playStuntChime();
            }
            fx.spawnPopup(ev.x, ev.y + 0.8, ev.label ?? APP_STRINGS.hud.wheeliePopup, '#38BDF8', 1.24);
          } else if (ev.type === 'landing') {
            const intensity = ev.intensity ?? 0.4;
            audio.playLandingThud(intensity);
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
            audio.playCrashImpact();
            triggerJamshidReaction('crash');
            traumaRef.current = 0.85;
          }
        }

        // True physics-to-render interpolation for buttery-smooth 60/90/120Hz motion
        const interpAlpha = Math.max(0, Math.min(1, accumulator / FIXED_DT));
        const snapNow = world.getInterpolatedRenderSnapshot(interpAlpha, false);
        snapForFrame = snapNow;
        lastDeathPhase = snapNow.deathAnim.phase;
        const telNow = world.getTelemetry();

        // Celebrate crossing previous best distance live during the run!
        const liveDist = Math.floor(telNow.maxDistanceM);
        if (
          !recordBrokenThisRunRef.current &&
          bestDistanceRef.current >= 15 &&
          liveDist > bestDistanceRef.current &&
          !telNow.crashed
        ) {
          recordBrokenThisRunRef.current = true;
          audio.playRecordAchieved();
          triggerJamshidReaction('record');
          fx.spawnPopup(
            snapNow.chassisPos.x,
            snapNow.chassisPos.y + 1.5,
            APP_STRINGS.hud.newRecordPopup,
            '#34D399',
            1.35
          );
        }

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
        audio.updateEngine({
          rpmRatio: telNow.rpmRatio,
          throttle: input.throttle,
          brake: input.brake,
          speedKmh: telNow.speedKmh,
          rearGrounded: snapNow.rearGrounded,
          frontGrounded: snapNow.frontGrounded,
          fuelEmpty: telNow.fuelPct <= 0.05,
          crashed: telNow.crashed,
        });

        // Smooth responsive camera follow driven by interpolated vehicle pose
        const cam = cameraRef.current;
        const camCfg = layoutMetricsRef.current.camera;
        const speedMs = telNow.speedKmh / 3.6;
        const lookAheadX = snapNow.crashed
          ? 0.45
          : camCfg.lookAheadBaseM + Math.min(camCfg.lookAheadMaxExtraM, speedMs * 0.18);
        const focusX = snapNow.crashed
          ? snapNow.chassisPos.x * 0.30 + snapNow.torsoPos.x * 0.70
          : snapNow.chassisPos.x;
        const focusY = snapNow.crashed
          ? snapNow.chassisPos.y * 0.30 + snapNow.torsoPos.y * 0.70
          : snapNow.chassisPos.y;
        const targetX = focusX + lookAheadX;
        const targetY =
          focusY +
          camCfg.verticalOffsetM +
          (snapNow.crashed ? 0.15 : Math.min(1.15, telNow.airTimeSec * 0.52));

        const speedZoomOut = snapNow.crashed
          ? Math.min(camCfg.maxSpeedZoomOut * 0.45, 4.0)
          : Math.min(camCfg.maxSpeedZoomOut, speedMs * 0.52 + telNow.airTimeSec * 4.6);
        const targetZoom = Math.max(camCfg.minZoom, camCfg.baseZoom - speedZoomOut);

        const lerpX = 1 - Math.exp(-7.2 * rawDt);
        const lerpY = 1 - Math.exp(-(telNow.airTimeSec > 0.25 ? 4.4 : 5.6) * rawDt);
        const lerpZoom = 1 - Math.exp(-3.8 * rawDt);
        cam.x += (targetX - cam.x) * lerpX;
        cam.y += (targetY - cam.y) * lerpY;
        cam.zoom += (targetZoom - cam.zoom) * lerpZoom;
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
            telNow.gameOverReason === 'DRIVER_DOWN' && snapNow.deathAnim.readyForGameOver;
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
              wheeliesCount: telNow.wheeliesCount,
            });
          }
        }

        paintHudRefs(telNow, now);
      }

      // High-resolution DPR support (up to 2.0) for crisp anti-pixelated graphics on modern displays
      const viewW = viewportSizeRef.current.width;
      const viewH = viewportSizeRef.current.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(viewW * dpr));
      const targetH = Math.max(1, Math.round(viewH * dpr));
      const sizeChanged = canvas.width !== targetW || canvas.height !== targetH;
      if (sizeChanged) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      let renderDurationMs = 0;
      if (!isPaused || dirtyWhilePausedRef.current || sizeChanged) {
        dirtyWhilePausedRef.current = false;
        const rendT0 = performance.now();
        ctx.save();
        ctx.scale(dpr, dpr);
        const snap = snapForFrame ?? world.getRenderSnapshot(false);
        const bestDist = bestDistanceRef.current;
        let bestGroundY = 0;
        if (bestDist > 0) {
          const bc = bestGroundCacheRef.current;
          if (bc.stageId !== stageIdRef.current || bc.bestDist !== bestDist) {
            bc.stageId = stageIdRef.current;
            bc.bestDist = bestDist;
            bc.y = evaluateArcadeTerrainY(stageIdRef.current, bestDist);
          }
          bestGroundY = bc.y;
        }
        renderMotorcycleScene(
          ctx,
          viewW,
          viewH,
          cameraRef.current,
          snap,
          fxRef.current,
          bestDist,
          bestGroundY,
          elapsedSec,
          customSprites
        );
        ctx.restore();
        renderDurationMs = performance.now() - rendT0;

        if (now - lastHud.lastBoundsMs >= 160 || sizeChanged) {
          lastHud.lastBoundsMs = now;
          const cam = cameraRef.current;
          const anchorX = viewW * (cam.anchorXFrac ?? 0.34);
          const anchorY = viewH * (cam.anchorYFrac ?? 0.56);
          const cx = anchorX + (snap.chassisPos.x - cam.x) * cam.zoom;
          const cy = anchorY - (snap.chassisPos.y - cam.y) * cam.zoom;
          const left = Math.round(cx - 1.15 * cam.zoom);
          const right = Math.round(cx + 1.18 * cam.zoom);
          const top = Math.round(cy - 1.35 * cam.zoom);
          const bottom = Math.round(cy + 0.50 * cam.zoom);
          canvas.dataset.bikeRect = `${left},${top},${right},${bottom}`;
        }
      }

      if (!isPaused) {
        frameIntervalBuf[perfWriteIdx] = frameIntervalMs;
        physicsMsBuf[perfWriteIdx] = physDurationMs;
        renderMsBuf[perfWriteIdx] = renderDurationMs;
        perfWriteIdx = (perfWriteIdx + 1) % PERF_CAP;
        perfCount++;
      }

      if (!pausedRef.current) {
        scheduleNextFrame();
      }
    };

    scheduleNextFrame();

    return () => {
      disposed = true;
      resumeLoopRef.current = null;
      unsubSprites();
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      if (perfWin.__GAME_PERF__) {
        delete perfWin.__GAME_PERF__;
      }
      // Silence engine on unmount without disposing the persistent shared GameAudioManager
      audio.setEngineActive(false);
    };
  }, [syncPedalAttributes]);

  const { hud, controls } = layoutMetrics;

  const pivotX = uiSprites.needlePivot?.pivotNormX ?? 0.5;
  const pivotY = uiSprites.needlePivot?.pivotNormY ?? 0.907;
  const needleAspect = uiSprites.speedoNeedle
    ? uiSprites.speedoNeedle.width / uiSprites.speedoNeedle.height
    : 0.186;
  const needleHeightPct = 41 / Math.max(0.2, pivotY);
  const needleWidthPct = needleHeightPct * needleAspect;
  const needleLeftPct = 50 - pivotX * needleWidthPct;
  const needleTopPct = 50 - pivotY * needleHeightPct;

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

      {/* Responsive Safe-Area Gameplay HUD using all Custom Extracted UI Sprites */}
      <div
        dir="ltr"
        data-testid="gameplay-hud"
        className="pointer-events-none absolute inset-0 z-10"
      >
        {/* TOP SAFE-AREA BAR: Single clean non-overlapping flex row */}
        <div
          style={{
            top: `calc(var(--safe-top) + ${hud.topPadding}px)`,
            left: `calc(var(--safe-left) + ${hud.sidePadding}px)`,
            right: `calc(var(--safe-right) + ${hud.sidePadding}px)`,
          }}
          className="absolute flex items-start justify-between gap-2"
        >
          {/* TOP-LEFT: Custom Coin, Checkered Flag & Fuel Can Sprites */}
          <div
            data-testid="hud-top-left"
            className="tehran-hud-chip rounded-2xl px-2 sm:px-3 py-1.5 flex flex-col gap-1 min-w-0"
          >
            {/* Row 1: Custom Gold Coin + Checkered Flag */}
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <div className="flex items-center gap-1.5 shrink-0">
                {uiSprites.iconCoin ? (
                  <img
                    src={uiSprites.iconCoin.url}
                    alt=""
                    draggable={false}
                    className="w-5 h-5 sm:w-6 sm:h-6 object-contain shrink-0 drop-shadow-[0_2px_3px_rgba(0,0,0,0.5)]"
                  />
                ) : (
                  <span className="w-5 h-5 rounded-full bg-[#E8A938] shrink-0" />
                )}
                <span
                  ref={coinTextRef}
                  data-testid="hud-coins"
                  className="text-sm sm:text-base font-black text-[#FFF7E6] tabular-nums leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]"
                >
                  {formatPersianNumber(0)}
                </span>
              </div>

              <div className="flex items-center gap-1.5 min-w-0">
                {uiSprites.iconFlag ? (
                  <img
                    src={uiSprites.iconFlag.url}
                    alt=""
                    draggable={false}
                    className="w-5 h-5 sm:w-6 sm:h-6 object-contain shrink-0 drop-shadow-[0_2px_3px_rgba(0,0,0,0.5)]"
                  />
                ) : (
                  <span className="w-5 h-5 rounded bg-white/80 shrink-0" />
                )}
                <span
                  ref={distTextRef}
                  dir="rtl"
                  data-testid="hud-distance"
                  className="text-xs sm:text-sm font-extrabold text-[#F6EFE2] tabular-nums leading-none whitespace-nowrap truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]"
                >
                  {hud.compactTopLayout
                    ? `${formatPersianNumber(0)} متر`
                    : `${formatPersianNumber(0)} متر · رکورد ${formatPersianNumber(bestDistanceM)}`}
                </span>
              </div>
            </div>

            {/* Row 2: Custom Red Fuel Can Sprite + Compact Fuel Gauge */}
            <div ref={fuelWrapRef} className="flex items-center gap-1.5">
              {uiSprites.iconFuel ? (
                <img
                  src={uiSprites.iconFuel.url}
                  alt=""
                  draggable={false}
                  className="w-4 h-5 sm:w-5 sm:h-6 object-contain shrink-0 drop-shadow-[0_2px_3px_rgba(0,0,0,0.5)]"
                />
              ) : (
                <span className="w-4 h-5 rounded bg-red-600 shrink-0" />
              )}
              <div
                style={{ width: `${hud.fuelBarWidth}px` }}
                className="h-2.5 sm:h-3 rounded-full bg-[#14110F]/90 border border-[#F5ECDA]/38 p-[1.5px] overflow-hidden shrink-0"
              >
                <div
                  ref={fuelBarFillRef}
                  data-testid="hud-fuel-fill"
                  className="h-full rounded-full bg-[#34D399] transition-[background-color] duration-200"
                  style={{ width: '100%' }}
                />
              </div>
            </div>
          </div>

          {/* TOP-CENTER: Custom Stopwatch Sprite Timer Capsule (shown when width >= 540px) */}
          {!hud.compactTopLayout && (
            <div
              data-testid="hud-top-center"
              className="tehran-hud-chip rounded-full px-3 py-1 flex items-center gap-1.5 shrink-0"
            >
              {uiSprites.iconStopwatch ? (
                <img
                  src={uiSprites.iconStopwatch.url}
                  alt=""
                  draggable={false}
                  className="w-4 h-5 sm:w-5 sm:h-6 object-contain shrink-0"
                />
              ) : (
                <span className="w-4 h-4 rounded-full border-2 border-[#F5ECDA]/80 shrink-0" />
              )}
              <span
                ref={timerTextRef}
                data-testid="hud-timer"
                className="text-sm sm:text-base font-extrabold text-[#FFF7E6] tabular-nums min-w-[44px] text-center leading-none"
              >
                {formatPersianTimer(0)}
              </span>
            </div>
          )}

          {/* TOP-RIGHT: Custom Frosted-Glass & Gold Action Sprite Buttons */}
          <div
            data-testid="hud-top-right"
            style={{ gap: `${hud.actionGap}px` }}
            className="pointer-events-auto flex items-center shrink-0"
          >
            <button
              type="button"
              data-testid="global-mute-btn"
              onClick={onToggleSound}
              aria-label={soundMuted ? APP_STRINGS.hud.soundUnmute : APP_STRINGS.hud.soundMute}
              aria-pressed={soundMuted}
              style={{ width: `${hud.actionBtnSize}px`, height: `${hud.actionBtnSize}px` }}
              className="flex items-center justify-center rounded-xl cursor-pointer transition-opacity hover:opacity-95 active:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8A938]"
            >
              {soundMuted && uiSprites.btnSoundMuted ? (
                <img
                  src={uiSprites.btnSoundMuted.url}
                  alt=""
                  draggable={false}
                  className="w-full h-full object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
                />
              ) : !soundMuted && uiSprites.btnSoundOn ? (
                <img
                  src={uiSprites.btnSoundOn.url}
                  alt=""
                  draggable={false}
                  className="w-full h-full object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
                />
              ) : (
                <span className="tehran-frosted-card w-full h-full rounded-xl flex items-center justify-center text-[10px] font-bold text-[#FFF7E6]">
                  {APP_STRINGS.hud.soundShort}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                getSharedAudioManager().playUiClick();
                onQuickRestart();
              }}
              aria-label={APP_STRINGS.hud.restart}
              style={{ width: `${hud.actionBtnSize}px`, height: `${hud.actionBtnSize}px` }}
              className="flex items-center justify-center rounded-xl cursor-pointer transition-opacity hover:opacity-95 active:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8A938]"
            >
              {uiSprites.btnRestart ? (
                <img
                  src={uiSprites.btnRestart.url}
                  alt=""
                  draggable={false}
                  className="w-full h-full object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
                />
              ) : (
                <span className="tehran-frosted-card w-full h-full rounded-xl flex items-center justify-center text-[10px] font-bold text-[#FFF7E6]">
                  {APP_STRINGS.hud.restartShort}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                getSharedAudioManager().playMenuTransition();
                onOpenGarage?.();
              }}
              aria-label={APP_STRINGS.hud.garage}
              style={{ width: `${hud.actionBtnSize}px`, height: `${hud.actionBtnSize}px` }}
              className="flex items-center justify-center rounded-xl cursor-pointer transition-opacity hover:opacity-95 active:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8A938]"
            >
              {uiSprites.btnHome ? (
                <img
                  src={uiSprites.btnHome.url}
                  alt=""
                  draggable={false}
                  className="w-full h-full object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
                />
              ) : (
                <span className="tehran-frosted-card w-full h-full rounded-xl flex items-center justify-center text-[10px] font-bold text-[#FFF7E6]">
                  {APP_STRINGS.hud.garageShort}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                getSharedAudioManager().playUiClick();
                onPauseRequest();
              }}
              aria-label={APP_STRINGS.hud.pause}
              style={{ width: `${hud.actionBtnSize}px`, height: `${hud.actionBtnSize}px` }}
              className="flex items-center justify-center rounded-xl cursor-pointer transition-opacity hover:opacity-95 active:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FFF7E6]"
            >
              {uiSprites.btnPause ? (
                <img
                  src={uiSprites.btnPause.url}
                  alt=""
                  draggable={false}
                  className="w-full h-full object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.5)]"
                />
              ) : (
                <span className="w-full h-full rounded-xl bg-[#E8A938] border border-[#FFF7E6]/60 flex items-center justify-center text-[10px] font-black text-[#1C1815]">
                  {APP_STRINGS.hud.pauseShort}
                </span>
              )}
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
              {APP_STRINGS.hud.outOfFuelAlert}
            </span>
          </div>

          <div
            ref={driverDownBannerRef}
            dir="rtl"
            style={{ display: 'none' }}
            className="items-center justify-center"
          >
            <span className="arcade-stroke text-4xl sm:text-6xl font-black text-[#EF4444]">
              {APP_STRINGS.hud.driverDownAlert}
            </span>
          </div>
        </div>

        {/* BOTTOM-CENTER: Compact Scaled Custom Speedometer Dial + Standalone Rotating Needle */}
        <div
          data-testid="hud-speedometer"
          style={{
            left: '50%',
            transform: 'translateX(-50%)',
            bottom: `calc(var(--safe-bottom) + ${Math.max(6, controls.edgeInsetBottom - 2)}px)`,
            width: `${controls.speedoSize}px`,
            height: `${controls.speedoSize}px`,
          }}
          className="absolute pointer-events-none select-none"
        >
          {uiSprites.speedoDial ? (
            <img
              src={uiSprites.speedoDial.url}
              alt={APP_STRINGS.hud.speedometer}
              draggable={false}
              className="absolute inset-0 w-full h-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.52)]"
            />
          ) : (
            <div className="absolute inset-0 rounded-full bg-[#1C1815]/90 border-2 border-[#F5ECDA]/70" />
          )}

          <div className="absolute inset-x-0 bottom-[14%] flex flex-col items-center justify-center pointer-events-none">
            <span
              ref={speedValueRef}
              data-testid="hud-speed-value"
              className="text-xs sm:text-sm font-black text-[#FFF7E6] tabular-nums leading-none text-center drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
            >
              {formatPersianNumber(0)}
            </span>
            <span
              dir="rtl"
              className="text-[7px] sm:text-[8px] font-bold text-[#E6D9C2]/85 leading-none mt-0.5"
            >
              {APP_STRINGS.hud.kmhShort}
            </span>
          </div>

          {uiSprites.speedoNeedle && (
            <img
              ref={speedoNeedleRef}
              data-testid="hud-speedo-needle"
              src={uiSprites.speedoNeedle.url}
              alt=""
              draggable={false}
              style={{
                left: `${needleLeftPct.toFixed(3)}%`,
                top: `${needleTopPct.toFixed(3)}%`,
                width: `${needleWidthPct.toFixed(3)}%`,
                height: `${needleHeightPct.toFixed(3)}%`,
                transformOrigin: `${(pivotX * 100).toFixed(2)}% ${(pivotY * 100).toFixed(2)}%`,
                transform: 'rotate(-90deg)',
              }}
              className="absolute object-contain pointer-events-none will-change-transform"
            />
          )}
        </div>
      </div>

      {/* Dedicated Safe-Area Responsive Gas & Brake Custom Sprite Controls */}
      <ControlLayout
        metrics={controls}
        uiSprites={uiSprites}
        brakeBtnRef={brakeBtnRef}
        gasBtnRef={gasBtnRef}
        onControlChange={handleTouchControlChange}
        onPointerInteract={handlePointerInteract}
      />
    </div>
  );
};
