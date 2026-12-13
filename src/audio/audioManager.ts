/**
 * Unified Game Audio Manager for «جمشید موتوری».
 *
 * Manages all four game audio buses beneath a single Master Gain (Global Mute),
 * powered 100% by pre-rendered ElevenLabs studio audio assets:
 * 1. Nostalgic Iranian Music Bus (`music/main_theme.mp3`, `music/gameplay_bg.mp3`):
 *    - Seamless background music loops for Garage/Menu and Gameplay, with smooth
 *      scene crossfades and automatic ducking while Jamshid speaks.
 * 2. Real-Time Physics-Coupled Motorcycle Engine Bus (`engine/engine_loop.mp3`):
 *    - Clean ElevenLabs single-cylinder motorcycle loop shaped live via playbackRate
 *      and lowpass filtering mapped to RPM, throttle, wheelie, and airborne states,
 *      paired with subtle aerodynamic wind rush at high speed.
 * 3. Preloaded Clean Studio SFX (`effects/*.mp3`):
 *    - Fetched immediately at boot into RAM and decoded off the main thread,
 *      with concurrency control and zero synthetic oscillator buzz.
 * 4. Instant Zero-Delay Jamshid Persian Voice Playback (`voice/*.mp3`):
 *    - All 14 silence-trimmed, normalized ElevenLabs Persian voice clips fetched into
 *      RAM at boot and decoded into `AudioBuffer`s on first AudioContext unlock.
 */

import { ALL_JAMSHID_DIALOGUE_LINES, type JamshidDialogueLine } from '../i18n/strings';

export type SfxKey =
  | 'ui_click'
  | 'menu_transition'
  | 'coin_pickup'
  | 'wheelie_reward'
  | 'upgrade_purchase'
  | 'record_achieved'
  | 'game_over'
  | 'countdown'
  | 'reward_notify'
  | 'engine_start'
  | 'tire_skid'
  | 'landing_thud'
  | 'crash_impact';

export type MusicTrackKey = 'main_theme' | 'gameplay_bg';
export type MusicSceneMode = 'menu' | 'gameplay' | 'paused' | 'gameover' | 'silent';

const SFX_URLS: Record<SfxKey, string> = {
  ui_click: '/assets/audio/effects/ui_click.mp3',
  menu_transition: '/assets/audio/effects/menu_transition.mp3',
  coin_pickup: '/assets/audio/effects/coin_pickup.mp3',
  wheelie_reward: '/assets/audio/effects/wheelie_reward.mp3',
  upgrade_purchase: '/assets/audio/effects/upgrade_purchase.mp3',
  record_achieved: '/assets/audio/effects/record_achieved.mp3',
  game_over: '/assets/audio/effects/game_over.mp3',
  countdown: '/assets/audio/effects/countdown.mp3',
  reward_notify: '/assets/audio/effects/reward_notify.mp3',
  engine_start: '/assets/audio/effects/engine_start.mp3',
  tire_skid: '/assets/audio/effects/tire_skid.mp3',
  landing_thud: '/assets/audio/effects/landing_thud.mp3',
  crash_impact: '/assets/audio/effects/crash_impact.mp3',
};

const MUSIC_URLS: Record<MusicTrackKey, string> = {
  main_theme: '/assets/audio/music/main_theme.mp3',
  gameplay_bg: '/assets/audio/music/gameplay_bg.mp3',
};

const ENGINE_LOOP_URL = '/assets/audio/engine/engine_loop.mp3';

export interface EngineTelemetryAudioInput {
  rpmRatio: number;
  throttle: number;
  brake: number;
  speedKmh: number;
  rearGrounded: boolean;
  frontGrounded: boolean;
  fuelEmpty: boolean;
  crashed: boolean;
}

