/**
 * Smart Asset Manager, Single-Flight Cache, Priority Preloader, and Scene Readiness Gate.
 *
 * Design principles:
 * - Zero Main-Thread image processing: consumes pre-baked transparent WebP assets from
 *   `public/assets/baked/*` indexed synchronously via `bakedManifest.json` (zero waterfall).
 * - Strict 3-tier priority model:
 *     1. `gameplayCritical`  (228.9 KB): motorcycle, rider, wheels, pedals, speedometer, top HUD
 *     2. `gameplaySecondary` (115.5 KB): 19 articulated Jamshid ragdoll body parts for Death Animation
 *     3. `garageCritical`    (414.3 KB): Tehran garage BG, showcase bike, garage upgrade/menu sprites
 * - Single-flight deduplicated cache with `img.decode()` + `createImageBitmap()` GPU readiness,
 *   cancellable background preloading, reference/usage tracking, and memory-pressure eviction.
 * - Scene Readiness Gate guarantees no screen renders partially loaded assets.
 */

import rawManifest from './bakedManifest.json';
import type { NeedlePivotMetrics } from './uiSpriteProcessor';

export interface BakedSpriteMeta {
  url: string;
  width: number;
  height: number;
  nativeWidth: number;
  nativeHeight: number;
  bytes: number;
}

export interface BakedLinkMeta extends BakedSpriteMeta {
  pivotX: number;
  pivotY: number;
  axleX: number;
  axleY: number;
  lengthPx: number;
  scaleFactor: number;
}

export type PlayableBikeId = 'cross125' | 'desert_beast' | 'suzuki1000';

export interface BakedBikeSpriteSet {
  bikeChassis: BakedSpriteMeta;
  wheel: BakedSpriteMeta;
  rearSwingarm: BakedLinkMeta;
  frontForkLeg: BakedLinkMeta;
  thumbnail: BakedSpriteMeta;
}

export interface BakedBikeBlueprintMeta {
  metersPerPx: number;
  nativeWidth: number;
  nativeHeight: number;
  wheelCenterPx: number;
  wheelRadiusPx: number;
}

export interface BakedRiderBlueprintMeta {
  nativeWidth: number;
  nativeHeight: number;
  hipPivotX: number;
  hipPivotY: number;
  relativeScale: number;
  restPitchRad: number;
}

export interface BakedAssetManifest {
  version: number;
  generatedAt: string;
  bikeBlueprint: BakedBikeBlueprintMeta;
  bike2Blueprint: BakedBikeBlueprintMeta;
  riderBlueprint: BakedRiderBlueprintMeta;
  rider2Blueprint: BakedRiderBlueprintMeta;
  needlePivot: NeedlePivotMetrics;
  moto: {
    bikeChassis: BakedSpriteMeta;
    wheel: BakedSpriteMeta;
    rearSwingarm: BakedLinkMeta;
    frontForkLeg: BakedLinkMeta;
    riderSeated: BakedSpriteMeta;
    bikes: Record<PlayableBikeId, BakedBikeSpriteSet>;
  };
  gameplayUi: {
    gasNormal: BakedSpriteMeta;
    gasPressed: BakedSpriteMeta;
    brakeNormal: BakedSpriteMeta;
    brakePressed: BakedSpriteMeta;
    speedoDial: BakedSpriteMeta;
    speedoNeedle: BakedSpriteMeta;
    btnSoundOn: BakedSpriteMeta | null;
    btnSoundMuted: BakedSpriteMeta | null;
    btnRestart: BakedSpriteMeta | null;
    btnHome: BakedSpriteMeta | null;
    btnPause: BakedSpriteMeta | null;
    timerCapsule: BakedSpriteMeta | null;
    iconStopwatch: BakedSpriteMeta | null;
    iconCoin: BakedSpriteMeta | null;
    iconFuel: BakedSpriteMeta | null;
    iconFlag: BakedSpriteMeta | null;
    hudBarFrame: BakedSpriteMeta | null;
  };
  garage: {
    tehranBg: BakedSpriteMeta;
    combinedShowcase: BakedSpriteMeta;
    upgradeEngine: BakedSpriteMeta | null;
    upgradeSuspension: BakedSpriteMeta | null;
    upgradeTires: BakedSpriteMeta | null;
    upgradeBalance: BakedSpriteMeta | null;
    btnPrev: BakedSpriteMeta | null;
    btnNext: BakedSpriteMeta | null;
    btnPrimaryGreen: BakedSpriteMeta | null;
    btnAccentGold: BakedSpriteMeta | null;
    btnDarkFrosted: BakedSpriteMeta | null;
    btnDarkFrostedAlt: BakedSpriteMeta | null;
    garageCardFrame: BakedSpriteMeta | null;
    garageCoin: BakedSpriteMeta | null;
  };
  ragdollParts: Record<string, BakedSpriteMeta>;
}

