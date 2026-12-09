/**
 * Offline Asset Pre-Bake Pipeline (`scripts/bake-assets.ts`).
 *
 * Moves all expensive pixel-by-pixel BFS flood-fill, anti-aliased edge de-fringing,
 * wheel reconstruction, suspension separation, connected-component UI sheet cropping,
 * 2-state zero-shift pedal normalization, needle pivot detection, and far-limb shading
 * OUT of the browser Main Thread into a one-time pre-bake pass producing crisp,
 * GPU-friendly transparent WebP sprites and a typed manifest (`public/assets/baked/manifest.json`).
 *
 * Run with: `npx --yes tsx scripts/bake-assets.ts`
 */

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  BIKE_BLUEPRINT_GEOM,
  BIKE2_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM,
  RIDER2_BLUEPRINT_GEOM,
  removeWhiteBackgroundFloodFill,
  separateBikeLayers,
} from '../src/assets/customSpriteProcessor';
import {
  cropSpriteBuffer,
  detectNeedlePivotCap,
  normalizeTwoStatePedalFrames,
  removeUiSheetWhiteBackground,
  segmentConnectedSprites,
  type NeedlePivotMetrics,
  type RgbaBuffer,
  type SpriteBox,
} from '../src/assets/uiSpriteProcessor';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'public/assets/baked');

const SOURCE_FILES = {
  motorcycle: path.join(ROOT, 'public/assets/aistudio/Generated_Image_December_01__2026_-_9_48PM_4df85f01.jpg'),
  motorcycle2: path.join(ROOT, 'public/assets/aistudio/Custom_dirt_bike_motorcycle_profile_11493400_f8e017fc.jpg'),
  combinedRef: path.join(ROOT, 'public/assets/aistudio/Generated_Image_December_01__2026_-_9_45PM_8658cb1c.jpg'),
  rider: path.join(ROOT, 'public/assets/aistudio/Generated_Image_December_01__2026_-_9_41PM_98317c74.jpg'),
  tehranBg: path.join(ROOT, 'public/assets/aistudio/new_4ef81f51.jpg'),
  topHud: path.join(ROOT, 'public/assets/aistudio/Generated_Image_December_01__2026_-_10_19PM_6f67e0f1.jpg'),
  garageUi: path.join(ROOT, 'public/assets/aistudio/Generated_Image_December_01__2026_-_10_21PM_26281078.jpg'),
  gasPedal: path.join(ROOT, 'public/assets/aistudio/Generated_Image_December_01__2026_-_10_23PM_98826c5d.jpg'),
  brakePedal: path.join(ROOT, 'public/assets/aistudio/Generated_Image_December_01__2026_-_10_24PM_56ecea64.jpg'),
  speedometer: path.join(ROOT, 'public/assets/aistudio/Generated_Image_December_01__2026_-_10_26PM_7664f335.jpg'),
};

const JAMSHID_PARTS_DIR = path.join(ROOT, 'public/Jamshid_Character_Assets');
const JAMSHID_PART_FILES: Record<string, { rel: string; backPass: boolean }> = {
  arm_left_upper: { rel: 'Arms/arm_left_upper.png', backPass: true },
  arm_left_forearm: { rel: 'Arms/arm_left_forearm.png', backPass: true },
  hand_left: { rel: 'Hands/hand_left.png', backPass: true },
  leg_left_thigh: { rel: 'Legs/leg_left_thigh.png', backPass: true },
  leg_left_shin: { rel: 'Legs/leg_left_shin.png', backPass: true },
  shoe_left: { rel: 'Shoes/shoe_left.png', backPass: true },
  pelvis: { rel: 'Legs/pelvis.png', backPass: false },
  neck: { rel: 'Head/neck.png', backPass: false },
  torso_tshirt: { rel: 'Torso/torso_tshirt.png', backPass: false },
  torso_jacket: { rel: 'Torso/torso_jacket.png', backPass: false },
  head_base: { rel: 'Head/head_base.png', backPass: false },
  face: { rel: 'Head/face.png', backPass: false },
  hair: { rel: 'Head/hair.png', backPass: false },
  leg_right_thigh: { rel: 'Legs/leg_right_thigh.png', backPass: false },
  leg_right_shin: { rel: 'Legs/leg_right_shin.png', backPass: false },
  shoe_right: { rel: 'Shoes/shoe_right.png', backPass: false },
  arm_right_upper: { rel: 'Arms/arm_right_upper.png', backPass: false },
  arm_right_forearm: { rel: 'Arms/arm_right_forearm.png', backPass: false },
  hand_right: { rel: 'Hands/hand_right.png', backPass: false },
};

