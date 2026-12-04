/**
 * Full-resolution lossless offscreen HTML5 Canvas pipeline for all custom UI
 * sprite sheets (Gas pedal, Brake pedal, Speedometer + Needle, Top HUD, Garage UI)
 * plus the nostalgic Tehran garage background asset URL.
 */

import {
  cropSpriteBuffer,
  detectNeedlePivotCap,
  normalizeTwoStatePedalFrames,
  removeUiSheetWhiteBackground,
  segmentConnectedSprites,
  type NeedlePivotMetrics,
  type RgbaBuffer,
  type SpriteBox,
} from './uiSpriteProcessor';

export const TEHRAN_GARAGE_BG_URL = '/assets/aistudio/new_4ef81f51.jpg';

const SHEET_URLS = {
  topHud: '/assets/aistudio/Generated_Image_December_01__2026_-_10_19PM_6f67e0f1.jpg',
  garageUi: '/assets/aistudio/Generated_Image_December_01__2026_-_10_21PM_26281078.jpg',
  gasPedal: '/assets/aistudio/Generated_Image_December_01__2026_-_10_23PM_98826c5d.jpg',
  brakePedal: '/assets/aistudio/Generated_Image_December_01__2026_-_10_24PM_56ecea64.jpg',
  speedometer: '/assets/aistudio/Generated_Image_December_01__2026_-_10_26PM_7664f335.jpg',
} as const;

export interface ExtractedSpriteAsset {
  url: string;
  width: number;
  height: number;
}