export const BAKED_MANIFEST: BakedAssetManifest = rawManifest as BakedAssetManifest;

export type AssetGroupId = 'gameplayCritical' | 'gameplaySecondary' | 'garageCritical';
export type SceneId = 'gameplay' | 'garage';

export type DrawableAssetSource = HTMLImageElement | ImageBitmap | HTMLCanvasElement;

export interface CachedAssetEntry {
  url: string;
  group: AssetGroupId;
  image: HTMLImageElement | null;
  bitmap: ImageBitmap | null;
  source: DrawableAssetSource | null;
  width: number;
  height: number;
  estimatedRgbaBytes: number;
  lastUsedMs: number;
  pinCount: number;
}

export interface GroupReadinessStatus {
  group: AssetGroupId;
  ready: boolean;
  loaded: number;
  total: number;
  progress: number; // 0..1
  error: string | null;
}

export interface AssetManagerDiagnostics {
  cachedCount: number;
  inFlightCount: number;
  estimatedDecodedMB: number;
  groups: Record<AssetGroupId, GroupReadinessStatus>;
}

export interface AssetDescriptor {
  url: string;
  group: AssetGroupId;
  /** True for Canvas2D-drawn textures that benefit from pre-uploaded ImageBitmap decoding. */
  prepareBitmap: boolean;
  width: number;
  height: number;
}

export function getGroupAssetDescriptors(group: AssetGroupId): AssetDescriptor[] {
  const m = BAKED_MANIFEST;
  const seen = new Set<string>();
  const pushIf = (
    list: AssetDescriptor[],
    meta: BakedSpriteMeta | null | undefined,
    prepareBitmap: boolean
  ) => {
    if (!meta || seen.has(meta.url)) return;
    seen.add(meta.url);
    list.push({
      url: meta.url,
      group,
      prepareBitmap,
      width: meta.width,
      height: meta.height,
    });
  };

  const list: AssetDescriptor[] = [];
  if (group === 'gameplayCritical') {
    for (const bikeSet of Object.values(m.moto.bikes)) {
      pushIf(list, bikeSet.bikeChassis, true);
      pushIf(list, bikeSet.wheel, true);
      pushIf(list, bikeSet.rearSwingarm, true);
      pushIf(list, bikeSet.frontForkLeg, true);
    }
    pushIf(list, m.moto.riderSeated, true);
    for (const entry of Object.values(m.gameplayUi)) {
      pushIf(list, entry, false);
    }
  } else if (group === 'gameplaySecondary') {
    for (const entry of Object.values(m.ragdollParts)) {
      pushIf(list, entry, true);
    }
  } else if (group === 'garageCritical') {
    pushIf(list, m.garage.tehranBg, false);
    pushIf(list, m.garage.combinedShowcase, true);
    for (const bikeSet of Object.values(m.moto.bikes)) {
      pushIf(list, bikeSet.bikeChassis, false);
      pushIf(list, bikeSet.wheel, false);
      pushIf(list, bikeSet.thumbnail, false);
    }
    const { tehranBg: _bg, combinedShowcase: _sc, ...rest } = m.garage;
    for (const entry of Object.values(rest)) {
      pushIf(list, entry, false);
    }
  }
  return list;
}

