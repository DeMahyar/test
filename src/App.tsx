import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Play,
  RotateCcw,
  Home,
  Volume2,
  VolumeX,
  Wrench,
  Trophy,
  Flame,
} from 'lucide-react';
import { DevInspectorModal } from './components/DevInspectorModal';
import { GarageMenu } from './components/GarageMenu';
import {
  SimulationViewport,
  type RunResultSummary,
} from './components/SimulationViewport';
import { MotoSoundEngine } from './physics/soundEngine';
import {
  buildArcadePhysicsConfig,
  getUpgradeCost,
  loadSaveData,
  MAX_UPGRADE_LEVEL,
  saveGameData,
  STAGES,
  type SaveGameData,
  type StageId,
  type UpgradeKey,
} from './physics/stages';
import {
  PHYSICS_PRESETS,
  type JointId,
  type OverlayOptions,
  type PhysicsConfig,
  type PresetId,
  type TrackId,
} from './physics/types';

type GameScreenState = 'title' | 'playing' | 'paused' | 'gameover';

function shouldAutostartFromUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

export default function App() {
  const [saveData, setSaveData] = useState<SaveGameData>(() => loadSaveData());
  const [gameState, setGameState] = useState<GameScreenState>(() =>
    shouldAutostartFromUrl() ? 'playing' : 'title'
  );
  const [garageInitialTab, setGarageInitialTab] = useState<'stage' | 'tune'>('stage');
  const [resetSignal, setResetSignal] = useState(0);
  const [lastResult, setLastResult] = useState<RunResultSummary | null>(null);

  // Hidden Dev / Physics Inspector state (accessible only via Pause wrench icon or F9)
  const [devOpen, setDevOpen] = useState(false);
  const [devOverrideConfig, setDevOverrideConfig] = useState<Partial<PhysicsConfig> | null>(null);
  const [devPreset, setDevPreset] = useState<PresetId | null>('motocross');
  const [devTrackId, setDevTrackId] = useState<TrackId>('proving');
  const [highlightedJoint, setHighlightedJoint] = useState<JointId | null>(null);
  const [overlays, setOverlays] = useState<OverlayOptions>({
    showJoints: false,
    showForces: false,
    showCom: false,
    showIk: false,
    slowMotion: false,
  });

  // Expose live game phase on <body data-state="..."> for testability
  useEffect(() => {
    document.body.dataset.state = gameState;
  }, [gameState]);

  // Persist save data to localStorage
  useEffect(() => {
    saveGameData(saveData);
  }, [saveData]);

  // Global F9 shortcut to toggle Dev Inspector from any screen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'F9') {
        e.preventDefault();
        setDevOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const effectiveConfig = useMemo(
    () =>
      buildArcadePhysicsConfig(
        saveData.upgrades,
        saveData.selectedStage,
        devOverrideConfig ?? undefined
      ),
    [saveData.upgrades, saveData.selectedStage, devOverrideConfig]
  );

  const handleSelectStage = useCallback((stageId: StageId) => {
    setSaveData((prev) => ({ ...prev, selectedStage: stageId }));
  }, []);

  const handleBuyUpgrade = useCallback((key: UpgradeKey) => {
    setSaveData((prev) => {
      const currentLvl = prev.upgrades[key];
      if (currentLvl >= MAX_UPGRADE_LEVEL) return prev;
      const cost = getUpgradeCost(currentLvl);
      if (prev.coins < cost) return prev;

      // Play crisp upgrade chime via lightweight one-shot sound instance
      if (!prev.soundMuted) {
        const sfx = new MotoSoundEngine();
        sfx.playUpgrade();
        window.setTimeout(() => sfx.dispose(), 450);
      }

      return {
        ...prev,
        coins: prev.coins - cost,
        upgrades: {
          ...prev.upgrades,
          [key]: currentLvl + 1,
        },
      };
    });
  }, []);

  const handleToggleSound = useCallback(() => {
    setSaveData((prev) => ({ ...prev, soundMuted: !prev.soundMuted }));
  }, []);

  const handleStartRun = useCallback(() => {
    setLastResult(null);
    setDevOpen(false);
    setGameState('playing');
    setResetSignal((n) => n + 1);
  }, []);

  const handleQuickRestart = useCallback(() => {
    setLastResult(null);
    setGameState('playing');
    setResetSignal((n) => n + 1);
  }, []);

  const handlePauseToggle = useCallback(() => {
    setGameState((prev) => {
      if (prev === 'playing') return 'paused';
      if (prev === 'paused') return 'playing';
      return prev;
    });
  }, []);

  const handleReturnGarage = useCallback((tab: 'stage' | 'tune' = 'stage') => {
    setDevOpen(false);
    setGarageInitialTab(tab);
    setGameState('title');
  }, []);

  const handleGameOver = useCallback((summary: RunResultSummary) => {
    setLastResult(summary);
    setGameState('gameover');
    const totalEarned = summary.runCoins + summary.stuntBonusCoins;
    setSaveData((prev) => ({
      ...prev,
      coins: prev.coins + totalEarned,
      bestDistance: {
        ...prev.bestDistance,
        [summary.stageId]: Math.max(
          prev.bestDistance[summary.stageId] ?? 0,
          summary.distanceM
        ),
      },
    }));
  }, []);

  const handleDevChangeConfig = useCallback((next: PhysicsConfig) => {
    setDevPreset(null);
    setDevOverrideConfig(next);
  }, []);

  const handleDevSelectPreset = useCallback((presetId: PresetId) => {
    setDevPreset(presetId);
    setDevOverrideConfig({ ...PHYSICS_PRESETS[presetId].config });
  }, []);

  const handleDevSelectTrack = useCallback((trackId: TrackId) => {
    setDevTrackId(trackId);
    const mappedStage: StageId =
      trackId === 'tabletop'
        ? 'moon'
        : trackId === 'whoops' || trackId === 'hillclimb'
          ? 'desert'
          : 'countryside';
    setSaveData((prev) => ({ ...prev, selectedStage: mappedStage }));
  }, []);

  const handleToggleOverlay = useCallback((key: keyof OverlayOptions) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const currentStage = STAGES[saveData.selectedStage];
  const currentBest = saveData.bestDistance[saveData.selectedStage] ?? 0;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0F1724]">
      {gameState === 'title' ? (
        <GarageMenu
          saveData={saveData}
          initialTab={garageInitialTab}
          onSelectStage={handleSelectStage}
          onBuyUpgrade={handleBuyUpgrade}
          onStartRun={handleStartRun}
          onToggleSound={handleToggleSound}
        />
      ) : (
        <SimulationViewport
          stageId={saveData.selectedStage}
          config={effectiveConfig}
          bestDistanceM={currentBest}
          paused={gameState === 'paused' || gameState === 'gameover'}
          soundMuted={saveData.soundMuted}
          overlays={overlays}
          highlightedJoint={highlightedJoint}
          resetSignal={resetSignal}
          onPauseRequest={handlePauseToggle}
          onQuickRestart={handleQuickRestart}
          onToggleDevInspector={() => setDevOpen((prev) => !prev)}
          onGameOver={handleGameOver}
        />
      )}

      {/* PAUSE OVERLAY MODAL */}
      {gameState === 'paused' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Game Paused"
          className="fixed inset-0 z-30 bg-[#070B13]/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-xl bg-[#1C2A3E] border-[4px] border-[#11161E] shadow-[0_10px_0_#070B13,0_20px_40px_rgba(0,0,0,0.65)] overflow-hidden">
            <div className="px-6 py-4 bg-[#142030] border-b-[3px] border-[#11161E] flex items-center justify-between">
              <h2 className="arcade-stroke text-3xl font-black uppercase tracking-wider text-white">
                PAUSED
              </h2>
              <span className="text-xs font-bold uppercase tracking-widest text-sky-300">
                {currentStage.name}
              </span>
            </div>

            <div className="p-5 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => setGameState('playing')}
                className="h-12 rounded-lg bg-gradient-to-b from-[#5CC42C] to-[#2E7312] hover:from-[#6BD837] hover:to-[#378A16] border-[3px] border-[#11161E] shadow-[0_4px_0_#0A0F18] active:translate-y-0.5 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-5 h-5 fill-white text-white" />
                <span className="arcade-stroke-sm text-2xl font-black uppercase tracking-wider text-white">
                  RESUME
                </span>
              </button>

              <button
                type="button"
                onClick={handleQuickRestart}
                className="h-11 rounded-lg bg-[#344862] hover:bg-[#415978] border-[3px] border-[#11161E] shadow-[0_4px_0_#0A0F18] active:translate-y-0.5 flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 text-white" />
                <span className="arcade-stroke-sm text-xl font-extrabold uppercase tracking-wider text-white">
                  RESTART
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleReturnGarage('tune')}
                className="h-11 rounded-lg bg-[#344862] hover:bg-[#415978] border-[3px] border-[#11161E] shadow-[0_4px_0_#0A0F18] active:translate-y-0.5 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Home className="w-4 h-4 text-[#FACC15]" />
                <span className="arcade-stroke-sm text-xl font-extrabold uppercase tracking-wider text-white">
                  GARAGE / TUNE
                </span>
              </button>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleToggleSound}
                  className="h-10 rounded-lg bg-[#25354A] hover:bg-[#314560] border-2 border-[#11161E] flex items-center justify-center gap-2 text-sm font-bold text-slate-100 cursor-pointer"
                >
                  {saveData.soundMuted ? (
                    <>
                      <VolumeX className="w-4 h-4 text-slate-400" />
                      Sound Off
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4 text-[#FACC15]" />
                      Sound On
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setDevOpen((prev) => !prev)}
                  aria-label="Open Dev Physics Inspector"
                  className="h-10 rounded-lg bg-[#25354A] hover:bg-[#314560] border-2 border-[#11161E] flex items-center justify-center gap-1.5 text-xs font-bold text-sky-300 cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  Inspector [F9]
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GAME OVER SUMMARY CARD */}
      {gameState === 'gameover' && lastResult && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Run Summary"
          className="fixed inset-0 z-30 bg-[#070B13]/80 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-xl bg-[#1C2A3E] border-[4px] border-[#11161E] shadow-[0_12px_0_#070B13,0_24px_48px_rgba(0,0,0,0.7)] overflow-hidden">
            {/* Header Banner */}
            <div
              className={`px-6 py-4 border-b-[3px] border-[#11161E] text-center ${
                lastResult.reason === 'OUT_OF_FUEL' ? 'bg-[#78350F]' : 'bg-[#7F1D1D]'
              }`}
            >
              <h2 className="arcade-stroke text-4xl sm:text-5xl font-black uppercase tracking-wider text-white leading-none">
                {lastResult.reason === 'OUT_OF_FUEL' ? 'OUT OF FUEL' : 'DRIVER DOWN'}
              </h2>
              {lastResult.isNewBest && (
                <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-0.5 rounded bg-[#FACC15] border-2 border-[#11161E] text-[#11161E] font-display font-black text-base uppercase tracking-wider">
                  <Trophy className="w-4 h-4" />
                  NEW RECORD!
                </div>
              )}
            </div>

            {/* Metrics Breakdown */}
            <div className="p-5 flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg bg-[#131E2D] border-2 border-[#11161E] p-3 text-center">
                  <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                    Distance
                  </div>
                  <div className="arcade-stroke text-3xl font-black text-white tabular-nums">
                    {lastResult.distanceM}m
                  </div>
                  <div className="text-xs text-sky-300 font-semibold tabular-nums">
                    Best: {Math.max(lastResult.previousBestM, lastResult.distanceM)}m
                  </div>
                </div>

                <div className="rounded-lg bg-[#131E2D] border-2 border-[#11161E] p-3 text-center">
                  <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                    Total Earned
                  </div>
                  <div className="arcade-stroke text-3xl font-black text-[#FACC15] tabular-nums">
                    +{(lastResult.runCoins + lastResult.stuntBonusCoins).toLocaleString()}
                  </div>
                  <div className="text-xs text-slate-300 font-semibold tabular-nums">
                    Bank: {saveData.coins.toLocaleString()}
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-[#131E2D] border-2 border-[#11161E] px-4 py-2.5 flex items-center justify-between text-sm">
                <span className="flex items-center gap-1.5 text-slate-300 font-semibold">
                  <Flame className="w-4 h-4 text-orange-400" />
                  Stunt Bonuses ({lastResult.flipsCount} flips)
                </span>
                <span className="font-mono font-bold text-[#4ADE80] tabular-nums">
                  +{lastResult.stuntBonusCoins.toLocaleString()} coins
                </span>
              </div>

              {/* Actions */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => handleReturnGarage('tune')}
                  className="h-12 rounded-lg bg-[#344862] hover:bg-[#415978] border-[3px] border-[#11161E] shadow-[0_4px_0_#0A0F18] active:translate-y-0.5 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Home className="w-4 h-4 text-[#FACC15]" />
                  <span className="arcade-stroke-sm text-2xl font-black uppercase tracking-wider text-white">
                    GARAGE
                  </span>
                </button>

                <button
                  type="button"
                  data-start="true"
                  onClick={handleQuickRestart}
                  className="h-12 rounded-lg bg-gradient-to-b from-[#5CC42C] to-[#2E7312] hover:from-[#6BD837] hover:to-[#378A16] border-[3px] border-[#11161E] shadow-[0_4px_0_#0A0F18] active:translate-y-0.5 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4 text-white" />
                  <span className="arcade-stroke-sm text-2xl font-black uppercase tracking-wider text-white">
                    RETRY
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* HIDDEN COLLAPSIBLE DEV / PHYSICS INSPECTOR (Only via Pause Wrench Icon or F9) */}
      <DevInspectorModal
        open={devOpen}
        config={effectiveConfig}
        activePreset={devPreset}
        trackId={devTrackId}
        overlays={overlays}
        highlightedJoint={highlightedJoint}
        onClose={() => setDevOpen(false)}
        onChangeConfig={handleDevChangeConfig}
        onSelectPreset={handleDevSelectPreset}
        onSelectTrack={handleDevSelectTrack}
        onToggleOverlay={handleToggleOverlay}
        onHighlightJoint={setHighlightedJoint}
      />
    </div>
  );
}
