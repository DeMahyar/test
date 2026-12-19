import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Award,
  Coins,
  Home,
  MapPin,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  getSharedAssetManager,
  type PlayableBikeId,
  type SceneId,
} from "../assets/assetManager";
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
} from "../physics/stages";
import type { PhysicsConfig } from "../physics/types";
import { formatPersianNumber } from "../utils/persian";
import { APP_STRINGS } from "../i18n/strings";
import { getSharedAudioManager } from "../audio/audioManager";
import { getSharedDialogueManager } from "../game/dialogueSystem";
import { GarageMenu, type GarageViewTab } from "./GarageMenu";
import {
  SimulationViewport,
  type RunResultSummary,
} from "./SimulationViewport";

type GameScreenState = "PLAYING" | "GARAGE" | "PAUSED" | "GAME_OVER";

const SPLASH_DURATION_MS = 240;
import { loadPanorama } from "./motoRenderer";

function checkIsAutostart(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return params.get("autostart") === "1";
}

function getInitialScreen(): GameScreenState {
  return checkIsAutostart() ? "PLAYING" : "GARAGE";
}

export function PlayableGameView() {
  const assetManager = useMemo(() => getSharedAssetManager(), []);
  const audioManager = useMemo(() => getSharedAudioManager(), []);
  const dialogueManager = useMemo(() => getSharedDialogueManager(), []);
  const isAutostart = useMemo(() => checkIsAutostart(), []);

  const [saveData, setSaveData] = useState<SaveGameData>(() => loadSaveData());
  const [screen, setScreen] = useState<GameScreenState>(getInitialScreen);
  const [garageInitialTab, setGarageInitialTab] =
    useState<GarageViewTab>("garage");
  const [resetSignal, setResetSignal] = useState(0);
  const [lastResult, setLastResult] = useState<RunResultSummary | null>(null);

  const [showSplash, setShowSplash] = useState<boolean>(() => !isAutostart);
  const [splashVisualProgress, setSplashVisualProgress] = useState<number>(
    () => (isAutostart ? 1 : 0.14),
  );
  const [splashMinElapsed, setSplashMinElapsed] = useState<boolean>(
    () => isAutostart,
  );

  const activeScene: SceneId = screen === "GARAGE" ? "garage" : "gameplay";
  const [sceneReady, setSceneReady] = useState<boolean>(() =>
    assetManager.isSceneReady(activeScene),
  );
  const [loadProgress, setLoadProgress] = useState<number>(
    () =>
      assetManager.getGroupStatus(
        activeScene === "garage" ? "garageCritical" : "gameplayCritical",
      ).progress,
  );

  useEffect(() => {
    loadPanorama(saveData.selectedStage);
  }, [saveData.selectedStage]);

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
    if (showSplash || !sceneReady || screen === "GARAGE") {
      audioManager.setMusicScene("menu");
    } else if (screen === "PLAYING") {
      audioManager.setMusicScene("gameplay");
    } else if (screen === "PAUSED") {
      audioManager.setMusicScene("paused");
    } else {
      audioManager.setMusicScene("gameover");
    }
  }, [audioManager, screen, showSplash, sceneReady]);

  // Mirror state machine to document.body.dataset.state for predictable accessibility & testing
  useEffect(() => {
    const stateLabel = showSplash
      ? "splash"
      : screen === "GARAGE"
        ? "title"
        : screen === "PLAYING"
          ? "playing"
          : screen === "PAUSED"
            ? "paused"
            : "gameover";
    document.body.dataset.state = stateLabel;
  }, [screen, showSplash]);

  // Scene Readiness Gate: guarantees all critical assets for the active scene are
  // fetched, decoded, and GPU-bitmap-ready BEFORE the scene renders visibly.
  useEffect(() => {
    let cancelled = false;
    const targetGroup =
      activeScene === "garage" ? "garageCritical" : "gameplayCritical";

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
        if (activeScene === "gameplay") {
          assetManager.preloadGroupInBackground("gameplaySecondary", 100);
          assetManager.preloadGroupInBackground("garageCritical", 450);
        } else {
          assetManager.preloadGroupInBackground("gameplayCritical", 120);
          assetManager.preloadGroupInBackground("gameplaySecondary", 400);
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
        saveData.selectedBikeId,
      ),
    [activeBikeUpgrades, saveData.selectedStage, saveData.selectedBikeId],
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
        const active = dialogueManager.trigger("upgrade");
        if (active) {
          audioManager.playJamshidVoice(active.line);
        }
      }
      return didUnlock;
    },
    [audioManager, dialogueManager],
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
        const active = dialogueManager.trigger("upgrade");
        if (active) {
          audioManager.playJamshidVoice(active.line);
        }
      }
      return didBuy;
    },
    [audioManager, dialogueManager],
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
        const active = dialogueManager.trigger("upgrade");
        if (active) {
          audioManager.playJamshidVoice(active.line);
        }
      }
    },
    [audioManager, dialogueManager],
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
    setScreen("PLAYING");
    setResetSignal((n) => n + 1);
  }, []);

  const handleQuickRestart = useCallback(() => {
    audioManager.playUiClick();
    setLastResult(null);
    setScreen("PLAYING");
    setResetSignal((n) => n + 1);
  }, [audioManager]);

  const handlePauseToggle = useCallback(() => {
    setScreen((prev) => {
      if (prev === "PLAYING") return "PAUSED";
      if (prev === "PAUSED") return "PLAYING";
      return prev;
    });
  }, []);

  const handleGameOver = useCallback(
    (summary: RunResultSummary) => {
      setLastResult(summary);
      setScreen("GAME_OVER");

      if (summary.isNewBest) {
        audioManager.playRecordAchieved();
        const active = dialogueManager.trigger("record");
        if (active) audioManager.playJamshidVoice(active.line);
      } else {
        audioManager.playGameOver();
        const active = dialogueManager.trigger("game_over");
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
    [audioManager, dialogueManager],
  );

  const openGarage = useCallback(
    (tab: GarageViewTab = "garage") => {
      audioManager.playMenuTransition();
      setGarageInitialTab(tab);
      setScreen("GARAGE");
    },
    [audioManager],
  );

  // Auto-pause active run when Android app goes to background
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        setScreen((prev) => (prev === "PLAYING" ? "PAUSED" : prev));
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  // Android hardware Back button bridge invoked by MainActivity
  useEffect(() => {
    const win = window as unknown as { __onJamshidBackPress?: () => boolean };
    win.__onJamshidBackPress = () => {
      if (screen === "PLAYING") {
        setScreen("PAUSED");
        return true;
      }
      if (screen === "PAUSED" || screen === "GAME_OVER") {
        openGarage("garage");
        return true;
      }
      return false;
    };
    return () => {
      delete win.__onJamshidBackPress;
    };
  }, [screen, openGarage]);

  const isViewportPaused = screen !== "PLAYING" || !sceneReady || showSplash;
  const combinedSplashPct = Math.min(
    100,
    Math.max(
      12,
      Math.round(
        Math.min(splashVisualProgress, Math.max(0.25, loadProgress)) * 100,
      ),
    ),
  );

  const gameOverStuntScore = lastResult
    ? lastResult.stuntBonusCoins * 5 +
      lastResult.flipsCount * 100 +
      lastResult.wheeliesCount * 25
    : 0;
  const gameOverBestRecord = lastResult
    ? Math.max(lastResult.previousBestM, lastResult.distanceM)
    : 0;

  return (
    <div
      dir="ltr"
      data-testid="playable-game-root"
      data-game-screen={showSplash ? "SPLASH" : screen}
      data-scene-ready={String(sceneReady)}
      data-selected-bike={saveData.selectedBikeId}
      className="relative flex-none flex flex-col w-full h-full overflow-hidden bg-[#14120F]"
    >
      {showSplash || !sceneReady ? (
        <div
          dir="rtl"
          className="loadScreen"
          data-testid={showSplash ? "splash-screen" : "scene-readiness-gate"}
        >
          <h1 className="mark">
            <span>جمشید</span> <b>موتوری</b>
          </h1>
          <div>
            <i style={{ width: `${combinedSplashPct}%` }} />
          </div>
          {APP_STRINGS.loading.subtitle}
        </div>
      ) : screen === "GARAGE" ? (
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
            onOpenGarage={() => openGarage("garage")}
            onGameOver={handleGameOver}
          />

          {(screen === "PAUSED" || (screen === "GAME_OVER" && lastResult)) && (
            <div
              className="raceOverlay"
              role="dialog"
              aria-modal="true"
              dir="rtl"
              data-testid={
                screen === "PAUSED" ? "pause-modal" : "gameover-modal"
              }
            >
              <section>
                <small>{STAGES[saveData.selectedStage].name}</small>
                <h2>
                  {screen === "PAUSED"
                    ? APP_STRINGS.pause.title
                    : lastResult?.reason === "OUT_OF_FUEL"
                      ? APP_STRINGS.gameOver.outOfFuelTitle
                      : APP_STRINGS.gameOver.crashedTitle}
                </h2>
                {screen === "PAUSED" ? (
                  <>
                    <button className="primary" onClick={handlePauseToggle}>
                      <Play />
                      {APP_STRINGS.pause.resume}
                    </button>
                    <button onClick={handleQuickRestart}>
                      <RotateCcw />
                      {APP_STRINGS.pause.restart}
                    </button>
                    <button onClick={handleToggleSound}>
                      {saveData.soundMuted ? <VolumeX /> : <Volume2 />}صدای
                      بازی: {saveData.soundMuted ? "خاموش" : "روشن"}
                    </button>
                  </>
                ) : (
                  lastResult && (
                    <>
                      <div className="report">
                        <span>
                          <MapPin />
                          مسافت
                          <b>{formatPersianNumber(lastResult.distanceM)} متر</b>
                        </span>
                        <span>
                          <Award />
                          {lastResult.isNewBest ? "رکورد جدید" : "رکورد"}
                          <b>{formatPersianNumber(gameOverBestRecord)} متر</b>
                        </span>
                        <span>
                          <Coins />
                          سکه<b>{formatPersianNumber(lastResult.runCoins)}</b>
                        </span>
                        <span>
                          <Sparkles />
                          امتیاز حرکات
                          <b>{formatPersianNumber(gameOverStuntScore)}</b>
                        </span>
                      </div>
                      <button
                        data-testid="gameover-restart-btn"
                        className="primary"
                        onClick={handleQuickRestart}
                      >
                        <RotateCcw />
                        {APP_STRINGS.gameOver.playAgain}
                      </button>
                    </>
                  )
                )}
                <div className="raceLinks">
                  <button onClick={() => openGarage("garage")}>
                    <Home />
                    گاراژ
                  </button>
                  <button onClick={() => openGarage("stage")}>
                    <MapPin />
                    تغییر مسیر
                  </button>
                </div>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
