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
