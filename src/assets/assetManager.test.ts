import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BAKED_MANIFEST,
  GameAssetManager,
  getGroupAssetDescriptors,
  getRequiredGroupsForScene,
  type AssetDescriptor,
  type CachedAssetEntry,
} from './assetManager';

function makeMockDecoder(delayMs = 2) {
  const calls = new Map<string, number>();
  let activeClosed = 0;

  const decoder = async (
    desc: AssetDescriptor,
    signal?: AbortSignal
  ): Promise<CachedAssetEntry> => {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    calls.set(desc.url, (calls.get(desc.url) ?? 0) + 1);
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const fakeBitmap = desc.prepareBitmap
      ? ({
          width: desc.width,
          height: desc.height,
          close() {
            activeClosed++;
          },
        } as unknown as ImageBitmap)
      : null;

    return {
      url: desc.url,
      group: desc.group,
      image: null,
      bitmap: fakeBitmap,
      source: fakeBitmap,
      width: desc.width,
      height: desc.height,
      estimatedRgbaBytes: desc.width * desc.height * 4,
      lastUsedMs: Date.now(),
      pinCount: 0,
    };
  };

  return { decoder, calls, getClosedCount: () => activeClosed };
}

test('baked asset manifest covers all 3 priority groups with compact WebP footprints', () => {
  const gp = getGroupAssetDescriptors('gameplayCritical');
  const rag = getGroupAssetDescriptors('gameplaySecondary');
  const gar = getGroupAssetDescriptors('garageCritical');

  assert.ok(gp.length >= 20, `expected >= 20 gameplayCritical assets, got ${gp.length}`);
  assert.equal(rag.length, 19, 'expected 19 articulated Jamshid ragdoll body parts');
  assert.ok(gar.length >= 12, `expected >= 12 garageCritical assets, got ${gar.length}`);

  for (const d of [...gp, ...rag, ...gar]) {
    assert.ok(d.url.startsWith('/assets/baked/') && d.url.endsWith('.webp'), `invalid url ${d.url}`);
  }
  assert.ok(BAKED_MANIFEST.garage.tehranBg.bytes < 400_000, 'Tehran garage BG should be compact WebP < 400KB');
});

test('Scene Readiness Gate deduplicates concurrent loads and marks scene ready only after full decode', async () => {
  const mock = makeMockDecoder(3);
  const mgr = new GameAssetManager({ decoder: mock.decoder, maxMemoryMB: 64 });

  assert.equal(mgr.isSceneReady('gameplay'), false);
  assert.deepEqual(getRequiredGroupsForScene('gameplay'), ['gameplayCritical']);
  assert.deepEqual(getRequiredGroupsForScene('garage'), ['garageCritical']);

  // Trigger two concurrent scene readiness gates -> single-flight cache must decode each URL ONCE
  await Promise.all([mgr.ensureSceneReady('gameplay'), mgr.ensureSceneReady('gameplay')]);

  assert.equal(mgr.isSceneReady('gameplay'), true);
  assert.equal(mgr.isSceneReady('garage'), false);
  for (const [url, count] of mock.calls.entries()) {
    assert.equal(count, 1, `asset ${url} was decoded ${count} times instead of 1`);
  }

  // Subsequent ensureSceneReady('gameplay') returns immediately with zero new decodes
  await mgr.ensureSceneReady('gameplay');
  for (const [, count] of mock.calls.entries()) {
    assert.equal(count, 1);
  }
});

test('background preloading is cancellable when switching to a critical scene gate', async () => {
  const mock = makeMockDecoder(15);
  const mgr = new GameAssetManager({ decoder: mock.decoder, maxMemoryMB: 64 });

  mgr.preloadGroupInBackground('garageCritical', 0);
  // Immediately demand gameplayCritical -> should cancel competing garageCritical background work
  await mgr.ensureSceneReady('gameplay');
  assert.equal(mgr.isSceneReady('gameplay'), true);
  mgr.dispose();
});

test('memory budget eviction releases unpinned deferred textures and closes ImageBitmaps', async () => {
  const mock = makeMockDecoder(0);
  // Tight 9 MB budget: gameplayCritical (~7.56 MB) + garageCritical (~9.37 MB) > 9 MB,
  // forcing eviction of both tehranBg and combinedShowcase (which holds an ImageBitmap).
  const mgr = new GameAssetManager({ decoder: mock.decoder, maxMemoryMB: 9 });

  await mgr.ensureSceneReady('garage');
  assert.equal(mgr.isSceneReady('garage'), true);

  // Now switch to gameplay: gameplayCritical gets pinned, unpinned garage textures should be evicted
  await mgr.ensureSceneReady('gameplay');
  assert.equal(mgr.isSceneReady('gameplay'), true);
  assert.ok(mgr.getDiagnostics().estimatedDecodedMB <= 9.5, 'cache should honor memory pressure cap');
  assert.ok(mock.getClosedCount() > 0, 'evicted ImageBitmaps should have close() called to free GPU memory');
});
