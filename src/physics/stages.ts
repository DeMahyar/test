import { DEFAULT_PHYSICS_CONFIG, type PhysicsConfig } from './types';
import { formatPersianDecimal, formatPersianNumber } from '../utils/persian';
import { APP_STRINGS } from '../i18n/strings';

export type StageId = 'countryside' | 'desert' | 'moon';
export type PlayableStageId = 'countryside' | 'desert';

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
  surfaceBadge: string;
  difficultyLabel: string;
  previewImageUrl?: string;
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

export const ROAD_PREVIEW_IMAGES: Record<PlayableStageId, string> = {
  countryside: '/src/assets/images/road_chalus_preview_1796557327450.jpg',
  desert: '/src/assets/images/road_lut_preview_1796557329764.jpg',
};

export const STAGES: Record<StageId, StageDefinition> = {
  countryside: {
    id: 'countryside',
    name: APP_STRINGS.roads.chalus.name,
    tagline: APP_STRINGS.roads.chalus.tagline,
    surfaceBadge: APP_STRINGS.roads.chalus.surfaceBadge,
    difficultyLabel: APP_STRINGS.roads.chalus.difficultyLabel,
    previewImageUrl: ROAD_PREVIEW_IMAGES.countryside,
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
    name: APP_STRINGS.roads.lut.name,
    tagline: APP_STRINGS.roads.lut.tagline,
    surfaceBadge: APP_STRINGS.roads.lut.surfaceBadge,
    difficultyLabel: APP_STRINGS.roads.lut.difficultyLabel,
    previewImageUrl: ROAD_PREVIEW_IMAGES.desert,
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
  // Internal legacy physics test preset only — NOT exposed in Road Selection or player UI
  moon: {
    id: 'moon',
    name: 'کم‌جاذبه',
    tagline: 'محیط آزمایشی کم‌جاذبه',
    surfaceBadge: 'آزمایشی',
    difficultyLabel: 'آزمایشی',
    gravity: 2.35,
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

/**
 * Only the two authentic Iranian roads are selectable by the player:
 * جاده چالوس (Chalus Road) and کویر لوت (Lut Desert).
 */
export const STAGE_LIST: StageDefinition[] = [
  STAGES.countryside,
  STAGES.desert,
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
    label: APP_STRINGS.garage.upgrades.engine.label,
    shortDesc: APP_STRINGS.garage.upgrades.engine.shortDesc,
    statLabel: (lvl) =>
      `${formatPersianNumber(Math.round(320 + (lvl - 1) * 34))} ${APP_STRINGS.garage.upgrades.engine.unit}`,
  },
  {
    key: 'suspension',
    label: APP_STRINGS.garage.upgrades.suspension.label,
    shortDesc: APP_STRINGS.garage.upgrades.suspension.shortDesc,
    statLabel: (lvl) =>
      `${APP_STRINGS.garage.upgrades.suspension.unitPrefix} ${formatPersianDecimal(0.48 + (lvl - 1) * 0.04, 2)}`,
  },
  {
    key: 'tires',
    label: APP_STRINGS.garage.upgrades.tires.label,
    shortDesc: APP_STRINGS.garage.upgrades.tires.shortDesc,
    statLabel: (lvl) =>
      `${APP_STRINGS.garage.upgrades.tires.unitPrefix} ${formatPersianDecimal(1.55 + (lvl - 1) * 0.14, 2)}`,
  },
  {
    key: 'balance',
    label: APP_STRINGS.garage.upgrades.balance.label,
    shortDesc: APP_STRINGS.garage.upgrades.balance.shortDesc,
    statLabel: (lvl) =>
      `${APP_STRINGS.garage.upgrades.balance.unitPrefix} ${formatPersianNumber(Math.round(185 + (lvl - 1) * 26))}`,
  },
];

/**
 * Rebalanced upgrade coin curve tailored to the unified economy:
 * - Every road coin = 5 coins
 * - Every sustained wheelie = 20 coins
 * Typical early run (~150-220m) earns ~100-180 coins, making Level 2 achievable
 * right away while higher tiers provide a rewarding progression curve.
 */
export function getUpgradeCost(currentLevel: number): number {
  if (currentLevel >= MAX_UPGRADE_LEVEL) return 0;
  const table = [0, 120, 220, 360, 540, 780, 1080, 1450, 1900, 2450];
  return table[currentLevel] ?? 2900;
}

/**
 * Computes the effective Box2D PhysicsConfig from current garage upgrade levels and active stage.
 */
export function buildArcadePhysicsConfig(
  upgrades: UpgradeLevels,
  stageId: StageId,
  baseOverride?: Partial<PhysicsConfig>
): PhysicsConfig {
  const stage = STAGES[stageId] ?? STAGES.countryside;
  const eng = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.engine)) - 1;
  const sus = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.suspension)) - 1;
  const tir = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.tires)) - 1;
  const bal = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.balance)) - 1;

  const gravSpringFactor = stage.isSpace ? 0.72 : 1.0;

  return {
    ...DEFAULT_PHYSICS_CONFIG,
    chassisMass: 80,
    comOffsetX: 0.05 - bal * 0.002,
    comOffsetY: -0.15 - bal * 0.004,
    gravity: stage.gravity,

    frontForkFreq: (4.3 + sus * 0.16) * gravSpringFactor,
    frontForkDamping: Math.min(0.90, 0.56 + sus * 0.034),
    frontForkTravel: 0.30 + sus * 0.006,
    forkRakeDeg: 26,

    rearShockFreq: (4.7 + sus * 0.17) * gravSpringFactor,
    rearShockDamping: Math.min(0.92, 0.58 + sus * 0.034),
    rearSwingarmLimitDeg: 27,

    wheelFriction: (1.68 + tir * 0.14) * stage.gripMultiplier,
    rearMotorTorque: 330 + eng * 34,
    maxWheelSpeed: 43 + eng * 3.4,
    wheelAngularDamping: Math.max(0.20, 0.44 - eng * 0.024),

    riderTotalMass: 48,
    seatSpringFreq: (4.0 + sus * 0.12) * gravSpringFactor,
    seatSpringDamping: Math.min(0.88, 0.58 + sus * 0.03),
    leanTorque: 185 + bal * 26,
    maxLeanDeg: 28,
    ...baseOverride,
  };
}