interface BakedAssetEntry {
  url: string;
  width: number;
  height: number;
  nativeWidth: number;
  nativeHeight: number;
  bytes: number;
}

interface BakedLinkEntry extends BakedAssetEntry {
  pivotX: number;
  pivotY: number;
  axleX: number;
  axleY: number;
  lengthPx: number;
  scaleFactor: number;
}

async function decodeToRgba(filePath: string): Promise<RgbaBuffer> {
  const { data, info } = await sharp(filePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    rgba: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
    width: info.width,
    height: info.height,
  };
}

async function writeRgbaWebp(
  relOutPath: string,
  rgba: Uint8ClampedArray,
  nativeWidth: number,
  nativeHeight: number,
  maxDim: number,
  quality = 90
): Promise<BakedAssetEntry> {
  const fullPath = path.join(OUT_DIR, relOutPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });

  const scale = Math.min(1, maxDim / Math.max(nativeWidth, nativeHeight));
  const width = Math.max(1, Math.round(nativeWidth * scale));
  const height = Math.max(1, Math.round(nativeHeight * scale));

  let pipe = sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), {
    raw: { width: nativeWidth, height: nativeHeight, channels: 4 },
  });
  if (width !== nativeWidth || height !== nativeHeight) {
    pipe = pipe.resize(width, height, { kernel: 'lanczos3' });
  }
  const outBuf = await pipe
    .webp({ quality, alphaQuality: 96, effort: 5 })
    .toBuffer();

  fs.writeFileSync(fullPath, outBuf);
  return {
    url: `/assets/baked/${relOutPath.replace(/\\/g, '/')}`,
    width,
    height,
    nativeWidth,
    nativeHeight,
    bytes: outBuf.byteLength,
  };
}

function findNearestBox(
  boxes: SpriteBox[],
  normX: number,
  normY: number,
  sheetW: number,
  sheetH: number
): SpriteBox | null {
  const tx = normX * sheetW;
  const ty = normY * sheetH;
  let best: SpriteBox | null = null;
  let bestDist = Infinity;
  for (const box of boxes) {
    const d = Math.hypot(box.centerX - tx, box.centerY - ty);
    if (d < bestDist) {
      bestDist = d;
      best = box;
    }
  }
  return best;
}

async function bakeCropBox(
  relOutPath: string,
  sheet: RgbaBuffer,
  box: SpriteBox | null,
  maxDim: number,
  padPx = 2,
  quality = 90
): Promise<BakedAssetEntry | null> {
  if (!box) return null;
  const cropped = cropSpriteBuffer(sheet.rgba, sheet.width, sheet.height, box, padPx);
  return writeRgbaWebp(relOutPath, cropped.rgba, cropped.width, cropped.height, maxDim, quality);
}

