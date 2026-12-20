import { DEFAULT_PHYSICS_CONFIG, type PhysicsConfig } from './types';
import { formatPersianDecimal, formatPersianNumber } from '../utils/persian';
import { APP_STRINGS } from '../i18n/strings';
import {
  BIKE_CATALOG,
  createDefaultBikeUpgrades,
  type BikeUpgradeSet,
  type PlayableBikeId,
} from './bikes';

export type PlayableStageId = 'countryside' | 'desert' | 'tehran' | 'forest';
export type StageId = PlayableStageId | 'moon';

export type UpgradeKey =
  | 'engine'
  | 'suspension'
  | 'tires'
  | 'balance'
  | 'exhaust'
  | 'gearbox';

export type UpgradeLevels = BikeUpgradeSet;

export interface StageDefinition {
  id: StageId;
  orderNumber: number;
  name: string;
  tagline: string;
  surfaceBadge: string;
  difficultyLabel: string;
  signLabel: string;
  unlockPrice: number;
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
  countryside: '/assets/baked/stages/chalus.webp',
  desert: '/assets/baked/stages/lut.webp',
  tehran: '/assets/baked/stages/tehran.webp',
  forest: '/assets/baked/stages/forest.webp',
};

export const STAGES: Record<StageId, StageDefinition> = {
  countryside: {
    id: 'countryside',
    orderNumber: 1,
    name: APP_STRINGS.roads.chalus.name,
    tagline: APP_STRINGS.roads.chalus.tagline,
    surfaceBadge: APP_STRINGS.roads.chalus.surfaceBadge,
    difficultyLabel: APP_STRINGS.roads.chalus.difficultyLabel,
    signLabel: APP_STRINGS.roads.chalus.signLabel,
    unlockPrice: 0,
    previewImageUrl: ROAD_PREVIEW_IMAGES.countryside,
    gravity: 9.81,
    gripMultiplier: 1.0,
    hillScale: 1.0,
    roughnessScale: 1.0,
    fuelBaseSpacingM: 145,
    skyTop: '#3BA9E8',
    skyBottom: '#C8EEFF',
    farHillColor: '#5B98A8',
    midHillColor: '#4E8F55',
    surfaceColor: '#5C646B',
    surfaceHighlight: '#909AA3',
    surfaceOutline: '#1E2429',
    soilColor: '#5C4E41',
    soilPebbleColor: '#463A30',
    dustColor: '#C4B39B',
    isSpace: false,
  },
  desert: {
    id: 'desert',
    orderNumber: 2,
    name: APP_STRINGS.roads.lut.name,
    tagline: APP_STRINGS.roads.lut.tagline,
    surfaceBadge: APP_STRINGS.roads.lut.surfaceBadge,
    difficultyLabel: APP_STRINGS.roads.lut.difficultyLabel,
    signLabel: APP_STRINGS.roads.lut.signLabel,
    unlockPrice: 5000,
    previewImageUrl: ROAD_PREVIEW_IMAGES.desert,
    gravity: 9.81,
    gripMultiplier: 0.84,
    hillScale: 1.24,
    roughnessScale: 1.15,
    fuelBaseSpacingM: 155,
    skyTop: '#EE9B49',
    skyBottom: '#FDEAC0',
    farHillColor: '#D68B50',
    midHillColor: '#C57B3E',
    surfaceColor: '#E5AB4B',
    surfaceHighlight: '#FCE09B',
    surfaceOutline: '#663E17',
    soilColor: '#9C632E',
    soilPebbleColor: '#7D4B1D',
    dustColor: '#E8C587',
    isSpace: false,
  },
  tehran: {
    id: 'tehran',
    orderNumber: 3,
    name: APP_STRINGS.roads.tehran.name,
    tagline: APP_STRINGS.roads.tehran.tagline,
    surfaceBadge: APP_STRINGS.roads.tehran.surfaceBadge,
    difficultyLabel: APP_STRINGS.roads.tehran.difficultyLabel,
    signLabel: APP_STRINGS.roads.tehran.signLabel,
    unlockPrice: 12000,
    previewImageUrl: ROAD_PREVIEW_IMAGES.tehran,
    gravity: 9.81,
    gripMultiplier: 1.08,
    hillScale: 0.92,
    roughnessScale: 0.72,
    fuelBaseSpacingM: 155,
    skyTop: '#564E78',
    skyBottom: '#F29D63',
    farHillColor: '#7C627C',
    midHillColor: '#53435C',
    surfaceColor: '#4E555E',
    surfaceHighlight: '#88929E',
    surfaceOutline: '#1B1F26',
    soilColor: '#564538',
    soilPebbleColor: '#3E3228',
    dustColor: '#A9A29B',
    isSpace: false,
  },
  forest: {
    id: 'forest',
    orderNumber: 4,
    name: APP_STRINGS.roads.forest.name,
    tagline: APP_STRINGS.roads.forest.tagline,
    surfaceBadge: APP_STRINGS.roads.forest.surfaceBadge,
    difficultyLabel: APP_STRINGS.roads.forest.difficultyLabel,
    signLabel: APP_STRINGS.roads.forest.signLabel,
    unlockPrice: 20000,
    previewImageUrl: ROAD_PREVIEW_IMAGES.forest,
    gravity: 9.81,
    gripMultiplier: 0.80,
    hillScale: 1.18,
    roughnessScale: 1.24,
    fuelBaseSpacingM: 148,
    skyTop: '#5B8A72',
    skyBottom: '#CBE0C8',
    farHillColor: '#5E886F',
    midHillColor: '#3E6B4B',
    surfaceColor: '#5F8F3B',
    surfaceHighlight: '#90C454',
    surfaceOutline: '#1D2F16',
    soilColor: '#4E3524',
    soilPebbleColor: '#382417',
    dustColor: '#8B6B4A',
    isSpace: false,
  },
  // Internal legacy physics test preset only — NOT exposed in Road Selection or player UI
  moon: {
    id: 'moon',
    orderNumber: 99,
    name: 'کم‌جاذبه',
    tagline: 'محیط آزمایشی کم‌جاذبه',
    surfaceBadge: 'آزمایشی',
    difficultyLabel: 'آزمایشی',
    signLabel: 'ماه',
    unlockPrice: 0,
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
 * The four authentic Iranian playable routes:
 * ۱. جاده چالوس | ۲. کویر لوت | ۳. بزرگراه تهران | ۴. جنگل‌های شمال
 */
export const STAGE_LIST: StageDefinition[] = [
  STAGES.countryside,
  STAGES.desert,
  STAGES.tehran,
  STAGES.forest,
];

export const MAX_UPGRADE_LEVEL = 10;

export interface UpgradeMeta {
  key: UpgradeKey;
  label: string;
  shortDesc: string;
  buttonTone: 'amber' | 'emerald';
  statLabel: (level: number, bikeId?: PlayableBikeId) => string;
}

export const UPGRADE_LIST: UpgradeMeta[] = [
  {
    key: 'engine',
    label: APP_STRINGS.garage.upgrades.engine.label,
    shortDesc: APP_STRINGS.garage.upgrades.engine.shortDesc,
    buttonTone: 'amber',
    statLabel: (lvl, bikeId = 'cross125') => {
      const bonus = BIKE_CATALOG[bikeId]?.physics.rearMotorTorqueBonus ?? 0;
      return `${formatPersianNumber(Math.round(320 + bonus + (lvl - 1) * 34))} ${APP_STRINGS.garage.upgrades.engine.unit}`;
    },
  },
  {
    key: 'suspension',
    label: APP_STRINGS.garage.upgrades.suspension.label,
    shortDesc: APP_STRINGS.garage.upgrades.suspension.shortDesc,
    buttonTone: 'emerald',
    statLabel: (lvl, bikeId = 'cross125') => {
      const base = bikeId === 'desert_beast' ? 0.62 : 0.48;
      return `${APP_STRINGS.garage.upgrades.suspension.unitPrefix} ${formatPersianDecimal(base + (lvl - 1) * 0.04, 2)}`;
    },
  },
  {
    key: 'tires',
    label: APP_STRINGS.garage.upgrades.tires.label,
    shortDesc: APP_STRINGS.garage.upgrades.tires.shortDesc,
    buttonTone: 'emerald',
    statLabel: (lvl, bikeId = 'cross125') => {
      const base = bikeId === 'desert_beast' ? 1.71 : 1.55;
      return `${APP_STRINGS.garage.upgrades.tires.unitPrefix} ${formatPersianDecimal(base + (lvl - 1) * 0.14, 2)}`;
    },
  },
  {
    key: 'balance',
    label: APP_STRINGS.garage.upgrades.balance.label,
    shortDesc: APP_STRINGS.garage.upgrades.balance.shortDesc,
    buttonTone: 'emerald',
    statLabel: (lvl, bikeId = 'cross125') => {
      const bonus = BIKE_CATALOG[bikeId]?.physics.leanTorqueBonus ?? 0;
      return `${APP_STRINGS.garage.upgrades.balance.unitPrefix} ${formatPersianNumber(Math.round(185 + bonus + (lvl - 1) * 26))}`;
    },
  },
  {
    key: 'exhaust',
    label: APP_STRINGS.garage.upgrades.exhaust.label,
    shortDesc: APP_STRINGS.garage.upgrades.exhaust.shortDesc,
    buttonTone: 'amber',
    statLabel: (lvl) =>
      `${APP_STRINGS.garage.upgrades.exhaust.unitPrefix} +${formatPersianNumber(10 + (lvl - 1) * 5)}٪`,
  },
  {
    key: 'gearbox',
    label: APP_STRINGS.garage.upgrades.gearbox.label,
    shortDesc: APP_STRINGS.garage.upgrades.gearbox.shortDesc,
    buttonTone: 'amber',
    statLabel: (lvl) =>
      lvl <= 1
        ? APP_STRINGS.garage.upgrades.gearbox.baseLabel
        : `${APP_STRINGS.garage.upgrades.gearbox.unitPrefix} +${formatPersianNumber((lvl - 1) * 6)}٪`,
  },
];

/**
 * Rebalanced upgrade coin curve tailored to the unified economy:
 * - Every road coin = 5 coins
 * - Every sustained wheelie = 20 coins
 */
export function getUpgradeCost(currentLevel: number): number {
  if (currentLevel >= MAX_UPGRADE_LEVEL) return 0;
  const table = [0, 120, 220, 360, 540, 780, 1080, 1450, 1900, 2450];
  return table[currentLevel] ?? 2900;
}

/**
 * Computes the effective Box2D PhysicsConfig from current garage upgrade levels,
 * active stage, and active motorcycle (`cross125` vs `desert_beast`).
 *
 * Bike 1 (`cross125`) preserves 100% of its calibrated Planck.js physics values.
 */
export function buildArcadePhysicsConfig(
  upgrades: Partial<UpgradeLevels>,
  stageId: StageId,
  baseOverride?: Partial<PhysicsConfig>,
  bikeId: PlayableBikeId = 'cross125'
): PhysicsConfig {
  const stage = STAGES[stageId] ?? STAGES.countryside;
  const bike = BIKE_CATALOG[bikeId] ?? BIKE_CATALOG.cross125;
  const p = bike.physics;

  const eng = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.engine ?? 1)) - 1;
  const sus = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.suspension ?? 1)) - 1;
  const tir = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.tires ?? 1)) - 1;
  const bal = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.balance ?? 1)) - 1;
  const exh = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.exhaust ?? 1)) - 1;
  const gbx = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, upgrades.gearbox ?? 1)) - 1;

  const gravSpringFactor = stage.isSpace ? 0.72 : 1.0;

  return {
    ...DEFAULT_PHYSICS_CONFIG,
    sportFrame: bikeId==='suzuki1000',
    chassisMass: p.chassisMass,
    comOffsetX: 0.05 - bal * 0.002,
    comOffsetY: (bikeId==='suzuki1000'?-.192:-.15) - bal * 0.004,
    gravity: stage.gravity,

    frontForkFreq: (4.3 + p.frontForkFreqBonus + sus * 0.16) * gravSpringFactor,
    frontForkDamping: Math.min(0.92, 0.56 + p.frontForkDampingBonus + sus * 0.034),
    frontForkTravel: 0.30 + p.frontForkTravelBonus + sus * 0.006,
    forkRakeDeg: bikeId==='suzuki1000'?23:26,

    rearShockFreq: (4.7 + p.rearShockFreqBonus + sus * 0.17) * gravSpringFactor,
    rearShockDamping: Math.min(0.94, 0.58 + p.rearShockDampingBonus + sus * 0.034),
    rearSwingarmLimitDeg: p.rearSwingarmLimitDeg,

    wheelFriction: (1.68 + p.wheelFrictionBonus + tir * 0.14) * stage.gripMultiplier,
    rearMotorTorque: 330 + p.rearMotorTorqueBonus + eng * 34 + exh * 14 + gbx * 18,
    maxWheelSpeed: 43 + p.maxWheelSpeedBonus + eng * 3.4 + exh * 1.4 + gbx * 0.9,
    wheelAngularDamping: Math.max(0.18, 0.44 - eng * 0.024 - gbx * 0.008),

    riderTotalMass: 48,
    seatSpringFreq: (4.0 + sus * 0.12) * gravSpringFactor,
    seatSpringDamping: Math.min(0.88, 0.58 + sus * 0.03),
    leanTorque: 185 + p.leanTorqueBonus + bal * 26 + gbx * 4,
    maxLeanDeg: 28,
    ...baseOverride,
  };
}

