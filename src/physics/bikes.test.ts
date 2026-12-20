import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIKE_CATALOG,
  computeBikePerformanceBars,
  DESERT_BEAST_PRICE,
  SHOWCASE_BIKE_ORDER,
  SUZUKI_1000_PRICE,
} from './bikes';
import {
  applyBikePurchase,
  applyBikeUpgrade,
  buildArcadePhysicsConfig,
  createDefaultSaveData,
  UPGRADE_LIST,
} from './stages';
import { MotorcycleWorld } from './motorcycleWorld';

test('Motorcycle catalog configures Bike 1 free/owned, Bike 2 locked at 25,000 coins, and Suzuki 1000 locked at 50,000 coins', () => {
  assert.deepEqual(SHOWCASE_BIKE_ORDER, ['cross125', 'desert_beast', 'suzuki1000']);
  assert.equal(BIKE_CATALOG.cross125.price, 0);
  assert.equal(BIKE_CATALOG.cross125.defaultOwned, true);
  assert.equal(BIKE_CATALOG.desert_beast.price, 25000);
  assert.equal(DESERT_BEAST_PRICE, 25000);
  assert.equal(BIKE_CATALOG.desert_beast.defaultOwned, false);
  assert.equal(BIKE_CATALOG.suzuki1000.price, 50000);
  assert.equal(SUZUKI_1000_PRICE, 50000);
  assert.equal(BIKE_CATALOG.suzuki1000.defaultOwned, false);

  const save = createDefaultSaveData();
  assert.equal(save.selectedBikeId, 'cross125');
  assert.equal(save.ownedBikes.cross125, true);
  assert.equal(save.ownedBikes.suzuki1000, false);
  assert.equal(save.ownedBikes.desert_beast, false);
});

test('Purchasing Suzuki 1000 checks coin balance, deducts 50,000 coins, unlocks permanently, and selects it', () => {
  const poor = { ...createDefaultSaveData(), coins: 49999 };
  const failed = applyBikePurchase(poor, 'suzuki1000');
  assert.equal(failed.purchased, false);
  assert.equal(failed.next.coins, 49999);
  assert.equal(failed.next.ownedBikes.suzuki1000, false);
  assert.equal(failed.next.selectedBikeId, 'cross125');

  const rich = { ...createDefaultSaveData(), coins: 65000 };
  const ok = applyBikePurchase(rich, 'suzuki1000');
  assert.equal(ok.purchased, true);
  assert.equal(ok.next.coins, 15000);
  assert.equal(ok.next.ownedBikes.suzuki1000, true);
  assert.equal(ok.next.selectedBikeId, 'suzuki1000');
});

test('Purchasing Bike 2 checks coin balance, deducts 25,000 coins, unlocks permanently, and selects it', () => {
  const poor = { ...createDefaultSaveData(), coins: 24999 };
  const failed = applyBikePurchase(poor, 'desert_beast');
  assert.equal(failed.purchased, false);
  assert.equal(failed.next.coins, 24999);
  assert.equal(failed.next.ownedBikes.desert_beast, false);
  assert.equal(failed.next.selectedBikeId, 'cross125');

  const rich = { ...createDefaultSaveData(), coins: 30000 };
  const ok = applyBikePurchase(rich, 'desert_beast');
  assert.equal(ok.purchased, true);
  assert.equal(ok.next.coins, 5000);
  assert.equal(ok.next.ownedBikes.desert_beast, true);
  assert.equal(ok.next.selectedBikeId, 'desert_beast');
});

