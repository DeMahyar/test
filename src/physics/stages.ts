import { DEFAULT_PHYSICS_CONFIG, type PhysicsConfig } from './types';
import { formatPersianDecimal, formatPersianNumber } from '../utils/persian';

export type StageId = 'countryside' | 'desert' | 'moon';

export type UpgradeKey = 'engine' | 'suspension' | 'tires' | 'balance';

export interface UpgradeLevels {
  engine: number; // 1..10
  suspension: number; // 1..10
  tires: number; // 1..10
  balance: number; // 1..10
}

export interface StageDefinition {
  id: StageId;
  name: string;
  tagline: string;
  gravity: number; // m/s^2
  gripMultiplier: number; // scales tire friction
  hillScale: number; // amplitude multiplier
  roughnessScale: number; // high-freq bump multiplier
  fuelBaseSpacingM: number;
  skyTop: string;
  skyBottom: string;
  farHillColor: string;
  midHillColor: string;
  surfaceColor: string;
  surfaceHighlight: string;
  surfaceOutline: string;
  soilColor: string;
  soilPebbleColor: string;
  dustColor: string;
  isSpace: boolean;
}

export const STAGES: Record<StageId, StageDefinition> = {
  countryside: {
    id: 'countryside',
    name: 'جاده چالوس',
    tagline: 'تپه‌های سرسبز و پیچ‌درپیچ، چسبندگی متعادل برای اوج‌گیری',
    gravity: 9.81,
    gripMultiplier: 1.0,
    hillScale: 1.0,
    roughnessScale: 1.0,
    fuelBaseSpacingM: 145,
    skyTop: '#4AB8F5',
    skyBottom: '#C8F0FF',
    farHillColor: '#6EAEC7',
    midHillColor: '#5B9D4E',
    surfaceColor: '#65B928',
    surfaceHighlight: '#9CE94A',
    surfaceOutline: '#1F3014',
    soilColor: '#6B4C30',
    soilPebbleColor: '#543A22',
    dustColor: '#B58B5B',
    isSpace: false,
  },
  desert: {
    id: 'desert',
    name: 'کویر مرکزی',
    tagline: 'تپه‌های شنی شیب‌دار، شن‌های نرم و پرش‌های هیجان‌انگیز',
    gravity: 9.81,
    gripMultiplier: 0.84,
    hillScale: 1.24,
    roughnessScale: 1.15,
    fuelBaseSpacingM: 155,
    skyTop: '#F0943B',
    skyBottom: '#FDE8B4',
    farHillColor: '#D48447',
    midHillColor: '#BF7034',
    surfaceColor: '#E5A645',
    surfaceHighlight: '#FAD37A',
    surfaceOutline: '#543212',
    soilColor: '#985E29',
    soilPebbleColor: '#7B481B',
    dustColor: '#E5BE7D',
    isSpace: false,
  },
  moon: {
    id: 'moon',
    name: 'مسیر ماه',
    tagline: 'جاذبه بسیار کم، پروازهای بلند و پشتک‌های پیاپی',
    gravity: 2.35, // Tuned lunar arcade gravity (floaty & flip-friendly without infinite orbit)
    gripMultiplier: 0.78,
    hillScale: 1.38,
    roughnessScale: 1.32,
    fuelBaseSpacingM: 170,
    skyTop: '#060A15',
    skyBottom: '#131D36',
    farHillColor: '#1E293B',
    midHillColor: '#2D3A4F',
    surfaceColor: '#CBD5E1',
    surfaceHighlight: '#F1F5F9',
    surfaceOutline: '#334155',
    soilColor: '#546175',
    soilPebbleColor: '#3E495B',
    dustColor: '#CBD5E1',
    isSpace: true,
  },
};

export const STAGE_LIST: StageDefinition[] = [
  STAGES.countryside,
  STAGES.desert,
  STAGES.moon,
];

export const MAX_UPGRADE_LEVEL = 10;

export interface UpgradeMeta {
  key: UpgradeKey;
  label: string;
  shortDesc: string;
  statLabel: (level: number) => string;
}

export const UPGRADE_LIST: UpgradeMeta[] = [
  {
    key: 'engine',
    label: 'قدرت موتور',
    shortDesc: 'افزایش گشتاور و شتاب برای فتح سربالایی‌های تند',
    statLabel: (lvl) => `${formatPersianNumber(Math.round(320 + (lvl - 1) * 34))} نیوتن‌متر`,
  },
  {
    key: 'suspension',
    label: 'کمک‌فنر',
    shortDesc: 'جذب ضربه بهتر و فرود نرم‌تر پس از پرش‌ها',
    statLabel: (lvl) => `نرمی ${formatPersianDecimal(0.48 + (lvl - 1) * 0.04, 2)}`,
  },
  {
    key: 'tires',
    label: 'لاستیک و چسبندگی',
    shortDesc: 'افزایش اصطکاک آج لاستیک روی خاک، شن و شیب‌ها',
    statLabel: (lvl) => `اصطکاک ${formatPersianDecimal(1.55 + (lvl - 1) * 0.14, 2)}`,
  },
  {
    key: 'balance',
    label: 'تعادل و شاسی',
    shortDesc: 'کنترل دقیق‌تر تعادل موتور در هوا و چرخش سریع‌تر برای پشتک',
    statLabel: (lvl) => `تعادل ${formatPersianNumber(Math.round(185 + (lvl - 1) * 26))}`,
  },
];

