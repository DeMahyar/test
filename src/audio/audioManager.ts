/**
 * Unified Game Audio Manager for «جمشید موتوری».
 *
 * Manages all three game audio buses beneath a single Master Gain (Global Mute):
 * 1. Real-Time Physics-Coupled Engine & Driving Audio:
 *    - Preloaded single-cylinder loop (`engine/engine_loop.wav`) + harmonic lowpass shaping
 *      mapped live to RPM, throttle load, braking, tire skid, wheelie pitch swell, and airborne wind.
 * 2. Preloaded Studio SFX (`effects/*.wav`):
 *    - Fetched immediately at boot into RAM and decoded off the main thread (`decodeAudioData`),
 *      concurrency-controlled, zero stutter.
 * 3. Instant Zero-Delay Jamshid Persian Voice Playback (`voice/*.wav`):
 *    - All 14 silence-trimmed, normalized Jamshid voice WAVs are fetched into RAM immediately
 *      at boot and pre-decoded into `AudioBuffer`s on first AudioContext unlock.
 *    - Playback is synchronous (<1ms latency, zero network fetch, zero runtime TTS lag,
 *      zero overlapping speech).
 *
 * Background / main theme music is intentionally disabled per user preference.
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

const SFX_URLS: Record<SfxKey, string> = {
  ui_click: '/assets/audio/effects/ui_click.wav',
  menu_transition: '/assets/audio/effects/menu_transition.wav',
  coin_pickup: '/assets/audio/effects/coin_pickup.wav',
  wheelie_reward: '/assets/audio/effects/wheelie_reward.wav',
  upgrade_purchase: '/assets/audio/effects/upgrade_purchase.wav',
  record_achieved: '/assets/audio/effects/record_achieved.wav',
  game_over: '/assets/audio/effects/game_over.wav',
  countdown: '/assets/audio/effects/countdown.wav',
  reward_notify: '/assets/audio/effects/reward_notify.wav',
  engine_start: '/assets/audio/effects/engine_start.wav',
  tire_skid: '/assets/audio/effects/tire_skid.wav',
  landing_thud: '/assets/audio/effects/landing_thud.wav',
  crash_impact: '/assets/audio/effects/crash_impact.wav',
};

const ENGINE_LOOP_URL = '/assets/audio/engine/engine_loop.wav';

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
  private engineBusGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;

  // Engine loop + dynamic harmonic synth nodes
  private engineLoopBuffer: AudioBuffer | null = null;
  private engineLoopSource: AudioBufferSourceNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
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
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });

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
      void this.ctx.resume();
    }
  }

  /**
   * Immediately fetches all pre-baked SFX, engine loop, and all 14 Jamshid voice WAVs
   * into RAM on page load (no AudioContext needed yet), eliminating any network latency
   * once gameplay or upgrades begin.
   */
  private prefetchRawAudioAtBoot(): void {
    if (typeof window === 'undefined') return;
    void this.fetchRawBytes(ENGINE_LOOP_URL);
    for (const url of Object.values(SFX_URLS)) {
      void this.fetchRawBytes(url);
    }
    for (const line of ALL_JAMSHID_DIALOGUE_LINES) {
      void this.fetchRawBytes(`/assets/audio/voice/${line.id}.wav`);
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
   * Global Mute controlling ALL game audio: Engine, SFX, and Jamshid Voice.
   */
  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopActiveVoice();
    }
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.88, now, 0.03);
    }
    if (muted && this.engineDriveGain && this.ctx) {
      this.engineDriveGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
    if (!muted && this.ctx?.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public unlock(): void {
    this.ensureContext();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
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
    this.masterGain.gain.value = this.muted ? 0 : 0.88;
    this.masterGain.connect(this.ctx.destination);

    this.engineBusGain = this.ctx.createGain();
    this.engineBusGain.gain.value = 0.76;
    this.engineBusGain.connect(this.masterGain);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.92;
    this.sfxGain.connect(this.masterGain);

    this.voiceGain = this.ctx.createGain();
    this.voiceGain.gain.value = 1.08;
    this.voiceGain.connect(this.masterGain);

    this.setupEngineNodes();
    this.preloadCoreAudio();
  }

  private setupEngineNodes(): void {
    if (!this.ctx || !this.engineBusGain || this.engineOsc) return;

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 190;
    this.engineFilter.Q.value = 2.0;

    this.engineDriveGain = this.ctx.createGain();
    this.engineDriveGain.gain.value = 0;

    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 50;

    this.engineSubOsc = this.ctx.createOscillator();
    this.engineSubOsc.type = 'triangle';
    this.engineSubOsc.frequency.value = 25;

    this.engineOsc.connect(this.engineFilter);
    this.engineSubOsc.connect(this.engineFilter);
    this.engineFilter.connect(this.engineDriveGain);
    this.engineDriveGain.connect(this.engineBusGain);

    this.engineOsc.start();
    this.engineSubOsc.start();

    // Airborne / high-speed wind rush noise layer
    const windLen = this.ctx.sampleRate * 2;
    const windBuf = this.ctx.createBuffer(1, windLen, this.ctx.sampleRate);
    const data = windBuf.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < windLen; i++) {
      const n = Math.random() * 2 - 1;
      lp = lp * 0.88 + n * 0.12;
      data[i] = lp * 0.65;
    }
    this.windNoiseSource = this.ctx.createBufferSource();
    this.windNoiseSource.buffer = windBuf;
    this.windNoiseSource.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 420;
    this.windFilter.Q.value = 0.85;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;

    this.windNoiseSource.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.engineBusGain);
    this.windNoiseSource.start();
  }

  /**
   * Decodes engine loop, all 13 SFX buffers, and all 14 Jamshid voice buffers off-main-thread
   * immediately from RAM so every playback during gameplay is 100% synchronous with zero delay.
   */
  public preloadCoreAudio(): void {
    if (this.decodePassStarted || !this.ctx) return;
    this.decodePassStarted = true;

    void this.loadEngineLoop();

    for (const [key, url] of Object.entries(SFX_URLS) as [SfxKey, string][]) {
      void this.decodeFromUrl(url).then((buf) => {
        if (buf) this.sfxBuffers.set(key, buf);
      });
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

  private decodeVoiceClip(clipId: string): Promise<AudioBuffer | null> {
    const existing = this.voiceBuffers.get(clipId);
    if (existing) return Promise.resolve(existing);

    const inflight = this.voiceDecodeInFlight.get(clipId);
    if (inflight) return inflight;

    const p = this.decodeFromUrl(`/assets/audio/voice/${clipId}.wav`)
      .then((buf) => {
        if (buf) {
          this.voiceBuffers.set(clipId, buf);
        }
        return buf;
      })
      .finally(() => {
        this.voiceDecodeInFlight.delete(clipId);
      });

    this.voiceDecodeInFlight.set(clipId, p);
    return p;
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
      loopGain.gain.value = 0.52;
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
   * Real-time physics-driven engine, braking skid, wheelie pitch swell, and airborne wind update.
   */
  public updateEngine(input: EngineTelemetryAudioInput): void {
    if (
      this.muted ||
      !this.engineRunning ||
      !this.ctx ||
      !this.engineOsc ||
      !this.engineSubOsc ||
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

    const wheelieLift = isWheelie ? 1.12 : isAirborne ? 1.18 : 1.0;
    const baseFreq = (46 + rpm * 126) * wheelieLift;

    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.045);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.045);
    if (this.engineLoopSource) {
      const rate = Math.max(0.65, Math.min(2.6, (0.85 + rpm * 1.35) * wheelieLift));
      this.engineLoopSource.playbackRate.setTargetAtTime(rate, now, 0.05);
    }

    const cutoff = 175 + rpm * 580 + input.throttle * 210 + (isWheelie ? 120 : 0);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.06);

    const targetGain = 0.044 + input.throttle * 0.042 + (isWheelie ? 0.014 : 0);
    this.engineDriveGain.gain.setTargetAtTime(targetGain, now, 0.06);

    if (this.windGain && this.windFilter) {
      const speedNorm = Math.min(1, input.speedKmh / 85);
      const windTarget = isAirborne
        ? 0.055 + speedNorm * 0.09
        : speedNorm > 0.35
          ? (speedNorm - 0.35) * 0.06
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
      this.playSfx('tire_skid', 0.24, 0.94 + Math.random() * 0.12);
    }
  }

  /**
   * Plays a preloaded studio SFX buffer with rate & gain control and concurrency safety.
   */
  public playSfx(key: SfxKey, volume = 0.55, playbackRate = 1.0): void {
    if (this.muted) return;
    this.ensureContext();
    if (!this.ctx || !this.sfxGain) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.activeSfxCount >= this.maxConcurrentSfx) return;

    const buf = this.sfxBuffers.get(key);
    if (buf) {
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
      return;
    }

    this.playToneFallback(key, volume);
  }

  public playUiClick(): void {
    this.playSfx('ui_click', 0.42, 0.98 + Math.random() * 0.05);
  }

  public playMenuTransition(): void {
    this.playSfx('menu_transition', 0.42, 1.0);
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
    this.playSfx('coin_pickup', 0.48, rate);
  }

  public playWheelieReward(): void {
    this.playSfx('wheelie_reward', 0.62, 1.0);
  }

  public playStuntChime(): void {
    this.playSfx('reward_notify', 0.56, 1.04);
  }

  public playUpgrade(): void {
    this.playSfx('upgrade_purchase', 0.6, 1.0);
  }

  public playRecordAchieved(): void {
    this.playSfx('record_achieved', 0.65, 1.0);
  }

  public playGameOver(): void {
    this.playSfx('game_over', 0.56, 1.0);
  }

  public playCountdown(): void {
    this.playSfx('countdown', 0.45, 1.0);
  }

  public playEngineStart(): void {
    this.playSfx('engine_start', 0.54, 1.0);
  }

  public playLandingThud(intensity: number): void {
    const clamped = Math.max(0.2, Math.min(1, intensity));
    this.playSfx('landing_thud', 0.58 * clamped, 0.92 + (1 - clamped) * 0.16);
  }

  public playCrashImpact(): void {
    this.playSfx('crash_impact', 0.72, 1.0);
  }

  public playFuelRefill(): void {
    this.playSfx('reward_notify', 0.58, 0.94);
  }

  public playLowFuelBeep(): void {
    if (this.muted) return;
    this.ensureContext();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastLowFuelBeepAtSec < 0.95) return;
    this.lastLowFuelBeepAtSec = now;
    this.playSfx('countdown', 0.24, 0.92);
  }

  /**
   * Plays Jamshid's pre-baked, silence-trimmed Persian voice clip instantaneously (<1ms).
   * - Zero runtime TTS network calls, zero delay, zero overlapping speech.
   * - If called on frame 0 while initial RAM decode is still completing, waits at most 350ms
   *   so a voice line NEVER fires late after the moment has passed.
   */
  public playJamshidVoice(line: JamshidDialogueLine): void {
    if (this.muted) return;
    this.ensureContext();
    if (!this.ctx || !this.voiceGain) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    const token = ++this.voicePlaybackToken;
    this.stopActiveVoice();

    // Fast path (99.9% of calls): synchronous instant playback from pre-decoded RAM AudioBuffer
    const cached = this.voiceBuffers.get(line.id);
    if (cached) {
      this.startVoiceBuffer(cached);
      return;
    }

    // First-frame fallback while decodeAudioData finishes from RAM (strict 350ms staleness cap)
    const triggeredAt = performance.now();
    void this.decodeVoiceClip(line.id).then((buf) => {
      if (!buf || this.muted) return;
      if (this.voicePlaybackToken !== token) return;
      if (performance.now() - triggeredAt > 350) return;
      this.startVoiceBuffer(buf);
    });
  }

  private startVoiceBuffer(buffer: AudioBuffer): void {
    if (!this.ctx || !this.voiceGain || this.muted) return;
    this.stopActiveVoice();

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.voiceGain);
    this.activeVoiceSource = src;
    src.onended = () => {
      if (this.activeVoiceSource === src) {
        this.activeVoiceSource = null;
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
  }

  private playToneFallback(key: SfxKey, volume: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = key === 'crash_impact' ? 'sawtooth' : 'triangle';
    const f0 =
      key === 'coin_pickup'
        ? 1174
        : key === 'wheelie_reward'
          ? 880
          : key === 'ui_click'
            ? 620
            : key === 'crash_impact'
              ? 170
              : 520;
    osc.frequency.setValueAtTime(f0, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(volume * 0.25, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public dispose(): void {
    this.stopActiveVoice();
    try {
      this.engineLoopSource?.stop();
      this.engineOsc?.stop();
      this.engineSubOsc?.stop();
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
