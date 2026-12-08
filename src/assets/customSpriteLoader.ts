/**
 * Runtime Sprite Bundle backed by `GameAssetManager` and pre-baked WebP assets.
 *
 * Eliminates all main-thread BFS flood-fill / 2400px canvas processing during startup.
 * Exposes pre-decoded `ImageBitmap | HTMLImageElement` sources for:
 * - Gameplay critical motorcycle & seated rider layers
 * - Garage showcase combined sprite
 * - 19 articulated Jamshid ragdoll body parts (pre-shaded far-side limbs)
 */

import {
  BAKED_MANIFEST,
  getSharedAssetManager,
  type DrawableAssetSource,
} from './assetManager';
import {
  BIKE_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM,
} from './customSpriteProcessor';

export const CUSTOM_ASSET_URLS = {
  motorcycle: BAKED_MANIFEST.moto.bikeChassis.url,
  wheel: BAKED_MANIFEST.moto.wheel.url,
  rearSwingarm: BAKED_MANIFEST.moto.rearSwingarm.url,
  frontForkLeg: BAKED_MANIFEST.moto.frontForkLeg.url,
  rider: BAKED_MANIFEST.moto.riderSeated.url,
  combinedRef: BAKED_MANIFEST.garage.combinedShowcase.url,
} as const;

export interface SuspensionLinkCanvas {
  canvas: DrawableAssetSource;
  pivotX: number;
  pivotY: number;
  axleX: number;
  axleY: number;
  lengthPx: number;
  /** Scale factor applied relative to native 2400x1790 blueprint pixels. */
  scaleFactor: number;
}

export interface RagdollPartSprite {
  source: DrawableAssetSource;
  width: number;
  height: number;
  nativeWidth: number;
  nativeHeight: number;
}

export interface CustomMotoSpriteBundle {
  ready: boolean;
  ragdollReady: boolean;
  showcaseReady: boolean;
  error: string | null;
  bikeChassisCanvas: DrawableAssetSource | null;
  wheelCanvas: DrawableAssetSource | null;
  wheelCenterPx: number;
  wheelRadiusPx: number;
  rearSwingarm: SuspensionLinkCanvas | null;
  frontForkLeg: SuspensionLinkCanvas | null;
  riderCanvas: DrawableAssetSource | null;
  combinedShowcaseCanvas: DrawableAssetSource | null;
  ragdollParts: Record<string, RagdollPartSprite | null>;
  subscribe: (listener: () => void) => () => void;
}

let sharedBundle: CustomMotoSpriteBundle | null = null;

export function getSharedCustomMotoSprites(): CustomMotoSpriteBundle {
  if (sharedBundle) return sharedBundle;

  const manager = getSharedAssetManager();
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const fn of listeners) fn();
  };

  const m = BAKED_MANIFEST;
  const ragdollParts: Record<string, RagdollPartSprite | null> = {};
  for (const key of Object.keys(m.ragdollParts)) {
    ragdollParts[key] = null;
  }

  const bundle: CustomMotoSpriteBundle = {
    ready: false,
    ragdollReady: false,
    showcaseReady: false,
    error: null,
    bikeChassisCanvas: null,
    wheelCanvas: null,
    wheelCenterPx: m.bikeBlueprint.wheelCenterPx,
    wheelRadiusPx: m.bikeBlueprint.wheelRadiusPx,
    rearSwingarm: null,
    frontForkLeg: null,
    riderCanvas: null,
    combinedShowcaseCanvas: null,
    ragdollParts,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (bundle.ready) listener();
      return () => {
        listeners.delete(listener);
      };
    },
  };

  const syncFromCache = () => {
    const chassis = manager.getSource(m.moto.bikeChassis.url);
    const wheel = manager.getSource(m.moto.wheel.url);
    const rider = manager.getSource(m.moto.riderSeated.url);
    const rearSrc = manager.getSource(m.moto.rearSwingarm.url);
    const frontSrc = manager.getSource(m.moto.frontForkLeg.url);

    bundle.bikeChassisCanvas = chassis;
    bundle.wheelCanvas = wheel;
    bundle.riderCanvas = rider;

    if (rearSrc && !bundle.rearSwingarm) {
      bundle.rearSwingarm = {
        canvas: rearSrc,
        pivotX: m.moto.rearSwingarm.pivotX,
        pivotY: m.moto.rearSwingarm.pivotY,
        axleX: m.moto.rearSwingarm.axleX,
        axleY: m.moto.rearSwingarm.axleY,
        lengthPx: m.moto.rearSwingarm.lengthPx,
        scaleFactor: m.moto.rearSwingarm.scaleFactor,
      };
    } else if (!rearSrc) {
      bundle.rearSwingarm = null;
    }

    if (frontSrc && !bundle.frontForkLeg) {
      bundle.frontForkLeg = {
        canvas: frontSrc,
        pivotX: m.moto.frontForkLeg.pivotX,
        pivotY: m.moto.frontForkLeg.pivotY,
        axleX: m.moto.frontForkLeg.axleX,
        axleY: m.moto.frontForkLeg.axleY,
        lengthPx: m.moto.frontForkLeg.lengthPx,
        scaleFactor: m.moto.frontForkLeg.scaleFactor,
      };
    } else if (!frontSrc) {
      bundle.frontForkLeg = null;
    }

    bundle.ready =
      chassis !== null &&
      wheel !== null &&
      rider !== null &&
      bundle.rearSwingarm !== null &&
      bundle.frontForkLeg !== null;

    const showcase = manager.getSource(m.garage.combinedShowcase.url);
    bundle.combinedShowcaseCanvas = showcase;
    bundle.showcaseReady = showcase !== null;

    let allRag = true;
    for (const [slotId, meta] of Object.entries(m.ragdollParts)) {
      const src = manager.getSource(meta.url);
      if (src) {
        bundle.ragdollParts[slotId] = {
          source: src,
          width: meta.width,
          height: meta.height,
          nativeWidth: meta.nativeWidth,
          nativeHeight: meta.nativeHeight,
        };
      } else {
        bundle.ragdollParts[slotId] = null;
        allRag = false;
      }
    }
    bundle.ragdollReady = allRag;

    const gpStatus = manager.getGroupStatus('gameplayCritical');
    if (gpStatus.error) {
      bundle.error = gpStatus.error;
    }
  };

  sharedBundle = bundle;

  manager.subscribe(() => {
    const prevReady = bundle.ready;
    const prevShowcase = bundle.showcaseReady;
    const prevRag = bundle.ragdollReady;
    syncFromCache();
    if (
      bundle.ready !== prevReady ||
      bundle.showcaseReady !== prevShowcase ||
      bundle.ragdollReady !== prevRag
    ) {
      notify();
    }
  });

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    syncFromCache();
    if (!manager.isSceneReady('gameplay')) {
      void manager.ensureSceneReady('gameplay').then(() => {
        syncFromCache();
        notify();
        manager.preloadGroupInBackground('gameplaySecondary', 60);
      }).catch((err) => {
        bundle.error = err instanceof Error ? err.message : String(err);
        notify();
      });
    } else {
      manager.preloadGroupInBackground('gameplaySecondary', 40);
    }
  }

  return bundle;
}

export { BIKE_BLUEPRINT_GEOM, RIDER_BLUEPRINT_GEOM };
