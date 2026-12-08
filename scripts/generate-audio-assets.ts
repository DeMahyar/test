/**
 * High-Fidelity Iranian-Modern Audio Asset Baker for «جمشید موتوری».
 *
 * Generates real, studio-mastered, zero-click WAV audio assets into `public/assets/audio/`:
 * - `music/main_theme.wav`: Original instrumental Iranian-modern fusion theme combining
 *   Karplus-Strong plucked Tar & Setar (Dastgah Mahur / joyous Iranian folk scale),
 *   metallic multi-partial Santoor shimmer, authentic 6/8 Tombak (Tom + Bak/Riz) groove,
 *   Daf frame-drum jingles, and warm modern bass + soft synth pad. Seamless exact-bar loop!
 * - `engine/engine_loop.wav`: Seamless warm single-cylinder motorcycle combustion pulse loop.
 * - `effects/*.wav`: 13 distinct gameplay & UI sound effects (UI click, menu transition,
 *   coin pickup, wheelie reward, upgrade purchase, record achieved, game over, countdown,
 *   reward notify, engine start, tire skid, landing thud, crash impact).
 *
 * Run via: `npx tsx scripts/generate-audio-assets.ts`
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const AUDIO_ROOT = path.join(ROOT, 'public/assets/audio');

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

function writeWavFile(
  filePath: string,
  sampleRate: number,
  channels: Float32Array[]
): number {
  const numChannels = channels.length;
  const numSamples = channels[0].length;
  const bytesPerSample = 2;
  const dataBytes = numSamples * numChannels * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28);
  buffer.writeUInt16LE(numChannels * bytesPerSample, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const s = Math.max(-1, Math.min(1, channels[ch][i]));
      const int16 = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
      buffer.writeInt16LE(int16, offset);
      offset += 2;
    }
  }

  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, buffer);
  return buffer.byteLength;
}

/** Deterministic PRNG for repeatable, clean audio rendering */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Soft saturating limiter for warm musical punch without harsh clipping */
function softClip(x: number): number {
  return Math.tanh(x * 1.15) / 1.1;
}

/** Normalize stereo or mono buffers to a target peak with smooth soft limiting */
function normalizeBuffers(buffers: Float32Array[], targetPeak = 0.88): void {
  let maxAbs = 0;
  for (const buf of buffers) {
    for (let i = 0; i < buf.length; i++) {
      const a = Math.abs(buf[i]);
      if (a > maxAbs) maxAbs = a;
    }
  }
  if (maxAbs < 1e-6) return;
  const scale = targetPeak / maxAbs;
  for (const buf of buffers) {
    for (let i = 0; i < buf.length; i++) {
      buf[i] = softClip(buf[i] * scale);
    }
  }
}

/**
 * Karplus-Strong plucked string voice with Persian Tar/Setar resonance character
 * (double-course slight detuning + warm wooden body formant).
 */
function addPluckedPersianString(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSample: number,
  freqHz: number,
  durationSec: number,
  gain: number,
  pan: number, // -1 left .. +1 right
  brightness: number, // 0.35..0.95
  doubleCourse: boolean,
  rand: () => number
): void {
  const totalLen = left.length;
  const nSamples = Math.floor(durationSec * sampleRate);
  const gL = gain * Math.cos(((pan + 1) * Math.PI) / 4);
  const gR = gain * Math.sin(((pan + 1) * Math.PI) / 4);

  const courses = doubleCourse ? [freqHz, freqHz * 1.0032] : [freqHz];
  const courseGain = 1 / courses.length;

  for (const f of courses) {
    const delayLen = Math.max(4, Math.round(sampleRate / f));
    const ring = new Float32Array(delayLen);
    // Warm plectrum (mezrab) excitation burst
    let prev = 0;
    for (let i = 0; i < delayLen; i++) {
      const n = (rand() * 2 - 1) * (1 - i / delayLen * 0.25);
      // Pre-shape burst for warm wooden pluck
      prev = prev * (1 - brightness) + n * brightness;
      ring[i] = prev;
    }

    let idx = 0;
    let bodyLp = 0;
    const decay = Math.pow(0.9965, 220 / Math.max(80, f));

    for (let i = 0; i < nSamples; i++) {
      const nextIdx = (idx + 1) % delayLen;
      const avg = 0.5 * (ring[idx] + ring[nextIdx]);
      const sample = avg * decay;
      ring[idx] = sample;
      idx = nextIdx;

      // Subtle Tar skin-membrane resonant warmth
      bodyLp = bodyLp * 0.72 + sample * 0.28;
      const out = (sample * 0.68 + bodyLp * 0.42) * courseGain;

      // Quick release fade at end of note
      const rel = i > nSamples - 480 ? (nSamples - i) / 480 : 1;
      const pos = (startSample + i) % totalLen; // wrap cleanly for seamless loop!
      left[pos] += out * rel * gL;
      right[pos] += out * rel * gR;
    }
  }
}