export interface SaveGameData {
  coins: number;
  selectedStage: PlayableStageId;
  upgrades: UpgradeLevels;
  bestDistance: Record<StageId, number>;
  soundMuted: boolean;
}

const STORAGE_KEY = 'hill_moto_climb_save_v1';

export const DEFAULT_SAVE_DATA: SaveGameData = {
  coins: 150, // Allows trying the first Garage upgrade right away without inflating economy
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
    if (!raw) {
      return {
        ...DEFAULT_SAVE_DATA,
        upgrades: { ...DEFAULT_SAVE_DATA.upgrades },
        bestDistance: { ...DEFAULT_SAVE_DATA.bestDistance },
      };
    }
    const parsed = JSON.parse(raw) as Partial<SaveGameData> & { selectedStage?: string };
    // Safely migrate legacy 'moon' selections to 'countryside' (جاده چالوس)
    const safeStage: PlayableStageId =
      parsed.selectedStage === 'desert' ? 'desert' : 'countryside';
    return {
      coins:
        typeof parsed.coins === 'number' && Number.isFinite(parsed.coins)
          ? Math.max(0, Math.floor(parsed.coins))
          : DEFAULT_SAVE_DATA.coins,
      selectedStage: safeStage,
      upgrades: {
        engine: clampLevel(parsed.upgrades?.engine),
        suspension: clampLevel(parsed.upgrades?.suspension),
        tires: clampLevel(parsed.upgrades?.tires),
        balance: clampLevel(parsed.upgrades?.balance),
      },
      bestDistance: {
        countryside: Math.max(0, Math.floor(parsed.bestDistance?.countryside ?? 0)),
        desert: Math.max(0, Math.floor(parsed.bestDistance?.desert ?? 0)),
        moon: 0,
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