export class GameAudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBusGain: GainNode | null = null;
  private engineBusGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;

  // Music playback & ducking state
  private musicBuffers = new Map<MusicTrackKey, AudioBuffer>();
  private musicDecodeInFlight = new Map<MusicTrackKey, Promise<AudioBuffer | null>>();
  private activeMusicTrack: MusicTrackKey | null = null;
  private activeMusicSource: AudioBufferSourceNode | null = null;
  private activeMusicFadeGain: GainNode | null = null;
  private desiredMusicScene: MusicSceneMode = 'menu';
  private musicTransitionToken = 0;
  private voiceDuckActive = false;

  // Engine loop + dynamic filter & subtle high-speed wind rush
  private engineLoopBuffer: AudioBuffer | null = null;
  private engineLoopSource: AudioBufferSourceNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineDriveGain: GainNode | null = null;
  private windNoiseSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private engineRunning = false;

  // Two-tier RAM cache: raw ArrayBuffers fetched immediately at boot (before user gesture),
  // then decoded into Web Audio AudioBuffers as soon as AudioContext unlocks.
  private rawBytesCache = new Map<string, ArrayBuffer>();
  private rawFetchInFlight = new Map<string, Promise<ArrayBuffer | null>>();

  private sfxBuffers = new Map<SfxKey, AudioBuffer>();
  private sfxDecodeInFlight = new Map<SfxKey, Promise<AudioBuffer | null>>();
  private voiceBuffers = new Map<string, AudioBuffer>();
  private voiceDecodeInFlight = new Map<string, Promise<AudioBuffer | null>>();
  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private decodePassStarted = false;
  private voicePlaybackToken = 0;

  // Global Mute & Concurrency Guards
  private muted = false;
  private coinCombo = 0;
  private lastCoinAtSec = 0;
  private lastLowFuelBeepAtSec = 0;
  private lastSkidAtSec = 0;
  private gestureHooksInstalled = false;
  private activeSfxCount = 0;
  private readonly maxConcurrentSfx = 12;

  constructor() {
    this.installGestureUnlockHooks();
    this.prefetchRawAudioAtBoot();
  }

  private installGestureUnlockHooks(): void {
    if (this.gestureHooksInstalled || typeof window === 'undefined') return;
    this.gestureHooksInstalled = true;
    const onGesture = () => {
      this.unlock();
    };
    const gestureEvents = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;
    for (const evt of gestureEvents) {
      window.addEventListener(evt, onGesture, { passive: true, capture: true });
    }

    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        this.suspendForBackground();
      } else {
        this.resumeFromBackground();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    window.addEventListener('pagehide', () => this.suspendForBackground());
    window.addEventListener('pageshow', () => this.resumeFromBackground());
  }

  public suspendForBackground(): void {
    this.stopActiveVoice();
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend();
    }
  }

  public resumeFromBackground(): void {
    if (!this.muted && this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => {
        this.syncMusicPlayback();
      });
    }
  }

  /**
   * Immediately fetches all ElevenLabs music, engine loop, SFX, and Jamshid voice MP3s
   * into RAM on page load (no AudioContext needed yet).
   */
  private prefetchRawAudioAtBoot(): void {
    if (typeof window === 'undefined') return;
    for (const url of Object.values(MUSIC_URLS)) {
      void this.fetchRawBytes(url);
    }
    void this.fetchRawBytes(ENGINE_LOOP_URL);
    for (const url of Object.values(SFX_URLS)) {
      void this.fetchRawBytes(url);
    }
    for (const line of ALL_JAMSHID_DIALOGUE_LINES) {
      void this.fetchRawBytes(`/assets/audio/voice/${line.id}.mp3`);
    }
  }

  private fetchRawBytes(url: string): Promise<ArrayBuffer | null> {
    const existing = this.rawBytesCache.get(url);
    if (existing) return Promise.resolve(existing);

    const inflight = this.rawFetchInFlight.get(url);
    if (inflight) return inflight;

    const p = fetch(url)
      .then(async (res) => {
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        this.rawBytesCache.set(url, arr);
        return arr;
      })
      .catch(() => null)
      .finally(() => {
        this.rawFetchInFlight.delete(url);
      });

    this.rawFetchInFlight.set(url, p);
    return p;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Global Mute controlling ALL game audio: Music, Engine, SFX, and Jamshid Voice.
   */
  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopActiveVoice();
    }
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.9, now, 0.03);
    }
    if (muted && this.engineDriveGain && this.ctx) {
      this.engineDriveGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
    if (!muted && this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().then(() => {
          this.syncMusicPlayback();
        });
      } else {
        this.syncMusicPlayback();
      }
    }
  }

  /**
   * Controls background & menu music across screens with automatic ducking.
   */
  public setMusicScene(scene: MusicSceneMode): void {
    this.desiredMusicScene = scene;
    this.syncMusicPlayback();
  }

  public unlock(): void {
    this.ensureContext();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => {
        this.syncMusicPlayback();
      });
    } else {
      this.syncMusicPlayback();
    }
    this.preloadCoreAudio();
  }

  private ensureContext(): void {
    if (this.ctx || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();

    // Master bus (Global Mute controls everything downstream cleanly without clicks)
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.9;
    this.masterGain.connect(this.ctx.destination);

    this.musicBusGain = this.ctx.createGain();
    this.musicBusGain.gain.value = this.computeMusicTargetGain();
    this.musicBusGain.connect(this.masterGain);

    this.engineBusGain = this.ctx.createGain();
    this.engineBusGain.gain.value = 0.72;
    this.engineBusGain.connect(this.masterGain);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.95;
    this.sfxGain.connect(this.masterGain);

    this.voiceGain = this.ctx.createGain();
    this.voiceGain.gain.value = 1.12;
    this.voiceGain.connect(this.masterGain);

    this.setupEngineNodes();
    this.preloadCoreAudio();
  }

  private computeMusicTargetGain(): number {
    let base = 0;
    switch (this.desiredMusicScene) {
      case 'menu':
        base = 0.34;
        break;
      case 'gameplay':
        base = 0.24;
        break;
      case 'gameover':
        base = 0.16;
        break;
      case 'paused':
        base = 0.10;
        break;
      case 'silent':
        base = 0;
        break;
    }
    return this.voiceDuckActive ? base * 0.42 : base;
  }

  private updateMusicBusGain(timeConstantSec = 0.18): void {
    if (!this.ctx || !this.musicBusGain) return;
    const now = this.ctx.currentTime;
    const target = this.computeMusicTargetGain();
    this.musicBusGain.gain.setTargetAtTime(target, now, timeConstantSec);
  }

  private getTargetTrackForScene(scene: MusicSceneMode): MusicTrackKey | null {
    switch (scene) {
      case 'menu':
        return 'main_theme';
      case 'gameplay':
      case 'paused':
      case 'gameover':
        return 'gameplay_bg';
      case 'silent':
        return null;
    }
  }

  private syncMusicPlayback(): void {
    this.updateMusicBusGain();
    if (this.muted || !this.ctx || !this.musicBusGain) return;
    if (this.ctx.state !== 'running') return;

    const targetTrack = this.getTargetTrackForScene(this.desiredMusicScene);
    if (!targetTrack) {
      this.stopMusicSource(0.25);
      return;
    }

    if (this.activeMusicTrack === targetTrack && this.activeMusicSource) {
      return;
    }

    const token = ++this.musicTransitionToken;
    void this.decodeMusicTrack(targetTrack).then((buf) => {
      if (!buf || this.muted || !this.ctx || !this.musicBusGain) return;
      if (this.musicTransitionToken !== token) return;
      if (this.ctx.state !== 'running') return;
      if (this.getTargetTrackForScene(this.desiredMusicScene) !== targetTrack) return;

      this.stopMusicSource(0.32);

      const now = this.ctx.currentTime;
      const fadeGain = this.ctx.createGain();
      fadeGain.gain.setValueAtTime(0.0001, now);
      fadeGain.gain.linearRampToValueAtTime(1.0, now + 0.45);
      fadeGain.connect(this.musicBusGain);

      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(fadeGain);
      src.start(now);

      this.activeMusicTrack = targetTrack;
      this.activeMusicSource = src;
      this.activeMusicFadeGain = fadeGain;
    });
  }

  private stopMusicSource(fadeOutSec: number): void {
    const prevSource = this.activeMusicSource;
    const prevFade = this.activeMusicFadeGain;
    this.activeMusicSource = null;
    this.activeMusicFadeGain = null;
    this.activeMusicTrack = null;

    if (!prevSource) return;
    if (this.ctx && prevFade && fadeOutSec > 0) {
      const now = this.ctx.currentTime;
      prevFade.gain.cancelScheduledValues(now);
      prevFade.gain.setValueAtTime(Math.max(0.0001, prevFade.gain.value), now);
      prevFade.gain.linearRampToValueAtTime(0.0001, now + fadeOutSec);
      try {
        prevSource.stop(now + fadeOutSec + 0.03);
      } catch {
        // Ignore already stopped
      }
      return;
    }

    try {
      prevSource.stop();
    } catch {
      // Ignore already stopped
    }
  }

  private setupEngineNodes(): void {
    if (!this.ctx || !this.engineBusGain || this.engineFilter) return;

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 520;
    this.engineFilter.Q.value = 0.85;

    this.engineDriveGain = this.ctx.createGain();
    this.engineDriveGain.gain.value = 0;

    this.engineFilter.connect(this.engineDriveGain);
    this.engineDriveGain.connect(this.engineBusGain);

    // Subtle airborne / high-speed aerodynamic wind rush layer
    const windLen = this.ctx.sampleRate * 2;
    const windBuf = this.ctx.createBuffer(1, windLen, this.ctx.sampleRate);
    const data = windBuf.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < windLen; i++) {
      const n = Math.random() * 2 - 1;
      lp = lp * 0.90 + n * 0.10;
      data[i] = lp * 0.55;
    }
    this.windNoiseSource = this.ctx.createBufferSource();
    this.windNoiseSource.buffer = windBuf;
    this.windNoiseSource.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 380;
    this.windFilter.Q.value = 0.75;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;

    this.windNoiseSource.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.engineBusGain);
    this.windNoiseSource.start();
  }

  /**
   * Decodes music tracks, engine loop, all 13 SFX buffers, and all 14 Jamshid voice buffers
   * off-main-thread immediately from RAM so every playback during gameplay is instant.
   */
  public preloadCoreAudio(): void {
    if (this.decodePassStarted || !this.ctx) return;
    this.decodePassStarted = true;

    // Decode the active scene track, interactive UI/start SFX, and engine loop first
    // so first-tap audio on mobile WebView is ready before background tracks/voices compete.
    const primaryTrack: MusicTrackKey =
      this.getTargetTrackForScene(this.desiredMusicScene) ?? 'main_theme';
    const secondaryTrack: MusicTrackKey =
      primaryTrack === 'main_theme' ? 'gameplay_bg' : 'main_theme';

    void this.decodeMusicTrack(primaryTrack);
    for (const key of ['ui_click', 'menu_transition', 'engine_start', 'countdown'] as const) {
      void this.decodeSfx(key);
    }
    void this.loadEngineLoop();
    void this.decodeMusicTrack(secondaryTrack);

    for (const key of Object.keys(SFX_URLS) as SfxKey[]) {
      void this.decodeSfx(key);
    }

    for (const line of ALL_JAMSHID_DIALOGUE_LINES) {
      void this.decodeVoiceClip(line.id);
    }
  }

  private async decodeFromUrl(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const raw = await this.fetchRawBytes(url);
      if (!raw || !this.ctx) return null;
      // Always slice before decodeAudioData because decodeAudioData detaches the ArrayBuffer
      return await this.ctx.decodeAudioData(raw.slice(0));
    } catch {
      return null;
    }
  }

  private decodeCached<K extends string>(
    cache: Map<K, AudioBuffer>,
    inFlight: Map<K, Promise<AudioBuffer | null>>,
    key: K,
    url: string
  ): Promise<AudioBuffer | null> {
    const existing = cache.get(key);
    if (existing) return Promise.resolve(existing);

    const pending = inFlight.get(key);
    if (pending) return pending;

    const p = this.decodeFromUrl(url)
      .then((buf) => {
        if (buf) {
          cache.set(key, buf);
        }
        return buf;
      })
      .finally(() => {
        inFlight.delete(key);
      });

    inFlight.set(key, p);
    return p;
  }

  private decodeMusicTrack(track: MusicTrackKey): Promise<AudioBuffer | null> {
    return this.decodeCached(
      this.musicBuffers,
      this.musicDecodeInFlight,
      track,
      MUSIC_URLS[track]
    );
  }

  private decodeSfx(key: SfxKey): Promise<AudioBuffer | null> {
    return this.decodeCached(this.sfxBuffers, this.sfxDecodeInFlight, key, SFX_URLS[key]);
  }

  private decodeVoiceClip(clipId: string): Promise<AudioBuffer | null> {
    return this.decodeCached(
      this.voiceBuffers,
      this.voiceDecodeInFlight,
      clipId,
      `/assets/audio/voice/${clipId}.mp3`
    );
  }

  private async loadEngineLoop(): Promise<void> {
    if (this.engineLoopBuffer || !this.ctx) return;
    const buf = await this.decodeFromUrl(ENGINE_LOOP_URL);
    if (!buf || !this.ctx || !this.engineFilter) return;
    this.engineLoopBuffer = buf;
    if (!this.engineLoopSource) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = 1.0;
      const loopGain = this.ctx.createGain();
      loopGain.gain.value = 0.85;
      src.connect(loopGain);
      loopGain.connect(this.engineFilter);
      src.start();
      this.engineLoopSource = src;
    }
  }

  public setEngineActive(active: boolean): void {
    this.engineRunning = active;
    if (!active && this.ctx) {
      const now = this.ctx.currentTime;
      this.engineDriveGain?.gain.setTargetAtTime(0, now, 0.08);
      this.windGain?.gain.setTargetAtTime(0, now, 0.08);
    }
  }

  /**
   * Real-time physics-driven ElevenLabs motorcycle engine modulation, braking skid,
   * wheelie pitch swell, and airborne wind update.
   */
  public updateEngine(input: EngineTelemetryAudioInput): void {
    if (
      this.muted ||
      !this.engineRunning ||
      !this.ctx ||
      !this.engineFilter ||
      !this.engineDriveGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    if (input.crashed || input.fuelEmpty) {
      this.engineDriveGain.gain.setTargetAtTime(0, now, 0.1);
      this.windGain?.gain.setTargetAtTime(0, now, 0.1);
      return;
    }

    const rpm = Math.max(0, Math.min(1, input.rpmRatio));
    const isWheelie = input.rearGrounded && !input.frontGrounded && input.speedKmh > 10;
    const isAirborne = !input.rearGrounded && !input.frontGrounded;

    const wheelieLift = isWheelie ? 1.09 : isAirborne ? 1.15 : 1.0;
    if (this.engineLoopSource) {
      const rate = Math.max(0.72, Math.min(2.15, (0.78 + rpm * 1.05) * wheelieLift));
      this.engineLoopSource.playbackRate.setTargetAtTime(rate, now, 0.055);
    }

    const cutoff = 420 + rpm * 1450 + input.throttle * 420 + (isWheelie ? 220 : 0);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.06);

    const targetGain = 0.16 + input.throttle * 0.16 + rpm * 0.08 + (isWheelie ? 0.04 : 0);
    this.engineDriveGain.gain.setTargetAtTime(targetGain, now, 0.06);

    if (this.windGain && this.windFilter) {
      const speedNorm = Math.min(1, input.speedKmh / 85);
      const windTarget = isAirborne
        ? 0.045 + speedNorm * 0.075
        : speedNorm > 0.38
          ? (speedNorm - 0.38) * 0.048
          : 0;
      this.windGain.gain.setTargetAtTime(windTarget, now, 0.12);
      this.windFilter.frequency.setTargetAtTime(
        340 + speedNorm * 580 + (isAirborne ? 240 : 0),
        now,
        0.12
      );
    }

    if (
      input.brake > 0.5 &&
      (input.rearGrounded || input.frontGrounded) &&
      input.speedKmh > 16 &&
      now - this.lastSkidAtSec > 0.42
    ) {
      this.lastSkidAtSec = now;
      this.playSfx('tire_skid', 0.28, 0.94 + Math.random() * 0.12);
    }
  }

  /**
   * Plays a preloaded ElevenLabs studio SFX buffer with rate & gain control and concurrency safety.
   */
  public playSfx(key: SfxKey, volume = 0.62, playbackRate = 1.0): void {
    if (this.muted) return;
    this.ensureContext();
    if (!this.ctx || !this.sfxGain) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => {
        this.syncMusicPlayback();
      });
    }
    if (this.activeSfxCount >= this.maxConcurrentSfx) return;

    const buf = this.sfxBuffers.get(key);
    if (buf) {
      this.startSfxBuffer(buf, volume, playbackRate);
      return;
    }

    // First-tap fallback: finish decoding from RAM without dropping initial UI/start SFX
    const triggeredAt = performance.now();
    void this.decodeSfx(key).then((decoded) => {
      if (!decoded || this.muted || !this.ctx || !this.sfxGain) return;
      if (performance.now() - triggeredAt > 450) return;
      if (this.activeSfxCount >= this.maxConcurrentSfx) return;
      this.startSfxBuffer(decoded, volume, playbackRate);
    });
  }

  private startSfxBuffer(buf: AudioBuffer, volume: number, playbackRate: number): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = playbackRate;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.sfxGain);
    this.activeSfxCount++;
    src.onended = () => {
      this.activeSfxCount = Math.max(0, this.activeSfxCount - 1);
    };
    src.start(0);
  }

  public playUiClick(): void {
    this.playSfx('ui_click', 0.48, 0.98 + Math.random() * 0.05);
  }

  public playMenuTransition(): void {
    this.playSfx('menu_transition', 0.45, 1.0);
  }

  public playCoin(): void {
    if (this.muted) return;
    this.ensureContext();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCoinAtSec < 0.7) {
      this.coinCombo = Math.min(8, this.coinCombo + 1);
    } else {
      this.coinCombo = 0;
    }
    this.lastCoinAtSec = now;
    const rate = Math.pow(1.045, this.coinCombo);
    this.playSfx('coin_pickup', 0.56, rate);
  }

  public playWheelieReward(): void {
    this.playSfx('wheelie_reward', 0.68, 1.0);
  }

  public playStuntChime(): void {
    this.playSfx('wheelie_reward', 0.60, 1.08);
  }

  public playUpgrade(): void {
    this.playSfx('upgrade_purchase', 0.68, 1.0);
  }

  public playRecordAchieved(): void {
    this.playSfx('record_achieved', 0.74, 1.0);
  }

  public playGameOver(): void {
    this.playSfx('game_over', 0.62, 1.0);
  }

  public playCountdown(): void {
    this.playSfx('countdown', 0.50, 1.0);
  }

  public playEngineStart(): void {
    this.playSfx('engine_start', 0.62, 1.0);
  }

  public playLandingThud(intensity: number): void {
    const clamped = Math.max(0.2, Math.min(1, intensity));
    this.playSfx('landing_thud', 0.62 * clamped, 0.92 + (1 - clamped) * 0.16);
  }

  public playCrashImpact(): void {
    this.playSfx('crash_impact', 0.76, 1.0);
  }

  public playFuelRefill(): void {
    this.playSfx('reward_notify', 0.66, 1.0);
  }

  public playLowFuelBeep(): void {
    if (this.muted) return;
    this.ensureContext();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastLowFuelBeepAtSec < 0.95) return;
    this.lastLowFuelBeepAtSec = now;
    this.playSfx('countdown', 0.30, 0.96);
  }

  /**
   * Plays Jamshid's pre-baked ElevenLabs Persian voice clip instantaneously (<1ms)
   * while smoothly ducking background music.
   */
  public playJamshidVoice(line: JamshidDialogueLine): void {
    if (this.muted) return;
    this.ensureContext();
    if (!this.ctx || !this.voiceGain) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => {
        this.syncMusicPlayback();
      });
    }

    const token = ++this.voicePlaybackToken;
    this.stopActiveVoice();

    // Fast path (99.9% of calls): synchronous instant playback from pre-decoded RAM AudioBuffer
    const cached = this.voiceBuffers.get(line.id);
    if (cached) {
      this.startVoiceBuffer(cached);
      return;
    }

    // First-frame fallback while decodeAudioData finishes from RAM (750ms cold-decode window)
    const triggeredAt = performance.now();
    void this.decodeVoiceClip(line.id).then((buf) => {
      if (!buf || this.muted) return;
      if (this.voicePlaybackToken !== token) return;
      if (performance.now() - triggeredAt > 750) return;
      this.startVoiceBuffer(buf);
    });
  }

  private startVoiceBuffer(buffer: AudioBuffer): void {
    if (!this.ctx || !this.voiceGain || this.muted) return;
    this.stopActiveVoice();

    this.voiceDuckActive = true;
    this.updateMusicBusGain(0.08);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.voiceGain);
    this.activeVoiceSource = src;
    src.onended = () => {
      if (this.activeVoiceSource === src) {
        this.activeVoiceSource = null;
        this.voiceDuckActive = false;
        this.updateMusicBusGain(0.32);
      }
    };
    src.start(0);
  }

  public stopActiveVoice(): void {
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.stop();
      } catch {
        // Ignore already stopped
      }
      this.activeVoiceSource = null;
    }
    if (this.voiceDuckActive) {
      this.voiceDuckActive = false;
      this.updateMusicBusGain(0.28);
    }
  }

  public dispose(): void {
    this.stopActiveVoice();
    this.stopMusicSource(0);
    try {
      this.engineLoopSource?.stop();
      this.windNoiseSource?.stop();
    } catch {
      // Ignore
    }
    if (this.ctx) {
      void this.ctx.close();
    }
    this.ctx = null;
  }
}

let sharedAudioManager: GameAudioManager | null = null;

export function getSharedAudioManager(): GameAudioManager {
  if (!sharedAudioManager) {
    sharedAudioManager = new GameAudioManager();
  }
  return sharedAudioManager;
}