test('Bike 1 and Bike 2 maintain completely independent 6-part upgrade progress', () => {
  assert.equal(UPGRADE_LIST.length, 6);
  let save = { ...createDefaultSaveData(), coins: 40000 };

  // Cannot upgrade locked Bike 2
  const lockedTry = applyBikeUpgrade(save, 'desert_beast', 'engine');
  assert.equal(lockedTry.upgraded, false);

  // Upgrade Bike 1 engine & exhaust
  save = applyBikeUpgrade(save, 'cross125', 'engine').next;
  save = applyBikeUpgrade(save, 'cross125', 'exhaust').next;
  assert.equal(save.upgradesByBike.cross125.engine, 2);
  assert.equal(save.upgradesByBike.cross125.exhaust, 2);
  assert.equal(save.upgradesByBike.desert_beast.engine, 1);

  // Purchase Bike 2 and upgrade gearbox only on Bike 2
  save = applyBikePurchase(save, 'desert_beast').next;
  save = applyBikeUpgrade(save, 'desert_beast', 'gearbox').next;

  assert.equal(save.upgradesByBike.desert_beast.gearbox, 2);
  assert.equal(save.upgradesByBike.desert_beast.engine, 1);
  assert.equal(save.upgradesByBike.cross125.gearbox, 1);
  assert.equal(save.upgradesByBike.cross125.engine, 2);
});

test('Bike 2 physics applies 1.2x chassis mass, stiffer shocks, higher torque & top speed, and drives stably', () => {
  const baseUpgrades = createDefaultSaveData().upgrades;
  const cfg1 = buildArcadePhysicsConfig(baseUpgrades, 'countryside', undefined, 'cross125');
  const cfg2 = buildArcadePhysicsConfig(baseUpgrades, 'countryside', undefined, 'desert_beast');

  assert.equal(cfg1.chassisMass, 80);
  assert.equal(cfg2.chassisMass, 96);
  assert.ok(cfg2.rearMotorTorque > cfg1.rearMotorTorque + 100, 'Bike 2 has massive climbing torque');
  assert.ok(cfg2.maxWheelSpeed > cfg1.maxWheelSpeed + 6, 'Bike 2 has higher top speed');
  assert.ok(cfg2.frontForkFreq > cfg1.frontForkFreq, 'Bike 2 has stiffer front fork');
  assert.ok(cfg2.rearShockFreq > cfg1.rearShockFreq, 'Bike 2 has stiffer rear shock');
  assert.ok(cfg2.leanTorque > cfg1.leanTorque, 'Bike 2 has stiffer air-rotation control');

  // Verify Bike 2 settles and accelerates smoothly in Planck.js without flipping
  const sim = new MotorcycleWorld(cfg2, 'desert');
  for (let i = 0; i < 60; i++) {
    sim.step(1 / 60, { throttle: 0, brake: 0, lean: 0, pump: false });
  }
  assert.equal(sim.getTelemetry().crashed, false, 'Bike 2 settles cleanly on Lut Desert');

  for (let i = 0; i < 180; i++) {
    sim.step(1 / 60, { throttle: 1, brake: 0, lean: -1, pump: false });
  }
  const tel = sim.getTelemetry();
  assert.equal(tel.crashed, false, 'Bike 2 drives cleanly under full gas');
  assert.ok(tel.maxDistanceM > 16, `Bike 2 climbs aggressively (dist=${tel.maxDistanceM.toFixed(1)}m)`);
});

test('Performance bars compute 4 live Persian metrics reflecting bike class and upgrades', () => {
  const base = createDefaultSaveData().upgrades;
  const b1Bars = computeBikePerformanceBars('cross125', base);
  const b2Bars = computeBikePerformanceBars('desert_beast', base);

  assert.equal(b1Bars.length, 4);
  assert.equal(b2Bars.length, 4);
  assert.ok(b2Bars[0].ratio > b1Bars[0].ratio, 'Desert Beast has higher top speed bar');
  assert.ok(b2Bars[1].ratio > b1Bars[1].ratio, 'Desert Beast has higher torque bar');
  assert.ok(b2Bars[2].ratio > b1Bars[2].ratio, 'Desert Beast has higher suspension bar');
  assert.ok(b2Bars[3].ratio > b1Bars[3].ratio, 'Desert Beast has higher balance bar');
});
