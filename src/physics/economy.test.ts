import test from 'node:test';
import assert from 'node:assert/strict';
import { EndlessTerrainStream } from './terrain';
import { getUpgradeCost, MAX_UPGRADE_LEVEL, STAGE_LIST, STAGES } from './stages';
import { MotorcycleWorld, ROAD_COIN_VALUE, WHEELIE_REWARD_COINS } from './motorcycleWorld';
import { DEFAULT_PHYSICS_CONFIG } from './types';

test('Every generated road coin across Chalus Road and Lut Desert is strictly worth 5 coins', () => {
  for (const stage of STAGE_LIST) {
    const stream = new EndlessTerrainStream(stage.id);
    stream.ensureGeneratedTo(1200);
    const coins = stream.collectibles.filter((c) => c.kind === 'coin');
    assert.ok(coins.length > 40, `expected coins on ${stage.id}`);
    for (const c of coins) {
      assert.equal(c.value, ROAD_COIN_VALUE, `coin at x=${c.x} must equal ${ROAD_COIN_VALUE}`);
      assert.equal(c.value, 5);
    }
  }
});

test('STAGE_LIST exposes ONLY Chalus Road and Lut Desert (Moon is completely removed)', () => {
  assert.equal(STAGE_LIST.length, 2);
  assert.deepEqual(
    STAGE_LIST.map((s) => s.id),
    ['countryside', 'desert']
  );
  assert.equal(STAGES.countryside.name, 'جاده چالوس');
  assert.equal(STAGES.desert.name, 'کویر لوت');
  assert.ok(Boolean(STAGES.countryside.previewImageUrl));
  assert.ok(Boolean(STAGES.desert.previewImageUrl));
});

test('Upgrade cost curve scales smoothly for the 5-coin / 20-coin wheelie economy', () => {
  assert.equal(getUpgradeCost(1), 120);
  for (let lvl = 1; lvl < MAX_UPGRADE_LEVEL - 1; lvl++) {
    assert.ok(
      getUpgradeCost(lvl + 1) > getUpgradeCost(lvl),
      `level ${lvl + 1} cost must exceed level ${lvl}`
    );
  }
  assert.equal(getUpgradeCost(MAX_UPGRADE_LEVEL), 0);
});

test('Wheelie reward constant is strictly 20 coins and never double-counted in runCoins', () => {
  assert.equal(WHEELIE_REWARD_COINS, 20);
  const sim = new MotorcycleWorld(DEFAULT_PHYSICS_CONFIG, 'countryside');
  // Drive for several seconds on flat/rolling terrain collecting coins
  for (let i = 0; i < 360; i++) {
    sim.step(1 / 60, { throttle: 1, brake: 0, lean: -1, pump: false });
  }
  const tel = sim.getTelemetry();
  // Every collected coin is a multiple of 5 and every wheelie is 20 -> runCoins must be a multiple of 5
  assert.equal(tel.runCoins % 5, 0, `runCoins (${tel.runCoins}) must stay exact multiple of 5`);
  // stuntBonusCoins is a breakdown subset of runCoins, never exceeding runCoins
  assert.ok(
    tel.stuntBonusCoins <= tel.runCoins,
    `stuntBonusCoins (${tel.stuntBonusCoins}) must never exceed total runCoins (${tel.runCoins})`
  );
});
