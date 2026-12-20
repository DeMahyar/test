/**
 * Runtime Sprite Bundle backed by `GameAssetManager` and pre-baked WebP assets.
 *
 * Eliminates all main-thread BFS flood-fill / 2400px canvas processing during startup.
 * Exposes pre-decoded `ImageBitmap | HTMLImageElement` sources for:
 * - Both playable motorcycles (`cross125` and `desert_beast`) with articulated wheels/links
 * - Seated Jamshid rider layer
 * - 19 articulated Jamshid ragdoll body parts (pre-shaded far-side limbs)
 */

import {
  BAKED_MANIFEST,
  getSharedAssetManager,
  type DrawableAssetSource,
  type PlayableBikeId,
} from './assetManager';
import {
  BIKE_BLUEPRINT_GEOM,
  BIKE2_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM,
  RIDER2_BLUEPRINT_GEOM,
} from './customSpriteProcessor';

export const CUSTOM_ASSET_URLS = {
  motorcycle: BAKED_MANIFEST.moto.bikeChassis.url,
  motorcycle2: BAKED_MANIFEST.moto.bikes.desert_beast.bikeChassis.url,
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
  /** Scale factor applied relative to native blueprint pixels. */
  scaleFactor: number;
}

export interface RagdollPartSprite {
  source: DrawableAssetSource;
  width: number;
  height: number;
  nativeWidth: number;
  nativeHeight: number;
}

export interface BikeSpriteLayers {
  ready: boolean;
  bikeChassisCanvas: DrawableAssetSource | null;
  wheelCanvas: DrawableAssetSource | null;
  wheelCenterPx: number;
  wheelRadiusPx: number;
  rearSwingarm: SuspensionLinkCanvas | null;
  frontForkLeg: SuspensionLinkCanvas | null;
  thumbnailCanvas: DrawableAssetSource | null;
}

export interface CustomMotoSpriteBundle {
  ready: boolean;
  ragdollReady: boolean;
  showcaseReady: boolean;
  error: string | null;
  bikes: Record<PlayableBikeId, BikeSpriteLayers>;
  // Legacy Bike 1 top-level accessors kept for backward compatibility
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

function createEmptyBikeLayers(wheelCenterPx: number, wheelRadiusPx: number): BikeSpriteLayers {
  return {
    ready: false,
    bikeChassisCanvas: null,
    wheelCanvas: null,
    wheelCenterPx,
    wheelRadiusPx,
    rearSwingarm: null,
    frontForkLeg: null,
    thumbnailCanvas: null,
  };
}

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

  const bikes: Record<PlayableBikeId, BikeSpriteLayers> = {
    cross125: createEmptyBikeLayers(m.bikeBlueprint.wheelCenterPx, m.bikeBlueprint.wheelRadiusPx),
    suzuki1000: createEmptyBikeLayers(200,195),
    desert_beast: createEmptyBikeLayers(m.bike2Blueprint.wheelCenterPx, m.bike2Blueprint.wheelRadiusPx),
  };

  const bundle: CustomMotoSpriteBundle = {
    ready: false,
    ragdollReady: false,
    showcaseReady: false,
    error: null,
    bikes,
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

  const syncBikeSet = (bikeId: PlayableBikeId) => {
    const meta = m.moto.bikes[bikeId];
    const target = bundle.bikes[bikeId];
    const chassis = manager.getSource(meta.bikeChassis.url);
    const wheel = manager.getSource(meta.wheel.url);
    const rearSrc = manager.getSource(meta.rearSwingarm.url);
    const frontSrc = manager.getSource(meta.frontForkLeg.url);
    const thumbSrc = manager.getSource(meta.thumbnail.url);

    target.bikeChassisCanvas = chassis;
    target.wheelCanvas = wheel;
    target.thumbnailCanvas = thumbSrc;

    if (rearSrc) {
      if (!target.rearSwingarm || target.rearSwingarm.canvas !== rearSrc) {
        target.rearSwingarm = {
          canvas: rearSrc,
          pivotX: meta.rearSwingarm.pivotX,
          pivotY: meta.rearSwingarm.pivotY,
          axleX: meta.rearSwingarm.axleX,
          axleY: meta.rearSwingarm.axleY,
          lengthPx: meta.rearSwingarm.lengthPx,
          scaleFactor: meta.rearSwingarm.scaleFactor,
        };
      }
    } else {
      target.rearSwingarm = null;
    }

    if (frontSrc) {
      if (!target.frontForkLeg || target.frontForkLeg.canvas !== frontSrc) {
        target.frontForkLeg = {
          canvas: frontSrc,
          pivotX: meta.frontForkLeg.pivotX,
          pivotY: meta.frontForkLeg.pivotY,
          axleX: meta.frontForkLeg.axleX,
          axleY: meta.frontForkLeg.axleY,
          lengthPx: meta.frontForkLeg.lengthPx,
          scaleFactor: meta.frontForkLeg.scaleFactor,
        };
      }
    } else {
      target.frontForkLeg = null;
    }

    target.ready =
      chassis !== null &&
      wheel !== null &&
      target.rearSwingarm !== null &&
      target.frontForkLeg !== null;
  };

  const syncFromCache = () => {
    syncBikeSet('cross125');
    syncBikeSet('desert_beast');
    syncBikeSet('suzuki1000');

    const rider = manager.getSource(m.moto.riderSeated.url);
    bundle.riderCanvas = rider;

    const b1 = bundle.bikes.cross125;
    bundle.bikeChassisCanvas = b1.bikeChassisCanvas;
    bundle.wheelCanvas = b1.wheelCanvas;
    bundle.rearSwingarm = b1.rearSwingarm;
    bundle.frontForkLeg = b1.frontForkLeg;

    bundle.ready = b1.ready && rider !== null;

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
    const prevB2 = bundle.bikes.desert_beast.ready;
    const prevSuzuki = bundle.bikes.suzuki1000.ready;
    const prevShowcase = bundle.showcaseReady;
    const prevRag = bundle.ragdollReady;
    syncFromCache();
    if (
      bundle.ready !== prevReady ||
      bundle.bikes.desert_beast.ready !== prevB2 ||
      bundle.bikes.suzuki1000.ready !== prevSuzuki ||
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

export {
  BIKE_BLUEPRINT_GEOM,
  BIKE2_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM,
  RIDER2_BLUEPRINT_GEOM,
};
