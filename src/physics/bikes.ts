/**
 * Motorcycle Catalog, Economy, Bike 2 Physics Calibration & Performance Telemetry.
 *
 * Pure deterministic logic decoupled from React UI so every purchase, upgrade,
 * and physics tuning rule is directly unit-testable via `node:test`.
 */

import type { PlayableBikeId } from '../assets/assetManager';
import { formatPersianDecimal, formatPersianNumber } from '../utils/persian';

export type { PlayableBikeId };
export type ShowcaseBikeId = PlayableBikeId | 'suzuki1000';

export const DESERT_BEAST_PRICE = 25000;
export const SUZUKI_1000_PRICE = 50000;

export interface BikePhysicsProfile {
  chassisMass: number; // kg (Bike 1 = 80, Bike 2 = 96 = 1.2x)
  rearMotorTorqueBonus: number; // N·m added to base torque
  maxWheelSpeedBonus: number; // rad/s added to top wheel angular speed
  frontForkFreqBonus: number; // Hz stiffer front shock
  frontForkDampingBonus: number;
  frontForkTravelBonus: number; // m extra off-road travel
  rearShockFreqBonus: number; // Hz stiffer rear shock
  rearShockDampingBonus: number;
  rearSwingarmLimitDeg: number;
  wheelFrictionBonus: number;
  leanTorqueBonus: number; // stiffer mid-air rotation control
  wheelVisualRadius: number; // meters for canvas wheel rendering
}

export interface BikeDefinition {
  id: PlayableBikeId;
  name: string;
  shortName: string;
  subtitle: string;
  price: number;
  playable: boolean;
  defaultOwned: boolean;
  physics: BikePhysicsProfile;
}

export interface ShowcaseBikeMeta {
  id: ShowcaseBikeId;
  name: string;
  shortName: string;
  subtitle: string;
  price: number;
  playable: boolean;
}

export const BIKE_CATALOG: Record<PlayableBikeId, BikeDefinition> = {
  suzuki1000: {
    id:'suzuki1000', name:'سوزوکی ۱۰۰۰', shortName:'سوزوکی ۱۰۰۰',
    subtitle:'کلاس: سوپراسپرت ۱۰۰۰', price:SUZUKI_1000_PRICE, playable:true, defaultOwned:false,
    physics:{ chassisMass:108, rearMotorTorqueBonus:155, maxWheelSpeedBonus:16,
      frontForkFreqBonus:1.12, frontForkDampingBonus:.18, frontForkTravelBonus:-.058,
      rearShockFreqBonus:1.05, rearShockDampingBonus:.16, rearSwingarmLimitDeg:22,
      wheelFrictionBonus:.12, leanTorqueBonus:62, wheelVisualRadius:.36 },
  },
  cross125: {
    id: 'cross125',
    name: 'کراس ۱۲۵ (ساده)',
    shortName: 'کراس ۱۲۵ (ساده)',
    subtitle: 'کلاس: کراس ۱۲۵ استاندارد',
    price: 0,
    playable: true,
    defaultOwned: true,
    physics: {
      chassisMass: 80,
      rearMotorTorqueBonus: 0,
      maxWheelSpeedBonus: 0,
      frontForkFreqBonus: 0,
      frontForkDampingBonus: 0,
      frontForkTravelBonus: 0,
      rearShockFreqBonus: 0,
      rearShockDampingBonus: 0,
      rearSwingarmLimitDeg: 27,
      wheelFrictionBonus: 0,
      leanTorqueBonus: 0,
      wheelVisualRadius: 0.372,
    },
  },
  desert_beast: {
    id: 'desert_beast',
    name: 'هیولای طلایی',
    shortName: 'هیولای طلایی',
    subtitle: 'کلاس: کراس سنگین ۳۵۰ • ارتقا یافته',
    price: DESERT_BEAST_PRICE,
    playable: true,
    defaultOwned: false,
    physics: {
      chassisMass: 96, // 1.2x heavier motocross frame
      rearMotorTorqueBonus: 120, // massive climbing torque
      maxWheelSpeedBonus: 8.2, // higher base top speed
      frontForkFreqBonus: 0.68, // stiffer off-road forks
      frontForkDampingBonus: 0.06,
      frontForkTravelBonus: 0.045, // heavy-duty suspension travel
      rearShockFreqBonus: 0.74, // stiffer rear coil spring
      rearShockDampingBonus: 0.06,
      rearSwingarmLimitDeg: 29,
      wheelFrictionBonus: 0.16, // deep off-road knobby grip
      leanTorqueBonus: 46, // stiffer air-rotation control
      wheelVisualRadius: 0.388, // larger off-road wheel profile
    },
  },
};

