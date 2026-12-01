/**
 * Procedural Web Audio arcade sound engine:
 * - Smooth continuous 4-stroke engine rumble mapped live to RPM & load
 * - Pitch-rising coin combo chime, fuel refill splash, stunt fanfare,
 *   low-fuel warning beep, landing suspension thud, garage upgrade chime, and Driver Down crunch.
 */
export class MotoSoundEngine {
  private ctx: AudioContext | null = null;
  private osc: OscillatorNode | null = null;
  private subOsc: OscillatorNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private masterGain: GainNode | null = null;

  private muted = false;
  private engineRunning = false;
  private coinCombo = 0;
  private lastCoinTime = 0;
  private lastLowFuelBeep = 0;

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.7, this.ctx.currentTime, 0.04);
    }
    if (muted && this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    if (this.muted) return;
    this.ensureInitialized();
    if (this.ctx?.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setEngineActive(active: boolean): void {
    this.engineRunning = active;
    if (!active && this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    }
  }

  private ensureInitialized(): void {
    if (this.ctx || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.7;
    this.masterGain.connect(this.ctx.destination);

    this.osc = this.ctx.createOscillator();
    this.subOsc = this.ctx.createOscillator();
    this.filter = this.ctx.createBiquadFilter();
    this.engineGain = this.ctx.createGain();

    this.osc.type = 'sawtooth';
    this.osc.frequency.value = 54;
    this.subOsc.type = 'triangle';
    this.subOsc.frequency.value = 27;

    this.filter.type = 'lowpass';
    this.filter.frequency.value = 180;
    this.filter.Q.value = 2.1;

    this.engineGain.gain.value = 0;

    this.osc.connect(this.filter);
    this.subOsc.connect(this.filter);
    this.filter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.osc.start();
    this.subOsc.start();
  }

  public updateEngine(rpmRatio: number, throttle: number, fuelEmpty: boolean, crashed: boolean): void {
    if (this.muted || !this.engineRunning || !this.ctx || !this.osc || !this.subOsc || !this.filter || !this.engineGain) {
      return;
    }

    const now = this.ctx.currentTime;
    if (crashed || fuelEmpty) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.12);
      return;
    }

    const clampedRpm = Math.max(0, Math.min(1, rpmRatio));
    const baseFreq = 48 + clampedRpm * 124;
    this.osc.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.subOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.05);
    this.filter.frequency.setTargetAtTime(165 + clampedRpm * 520 + throttle * 160, now, 0.07);
    this.engineGain.gain.setTargetAtTime(0.042 + throttle * 0.04, now, 0.07);
  }

  public playCoin(): void {
    if (this.muted) return;
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    if (now - this.lastCoinTime < 0.75) {
      this.coinCombo = Math.min(10, this.coinCombo + 1);
    } else {
      this.coinCombo = 0;
    }
    this.lastCoinTime = now;

    const pitchScale = Math.pow(1.06, this.coinCombo);
    this.playTone(980 * pitchScale, 1480 * pitchScale, 0.09, 'sine', 0.14);
  }

  public playFuelRefill(): void {
    if (this.muted) return;
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [440, 554, 659, 880];
    notes.forEach((freq, i) => {
      this.playToneAt(now + i * 0.055, freq, freq * 1.05, 0.08, 'triangle', 0.16);
    });
  }

  public playStuntChime(): void {
    if (this.muted) return;
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this.playToneAt(now + i * 0.06, freq, freq, 0.14, 'triangle', 0.15);
    });
  }

  public playLowFuelBeep(): void {
    if (this.muted) return;
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastLowFuelBeep < 0.95) return;
    this.lastLowFuelBeep = now;
    this.playToneAt(now, 820, 820, 0.09, 'square', 0.07);
  }

  public playLandingThud(intensity: number): void {
    if (this.muted) return;
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain) return;
    const clamped = Math.max(0.15, Math.min(1, intensity));
    this.playTone(115, 42, 0.14, 'triangle', 0.18 * clamped);
  }

  public playDriverDown(): void {
    if (this.muted) return;
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // Dramatic crunch + descending neck-snap thud
    this.playToneAt(now, 190, 48, 0.24, 'sawtooth', 0.22);
    this.playToneAt(now + 0.05, 140, 36, 0.32, 'triangle', 0.24);
  }

  public playUpgrade(): void {
    if (this.muted) return;
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.playToneAt(now, 587, 784, 0.09, 'triangle', 0.16);
    this.playToneAt(now + 0.08, 784, 1174, 0.14, 'triangle', 0.16);
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number
  ): void {
    if (!this.ctx) return;
    this.playToneAt(this.ctx.currentTime, startFreq, endFreq, duration, type, volume);
  }

  private playToneAt(
    startTime: number,
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  public dispose(): void {
    try {
      this.osc?.stop();
      this.subOsc?.stop();
    } catch {
      // Ignore already stopped
    }
    if (this.ctx) {
      void this.ctx.close();
    }
    this.ctx = null;
    this.osc = null;
    this.subOsc = null;
    this.filter = null;
    this.engineGain = null;
    this.masterGain = null;
  }
}
