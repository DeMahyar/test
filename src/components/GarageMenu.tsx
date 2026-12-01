import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX, Trophy } from 'lucide-react';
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

interface GarageMenuProps {
  saveData: SaveGameData;
  initialTab?: 'stage' | 'tune';
  onSelectStage: (stageId: StageId) => void;
  onBuyUpgrade: (key: UpgradeKey) => void;
  onStartRun: () => void;
  onToggleSound: () => void;
}

const CoinIcon: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
    <circle cx="16" cy="16" r="14" fill="#FACC15" stroke="#11161E" strokeWidth="2.6" />
    <circle cx="16" cy="16" r="10" fill="#EAB308" stroke="#CA8A04" strokeWidth="1.5" />
    <polygon
      points="16,8 18.2,13 23.5,13.5 19.4,17.1 20.6,22.4 16,19.6 11.4,22.4 12.6,17.1 8.5,13.5 13.8,13"
      fill="#FEF08A"
      stroke="#B45309"
      strokeWidth="0.9"
      strokeLinejoin="round"
    />
  </svg>
);

const UpgradePartArt: React.FC<{ kind: UpgradeKey }> = ({ kind }) => {
  if (kind === 'engine') {
    return (
      <svg viewBox="0 0 96 96" className="w-20 h-20 sm:w-24 sm:h-24 drop-shadow-[0_3px_2px_rgba(0,0,0,0.45)]" aria-hidden="true">
        {/* Twin crossed V-pistons matching Screenshot 1 */}
        <g transform="rotate(-38 48 48)">
          <rect x="42" y="34" width="12" height="44" rx="4" fill="#94A3B8" stroke="#11161E" strokeWidth="3" />
          <circle cx="48" cy="72" r="9" fill="#CBD5E1" stroke="#11161E" strokeWidth="3" />
          <circle cx="48" cy="72" r="4" fill="#475569" stroke="#11161E" strokeWidth="2" />
          <rect x="31" y="14" width="34" height="26" rx="5" fill="#CBD5E1" stroke="#11161E" strokeWidth="3" />
          <line x1="33" y1="22" x2="63" y2="22" stroke="#475569" strokeWidth="2.5" />
          <line x1="33" y1="28" x2="63" y2="28" stroke="#475569" strokeWidth="2.5" />
        </g>
        <g transform="rotate(38 48 48)">
          <rect x="42" y="34" width="12" height="44" rx="4" fill="#B0C4DE" stroke="#11161E" strokeWidth="3" />
          <circle cx="48" cy="72" r="9" fill="#E2E8F0" stroke="#11161E" strokeWidth="3" />
          <circle cx="48" cy="72" r="4" fill="#475569" stroke="#11161E" strokeWidth="2" />
          <rect x="31" y="14" width="34" height="26" rx="5" fill="#E2E8F0" stroke="#11161E" strokeWidth="3" />
          <line x1="33" y1="22" x2="63" y2="22" stroke="#475569" strokeWidth="2.5" />
          <line x1="33" y1="28" x2="63" y2="28" stroke="#475569" strokeWidth="2.5" />
        </g>
      </svg>
    );
  }
  if (kind === 'suspension') {
    return (
      <svg viewBox="0 0 96 96" className="w-20 h-20 sm:w-24 sm:h-24 drop-shadow-[0_3px_2px_rgba(0,0,0,0.45)]" aria-hidden="true">
        {/* Diagonal orange coil-over shock matching Screenshot 1 */}
        <g transform="rotate(42 48 48)">
          <rect x="42" y="12" width="12" height="72" rx="4" fill="#CBD5E1" stroke="#11161E" strokeWidth="3" />
          <circle cx="48" cy="14" r="7" fill="#94A3B8" stroke="#11161E" strokeWidth="3" />
          <circle cx="48" cy="14" r="2.8" fill="#1E293B" />
          <circle cx="48" cy="82" r="7" fill="#94A3B8" stroke="#11161E" strokeWidth="3" />
          <circle cx="48" cy="82" r="2.8" fill="#1E293B" />
          {[24, 34, 44, 54, 64].map((y) => (
            <rect
              key={y}
              x="29"
              y={y}
              width="38"
              height="8"
              rx="4"
              transform={`rotate(-12 48 ${y + 4})`}
              fill="#F97316"
              stroke="#11161E"
              strokeWidth="2.8"
            />
          ))}
        </g>
      </svg>
    );
  }
  if (kind === 'tires') {
    return (
      <svg viewBox="0 0 96 96" className="w-20 h-20 sm:w-24 sm:h-24 drop-shadow-[0_3px_2px_rgba(0,0,0,0.45)]" aria-hidden="true">
        {/* Stacked chunky cartoon tires matching Screenshot 1 */}
        <ellipse cx="42" cy="64" rx="26" ry="15" fill="#475569" stroke="#11161E" strokeWidth="3.2" />
        <ellipse cx="42" cy="56" rx="26" ry="14" fill="#64748B" stroke="#11161E" strokeWidth="3.2" />
        <ellipse cx="42" cy="56" rx="13" ry="6.5" fill="#334155" stroke="#11161E" strokeWidth="2.4" />
        <ellipse cx="42" cy="40" rx="24" ry="13" fill="#475569" stroke="#11161E" strokeWidth="3.2" />
        <ellipse cx="42" cy="34" rx="24" ry="12" fill="#64748B" stroke="#11161E" strokeWidth="3.2" />
        <ellipse cx="42" cy="34" rx="11" ry="5" fill="#334155" stroke="#11161E" strokeWidth="2.2" />
        {/* Standing knobby front tire */}
        <ellipse cx="64" cy="56" rx="18" ry="26" fill="#475569" stroke="#11161E" strokeWidth="3.2" />
        <ellipse cx="67" cy="56" rx="13" ry="22" fill="#64748B" stroke="#11161E" strokeWidth="2.6" />
        <ellipse cx="67" cy="56" rx="6" ry="11" fill="#1E293B" stroke="#11161E" strokeWidth="2.4" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 96 96" className="w-20 h-20 sm:w-24 sm:h-24 drop-shadow-[0_3px_2px_rgba(0,0,0,0.45)]" aria-hidden="true">
      {/* Drivetrain / Balance gyro chassis matching Screenshot 1's 4th card */}
      <g transform="rotate(-24 48 48)">
        <line x1="22" y1="24" x2="74" y2="24" stroke="#11161E" strokeWidth="8" strokeLinecap="round" />
        <line x1="22" y1="24" x2="74" y2="24" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" />
        <line x1="22" y1="72" x2="74" y2="72" stroke="#11161E" strokeWidth="8" strokeLinecap="round" />
        <line x1="22" y1="72" x2="74" y2="72" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" />
        <line x1="48" y1="24" x2="48" y2="72" stroke="#11161E" strokeWidth="8" />
        <line x1="48" y1="24" x2="48" y2="72" stroke="#94A3B8" strokeWidth="4" />
        <rect x="14" y="14" width="16" height="22" rx="5" fill="#64748B" stroke="#11161E" strokeWidth="3" />
        <rect x="66" y="14" width="16" height="22" rx="5" fill="#64748B" stroke="#11161E" strokeWidth="3" />
        <rect x="14" y="60" width="16" height="22" rx="5" fill="#64748B" stroke="#11161E" strokeWidth="3" />
        <rect x="66" y="60" width="16" height="22" rx="5" fill="#64748B" stroke="#11161E" strokeWidth="3" />
        <circle cx="48" cy="48" r="10" fill="#EF4444" stroke="#11161E" strokeWidth="3" />
        <circle cx="48" cy="48" r="4.5" fill="#1E293B" />
      </g>
    </svg>
  );
};

const MotocrossShowcaseArt: React.FC<{ stageId: StageId }> = ({ stageId }) => {
  const stage = STAGES[stageId];
  return (
    <svg viewBox="0 0 360 190" className="w-full h-full block" aria-hidden="true">
      <defs>
        <linearGradient id={`hero-sky-${stageId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stage.skyTop} />
          <stop offset="100%" stopColor={stage.skyBottom} />
        </linearGradient>
      </defs>
      <rect width="360" height="190" fill={`url(#hero-sky-${stageId})`} />

      {stage.isSpace ? (
        <>
          <circle cx="44" cy="34" r="1.8" fill="#FFFFFF" opacity="0.85" />
          <circle cx="110" cy="24" r="1.4" fill="#FFFFFF" opacity="0.7" />
          <circle cx="295" cy="40" r="22" fill="#2563EB" stroke="#93C5FD" strokeWidth="2" />
          <path d="M286 30 Q296 28 304 35 Q300 45 289 44 Z" fill="#4ADE80" opacity="0.85" />
          <circle cx="232" cy="28" r="1.6" fill="#FFFFFF" opacity="0.8" />
        </>
      ) : (
        <>
          <g fill="#FFFFFF" opacity="0.85">
            <ellipse cx="72" cy="42" rx="28" ry="11" />
            <ellipse cx="90" cy="38" rx="18" ry="10" />
            <ellipse cx="275" cy="36" rx="24" ry="9" />
            <ellipse cx="294" cy="33" rx="16" ry="8" />
          </g>
          <path d="M0 132 Q80 95 170 120 T360 112 L360 190 L0 190 Z" fill={stage.farHillColor} opacity="0.65" />
        </>
      )}

      {/* Ground */}
      <path d="M0 144 Q90 134 180 144 T360 138 L360 190 L0 190 Z" fill={stage.soilColor} />
      <circle cx="46" cy="170" r="11" fill={stage.soilPebbleColor} opacity="0.65" />
      <circle cx="128" cy="176" r="14" fill={stage.soilPebbleColor} opacity="0.6" />
      <circle cx="238" cy="170" r="12" fill={stage.soilPebbleColor} opacity="0.65" />
      <circle cx="320" cy="174" r="13" fill={stage.soilPebbleColor} opacity="0.6" />
      <path
        d="M0 144 Q90 134 180 144 T360 138 L360 156 Q270 162 180 157 T0 158 Z"
        fill={stage.surfaceColor}
        stroke={stage.surfaceOutline}
        strokeWidth="3.2"
      />

      {/* Cartoon Blue Motocross Bike + Red-Cap Driver matching Screenshot 3 & Gameplay */}
      <g transform="translate(180, 118)">
        {/* Rear Wheel */}
        <circle cx="-46" cy="16" r="24" fill="#1E293B" stroke="#11161E" strokeWidth="4" />
        <circle cx="-46" cy="16" r="14" fill="#94A3B8" stroke="#11161E" strokeWidth="2.5" />
        <circle cx="-46" cy="16" r="5" fill="#F59E0B" stroke="#11161E" strokeWidth="2" />
        {/* Front Wheel */}
        <circle cx="54" cy="16" r="24" fill="#1E293B" stroke="#11161E" strokeWidth="4" />
        <circle cx="54" cy="16" r="14" fill="#94A3B8" stroke="#11161E" strokeWidth="2.5" />
        <circle cx="54" cy="16" r="5" fill="#E2E8F0" stroke="#11161E" strokeWidth="2" />

        {/* Rear Swingarm & Orange Monoshock */}
        <line x1="-46" y1="16" x2="-8" y2="8" stroke="#CBD5E1" strokeWidth="7" strokeLinecap="round" />
        <line x1="-46" y1="16" x2="-8" y2="8" stroke="#11161E" strokeWidth="2" strokeLinecap="round" />
        <line x1="-26" y1="10" x2="-20" y2="-16" stroke="#F97316" strokeWidth="7" strokeDasharray="3 2" />

        {/* Front Telescopic Fork */}
        <line x1="54" y1="16" x2="28" y2="-28" stroke="#E2E8F0" strokeWidth="7" strokeLinecap="round" />
        <line x1="39" y1="-10" x2="31" y2="-23" stroke="#22C55E" strokeWidth="6" strokeDasharray="3 2" />

        {/* Engine & Exhaust */}
        <rect x="-18" y="-8" width="28" height="22" rx="4" fill="#64748B" stroke="#11161E" strokeWidth="3" />
        <path d="M-16 2 L-54 -8 L-58 -2 L-20 8 Z" fill="#94A3B8" stroke="#11161E" strokeWidth="2.6" />

        {/* Blue Motocross Body & Fenders */}
        <path
          d="M-54 -18 L-10 -22 L12 -30 L34 -24 L42 -14 L10 -12 L-16 -10 Z"
          fill="#0EA5E9"
          stroke="#11161E"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <path d="M26 -14 Q48 -18 68 -8 Q52 -8 32 -6 Z" fill="#38BDF8" stroke="#11161E" strokeWidth="2.8" />
        <path d="M-38 -20 Q-16 -16 4 -24 L-4 -14 Q-20 -10 -38 -14 Z" fill="#1E293B" stroke="#11161E" strokeWidth="2.6" />

        {/* Driver (Red Shirt, Blue Jeans, Red Cap) */}
        <path d="M-18 -20 L2 -8 L-6 14" fill="none" stroke="#1D4ED8" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M-18 -20 L2 -8 L-6 14" fill="none" stroke="#11161E" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="-27" y="-54" width="18" height="34" rx="8" fill="#DC2626" stroke="#11161E" strokeWidth="3" />
        <path d="M-14 -44 L4 -36 L24 -32" fill="none" stroke="#EF4444" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="25" cy="-32" r="4.5" fill="#11161E" />
        {/* Head + Red Cap */}
        <circle cx="-14" cy="-68" r="13" fill="#FDBA8C" stroke="#11161E" strokeWidth="3" />
        <circle cx="-8" cy="-70" r="2.2" fill="#11161E" />
        <path d="M-28 -71 A14 14 0 0 1 -1 -72 L10 -68 L-1 -66 Z" fill="#DC2626" stroke="#11161E" strokeWidth="3" strokeLinejoin="round" />
      </g>
    </svg>
  );
};

export const GarageMenu: React.FC<GarageMenuProps> = ({
  saveData,
  initialTab = 'stage',
  onSelectStage,
  onBuyUpgrade,
  onStartRun,
  onToggleSound,
}) => {
  const [activeTab, setActiveTab] = useState<'stage' | 'tune'>(initialTab);
  const currentStage = STAGES[saveData.selectedStage];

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
    <div className="relative w-full h-full garage-backdrop overflow-hidden flex flex-col justify-between select-none">
      {/* Subtle angled geometric background grid matching Screenshots 1 & 3 */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none opacity-15"
        aria-hidden="true"
        preserveAspectRatio="none"
      >
        <defs>
          <pattern id="garage-grid" width="64" height="64" patternUnits="userSpaceOnUse" patternTransform="rotate(-14)">
            <rect width="64" height="64" fill="none" stroke="#94A3B8" strokeWidth="1.5" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#garage-grid)" />
      </svg>

      {/* Dark silhouette terrain ridge at bottom */}
      <svg
        viewBox="0 0 1440 200"
        preserveAspectRatio="none"
        className="absolute bottom-0 inset-x-0 w-full h-36 pointer-events-none opacity-60"
        aria-hidden="true"
      >
        <path
          d="M0 110 L110 75 L230 98 L360 120 L520 132 L760 145 L1080 122 L1260 88 L1440 62 L1440 200 L0 200 Z"
          fill="#070B13"
        />
      </svg>

      {/* Top HUD Bar: Coin Counter (left), Title (center), Sound + Dev wrench (right) */}
      <div className="relative z-10 flex items-center justify-between px-4 sm:px-7 pt-4">
        <div className="flex items-center gap-2.5 bg-[#0D1524]/90 border-2 border-[#11161E] rounded-lg px-3.5 py-1.5 shadow-[0_3px_0_#070A10]">
          <CoinIcon className="w-7 h-7 shrink-0" />
          <span
            data-testid="garage-coins"
            className="arcade-stroke text-2xl sm:text-3xl font-extrabold tracking-wide text-white tabular-nums leading-none"
          >
            {saveData.coins.toLocaleString()}
          </span>
        </div>

        <h1 className="arcade-stroke text-3xl sm:text-5xl font-black uppercase tracking-wider text-white leading-none text-center">
          HILL MOTO <span className="text-[#FACC15]">CLIMB</span>
        </h1>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={saveData.soundMuted ? 'Unmute Sound' : 'Mute Sound'}
            className="h-10 w-10 inline-flex items-center justify-center rounded-lg bg-[#253348] hover:bg-[#31445F] border-2 border-[#11161E] text-white shadow-[0_3px_0_#070A10] active:translate-y-0.5 cursor-pointer"
          >
            {saveData.soundMuted ? <VolumeX className="w-5 h-5 text-slate-400" /> : <Volume2 className="w-5 h-5 text-[#FACC15]" />}
          </button>
        </div>
      </div>

      {/* Main Spotlight Center Stage */}
      <main className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center px-4 sm:px-8 py-2">
        {activeTab === 'stage' ? (
          <div className="w-full max-w-5xl flex flex-col items-center gap-4 sm:gap-5">
            {/* Hero Spotlight Showcase Frame matching Screenshot 3 */}
            <div className="flex flex-col items-center">
              <div className="arcade-stroke-sm text-lg sm:text-xl font-extrabold uppercase tracking-widest text-white mb-1.5">
                MOTOCROSS BIKE · {currentStage.name}
              </div>
              <div className="w-[310px] sm:w-[440px] h-[168px] sm:h-[224px] rounded-md border-[4px] border-white shadow-[0_0_0_3px_#11161E,0_14px_30px_rgba(0,0,0,0.65)] overflow-hidden bg-sky-400">
                <MotocrossShowcaseArt stageId={saveData.selectedStage} />
              </div>
            </div>

            {/* 3 Stage Selector Cards (Countryside, Desert, Moon) */}
            <div className="grid grid-cols-3 gap-3 sm:gap-4 w-full max-w-3xl">
              {STAGE_LIST.map((stage) => {
                const selected = stage.id === saveData.selectedStage;
                const best = saveData.bestDistance[stage.id] ?? 0;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => onSelectStage(stage.id)}
                    aria-pressed={selected}
                    className={`group relative rounded-md border-[3px] text-left overflow-hidden transition-transform cursor-pointer ${
                      selected
                        ? 'border-[#FACC15] bg-[#1D3048] -translate-y-1 shadow-[0_6px_0_#0A0F18,0_0_20px_rgba(250,204,21,0.28)]'
                        : 'border-[#11161E] bg-[#182436] hover:bg-[#1F2F46] shadow-[0_4px_0_#0A0F18]'
                    }`}
                  >
                    {/* Mini stage sky & terrain preview strip */}
                    <div
                      className="h-14 sm:h-16 relative overflow-hidden border-b-2 border-[#11161E]"
                      style={{
                        background: `linear-gradient(180deg, ${stage.skyTop} 0%, ${stage.skyBottom} 100%)`,
                      }}
                    >
                      <svg viewBox="0 0 200 64" preserveAspectRatio="none" className="w-full h-full block" aria-hidden="true">
                        <path
                          d="M0 44 Q50 28 100 42 T200 36 L200 64 L0 64 Z"
                          fill={stage.soilColor}
                        />
                        <path
                          d="M0 44 Q50 28 100 42 T200 36 L200 44 Q150 50 100 48 T0 50 Z"
                          fill={stage.surfaceColor}
                          stroke={stage.surfaceOutline}
                          strokeWidth="2.5"
                        />
                      </svg>
                      {best > 0 && (
                        <div className="absolute top-1.5 right-1.5 flex items-center gap-1 bg-[#0B121D]/90 border border-[#11161E] rounded px-1.5 py-0.5 text-[11px] font-bold text-[#FACC15] tabular-nums">
                          <Trophy className="w-3 h-3" />
                          {best}m
                        </div>
                      )}
                    </div>

                    <div className="p-2.5 sm:p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="arcade-stroke-sm text-lg sm:text-xl font-extrabold uppercase tracking-wide text-white leading-none">
                          {stage.name}
                        </span>
                        <span className="text-[11px] font-mono font-semibold text-sky-300 tabular-nums">
                          {stage.gravity.toFixed(1)} m/s²
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] sm:text-xs text-slate-300 leading-snug line-clamp-2">
                        {stage.tagline}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          /* TUNE GARAGE VIEW — 4 Chunky Upgrade Cards matching Screenshot 1 */
          <div className="w-full max-w-4xl flex flex-col items-center gap-3">
            <div className="arcade-stroke-sm text-xl sm:text-2xl font-extrabold uppercase tracking-wider text-sky-200">
              GARAGE UPGRADES · TUNED DIRECTLY INTO BOX2D PHYSICS
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5 w-full">
              {UPGRADE_LIST.map((item) => {
                const level = saveData.upgrades[item.key];
                const isMax = level >= MAX_UPGRADE_LEVEL;
                const cost = getUpgradeCost(level);
                const canAfford = !isMax && saveData.coins >= cost;

                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => canAfford && onBuyUpgrade(item.key)}
                    disabled={!canAfford}
                    aria-label={
                      isMax
                        ? `${item.label} Max Level`
                        : `Upgrade ${item.label} to level ${level + 1} for ${cost} coins`
                    }
                    className={`group flex flex-col rounded-md border-[3px] border-[#11161E] overflow-hidden text-left transition-transform shadow-[0_6px_0_#0A0F18] ${
                      canAfford
                        ? 'bg-[#4E6172] hover:bg-[#5B7184] hover:-translate-y-1 active:translate-y-0.5 cursor-pointer'
                        : 'bg-[#3C4B59] opacity-90 cursor-not-allowed'
                    }`}
                  >
                    {/* Top Price Bar matching Screenshot 1 */}
                    <div className="h-11 px-3 bg-[#364452] border-b-[3px] border-[#11161E] flex items-center justify-center gap-1.5">
                      {isMax ? (
                        <span className="arcade-stroke-sm text-xl font-extrabold uppercase tracking-wider text-[#4ADE80]">
                          MAXED
                        </span>
                      ) : (
                        <>
                          <CoinIcon className="w-5 h-5 shrink-0" />
                          <span
                            className={`arcade-stroke-sm text-2xl font-extrabold tabular-nums leading-none ${
                              canAfford ? 'text-white' : 'text-rose-300'
                            }`}
                          >
                            {cost.toLocaleString()}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Center Graphic + Left 10-Step Level Meter matching Screenshot 1 */}
                    <div className="relative flex items-center justify-between px-3 py-3 sm:py-4 flex-1 bg-gradient-to-b from-[#556B7D] to-[#415362]">
                      {/* Vertical segmented level bar */}
                      <div
                        className="w-3.5 h-28 sm:h-32 bg-[#17202A] border-2 border-[#11161E] rounded-sm p-[2px] flex flex-col-reverse gap-[2px] shrink-0"
                        aria-hidden="true"
                      >
                        {Array.from({ length: MAX_UPGRADE_LEVEL }, (_, idx) => {
                          const filled = idx < level;
                          return (
                            <div
                              key={idx}
                              className={`flex-1 rounded-[1px] ${
                                filled
                                  ? idx >= 7
                                    ? 'bg-[#FACC15]'
                                    : 'bg-[#38BDF8]'
                                  : 'bg-[#263240]'
                              }`}
                            />
                          );
                        })}
                      </div>

                      {/* Illustrated Upgrade Component */}
                      <div className="flex-1 flex flex-col items-center justify-center pl-2">
                        <UpgradePartArt kind={item.key} />
                        <div className="mt-1 arcade-stroke-sm text-lg sm:text-xl font-extrabold uppercase tracking-wide text-white leading-none">
                          {item.label}
                        </div>
                        <div className="mt-1 text-[11px] font-mono font-semibold text-sky-200 tabular-nums">
                          {item.statLabel(level)}
                        </div>
                      </div>

                      {/* Bottom-right Level Counter (1/10) */}
                      <span className="absolute bottom-1.5 right-2.5 arcade-stroke-sm text-base font-extrabold text-white tabular-nums">
                        {level}/{MAX_UPGRADE_LEVEL}
                      </span>
                    </div>

                    {/* Bottom Action Strip */}
                    <div
                      className={`py-1.5 px-2.5 text-center border-t-2 border-[#11161E] text-xs font-bold uppercase tracking-wider ${
                        isMax
                          ? 'bg-[#166534] text-emerald-200'
                          : canAfford
                            ? 'bg-[#22C55E] text-[#052E16]'
                            : 'bg-[#2A3542] text-slate-400'
                      }`}
                    >
                      {isMax ? 'Max Level' : canAfford ? 'Tap to Upgrade' : 'Need More Coins'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* Bottom Chunky Beveled Navigation Dock matching Screenshots 1 & 3 */}
      <nav
        aria-label="Garage Navigation"
        className="relative z-10 pb-5 sm:pb-7 px-4 flex items-center justify-center"
      >
        <div className="inline-flex items-stretch border-[3px] border-[#11161E] rounded-md shadow-[0_7px_0_#070B13] overflow-hidden bg-[#11161E] gap-[3px]">
          <button
            type="button"
            onClick={() => setActiveTab('stage')}
            aria-current={activeTab === 'stage' ? 'page' : undefined}
            className={`relative min-w-[116px] sm:min-w-[148px] h-14 sm:h-16 px-4 flex flex-col items-center justify-center cursor-pointer transition-colors ${
              activeTab === 'stage'
                ? 'bg-gradient-to-b from-[#3E7699] to-[#28516E] text-white shadow-[inset_0_2px_0_rgba(255,255,255,0.35)]'
                : 'bg-gradient-to-b from-[#555F6E] to-[#3B434F] text-slate-200 hover:from-[#647080] hover:to-[#454E5C]'
            }`}
          >
            <span className="arcade-stroke text-2xl sm:text-3xl font-black uppercase tracking-wider leading-none">
              STAGE
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('tune')}
            aria-current={activeTab === 'tune' ? 'page' : undefined}
            className={`relative min-w-[116px] sm:min-w-[148px] h-14 sm:h-16 px-4 flex flex-col items-center justify-center cursor-pointer transition-colors ${
              activeTab === 'tune'
                ? 'bg-gradient-to-b from-[#3E7699] to-[#28516E] text-white shadow-[inset_0_2px_0_rgba(255,255,255,0.35)]'
                : 'bg-gradient-to-b from-[#555F6E] to-[#3B434F] text-slate-200 hover:from-[#647080] hover:to-[#454E5C]'
            }`}
          >
            <span className="arcade-stroke text-2xl sm:text-3xl font-black uppercase tracking-wider leading-none">
              TUNE
            </span>
          </button>

          <button
            type="button"
            data-start="true"
            onClick={onStartRun}
            className="relative min-w-[148px] sm:min-w-[196px] h-14 sm:h-16 px-6 flex items-center justify-center gap-2 bg-gradient-to-b from-[#5CC42C] via-[#459D1D] to-[#2E7312] hover:from-[#6BD837] hover:to-[#378A16] border-2 border-white/90 text-white cursor-pointer active:translate-y-0.5 shadow-[inset_0_2px_0_rgba(255,255,255,0.45)]"
          >
            <svg viewBox="0 0 24 24" className="w-6 h-6 shrink-0" aria-hidden="true">
              <polygon points="4,2 22,12 4,22" fill="#A3E635" stroke="#11161E" strokeWidth="2.4" strokeLinejoin="round" />
            </svg>
            <span className="arcade-stroke text-3xl sm:text-4xl font-black uppercase tracking-wider leading-none">
              START
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
};