export const SHOWCASE_BIKES: Record<ShowcaseBikeId, ShowcaseBikeMeta> = {
  cross125: BIKE_CATALOG.cross125,
  desert_beast: BIKE_CATALOG.desert_beast,
  suzuki1000: BIKE_CATALOG.suzuki1000,
};

export const SHOWCASE_BIKE_ORDER: ShowcaseBikeId[] = ['cross125', 'desert_beast', 'suzuki1000'];
export const PLAYABLE_BIKE_IDS: PlayableBikeId[] = ['cross125', 'desert_beast', 'suzuki1000'];

export interface BikeUpgradeSet {
  engine: number; // 1..10
  suspension: number; // 1..10
  tires: number; // 1..10
  balance: number; // 1..10
  exhaust: number; // 1..10
  gearbox: number; // 1..10
}

export function createDefaultBikeUpgrades(): BikeUpgradeSet {
  return {
    engine: 1,
    suspension: 1,
    tires: 1,
    balance: 1,
    exhaust: 1,
    gearbox: 1,
  };
}

export interface BikePerformanceBarMetric {
  key: 'topSpeed' | 'torque' | 'suspension' | 'balance';
  valueLabel: string;
  ratio: number; // 0..1
}

/**
 * Computes the 4 live Garage performance meters:
 * - سرعت نهایی (Top Speed)
 * - شتاب و گشتاور (Torque & Acceleration)
 * - نرمی کمک‌فنر (Suspension Plushness)
 * - تعادل و کنترل (Balance & Stability)
 */
export function computeBikePerformanceBars(
  bikeId: PlayableBikeId,
  upgrades: BikeUpgradeSet
): BikePerformanceBarMetric[] {
  const bike = BIKE_CATALOG[bikeId] ?? BIKE_CATALOG.cross125;
  const eng = upgrades.engine - 1;
  const sus = upgrades.suspension - 1;
  const bal = upgrades.balance - 1;
  const exh = upgrades.exhaust - 1;
  const gbx = upgrades.gearbox - 1;

  const isBeast = bikeId === 'desert_beast';

  const topSpeedVal = Math.round(
    (bikeId==='suzuki1000'?245:isBeast ? 215 : 165) + eng * 6 + exh * 4 + gbx * 2
  );
  const torqueVal = Math.round(
    320 + bike.physics.rearMotorTorqueBonus + eng * 34 + exh * 14 + gbx * 18
  );
  const suspensionVal = +(
    (bikeId==='suzuki1000'?0.42:isBeast ? 0.62 : 0.48) +
    sus * 0.04
  ).toFixed(2);
  const balanceVal = Math.round(
    185 + bike.physics.leanTorqueBonus + bal * 26 + gbx * 4
  );

  const clamp01 = (v: number) => Math.max(0.12, Math.min(1, v));

  return [
    {
      key: 'topSpeed',
      valueLabel: formatPersianNumber(topSpeedVal),
      ratio: clamp01((topSpeedVal - 110) / 210),
    },
    {
      key: 'torque',
      valueLabel: formatPersianNumber(torqueVal),
      ratio: clamp01((torqueVal - 220) / 720),
    },
    {
      key: 'suspension',
      valueLabel: formatPersianDecimal(suspensionVal, 2),
      ratio: clamp01((suspensionVal - 0.35) / 0.68),
    },
    {
      key: 'balance',
      valueLabel: formatPersianNumber(balanceVal),
      ratio: clamp01((balanceVal - 130) / 380),
    },
  ];
}
