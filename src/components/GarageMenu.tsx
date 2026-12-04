import React, { useEffect, useRef, useState } from 'react';
import { Trophy } from 'lucide-react';
import {
  getUpgradeCost,
  MAX_UPGRADE_LEVEL,
  STAGE_LIST,
  STAGES,
  UPGRADE_LIST,
  type SaveGameData,
  type StageId,
  type UpgradeKey,
} from '../physics/stages';
import { getSharedCustomMotoSprites } from '../assets/customSpriteLoader';
import {
  getSharedUiSprites,
  TEHRAN_GARAGE_BG_URL,
  type ExtractedSpriteAsset,
  type UiSpriteBundle,
} from '../assets/uiSpriteLoader';
import { formatPersianDecimal, formatPersianNumber } from '../utils/persian';

interface GarageMenuProps {
  saveData: SaveGameData;
  initialTab?: 'stage' | 'tune';
  onSelectStage: (stageId: StageId) => void;
  onBuyUpgrade: (key: UpgradeKey) => void;
  onStartRun: () => void;
  onToggleSound: () => void;
}

/**
 * Renders the lossless flood-fill-processed Jamshid + Motorcycle sprite
 * standing cleanly on the concrete workshop floor of the Tehran garage
 * with a soft contact shadow underneath both tires.
 */
