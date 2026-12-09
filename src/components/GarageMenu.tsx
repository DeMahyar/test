import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Lock,
  MapPin,
  Play,
  Settings,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  getUpgradeCost,
  MAX_UPGRADE_LEVEL,
  STAGE_LIST,
  UPGRADE_LIST,
  type PlayableStageId,
  type SaveGameData,
  type UpgradeKey,
} from '../physics/stages';
import {
  BIKE_CATALOG,
  computeBikePerformanceBars,
  SHOWCASE_BIKE_ORDER,
  SHOWCASE_BIKES,
  type PlayableBikeId,
  type ShowcaseBikeId,
} from '../physics/bikes';
import { BAKED_MANIFEST } from '../assets/assetManager';
import {
  getSharedUiSprites,
  TEHRAN_GARAGE_BG_URL,
  type ExtractedSpriteAsset,
  type UiSpriteBundle,
} from '../assets/uiSpriteLoader';
import { formatPersianNumber } from '../utils/persian';
import { APP_STRINGS } from '../i18n/strings';
import { getSharedAudioManager } from '../audio/audioManager';
import { BikeShowcaseStage } from './BikeShowcaseStage';
import {
  ExhaustUpgradeIcon,
  GearboxUpgradeIcon,
  MotorcycleDockIcon,
  StatBalanceIcon,
  StatShockIcon,
  StatSpeedIcon,
  StatTorqueIcon,
  SuzukiPreviewSvg,
  UpgradeTokenIcon,
} from './GarageUpgradeIcons';

export type GarageViewTab = 'garage' | 'stage';

interface GarageMenuProps {
  saveData: SaveGameData;
  initialTab?: GarageViewTab;
  onSelectStage: (stageId: PlayableStageId) => void;
  onUnlockStage: (stageId: PlayableStageId) => boolean;
  onSelectBike: (bikeId: PlayableBikeId) => void;
  onBuyBike: (bikeId: PlayableBikeId) => boolean;
  onBuyUpgrade: (bikeId: PlayableBikeId, key: UpgradeKey) => void;
  onStartRun: () => void;
  onToggleSound: () => void;
}

function getUpgradeSpriteAsset(
  ui: UiSpriteBundle,
  kind: UpgradeKey
): ExtractedSpriteAsset | null {
  switch (kind) {
    case 'engine':
      return ui.upgradeEngine;
    case 'suspension':
      return ui.upgradeSuspension;
    case 'tires':
      return ui.upgradeTires;
    case 'balance':
      return ui.upgradeBalance;
    case 'exhaust':
    case 'gearbox':
      return null;
  }
}

function renderStatIcon(key: 'topSpeed' | 'torque' | 'suspension' | 'balance') {
  const cls = 'w-3.5 h-3.5 text-[#F5ECDA]/90 shrink-0';
  switch (key) {
    case 'topSpeed':
      return <StatSpeedIcon className={cls} />;
    case 'torque':
      return <StatTorqueIcon className={cls} />;
    case 'suspension':
      return <StatShockIcon className={cls} />;
    case 'balance':
      return <StatBalanceIcon className={cls} />;
  }
}

