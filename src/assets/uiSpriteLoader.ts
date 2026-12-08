/**
 * Pre-baked WebP UI Sprite Bundle backed by `GameAssetManager`.
 *
 * Replaces 5 full-res 2752x1536 JPEG downloads + main-thread BFS + 29x synchronous
 * `canvas.toDataURL('image/png')` calls with zero-processing pre-baked WebP sprites
 * gated by priority groups (`gameplayCritical` vs `garageCritical`).
 */

import { BAKED_MANIFEST, getSharedAssetManager, type BakedSpriteMeta } from './assetManager';
import type { NeedlePivotMetrics } from './uiSpriteProcessor';

export const TEHRAN_GARAGE_BG_URL = BAKED_MANIFEST.garage.tehranBg.url;

export interface ExtractedSpriteAsset {
  url: string;
  width: number;
  height: number;
}

export interface UiSpriteBundle {
  ready: boolean;
  garageReady: boolean;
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

function toAsset(meta: BakedSpriteMeta | null | undefined): ExtractedSpriteAsset | null {
  if (!meta) return null;
  return {
    url: meta.url,
    width: meta.width,
    height: meta.height,
  };
}

let sharedUiBundle: UiSpriteBundle | null = null;

export function getSharedUiSprites(): UiSpriteBundle {
  if (sharedUiBundle) return sharedUiBundle;

  const manager = getSharedAssetManager();
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const fn of listeners) fn();
  };

  const m = BAKED_MANIFEST;
  const bundle: UiSpriteBundle = {
    ready: false,
    garageReady: false,
    error: null,
    // Populate metadata immediately so aspect ratios & needle pivot are known on frame 0
    // while `ready` / `garageReady` flip true strictly once decoded in GameAssetManager!
    gasNormal: toAsset(m.gameplayUi.gasNormal),
    gasPressed: toAsset(m.gameplayUi.gasPressed),
    brakeNormal: toAsset(m.gameplayUi.brakeNormal),
    brakePressed: toAsset(m.gameplayUi.brakePressed),
    speedoDial: toAsset(m.gameplayUi.speedoDial),
    speedoNeedle: toAsset(m.gameplayUi.speedoNeedle),
    needlePivot: m.needlePivot,
    btnSoundOn: toAsset(m.gameplayUi.btnSoundOn),
    btnSoundMuted: toAsset(m.gameplayUi.btnSoundMuted),
    btnRestart: toAsset(m.gameplayUi.btnRestart),
    btnHome: toAsset(m.gameplayUi.btnHome),
    btnPause: toAsset(m.gameplayUi.btnPause),
    timerCapsule: toAsset(m.gameplayUi.timerCapsule),
    iconStopwatch: toAsset(m.gameplayUi.iconStopwatch),
    iconCoin: toAsset(m.gameplayUi.iconCoin),
    iconFuel: toAsset(m.gameplayUi.iconFuel),
    iconFlag: toAsset(m.gameplayUi.iconFlag),
    hudBarFrame: toAsset(m.gameplayUi.hudBarFrame),
    upgradeEngine: toAsset(m.garage.upgradeEngine),
    upgradeSuspension: toAsset(m.garage.upgradeSuspension),
    upgradeTires: toAsset(m.garage.upgradeTires),
    upgradeBalance: toAsset(m.garage.upgradeBalance),
    garageCoin: toAsset(m.garage.garageCoin),
    garageCardFrame: toAsset(m.garage.garageCardFrame),
    btnPrimaryGreen: toAsset(m.garage.btnPrimaryGreen),
    btnAccentGold: toAsset(m.garage.btnAccentGold),
    btnDarkFrosted: toAsset(m.garage.btnDarkFrosted),
    btnDarkFrostedAlt: toAsset(m.garage.btnDarkFrostedAlt),
    btnPrev: toAsset(m.garage.btnPrev),
    btnNext: toAsset(m.garage.btnNext),
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (bundle.ready) listener();
      return () => {
        listeners.delete(listener);
      };
    },
  };

  sharedUiBundle = bundle;

  const syncStatus = () => {
    const prevReady = bundle.ready;
    const prevGarage = bundle.garageReady;
    bundle.ready = manager.isGroupReady('gameplayCritical');
    bundle.garageReady = manager.isGroupReady('garageCritical');
    const err = manager.getGroupStatus('gameplayCritical').error;
    if (err) bundle.error = err;
    if (bundle.ready !== prevReady || bundle.garageReady !== prevGarage) {
      notify();
    }
  };

  manager.subscribe(syncStatus);

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    syncStatus();
    if (!manager.isSceneReady('gameplay')) {
      void manager.ensureSceneReady('gameplay').then(syncStatus).catch(() => {});
    }
  }

  return bundle;
}