async function main() {
  const tStart = Date.now();
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  console.log('Baking gameplay motorcycles (Bike 1 + Bike 2) & rider assets...');
  const bakeLink = async (
    outName: string,
    link: ReturnType<typeof separateBikeLayers>['rearSwingarm'],
    maxDim: number
  ): Promise<BakedLinkEntry> => {
    const entry = await writeRgbaWebp(outName, link.rgba, link.width, link.height, maxDim, 92);
    const scaleFactor = entry.width / link.width;
    return {
      ...entry,
      pivotX: link.pivotX * scaleFactor,
      pivotY: link.pivotY * scaleFactor,
      axleX: link.axleX * scaleFactor,
      axleY: link.axleY * scaleFactor,
      lengthPx: link.lengthPx * scaleFactor,
      scaleFactor,
    };
  };

  // 1A. Bike 1 ("کراس ۱۲۵ (ساده)")
  const bikeBuf = await decodeToRgba(SOURCE_FILES.motorcycle);
  removeWhiteBackgroundFloodFill(bikeBuf.rgba, bikeBuf.width, bikeBuf.height, {
    bgThreshold: 232,
    maxChroma: 26,
    removeEnclosedWhitePockets: true,
    enclosedPocketThreshold: 240,
    defringePasses: 2,
  });
  const bike1Thumb = await writeRgbaWebp(
    'moto/bike1_thumb.webp',
    bikeBuf.rgba,
    bikeBuf.width,
    bikeBuf.height,
    340,
    90
  );
  const separated = separateBikeLayers(
    bikeBuf.rgba,
    bikeBuf.width,
    bikeBuf.height,
    BIKE_BLUEPRINT_GEOM
  );

  const bikeChassis = await writeRgbaWebp(
    'moto/bike1_chassis.webp',
    separated.chassisRgba,
    bikeBuf.width,
    bikeBuf.height,
    1024,
    92
  );
  const wheel = await writeRgbaWebp(
    'moto/bike1_wheel.webp',
    separated.wheel.rgba,
    separated.wheel.size,
    separated.wheel.size,
    320,
    92
  );
  const rearSwingarm = await bakeLink('moto/bike1_rear_swingarm.webp', separated.rearSwingarm, 320);
  const frontForkLeg = await bakeLink('moto/bike1_front_fork_leg.webp', separated.frontForkLeg, 320);

  // 1B. Bike 2 ("هیولای طلایی کویر") — border-starting BFS + enclosed spoke/frame pockets
  const bike2Buf = await decodeToRgba(SOURCE_FILES.motorcycle2);
  removeWhiteBackgroundFloodFill(bike2Buf.rgba, bike2Buf.width, bike2Buf.height, {
    bgThreshold: 232,
    maxChroma: 26,
    removeEnclosedWhitePockets: true,
    enclosedPocketThreshold: 240,
    defringePasses: 2,
  });
  const bike2Thumb = await writeRgbaWebp(
    'moto/bike2_thumb.webp',
    bike2Buf.rgba,
    bike2Buf.width,
    bike2Buf.height,
    340,
    90
  );
  const separated2 = separateBikeLayers(
    bike2Buf.rgba,
    bike2Buf.width,
    bike2Buf.height,
    BIKE2_BLUEPRINT_GEOM
  );

  const bike2Chassis = await writeRgbaWebp(
    'moto/bike2_chassis.webp',
    separated2.chassisRgba,
    bike2Buf.width,
    bike2Buf.height,
    1024,
    92
  );
  const bike2Wheel = await writeRgbaWebp(
    'moto/bike2_wheel.webp',
    separated2.wheel.rgba,
    separated2.wheel.size,
    separated2.wheel.size,
    320,
    92
  );
  const bike2RearSwingarm = await bakeLink('moto/bike2_rear_swingarm.webp', separated2.rearSwingarm, 320);
  const bike2FrontForkLeg = await bakeLink('moto/bike2_front_fork_leg.webp', separated2.frontForkLeg, 320);

  // 2. Seated Rider (strict border-starting BFS preserving white eyes, undershirt, sneakers)
  const riderBuf = await decodeToRgba(SOURCE_FILES.rider);
  removeWhiteBackgroundFloodFill(riderBuf.rgba, riderBuf.width, riderBuf.height, {
    bgThreshold: 232,
    maxChroma: 26,
    removeEnclosedWhitePockets: false,
    defringePasses: 2,
  });
  const riderSeated = await writeRgbaWebp(
    'moto/rider_seated.webp',
    riderBuf.rgba,
    riderBuf.width,
    riderBuf.height,
    768,
    92
  );

  console.log('Baking UI sprite sheets (pedals, speedometer, top HUD, garage UI)...');
  // 3. Gas Pedal 2-State Sheet
  const gasSheet = await decodeToRgba(SOURCE_FILES.gasPedal);
  removeUiSheetWhiteBackground(gasSheet.rgba, gasSheet.width, gasSheet.height);
  const gasBoxes = segmentConnectedSprites(gasSheet.rgba, gasSheet.width, gasSheet.height, {
    minPixels: 4000,
    rowTolerancePx: 400,
  }).sort((a, b) => a.centerX - b.centerX);
  const gasPair = normalizeTwoStatePedalFrames(
    cropSpriteBuffer(gasSheet.rgba, gasSheet.width, gasSheet.height, gasBoxes[0], 2),
    cropSpriteBuffer(gasSheet.rgba, gasSheet.width, gasSheet.height, gasBoxes[1], 2)
  );
  const gasNormal = await writeRgbaWebp('ui/gas_normal.webp', gasPair.normal.rgba, gasPair.normal.width, gasPair.normal.height, 280, 90);
  const gasPressed = await writeRgbaWebp('ui/gas_pressed.webp', gasPair.pressed.rgba, gasPair.pressed.width, gasPair.pressed.height, 280, 90);

  // 4. Brake Pedal 2-State Sheet
  const brakeSheet = await decodeToRgba(SOURCE_FILES.brakePedal);
  removeUiSheetWhiteBackground(brakeSheet.rgba, brakeSheet.width, brakeSheet.height);
  const brakeBoxes = segmentConnectedSprites(brakeSheet.rgba, brakeSheet.width, brakeSheet.height, {
    minPixels: 4000,
    rowTolerancePx: 400,
  }).sort((a, b) => a.centerX - b.centerX);
  const brakePair = normalizeTwoStatePedalFrames(
    cropSpriteBuffer(brakeSheet.rgba, brakeSheet.width, brakeSheet.height, brakeBoxes[0], 2),
    cropSpriteBuffer(brakeSheet.rgba, brakeSheet.width, brakeSheet.height, brakeBoxes[1], 2)
  );
  const brakeNormal = await writeRgbaWebp('ui/brake_normal.webp', brakePair.normal.rgba, brakePair.normal.width, brakePair.normal.height, 280, 90);
  const brakePressed = await writeRgbaWebp('ui/brake_pressed.webp', brakePair.pressed.rgba, brakePair.pressed.width, brakePair.pressed.height, 280, 90);

  // 5. Speedometer Dial + Needle Sheet
  const speedoSheet = await decodeToRgba(SOURCE_FILES.speedometer);
  removeUiSheetWhiteBackground(speedoSheet.rgba, speedoSheet.width, speedoSheet.height);
  const speedoBoxes = segmentConnectedSprites(speedoSheet.rgba, speedoSheet.width, speedoSheet.height, {
    minPixels: 3000,
    rowTolerancePx: 600,
  }).sort((a, b) => a.centerX - b.centerX);
  const dialBuf = cropSpriteBuffer(speedoSheet.rgba, speedoSheet.width, speedoSheet.height, speedoBoxes[0], 2);
  const needleBuf = cropSpriteBuffer(speedoSheet.rgba, speedoSheet.width, speedoSheet.height, speedoBoxes[1], 2);
  const speedoDial = await writeRgbaWebp('ui/speedo_dial.webp', dialBuf.rgba, dialBuf.width, dialBuf.height, 360, 92);
  const speedoNeedle = await writeRgbaWebp('ui/speedo_needle.webp', needleBuf.rgba, needleBuf.width, needleBuf.height, 240, 92);
  const needlePivot: NeedlePivotMetrics = detectNeedlePivotCap(needleBuf);

  // 6. Top HUD Sheet
  const topSheet = await decodeToRgba(SOURCE_FILES.topHud);
  removeUiSheetWhiteBackground(topSheet.rgba, topSheet.width, topSheet.height);
  const topBoxes = segmentConnectedSprites(topSheet.rgba, topSheet.width, topSheet.height, {
    minPixels: 2000,
  });
  const tw = topSheet.width;
  const th = topSheet.height;
  const topUi = {
    btnSoundOn: await bakeCropBox('ui/btn_sound_on.webp', topSheet, findNearestBox(topBoxes, 0.123, 0.202, tw, th), 160),
    btnSoundMuted: await bakeCropBox('ui/btn_sound_muted.webp', topSheet, findNearestBox(topBoxes, 0.310, 0.202, tw, th), 160),
    btnRestart: await bakeCropBox('ui/btn_restart.webp', topSheet, findNearestBox(topBoxes, 0.497, 0.202, tw, th), 160),
    btnHome: await bakeCropBox('ui/btn_home.webp', topSheet, findNearestBox(topBoxes, 0.688, 0.202, tw, th), 160),
    btnPause: await bakeCropBox('ui/btn_pause.webp', topSheet, findNearestBox(topBoxes, 0.875, 0.202, tw, th), 160),
    timerCapsule: await bakeCropBox('ui/timer_capsule.webp', topSheet, findNearestBox(topBoxes, 0.231, 0.498, tw, th), 240),
    iconStopwatch: await bakeCropBox('ui/icon_stopwatch.webp', topSheet, findNearestBox(topBoxes, 0.503, 0.492, tw, th), 128),
    iconCoin: await bakeCropBox('ui/icon_coin.webp', topSheet, findNearestBox(topBoxes, 0.117, 0.794, tw, th), 128),
    iconFuel: await bakeCropBox('ui/icon_fuel.webp', topSheet, findNearestBox(topBoxes, 0.274, 0.794, tw, th), 128),
    iconFlag: await bakeCropBox('ui/icon_flag.webp', topSheet, findNearestBox(topBoxes, 0.429, 0.790, tw, th), 128),
    hudBarFrame: await bakeCropBox('ui/hud_bar_frame.webp', topSheet, findNearestBox(topBoxes, 0.738, 0.797, tw, th), 320),
  };

  console.log('Baking Garage UI, Tehran Garage BG & Combined Showcase...');
  // 7. Garage UI Sheet
  const garageSheet = await decodeToRgba(SOURCE_FILES.garageUi);
  removeUiSheetWhiteBackground(garageSheet.rgba, garageSheet.width, garageSheet.height);
  const garageBoxes = segmentConnectedSprites(garageSheet.rgba, garageSheet.width, garageSheet.height, {
    minPixels: 2000,
  });
  const gw = garageSheet.width;
  const gh = garageSheet.height;
  const garageUi = {
    upgradeEngine: await bakeCropBox('garage/upgrade_engine.webp', garageSheet, findNearestBox(garageBoxes, 0.122, 0.213, gw, gh), 192),
    upgradeSuspension: await bakeCropBox('garage/upgrade_suspension.webp', garageSheet, findNearestBox(garageBoxes, 0.293, 0.213, gw, gh), 192),
    upgradeTires: await bakeCropBox('garage/upgrade_tires.webp', garageSheet, findNearestBox(garageBoxes, 0.122, 0.511, gw, gh), 192),
    upgradeBalance: await bakeCropBox('garage/upgrade_balance.webp', garageSheet, findNearestBox(garageBoxes, 0.293, 0.511, gw, gh), 192),
    btnPrev: await bakeCropBox('garage/btn_prev.webp', garageSheet, findNearestBox(garageBoxes, 0.108, 0.811, gw, gh), 160),
    btnNext: await bakeCropBox('garage/btn_next.webp', garageSheet, findNearestBox(garageBoxes, 0.297, 0.811, gw, gh), 160),
    btnPrimaryGreen: await bakeCropBox('garage/btn_primary_green.webp', garageSheet, findNearestBox(garageBoxes, 0.571, 0.172, gw, gh), 320),
    btnAccentGold: await bakeCropBox('garage/btn_accent_gold.webp', garageSheet, findNearestBox(garageBoxes, 0.571, 0.391, gw, gh), 320),
    btnDarkFrosted: await bakeCropBox('garage/btn_dark_frosted.webp', garageSheet, findNearestBox(garageBoxes, 0.571, 0.607, gw, gh), 320),
    btnDarkFrostedAlt: await bakeCropBox('garage/btn_dark_frosted_alt.webp', garageSheet, findNearestBox(garageBoxes, 0.571, 0.826, gw, gh), 320),
    garageCardFrame: await bakeCropBox('garage/garage_card_frame.webp', garageSheet, findNearestBox(garageBoxes, 0.863, 0.382, gw, gh), 320),
    garageCoin: await bakeCropBox('garage/garage_coin.webp', garageSheet, findNearestBox(garageBoxes, 0.867, 0.820, gw, gh), 128),
  };

  // 8. Combined Showcase for Garage
  const combBuf = await decodeToRgba(SOURCE_FILES.combinedRef);
  removeWhiteBackgroundFloodFill(combBuf.rgba, combBuf.width, combBuf.height, {
    bgThreshold: 232,
    maxChroma: 26,
    removeEnclosedWhitePockets: false,
    defringePasses: 2,
  });
  const cw = combBuf.width;
  const ch = combBuf.height;
  const cd = combBuf.rgba;
  const rearR2 = (BIKE_BLUEPRINT_GEOM.wheelRadiusPx - 36) ** 2;
  const frontR2 = (BIKE_BLUEPRINT_GEOM.wheelRadiusPx - 36) ** 2;
  for (let y = 700; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const dr2 = (x - BIKE_BLUEPRINT_GEOM.rearAxleX) ** 2 + (y - BIKE_BLUEPRINT_GEOM.rearAxleY) ** 2;
      const df2 = (x - BIKE_BLUEPRINT_GEOM.frontAxleX) ** 2 + (y - BIKE_BLUEPRINT_GEOM.frontAxleY) ** 2;
      const inWheelSpokes = y >= 1120 && (dr2 <= rearR2 || df2 <= frontR2);
      const inHandlebarCableLoop = x >= 1340 && x <= 1560 && y >= 720 && y <= 880;
      const inLowerFrameGap = x >= 820 && x <= 1040 && y >= 1220 && y <= 1480;
      if (inWheelSpokes || inHandlebarCableLoop || inLowerFrameGap) {
        const p = (y * cw + x) * 4;
        if (cd[p] >= 232 && cd[p + 1] >= 232 && cd[p + 2] >= 232) {
          cd[p + 3] = 0;
        }
      }
    }
  }
  const combinedShowcase = await writeRgbaWebp(
    'garage/combined_showcase.webp',
    combBuf.rgba,
    combBuf.width,
    combBuf.height,
    920,
    90
  );

  // 9. Nostalgic Tehran Garage Background (1600px wide crisp WebP ~130KB instead of 3.5MB JPEG)
  const bgMeta = await sharp(SOURCE_FILES.tehranBg).metadata();
  const bgPath = path.join(OUT_DIR, 'garage/tehran_bg.webp');
  fs.mkdirSync(path.dirname(bgPath), { recursive: true });
  const bgBuf = await sharp(SOURCE_FILES.tehranBg)
    .resize(1600, Math.round((1600 * (bgMeta.height || 1536)) / (bgMeta.width || 2752)), { kernel: 'lanczos3' })
    .webp({ quality: 84, effort: 5 })
    .toBuffer();
  fs.writeFileSync(bgPath, bgBuf);
  const bgOutMeta = await sharp(bgBuf).metadata();
  const tehranBg: BakedAssetEntry = {
    url: '/assets/baked/garage/tehran_bg.webp',
    width: bgOutMeta.width || 1600,
    height: bgOutMeta.height || 893,
    nativeWidth: bgMeta.width || 2752,
    nativeHeight: bgMeta.height || 1536,
    bytes: bgBuf.byteLength,
  };

  console.log('Baking 19 articulated Jamshid ragdoll body parts...');
  // 10. Articulated Jamshid Ragdoll Parts (220px max WebP with far-side depth tint pre-baked!)
  const ragdollParts: Record<string, BakedAssetEntry> = {};
  for (const [slotId, info] of Object.entries(JAMSHID_PART_FILES)) {
    const srcPath = path.join(JAMSHID_PARTS_DIR, info.rel);
    const buf = await decodeToRgba(srcPath);
    if (info.backPass) {
      // Pre-bake 20% 2.5D depth darkening into far-side limbs (zero runtime ctx.filter / canvas baking)
      const d = buf.rgba;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 0) {
          d[i] = Math.round(d[i] * 0.8 + 10 * 0.2);
          d[i + 1] = Math.round(d[i + 1] * 0.8 + 14 * 0.2);
          d[i + 2] = Math.round(d[i + 2] * 0.8 + 24 * 0.2);
        }
      }
    }
    ragdollParts[slotId] = await writeRgbaWebp(
      `ragdoll/${slotId}.webp`,
      buf.rgba,
      buf.width,
      buf.height,
      220,
      90
    );
  }

  const manifest = {
    version: 2,
    generatedAt: new Date().toISOString(),
    bikeBlueprint: {
      metersPerPx: BIKE_BLUEPRINT_GEOM.metersPerPx,
      nativeWidth: BIKE_BLUEPRINT_GEOM.nativeWidth,
      nativeHeight: BIKE_BLUEPRINT_GEOM.nativeHeight,
      wheelCenterPx: separated.wheel.center * (wheel.width / separated.wheel.size),
      wheelRadiusPx: separated.wheel.radiusPx * (wheel.width / separated.wheel.size),
    },
    bike2Blueprint: {
      metersPerPx: BIKE2_BLUEPRINT_GEOM.metersPerPx,
      nativeWidth: BIKE2_BLUEPRINT_GEOM.nativeWidth,
      nativeHeight: BIKE2_BLUEPRINT_GEOM.nativeHeight,
      wheelCenterPx: separated2.wheel.center * (bike2Wheel.width / separated2.wheel.size),
      wheelRadiusPx: separated2.wheel.radiusPx * (bike2Wheel.width / separated2.wheel.size),
    },
    riderBlueprint: {
      nativeWidth: RIDER_BLUEPRINT_GEOM.nativeWidth,
      nativeHeight: RIDER_BLUEPRINT_GEOM.nativeHeight,
      hipPivotX: RIDER_BLUEPRINT_GEOM.hipPivotX,
      hipPivotY: RIDER_BLUEPRINT_GEOM.hipPivotY,
      relativeScale: RIDER_BLUEPRINT_GEOM.relativeScale,
      restPitchRad: RIDER_BLUEPRINT_GEOM.restPitchRad,
    },
    rider2Blueprint: {
      nativeWidth: RIDER2_BLUEPRINT_GEOM.nativeWidth,
      nativeHeight: RIDER2_BLUEPRINT_GEOM.nativeHeight,
      hipPivotX: RIDER2_BLUEPRINT_GEOM.hipPivotX,
      hipPivotY: RIDER2_BLUEPRINT_GEOM.hipPivotY,
      relativeScale: RIDER2_BLUEPRINT_GEOM.relativeScale,
      restPitchRad: RIDER2_BLUEPRINT_GEOM.restPitchRad,
    },
    needlePivot,
    moto: {
      bikeChassis,
      wheel,
      rearSwingarm,
      frontForkLeg,
      riderSeated,
      bikes: {
        cross125: {
          bikeChassis,
          wheel,
          rearSwingarm,
          frontForkLeg,
          thumbnail: bike1Thumb,
        },
        desert_beast: {
          bikeChassis: bike2Chassis,
          wheel: bike2Wheel,
          rearSwingarm: bike2RearSwingarm,
          frontForkLeg: bike2FrontForkLeg,
          thumbnail: bike2Thumb,
        },
      },
    },
    gameplayUi: {
      gasNormal,
      gasPressed,
      brakeNormal,
      brakePressed,
      speedoDial,
      speedoNeedle,
      ...topUi,
    },
    garage: {
      tehranBg,
      combinedShowcase,
      ...garageUi,
    },
    ragdollParts,
  };

  const manifestJson = JSON.stringify(manifest, null, 2);
  const manifestPath = path.join(OUT_DIR, 'manifest.json');
  fs.writeFileSync(manifestPath, manifestJson);
  fs.writeFileSync(path.join(ROOT, 'src/assets/bakedManifest.json'), manifestJson);

  // Compute exact size summary by priority group
  const sumGroup = (items: Array<BakedAssetEntry | null>) => {
    let bytes = 0;
    let rgba = 0;
    let count = 0;
    for (const it of items) {
      if (!it) continue;
      bytes += it.bytes;
      rgba += it.width * it.height * 4;
      count++;
    }
    return { count, kb: +(bytes / 1024).toFixed(1), rgbaMB: +(rgba / 1048576).toFixed(2) };
  };

  const gpStats = sumGroup([
    bikeChassis,
    wheel,
    rearSwingarm,
    frontForkLeg,
    riderSeated,
    gasNormal,
    gasPressed,
    brakeNormal,
    brakePressed,
    speedoDial,
    speedoNeedle,
    ...Object.values(topUi),
  ]);
  const ragStats = sumGroup(Object.values(ragdollParts));
  const garStats = sumGroup([tehranBg, combinedShowcase, ...Object.values(garageUi)]);

  console.log('\n=== BAKED ASSET SUMMARY ===');
  console.log('Gameplay Critical :', gpStats);
  console.log('Ragdoll Secondary :', ragStats);
  console.log('Garage Critical   :', garStats);
  console.log(
    `TOTAL Baked: ${gpStats.count + ragStats.count + garStats.count} files | ${(
      gpStats.kb +
      ragStats.kb +
      garStats.kb
    ).toFixed(1)} KB on disk | ${(gpStats.rgbaMB + ragStats.rgbaMB + garStats.rgbaMB).toFixed(
      2
    )} MB decoded RGBA | Baked in ${Date.now() - tStart}ms`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
