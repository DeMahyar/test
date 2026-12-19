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

  const [saveData, setSaveData] = useState<SaveGameData>(() => loadSaveData());
  const [screen, setScreen] = useState<GameScreenState>(getInitialScreen);
  const [garageInitialTab, setGarageInitialTab] =
    useState<GarageViewTab>("garage");
  const [resetSignal, setResetSignal] = useState(0);
  const [lastResult, setLastResult] = useState<RunResultSummary | null>(null);

  const activeScene: SceneId = screen === "GARAGE" ? "garage" : "gameplay";
  const [sceneReady, setSceneReady] = useState<boolean>(
    () => activeScene === "garage" || assetManager.isSceneReady(activeScene),
  );
  const [loadProgress, setLoadProgress] = useState<number>(
    () =>
      assetManager.getGroupStatus(
        activeScene === "garage" ? "garageCritical" : "gameplayCritical",
      ).progress,
  );

  useEffect(() => {
    const t = setTimeout(() => loadPanorama(saveData.selectedStage), 350);
    return () => clearTimeout(t);
  }, [saveData.selectedStage]);

  // Sync Global Mute & Music Scene with singleton GameAudioManager
  useEffect(() => {
    audioManager.setMuted(saveData.soundMuted);
  }, [audioManager, saveData.soundMuted]);

  useEffect(() => {
    if (!sceneReady || screen === "GARAGE") {
      audioManager.setMusicScene("menu");
    } else if (screen === "PLAYING") {
      audioManager.setMusicScene("gameplay");
    } else if (screen === "PAUSED") {
      audioManager.setMusicScene("paused");
    } else {
      audioManager.setMusicScene("gameover");
    }
  }, [audioManager, screen, sceneReady]);

  // Mirror state machine to document.body.dataset.state for predictable accessibility & testing
  useEffect(() => {
    const stateLabel =
      screen === "GARAGE"
        ? "title"
        : screen === "PLAYING"
          ? "playing"
          : screen === "PAUSED"
            ? "paused"
            : "gameover";
    document.body.dataset.state = stateLabel;
  }, [screen]);

  // Scene Readiness Gate: guarantees all critical assets for the active scene are
  // fetched, decoded, and GPU-bitmap-ready BEFORE the scene renders visibly.
  useEffect(() => {
    if (activeScene === "garage") {
      setSceneReady(true);
      assetManager.preloadGroupInBackground("gameplayCritical", 450);
      return;
    }
    let cancelled = false;
    const targetGroup = "gameplayCritical";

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
        assetManager.preloadGroupInBackground("gameplaySecondary", 100);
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

  const [race,setRace]=useState(false);
  const handleStartRun = useCallback((competitive:boolean) => {
    setRace(competitive);
    setSceneReady(assetManager.isSceneReady("gameplay"));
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
      setSceneReady(true);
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
      if (screen === "GARAGE" && document.querySelector(".pit .page")) {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        return true;
      }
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

  const isViewportPaused = screen !== "PLAYING" || !sceneReady;
  const combinedSplashPct = Math.min(
    100,
    Math.max(12, Math.round(Math.max(0.08, loadProgress) * 100)),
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
      data-game-screen={screen}
      data-scene-ready={String(sceneReady)}
      data-selected-bike={saveData.selectedBikeId}
      className="relative flex-none flex flex-col w-full h-full overflow-hidden bg-[#14120F]"
    >
      {!sceneReady ? (
        <div
          dir="rtl"
          className="loadScreen"
          data-testid={"scene-readiness-gate"}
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
          onRedeem={() =>
            setSaveData((prev) =>
              prev.referralUsed
                ? prev
                : { ...prev, referralUsed: true, coins: prev.coins + 1000000 },
            )
          }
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
          <SimulationViewport race={race}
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
                    : lastResult?.racePlace ? `رتبهٔ ${formatPersianNumber(lastResult.racePlace)} از ۴` : lastResult?.reason === "OUT_OF_FUEL"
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