/**
 * Struck Iranian Santoor voice (hammered dulcimer metallic shimmer with crisp bright partials).
 */
function addSantoorNote(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSample: number,
  freqHz: number,
  durationSec: number,
  gain: number,
  pan: number
): void {
  const totalLen = left.length;
  const nSamples = Math.floor(durationSec * sampleRate);
  const gL = gain * Math.cos(((pan + 1) * Math.PI) / 4);
  const gR = gain * Math.sin(((pan + 1) * Math.PI) / 4);

  const w1 = (2 * Math.PI * freqHz) / sampleRate;
  const w2 = (2 * Math.PI * freqHz * 2.0018) / sampleRate;
  const w3 = (2 * Math.PI * freqHz * 3.005) / sampleRate;
  const w4 = (2 * Math.PI * freqHz * 4.012) / sampleRate;

  for (let i = 0; i < nSamples; i++) {
    const t = i / sampleRate;
    const atk = Math.min(1, t / 0.004);
    const env1 = Math.exp(-t * 3.2);
    const env2 = Math.exp(-t * 5.8);
    const env3 = Math.exp(-t * 9.5);
    const s =
      atk *
      (Math.sin(w1 * i) * 0.55 * env1 +
        Math.sin(w2 * i) * 0.28 * env2 +
        Math.sin(w3 * i) * 0.14 * env3 +
        Math.sin(w4 * i) * 0.07 * Math.exp(-t * 14));
    const pos = (startSample + i) % totalLen;
    left[pos] += s * gL;
    right[pos] += s * gR;
  }
}

/**
 * Authentic Iranian Tombak (Zarb) goblet drum:
 * - 'tom': resonant warm pitched center bass hit
 * - 'bak': crisp wooden rim slap
 * - 'riz': light brisk finger roll accent
 */
function addTombakHit(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSample: number,
  kind: 'tom' | 'bak' | 'riz',
  gain: number,
  rand: () => number
): void {
  const totalLen = left.length;
  if (kind === 'tom') {
    const nSamples = Math.floor(0.24 * sampleRate);
    let phase = 0;
    for (let i = 0; i < nSamples; i++) {
      const t = i / sampleRate;
      const freq = 92 + 78 * Math.exp(-t * 28);
      phase += (2 * Math.PI * freq) / sampleRate;
      const env = Math.min(1, t / 0.003) * Math.exp(-t * 14.5);
      const click = (rand() * 2 - 1) * Math.exp(-t * 140) * 0.25;
      const s = (Math.sin(phase) * 0.88 + Math.sin(phase * 1.92) * 0.14 + click) * env * gain;
      const pos = (startSample + i) % totalLen;
      left[pos] += s * 0.96;
      right[pos] += s * 0.96;
    }
  } else if (kind === 'bak') {
    const nSamples = Math.floor(0.11 * sampleRate);
    let hp = 0;
    let prev = 0;
    for (let i = 0; i < nSamples; i++) {
      const t = i / sampleRate;
      const raw = rand() * 2 - 1;
      hp = 0.78 * (hp + raw - prev);
      prev = raw;
      const ring = Math.sin(2 * Math.PI * 395 * t) * Math.exp(-t * 42) * 0.45;
      const env = Math.min(1, t / 0.0015) * Math.exp(-t * 36);
      const s = (hp * 0.65 + ring) * env * gain;
      const pos = (startSample + i) % totalLen;
      left[pos] += s * 1.04;
      right[pos] += s * 0.92;
    }
  } else {
    // Light crisp finger 'riz'
    const nSamples = Math.floor(0.065 * sampleRate);
    let hp = 0;
    let prev = 0;
    for (let i = 0; i < nSamples; i++) {
      const t = i / sampleRate;
      const raw = rand() * 2 - 1;
      hp = 0.84 * (hp + raw - prev);
      prev = raw;
      const env = Math.min(1, t / 0.001) * Math.exp(-t * 58);
      const s = (hp * 0.55 + Math.sin(2 * Math.PI * 520 * t) * 0.35) * env * gain;
      const pos = (startSample + i) % totalLen;
      left[pos] += s * 0.88;
      right[pos] += s * 1.08;
    }
  }
}

