import { useCallback, useEffect, useMemo, useState } from 'react';
import { Play, RotateCcw, Home, Trophy } from 'lucide-react';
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
} from '../physics/stages';
import type { PhysicsConfig } from '../physics/types';
import { formatPersianNumber } from '../utils/persian';
import { GarageMenu } from './GarageMenu';
import { SimulationViewport, type RunResultSummary } from './SimulationViewport';

type GameScreenState = 'PLAYING' | 'GARAGE' | 'PAUSED' | 'GAME_OVER';

export function PlayableGameView() {
  const [saveData, setSaveData] = useState<SaveGameData>(() => loadSaveData());
  const [screen, setScreen] = useState<GameScreenState>('PLAYING');
  const [garageInitialTab, setGarageInitialTab] = useState<'stage' | 'tune'>('stage');
  const [resetSignal, setResetSignal] = useState(0);
  const [lastResult, setLastResult] = useState<RunResultSummary | null>(null);

  useEffect(() => {
    saveGameData(saveData);
  }, [saveData]);

  const effectiveConfig = useMemo<PhysicsConfig>(
    () => buildArcadePhysicsConfig(saveData.upgrades, saveData.selectedStage),
    [saveData.upgrades, saveData.selectedStage]
  );

  const handleSelectStage = useCallback((stageId: StageId) => {
    setSaveData((prev) => ({ ...prev, selectedStage: stageId }));
  }, []);

  const handleBuyUpgrade = useCallback((key: UpgradeKey) => {
    setSaveData((prev) => {
      const current = prev.upgrades[key];
      if (current >= MAX_UPGRADE_LEVEL) return prev;
      const cost = getUpgradeCost(current);
      if (prev.coins < cost) return prev;
      return {
        ...prev,
        coins: prev.coins - cost,
        upgrades: {
          ...prev.upgrades,
          [key]: current + 1,
        },
      };
    });
  }, []);

  const handleToggleSound = useCallback(() => {
    setSaveData((prev) => ({ ...prev, soundMuted: !prev.soundMuted }));
  }, []);

  const handleStartRun = useCallback(() => {
    setLastResult(null);
    setScreen('PLAYING');
    setResetSignal((n) => n + 1);
  }, []);

  const handleQuickRestart = useCallback(() => {
    setLastResult(null);
    setScreen('PLAYING');
    setResetSignal((n) => n + 1);
  }, []);

  const handlePauseToggle = useCallback(() => {
    setScreen((prev) => {
      if (prev === 'PLAYING') return 'PAUSED';
      if (prev === 'PAUSED') return 'PLAYING';
      return prev;
    });
  }, []);

  const handleGameOver = useCallback((summary: RunResultSummary) => {
    setLastResult(summary);
    setScreen('GAME_OVER');
    setSaveData((prev) => {
      const prevBest = prev.bestDistance[summary.stageId] ?? 0;
      const earned = summary.runCoins + summary.stuntBonusCoins;
      return {
        ...prev,
        coins: prev.coins + earned,
        bestDistance: {
          ...prev.bestDistance,
          [summary.stageId]: Math.max(prevBest, summary.distanceM),
        },
      };
    });
  }, []);

  const openGarage = useCallback((tab: 'stage' | 'tune' = 'stage') => {
    setGarageInitialTab(tab);
    setScreen('GARAGE');
  }, []);

  const isViewportPaused = screen !== 'PLAYING';
  const stageMeta = STAGES[saveData.selectedStage];

  return (
    <div
      dir="ltr"
      data-testid="playable-game-root"
      data-game-screen={screen}
      className="relative flex-none flex flex-col w-full h-full overflow-hidden bg-[#0d121a]"
    >
      {screen === 'GARAGE' ? (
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

          {/* PAUSE MODAL (Player-facing controls only, full Persian RTL) */}
          {screen === 'PAUSED' && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="توقف بازی"
              style={{
                paddingTop: 'calc(var(--safe-top) + 12px)',
                paddingBottom: 'calc(var(--safe-bottom) + 12px)',
                paddingLeft: 'calc(var(--safe-left) + 16px)',
                paddingRight: 'calc(var(--safe-right) + 16px)',
              }}
              className="absolute inset-0 z-30 bg-[#120f0d]/75 backdrop-blur-[4px] flex items-center justify-center"
            >
              <div
                dir="rtl"
                className="tehran-frosted-card w-full max-w-sm max-h-full overflow-y-auto eng-scroll rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl"
              >
                <div className="text-center space-y-1.5">
                  <h2 className="text-3xl font-black text-[#FFF7E6]">توقف بازی</h2>
                  <p className="text-xs text-[#E6D9C2]/85 leading-relaxed">
                    {stageMeta.name} • گاز و ترمز با جهت‌دار یا پدال‌ها
                  </p>
                </div>

                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => setScreen('PLAYING')}
                    className="w-full py-3 px-4 rounded-xl bg-[#E8A938] hover:bg-[#F3BA4E] text-[#1C1815] font-extrabold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    <span>ادامه بازی</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleQuickRestart}
                    className="w-full py-3 px-4 rounded-xl bg-[#2B2521] hover:bg-[#3A322C] border border-[#F5ECDA]/25 text-[#F6EFE2] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>شروع مجدد</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openGarage('stage')}
                    className="w-full py-3 px-4 rounded-xl bg-[#2B2521] hover:bg-[#3A322C] border border-[#F5ECDA]/25 text-[#F6EFE2] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Home className="w-4 h-4" />
                    <span>بازگشت به گاراژ</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* GAME OVER / RUN SUMMARY MODAL (Player-facing only, full Persian RTL) */}
          {screen === 'GAME_OVER' && lastResult && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="پایان مسیر"
              style={{
                paddingTop: 'calc(var(--safe-top) + 12px)',
                paddingBottom: 'calc(var(--safe-bottom) + 12px)',
                paddingLeft: 'calc(var(--safe-left) + 16px)',
                paddingRight: 'calc(var(--safe-right) + 16px)',
              }}
              className="absolute inset-0 z-30 bg-[#120f0d]/80 backdrop-blur-[4px] flex items-center justify-center"
            >
              <div
                dir="rtl"
                className="tehran-frosted-card w-full max-w-md max-h-full overflow-y-auto eng-scroll rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl"
              >
                <div className="text-center space-y-1.5">
                  <div className="text-xs font-extrabold text-[#F5B841]">پایان مسیر</div>
                  <h2 className="text-3xl font-black text-[#FFF7E6]">
                    {lastResult.reason === 'OUT_OF_FUEL'
                      ? 'بنزین تموم شد!'
                      : 'جمشید زمین خورد!'}
                  </h2>
                  {lastResult.isNewBest && (
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 px-3 py-1 text-xs font-bold text-emerald-300 mt-1">
                      <Trophy className="w-3.5 h-3.5" />
                      <span>رکورد جدید در {STAGES[lastResult.stageId].name}!</span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-3 border-y border-[#F5ECDA]/20 py-4 text-center">
                  <div>
                    <div className="text-[11px] text-[#E6D9C2]/75">مسافت طی‌شده</div>
                    <div className="text-base font-extrabold text-[#FFF7E6] mt-1 tabular-nums">
                      {formatPersianNumber(lastResult.distanceM)} متر
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#E6D9C2]/75">سکه جمع‌آوری‌شده</div>
                    <div className="text-base font-extrabold text-[#F5B841] mt-1 tabular-nums">
                      +{formatPersianNumber(lastResult.runCoins + lastResult.stuntBonusCoins)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#E6D9C2]/75">پشتک‌ها</div>
                    <div className="text-base font-extrabold text-sky-300 mt-1 tabular-nums">
                      {formatPersianNumber(lastResult.flipsCount)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={handleQuickRestart}
                    className="py-3 px-4 rounded-xl bg-[#E8A938] hover:bg-[#F3BA4E] text-[#1C1815] font-extrabold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>شروع مجدد</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openGarage('tune')}
                    className="py-3 px-4 rounded-xl bg-[#2B2521] hover:bg-[#3A322C] border border-[#F5ECDA]/25 text-[#F6EFE2] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Home className="w-4 h-4" />
                    <span>بازگشت به گاراژ</span>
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
