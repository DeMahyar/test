import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Bike,
  Coins,
  Home,
  MapPin,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  getSharedAssetManager,
  type PlayableBikeId,
  type SceneId,
} from '../assets/assetManager';
import {
  applyBikePurchase,
  applyBikeUpgrade,
  applyStageUnlock,
  buildArcadePhysicsConfig,
  loadSaveData,
  saveGameData,
  STAGES,
  type PlayableStageId,
  type SaveGameData,
  type UpgradeKey,
} from '../physics/stages';
import type { PhysicsConfig } from '../physics/types';
import { formatPersianNumber } from '../utils/persian';
import { APP_STRINGS } from '../i18n/strings';
import { getSharedAudioManager } from '../audio/audioManager';
import { getSharedDialogueManager } from '../game/dialogueSystem';
import { GarageMenu, type GarageViewTab } from './GarageMenu';
import { SimulationViewport, type RunResultSummary } from './SimulationViewport';

type GameScreenState = 'PLAYING' | 'GARAGE' | 'PAUSED' | 'GAME_OVER';

const SPLASH_DURATION_MS = 720;
const SOUND_WAVE_BARS = [24, 42, 62, 34, 78, 96, 56, 86, 68, 44, 74, 50, 32, 46, 28];

function checkIsAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

function getInitialScreen(): GameScreenState {
  return checkIsAutostart() ? 'PLAYING' : 'GARAGE';
}

/** Subtle geometric Persian corner filigree ornament matching Attachment #1 & #4 */
function PersianCornerFiligree({ position }: { position: 'tl' | 'tr' | 'bl' | 'br' }) {
  const posClasses: Record<'tl' | 'tr' | 'bl' | 'br', string> = {
    tl: 'top-2.5 left-2.5',
    tr: 'top-2.5 right-2.5 -scale-x-100',
    bl: 'bottom-2.5 left-2.5 -scale-y-100',
    br: 'bottom-2.5 right-2.5 -scale-x-100 -scale-y-100',
  };
  return (
    <svg
      viewBox="0 0 28 28"
      aria-hidden="true"
      className={`pointer-events-none absolute w-5 h-5 sm:w-6 sm:h-6 text-[#D6A24C]/55 ${posClasses[position]}`}
    >
      <path
        d="M2 24V2h22M6 20V6h14M10 10h6v6h-6z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="square"
      />
    </svg>
  );
}