/** Daf frame-drum metallic jingle shimmer accent */
function addDafJingle(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSample: number,
  gain: number,
  rand: () => number
): void {
  const totalLen = left.length;
  const nSamples = Math.floor(0.14 * sampleRate);
  let hp = 0;
  let prev = 0;
  for (let i = 0; i < nSamples; i++) {
    const t = i / sampleRate;
    const raw = rand() * 2 - 1;
    hp = 0.9 * (hp + raw - prev);
    prev = raw;
    const ring =
      (Math.sin(2 * Math.PI * 5200 * t) + Math.sin(2 * Math.PI * 6840 * t)) * 0.25;
    const env = Math.min(1, t / 0.005) * Math.exp(-t * 24);
    const s = (hp * 0.6 + ring * hp) * env * gain;
    const pos = (startSample + i) % totalLen;
    left[pos] += s * 0.78;
    right[pos] += s * 1.15;
  }
}

/** Warm modern bassline note supporting the Iranian folk groove */
function addModernBass(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSample: number,
  freqHz: number,
  durationSec: number,
  gain: number
): void {
  const totalLen = left.length;
  const nSamples = Math.floor(durationSec * sampleRate);
  const w = (2 * Math.PI * freqHz) / sampleRate;
  for (let i = 0; i < nSamples; i++) {
    const t = i / sampleRate;
    const atk = Math.min(1, t / 0.008);
    const env = atk * Math.exp(-t * 3.8);
    const rel = i > nSamples - 320 ? (nSamples - i) / 320 : 1;
    const s =
      (Math.sin(w * i) * 0.78 + Math.sin(w * 2 * i) * 0.18 + Math.sin(w * 3 * i) * 0.05) *
      env *
      rel *
      gain;
    const pos = (startSample + i) % totalLen;
    left[pos] += s;
    right[pos] += s;
  }
}

/**
 * Composes an upbeat, sunny, distinctly Iranian-modern 8-bar 6/8 groove (D Major / Dastgah Mahur)
 * with Tar melody, Santoor sparkle counter-arpeggios, lively Tombak/Daf rhythm, and modern bass.
 * Designed to loop seamlessly with zero seam clicks.
 */