export function getUpgradeCost(currentLevel: number): number {
  if (currentLevel >= MAX_UPGRADE_LEVEL) return 0;
  // Escalating arcade coin curve: 350, 750, 1300, 2100, 3200, 4600, 6400, 8800, 12000
  const table = [0, 350, 750, 1300, 2100, 3200, 4600, 6400, 8800, 12000];
  return table[currentLevel] ?? 15000;
}

/**
 * Computes the effective Box2D PhysicsConfig from current garage upgrade levels and active stage.
 */
export function buildArcadePhysicsConfig(
  upgrades: UpgradeLevels,
  stageId: StageId,
  baseOverride?: Partial<PhysicsConfig>
): PhysicsConfig {
  const stage = STAGES[stageId];
  const eng = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.engine)) - 1;
  const sus = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.suspension)) - 1;
  const tir = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.tires)) - 1;
  const bal = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.balance)) - 1;

  // Slightly soften springs on Moon so low-gravity bounce feels plush and controllable
  const gravSpringFactor = stage.isSpace ? 0.72 : 1.0;

  return {
    ...DEFAULT_PHYSICS_CONFIG,
    chassisMass: 74,
    // Center CoM slightly toward the rear/middle (never front-heavy) so jumps don't nose-dive
    comOffsetX: -0.055 - bal * 0.002,
    comOffsetY: -0.11 - bal * 0.006,
    gravity: stage.gravity,

    frontForkFreq: (4.3 + sus * 0.18) * gravSpringFactor,
    frontForkDamping: Math.min(0.92, 0.48 + sus * 0.042),
    frontForkTravel: 0.30 + sus * 0.006,
    forkRakeDeg: 26,

    rearShockFreq: (4.7 + sus * 0.19) * gravSpringFactor,
    rearShockDamping: Math.min(0.94, 0.50 + sus * 0.042),
    rearSwingarmLimitDeg: 27,

    wheelFriction: (1.55 + tir * 0.14) * stage.gripMultiplier,
    rearMotorTorque: 320 + eng * 34,
    maxWheelSpeed: 42 + eng * 3.4,
    wheelAngularDamping: Math.max(0.22, 0.48 - eng * 0.025),

    riderTotalMass: 68,
    seatSpringFreq: (3.8 + sus * 0.12) * gravSpringFactor,
    seatSpringDamping: Math.min(0.88, 0.52 + sus * 0.032),
    // Connect Balance upgrade directly to mid-air pitch torque strength for smooth 360° flips
    leanTorque: 185 + bal * 26,
    maxLeanDeg: 34,
    ...baseOverride,
  };
}

export interface SaveGameData {
  coins: number;
  selectedStage: StageId;
  upgrades: UpgradeLevels;
  bestDistance: Record<StageId, number>;
  soundMuted: boolean;
}

const STORAGE_KEY = 'hill_moto_climb_save_v1';

export const DEFAULT_SAVE_DATA: SaveGameData = {
  coins: 500, // Enough for an early taste of the garage after 1 quick run or immediately!
  selectedStage: 'countryside',
  upgrades: {
    engine: 1,
    suspension: 1,
    tires: 1,
    balance: 1,
  },
  bestDistance: {
    countryside: 0,
    desert: 0,
    moon: 0,
  },
  soundMuted: false,
};

export function loadSaveData(): SaveGameData {
  if (typeof window === 'undefined' || !window.localStorage) {
    return {
      ...DEFAULT_SAVE_DATA,
      upgrades: { ...DEFAULT_SAVE_DATA.upgrades },
      bestDistance: { ...DEFAULT_SAVE_DATA.bestDistance },
    };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE_DATA, upgrades: { ...DEFAULT_SAVE_DATA.upgrades }, bestDistance: { ...DEFAULT_SAVE_DATA.bestDistance } };
    const parsed = JSON.parse(raw) as Partial<SaveGameData>;
    return {
      coins: typeof parsed.coins === 'number' && Number.isFinite(parsed.coins) ? Math.max(0, Math.floor(parsed.coins)) : DEFAULT_SAVE_DATA.coins,
      selectedStage:
        parsed.selectedStage === 'countryside' ||
        parsed.selectedStage === 'desert' ||
        parsed.selectedStage === 'moon'
          ? parsed.selectedStage
          : 'countryside',
      upgrades: {
        engine: clampLevel(parsed.upgrades?.engine),
        suspension: clampLevel(parsed.upgrades?.suspension),
        tires: clampLevel(parsed.upgrades?.tires),
        balance: clampLevel(parsed.upgrades?.balance),
      },
      bestDistance: {
        countryside: Math.max(0, Math.floor(parsed.bestDistance?.countryside ?? 0)),
        desert: Math.max(0, Math.floor(parsed.bestDistance?.desert ?? 0)),
        moon: Math.max(0, Math.floor(parsed.bestDistance?.moon ?? 0)),
      },
      soundMuted: Boolean(parsed.soundMuted),
    };
  } catch {
    return {
      ...DEFAULT_SAVE_DATA,
      upgrades: { ...DEFAULT_SAVE_DATA.upgrades },
      bestDistance: { ...DEFAULT_SAVE_DATA.bestDistance },
    };
  }
}

export function saveGameData(data: SaveGameData): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors in sandboxed iframes
  }
}

function clampLevel(val: unknown): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 1;
  return Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.floor(val)));
}