export interface UiSpriteBundle {
  ready: boolean;
  error: string | null;
  // 2-state zero-shift normalized pedals
  gasNormal: ExtractedSpriteAsset | null;
  gasPressed: ExtractedSpriteAsset | null;
  brakeNormal: ExtractedSpriteAsset | null;
  brakePressed: ExtractedSpriteAsset | null;
  // Speedometer dial + standalone needle + exact pivot cap metrics
  speedoDial: ExtractedSpriteAsset | null;
  speedoNeedle: ExtractedSpriteAsset | null;
  needlePivot: NeedlePivotMetrics | null;
  // Top HUD icons & frosted-glass buttons
  btnSoundOn: ExtractedSpriteAsset | null;
  btnSoundMuted: ExtractedSpriteAsset | null;
  btnRestart: ExtractedSpriteAsset | null;
  btnHome: ExtractedSpriteAsset | null;
  btnPause: ExtractedSpriteAsset | null;
  timerCapsule: ExtractedSpriteAsset | null;
  iconStopwatch: ExtractedSpriteAsset | null;
  iconCoin: ExtractedSpriteAsset | null;
  iconFuel: ExtractedSpriteAsset | null;
  iconFlag: ExtractedSpriteAsset | null;
  hudBarFrame: ExtractedSpriteAsset | null;
  // Garage UI icons, buttons & frames
  upgradeEngine: ExtractedSpriteAsset | null;
  upgradeSuspension: ExtractedSpriteAsset | null;
  upgradeTires: ExtractedSpriteAsset | null;
  upgradeBalance: ExtractedSpriteAsset | null;
  garageCoin: ExtractedSpriteAsset | null;
  garageCardFrame: ExtractedSpriteAsset | null;
  btnPrimaryGreen: ExtractedSpriteAsset | null;
  btnAccentGold: ExtractedSpriteAsset | null;
  btnDarkFrosted: ExtractedSpriteAsset | null;
  btnDarkFrostedAlt: ExtractedSpriteAsset | null;
  btnPrev: ExtractedSpriteAsset | null;
  btnNext: ExtractedSpriteAsset | null;
  subscribe: (listener: () => void) => () => void;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load UI sheet: ${url}`));
    img.src = url;
  });
}

function decodeImageToFullResRgba(img: HTMLImageElement): RgbaBuffer {
  const width = img.naturalWidth;
  const height = img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not create 2D context for UI sprite processing');
  }
  ctx.drawImage(img, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  return {
    rgba: new Uint8ClampedArray(imageData.data),
    width,
    height,
  };
}

function bufferToPngDataUrl(buf: RgbaBuffer): ExtractedSpriteAsset {
  const canvas = document.createElement('canvas');
  canvas.width = buf.width;
  canvas.height = buf.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create 2D context for sprite export');
  }
  const imageData = ctx.createImageData(buf.width, buf.height);
  imageData.data.set(buf.rgba);
  ctx.putImageData(imageData, 0, 0);
  return {
    url: canvas.toDataURL('image/png'),
    width: buf.width,
    height: buf.height,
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

function cropBoxToAsset(
  sheet: RgbaBuffer,
  box: SpriteBox | null,
  padPx = 2
): ExtractedSpriteAsset | null {
  if (!box) return null;
  return bufferToPngDataUrl(cropSpriteBuffer(sheet.rgba, sheet.width, sheet.height, box, padPx));
}

let sharedUiBundle: UiSpriteBundle | null = null;

export function getSharedUiSprites(): UiSpriteBundle {
  if (sharedUiBundle) return sharedUiBundle;

  const listeners = new Set<() => void>();
  const notify = () => {
    for (const fn of listeners) fn();
  };

  const bundle: UiSpriteBundle = {
    ready: false,
    error: null,
    gasNormal: null,
    gasPressed: null,
    brakeNormal: null,
    brakePressed: null,
    speedoDial: null,
    speedoNeedle: null,
    needlePivot: null,
    btnSoundOn: null,
    btnSoundMuted: null,
    btnRestart: null,
    btnHome: null,
    btnPause: null,
    timerCapsule: null,
    iconStopwatch: null,
    iconCoin: null,
    iconFuel: null,
    iconFlag: null,
    hudBarFrame: null,
    upgradeEngine: null,
    upgradeSuspension: null,
    upgradeTires: null,
    upgradeBalance: null,
    garageCoin: null,
    garageCardFrame: null,
    btnPrimaryGreen: null,
    btnAccentGold: null,
    btnDarkFrosted: null,
    btnDarkFrostedAlt: null,
    btnPrev: null,
    btnNext: null,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (bundle.ready) listener();
      return () => {
        listeners.delete(listener);
      };
    },
  };

  sharedUiBundle = bundle;

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return bundle;
  }

  void (async () => {
    try {
      const [topHudImg, garageUiImg, gasImg, brakeImg, speedoImg] = await Promise.all([
        loadImage(SHEET_URLS.topHud),
        loadImage(SHEET_URLS.garageUi),
        loadImage(SHEET_URLS.gasPedal),
        loadImage(SHEET_URLS.brakePedal),
        loadImage(SHEET_URLS.speedometer),
      ]);

      // 1. Gas Pedal 2-State Sheet (Left = Normal, Right = Pressed)
      const gasSheet = decodeImageToFullResRgba(gasImg);
      removeUiSheetWhiteBackground(gasSheet.rgba, gasSheet.width, gasSheet.height);
      const gasBoxes = segmentConnectedSprites(gasSheet.rgba, gasSheet.width, gasSheet.height, {
        minPixels: 4000,
        rowTolerancePx: 400,
      }).sort((a, b) => a.centerX - b.centerX);
      if (gasBoxes.length >= 2) {
        const rawNorm = cropSpriteBuffer(gasSheet.rgba, gasSheet.width, gasSheet.height, gasBoxes[0], 2);
        const rawPress = cropSpriteBuffer(gasSheet.rgba, gasSheet.width, gasSheet.height, gasBoxes[1], 2);
        const pair = normalizeTwoStatePedalFrames(rawNorm, rawPress);
        bundle.gasNormal = bufferToPngDataUrl(pair.normal);
        bundle.gasPressed = bufferToPngDataUrl(pair.pressed);
      }

      // 2. Brake Pedal 2-State Sheet (Left = Normal, Right = Pressed)
      const brakeSheet = decodeImageToFullResRgba(brakeImg);
      removeUiSheetWhiteBackground(brakeSheet.rgba, brakeSheet.width, brakeSheet.height);
      const brakeBoxes = segmentConnectedSprites(brakeSheet.rgba, brakeSheet.width, brakeSheet.height, {
        minPixels: 4000,
        rowTolerancePx: 400,
      }).sort((a, b) => a.centerX - b.centerX);
      if (brakeBoxes.length >= 2) {
        const rawNorm = cropSpriteBuffer(brakeSheet.rgba, brakeSheet.width, brakeSheet.height, brakeBoxes[0], 2);
        const rawPress = cropSpriteBuffer(brakeSheet.rgba, brakeSheet.width, brakeSheet.height, brakeBoxes[1], 2);
        const pair = normalizeTwoStatePedalFrames(rawNorm, rawPress);
        bundle.brakeNormal = bufferToPngDataUrl(pair.normal);
        bundle.brakePressed = bufferToPngDataUrl(pair.pressed);
      }

      // 3. Speedometer Dial + Needle Sheet (Left = Dial, Right = Needle)
      const speedoSheet = decodeImageToFullResRgba(speedoImg);
      removeUiSheetWhiteBackground(speedoSheet.rgba, speedoSheet.width, speedoSheet.height);
      const speedoBoxes = segmentConnectedSprites(speedoSheet.rgba, speedoSheet.width, speedoSheet.height, {
        minPixels: 3000,
        rowTolerancePx: 600,
      }).sort((a, b) => a.centerX - b.centerX);
      if (speedoBoxes.length >= 2) {
        const dialBuf = cropSpriteBuffer(speedoSheet.rgba, speedoSheet.width, speedoSheet.height, speedoBoxes[0], 2);
        const needleBuf = cropSpriteBuffer(speedoSheet.rgba, speedoSheet.width, speedoSheet.height, speedoBoxes[1], 2);
        bundle.speedoDial = bufferToPngDataUrl(dialBuf);
        bundle.speedoNeedle = bufferToPngDataUrl(needleBuf);
        bundle.needlePivot = detectNeedlePivotCap(needleBuf);
      }

      // 4. Top HUD Sheet (11 sprites mapped by spatial anchors)
      const topSheet = decodeImageToFullResRgba(topHudImg);
      removeUiSheetWhiteBackground(topSheet.rgba, topSheet.width, topSheet.height);
      const topBoxes = segmentConnectedSprites(topSheet.rgba, topSheet.width, topSheet.height, {
        minPixels: 2000,
      });
      const tw = topSheet.width;
      const th = topSheet.height;
      bundle.btnSoundOn = cropBoxToAsset(topSheet, findNearestBox(topBoxes, 0.123, 0.202, tw, th));
      bundle.btnSoundMuted = cropBoxToAsset(topSheet, findNearestBox(topBoxes, 0.310, 0.202, tw, th));
      bundle.btnRestart = cropBoxToAsset(topSheet, findNearestBox(topBoxes, 0.497, 0.202, tw, th));
      bundle.btnHome = cropBoxToAsset(topSheet, findNearestBox(topBoxes, 0.688, 0.202, tw, th));
      bundle.btnPause = cropBoxToAsset(topSheet, findNearestBox(topBoxes, 0.875, 0.202, tw, th));
      bundle.timerCapsule = cropBoxToAsset(topSheet, findNearestBox(topBoxes, 0.231, 0.498, tw, th));
      bundle.iconStopwatch = cropBoxToAsset(topSheet, findNearestBox(topBoxes, 0.503, 0.492, tw, th));
      bundle.iconCoin = cropBoxToAsset(topSheet, findNearestBox(topBoxes, 0.117, 0.794, tw, th));
      bundle.iconFuel = cropBoxToAsset(topSheet, findNearestBox(topBoxes, 0.274, 0.794, tw, th));
      bundle.iconFlag = cropBoxToAsset(topSheet, findNearestBox(topBoxes, 0.429, 0.790, tw, th));
      bundle.hudBarFrame = cropBoxToAsset(topSheet, findNearestBox(topBoxes, 0.738, 0.797, tw, th));

      // 5. Garage UI Sheet (12 sprites mapped by spatial anchors)
      const garageSheet = decodeImageToFullResRgba(garageUiImg);
      removeUiSheetWhiteBackground(garageSheet.rgba, garageSheet.width, garageSheet.height);
      const garageBoxes = segmentConnectedSprites(garageSheet.rgba, garageSheet.width, garageSheet.height, {
        minPixels: 2000,
      });
      const gw = garageSheet.width;
      const gh = garageSheet.height;
      bundle.upgradeEngine = cropBoxToAsset(garageSheet, findNearestBox(garageBoxes, 0.122, 0.213, gw, gh));
      bundle.upgradeSuspension = cropBoxToAsset(garageSheet, findNearestBox(garageBoxes, 0.293, 0.213, gw, gh));
      bundle.upgradeTires = cropBoxToAsset(garageSheet, findNearestBox(garageBoxes, 0.122, 0.511, gw, gh));
      bundle.upgradeBalance = cropBoxToAsset(garageSheet, findNearestBox(garageBoxes, 0.293, 0.511, gw, gh));
      bundle.btnPrev = cropBoxToAsset(garageSheet, findNearestBox(garageBoxes, 0.108, 0.811, gw, gh));
      bundle.btnNext = cropBoxToAsset(garageSheet, findNearestBox(garageBoxes, 0.297, 0.811, gw, gh));
      bundle.btnPrimaryGreen = cropBoxToAsset(garageSheet, findNearestBox(garageBoxes, 0.571, 0.172, gw, gh));
      bundle.btnAccentGold = cropBoxToAsset(garageSheet, findNearestBox(garageBoxes, 0.571, 0.391, gw, gh));
      bundle.btnDarkFrosted = cropBoxToAsset(garageSheet, findNearestBox(garageBoxes, 0.571, 0.607, gw, gh));
      bundle.btnDarkFrostedAlt = cropBoxToAsset(garageSheet, findNearestBox(garageBoxes, 0.571, 0.826, gw, gh));
      bundle.garageCardFrame = cropBoxToAsset(garageSheet, findNearestBox(garageBoxes, 0.863, 0.382, gw, gh));
      bundle.garageCoin = cropBoxToAsset(garageSheet, findNearestBox(garageBoxes, 0.867, 0.820, gw, gh));

      bundle.ready = true;
      notify();
    } catch (err) {
      bundle.error = err instanceof Error ? err.message : String(err);
      notify();
    }
  })();

  return bundle;
}
