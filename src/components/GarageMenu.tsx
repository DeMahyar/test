import React, { useEffect, useState } from 'react';
import { Check, MapPin, Trophy } from 'lucide-react';
import {
  getUpgradeCost,
  MAX_UPGRADE_LEVEL,
  STAGE_LIST,
  STAGES,
  UPGRADE_LIST,
  type PlayableStageId,
  type SaveGameData,
  type UpgradeKey,
} from '../physics/stages';
import {
  getSharedUiSprites,
  TEHRAN_GARAGE_BG_URL,
  type ExtractedSpriteAsset,
  type UiSpriteBundle,
} from '../assets/uiSpriteLoader';
import { formatPersianNumber } from '../utils/persian';
import { APP_STRINGS } from '../i18n/strings';
import { getSharedAudioManager } from '../audio/audioManager';

interface GarageMenuProps {
  saveData: SaveGameData;
  initialTab?: 'stage' | 'tune';
  onSelectStage: (stageId: PlayableStageId) => void;
  onBuyUpgrade: (key: UpgradeKey) => void;
  onStartRun: () => void;
  onToggleSound: () => void;
}

function getUpgradeIconAsset(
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
  }
}

interface SpriteDockButtonProps {
  label: string;
  sprite: ExtractedSpriteAsset | null;
  active?: boolean;
  primary?: boolean;
  onClick: () => void;
  ariaCurrent?: 'page';
  dataStart?: boolean;
}

const SpriteDockButton: React.FC<SpriteDockButtonProps> = ({
  label,
  sprite,
  active,
  primary,
  onClick,
  ariaCurrent,
  dataStart,
}) => (
  <button
    type="button"
    dir="rtl"
    onClick={onClick}
    aria-current={ariaCurrent}
    data-start={dataStart ? 'true' : undefined}
    className={`relative h-[31px] sm:h-[42px] flex-1 min-w-0 ${
      primary ? 'max-w-[112px] sm:max-w-[160px]' : 'max-w-[96px] sm:max-w-[140px]'
    } flex items-center justify-center cursor-pointer transition-transform active:scale-[0.98] hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8A938] rounded-xl`}
  >
    {sprite ? (
      <img
        src={sprite.url}
        alt=""
        draggable={false}
        className="absolute inset-0 w-full h-full object-fill pointer-events-none drop-shadow-[0_3px_8px_rgba(0,0,0,0.5)]"
      />
    ) : (
      <span
        className={`absolute inset-0 rounded-xl border ${
          primary
            ? 'bg-[#2E8B57] border-[#F5ECDA]/75'
            : active
              ? 'bg-[#D99B2E] border-[#F5ECDA]/85'
              : 'tehran-frosted-card'
        }`}
      />
    )}
    <span
      className={`relative z-10 text-[11px] sm:text-[13px] font-black leading-none px-2 sm:px-2.5 whitespace-nowrap truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] ${
        primary
          ? 'text-[#FFFDF7]'
          : active
            ? 'text-[#1C1815] drop-shadow-none'
            : 'text-[#F6EFE2]'
      }`}
    >
      {label}
    </span>
  </button>
);