export interface SaveGameData {
  referralUsed?: boolean;
  coins: number;
  upgradeTokens: number;
  selectedStage: PlayableStageId;
  ownedStages: Record<PlayableStageId, boolean>;
  selectedBikeId: PlayableBikeId;
  ownedBikes: Record<PlayableBikeId, boolean>;
  upgradesByBike: Record<PlayableBikeId, BikeUpgradeSet>;
  /** Always mirrors `upgradesByBike[selectedBikeId]` for convenience. */
  upgrades: BikeUpgradeSet;
  bestDistance: Record<StageId, number>;
  soundMuted: boolean;
}

const STORAGE_KEY = 'hill_moto_climb_save_v1';
const KEY_UPGRADES_BIKE1 = 'upgrades_bike1';
const KEY_UPGRADES_BIKE2 = 'upgrades_bike2';
const KEY_SELECTED_BIKE = 'selectedBikeId';
const KEY_OWNED_BIKES = 'ownedBikes';
const KEY_OWNED_STAGES = 'ownedStages';
const KEY_UPGRADE_TOKENS = 'upgradeTokens';
const KEY_COINS = 'coins';

export function createDefaultSaveData(): SaveGameData {
  const b1 = createDefaultBikeUpgrades();
  const b2 = createDefaultBikeUpgrades();
  return {
    coins: 150,
    upgradeTokens: 0,
    selectedStage: 'countryside',
    ownedStages: {
      countryside: true,
      desert: false,
      tehran: false,
      forest: false,
    },
    selectedBikeId: 'cross125',
    ownedBikes: {
      cross125: true,
      suzuki1000: false,
      desert_beast: false,
    },
    upgradesByBike: {
      cross125: b1,
      desert_beast: b2,
      suzuki1000: createDefaultBikeUpgrades(),
    },
    upgrades: { ...b1 },
    bestDistance: {
      countryside: 0,
      desert: 0,
      tehran: 0,
      forest: 0,
      moon: 0,
    },
    soundMuted: false,
  };
}