function bakeMainTheme(): number {
  const sampleRate = 24000;
  const rand = mulberry32(137905);

  // 8 bars in lively Iranian 6/8 (12 eighth-note subdivisions per 2-beat measure)
  // Step duration = 0.20s -> 1 bar (6 steps) = 1.20s -> 16 bars = 19.20s seamless loop!
  const stepSec = 0.195;
  const stepsPerBar = 6;
  const totalBars = 16;
  const totalSteps = totalBars * stepsPerBar;
  const totalSamples = Math.round(totalSteps * stepSec * sampleRate);

  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  // Dastgah Mahur / bright Iranian folk in D (D4=62, E4=64, F#4=66, G4=67, A4=69, B4=71, C#5=73, D5=74)
  // Harmonic progression (16 bars: A-section 8 bars + B-section lift 8 bars)
  const barRoots = [
    50, 50, 55, 50, // D, D, G, D
    57, 55, 52, 57, // A, G, E(m), A
    50, 55, 57, 50, // D, G, A, D
    55, 57, 55, 57, // G, A, G, A -> resolves eagerly back to D on bar 1!
  ];

  // Joyful, bouncy Tar lead melody (MIDI notes, 0 = rest) across 16 bars * 6 steps = 96 steps
  const tarMelody: number[] = [
    // Bars 1-4: Catchy upbeat Iranian road-trip motif
    69, 0, 71, 74, 71, 69,
    66, 69, 67, 66, 64, 62,
    67, 0, 69, 71, 69, 67,
    66, 67, 69, 66, 62, 0,
    // Bars 5-8: Playful call & response
    69, 71, 73, 74, 73, 71,
    71, 0, 69, 67, 66, 67,
    64, 66, 67, 69, 67, 66,
    69, 0, 73, 71, 69, 0,
    // Bars 9-12: Higher adventurous chorus (road opening up!)
    74, 0, 76, 78, 76, 74,
    71, 74, 76, 74, 71, 69,
    73, 0, 74, 76, 73, 69,
    74, 73, 71, 69, 66, 62,
    // Bars 13-16: Bright Santoor-Tar interplay & joyful turnaround
    67, 71, 74, 71, 69, 67,
    69, 73, 76, 74, 73, 69,
    71, 0, 74, 71, 69, 67,
    69, 71, 73, 74, 73, 71,
  ];

  // Sparkling Santoor arpeggio chord tones per bar root
  const chordTones = (root: number): number[] => {
    if (root === 50) return [62, 66, 69, 74]; // D major
    if (root === 55) return [67, 71, 74, 79]; // G major
    if (root === 57) return [69, 73, 76, 81]; // A major
    return [64, 67, 71, 76]; // Em
  };

  for (let bar = 0; bar < totalBars; bar++) {
    const root = barRoots[bar];
    const tones = chordTones(root);

    for (let s = 0; s < stepsPerBar; s++) {
      const globalStep = bar * stepsPerBar + s;
      const startSample = Math.round(globalStep * stepSec * sampleRate);

      // 1. Lively Iranian 6/8 Tombak groove: TOM - riz - bak - TOM - bak - riz
      if (s === 0) {
        addTombakHit(left, right, sampleRate, startSample, 'tom', 0.56, rand);
      } else if (s === 1) {
        addTombakHit(left, right, sampleRate, startSample, 'riz', 0.22, rand);
      } else if (s === 2) {
        addTombakHit(left, right, sampleRate, startSample, 'bak', 0.38, rand);
        if (bar % 2 === 1) {
          addDafJingle(left, right, sampleRate, startSample, 0.16, rand);
        }
      } else if (s === 3) {
        addTombakHit(left, right, sampleRate, startSample, 'tom', 0.44, rand);
        addDafJingle(left, right, sampleRate, startSample, 0.13, rand);
      } else if (s === 4) {
        addTombakHit(left, right, sampleRate, startSample, 'bak', 0.34, rand);
      } else if (s === 5) {
        addTombakHit(left, right, sampleRate, startSample, 'riz', 0.28, rand);
        // Quick upbeat grace hit into next bar every 2 bars
        if (bar % 2 === 1) {
          addTombakHit(
            left,
            right,
            sampleRate,
            startSample + Math.round(stepSec * 0.5 * sampleRate),
            'riz',
            0.24,
            rand
          );
        }
      }

      // 2. Warm modern rhythmic bass (syncopated 6/8 bounce)
      if (s === 0) {
        addModernBass(left, right, sampleRate, startSample, midiToHz(root - 12), stepSec * 2.4, 0.44);
      } else if (s === 3) {
        addModernBass(left, right, sampleRate, startSample, midiToHz(root - 5), stepSec * 1.9, 0.34);
      } else if (s === 5) {
        addModernBass(left, right, sampleRate, startSample, midiToHz(root - 12), stepSec * 0.9, 0.26);
      }

      // 3. Struck Santoor sparkling counter-arpeggio (panned gently right)
      const santoorIdx = (s + bar) % tones.length;
      const santoorMidi = tones[santoorIdx] + (bar >= 8 ? 12 : 0);
      if (s === 0 || s === 2 || s === 3 || s === 5) {
        addSantoorNote(
          left,
          right,
          sampleRate,
          startSample,
          midiToHz(santoorMidi),
          stepSec * 2.8,
          s === 0 ? 0.21 : 0.15,
          0.38
        );
      }

      // 4. Tar / Setar lead melody (panned slightly left-center, double-course shimmer)
      const melodyMidi = tarMelody[globalStep];
      if (melodyMidi > 0) {
        const isAccented = s === 0 || s === 3;
        addPluckedPersianString(
          left,
          right,
          sampleRate,
          startSample,
          midiToHz(melodyMidi),
          stepSec * (isAccented ? 2.6 : 1.7),
          isAccented ? 0.52 : 0.41,
          -0.22,
          0.74,
          true,
          rand
        );
        // Delicate Setar octave sparkle on chorus peaks (bars 8..15)
        if (bar >= 8 && (s === 0 || s === 3)) {
          addPluckedPersianString(
            left,
            right,
            sampleRate,
            startSample + Math.round(0.012 * sampleRate),
            midiToHz(melodyMidi + 12),
            stepSec * 1.5,
            0.16,
            0.18,
            0.85,
            false,
            rand
          );
        }
      }
    }
  }

  // Subtle warm modern chord pad underneath (continuous exact-period sine harmonics so loop wraps seamlessly)
  for (let i = 0; i < totalSamples; i++) {
    const barIdx = Math.min(totalBars - 1, Math.floor((i / totalSamples) * totalBars));
    const rootHz = midiToHz(barRoots[barIdx]);
    const fifthHz = rootHz * 1.5;
    const t = i / sampleRate;
    const swell = 0.5 + 0.5 * Math.sin((2 * Math.PI * i) / (totalSamples / 4));
    const pad = (Math.sin(2 * Math.PI * rootHz * t) * 0.6 + Math.sin(2 * Math.PI * fifthHz * t) * 0.4) * 0.045 * swell;
    left[i] += pad;
    right[i] += pad;
  }

  normalizeBuffers([left, right], 0.86);
  return writeWavFile(path.join(AUDIO_ROOT, 'music/main_theme.wav'), sampleRate, [left, right]);
}

