import {
  BIKE_BLUEPRINT_GEOM,
  RIDER_BLUEPRINT_GEOM,
  computeOpaqueBounds,
  removeWhiteBackgroundFloodFill,
  separateBikeLayers,
  type OpaqueBounds,
  type SeparatedSuspensionLink,
} from './customSpriteProcessor';

export const CUSTOM_ASSET_URLS = {
  motorcycle: '/assets/aistudio/Generated_Image_December_01__2026_-_9_48PM_4df85f01.jpg',
  combinedRef: '/assets/aistudio/Generated_Image_December_01__2026_-_9_45PM_8658cb1c.jpg',
  rider: '/assets/aistudio/Generated_Image_December_01__2026_-_9_41PM_98317c74.jpg',
  crashedRider: '/assets/aistudio/Generated_Image_December_02__2026_-_1_10AM_e5cc16ef.jpg',
} as const;

export interface SuspensionLinkCanvas {
  canvas: HTMLCanvasElement;
  pivotX: number;
  pivotY: number;
  axleX: number;
  axleY: number;
  lengthPx: number;
}

export interface CustomMotoSpriteBundle {
  ready: boolean;
  error: string | null;
  bikeChassisCanvas: HTMLCanvasElement | null;
  wheelCanvas: HTMLCanvasElement | null;
  wheelCenterPx: number;
  wheelRadiusPx: number;
  rearSwingarm: SuspensionLinkCanvas | null;
  frontForkLeg: SuspensionLinkCanvas | null;
  riderCanvas: HTMLCanvasElement | null;
  crashedRiderCanvas: HTMLCanvasElement | null;
  crashedRiderBounds: OpaqueBounds | null;
  combinedShowcaseCanvas: HTMLCanvasElement | null;
  subscribe: (listener: () => void) => () => void;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load asset: ${url}`));
    img.src = url;
  });
}

function imageToRgba(img: HTMLImageElement): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  imageData: ImageData;
} {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Unable to acquire 2D canvas context');
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { canvas, ctx, imageData };
}

function bufferToCanvas(rgba: Uint8ClampedArray, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to acquire 2D canvas context');
  const imageData = ctx.createImageData(width, height);
  imageData.data.set(rgba);
  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

function linkToCanvas(link: SeparatedSuspensionLink): SuspensionLinkCanvas {
  return {
    canvas: bufferToCanvas(link.rgba, link.width, link.height),
    pivotX: link.pivotX,
    pivotY: link.pivotY,
    axleX: link.axleX,
    axleY: link.axleY,
    lengthPx: link.lengthPx,
  };
}

let sharedBundle: CustomMotoSpriteBundle | null = null;

/**
 * Loads and processes all full-resolution assets once via an offscreen HTML5 Canvas pipeline:
 * - Rider (seated): border-starting BFS flood-fill ONLY (preserves white eyes, undershirt, sneakers)
 * - Crashed Rider (sprawled): border-starting BFS flood-fill ONLY (preserves white undershirt & sneakers)
 * - Motorcycle: border-starting BFS + enclosed spoke/frame gap removal + clean wheel & suspension separation
 * - Combined reference: border-starting BFS + spoke/frame gap removal for crisp Garage showcase
 */
export function getSharedCustomMotoSprites(): CustomMotoSpriteBundle {
  if (sharedBundle) return sharedBundle;

  const listeners = new Set<() => void>();
  const notify = () => {
    for (const fn of listeners) fn();
  };

  const bundle: CustomMotoSpriteBundle = {
    ready: false,
    error: null,
    bikeChassisCanvas: null,
    wheelCanvas: null,
    wheelCenterPx: 0,
    wheelRadiusPx: BIKE_BLUEPRINT_GEOM.wheelRadiusPx,
    rearSwingarm: null,
    frontForkLeg: null,
    riderCanvas: null,
    crashedRiderCanvas: null,
    crashedRiderBounds: null,
    combinedShowcaseCanvas: null,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (bundle.ready) listener();
      return () => {
        listeners.delete(listener);
      };
    },
  };

  sharedBundle = bundle;

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    Promise.all([
      loadImage(CUSTOM_ASSET_URLS.motorcycle),
      loadImage(CUSTOM_ASSET_URLS.rider),
      loadImage(CUSTOM_ASSET_URLS.combinedRef),
      loadImage(CUSTOM_ASSET_URLS.crashedRider),
    ])
      .then(([bikeImg, riderImg, combinedImg, crashedImg]) => {
        // 1. Seated Rider sprite: full native 2400x1792, STRICT border-starting BFS
        const riderBuf = imageToRgba(riderImg);
        removeWhiteBackgroundFloodFill(
          riderBuf.imageData.data,
          riderBuf.canvas.width,
          riderBuf.canvas.height,
          {
            bgThreshold: 232,
            maxChroma: 26,
            removeEnclosedWhitePockets: false,
            defringePasses: 2,
          }
        );
        riderBuf.ctx.putImageData(riderBuf.imageData, 0, 0);
        bundle.riderCanvas = riderBuf.canvas;

        // 1B. Sprawled / Crashed Rider sprite: full native 2400x1792, STRICT border-starting BFS
        //     keeping white undershirt hem & white sneakers 100% opaque with zero halos!
        const crashedBuf = imageToRgba(crashedImg);
        removeWhiteBackgroundFloodFill(
          crashedBuf.imageData.data,
          crashedBuf.canvas.width,
          crashedBuf.canvas.height,
          {
            bgThreshold: 232,
            maxChroma: 26,
            removeEnclosedWhitePockets: false,
            defringePasses: 2,
          }
        );
        crashedBuf.ctx.putImageData(crashedBuf.imageData, 0, 0);
        bundle.crashedRiderCanvas = crashedBuf.canvas;
        bundle.crashedRiderBounds = computeOpaqueBounds(
          crashedBuf.imageData.data,
          crashedBuf.canvas.width,
          crashedBuf.canvas.height
        );

        // 2. Motorcycle sprite: full native 2400x1790, BFS + enclosed spoke/frame pockets + wheel/link separation
        const bikeBuf = imageToRgba(bikeImg);
        removeWhiteBackgroundFloodFill(
          bikeBuf.imageData.data,
          bikeBuf.canvas.width,
          bikeBuf.canvas.height,
          {
            bgThreshold: 232,
            maxChroma: 26,
            removeEnclosedWhitePockets: true,
            enclosedPocketThreshold: 240,
            defringePasses: 2,
          }
        );
        const separated = separateBikeLayers(
          bikeBuf.imageData.data,
          bikeBuf.canvas.width,
          bikeBuf.canvas.height,
          BIKE_BLUEPRINT_GEOM
        );
        bundle.bikeChassisCanvas = bufferToCanvas(
          separated.chassisRgba,
          bikeBuf.canvas.width,
          bikeBuf.canvas.height
        );
        bundle.wheelCanvas = bufferToCanvas(
          separated.wheel.rgba,
          separated.wheel.size,
          separated.wheel.size
        );
        bundle.wheelCenterPx = separated.wheel.center;
        bundle.wheelRadiusPx = separated.wheel.radiusPx;
        bundle.rearSwingarm = linkToCanvas(separated.rearSwingarm);
        bundle.frontForkLeg = linkToCanvas(separated.frontForkLeg);

        // 3. Combined showcase sprite for Garage menu
        const combBuf = imageToRgba(combinedImg);
        removeWhiteBackgroundFloodFill(
          combBuf.imageData.data,
          combBuf.canvas.width,
          combBuf.canvas.height,
          {
            bgThreshold: 232,
            maxChroma: 26,
            removeEnclosedWhitePockets: false,
            defringePasses: 2,
          }
        );
        const cw = combBuf.canvas.width;
        const ch = combBuf.canvas.height;
        const cd = combBuf.imageData.data;
        const rearR2 = (BIKE_BLUEPRINT_GEOM.wheelRadiusPx - 36) ** 2;
        const frontR2 = (BIKE_BLUEPRINT_GEOM.wheelRadiusPx - 36) ** 2;
        for (let y = 700; y < ch; y++) {
          for (let x = 0; x < cw; x++) {
            const dr2 =
              (x - BIKE_BLUEPRINT_GEOM.rearAxleX) ** 2 +
              (y - BIKE_BLUEPRINT_GEOM.rearAxleY) ** 2;
            const df2 =
              (x - BIKE_BLUEPRINT_GEOM.frontAxleX) ** 2 +
              (y - BIKE_BLUEPRINT_GEOM.frontAxleY) ** 2;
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
        combBuf.ctx.putImageData(combBuf.imageData, 0, 0);
        bundle.combinedShowcaseCanvas = combBuf.canvas;

        bundle.ready = true;
        notify();
      })
      .catch((err) => {
        bundle.error = err instanceof Error ? err.message : String(err);
        notify();
      });
  }

  return bundle;
}

export { BIKE_BLUEPRINT_GEOM, RIDER_BLUEPRINT_GEOM };