export function getRequiredGroupsForScene(scene: SceneId): AssetGroupId[] {
  return scene === 'gameplay' ? ['gameplayCritical'] : ['garageCritical'];
}

export type ImageDecoderFn = (
  desc: AssetDescriptor,
  signal?: AbortSignal
) => Promise<CachedAssetEntry>;

async function browserDecodeAsset(
  desc: AssetDescriptor,
  signal?: AbortSignal
): Promise<CachedAssetEntry> {
  if (signal?.aborted) {
    throw new DOMException('Asset load aborted', 'AbortError');
  }

  const img = new Image();
  img.decoding = 'async';

  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(new DOMException('Asset load aborted', 'AbortError'));
    };
    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
      signal?.removeEventListener('abort', onAbort);
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    img.onload = () => {
      cleanup();
      resolve();
    };
    img.onerror = () => {
      cleanup();
      reject(new Error(`Failed to load baked asset: ${desc.url}`));
    };
    img.src = desc.url;
  });

  if (signal?.aborted) {
    throw new DOMException('Asset load aborted', 'AbortError');
  }

  // Ensure full pixel decode before signaling readiness (prevents first-frame decode jank)
  if (typeof img.decode === 'function') {
    try {
      await img.decode();
    } catch {
      // Fallback: onload already succeeded with valid natural dimensions
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Asset load aborted', 'AbortError');
  }

  let bitmap: ImageBitmap | null = null;
  if (desc.prepareBitmap && typeof createImageBitmap === 'function') {
    try {
      bitmap = await createImageBitmap(img);
    } catch {
      bitmap = null;
    }
  }

  const w = img.naturalWidth || desc.width;
  const h = img.naturalHeight || desc.height;
  return {
    url: desc.url,
    group: desc.group,
    image: img,
    bitmap,
    source: bitmap ?? img,
    width: w,
    height: h,
    estimatedRgbaBytes: w * h * 4,
    lastUsedMs: Date.now(),
    pinCount: 0,
  };
}

/**
 * Centralized game asset manager with single-flight caching, GPU-ready decoding,
 * cancellable background preloading, memory-budget eviction, and Scene Readiness Gates.
 */
export class GameAssetManager {
  private readonly cache = new Map<string, CachedAssetEntry>();
  private readonly inFlight = new Map<string, Promise<CachedAssetEntry>>();
  private readonly groupProgress = new Map<AssetGroupId, GroupReadinessStatus>();
  private readonly listeners = new Set<() => void>();
  private readonly backgroundAborts = new Map<AssetGroupId, AbortController>();
  private readonly decoder: ImageDecoderFn;
  private readonly maxMemoryBytes: number;

