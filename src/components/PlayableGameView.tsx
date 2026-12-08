import { useCallback, useEffect, useMemo, useState } from 'react';
import { Play, RotateCcw, Home, Trophy } from 'lucide-react';
import {
  getSharedAssetManager,
  type SceneId,
} from '../assets/assetManager';
import {
  buildArcadePhysicsConfig,
  getUpgradeCost,
  loadSaveData,
  MAX_UPGRADE_LEVEL,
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
import { GarageMenu } from './GarageMenu';
import { SimulationViewport, type RunResultSummary } from './SimulationViewport';

type GameScreenState = 'PLAYING' | 'GARAGE' | 'PAUSED' | 'GAME_OVER';

function getInitialScreen(): GameScreenState {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      return 'PLAYING';
    }
  }
  return 'GARAGE';
}

export function PlayableGameView() {
  const assetManager = useMemo(() => getSharedAssetManager(), []);
  const audioManager = useMemo(() => getSharedAudioManager(), []);
  const dialogueManager = useMemo(() => getSharedDialogueManager(), []);

  const [saveData, setSaveData] = useState<SaveGameData>(() => loadSaveData());
  const [screen, setScreen] = useState<GameScreenState>(getInitialScreen);
  const [garageInitialTab, setGarageInitialTab] = useState<'stage' | 'tune'>('stage');
  const [resetSignal, setResetSignal] = useState(0);
  const [lastResult, setLastResult] = useState<RunResultSummary | null>(null);

  const activeScene: SceneId = screen === 'GARAGE' ? 'garage' : 'gameplay';
  const [sceneReady, setSceneReady] = useState<boolean>(() =>
    assetManager.isSceneReady(activeScene)
  );
  const [loadProgress, setLoadProgress] = useState<number>(() =>
    assetManager.getGroupStatus(activeScene === 'garage' ? 'garageCritical' : 'gameplayCritical')
      .progress
  );

  // Sync Global Mute with singleton GameAudioManager
  useEffect(() => {
    audioManager.setMuted(saveData.soundMuted);
  }, [audioManager, saveData.soundMuted]);

  // Mirror state machine to document.body.dataset.state for predictable accessibility & testing
  useEffect(() => {
    const stateLabel =
      screen === 'GARAGE'
        ? 'title'
        : screen === 'PLAYING'
          ? 'playing'
          : screen === 'PAUSED'
            ? 'paused'
            : 'gameover';
    document.body.dataset.state = stateLabel;
  }, [screen]);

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

  const effectiveConfig = useMemo<PhysicsConfig>(
    () => buildArcadePhysicsConfig(saveData.upgrades, saveData.selectedStage),
    [saveData.upgrades, saveData.selectedStage]
  );

  const handleSelectStage = useCallback((stageId: PlayableStageId) => {
    setSaveData((prev) => ({ ...prev, selectedStage: stageId }));
  }, []);

  const handleBuyUpgrade = useCallback(
    (key: UpgradeKey) => {
      let upgraded = false;
      setSaveData((prev) => {
        const current = prev.upgrades[key];
        if (current >= MAX_UPGRADE_LEVEL) return prev;
        const cost = getUpgradeCost(current);
        if (prev.coins < cost) return prev;
        upgraded = true;
        return {
          ...prev,
          coins: prev.coins - cost,
          upgrades: {
            ...prev.upgrades,
            [key]: current + 1,
          },
        };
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
        // Single-count accounting: summary.runCoins already includes road coins + wheelie/stunt bonuses!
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
    (tab: 'stage' | 'tune' = 'stage') => {
      audioManager.playMenuTransition();
      setGarageInitialTab(tab);
      setScreen('GARAGE');
    },
    [audioManager]
  );

  // Auto-pause active run when Android app goes to background (home button, call, screen lock)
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
        openGarage('stage');
        return true;
      }
      return false;
    };
    return () => {
      delete win.__onJamshidBackPress;
    };
  }, [screen, openGarage]);

  const isViewportPaused = screen !== 'PLAYING' || !sceneReady;
  const stageMeta = STAGES[saveData.selectedStage] ?? STAGES.countryside;

  return (
    <div
      dir="ltr"
      data-testid="playable-game-root"
      data-game-screen={screen}
      data-scene-ready={String(sceneReady)}
      className="relative flex-none flex flex-col w-full h-full overflow-hidden bg-[#120f0d]"
    >
      {!sceneReady ? (
        <div
          dir="rtl"
          data-testid="scene-readiness-gate"
          className="flex-1 w-full h-full flex flex-col items-center justify-center gap-3.5 bg-[#120f0d] text-[#FFF7E6] select-none px-4"
        >
          <div className="text-2xl sm:text-3xl font-black tracking-tight">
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
          onBuyUpgrade={handleBuyUpgrade}
          onStartRun={handleStartRun}
          onToggleSound={handleToggleSound}
        />
      ) : (
        <>
          <SimulationViewport
            stageId={saveData.selectedStage}
            config={effectiveConfig}
            bestDistanceM={saveData.bestDistance[saveData.selectedStage] ?? 0}
            paused={isViewportPaused}
            soundMuted={saveData.soundMuted}
            resetSignal={resetSignal}
            onPauseRequest={handlePauseToggle}
            onQuickRestart={handleQuickRestart}
            onToggleSound={handleToggleSound}
            onOpenGarage={() => openGarage('stage')}
            onGameOver={handleGameOver}
          />

          {/* PAUSE MODAL (No backdrop-filter over active Canvas2D) */}
          {screen === 'PAUSED' && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={APP_STRINGS.pause.title}
              style={{
                paddingTop: 'calc(var(--safe-top) + 12px)',
                paddingBottom: 'calc(var(--safe-bottom) + 12px)',
                paddingLeft: 'calc(var(--safe-left) + 16px)',
                paddingRight: 'calc(var(--safe-right) + 16px)',
              }}
              className="absolute inset-0 z-30 bg-[#120f0d]/82 flex items-center justify-center"
            >
              <div
                dir="rtl"
                className="tehran-frosted-card w-full max-w-sm max-h-full overflow-y-auto eng-scroll rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl"
              >
                <div className="text-center space-y-1.5">
                  <div className="text-xs font-extrabold text-[#F5B841]">
                    {APP_STRINGS.brand.fullTitle}
                  </div>
                  <h2 className="text-3xl font-black text-[#FFF7E6]">
                    {APP_STRINGS.pause.title}
                  </h2>
                  <p className="text-xs text-[#E6D9C2]/85 leading-relaxed">
                    {stageMeta.name} • {APP_STRINGS.pause.subtitleSuffix}
                  </p>
                </div>

                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      audioManager.playUiClick();
                      setScreen('PLAYING');
                    }}
                    className="w-full py-3 px-4 rounded-xl bg-[#E8A938] hover:bg-[#F3BA4E] text-[#1C1815] font-extrabold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    <span>{APP_STRINGS.pause.resume}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleQuickRestart}
                    className="w-full py-3 px-4 rounded-xl bg-[#2B2521] hover:bg-[#3A322C] border border-[#F5ECDA]/25 text-[#F6EFE2] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{APP_STRINGS.pause.restart}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openGarage('stage')}
                    className="w-full py-3 px-4 rounded-xl bg-[#2B2521] hover:bg-[#3A322C] border border-[#F5ECDA]/25 text-[#F6EFE2] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Home className="w-4 h-4" />
                    <span>{APP_STRINGS.pause.backToGarage}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* GAME OVER / RUN SUMMARY MODAL */}
          {screen === 'GAME_OVER' && lastResult && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={APP_STRINGS.gameOver.eyebrow}
              style={{
                paddingTop: 'calc(var(--safe-top) + 12px)',
                paddingBottom: 'calc(var(--safe-bottom) + 12px)',
                paddingLeft: 'calc(var(--safe-left) + 16px)',
                paddingRight: 'calc(var(--safe-right) + 16px)',
              }}
              className="absolute inset-0 z-30 bg-[#120f0d]/86 flex items-center justify-center"
            >
              <div
                dir="rtl"
                className="tehran-frosted-card w-full max-w-md max-h-full overflow-y-auto eng-scroll rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl"
              >
                <div className="text-center space-y-1.5">
                  <div className="text-xs font-extrabold text-[#F5B841]">
                    {APP_STRINGS.brand.fullTitle} · {APP_STRINGS.gameOver.eyebrow}
                  </div>
                  <h2 className="text-3xl font-black text-[#FFF7E6]">
                    {lastResult.reason === 'OUT_OF_FUEL'
                      ? APP_STRINGS.gameOver.outOfFuelTitle
                      : APP_STRINGS.gameOver.crashedTitle}
                  </h2>
                  {lastResult.isNewBest && (
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 px-3 py-1 text-xs font-bold text-emerald-300 mt-1">
                      <Trophy className="w-3.5 h-3.5" />
                      <span>
                        {APP_STRINGS.gameOver.newRecordPrefix}{' '}
                        {(STAGES[lastResult.stageId] ?? STAGES.countryside).name}!
                      </span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-3 border-y border-[#F5ECDA]/20 py-4 text-center">
                  <div>
                    <div className="text-[11px] text-[#E6D9C2]/75">
                      {APP_STRINGS.gameOver.distanceLabel}
                    </div>
                    <div className="text-base font-extrabold text-[#FFF7E6] mt-1 tabular-nums">
                      {formatPersianNumber(lastResult.distanceM)} {APP_STRINGS.roads.meterUnit}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#E6D9C2]/75">
                      {APP_STRINGS.gameOver.coinsEarnedLabel}
                    </div>
                    <div className="text-base font-extrabold text-[#F5B841] mt-1 tabular-nums">
                      +{formatPersianNumber(lastResult.runCoins)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#E6D9C2]/75">
                      {APP_STRINGS.gameOver.wheeliesLabel}
                    </div>
                    <div className="text-base font-extrabold text-sky-300 mt-1 tabular-nums">
                      {formatPersianNumber(lastResult.wheeliesCount)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    data-start="true"
                    onClick={handleQuickRestart}
                    className="py-3 px-4 rounded-xl bg-[#E8A938] hover:bg-[#F3BA4E] text-[#1C1815] font-extrabold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{APP_STRINGS.gameOver.playAgain}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openGarage('tune')}
                    className="py-3 px-4 rounded-xl bg-[#2B2521] hover:bg-[#3A322C] border border-[#F5ECDA]/25 text-[#F6EFE2] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Home className="w-4 h-4" />
                    <span>{APP_STRINGS.gameOver.goToGarage}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