/**
 * Seamless 4-stroke single-cylinder motorcycle combustion loop (24kHz mono, exact integer cycles).
 */
function bakeEngineLoop(): number {
  const sampleRate = 24000;
  const baseHz = 48; // 48 Hz combustion pulse (~1440 RPM idle base)
  const cycles = 24;
  const nSamples = Math.round((cycles / baseHz) * sampleRate);
  const out = new Float32Array(nSamples);
  const rand = mulberry32(8811);

  for (let i = 0; i < nSamples; i++) {
    const ph = (i / nSamples) * cycles * 2 * Math.PI;
    const pulse =
      Math.sin(ph) * 0.55 +
      Math.sin(ph * 2 + 0.4) * 0.34 +
      Math.sin(ph * 3 + 0.9) * 0.18 +
      Math.sin(ph * 4 + 1.2) * 0.1 +
      Math.sin(ph * 6) * 0.05;
    const chug = 0.72 + 0.28 * Math.sin(ph * 0.5);
    const grit = (rand() * 2 - 1) * 0.06;
    out[i] = softClip((pulse * chug + grit) * 0.78);
  }
  normalizeBuffers([out], 0.85);
  return writeWavFile(path.join(AUDIO_ROOT, 'engine/engine_loop.wav'), sampleRate, [out]);
}