export const DEFAULT_SAVE_DATA: SaveGameData = createDefaultSaveData();

/**
 * Pure deterministic unlock handler for purchasing a locked Iranian stage.
 */
export function applyStageUnlock(
  save: SaveGameData,
  stageId: PlayableStageId
): { unlocked: boolean; next: SaveGameData } {
  const stage = STAGES[stageId];
  if (!stage || save.ownedStages[stageId]) {
    return { unlocked: false, next: save };
  }
  if (save.coins < stage.unlockPrice) {
    return { unlocked: false, next: save };
  }
  return {
    unlocked: true,
    next: {
      ...save,
      coins: save.coins - stage.unlockPrice,
      selectedStage: stageId,
      ownedStages: {
        ...save.ownedStages,
        [stageId]: true,
      },
    },
  };
}

/**
 * Pure deterministic purchase handler for unlocking a locked motorcycle.
 */
export function applyBikePurchase(
  save: SaveGameData,
  bikeId: PlayableBikeId
): { purchased: boolean; next: SaveGameData } {
  const bike = BIKE_CATALOG[bikeId];
  if (!bike || save.ownedBikes[bikeId]) {
    return { purchased: false, next: save };
  }
  if (save.coins < bike.price) {
    return { purchased: false, next: save };
  }
  const nextOwned: Record<PlayableBikeId, boolean> = {
    ...save.ownedBikes,
    [bikeId]: true,
  };
  return {
    purchased: true,
    next: {
      ...save,
      coins: save.coins - bike.price,
      selectedBikeId: bikeId,
      ownedBikes: nextOwned,
      upgrades: { ...save.upgradesByBike[bikeId] },
    },
  };
}