export function PlayableGameView() {
  const assetManager = useMemo(() => getSharedAssetManager(), []);
  const audioManager = useMemo(() => getSharedAudioManager(), []);
  const dialogueManager = useMemo(() => getSharedDialogueManager(), []);
  const isAutostart = useMemo(() => checkIsAutostart(), []);

  const [saveData, setSaveData] = useState<SaveGameData>(() => loadSaveData());
  const [screen, setScreen] = useState<GameScreenState>(getInitialScreen);
  const [garageInitialTab, setGarageInitialTab] = useState<GarageViewTab>('garage');
  const [resetSignal, setResetSignal] = useState(0);
  const [lastResult, setLastResult] = useState<RunResultSummary | null>(null);

  const [showSplash, setShowSplash] = useState<boolean>(() => !isAutostart);
  const [splashVisualProgress, setSplashVisualProgress] = useState<number>(() =>
    isAutostart ? 1 : 0.14
  );
  const [splashMinElapsed, setSplashMinElapsed] = useState<boolean>(() => isAutostart);

  const activeScene: SceneId = screen === 'GARAGE' ? 'garage' : 'gameplay';
  const [sceneReady, setSceneReady] = useState<boolean>(() =>
    assetManager.isSceneReady(activeScene)
  );
  const [loadProgress, setLoadProgress] = useState<number>(() =>
    assetManager.getGroupStatus(activeScene === 'garage' ? 'garageCritical' : 'gameplayCritical')
      .progress
  );

  // Smooth startup loading progress without 60fps React re-render overhead
  useEffect(() => {
    if (!showSplash) return;
    const rafTick = window.requestAnimationFrame(() => {
      setSplashVisualProgress(1);
    });
    const minTimer = window.setTimeout(() => {
      setSplashMinElapsed(true);
    }, SPLASH_DURATION_MS);

    return () => {
      window.cancelAnimationFrame(rafTick);
      window.clearTimeout(minTimer);
    };
  }, [showSplash]);

  useEffect(() => {
    if (showSplash && splashMinElapsed && sceneReady) {
      setShowSplash(false);
    }
  }, [showSplash, splashMinElapsed, sceneReady]);

  // Sync Global Mute & Music Scene with singleton GameAudioManager
  useEffect(() => {
    audioManager.setMuted(saveData.soundMuted);
  }, [audioManager, saveData.soundMuted]);

  useEffect(() => {
    if (showSplash || !sceneReady || screen === 'GARAGE') {
      audioManager.setMusicScene('menu');
    } else if (screen === 'PLAYING') {
      audioManager.setMusicScene('gameplay');
    } else if (screen === 'PAUSED') {
      audioManager.setMusicScene('paused');
    } else {
      audioManager.setMusicScene('gameover');
    }
  }, [audioManager, screen, showSplash, sceneReady]);

  // Mirror state machine to document.body.dataset.state for predictable accessibility & testing
  useEffect(() => {
    const stateLabel = showSplash
      ? 'splash'
      : screen === 'GARAGE'
        ? 'title'
        : screen === 'PLAYING'
          ? 'playing'
          : screen === 'PAUSED'
            ? 'paused'
            : 'gameover';
    document.body.dataset.state = stateLabel;
  }, [screen, showSplash]);

  // Scene Readiness Gate: guarantees all critical assets for the active scene are
  // fetched, decoded, and GPU-bitmap-ready BEFORE the scene renders visibly.
  useEffect(() => {
    let cancelled = false;
    const targetGroup = activeScene === 'garage' ? 'garageCritical' : 'gameplayCritical';

    if (assetManager.isSceneReady(activeScene)) {
      setSceneReady(true);
      setLoadProgress(1);
    } else {
      setSceneReady(false);
      setLoadProgress(assetManager.getGroupStatus(targetGroup).progress);
    }

    const unsub = assetManager.subscribe(() => {
      if (cancelled) return;
      setLoadProgress(assetManager.getGroupStatus(targetGroup).progress);
    });

    void assetManager
      .ensureSceneReady(activeScene)
      .then(() => {
        if (cancelled) return;
        setLoadProgress(1);
        setSceneReady(true);
        if (activeScene === 'gameplay') {
          assetManager.preloadGroupInBackground('gameplaySecondary', 100);
          assetManager.preloadGroupInBackground('garageCritical', 450);
        } else {
          assetManager.preloadGroupInBackground('gameplayCritical', 120);
          assetManager.preloadGroupInBackground('gameplaySecondary', 400);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSceneReady(true);
        }
      });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [activeScene, assetManager]);

  useEffect(() => {
    saveGameData(saveData);
  }, [saveData]);

  const activeBikeUpgrades =
    saveData.upgradesByBike[saveData.selectedBikeId] ?? saveData.upgrades;

  const effectiveConfig = useMemo<PhysicsConfig>(
    () =>
      buildArcadePhysicsConfig(
        activeBikeUpgrades,
        saveData.selectedStage,
        undefined,
        saveData.selectedBikeId
      ),
    [activeBikeUpgrades, saveData.selectedStage, saveData.selectedBikeId]
  );

  const handleSelectStage = useCallback((stageId: PlayableStageId) => {
    setSaveData((prev) => {
      if (!prev.ownedStages[stageId]) return prev;
      return { ...prev, selectedStage: stageId };
    });
  }, []);

  const handleUnlockStage = useCallback(
    (stageId: PlayableStageId): boolean => {
      let didUnlock = false;
      setSaveData((prev) => {
        const res = applyStageUnlock(prev, stageId);
        didUnlock = res.unlocked;
        return res.next;
      });
      if (didUnlock) {
        audioManager.playUpgrade();
        const active = dialogueManager.trigger('upgrade');
        if (active) {
          audioManager.playJamshidVoice(active.line);
        }
      }
      return didUnlock;
    },
    [audioManager, dialogueManager]
  );

  const handleSelectBike = useCallback((bikeId: PlayableBikeId) => {
    setSaveData((prev) => {
      if (!prev.ownedBikes[bikeId]) return prev;
      return {
        ...prev,
        selectedBikeId: bikeId,
        upgrades: { ...prev.upgradesByBike[bikeId] },
      };
    });
  }, []);

  const handleBuyBike = useCallback(
    (bikeId: PlayableBikeId): boolean => {
      let didBuy = false;
      setSaveData((prev) => {
        const res = applyBikePurchase(prev, bikeId);
        didBuy = res.purchased;
        return res.next;
      });
      if (didBuy) {
        audioManager.playUpgrade();
        const active = dialogueManager.trigger('upgrade');
        if (active) {
          audioManager.playJamshidVoice(active.line);
        }
      }
      return didBuy;
    },
    [audioManager, dialogueManager]
  );

  const handleBuyUpgrade = useCallback(
    (bikeId: PlayableBikeId, key: UpgradeKey) => {
      let upgraded = false;
      setSaveData((prev) => {
        const res = applyBikeUpgrade(prev, bikeId, key);
        upgraded = res.upgraded;
        return res.next;
      });
      if (upgraded) {
        audioManager.playUpgrade();
        const active = dialogueManager.trigger('upgrade');
        if (active) {
          audioManager.playJamshidVoice(active.line);
        }
      }
    },
    [audioManager, dialogueManager]
  );

  const handleToggleSound = useCallback(() => {
    setSaveData((prev) => {
      const nextMuted = !prev.soundMuted;
      audioManager.setMuted(nextMuted);
      if (!nextMuted) {
        audioManager.playUiClick();
      }
      return { ...prev, soundMuted: nextMuted };
    });
  }, [audioManager]);

  const handleStartRun = useCallback(() => {
    setLastResult(null);
    setScreen('PLAYING');
    setResetSignal((n) => n + 1);
  }, []);

  const handleQuickRestart = useCallback(() => {
    audioManager.playUiClick();
    setLastResult(null);
    setScreen('PLAYING');
    setResetSignal((n) => n + 1);
  }, [audioManager]);

  const handlePauseToggle = useCallback(() => {
    setScreen((prev) => {
      if (prev === 'PLAYING') return 'PAUSED';
      if (prev === 'PAUSED') return 'PLAYING';
      return prev;
    });
  }, []);

  const handleGameOver = useCallback(
    (summary: RunResultSummary) => {
      setLastResult(summary);
      setScreen('GAME_OVER');

      if (summary.isNewBest) {
        audioManager.playRecordAchieved();
        const active = dialogueManager.trigger('record');
        if (active) audioManager.playJamshidVoice(active.line);
      } else {
        audioManager.playGameOver();
        const active = dialogueManager.trigger('game_over');
        if (active) audioManager.playJamshidVoice(active.line);
      }

      setSaveData((prev) => {
        const prevBest = prev.bestDistance[summary.stageId] ?? 0;
        const earned = summary.runCoins;
        return {
          ...prev,
          coins: prev.coins + earned,
          bestDistance: {
            ...prev.bestDistance,
            [summary.stageId]: Math.max(prevBest, summary.distanceM),
          },
        };
      });
    },
    [audioManager, dialogueManager]
  );

  const openGarage = useCallback(
    (tab: GarageViewTab = 'garage') => {
      audioManager.playMenuTransition();
      setGarageInitialTab(tab);
      setScreen('GARAGE');
    },
    [audioManager]
  );

  // Auto-pause active run when Android app goes to background
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        setScreen((prev) => (prev === 'PLAYING' ? 'PAUSED' : prev));
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  // Android hardware Back button bridge invoked by MainActivity
  useEffect(() => {
    const win = window as unknown as { __onJamshidBackPress?: () => boolean };
    win.__onJamshidBackPress = () => {
      if (screen === 'PLAYING') {
        setScreen('PAUSED');
        return true;
      }
      if (screen === 'PAUSED' || screen === 'GAME_OVER') {
        openGarage('garage');
        return true;
      }
      return false;
    };
    return () => {
      delete win.__onJamshidBackPress;
    };
  }, [screen, openGarage]);

  const isViewportPaused = screen !== 'PLAYING' || !sceneReady || showSplash;
  const combinedSplashPct = Math.min(
    100,
    Math.max(12, Math.round(Math.min(splashVisualProgress, Math.max(0.25, loadProgress)) * 100))
  );

  const gameOverStuntScore = lastResult
    ? lastResult.stuntBonusCoins * 5 + lastResult.flipsCount * 100 + lastResult.wheeliesCount * 25
    : 0;
  const gameOverBestRecord = lastResult
    ? Math.max(lastResult.previousBestM, lastResult.distanceM)
    : 0;

  return (
    <div
      dir="ltr"
      data-testid="playable-game-root"
      data-game-screen={showSplash ? 'SPLASH' : screen}
      data-scene-ready={String(sceneReady)}
      data-selected-bike={saveData.selectedBikeId}
      className="relative flex-none flex flex-col w-full h-full overflow-hidden bg-[#14120F]"
    >
      {showSplash ? (
        /* SIMPLE GAME-THEMED STARTUP LOADING SCREEN (zero images, GPU-smooth CSS transitions) */
        <div
          dir="rtl"
          data-testid="splash-screen"
          style={{
            paddingTop: 'calc(var(--safe-top) + 16px)',
            paddingBottom: 'calc(var(--safe-bottom) + 16px)',
            paddingLeft: 'calc(var(--safe-left) + 16px)',
            paddingRight: 'calc(var(--safe-right) + 16px)',
          }}
          className="relative flex-1 w-full h-full flex flex-col items-center justify-center bg-[#14120F] text-[#FFF7E6] select-none overflow-hidden"
        >
          {/* Warm ambient Tehran dusk horizon glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 68% 58% at 50% 48%, rgba(232, 169, 56, 0.14) 0%, rgba(20, 18, 15, 0) 72%)',
            }}
          />

          {/* Minimal Centered Game-Themed Typography & Smooth Progress Bar */}
          <div className="relative z-10 w-full max-w-sm px-6 flex flex-col items-center gap-6">
            <div className="text-center space-y-2">
              <div className="inline-flex items-center gap-2 text-[11px] font-extrabold text-[#E5C98E]/90 tracking-wide">
                <span className="w-1.5 h-1.5 rotate-45 bg-[#E5A93B]" aria-hidden="true" />
                <span>{APP_STRINGS.loading.studioCredit}</span>
                <span className="w-1.5 h-1.5 rotate-45 bg-[#E5A93B]" aria-hidden="true" />
              </div>

              <h1
                style={{ textShadow: '0 4px 16px rgba(0,0,0,0.75)' }}
                className="font-display text-3xl sm:text-5xl font-black tracking-tight text-[#F5C563]"
              >
                {APP_STRINGS.brand.fullTitle}
              </h1>

              {/* Sleek stylized road stripe divider */}
              <div className="mx-auto w-28 h-[3px] rounded-full bg-[#2C251F] overflow-hidden relative">
                <div className="absolute inset-y-0 w-10 rounded-full bg-[#F5B841] jm-loading-sheen" />
              </div>
            </div>

            <div className="w-full space-y-2">
              <div className="w-full h-3 rounded-full bg-[#241F1B] border border-[#E5A93B]/45 p-[2px] overflow-hidden shadow-[0_0_18px_rgba(232,169,56,0.16)]">
                <div
                  className="h-full rounded-full jm-bar-loading transition-[width] duration-500 ease-out"
                  style={{ width: `${combinedSplashPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs font-bold text-[#EFE4CE]/90 px-1">
                <span>{APP_STRINGS.loading.subtitle}</span>
                <span className="font-black text-[#F5C563] tabular-nums">
                  {formatPersianNumber(combinedSplashPct)}٪
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : !sceneReady ? (
        <div
          dir="rtl"
          data-testid="scene-readiness-gate"
          className="flex-1 w-full h-full flex flex-col items-center justify-center gap-3.5 bg-[#14120F] text-[#FFF7E6] select-none px-4"
        >
          <div className="font-display text-2xl sm:text-3xl font-black tracking-tight">
            {APP_STRINGS.brand.firstWord}{' '}
            <span className="text-[#F5B841]">{APP_STRINGS.brand.secondWord}</span>
          </div>
          <div className="w-52 h-2.5 rounded-full bg-[#2B2521] border border-[#F5ECDA]/25 overflow-hidden p-[2px]">
            <div
              className="h-full rounded-full bg-[#E8A938] transition-[width] duration-100"
              style={{ width: `${Math.max(12, Math.round(loadProgress * 100))}%` }}
            />
          </div>
          <p className="text-xs font-semibold text-[#E6D9C2]/80">
            {APP_STRINGS.loading.subtitle}
          </p>
        </div>
      ) : screen === 'GARAGE' ? (
        <GarageMenu
          saveData={saveData}
          initialTab={garageInitialTab}
          onSelectStage={handleSelectStage}
          onUnlockStage={handleUnlockStage}
          onSelectBike={handleSelectBike}
          onBuyBike={handleBuyBike}
          onBuyUpgrade={handleBuyUpgrade}
          onStartRun={handleStartRun}
          onToggleSound={handleToggleSound}
        />
      ) : (
        <>
          <SimulationViewport
            stageId={saveData.selectedStage}
            bikeId={saveData.selectedBikeId}
            config={effectiveConfig}
            bestDistanceM={saveData.bestDistance[saveData.selectedStage] ?? 0}
            paused={isViewportPaused}
            soundMuted={saveData.soundMuted}
            resetSignal={resetSignal}
            onPauseRequest={handlePauseToggle}
            onQuickRestart={handleQuickRestart}
            onToggleSound={handleToggleSound}
            onOpenGarage={() => openGarage('garage')}
            onGameOver={handleGameOver}
          />

          {/* ORNATE PAUSE MODAL — matches Reference #4 (Zero backdrop-filter over Canvas2D) */}
          {screen === 'PAUSED' && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={APP_STRINGS.pause.title}
              data-testid="pause-modal"
              style={{
                paddingTop: 'calc(var(--safe-top) + 12px)',
                paddingBottom: 'calc(var(--safe-bottom) + 12px)',
                paddingLeft: 'calc(var(--safe-left) + 16px)',
                paddingRight: 'calc(var(--safe-right) + 16px)',
              }}
              className="absolute inset-0 z-30 bg-[#120f0d]/80 flex items-center justify-center"
            >
              <div
                dir="rtl"
                className="persian-modal-card relative w-full max-w-[330px] max-h-full overflow-y-auto eng-scroll rounded-2xl px-6 py-6 sm:px-7 sm:py-7 space-y-4"
              >
                <PersianCornerFiligree position="tl" />
                <PersianCornerFiligree position="tr" />
                <PersianCornerFiligree position="bl" />
                <PersianCornerFiligree position="br" />

                <h2 className="text-center text-2xl sm:text-3xl font-black text-[#F5C563] drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)] pt-1">
                  {APP_STRINGS.pause.title}
                </h2>

                <div className="flex flex-col gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      audioManager.playUiClick();
                      setScreen('PLAYING');
                    }}
                    className="w-full py-3 px-4 rounded-xl border jm-btn-green font-black text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>{APP_STRINGS.pause.resume}</span>
                    <Play className="w-4 h-4 fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={handleQuickRestart}
                    className="w-full py-2.5 px-4 rounded-xl border jm-btn-charcoal font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>{APP_STRINGS.pause.restart}</span>
                    <RotateCcw className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => openGarage('garage')}
                    className="w-full py-2.5 px-4 rounded-xl border jm-btn-gold font-black text-sm sm:text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>{APP_STRINGS.pause.backToGarage}</span>
                    <Home className="w-4 h-4" />
                  </button>
                </div>

                {/* Inline Sound Settings Panel with Waveform & Switch */}
                <div className="rounded-xl bg-[#1F1A17]/92 border border-[#F5ECDA]/16 px-3.5 py-3 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span className="flex-1 h-px bg-[#D6A24C]/30" />
                    <span className="text-xs font-extrabold text-[#EFE4CE]/90">
                      {APP_STRINGS.pause.soundSettings}
                    </span>
                    <span className="flex-1 h-px bg-[#D6A24C]/30" />
                  </div>

                  <div dir="ltr" className="flex items-center justify-between gap-2.5">
                    <span className="text-[#E6D9C2]/85 shrink-0" aria-hidden="true">
                      {saveData.soundMuted ? (
                        <VolumeX className="w-4 h-4 text-[#E6D9C2]/55" />
                      ) : (
                        <Volume2 className="w-4 h-4 text-[#F5C563]" />
                      )}
                    </span>

                    <div
                      aria-hidden="true"
                      className="flex-1 h-6 flex items-center justify-center gap-[3px]"
                    >
                      {SOUND_WAVE_BARS.map((heightPct, idx) => (
                        <span
                          key={idx}
                          style={{ height: `${Math.round((heightPct / 100) * 20)}px` }}
                          className={`w-[2.5px] rounded-full transition-colors ${
                            saveData.soundMuted
                              ? 'bg-[#6F6358]/55'
                              : idx >= 4 && idx <= 10
                                ? 'bg-[#F5C563] shadow-[0_0_6px_rgba(245,197,99,0.55)]'
                                : 'bg-[#B99E76]/70'
                          }`}
                        />
                      ))}
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={!saveData.soundMuted}
                      aria-label={
                        saveData.soundMuted
                          ? APP_STRINGS.hud.soundUnmute
                          : APP_STRINGS.hud.soundMute
                      }
                      onClick={handleToggleSound}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                        saveData.soundMuted
                          ? 'bg-[#2C2621] border-[#F5ECDA]/22'
                          : 'bg-[#564428] border-[#E5A93B]/65'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-full jm-pill-gold shadow transition-transform ${
                          saveData.soundMuted ? 'translate-x-1' : 'translate-x-5'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ORNATE GAME OVER / RUN SUMMARY MODAL — matches Reference #4 */}
          {screen === 'GAME_OVER' && lastResult && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={APP_STRINGS.gameOver.eyebrow}
              data-testid="gameover-modal"
              style={{
                paddingTop: 'calc(var(--safe-top) + 28px)',
                paddingBottom: 'calc(var(--safe-bottom) + 12px)',
                paddingLeft: 'calc(var(--safe-left) + 16px)',
                paddingRight: 'calc(var(--safe-right) + 16px)',
              }}
              className="absolute inset-0 z-30 bg-[#120f0d]/84 flex items-center justify-center"
            >
              <div
                dir="rtl"
                className="persian-modal-card relative w-full max-w-[390px] max-h-full rounded-2xl px-5 pb-5 pt-7 sm:px-6 sm:pb-6 sm:pt-8 space-y-4 overflow-visible"
              >
                <PersianCornerFiligree position="tl" />
                <PersianCornerFiligree position="tr" />
                <PersianCornerFiligree position="bl" />
                <PersianCornerFiligree position="br" />

                {/* Top Overlapping Ornate Persian Gold Plaque */}
                <div className="absolute -top-6 inset-x-0 flex justify-center pointer-events-none">
                  <div className="persian-gold-plaque rounded-xl px-7 py-2 flex items-center gap-2.5">
                    <span className="w-1.5 h-1.5 rotate-45 bg-[#F5C563]" aria-hidden="true" />
                    <h2 className="text-xl sm:text-2xl font-black text-[#F5C563] leading-none">
                      {APP_STRINGS.gameOver.eyebrow}
                    </h2>
                    <span className="w-1.5 h-1.5 rotate-45 bg-[#F5C563]" aria-hidden="true" />
                  </div>
                </div>

                {/* Crimson Crash / Fuel Reason Badge */}
                <div className="flex justify-center pt-1">
                  <div className="inline-flex items-center gap-2 rounded-xl bg-[#4D1B18]/88 border border-[#D4554C]/75 px-4 py-1.5 text-sm sm:text-base font-extrabold text-[#FFB5AE] shadow-[0_4px_12px_rgba(0,0,0,0.35)]">
                    <Bike className="w-4 h-4 text-[#F87171] shrink-0" />
                    <span>
                      {lastResult.reason === 'OUT_OF_FUEL'
                        ? APP_STRINGS.gameOver.outOfFuelTitle
                        : APP_STRINGS.gameOver.crashedTitle}
                    </span>
                  </div>
                </div>

                {/* 4-Row Persian Run Summary Table */}
                <div className="relative rounded-xl bg-[#25201C]/92 border border-[#F5ECDA]/16 divide-y divide-[#F5ECDA]/12 shadow-inner">
                  {/* Row 1: Distance */}
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#EFE4CE]">
                      <MapPin className="w-4 h-4 text-[#E5B85B] shrink-0" />
                      <span>{APP_STRINGS.gameOver.distanceLabel}:</span>
                    </div>
                    <span className="text-sm sm:text-base font-black text-[#F5C563] tabular-nums">
                      {formatPersianNumber(lastResult.distanceM)} {APP_STRINGS.roads.meterUnit}
                    </span>
                  </div>

                  {/* Row 2: Best Route Record (+ glowing gold ribbon on new record) */}
                  <div className="relative flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#EFE4CE]">
                      <Award className="w-4 h-4 text-[#E5B85B] shrink-0" />
                      <span>{APP_STRINGS.gameOver.bestRecordLabel}:</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm sm:text-base font-black text-[#F5C563] tabular-nums">
                        {formatPersianNumber(gameOverBestRecord)} {APP_STRINGS.roads.meterUnit}
                      </span>
                      {lastResult.isNewBest && (
                        <span className="inline-flex items-center rounded-md jm-pill-gold border border-[#FFF1C2]/70 px-2 py-0.5 text-[10px] sm:text-[11px] font-black shadow-[0_2px_10px_rgba(245,197,99,0.5)]">
                          {APP_STRINGS.gameOver.newRecordBadge}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Row 3: Coins Earned This Run */}
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#EFE4CE]">
                      <Coins className="w-4 h-4 text-[#F5C563] shrink-0" />
                      <span>{APP_STRINGS.gameOver.coinsEarnedLabel}:</span>
                    </div>
                    <span className="text-sm sm:text-base font-black text-[#F5C563] tabular-nums">
                      +{formatPersianNumber(lastResult.runCoins)}
                    </span>
                  </div>

                  {/* Row 4: Stunt Score */}
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#EFE4CE]">
                      <Sparkles className="w-4 h-4 text-[#F5C563] shrink-0" />
                      <span>{APP_STRINGS.gameOver.stuntScoreLabel}:</span>
                    </div>
                    <span className="text-sm sm:text-base font-black text-[#F5C563] tabular-nums">
                      {formatPersianNumber(gameOverStuntScore)}
                    </span>
                  </div>
                </div>

                {/* Primary & Secondary Action Buttons */}
                <div className="space-y-2 pt-0.5">
                  <div className="grid grid-cols-[40px_1fr_40px] items-center gap-2">
                    <button
                      type="button"
                      data-start="true"
                      data-testid="gameover-restart-btn"
                      onClick={handleQuickRestart}
                      className="col-start-2 h-10 px-4 rounded-xl border jm-btn-green font-black text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <span>{APP_STRINGS.gameOver.playAgain}</span>
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-[40px_1fr_40px] items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openGarage('garage')}
                      aria-label={APP_STRINGS.garage.titlePrefix}
                      className="w-10 h-10 rounded-xl bg-[#29231E] hover:bg-[#352E28] border border-[#F5ECDA]/22 text-[#EFE4CE] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Home className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => openGarage('garage')}
                      className="h-10 px-4 rounded-xl border jm-btn-gold font-black text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <span>{APP_STRINGS.gameOver.goToGarage}</span>
                      <Bike className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => openGarage('stage')}
                      aria-label={APP_STRINGS.roads.sectionTitle}
                      className="w-10 h-10 rounded-xl bg-[#29231E] hover:bg-[#352E28] border border-[#F5ECDA]/22 text-[#EFE4CE] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