const GroundedBikePreview: React.FC = () => {
  const spriteCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [spriteReady, setSpriteReady] = useState(false);

  useEffect(() => {
    const bundle = getSharedCustomMotoSprites();
    const draw = () => {
      const canvas = spriteCanvasRef.current;
      const src = bundle.combinedShowcaseCanvas;
      if (!canvas || !src) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const scale = Math.min(
        (canvas.width * 0.88) / src.width,
        (canvas.height * 0.90) / src.height
      );
      const dw = src.width * scale;
      const dh = src.height * scale;
      const dx = (canvas.width - dw) * 0.5;
      const dy = canvas.height * 0.96 - dh;

      ctx.save();
      const shadowY = canvas.height * 0.945;
      const grad = ctx.createRadialGradient(
        canvas.width * 0.5,
        shadowY,
        dw * 0.08,
        canvas.width * 0.5,
        shadowY,
        dw * 0.46
      );
      grad.addColorStop(0, 'rgba(10, 8, 6, 0.78)');
      grad.addColorStop(0.65, 'rgba(10, 8, 6, 0.42)');
      grad.addColorStop(1, 'rgba(10, 8, 6, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(canvas.width * 0.5, shadowY, dw * 0.45, dh * 0.068, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.drawImage(src, dx, dy, dw, dh);
      setSpriteReady(true);
    };
    const unsub = bundle.subscribe(draw);
    draw();
    return unsub;
  }, []);

  return (
    <div
      data-testid="garage-bike-preview"
      className="relative h-[clamp(108px,24dvh,250px)] w-auto aspect-[880/580] max-w-[82vw] shrink-0 pointer-events-none select-none"
    >
      <canvas
        ref={spriteCanvasRef}
        width={880}
        height={580}
        aria-label="پیش‌نمایش جمشید روی موتور سیکلت"
        className={`w-full h-full block transition-opacity duration-200 drop-shadow-[0_10px_22px_rgba(0,0,0,0.55)] ${
          spriteReady ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
};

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
    className={`relative h-[44px] sm:h-[54px] flex-1 min-w-0 ${
      primary ? 'max-w-[200px]' : 'max-w-[172px]'
    } flex items-center justify-center cursor-pointer transition-opacity hover:opacity-95 active:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8A938] rounded-xl`}
  >
    {sprite ? (
      <img
        src={sprite.url}
        alt=""
        draggable={false}
        className="absolute inset-0 w-full h-full object-fill pointer-events-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.55)]"
      />
    ) : (
      <span
        className={`absolute inset-0 rounded-xl border-[1.5px] ${
          primary
            ? 'bg-[#2E8B57] border-[#F5ECDA]/70'
            : active
              ? 'bg-[#D99B2E] border-[#F5ECDA]/80'
              : 'tehran-frosted-card'
        }`}
      />
    )}
    <span
      className={`relative z-10 text-xs sm:text-base font-black leading-none px-2 whitespace-nowrap truncate drop-shadow-[0_2px_3px_rgba(0,0,0,0.85)] ${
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
    const bundle = getSharedUiSprites();
    setUiSprites(bundle);
    return bundle.subscribe(() => {
      setUiSprites(bundle);
      setUiTick((n) => n + 1);
    });
  }, []);

  const currentStage = STAGES[saveData.selectedStage];
  const coinAsset = uiSprites.garageCoin ?? uiSprites.iconCoin;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        if ((e.target as HTMLElement | null)?.tagName === 'BUTTON') return;
        e.preventDefault();
        onStartRun();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onStartRun]);

  return (
    <div
      dir="ltr"
      data-testid="garage-screen"
      style={{
        backgroundImage: `url('${TEHRAN_GARAGE_BG_URL}')`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
      className="relative w-full h-full overflow-hidden flex flex-col justify-between select-none"
    >
      {/* Warm dark overlay & subtle edge vignette preserving Tehran garage posters, plates & samovar */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse at 50% 45%, rgba(18, 15, 13, 0.14) 0%, rgba(18, 15, 13, 0.28) 58%, rgba(14, 11, 9, 0.56) 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{ backgroundColor: 'rgba(18, 15, 13, 0.28)' }}
      />

      {/* TOP BAR: Coin Counter (left), Persian Title & Subtitle (center), Sound Toggle (right) */}
      <header
        style={{
          paddingTop: 'calc(var(--safe-top) + 10px)',
          paddingLeft: 'calc(var(--safe-left) + 12px)',
          paddingRight: 'calc(var(--safe-right) + 12px)',
        }}
        className="relative z-10 flex items-center justify-between gap-2 sm:gap-3 shrink-0"
      >
        <div className="tehran-frosted-card flex items-center gap-1.5 sm:gap-2.5 rounded-full px-2.5 sm:px-4 py-1 sm:py-1.5 shadow-[0_4px_14px_rgba(0,0,0,0.45)] shrink-0">
          {coinAsset ? (
            <img
              src={coinAsset.url}
              alt=""
              draggable={false}
              className="w-5 h-5 sm:w-7 sm:h-7 object-contain shrink-0"
            />
          ) : (
            <span className="w-5 h-5 sm:w-7 sm:h-7 rounded-full bg-[#E8A938] shrink-0" />
          )}
          <span
            data-testid="garage-coins"
            className="text-sm sm:text-xl font-black text-[#FFF7E6] tabular-nums leading-none drop-shadow-[0_2px_3px_rgba(0,0,0,0.75)]"
          >
            {formatPersianNumber(saveData.coins)}
          </span>
        </div>

        <div
          dir="rtl"
          className="tehran-frosted-card px-3 sm:px-5 py-1 sm:py-1.5 rounded-2xl shadow-[0_4px_16px_rgba(0,0,0,0.45)] text-center min-w-0"
        >
          <h1 className="text-sm sm:text-xl font-black text-[#FFF7E6] leading-tight whitespace-nowrap truncate">
            موتوربازی <span className="text-[#F5B841]">جمشید</span>
          </h1>
          <p className="hidden sm:block text-[11px] font-medium text-[#E6D9C2]/85 mt-0.5">
            گاراژ و تیونینگ موتور · آماده برای جاده
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleSound}
          aria-label={saveData.soundMuted ? 'وصل صدا' : 'قطع صدا'}
          className="w-9 h-9 sm:w-11 sm:h-11 flex items-center justify-center rounded-xl cursor-pointer transition-opacity hover:opacity-95 active:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E8A938] shrink-0"
        >
          {saveData.soundMuted && uiSprites.btnSoundMuted ? (
            <img
              src={uiSprites.btnSoundMuted.url}
              alt=""
              draggable={false}
              className="w-full h-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.5)]"
            />
          ) : !saveData.soundMuted && uiSprites.btnSoundOn ? (
            <img
              src={uiSprites.btnSoundOn.url}
              alt=""
              draggable={false}
              className="w-full h-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.5)]"
            />
          ) : (
            <span className="tehran-frosted-card w-full h-full rounded-xl flex items-center justify-center text-xs font-bold text-[#FFF7E6]">
              صدا
            </span>
          )}
        </button>
      </header>

      {/* MAIN CONTENT AREA (Scroll-safe on short Android landscape screens) */}
      <main
        style={{
          paddingLeft: 'calc(var(--safe-left) + 12px)',
          paddingRight: 'calc(var(--safe-right) + 12px)',
        }}
        className="relative z-10 flex-1 min-h-0 overflow-y-auto eng-scroll flex flex-col items-center justify-start sm:justify-end py-2"
      >
        {activeTab === 'stage' ? (
          <div className="w-full max-w-4xl flex flex-col items-center justify-end gap-2 sm:gap-3 my-auto">
            {/* Jamshid & Motorcycle standing directly on the Tehran garage concrete floor */}
            <div className="flex flex-col items-center justify-end">
              <GroundedBikePreview />
            </div>

            <div dir="rtl" className="text-xs sm:text-sm font-extrabold text-[#F5B841] drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">
              انتخاب مسیر و جاده
            </div>

            {/* 3 Frosted-Glass Persian Stage Selector Cards */}
            <div dir="rtl" className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3.5 w-full max-w-3xl">
              {STAGE_LIST.map((stage) => {
                const selected = stage.id === saveData.selectedStage;
                const best = saveData.bestDistance[stage.id] ?? 0;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => onSelectStage(stage.id)}
                    aria-pressed={selected}
                    className={`tehran-frosted-card group relative rounded-2xl text-right overflow-hidden transition-all cursor-pointer flex flex-col ${
                      selected
                        ? '!border-[#F5B841] ring-2 ring-[#F5B841]/40 shadow-[0_8px_24px_rgba(0,0,0,0.55)]'
                        : 'hover:!border-[#F5ECDA]/70 shadow-[0_6px_16px_rgba(0,0,0,0.42)]'
                    }`}
                  >
                    <div
                      className="h-10 sm:h-11 relative overflow-hidden border-b border-[#F5ECDA]/20"
                      style={{
                        background: `linear-gradient(180deg, ${stage.skyTop} 0%, ${stage.skyBottom} 100%)`,
                      }}
                    >
                      <svg
                        viewBox="0 0 200 54"
                        preserveAspectRatio="none"
                        className="w-full h-full block"
                        aria-hidden="true"
                      >
                        <path d="M0 36 Q50 22 100 34 T200 28 L200 54 L0 54 Z" fill={stage.soilColor} />
                        <path
                          d="M0 36 Q50 22 100 34 T200 28 L200 36 Q150 42 100 40 T0 42 Z"
                          fill={stage.surfaceColor}
                          stroke={stage.surfaceOutline}
                          strokeWidth="2.4"
                        />
                      </svg>
                      {best > 0 && (
                        <div className="absolute top-1.5 left-1.5 flex items-center gap-1 bg-[#1C1815]/90 border border-[#F5ECDA]/30 rounded-full px-2 py-0.5 text-[11px] font-bold text-[#F5B841] tabular-nums">
                          <Trophy className="w-3 h-3" />
                          <span>رکورد: {formatPersianNumber(best)} متر</span>
                        </div>
                      )}
                    </div>

                    <div className="px-3 py-2.5 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-base sm:text-lg font-extrabold text-[#FFF7E6] leading-tight">
                            {stage.name}
                          </span>
                          <span className="text-[10px] font-semibold text-[#F5B841] tabular-nums shrink-0">
                            جاذبه {formatPersianDecimal(stage.gravity, 1)}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-[#E6D9C2]/80 leading-snug line-clamp-1">
                          {stage.tagline}
                        </p>
                      </div>

                      <div className="mt-2 pt-1.5 border-t border-[#F5ECDA]/15 flex items-center justify-between text-[11px] font-bold">
                        <span className={selected ? 'text-[#F5B841]' : 'text-[#E6D9C2]/75'}>
                          {selected ? 'انتخاب شده' : 'انتخاب مسیر'}
                        </span>
                        <span className="text-[#E6D9C2]/70 tabular-nums">
                          رکورد: {formatPersianNumber(best)} متر
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          /* TUNE VIEW: 4 Symmetrically Centered Persian Frosted-Glass Upgrade Cards */
          <div className="w-full max-w-4xl flex flex-col items-center justify-center gap-4 my-auto">
            <div dir="rtl" className="tehran-frosted-card px-5 py-1.5 rounded-full">
              <span className="text-sm sm:text-base font-extrabold text-[#F5B841]">
                گاراژ و ارتقا • مسیر فعلی: {currentStage.name}
              </span>
            </div>

            <div
              dir="rtl"
              data-testid="garage-upgrade-grid"
              className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-5 w-full"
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
                        ? `${item.label} حداکثر سطح`
                        : `ارتقا ${item.label} به سطح ${formatPersianNumber(level + 1)} با ${formatPersianNumber(cost)} سکه`
                    }
                    className={`tehran-frosted-card group flex flex-col rounded-2xl overflow-hidden text-right transition-all shadow-[0_10px_28px_rgba(0,0,0,0.48)] ${
                      canAfford
                        ? 'hover:!border-[#F5B841] hover:bg-[#2A2420]/85 cursor-pointer'
                        : 'opacity-85 cursor-not-allowed'
                    }`}
                  >
                    {/* Top Price Header */}
                    <div className="h-11 px-3 bg-[#1A1613]/65 border-b border-[#F5ECDA]/20 flex items-center justify-center gap-1.5">
                      {isMax ? (
                        <span className="text-base font-extrabold text-[#34D399]">
                          حداکثر سطح
                        </span>
                      ) : (
                        <>
                          {coinAsset ? (
                            <img
                              src={coinAsset.url}
                              alt=""
                              draggable={false}
                              className="w-5 h-5 object-contain shrink-0"
                            />
                          ) : (
                            <span className="w-5 h-5 rounded-full bg-[#E8A938] shrink-0" />
                          )}
                          <span
                            className={`text-xl font-black tabular-nums leading-none min-w-[54px] text-center ${
                              canAfford ? 'text-[#FFF7E6]' : 'text-rose-300'
                            }`}
                          >
                            {formatPersianNumber(cost)}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Extracted Upgrade Icon + Vertical 10-Step Level Meter */}
                    <div className="relative flex items-center justify-between px-3.5 pt-6 pb-4 flex-1">
                      <span className="absolute top-2 left-3 text-[11px] font-bold text-[#E6D9C2]/90 bg-[#14110F]/70 border border-[#F5ECDA]/20 rounded-full px-2 py-0.5 tabular-nums leading-none">
                        سطح {formatPersianNumber(level)} از {formatPersianNumber(MAX_UPGRADE_LEVEL)}
                      </span>

                      <div
                        className="w-3 h-28 sm:h-32 bg-[#14110F]/85 border border-[#F5ECDA]/25 rounded-full p-[2px] flex flex-col-reverse gap-[2px] shrink-0"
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

                      <div className="flex-1 flex flex-col items-center justify-center pr-2 pt-2">
                        {iconAsset ? (
                          <img
                            src={iconAsset.url}
                            alt=""
                            draggable={false}
                            className="w-20 h-20 sm:w-22 sm:h-22 object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.45)]"
                          />
                        ) : (
                          <div className="w-20 h-20 rounded-xl bg-[#2A2420]" />
                        )}
                        <div className="mt-2 text-base font-extrabold text-[#FFF7E6] leading-tight text-center">
                          {item.label}
                        </div>
                        <div className="mt-1 text-[11px] font-bold text-[#F5B841] tabular-nums">
                          {item.statLabel(level)}
                        </div>
                      </div>
                    </div>

                    {/* Bottom Action Strip */}
                    <div
                      className={`py-2 px-2.5 text-center border-t border-[#F5ECDA]/20 text-xs font-extrabold ${
                        isMax
                          ? 'bg-[#14532D]/85 text-[#86EFAC]'
                          : canAfford
                            ? 'bg-[#E8A938]/90 text-[#1C1815]'
                            : 'bg-[#1D1916]/85 text-[#A89E8E]'
                      }`}
                    >
                      {isMax ? 'حداکثر سطح' : canAfford ? 'ارتقا' : 'سکه ناکافی'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* BOTTOM MENU DOCK using responsive flex sizing & safe-area bottom inset */}
      <nav
        aria-label="منوی گاراژ"
        style={{
          paddingBottom: 'calc(var(--safe-bottom) + 12px)',
          paddingLeft: 'calc(var(--safe-left) + 12px)',
          paddingRight: 'calc(var(--safe-right) + 12px)',
        }}
        className="relative z-10 pt-2 flex items-center justify-center shrink-0"
      >
        <div className="flex items-center justify-center gap-2 sm:gap-3.5 w-full max-w-xl">
          <SpriteDockButton
            label="انتخاب جاده"
            sprite={activeTab === 'stage' ? uiSprites.btnAccentGold : uiSprites.btnDarkFrosted}
            active={activeTab === 'stage'}
            ariaCurrent={activeTab === 'stage' ? 'page' : undefined}
            onClick={() => setActiveTab('stage')}
          />

          <SpriteDockButton
            label="گاراژ و ارتقا"
            sprite={activeTab === 'tune' ? uiSprites.btnAccentGold : uiSprites.btnDarkFrosted}
            active={activeTab === 'tune'}
            ariaCurrent={activeTab === 'tune' ? 'page' : undefined}
            onClick={() => setActiveTab('tune')}
          />

          <SpriteDockButton
            label="شروع حرکت"
            sprite={uiSprites.btnPrimaryGreen}
            primary
            dataStart
            onClick={onStartRun}
          />
        </div>
      </nav>
    </div>
  );
};