/**
 * Pure deterministic per-bike upgrade handler.
 */
export function applyBikeUpgrade(
  save: SaveGameData,
  bikeId: PlayableBikeId,
  key: UpgradeKey
): { upgraded: boolean; next: SaveGameData } {
  if (!save.ownedBikes[bikeId]) {
    return { upgraded: false, next: save };
  }
  const currentSet = save.upgradesByBike[bikeId];
  const currentLvl = currentSet[key];
  if (currentLvl >= MAX_UPGRADE_LEVEL) {
    return { upgraded: false, next: save };
  }
  const cost = getUpgradeCost(currentLvl);
  if (save.coins < cost) {
    return { upgraded: false, next: save };
  }
  const nextBikeUpgrades: BikeUpgradeSet = {
    ...currentSet,
    [key]: currentLvl + 1,
  };
  const nextByBike: Record<PlayableBikeId, BikeUpgradeSet> = {
    ...save.upgradesByBike,
    [bikeId]: nextBikeUpgrades,
  };
  return {
    upgraded: true,
    next: {
      ...save,
      coins: save.coins - cost,
      upgradeTokens: save.upgradeTokens + 5,
      upgradesByBike: nextByBike,
      upgrades:
        save.selectedBikeId === bikeId
          ? { ...nextBikeUpgrades }
          : { ...save.upgradesByBike[save.selectedBikeId] },
    },
  };
}