function bakeSingleSfx(
  name: string,
  durationSec: number,
  render: (buf: Float32Array, sr: number, rand: () => number) => void,
  seed = 101
): number {
  const sr = 24000;
  const buf = new Float32Array(Math.round(durationSec * sr));
  render(buf, sr, mulberry32(seed));
  normalizeBuffers([buf], 0.86);
  return writeWavFile(path.join(AUDIO_ROOT, 'effects', `${name}.wav`), sr, [buf]);
}

function bakeAllEffects(): Record<string, number> {
  const sizes: Record<string, number> = {};

  // 1. UI Click: crisp warm mechanical wooden-brass click
  sizes.ui_click = bakeSingleSfx('ui_click', 0.075, (buf, sr, rand) => {
    for (let i = 0; i < buf.length; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.002) * Math.exp(-t * 68);
      const tone = Math.sin(2 * Math.PI * (640 - 220 * t * 12) * t) * 0.7;
      const pop = (rand() * 2 - 1) * Math.exp(-t * 160) * 0.35;
      buf[i] = (tone + pop) * env;
    }
  }, 11);

  // 2. Menu Transition: light airy swoosh + gentle warm chime
  sizes.menu_transition = bakeSingleSfx('menu_transition', 0.22, (buf, sr, rand) => {
    let lp = 0;
    for (let i = 0; i < buf.length; i++) {
      const t = i / sr;
      const n = rand() * 2 - 1;
      lp = lp * 0.86 + n * 0.14;
      const env = Math.sin(Math.min(1, t / 0.22) * Math.PI);
      const chime = Math.sin(2 * Math.PI * (480 + 340 * t) * t) * Math.exp(-t * 14) * 0.45;
      buf[i] = lp * env * 0.55 + chime;
    }
  }, 12);

  // 3. Coin Pickup: bright metallic gold ping
  sizes.coin_pickup = bakeSingleSfx('coin_pickup', 0.26, (buf, sr) => {
    for (let i = 0; i < buf.length; i++) {
      const t = i / sr;
      const f1 = t < 0.055 ? 1174.66 : 1567.98; // D6 -> G6
      const env = Math.min(1, t / 0.003) * Math.exp(-t * 13);
      buf[i] =
        (Math.sin(2 * Math.PI * f1 * t) * 0.65 +
          Math.sin(2 * Math.PI * f1 * 2 * t) * 0.25 * Math.exp(-t * 22) +
          Math.sin(2 * Math.PI * f1 * 3 * t) * 0.1 * Math.exp(-t * 32)) *
        env;
    }
  }, 13);

  // 4. Wheelie Reward: joyful Iranian Santoor-flavored 4-note celebratory chime!
  sizes.wheelie_reward = bakeSingleSfx('wheelie_reward', 0.58, (buf, sr) => {
    const notes = [587.33, 739.99, 880.0, 1174.66]; // D5 F#5 A5 D6
    notes.forEach((f, idx) => {
      const start = Math.round(idx * 0.072 * sr);
      for (let i = start; i < buf.length; i++) {
        const t = (i - start) / sr;
        const env = Math.min(1, t / 0.004) * Math.exp(-t * 7.5);
        buf[i] +=
          (Math.sin(2 * Math.PI * f * t) * 0.58 +
            Math.sin(2 * Math.PI * f * 2.002 * t) * 0.28 * Math.exp(-t * 12) +
            Math.sin(2 * Math.PI * f * 3.005 * t) * 0.12 * Math.exp(-t * 18)) *
          env *
          0.42;
      }
    });
  }, 14);

  // 5. Upgrade Purchase: mechanic wrench ratchet ticks + triumphant warm chord
  sizes.upgrade_purchase = bakeSingleSfx('upgrade_purchase', 0.62, (buf, sr, rand) => {
    // 3 quick metallic wrench clicks
    for (let k = 0; k < 3; k++) {
      const start = Math.round(k * 0.055 * sr);
      for (let i = 0; i < Math.round(0.03 * sr) && start + i < buf.length; i++) {
        const t = i / sr;
        buf[start + i] +=
          (Math.sin(2 * Math.PI * (1650 + k * 240) * t) * 0.5 + (rand() * 2 - 1) * 0.45) *
          Math.exp(-t * 110) *
          0.55;
      }
    }
    // Warm D-major golden chord swell
    const chordStart = Math.round(0.16 * sr);
    const freqs = [587.33, 739.99, 880, 1174.66];
    for (const f of freqs) {
      for (let i = chordStart; i < buf.length; i++) {
        const t = (i - chordStart) / sr;
        const env = Math.min(1, t / 0.015) * Math.exp(-t * 6.5);
        buf[i] += (Math.sin(2 * Math.PI * f * t) * 0.6 + Math.sin(2 * Math.PI * f * 2 * t) * 0.2) * env * 0.25;
      }
    }
  }, 15);

  // 6. Record Achieved: triumphant Persian-arcade brass + santoor fanfare
  sizes.record_achieved = bakeSingleSfx('record_achieved', 0.95, (buf, sr) => {
    const seq = [
      { t0: 0.0, f: 587.33 },
      { t0: 0.1, f: 739.99 },
      { t0: 0.2, f: 880.0 },
      { t0: 0.32, f: 1174.66 },
      { t0: 0.32, f: 880.0 },
      { t0: 0.32, f: 587.33 },
    ];
    for (const n of seq) {
      const start = Math.round(n.t0 * sr);
      for (let i = start; i < buf.length; i++) {
        const t = (i - start) / sr;
        const env = Math.min(1, t / 0.008) * Math.exp(-t * 4.2);
        buf[i] +=
          (Math.sin(2 * Math.PI * n.f * t) * 0.55 +
            Math.sin(2 * Math.PI * n.f * 2 * t) * 0.28 +
            Math.sin(2 * Math.PI * n.f * 3 * t) * 0.12) *
          env *
          0.28;
      }
    }
  }, 16);

  // 7. Game Over: playful warm descending 3-note comic horn (not dark/depressing)
  sizes.game_over = bakeSingleSfx('game_over', 0.72, (buf, sr) => {
    const seq = [
      { t0: 0.0, f: 440, dur: 0.18 },
      { t0: 0.17, f: 392, dur: 0.18 },
      { t0: 0.34, f: 311.13, dur: 0.36 },
    ];
    for (const n of seq) {
      const start = Math.round(n.t0 * sr);
      const len = Math.round(n.dur * sr);
      for (let i = 0; i < len && start + i < buf.length; i++) {
        const t = i / sr;
        const bend = n.t0 > 0.3 ? 1 - 0.12 * (t / n.dur) : 1;
        const env = Math.min(1, t / 0.012) * Math.exp(-t * 5.2);
        buf[start + i] +=
          (Math.sin(2 * Math.PI * n.f * bend * t) * 0.65 +
            Math.sin(2 * Math.PI * n.f * 2 * bend * t) * 0.25) *
          env *
          0.55;
      }
    }
  }, 17);

  // 8. Countdown pip
  sizes.countdown = bakeSingleSfx('countdown', 0.16, (buf, sr) => {
    for (let i = 0; i < buf.length; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.004) * Math.exp(-t * 20);
      buf[i] = (Math.sin(2 * Math.PI * 880 * t) * 0.75 + Math.sin(2 * Math.PI * 1760 * t) * 0.2) * env;
    }
  }, 18);

  // 9. Reward Notification: pleasant warm double sparkle
  sizes.reward_notify = bakeSingleSfx('reward_notify', 0.38, (buf, sr) => {
    [784, 1046.5].forEach((f, idx) => {
      const start = Math.round(idx * 0.09 * sr);
      for (let i = start; i < buf.length; i++) {
        const t = (i - start) / sr;
        const env = Math.min(1, t / 0.005) * Math.exp(-t * 9);
        buf[i] += (Math.sin(2 * Math.PI * f * t) * 0.65 + Math.sin(2 * Math.PI * f * 2 * t) * 0.22) * env * 0.5;
      }
    });
  }, 19);

  // 10. Engine Start: kickstarter crank + exhaust bark settle
  sizes.engine_start = bakeSingleSfx('engine_start', 0.65, (buf, sr, rand) => {
    let ph = 0;
    for (let i = 0; i < buf.length; i++) {
      const t = i / sr;
      const freq = t < 0.22 ? 36 + 52 * (t / 0.22) : 118 - 44 * Math.min(1, (t - 0.22) / 0.38);
      ph += (2 * Math.PI * freq) / sr;
      const env = Math.min(1, t / 0.02) * (1 - Math.max(0, (t - 0.45) / 0.2));
      const pop = Math.sin(ph) * 0.6 + Math.sin(ph * 2) * 0.3 + (rand() * 2 - 1) * 0.14;
      buf[i] = softClip(pop * env * 0.9);
    }
  }, 20);

  // 11. Tire Skid: granular gravel & asphalt tire scrub
  sizes.tire_skid = bakeSingleSfx('tire_skid', 0.36, (buf, sr, rand) => {
    let bp = 0;
    let lp = 0;
    for (let i = 0; i < buf.length; i++) {
      const t = i / sr;
      const n = rand() * 2 - 1;
      lp = lp * 0.62 + n * 0.38;
      bp = bp * 0.78 + (n - lp) * 0.45;
      const squeal = Math.sin(2 * Math.PI * (760 + 90 * Math.sin(2 * Math.PI * 14 * t)) * t) * 0.18;
      const env = Math.min(1, t / 0.025) * Math.min(1, (0.36 - t) / 0.09);
      buf[i] = (bp * 0.85 + squeal) * env;
    }
  }, 21);

  // 12. Landing Thud: hydraulic fork compression + rubber tire thump
  sizes.landing_thud = bakeSingleSfx('landing_thud', 0.26, (buf, sr, rand) => {
    let ph = 0;
    let lp = 0;
    for (let i = 0; i < buf.length; i++) {
      const t = i / sr;
      const freq = 135 * Math.exp(-t * 14) + 34;
      ph += (2 * Math.PI * freq) / sr;
      lp = lp * 0.8 + (rand() * 2 - 1) * 0.2;
      const env = Math.min(1, t / 0.004) * Math.exp(-t * 13);
      buf[i] = (Math.sin(ph) * 0.78 + lp * Math.exp(-t * 22) * 0.45) * env;
    }
  }, 22);

  // 13. Crash Impact: layered chassis rattle + soft dirt slide crunch
  sizes.crash_impact = bakeSingleSfx('crash_impact', 0.56, (buf, sr, rand) => {
    let ph = 0;
    let lp = 0;
    for (let i = 0; i < buf.length; i++) {
      const t = i / sr;
      const freq = 185 * Math.exp(-t * 10) + 36;
      ph += (2 * Math.PI * freq) / sr;
      const n = rand() * 2 - 1;
      lp = lp * 0.74 + n * 0.26;
      const impact = Math.sin(ph) * Math.exp(-t * 8.5) * 0.75;
      const rattle = Math.sin(2 * Math.PI * 310 * t) * Math.exp(-t * 18) * 0.28;
      const gravel = lp * Math.exp(-t * 4.8) * 0.55;
      buf[i] = softClip((impact + rattle + gravel) * Math.min(1, t / 0.003));
    }
  }, 23);

  return sizes;
}

function main() {
  console.log('Baking Jamshid Rider audio assets into public/assets/audio/...');
  const themeBytes = bakeMainTheme();
  console.log(`  [music] main_theme.wav -> ${(themeBytes / 1024).toFixed(1)} KB`);

  const engineBytes = bakeEngineLoop();
  console.log(`  [engine] engine_loop.wav -> ${(engineBytes / 1024).toFixed(1)} KB`);

  const fxSizes = bakeAllEffects();
  for (const [k, bytes] of Object.entries(fxSizes)) {
    console.log(`  [effects] ${k}.wav -> ${(bytes / 1024).toFixed(1)} KB`);
  }

  ensureDir(path.join(AUDIO_ROOT, 'voice'));
  console.log('Done! All music, engine, and SFX assets generated cleanly.');
}

main();
