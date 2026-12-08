/**
 * Offline Persian Voice Asset Generator for «جمشید موتوری» using Gemini 3.8 TTS.
 *
 * Uses `ttsAi` with `apiVersion: "v1beta"` and a single consistent charismatic male
 * Iranian voice persona (`Fenrir`) across all dialogue clips, trims leading/trailing
 * silence, normalizes RMS loudness, and saves each clip into:
 *   `public/assets/audio/voice/<id>.wav`
 *
 * Usage (requires GEMINI_API_KEY in environment):
 *   npx tsx scripts/generate-jamshid-voices.ts
 */

import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { ALL_JAMSHID_DIALOGUE_LINES } from '../src/i18n/strings';

const VOICE_DIR = path.join(process.cwd(), 'public/assets/audio/voice');
const VOICE_NAME = 'Fenrir'; // Consistent warm energetic male voice across all Jamshid lines

/** Trims leading/trailing silence and normalizes 16-bit mono PCM WAV loudness */
function cleanAndNormalizeWav(wavBuf: Buffer): Buffer {
  if (wavBuf.byteLength <= 44 || wavBuf.toString('ascii', 0, 4) !== 'RIFF') {
    return wavBuf;
  }
  const header = wavBuf.subarray(0, 44);
  const pcmBytes = wavBuf.subarray(44);
  const sampleCount = Math.floor(pcmBytes.byteLength / 2);
  const samples = new Int16Array(sampleCount);
  let peak = 1;
  for (let i = 0; i < sampleCount; i++) {
    const v = pcmBytes.readInt16LE(i * 2);
    samples[i] = v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }

  const threshold = Math.max(260, Math.round(peak * 0.025));
  let start = 0;
  while (start < sampleCount && Math.abs(samples[start]) < threshold) start++;
  let end = sampleCount - 1;
  while (end > start && Math.abs(samples[end]) < threshold) end--;

  // Keep tiny 25ms padding (~600 samples at 24kHz) so consonants never clip
  start = Math.max(0, start - 600);
  end = Math.min(sampleCount - 1, end + 600);
  const trimmedLen = Math.max(1, end - start + 1);

  const scale = Math.min(2.4, (32767 * 0.88) / peak);
  const out = Buffer.alloc(44 + trimmedLen * 2);
  header.copy(out, 0, 0, 44);
  out.writeUInt32LE(36 + trimmedLen * 2, 4);
  out.writeUInt32LE(trimmedLen * 2, 40);

  for (let i = 0; i < trimmedLen; i++) {
    const s = Math.max(-32768, Math.min(32767, Math.round(samples[start + i] * scale)));
    out.writeInt16LE(s, 44 + i * 2);
  }
  return out;
}

async function main(): Promise<void> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error('GEMINI_API_KEY is not set. Attach a Gemini API key and re-run to synthesize Jamshid Persian voice clips.');
    process.exit(1);
  }

  fs.mkdirSync(VOICE_DIR, { recursive: true });

  const ttsAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  let ok = 0;
  for (const line of ALL_JAMSHID_DIALOGUE_LINES) {
    const outPath = path.join(VOICE_DIR, `${line.id}.wav`);
    console.log(`Generating ${line.id}: "${line.text}"`);
    const response = await ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: line.text,
              speechMetadata: {
                style: `${line.voiceStyle}. Speak natural colloquial Iranian Persian (Tehrani accent), short and expressive.`,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: VOICE_NAME },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new Error(`No audio returned for ${line.id}`);
    }
    const rawWav = Buffer.from(base64Audio, 'base64');
    const cleaned = cleanAndNormalizeWav(rawWav);
    fs.writeFileSync(outPath, cleaned);
    ok++;
    console.log(`  saved ${outPath} (${(cleaned.byteLength / 1024).toFixed(1)} KB)`);
  }

  console.log(`Completed ${ok}/${ALL_JAMSHID_DIALOGUE_LINES.length} Jamshid Persian voice clips.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
