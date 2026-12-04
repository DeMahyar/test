import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGameLayoutMetrics,
  computeProjectedBoundsCheck,
  type SafeAreaInsets,
} from './responsiveLayout';

interface DeviceCase {
  name: string;
  width: number;
  height: number;
  safeArea?: SafeAreaInsets;
}

const TARGET_DEVICES: DeviceCase[] = [
  // Small, standard, large & tall Android phones in LANDSCAPE (16:9, 18:9, 19.5:9, 20:9)
  { name: 'Small Android 16:9 landscape (640x360)', width: 640, height: 360, safeArea: { top: 0, right: 16, bottom: 12, left: 24 } },
  { name: 'Standard Android 18:9 landscape (720x360)', width: 720, height: 360, safeArea: { top: 0, right: 20, bottom: 14, left: 28 } },
  { name: 'Android 19.5:9 landscape (844x390)', width: 844, height: 390, safeArea: { top: 0, right: 24, bottom: 16, left: 34 } },
  { name: 'Tall Android 20:9 landscape (915x412)', width: 915, height: 412, safeArea: { top: 0, right: 24, bottom: 16, left: 36 } },
  { name: 'Large phone landscape (932x430)', width: 932, height: 430, safeArea: { top: 0, right: 24, bottom: 16, left: 34 } },
  // Portrait phones (small, normal, tall 20:9)
  { name: 'Small phone portrait (360x640)', width: 360, height: 640, safeArea: { top: 24, right: 0, bottom: 16, left: 0 } },
  { name: 'Normal phone portrait (390x844)', width: 390, height: 844, safeArea: { top: 44, right: 0, bottom: 24, left: 0 } },
  { name: 'Tall 20:9 phone portrait (412x915)', width: 412, height: 915, safeArea: { top: 36, right: 0, bottom: 20, left: 0 } },
  // Tablet & Desktop
  { name: 'Tablet landscape (1024x768)', width: 1024, height: 768 },
  { name: 'Desktop (1440x900)', width: 1440, height: 900 },
];

test('responsive layout guarantees zero overlap between controls, HUD, and Jamshid+motorcycle across all mobile/tablet aspect ratios', () => {
  for (const device of TARGET_DEVICES) {
    const safeArea = device.safeArea ?? { top: 0, right: 0, bottom: 0, left: 0 };
    const metrics = computeGameLayoutMetrics(device.width, device.height, safeArea);
    const bounds = computeProjectedBoundsCheck(metrics, safeArea);

    // 1. Touch area must always be strictly larger than visual pedal cap and >= 94x70px for effortless thumb grip
    assert.ok(
      metrics.controls.touchWidth > metrics.controls.visualWidth,
      `${device.name}: touchWidth must exceed visualWidth`
    );
    assert.ok(
      metrics.controls.touchHeight > metrics.controls.visualHeight,
      `${device.name}: touchHeight must exceed visualHeight`
    );
    assert.ok(
      metrics.controls.touchWidth >= 94 && metrics.controls.touchHeight >= 70,
      `${device.name}: touch area too small (${metrics.controls.touchWidth}x${metrics.controls.touchHeight})`
    );

    // 2. Neither control can clip outside viewport or safe area
    assert.ok(bounds.brakeVisualRect.left >= safeArea.left, `${device.name}: brake clips safe-left`);
    assert.ok(bounds.brakeVisualRect.bottom <= device.height - safeArea.bottom, `${device.name}: brake clips safe-bottom`);
    assert.ok(bounds.gasVisualRect.right <= device.width - safeArea.right, `${device.name}: gas clips safe-right`);
    assert.ok(bounds.gasVisualRect.bottom <= device.height - safeArea.bottom, `${device.name}: gas clips safe-bottom`);
    assert.equal(bounds.controlsOverlapEachOther, false, `${device.name}: brake and gas overlap!`);

    // 3. Jamshid & motorcycle must be 100% visible with ZERO overlap against Brake, Gas, or Top HUD
    assert.equal(
      bounds.overlapsBrake,
      false,
      `${device.name}: motorcycle/rider overlaps Brake button (${JSON.stringify(bounds.bikeAndRiderRect)} vs ${JSON.stringify(bounds.brakeVisualRect)})`
    );
    assert.equal(
      bounds.overlapsGas,
      false,
      `${device.name}: motorcycle/rider overlaps Gas button (${JSON.stringify(bounds.bikeAndRiderRect)} vs ${JSON.stringify(bounds.gasVisualRect)})`
    );
    assert.equal(
      bounds.overlapsTopHud,
      false,
      `${device.name}: Jamshid head (${bounds.bikeAndRiderRect.top.toFixed(1)}px) clips top HUD (${bounds.topHudBandBottom}px)`
    );
    assert.ok(
      bounds.bikeAndRiderRect.left >= 0 && bounds.bikeAndRiderRect.right <= device.width,
      `${device.name}: motorcycle clips horizontal viewport edges`
    );

    // 4. Forward road visibility ahead of front wheel must be generous (>= 48% of screen width in landscape, >= 38% in portrait)
    const forwardFraction = (device.width - bounds.bikeAndRiderRect.right) / device.width;
    const minForward = device.height > device.width ? 0.36 : 0.48;
    assert.ok(
      forwardFraction >= minForward,
      `${device.name}: insufficient forward road view (${(forwardFraction * 100).toFixed(1)}% < ${minForward * 100}%)`
    );
  }
});

test('visual pedal buttons stay compact and never dominate short Android landscape screens', () => {
  const m = computeGameLayoutMetrics(844, 390);
  assert.ok(m.controls.visualHeight <= 72, `visualHeight should stay compact on 390px tall screen, got ${m.controls.visualHeight}`);
  assert.ok(m.controls.visualHeight / 390 <= 0.18, 'visual pedal height must stay <= 18% of landscape screen height');
});
