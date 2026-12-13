import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_JAMSHID_DIALOGUE_LINES } from '../i18n/strings';
import { GameAudioManager } from './audioManager';

const AUDIO_ROOT = path.resolve(process.cwd(), 'public/assets/audio');

test('all ElevenLabs music, engine, SFX, and Jamshid voice MP3 assets exist and are non-empty', () => {
  const requiredFiles = [
    'music/main_theme.mp3',
    'music/gameplay_bg.mp3',
    'engine/engine_loop.mp3',
    'effects/ui_click.mp3',
    'effects/menu_transition.mp3',
    'effects/coin_pickup.mp3',
    'effects/wheelie_reward.mp3',
    'effects/upgrade_purchase.mp3',
    'effects/record_achieved.mp3',
    'effects/game_over.mp3',
    'effects/countdown.mp3',
    'effects/reward_notify.mp3',
    'effects/engine_start.mp3',
    'effects/tire_skid.mp3',
    'effects/landing_thud.mp3',
    'effects/crash_impact.mp3',
    ...ALL_JAMSHID_DIALOGUE_LINES.map((line) => `voice/${line.id}.mp3`),
  ];

  for (const rel of requiredFiles) {
    const full = path.join(AUDIO_ROOT, rel);
    assert.ok(fs.existsSync(full), `missing audio file: ${rel}`);
    const stat = fs.statSync(full);
    assert.ok(stat.size > 1024, `audio file ${rel} unexpectedly small (${stat.size} bytes)`);
  }
});

test('GameAudioManager toggles global mute and music scenes safely in headless Node', () => {
  const mgr = new GameAudioManager();
  assert.equal(mgr.isMuted(), false);
  mgr.setMusicScene('menu');
  mgr.setMusicScene('gameplay');
  mgr.setMuted(true);
  assert.equal(mgr.isMuted(), true);
  mgr.setMuted(false);
  assert.equal(mgr.isMuted(), false);
  mgr.playUiClick();
  mgr.playCoin();
  mgr.dispose();
});

test('GameAudioManager registers Android WebView gesture hooks and recovers cold-tap SFX', async () => {
  const listeners = new Map<string, { fn: () => void; options: unknown }>();
  const startedSources: number[] = [];

  class FakeAudioBufferSourceNode {
    buffer: unknown = null;
    loop = false;
    playbackRate = { value: 1, setTargetAtTime() {} };
    onended: (() => void) | null = null;
    connect() {}
    start() {
      startedSources.push(1);
    }
    stop() {}
  }

  class FakeAudioContext {
    state: AudioContextState = 'running';
    sampleRate = 48000;
    currentTime = 0;
    destination = {};
    createGain() {
      return {
        gain: {
          value: 1,
          setTargetAtTime() {},
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          cancelScheduledValues() {},
        },
        connect() {},
      };
    }
    createBiquadFilter() {
      return { type: 'lowpass', frequency: { value: 500, setTargetAtTime() {} }, Q: { value: 1 }, connect() {} };
    }
    createBuffer() {
      return { getChannelData: () => new Float32Array(128) };
    }
    createBufferSource() {
      return new FakeAudioBufferSourceNode();
    }
    async decodeAudioData() {
      await Promise.resolve();
      return { duration: 0.25 } as unknown as AudioBuffer;
    }
    async resume() {}
    async suspend() {}
    async close() {}
  }

  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;

  (globalThis as { window: unknown }).window = {
    AudioContext: FakeAudioContext,
    addEventListener(event: string, fn: () => void, options: unknown) {
      listeners.set(event, { fn, options });
    },
  };
  globalThis.fetch = (async () => ({
    ok: true,
    arrayBuffer: async () => new ArrayBuffer(16),
  })) as unknown as typeof fetch;

  try {
    const mgr = new GameAudioManager();
    for (const evt of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
      const reg = listeners.get(evt);
      assert.ok(reg, `expected gesture hook for ${evt}`);
      assert.deepEqual(reg.options, { passive: true, capture: true });
    }

    mgr.playUiClick();
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.ok(startedSources.length >= 1, 'expected cold-tap ui_click to play once decoded');

    const countBeforeMute = startedSources.length;
    mgr.setMuted(true);
    mgr.playUiClick();
    await new Promise((resolve) => setTimeout(resolve, 15));
    assert.equal(startedSources.length, countBeforeMute, 'muted manager must not play SFX');
    mgr.dispose();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
    globalThis.fetch = prevFetch;
  }
});