export const GarageMenu: React.FC<GarageMenuProps> = ({
  saveData,
  initialTab = 'garage',
  onSelectStage,
  onUnlockStage,
  onSelectBike,
  onBuyBike,
  onBuyUpgrade,
  onStartRun,
  onToggleSound,
}) => {
  const [activeTab, setActiveTab] = useState<GarageViewTab>(initialTab);
  const [viewedBikeId, setViewedBikeId] = useState<ShowcaseBikeId>(saveData.selectedBikeId);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [uiSprites, setUiSprites] = useState<UiSpriteBundle>(() => getSharedUiSprites());
  const [, setUiTick] = useState(0);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const bundle = getSharedUiSprites();
    setUiSprites(bundle);
    return bundle.subscribe(() => {
      setUiSprites(bundle);
      setUiTick((n) => n + 1);
    });
  }, []);

  useEffect(() => {
    if (!feedbackMsg) return;
    const id = window.setTimeout(() => setFeedbackMsg(null), 2000);
    return () => window.clearTimeout(id);
  }, [feedbackMsg]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen) {
        if (e.code === 'Escape') {
          setSettingsOpen(false);
        }
        return;
      }
      if (e.code === 'Enter' || e.code === 'Space') {
        if ((e.target as HTMLElement | null)?.tagName === 'BUTTON') return;
        e.preventDefault();
        getSharedAudioManager().playUiClick();
        onStartRun();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onStartRun, settingsOpen]);

  const coinAsset = uiSprites.garageCoin ?? uiSprites.iconCoin;

  const viewedMeta = SHOWCASE_BIKES[viewedBikeId] ?? SHOWCASE_BIKES.cross125;
  const isPlayableViewed = viewedBikeId === 'cross125' || viewedBikeId === 'desert_beast';
  const activeTuningBikeId: PlayableBikeId = isPlayableViewed
    ? viewedBikeId
    : saveData.selectedBikeId;

  const isViewedOwned = isPlayableViewed ? saveData.ownedBikes[viewedBikeId] : false;
  const isViewedSelected = isPlayableViewed && saveData.selectedBikeId === viewedBikeId;
  const tuningUpgrades = saveData.upgradesByBike[activeTuningBikeId] ?? saveData.upgrades;
  const perfBars = computeBikePerformanceBars(activeTuningBikeId, tuningUpgrades);
  const canAffordViewedBike =
    isPlayableViewed && !isViewedOwned && saveData.coins >= viewedMeta.price;

  const handleCycleBike = (dir: -1 | 1) => {
    getSharedAudioManager().playUiClick();
    const idx = SHOWCASE_BIKE_ORDER.indexOf(viewedBikeId);
    const nextIdx = (idx + dir + SHOWCASE_BIKE_ORDER.length) % SHOWCASE_BIKE_ORDER.length;
    const nextId = SHOWCASE_BIKE_ORDER[nextIdx];
    setViewedBikeId(nextId);
    if ((nextId === 'cross125' || nextId === 'desert_beast') && saveData.ownedBikes[nextId]) {
      onSelectBike(nextId);
    }
  };

  const handleThumbClick = (bikeId: ShowcaseBikeId) => {
    getSharedAudioManager().playUiClick();
    setViewedBikeId(bikeId);
    if ((bikeId === 'cross125' || bikeId === 'desert_beast') && saveData.ownedBikes[bikeId]) {
      onSelectBike(bikeId);
    }
  };

  const handleBuyOrSelectBike = () => {
    if (!isPlayableViewed) {
      setFeedbackMsg(APP_STRINGS.garage.comingSoonBadge);
      return;
    }
    if (isViewedOwned) {
      onSelectBike(viewedBikeId);
      getSharedAudioManager().playUiClick();
      return;
    }
    const ok = onBuyBike(viewedBikeId);
    if (!ok) {
      setFeedbackMsg(APP_STRINGS.garage.needMoreCoinsToast);
    }
  };

  const handleStageCardAction = (stageId: PlayableStageId) => {
    const unlocked = saveData.ownedStages[stageId];
    if (unlocked) {
      getSharedAudioManager().playUiClick();
      onSelectStage(stageId);
      return;
    }
    const ok = onUnlockStage(stageId);
    if (!ok) {
      setFeedbackMsg(APP_STRINGS.garage.needMoreCoinsToast);
    }
  };

  const handleSwitchDockTab = (tab: GarageViewTab) => {
    getSharedAudioManager().playMenuTransition();
    setActiveTab(tab);
  };

  return (
    <div
      dir="ltr"
      data-testid="garage-screen"
      data-active-tab={activeTab}
      data-viewed-bike={viewedBikeId}
      style={{
        backgroundImage: `url('${TEHRAN_GARAGE_BG_URL}')`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
      className="relative w-full h-full overflow-hidden flex flex-col justify-between select-none"
    >
      {/* Warm Tehran mechanic workshop atmospheric scrim */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            activeTab === 'stage'
              ? 'linear-gradient(180deg, rgba(16, 13, 10, 0.72) 0%, rgba(16, 13, 10, 0.56) 50%, rgba(14, 11, 9, 0.80) 100%)'
              : 'linear-gradient(180deg, rgba(16, 13, 10, 0.60) 0%, rgba(16, 13, 10, 0.36) 50%, rgba(14, 11, 9, 0.74) 100%)',
        }}
      />

      {/* TOP HUD BAR */}
      <header
        style={{
          paddingTop: 'calc(var(--safe-top) + 10px)',
          paddingLeft: 'calc(var(--safe-left) + 14px)',
          paddingRight: 'calc(var(--safe-right) + 14px)',
        }}
        className="relative z-20 flex items-center justify-between gap-2 shrink-0"
      >
        {/* Top-Left: Frosted Coin Capsule + Tuning Token Badge */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="tehran-hud-chip flex items-center gap-1.5 sm:gap-2 rounded-xl px-2.5 py-1.5 sm:px-3.5 sm:py-1.5">
            {coinAsset ? (
              <img
                src={coinAsset.url}
                alt=""
                draggable={false}
                className="w-4 h-4 sm:w-5 sm:h-5 object-contain shrink-0"
              />
            ) : (
              <span className="w-4 h-4 rounded-full bg-[#E5A93B] shrink-0" />
            )}
            <span
              data-testid="garage-coins"
              className="text-xs sm:text-base font-black text-[#FFF7E6] tabular-nums leading-none"
            >
              {formatPersianNumber(saveData.coins)}
            </span>
          </div>

          {activeTab === 'garage' && (
            <div className="tehran-hud-chip hidden sm:flex items-center gap-1.5 rounded-xl px-2.5 py-1.5">
              <UpgradeTokenIcon className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              <span
                data-testid="garage-tokens"
                className="text-xs sm:text-sm font-black text-[#E2E8F0] tabular-nums leading-none"
              >
                {formatPersianNumber(saveData.upgradeTokens)}
              </span>
            </div>
          )}
        </div>

        {/* Top-Center: Ornate Persian Gold-Trimmed Title Plaque */}
        <div dir="rtl" className="min-w-0 flex items-center justify-center px-1">
          <div className="persian-gold-plaque relative rounded-xl px-3 sm:px-7 py-1.5 sm:py-2 flex items-center gap-2 max-w-full">
            <span aria-hidden="true" className="hidden sm:block w-1.5 h-1.5 rotate-45 bg-[#E5A93B]" />
            <h1
              data-testid="game-brand-title"
              className="text-[11px] sm:text-base lg:text-lg font-black text-[#F5CA68] leading-tight whitespace-nowrap truncate"
            >
              {activeTab === 'stage'
                ? APP_STRINGS.roads.sectionTitle
                : APP_STRINGS.garage.headerTitle}
            </h1>
            <span aria-hidden="true" className="hidden sm:block w-1.5 h-1.5 rotate-45 bg-[#E5A93B]" />
          </div>
        </div>

        {/* Top-Right: Square Settings + Sound Buttons (or Sound + Back in Stage View) */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {activeTab === 'stage' ? (
            <>
              <button
                type="button"
                data-testid="global-mute-btn"
                onClick={onToggleSound}
                aria-label={
                  saveData.soundMuted ? APP_STRINGS.hud.soundUnmute : APP_STRINGS.hud.soundMute
                }
                aria-pressed={saveData.soundMuted}
                className="tehran-hud-chip w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-[#FFF7E6] hover:border-[#E5A93B] cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5A93B]"
              >
                {saveData.soundMuted ? (
                  <VolumeX className="w-4 h-4 sm:w-5 sm:h-5 text-rose-300" />
                ) : (
                  <Volume2 className="w-4 h-4 sm:w-5 sm:h-5 text-[#F5B841]" />
                )}
              </button>
              <button
                type="button"
                dir="rtl"
                data-testid="stage-back-btn"
                onClick={() => handleSwitchDockTab('garage')}
                className="tehran-hud-chip h-9 sm:h-10 rounded-xl px-2.5 sm:px-3.5 flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-[#FFF7E6] hover:border-[#E5A93B] cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5A93B]"
              >
                <ArrowRight className="w-4 h-4 text-[#F5B841] shrink-0" />
                <span>{APP_STRINGS.nav.back}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                data-testid="garage-settings-btn"
                onClick={() => {
                  getSharedAudioManager().playUiClick();
                  setSettingsOpen(true);
                }}
                aria-label={APP_STRINGS.hud.settings}
                className="tehran-hud-chip w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-[#FFF7E6] hover:border-[#E5A93B] cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5A93B]"
              >
                <Settings className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>

              <button
                type="button"
                data-testid="global-mute-btn"
                onClick={onToggleSound}
                aria-label={
                  saveData.soundMuted ? APP_STRINGS.hud.soundUnmute : APP_STRINGS.hud.soundMute
                }
                aria-pressed={saveData.soundMuted}
                className="tehran-hud-chip w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-[#FFF7E6] hover:border-[#E5A93B] cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5A93B]"
              >
                {saveData.soundMuted ? (
                  <VolumeX className="w-4 h-4 sm:w-5 sm:h-5 text-rose-300" />
                ) : (
                  <Volume2 className="w-4 h-4 sm:w-5 sm:h-5 text-[#F5B841]" />
                )}
              </button>
            </>
          )}
        </div>
      </header>

      {/* FEEDBACK TOAST (Insufficient Coins / Locked Slot) */}
      {feedbackMsg && (
        <div
          role="status"
          dir="rtl"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-[#2A1715]/95 border border-rose-400/60 px-4 py-1.5 text-xs sm:text-sm font-black text-rose-200 shadow-2xl"
        >
          {feedbackMsg}
        </div>
      )}

      {/* MAIN VIEWPORT */}
      <main
        style={{
          paddingLeft: 'calc(var(--safe-left) + 14px)',
          paddingRight: 'calc(var(--safe-right) + 14px)',
        }}
        className="relative z-10 flex-1 min-h-0 overflow-y-auto lg:overflow-hidden eng-scroll py-2 sm:py-3 flex flex-col justify-start lg:justify-center"
      >
        {activeTab === 'garage' ? (
          /* DUAL-PANEL TEHRAN GARAGE: Left ~45% Motorcycle Showcase + Right ~55% 6-Card Tuning Grid */
          <div
            data-testid="garage-dual-panel"
            className="w-full max-w-[1380px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-stretch lg:h-full lg:max-h-[680px]"
          >
            {/* LEFT PANEL (~45% = 5/12 cols): Motorcycle Showcase, 3-Bike Dock & 4 Performance Bars */}
            <section
              dir="rtl"
              data-testid="garage-showcase-view"
              className="lg:col-span-5 flex flex-col justify-between gap-2.5 min-h-0"
            >
              {/* Top Bike Switcher Banner */}
              <div className="tehran-frosted-card rounded-2xl px-3 py-2 flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="bike-prev-btn"
                  onClick={() => handleCycleBike(-1)}
                  aria-label="موتور قبلی"
                  className="w-9 h-9 rounded-xl bg-[#181411]/88 border border-[#F5ECDA]/22 flex items-center justify-center text-[#FFF7E6] hover:border-[#E5A93B] cursor-pointer active:scale-95 transition-all shrink-0"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>

                <div className="min-w-0 text-center flex-1">
                  <h2
                    data-testid="viewed-bike-name"
                    className="text-base sm:text-lg font-black text-[#FFF7E6] leading-tight truncate"
                  >
                    {viewedMeta.name}
                  </h2>
                  <p className="text-[11px] sm:text-xs font-semibold text-[#F5B841] truncate mt-0.5">
                    {viewedMeta.subtitle}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid="bike-next-btn"
                  onClick={() => handleCycleBike(1)}
                  aria-label="موتور بعدی"
                  className="w-9 h-9 rounded-xl bg-[#181411]/88 border border-[#F5ECDA]/22 flex items-center justify-center text-[#FFF7E6] hover:border-[#E5A93B] cursor-pointer active:scale-95 transition-all shrink-0"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              </div>

              {/* Center Showcase: Motorcycle + Jamshid on Metal Lift Platform */}
              <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-1.5 px-1">
                <BikeShowcaseStage bikeId={viewedBikeId} isOwned={isViewedOwned} />

                {/* Purchase / Equipped Pill below Lift */}
                <div className="w-full flex items-center justify-center shrink-0">
                  {!isPlayableViewed ? (
                    <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#1B1714]/90 border border-[#F5ECDA]/20 px-4 py-1.5 text-xs font-black text-[#E6D9C2]/80">
                      <Lock className="w-3.5 h-3.5 text-[#F5B841]" />
                      <span>{APP_STRINGS.garage.comingSoonBadge}</span>
                    </div>
                  ) : isViewedSelected ? (
                    <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#1C2A21]/90 border border-[#34D399]/55 px-4 py-1.5 text-xs font-black text-[#6EE7B7]">
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                      <span>{APP_STRINGS.garage.selectedBikeBadge}</span>
                    </div>
                  ) : isViewedOwned ? (
                    <button
                      type="button"
                      data-testid="select-bike-btn"
                      onClick={handleBuyOrSelectBike}
                      className="h-9 px-5 rounded-xl bg-gradient-to-b from-[#F5B841] to-[#D48A1E] border border-[#FFF5D6]/55 text-[#1B1612] font-black text-xs sm:text-sm cursor-pointer hover:brightness-105 active:scale-95 transition-all"
                    >
                      {APP_STRINGS.garage.selectBikeBtn}
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="buy-bike-btn"
                      onClick={handleBuyOrSelectBike}
                      className={`h-9 px-5 rounded-xl border font-black text-xs sm:text-sm flex items-center gap-1.5 shadow-lg cursor-pointer active:scale-95 transition-all ${
                        canAffordViewedBike
                          ? 'bg-gradient-to-b from-[#34D399] to-[#15803D] border-[#D1FAE5]/60 text-[#FFFDF7] hover:brightness-105'
                          : 'bg-[#26201C]/92 border-[#E5A93B]/55 text-[#FDE68A]'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>{APP_STRINGS.garage.buyBikeBtnPrefix}</span>
                      <span className="tabular-nums">{formatPersianNumber(viewedMeta.price)}</span>
                      {coinAsset ? (
                        <img
                          src={coinAsset.url}
                          alt=""
                          draggable={false}
                          className="w-4 h-4 object-contain shrink-0"
                        />
                      ) : (
                        <span>🪙</span>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* 3-Slot Horizontal Bike Thumbnails Dock */}
              <div
                data-testid="bike-selector-dock"
                className="grid grid-cols-3 gap-2 shrink-0"
              >
                {SHOWCASE_BIKE_ORDER.map((id) => {
                  const meta = SHOWCASE_BIKES[id];
                  const isPlayable = id === 'cross125' || id === 'desert_beast';
                  const owned = isPlayable ? saveData.ownedBikes[id] : false;
                  const activePreview = viewedBikeId === id;
                  const activeEquipped = isPlayable && saveData.selectedBikeId === id;

                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`bike-thumb-${id}`}
                      aria-pressed={activePreview}
                      onClick={() => handleThumbClick(id)}
                      className={`relative rounded-xl p-2 flex flex-col items-center gap-1 text-center transition-all cursor-pointer active:scale-[0.98] border ${
                        activePreview
                          ? 'bg-[#28231D]/92 border-[#E5A93B] shadow-[0_0_0_1px_rgba(229,169,59,0.5),0_6px_14px_rgba(0,0,0,0.48)]'
                          : 'bg-[#1A1613]/85 border-[#F5ECDA]/20 hover:border-[#F5ECDA]/50'
                      }`}
                    >
                      <div className="relative w-full h-11 sm:h-12 rounded-lg bg-[#120F0D]/75 border border-[#F5ECDA]/12 flex items-center justify-center p-1 overflow-hidden">
                        {isPlayable ? (
                          <img
                            src={BAKED_MANIFEST.moto.bikes[id].thumbnail.url}
                            alt={meta.name}
                            draggable={false}
                            className={`w-full h-full object-contain ${owned ? '' : 'opacity-75'}`}
                          />
                        ) : (
                          <SuzukiPreviewSvg className="w-full h-full opacity-55 brightness-75" />
                        )}
                        {!owned && (
                          <span className="absolute top-1 left-1 w-4 h-4 rounded-full bg-[#161311]/90 border border-[#E5A93B]/60 flex items-center justify-center">
                            <Lock className="w-2.5 h-2.5 text-[#F5B841]" />
                          </span>
                        )}
                      </div>

                      <div className="text-[10px] sm:text-[11px] font-black text-[#FFF7E6] leading-tight truncate w-full">
                        {meta.shortName}
                      </div>

                      <div className="text-[9px] sm:text-[10px] font-bold leading-none">
                        {activeEquipped ? (
                          <span className="text-[#34D399] inline-flex items-center gap-0.5">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                            {APP_STRINGS.garage.selectedBikeBadge}
                          </span>
                        ) : owned ? (
                          <span className="text-[#E6D9C2]/80">{APP_STRINGS.garage.selectBikeBtn}</span>
                        ) : isPlayable ? (
                          <span className="text-[#F5B841] tabular-nums">
                            {formatPersianNumber(meta.price)} 🪙
                          </span>
                        ) : (
                          <span className="text-[#A89E8E]">{APP_STRINGS.garage.lockedBadge}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Bottom 4 Live Performance Bars */}
              <div
                data-testid="bike-performance-bars"
                className="tehran-frosted-card rounded-xl px-3 py-2 grid grid-cols-2 gap-x-3.5 gap-y-2 shrink-0"
              >
                {perfBars.map((bar) => (
                  <div key={bar.key} className="flex flex-col gap-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1 min-w-0">
                        {renderStatIcon(bar.key)}
                        <span className="text-[10px] sm:text-[11px] font-bold text-[#EFE3CE]/92 truncate">
                          {APP_STRINGS.garage.statLabels[bar.key]}
                        </span>
                      </div>
                      <span className="text-[10px] sm:text-xs font-black text-[#FFF7E6] tabular-nums shrink-0">
                        {bar.valueLabel}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#120F0D]/90 border border-[#F5ECDA]/15 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-l from-[#34D399] via-[#F5B841] to-[#EA580C] transition-[width] duration-200"
                        style={{ width: `${Math.round(bar.ratio * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* RIGHT PANEL (~55% = 7/12 cols): 6-Card Frosted-Glass Tuning Grid */}
            <section
              dir="rtl"
              data-testid="tuning-screen-view"
              className="lg:col-span-7 tehran-frosted-card rounded-2xl p-3 sm:p-4 flex flex-col gap-2.5 sm:gap-3 min-h-0"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#F5ECDA]/16 shrink-0">
                <h2 className="text-sm sm:text-base lg:text-lg font-black text-[#FFF7E6] flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#E5A93B]" />
                  <span>{APP_STRINGS.garage.tuningHeaderTitle}</span>
                </h2>
                <span className="text-[11px] sm:text-xs font-extrabold text-[#F5B841] bg-[#181411]/85 border border-[#E5A93B]/35 rounded-lg px-2.5 py-1 shrink-0">
                  {BIKE_CATALOG[activeTuningBikeId].name}
                </span>
              </div>

              {/* 2x3 Frosted-Glass Tuning Cards Grid */}
              <div
                data-testid="garage-upgrade-grid"
                className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3 flex-1 min-h-0 content-stretch"
              >
                {UPGRADE_LIST.map((item) => {
                  const level = tuningUpgrades[item.key];
                  const isMax = level >= MAX_UPGRADE_LEVEL;
                  const cost = getUpgradeCost(level);
                  const isBikeOwnedForTuning = saveData.ownedBikes[activeTuningBikeId];
                  const canAfford = isBikeOwnedForTuning && !isMax && saveData.coins >= cost;
                  const spriteIcon = getUpgradeSpriteAsset(uiSprites, item.key);

                  return (
                    <div
                      key={item.key}
                      data-testid={`upgrade-card-${item.key}`}
                      className="rounded-xl bg-[#201C19]/85 border-[1.5px] border-[#F5ECDA]/22 p-2.5 sm:p-3 flex flex-col justify-between gap-2 min-h-0 shadow-[0_4px_12px_rgba(0,0,0,0.32)]"
                    >
                      {/* Top: Icon + Name + Level + Stat */}
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-[#14110E]/85 border border-[#F5ECDA]/16 flex items-center justify-center p-1.5 shrink-0">
                          {spriteIcon ? (
                            <img
                              src={spriteIcon.url}
                              alt=""
                              draggable={false}
                              className="w-full h-full object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]"
                            />
                          ) : item.key === 'exhaust' ? (
                            <ExhaustUpgradeIcon className="w-full h-full" />
                          ) : (
                            <GearboxUpgradeIcon className="w-full h-full" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-[13px] font-black text-[#FFF7E6] leading-tight truncate">
                            {item.label}
                          </div>
                          <div className="text-[10px] sm:text-[11px] font-bold text-[#E6D9C2]/80 tabular-nums leading-tight mt-0.5">
                            {APP_STRINGS.garage.levelPrefix}{' '}
                            {formatPersianNumber(level)}/{formatPersianNumber(MAX_UPGRADE_LEVEL)}
                          </div>
                          <div className="text-[10px] sm:text-[11px] font-extrabold text-[#F5B841] tabular-nums leading-tight truncate mt-0.5">
                            {item.statLabel(level, activeTuningBikeId)}
                          </div>
                        </div>
                      </div>

                      <p className="hidden sm:block text-[10px] text-[#E6D9C2]/70 leading-snug line-clamp-2">
                        {item.shortDesc}
                      </p>

                      {/* 10-Step Progress Pips */}
                      <div className="flex items-center gap-[2.5px] h-1.5" aria-hidden="true">
                        {Array.from({ length: MAX_UPGRADE_LEVEL }, (_, idx) => {
                          const filled = idx < level;
                          return (
                            <div
                              key={idx}
                              className={`flex-1 h-full rounded-[2px] ${
                                filled
                                  ? idx >= 7
                                    ? 'bg-[#34D399]'
                                    : 'bg-[#E5A93B]'
                                  : 'bg-[#322B25]'
                              }`}
                            />
                          );
                        })}
                      </div>

                      {/* Emerald-Green Upgrade CTA (Becomes حداکثر سطح at 10/10) */}
                      <button
                        type="button"
                        data-testid={`upgrade-btn-${item.key}`}
                        disabled={!canAfford}
                        onClick={() => canAfford && onBuyUpgrade(activeTuningBikeId, item.key)}
                        aria-label={
                          isMax
                            ? `${item.label} ${APP_STRINGS.garage.maxLevel}`
                            : `ارتقا ${item.label} به سطح ${formatPersianNumber(level + 1)} با ${formatPersianNumber(cost)} ${APP_STRINGS.garage.coinUnit}`
                        }
                        className={`w-full h-8 sm:h-9 rounded-lg border text-[11px] sm:text-xs font-black flex items-center justify-center gap-1 transition-all whitespace-nowrap ${
                          isMax
                            ? 'bg-[#14532D]/85 border-[#4ADE80]/40 text-[#86EFAC] cursor-default'
                            : canAfford
                              ? 'bg-gradient-to-b from-[#2EB872] to-[#157A48] border-[#A7F3D0]/50 text-[#FFFDF7] cursor-pointer hover:brightness-110 active:scale-[0.97] shadow-[0_3px_10px_rgba(0,0,0,0.35)]'
                              : 'bg-[#26211D] border-[#F5ECDA]/14 text-[#A89E8E] opacity-80 cursor-not-allowed'
                        }`}
                      >
                        {isMax ? (
                          <span>{APP_STRINGS.garage.maxLevel}</span>
                        ) : (
                          <>
                            <span>{APP_STRINGS.garage.upgradeAction}</span>
                            <span className="tabular-nums">{formatPersianNumber(cost)}</span>
                            {coinAsset ? (
                              <img
                                src={coinAsset.url}
                                alt=""
                                draggable={false}
                                className="w-3.5 h-3.5 object-contain shrink-0"
                              />
                            ) : (
                              <span>🪙</span>
                            )}
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        ) : (
          /* 4-STAGE MAP SELECTION SCREEN (Side-by-Side Frosted Cards Matching Reference #3) */
          <section
            dir="rtl"
            aria-label={APP_STRINGS.roads.sectionTitle}
            data-testid="road-selection-section"
            className="w-full max-w-[1380px] mx-auto flex flex-col justify-start lg:justify-center gap-3 min-h-0"
          >
            <div
              data-testid="road-cards-grid"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 lg:gap-4 items-stretch"
            >
              {STAGE_LIST.map((stage) => {
                const playableId = stage.id as PlayableStageId;
                const isUnlocked = saveData.ownedStages[playableId];
                const isSelected = isUnlocked && saveData.selectedStage === playableId;
                const best = saveData.bestDistance[playableId] ?? 0;
                const canAffordUnlock = !isUnlocked && saveData.coins >= stage.unlockPrice;

                return (
                  <article
                    key={stage.id}
                    data-testid={`road-card-${stage.id}`}
                    data-stage-unlocked={String(isUnlocked)}
                    data-stage-selected={String(isSelected)}
                    className={`relative rounded-2xl flex flex-col justify-between overflow-hidden transition-all duration-200 ${
                      isSelected
                        ? 'bg-[#27211B]/88 border-2 border-[#E5A93B] shadow-[0_0_24px_rgba(229,169,59,0.28),0_12px_28px_rgba(0,0,0,0.58)]'
                        : 'tehran-frosted-card hover:border-[#F5ECDA]/45'
                    }`}
                  >
                    {/* Card Header: Numbered Stage Title + Saffron Terrain Pill */}
                    <div className="pt-3.5 pb-2 px-3 text-center flex flex-col items-center gap-1.5 relative z-10">
                      <h2 className="text-lg sm:text-xl font-black text-[#FFFDF7] leading-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.7)]">
                        {formatPersianNumber(stage.orderNumber)}. {stage.name}
                      </h2>
                      <span className="inline-flex items-center rounded-full bg-gradient-to-b from-[#F0C264] to-[#C88E2B] text-[#1C1611] px-3 py-0.5 text-[11px] font-black shadow-md">
                        {stage.surfaceBadge}
                      </span>
                    </div>

                    {/* Illustrated Stage Preview Banner */}
                    <div className="relative mx-2.5 rounded-xl overflow-hidden aspect-[16/10] border border-[#F5ECDA]/18 bg-[#14110E] shrink-0">
                      {stage.previewImageUrl && (
                        <img
                          src={stage.previewImageUrl}
                          alt={stage.name}
                          draggable={false}
                          className={`w-full h-full object-cover transition-transform duration-300 ${
                            isUnlocked ? '' : 'brightness-[0.84] saturate-[0.9]'
                          }`}
                        />
                      )}

                      {isSelected && (
                        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 rounded-full bg-gradient-to-b from-[#F5C663] to-[#D49328] text-[#1C1611] px-3 py-0.5 text-[11px] font-black shadow-lg whitespace-nowrap">
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                          <span>{APP_STRINGS.roads.selectedRouteBadge}</span>
                        </div>
                      )}

                      {!isUnlocked && (
                        <div className="absolute bottom-2 left-2 w-8 h-8 rounded-lg bg-[#1A1612]/88 border border-[#E5A93B]/70 flex items-center justify-center shadow-lg">
                          <Lock className="w-4 h-4 text-[#F5C663]" />
                        </div>
                      )}
                    </div>

                    {/* Description + Record + Action Button */}
                    <div className="p-3 sm:p-3.5 flex-1 flex flex-col justify-between gap-3 text-center">
                      <p className="text-xs sm:text-[13px] font-medium text-[#EFE3CE]/92 leading-relaxed min-h-[38px]">
                        {stage.tagline}
                      </p>

                      <div className="space-y-2.5">
                        <div className="text-xs font-bold tabular-nums">
                          {best > 0 ? (
                            <span className="text-[#F5C663]">
                              {APP_STRINGS.roads.bestRecordLabel}: {formatPersianNumber(best)}{' '}
                              {APP_STRINGS.roads.meterUnit}
                            </span>
                          ) : (
                            <span className="text-[#C7BBA8]/78">
                              {APP_STRINGS.roads.noRecordYet}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          data-testid={`road-action-${stage.id}`}
                          aria-pressed={isSelected}
                          onClick={() => handleStageCardAction(playableId)}
                          className={`w-full h-10 rounded-xl border font-black text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-[0.98] ${
                            isSelected
                              ? 'bg-gradient-to-b from-[#69522B] to-[#4A381D] border-[#E5A93B] text-[#FFF3D1] shadow-[inset_0_1px_0_rgba(255,245,214,0.3)]'
                              : isUnlocked
                                ? 'bg-[#29231E] hover:bg-[#352D27] border-[#E5A93B]/55 text-[#FFF7E6]'
                                : canAffordUnlock
                                  ? 'bg-gradient-to-b from-[#2EB872] to-[#157A48] border-[#A7F3D0]/55 text-[#FFFDF7] hover:brightness-110 shadow-[0_4px_12px_rgba(0,0,0,0.4)]'
                                  : 'bg-gradient-to-b from-[#206B47] to-[#144B30] border-[#6EE7B7]/35 text-[#E2FCEB] opacity-90 hover:brightness-105'
                          }`}
                        >
                          {isSelected ? (
                            <>
                              <Check className="w-4 h-4 stroke-[3] text-[#F5C663]" />
                              <span>{APP_STRINGS.roads.selectedBadge}</span>
                            </>
                          ) : isUnlocked ? (
                            <span>{APP_STRINGS.roads.chooseAction}</span>
                          ) : (
                            <>
                              <span>{APP_STRINGS.roads.unlockAction}</span>
                              <span aria-hidden="true">•</span>
                              <span className="tabular-nums">
                                {formatPersianNumber(stage.unlockPrice)}
                              </span>
                              {coinAsset ? (
                                <img
                                  src={coinAsset.url}
                                  alt=""
                                  draggable={false}
                                  className="w-4 h-4 object-contain shrink-0"
                                />
                              ) : (
                                <span>🪙</span>
                              )}
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* BOTTOM NAVIGATION DOCK */}
      <nav
        aria-label={APP_STRINGS.nav.ariaLabel}
        style={{
          paddingBottom: 'calc(var(--safe-bottom) + 10px)',
          paddingLeft: 'calc(var(--safe-left) + 10px)',
          paddingRight: 'calc(var(--safe-right) + 10px)',
        }}
        className="relative z-20 pt-1.5 flex items-center justify-between gap-2 sm:gap-3 shrink-0 w-full max-w-[1380px] mx-auto"
      >
        <div className="flex items-center gap-1.5 sm:gap-2.5 flex-1 sm:flex-none min-w-0">
          <button
            type="button"
            dir="rtl"
            data-testid="dock-roads-btn"
            aria-current={activeTab === 'stage' ? 'page' : undefined}
            onClick={() => handleSwitchDockTab('stage')}
            className={`flex-1 sm:flex-none h-11 rounded-xl border px-2 sm:px-5 flex items-center justify-center gap-1.5 sm:gap-2 text-[11px] sm:text-sm font-black whitespace-nowrap cursor-pointer transition-all active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5A93B] ${
              activeTab === 'stage'
                ? 'bg-gradient-to-b from-[#E5A93B] to-[#B97B1D] border-[#FEF3C7]/60 text-[#1C1815] shadow-[0_6px_16px_rgba(0,0,0,0.48)]'
                : 'tehran-hud-chip text-[#F6EFE2] hover:border-[#E5A93B]/65'
            }`}
          >
            <MapPin className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>{APP_STRINGS.nav.roadsTab}</span>
          </button>

          <button
            type="button"
            dir="rtl"
            data-testid="dock-garage-btn"
            aria-current={activeTab === 'garage' ? 'page' : undefined}
            onClick={() => handleSwitchDockTab('garage')}
            className={`flex-1 sm:flex-none h-11 rounded-xl border px-2 sm:px-5 flex items-center justify-center gap-1.5 sm:gap-2 text-[11px] sm:text-sm font-black whitespace-nowrap cursor-pointer transition-all active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5A93B] ${
              activeTab === 'garage'
                ? 'bg-gradient-to-b from-[#E5A93B] to-[#B97B1D] border-[#FEF3C7]/60 text-[#1C1815] shadow-[0_6px_16px_rgba(0,0,0,0.48)]'
                : 'tehran-hud-chip text-[#F6EFE2] hover:border-[#E5A93B]/65'
            }`}
          >
            <MotorcycleDockIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="sm:hidden">{APP_STRINGS.nav.garageShortTab}</span>
            <span className="hidden sm:inline">
              {activeTab === 'stage'
                ? APP_STRINGS.nav.garageShortTab
                : APP_STRINGS.nav.garageTab}
            </span>
          </button>
        </div>

        <button
          type="button"
          dir="rtl"
          data-testid="dock-start-btn"
          data-start="true"
          onClick={() => {
            getSharedAudioManager().playUiClick();
            onStartRun();
          }}
          className="h-11 shrink-0 rounded-xl border border-[#A7F3D0]/60 bg-gradient-to-b from-[#34D399] to-[#15803D] px-3.5 sm:px-8 flex items-center justify-center gap-1.5 sm:gap-2 text-xs sm:text-base font-black text-[#FFFDF7] whitespace-nowrap shadow-[0_6px_20px_rgba(16,185,129,0.32),0_4px_12px_rgba(0,0,0,0.5)] cursor-pointer hover:brightness-105 active:scale-[0.97] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B841]"
        >
          <MotorcycleDockIcon className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
          <span>{APP_STRINGS.nav.startRun}</span>
          <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current shrink-0 rotate-180" />
        </button>
      </nav>

      {/* SETTINGS MODAL */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={APP_STRINGS.garage.settingsTitle}
          className="absolute inset-0 z-40 bg-[#120f0d]/78 flex items-center justify-center px-4"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            dir="rtl"
            onClick={(e) => e.stopPropagation()}
            className="persian-modal-card w-full max-w-xs rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#E5A93B]/25 pb-2.5">
              <h2 className="text-base font-black text-[#F5CA68]">
                {APP_STRINGS.garage.settingsTitle}
              </h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label={APP_STRINGS.garage.settingsClose}
                className="w-7 h-7 rounded-lg bg-[#2A2420] flex items-center justify-center text-[#F5ECDA] hover:bg-[#3A322C] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-[#EFE3CE]">
                {APP_STRINGS.garage.settingsSoundLabel}
              </span>
              <button
                type="button"
                onClick={onToggleSound}
                className={`px-3 py-1.5 rounded-lg text-xs font-black cursor-pointer transition-colors ${
                  saveData.soundMuted
                    ? 'bg-rose-500/20 border border-rose-400/40 text-rose-200'
                    : 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                }`}
              >
                {saveData.soundMuted
                  ? APP_STRINGS.garage.settingsSoundOff
                  : APP_STRINGS.garage.settingsSoundOn}
              </button>
            </div>

            <p className="text-[11px] text-[#E6D9C2]/80 leading-relaxed">
              {APP_STRINGS.garage.settingsControlsHint}
            </p>

            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="w-full py-2.5 rounded-xl bg-gradient-to-b from-[#E5A93B] to-[#C28422] hover:brightness-105 text-[#1C1815] font-black text-xs cursor-pointer"
            >
              {APP_STRINGS.garage.settingsClose}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