function sanitizeUpgradeSet(raw: Partial<BikeUpgradeSet> | undefined): BikeUpgradeSet {
  return {
    engine: clampLevel(raw?.engine),
    suspension: clampLevel(raw?.suspension),
    tires: clampLevel(raw?.tires),
    balance: clampLevel(raw?.balance),
    exhaust: clampLevel(raw?.exhaust),
    gearbox: clampLevel(raw?.gearbox),
  };
}

function tryReadJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function loadSaveData(): SaveGameData {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultSaveData();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw
      ? (JSON.parse(raw) as Partial<SaveGameData> & { selectedStage?: string })
      : {};

    const storedBike1 = tryReadJson<Partial<BikeUpgradeSet>>(KEY_UPGRADES_BIKE1);
    const storedBike2 = tryReadJson<Partial<BikeUpgradeSet>>(KEY_UPGRADES_BIKE2);
    const storedOwned = tryReadJson<Partial<Record<PlayableBikeId, boolean>>>(KEY_OWNED_BIKES);
    const storedOwnedStages = tryReadJson<Partial<Record<PlayableStageId, boolean>>>(
      KEY_OWNED_STAGES
    );
    const storedSelectedBike = window.localStorage.getItem(KEY_SELECTED_BIKE);
    const storedTokens = window.localStorage.getItem(KEY_UPGRADE_TOKENS);
    const storedCoins = window.localStorage.getItem(KEY_COINS);

    const ownedStages: Record<PlayableStageId, boolean> = {
      countryside: true,
      desert: Boolean(storedOwnedStages?.desert ?? parsed.ownedStages?.desert ?? false),
      tehran: Boolean(storedOwnedStages?.tehran ?? parsed.ownedStages?.tehran ?? false),
      forest: Boolean(storedOwnedStages?.forest ?? parsed.ownedStages?.forest ?? false),
    };

    const candidateStage = parsed.selectedStage;
    const safeStage: PlayableStageId =
      candidateStage === 'desert' && ownedStages.desert
        ? 'desert'
        : candidateStage === 'tehran' && ownedStages.tehran
          ? 'tehran'
          : candidateStage === 'forest' && ownedStages.forest
            ? 'forest'
            : 'countryside';

    const b1Upgrades = sanitizeUpgradeSet(
      storedBike1 ?? parsed.upgradesByBike?.cross125 ?? parsed.upgrades
    );
    const b2Upgrades = sanitizeUpgradeSet(
      storedBike2 ?? parsed.upgradesByBike?.desert_beast
    );

    const ownedBikes: Record<PlayableBikeId, boolean> = {
      cross125: true,
      suzuki1000: Boolean(
        storedOwned?.suzuki1000 ?? parsed.ownedBikes?.suzuki1000 ?? false
      ),
      desert_beast: Boolean(
        storedOwned?.desert_beast ?? parsed.ownedBikes?.desert_beast ?? false
      ),
    };

    const rawSelectedBike = storedSelectedBike ?? parsed.selectedBikeId;
    const selectedBikeId: PlayableBikeId =
      rawSelectedBike === 'suzuki1000' && ownedBikes.suzuki1000
        ? 'suzuki1000'
        : rawSelectedBike === 'desert_beast' && ownedBikes.desert_beast
          ? 'desert_beast'
          : 'cross125';

    const parsedCoinsNum =
      storedCoins !== null && Number.isFinite(Number(storedCoins))
        ? Number(storedCoins)
        : parsed.coins;
    const coins =
      typeof parsedCoinsNum === 'number' && Number.isFinite(parsedCoinsNum)
        ? Math.max(0, Math.floor(parsedCoinsNum))
        : DEFAULT_SAVE_DATA.coins;

    const parsedTokensNum =
      storedTokens !== null && Number.isFinite(Number(storedTokens))
        ? Number(storedTokens)
        : parsed.upgradeTokens;
    const upgradeTokens =
      typeof parsedTokensNum === 'number' && Number.isFinite(parsedTokensNum)
        ? Math.max(0, Math.floor(parsedTokensNum))
        : DEFAULT_SAVE_DATA.upgradeTokens;

    const upgradesByBike: Record<PlayableBikeId, BikeUpgradeSet> = {
      cross125: b1Upgrades,
      desert_beast: b2Upgrades,
      suzuki1000: sanitizeUpgradeSet(parsed.upgradesByBike?.suzuki1000),
    };

    return {
      coins,
      upgradeTokens,
      selectedStage: safeStage,
      ownedStages,
      selectedBikeId,
      ownedBikes,
      upgradesByBike,
      upgrades: { ...upgradesByBike[selectedBikeId] },
      bestDistance: {
        countryside: Math.max(0, Math.floor(parsed.bestDistance?.countryside ?? 0)),
        desert: Math.max(0, Math.floor(parsed.bestDistance?.desert ?? 0)),
        tehran: Math.max(0, Math.floor(parsed.bestDistance?.tehran ?? 0)),
        forest: Math.max(0, Math.floor(parsed.bestDistance?.forest ?? 0)),
        moon: 0,
      },
      referralUsed: parsed.referralUsed === true,
      soundMuted: Boolean(parsed.soundMuted),
    };
  } catch {
    return createDefaultSaveData();
  }
}

export function saveGameData(data: SaveGameData): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    window.localStorage.setItem(KEY_UPGRADES_BIKE1, JSON.stringify(data.upgradesByBike.cross125));
    window.localStorage.setItem(KEY_UPGRADES_BIKE2, JSON.stringify(data.upgradesByBike.desert_beast));
    window.localStorage.setItem(KEY_SELECTED_BIKE, data.selectedBikeId);
    window.localStorage.setItem(KEY_OWNED_BIKES, JSON.stringify(data.ownedBikes));
    window.localStorage.setItem(KEY_OWNED_STAGES, JSON.stringify(data.ownedStages));
    window.localStorage.setItem(KEY_UPGRADE_TOKENS, String(data.upgradeTokens));
    window.localStorage.setItem(KEY_COINS, String(data.coins));
  } catch {
    // Ignore storage quota errors in sandboxed iframes
  }
}

function clampLevel(val: unknown): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 1;
  return Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.floor(val)));
}