  constructor(options?: { decoder?: ImageDecoderFn; maxMemoryMB?: number }) {
    this.decoder = options?.decoder ?? browserDecodeAsset;
    this.maxMemoryBytes = (options?.maxMemoryMB ?? 48) * 1024 * 1024;
    for (const g of ['gameplayCritical', 'gameplaySecondary', 'garageCritical'] as AssetGroupId[]) {
      const total = getGroupAssetDescriptors(g).length;
      this.groupProgress.set(g, {
        group: g,
        ready: false,
        loaded: 0,
        total,
        progress: total === 0 ? 1 : 0,
        error: null,
      });
    }
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  public getCached(url: string): CachedAssetEntry | null {
    const entry = this.cache.get(url);
    if (entry) {
      entry.lastUsedMs = Date.now();
      return entry;
    }
    return null;
  }

  public getSource(url: string): DrawableAssetSource | null {
    return this.getCached(url)?.source ?? null;
  }

  public isGroupReady(group: AssetGroupId): boolean {
    return this.groupProgress.get(group)?.ready ?? false;
  }

  public isSceneReady(scene: SceneId): boolean {
    return getRequiredGroupsForScene(scene).every((g) => this.isGroupReady(g));
  }

  public getGroupStatus(group: AssetGroupId): GroupReadinessStatus {
    return (
      this.groupProgress.get(group) ?? {
        group,
        ready: false,
        loaded: 0,
        total: 0,
        progress: 0,
        error: null,
      }
    );
  }

  public getDiagnostics(): AssetManagerDiagnostics {
    let totalBytes = 0;
    for (const entry of this.cache.values()) {
      totalBytes += entry.estimatedRgbaBytes;
    }
    return {
      cachedCount: this.cache.size,
      inFlightCount: this.inFlight.size,
      estimatedDecodedMB: +(totalBytes / 1048576).toFixed(2),
      groups: {
        gameplayCritical: { ...this.getGroupStatus('gameplayCritical') },
        gameplaySecondary: { ...this.getGroupStatus('gameplaySecondary') },
        garageCritical: { ...this.getGroupStatus('garageCritical') },
      },
    };
  }

  private async loadSingle(desc: AssetDescriptor, signal?: AbortSignal): Promise<CachedAssetEntry> {
    const existing = this.cache.get(desc.url);
    if (existing) {
      existing.lastUsedMs = Date.now();
      return existing;
    }

    const pending = this.inFlight.get(desc.url);
    if (pending) {
      try {
        return await pending;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError' && !signal?.aborted) {
          return this.loadSingle(desc, signal);
        }
        throw err;
      }
    }

    const promise = this.decoder(desc, signal)
      .then((entry) => {
        this.cache.set(desc.url, entry);
        this.inFlight.delete(desc.url);
        return entry;
      })
      .catch((err) => {
        this.inFlight.delete(desc.url);
        throw err;
      });

    this.inFlight.set(desc.url, promise);
    return promise;
  }