export const GarageMenu: React.FC<GarageMenuProps> = ({
  saveData,
  initialTab = 'stage',
  onSelectStage,
  onBuyUpgrade,
  onStartRun,
  onToggleSound,
}) => {
  const [activeTab, setActiveTab] = useState<'stage' | 'tune'>(initialTab);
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

  const currentStage = STAGES[saveData.selectedStage] ?? STAGES.countryside;
  const coinAsset = uiSprites.garageCoin ?? uiSprites.iconCoin;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        if ((e.target as HTMLElement | null)?.tagName === 'BUTTON') return;
        e.preventDefault();
        getSharedAudioManager().playUiClick();
        onStartRun();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onStartRun]);

  const handleTabSwitch = (tab: 'stage' | 'tune') => {
    if (tab !== activeTab) {
      getSharedAudioManager().playMenuTransition();
      setActiveTab(tab);
    }
  };

  const handlePickStage = (id: PlayableStageId) => {
    getSharedAudioManager().playUiClick();
    onSelectStage(id);
  };

  return (
    <div
      dir="ltr"
      data-testid="garage-screen"
      data-active-tab={activeTab}
      style={{
        backgroundImage: `url('${TEHRAN_GARAGE_BG_URL}')`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
      className="relative w-full h-full overflow-hidden flex flex-col justify-between select-none"
    >
      {/* Warm atmospheric scrim keeping Tehran workshop authentic while giving road cards crisp contrast */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            activeTab === 'stage'
              ? 'linear-gradient(180deg, rgba(16, 13, 10, 0.56) 0%, rgba(16, 13, 10, 0.36) 50%, rgba(14, 11, 9, 0.68) 100%)'
              : 'radial-gradient(ellipse at 50% 42%, rgba(18, 15, 13, 0.08) 0%, rgba(18, 15, 13, 0.24) 64%, rgba(14, 11, 9, 0.56) 100%)',
        }}
      />

      {/* COMPACT TOP BAR: Coins (left), «جمشید موتوری» Brand Title (center), Live Chat + Global Mute (right) */}
      <header
        style={{
          paddingTop: 'calc(var(--safe-top) + 8px)',
          paddingLeft: 'calc(var(--safe-left) + 12px)',
          paddingRight: 'calc(var(--safe-right) + 12px)',
        }}
        className="relative z-20 flex items-center justify-between gap-2 shrink-0"
      >
        <div className="tehran-hud-chip flex items-center gap-1.5 rounded-full px-3 py-1.5 shrink-0">
          {coinAsset ? (
            <img
              src={coinAsset.url}
              alt=""
              draggable={false}
              className="w-4 h-4 sm:w-5 sm:h-5 object-contain shrink-0"
            />
          ) : (
            <span className="w-4 h-4 rounded-full bg-[#E8A938] shrink-0" />
          )}
          <span
            data-testid="garage-coins"
            className="text-xs sm:text-sm font-black text-[#FFF7E6] tabular-nums leading-none"
          >
            {formatPersianNumber(saveData.coins)}
          </span>
        </div>

        <div
          dir="rtl"
          className="tehran-hud-chip px-4 py-1.5 rounded-full text-center min-w-0 border border-[#F5B841]/45"
        >
          <h1
            data-testid="game-brand-title"
            className="text-sm sm:text-base font-black text-[#FFF7E6] leading-none whitespace-nowrap truncate"
          >
            {APP_STRINGS.brand.firstWord}{' '}
            <span className="text-[#F5B841]">{APP_STRINGS.brand.secondWord}</span>
          </h1>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="global-mute-btn"
            onClick={() => {
              onToggleSound();
            }}
            aria-label={
              saveData.soundMuted ? APP_STRINGS.hud.soundUnmute : APP_STRINGS.hud.soundMute
            }
            aria-pressed={saveData.soundMuted}
            className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl cursor-pointer transition-opacity hover:opacity-95 active:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8A938] shrink-0"
          >
            {saveData.soundMuted && uiSprites.btnSoundMuted ? (
              <img
                src={uiSprites.btnSoundMuted.url}
                alt=""
                draggable={false}
                className="w-full h-full object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.5)]"
              />
            ) : !saveData.soundMuted && uiSprites.btnSoundOn ? (
              <img
                src={uiSprites.btnSoundOn.url}
                alt=""
                draggable={false}
                className="w-full h-full object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.5)]"
              />
            ) : (
              <span className="tehran-frosted-card w-full h-full rounded-xl flex items-center justify-center text-[10px] font-bold text-[#FFF7E6]">
                {APP_STRINGS.hud.soundShort}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* MAIN CONTENT AREA */}
      <main
        style={{
          paddingLeft: 'calc(var(--safe-left) + 12px)',
          paddingRight: 'calc(var(--safe-right) + 12px)',
        }}
        className="relative z-10 flex-1 min-h-0 overflow-hidden flex flex-col items-center justify-center py-1 sm:py-2"
      >
        {activeTab === 'stage' ? (
          /* REDESIGNED ROAD SELECTION: Compact, Zero-Scroll on Mobile Portrait & Landscape */
          <section
            dir="rtl"
            aria-label={APP_STRINGS.roads.sectionTitle}
            data-testid="road-selection-section"
            className="w-full max-w-[300px] sm:max-w-[660px] lg:max-w-5xl max-h-full flex flex-col justify-center gap-1.5 sm:gap-2.5 lg:gap-3.5 min-h-0"
          >
            <div className="flex items-baseline justify-between gap-2 px-0.5 sm:px-1 shrink-0">
              <div>
                <h2 className="text-xs sm:text-base lg:text-xl font-black text-[#FFF7E6] drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]">
                  {APP_STRINGS.roads.sectionTitle}
                </h2>
                <p className="hidden lg:block text-xs font-medium text-[#EFE3CE]/85 mt-0.5 drop-shadow-[0_1px_3px_rgba(0,0,0,0.7)]">
                  {APP_STRINGS.roads.sectionHint}
                </p>
              </div>
              <span className="text-[10px] sm:text-xs font-extrabold text-[#F5B841] bg-[#1A1613]/82 border border-[#F5B841]/40 rounded-full px-2 sm:px-3 py-0.5 shrink-0">
                {currentStage.name}
              </span>
            </div>

            <div
              data-testid="road-cards-grid"
              className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 lg:gap-4 min-h-0 items-stretch"
            >
              {STAGE_LIST.map((stage) => {
                const playableId = stage.id as PlayableStageId;
                const selected = stage.id === saveData.selectedStage;
                const best = saveData.bestDistance[stage.id] ?? 0;

                return (
                  <button
                    key={stage.id}
                    type="button"
                    data-testid={`road-card-${stage.id}`}
                    onClick={() => handlePickStage(playableId)}
                    aria-pressed={selected}
                    className={`group relative rounded-2xl lg:rounded-3xl overflow-hidden text-right transition-all duration-200 cursor-pointer flex flex-col justify-between h-[clamp(104px,20dvh,132px)] sm:h-[clamp(152px,52dvh,220px)] lg:h-[clamp(260px,54dvh,460px)] bg-[#1A1613] border-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B841] ${
                      selected
                        ? 'border-[#F5B841] shadow-[0_10px_24px_rgba(0,0,0,0.58),0_0_0_2px_rgba(245,184,65,0.35)]'
                        : 'border-[#F5ECDA]/25 hover:border-[#F5ECDA]/60 opacity-92 hover:opacity-100 shadow-[0_8px_18px_rgba(0,0,0,0.45)]'
                    }`}
                  >
                    {/* High-Resolution Custom Iranian Environment Illustration */}
                    {stage.previewImageUrl ? (
                      <img
                        src={stage.previewImageUrl}
                        alt={stage.name}
                        draggable={false}
                        className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03] pointer-events-none"
                      />
                    ) : (
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{
                          background: `linear-gradient(180deg, ${stage.skyTop} 0%, ${stage.skyBottom} 100%)`,
                        }}
                      />
                    )}

                    {/* Clean Top & Bottom Readability Scrims */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(15,12,10,0.48) 0%, rgba(15,12,10,0.06) 36%, rgba(15,12,10,0.18) 58%, rgba(14,11,9,0.92) 100%)',
                      }}
                    />

                    {/* Card Top Metadata Row */}
                    <div className="relative z-10 p-1.5 sm:p-2.5 lg:p-4 flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#181411]/82 border border-[#F5ECDA]/25 px-1.5 sm:px-2 lg:px-2.5 py-0.5 text-[8px] sm:text-[10px] lg:text-xs font-bold text-[#F6EFE2]">
                        <MapPin className="w-2.5 h-2.5 lg:w-3 lg:h-3 text-[#F5B841]" />
                        <span>{stage.surfaceBadge}</span>
                      </span>

                      {selected ? (
                        <span className="inline-flex items-center gap-0.5 sm:gap-1 rounded-full bg-[#F5B841] text-[#1C1815] px-1.5 sm:px-2 lg:px-2.5 py-0.5 text-[8px] sm:text-[10px] lg:text-xs font-black shadow">
                          <Check className="w-2.5 h-2.5 lg:w-3.5 lg:h-3.5 stroke-[3]" />
                          <span>{APP_STRINGS.roads.selectedBadge}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-[#181411]/78 border border-[#F5ECDA]/25 px-1.5 sm:px-2 lg:px-2.5 py-0.5 text-[8px] sm:text-[10px] lg:text-xs font-bold text-[#EFE3CE]">
                          {stage.difficultyLabel}
                        </span>
                      )}
                    </div>

                    {/* Card Bottom Title, Atmospheric Description & Record Footer */}
                    <div className="relative z-10 p-2 sm:p-3 lg:p-5 flex flex-col gap-0.5 sm:gap-1 lg:gap-1.5 mt-auto">
                      <div className="flex items-end justify-between gap-1.5">
                        <h3 className="text-sm sm:text-lg lg:text-3xl font-black text-[#FFFDF7] leading-tight drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]">
                          {stage.name}
                        </h3>
                        <div className="inline-flex items-center gap-1 rounded-lg bg-[#16120F]/85 border border-[#F5B841]/35 px-1.5 sm:px-2 lg:px-2.5 py-0.5 shrink-0">
                          <Trophy className="w-2.5 h-2.5 sm:w-3 sm:h-3 lg:w-3.5 lg:h-3.5 text-[#F5B841]" />
                          <span className="text-[9px] sm:text-[10px] lg:text-xs font-extrabold text-[#FFF7E6] tabular-nums">
                            {best > 0
                              ? `${formatPersianNumber(best)} ${APP_STRINGS.roads.meterUnit}`
                              : APP_STRINGS.roads.noRecordYet}
                          </span>
                        </div>
                      </div>

                      <p className="text-[9px] sm:text-[11px] lg:text-sm font-medium text-[#EFE3CE]/92 leading-snug line-clamp-1 lg:line-clamp-2 drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]">
                        {stage.tagline}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ) : (
          /* GARAGE & UPGRADES VIEW: Clean Tehran Workshop Background + 4 Compact Upgrade Cards (No Bike/Character Preview) */
          <div className="w-full max-w-[300px] sm:max-w-[660px] lg:max-w-3xl flex flex-col items-center justify-end gap-1.5 sm:gap-2 mt-auto">
            <div dir="rtl" className="tehran-hud-chip px-3 sm:px-3.5 py-0.5 sm:py-1 rounded-full">
              <span className="text-[11px] sm:text-xs font-extrabold text-[#F5B841]">
                {APP_STRINGS.garage.titlePrefix} · {currentStage.name}
              </span>
            </div>

            <div
              dir="rtl"
              data-testid="garage-upgrade-grid"
              className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2.5 w-full"
            >
              {UPGRADE_LIST.map((item) => {
                const level = saveData.upgrades[item.key];
                const isMax = level >= MAX_UPGRADE_LEVEL;
                const cost = getUpgradeCost(level);
                const canAfford = !isMax && saveData.coins >= cost;
                const iconAsset = getUpgradeIconAsset(uiSprites, item.key);

                return (
                  <button
                    key={item.key}
                    type="button"
                    data-testid={`upgrade-card-${item.key}`}
                    onClick={() => canAfford && onBuyUpgrade(item.key)}
                    disabled={!canAfford}
                    aria-label={
                      isMax
                        ? `${item.label} ${APP_STRINGS.garage.maxLevel}`
                        : `ارتقا ${item.label} به سطح ${formatPersianNumber(level + 1)} با ${formatPersianNumber(cost)} ${APP_STRINGS.garage.coinUnit}`
                    }
                    className={`tehran-frosted-card group flex flex-col rounded-xl sm:rounded-2xl overflow-hidden text-right transition-all shadow-[0_8px_22px_rgba(0,0,0,0.46)] ${
                      canAfford
                        ? 'hover:!border-[#F5B841] hover:bg-[#2A2420]/88 cursor-pointer active:scale-[0.98]'
                        : 'opacity-85 cursor-not-allowed'
                    }`}
                  >
                    {/* Price Header */}
                    <div className="h-6 sm:h-8 px-1.5 sm:px-2 bg-[#1A1613]/72 border-b border-[#F5ECDA]/15 flex items-center justify-center gap-1">
                      {isMax ? (
                        <span className="text-[10px] sm:text-xs font-extrabold text-[#34D399]">
                          {APP_STRINGS.garage.maxBadge}
                        </span>
                      ) : (
                        <>
                          {coinAsset ? (
                            <img
                              src={coinAsset.url}
                              alt=""
                              draggable={false}
                              className="w-3 h-3 sm:w-4 sm:h-4 object-contain shrink-0"
                            />
                          ) : (
                            <span className="w-3 h-3 sm:w-4 sm:h-4 rounded-full bg-[#E8A938] shrink-0" />
                          )}
                          <span
                            className={`text-xs sm:text-sm font-black tabular-nums leading-none ${
                              canAfford ? 'text-[#FFF7E6]' : 'text-rose-300'
                            }`}
                          >
                            {formatPersianNumber(cost)}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Upgrade Icon + 10-Step Level Meter */}
                    <div className="relative flex items-center justify-between px-1.5 sm:px-2.5 pt-3 sm:pt-4 pb-1.5 sm:pb-2 flex-1">
                      <span className="absolute top-1 left-1.5 sm:left-2 text-[8px] sm:text-[9px] font-bold text-[#E6D9C2]/85 tabular-nums leading-none">
                        {formatPersianNumber(level)}/{formatPersianNumber(MAX_UPGRADE_LEVEL)}
                      </span>

                      <div
                        className="w-1.5 sm:w-2 h-11 sm:h-20 bg-[#14110F]/85 border border-[#F5ECDA]/25 rounded-full p-[1px] sm:p-[1.5px] flex flex-col-reverse gap-[1px] sm:gap-[1.5px] shrink-0"
                        aria-hidden="true"
                      >
                        {Array.from({ length: MAX_UPGRADE_LEVEL }, (_, idx) => {
                          const filled = idx < level;
                          return (
                            <div
                              key={idx}
                              className={`flex-1 rounded-full ${
                                filled
                                  ? idx >= 7
                                    ? 'bg-[#F5B841]'
                                    : 'bg-[#34D399]'
                                  : 'bg-[#2D2723]'
                              }`}
                            />
                          );
                        })}
                      </div>

                      <div className="flex-1 flex flex-col items-center justify-center pr-1 sm:pr-1.5">
                        {iconAsset ? (
                          <img
                            src={iconAsset.url}
                            alt=""
                            draggable={false}
                            className="w-8 h-8 sm:w-14 sm:h-14 object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.45)]"
                          />
                        ) : (
                          <div className="w-8 h-8 sm:w-11 sm:h-11 rounded-lg bg-[#2A2420]" />
                        )}
                        <div className="mt-0.5 sm:mt-1 text-[10px] sm:text-xs font-extrabold text-[#FFF7E6] leading-tight text-center">
                          {item.label}
                        </div>
                        <div className="text-[8px] sm:text-[9px] font-bold text-[#F5B841] tabular-nums">
                          {item.statLabel(level)}
                        </div>
                      </div>
                    </div>

                    {/* Action Strip */}
                    <div
                      className={`py-1 sm:py-1.5 px-1.5 sm:px-2 text-center border-t border-[#F5ECDA]/15 text-[9px] sm:text-[10px] font-extrabold ${
                        isMax
                          ? 'bg-[#14532D]/85 text-[#86EFAC]'
                          : canAfford
                            ? 'bg-[#E8A938]/92 text-[#1C1815]'
                            : 'bg-[#1D1916]/85 text-[#A89E8E]'
                      }`}
                    >
                      {isMax
                        ? APP_STRINGS.garage.maxLevel
                        : canAfford
                          ? APP_STRINGS.garage.upgradeAction
                          : APP_STRINGS.garage.notEnoughCoins}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* BOTTOM NAVIGATION DOCK */}
      <nav
        aria-label={APP_STRINGS.nav.ariaLabel}
        style={{
          paddingBottom: 'calc(var(--safe-bottom) + 8px)',
          paddingLeft: 'calc(var(--safe-left) + 12px)',
          paddingRight: 'calc(var(--safe-right) + 12px)',
        }}
        className="relative z-20 pt-1 sm:pt-1.5 flex items-center justify-center shrink-0"
      >
        <div className="flex items-center justify-center gap-2 sm:gap-2.5 w-full max-w-lg">
          <SpriteDockButton
            label={APP_STRINGS.nav.roadsTab}
            sprite={activeTab === 'stage' ? uiSprites.btnAccentGold : uiSprites.btnDarkFrosted}
            active={activeTab === 'stage'}
            ariaCurrent={activeTab === 'stage' ? 'page' : undefined}
            onClick={() => handleTabSwitch('stage')}
          />

          <SpriteDockButton
            label={APP_STRINGS.nav.garageTab}
            sprite={activeTab === 'tune' ? uiSprites.btnAccentGold : uiSprites.btnDarkFrosted}
            active={activeTab === 'tune'}
            ariaCurrent={activeTab === 'tune' ? 'page' : undefined}
            onClick={() => handleTabSwitch('tune')}
          />

          <SpriteDockButton
            label={APP_STRINGS.nav.startRun}
            sprite={uiSprites.btnPrimaryGreen}
            primary
            dataStart
            onClick={() => {
              getSharedAudioManager().playUiClick();
              onStartRun();
            }}
          />
        </div>
      </nav>
    </div>
  );
};