  /**
   * Loads & decodes every asset in the specified priority group.
   * Deduplicates concurrent callers and tracks exact readiness progress.
   */
  public async loadGroup(
    group: AssetGroupId,
    options?: { signal?: AbortSignal; concurrency?: number }
  ): Promise<GroupReadinessStatus> {
    const status = this.groupProgress.get(group)!;
    const descs = getGroupAssetDescriptors(group);

    if (status.ready && descs.every((d) => this.cache.has(d.url))) {
      return { ...status };
    }

    status.total = descs.length;
    status.error = null;
    let loaded = 0;
    for (const d of descs) {
      if (this.cache.has(d.url)) loaded++;
    }
    status.loaded = loaded;
    status.progress = descs.length > 0 ? loaded / descs.length : 1;

    const remaining = descs.filter((d) => !this.cache.has(d.url));
    const concurrency = Math.max(1, options?.concurrency ?? 8);
    let cursor = 0;

    const worker = async () => {
      while (cursor < remaining.length) {
        if (options?.signal?.aborted) {
          throw new DOMException('Group preload aborted', 'AbortError');
        }
        const desc = remaining[cursor++];
        await this.loadSingle(desc, options?.signal);
        status.loaded = Math.min(status.total, status.loaded + 1);
        status.progress = status.total > 0 ? status.loaded / status.total : 1;
        this.notify();
      }
    };

    try {
      const workers = Array.from({ length: Math.min(concurrency, Math.max(1, remaining.length)) }, () =>
        worker()
      );
      await Promise.all(workers);

      const allPresent = descs.every((d) => this.cache.has(d.url));
      status.ready = allPresent;
      status.loaded = allPresent ? descs.length : status.loaded;
      status.progress = allPresent ? 1 : status.progress;
      this.enforceMemoryBudget(group);
      this.notify();
      return { ...status };
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        status.error = err instanceof Error ? err.message : String(err);
        this.notify();
      }
      throw err;
    }
  }

  /**
   * Scene Readiness Gate: guarantees all critical assets for `scene` are fetched,
   * decoded, and GPU-bitmap-ready before the scene becomes visible.
   */
  public async ensureSceneReady(scene: SceneId): Promise<void> {
    const required = getRequiredGroupsForScene(scene);
    // Pin active scene groups
    this.setPinnedGroups(required);

    // If the required groups for this scene are already loaded, return immediately
    // without disturbing any in-flight background preloads (e.g. ragdoll or garage assets).
    if (required.every((g) => this.isGroupReady(g))) {
      return;
    }

    // Cancel only competing background preloads for OTHER scenes so critical assets get full bandwidth
    for (const [bgGroup, ctrl] of this.backgroundAborts.entries()) {
      if (required.includes(bgGroup)) continue;
      if (scene === 'gameplay' && bgGroup === 'gameplaySecondary') continue;
      ctrl.abort();
      this.backgroundAborts.delete(bgGroup);
    }

    await Promise.all(required.map((g) => this.loadGroup(g, { concurrency: 10 })));
    this.setPinnedGroups(required);
  }

  /**
   * Non-blocking smart background preloading for upcoming scenes or secondary features
   * (e.g. preloading ragdoll parts & Garage assets while the player is riding).
   */
  public preloadGroupInBackground(group: AssetGroupId, delayMs = 0): void {
    if (this.isGroupReady(group)) return;
    if (this.backgroundAborts.has(group)) return;

    const ctrl = new AbortController();
    this.backgroundAborts.set(group, ctrl);

    const run = () => {
      if (ctrl.signal.aborted) return;
      void this.loadGroup(group, { signal: ctrl.signal, concurrency: 4 })
        .catch(() => {
          // Silently ignore cancelled/deferred preload failures; gate will retry on demand
        })
        .finally(() => {
          if (this.backgroundAborts.get(group) === ctrl) {
            this.backgroundAborts.delete(group);
          }
        });
    };

    if (delayMs <= 0) {
      run();
    } else if (typeof window !== 'undefined') {
      const id = window.setTimeout(run, delayMs);
      ctrl.signal.addEventListener('abort', () => window.clearTimeout(id), { once: true });
    } else {
      run();
    }
  }

  public cancelBackgroundPreloads(): void {
    for (const ctrl of this.backgroundAborts.values()) {
      ctrl.abort();
    }
    this.backgroundAborts.clear();
  }

  private setPinnedGroups(pinned: AssetGroupId[]): void {
    const pinSet = new Set(pinned);
    for (const entry of this.cache.values()) {
      entry.pinCount = pinSet.has(entry.group) ? 1 : 0;
    }
  }

  /**
   * Releases unpinned, least-recently-used textures (closing ImageBitmaps cleanly)
   * when estimated decoded memory exceeds budget, preventing memory leaks or OOM on low-RAM Android devices.
   */
  public enforceMemoryBudget(protectGroup?: AssetGroupId): number {
    let totalBytes = 0;
    for (const entry of this.cache.values()) {
      totalBytes += entry.estimatedRgbaBytes;
    }
    if (totalBytes <= this.maxMemoryBytes) return 0;

    const candidates = Array.from(this.cache.values())
      .filter((e) => e.pinCount === 0 && e.group !== protectGroup)
      .sort((a, b) => a.lastUsedMs - b.lastUsedMs);

    let evicted = 0;
    for (const entry of candidates) {
      if (totalBytes <= this.maxMemoryBytes) break;
      if (entry.bitmap && typeof entry.bitmap.close === 'function') {
        entry.bitmap.close();
      }
      this.cache.delete(entry.url);
      totalBytes -= entry.estimatedRgbaBytes;
      evicted++;
      const gs = this.groupProgress.get(entry.group);
      if (gs) {
        gs.ready = false;
        gs.loaded = Math.max(0, gs.loaded - 1);
        gs.progress = gs.total > 0 ? gs.loaded / gs.total : 0;
      }
    }
    return evicted;
  }

  public dispose(): void {
    this.cancelBackgroundPreloads();
    for (const entry of this.cache.values()) {
      if (entry.bitmap && typeof entry.bitmap.close === 'function') {
        entry.bitmap.close();
      }
    }
    this.cache.clear();
    this.inFlight.clear();
    this.listeners.clear();
  }
}

let sharedAssetManager: GameAssetManager | null = null;

export function getSharedAssetManager(): GameAssetManager {
  if (!sharedAssetManager) {
    sharedAssetManager = new GameAssetManager({ maxMemoryMB: 48 });
  }
  return sharedAssetManager;
}
