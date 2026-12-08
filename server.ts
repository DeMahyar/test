/**
 * Express + Vite server for «جمشید موتوری».
 *
 * Keeps server-side Gemini 3.8 TTS caching endpoint (`/api/voice/tts`) available
 * for offline/dev voice regeneration without ever exposing GEMINI_API_KEY to the browser.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { ALL_JAMSHID_DIALOGUE_LINES } from './src/i18n/strings';

const PORT = Number(process.env.PORT || 3000);
const VOICE_DIR = path.resolve(process.cwd(), 'public/assets/audio/voice');
const DIALOGUE_BY_ID = new Map(ALL_JAMSHID_DIALOGUE_LINES.map((l) => [l.id, l]));

fs.mkdirSync(VOICE_DIR, { recursive: true });

const apiKey = process.env.GEMINI_API_KEY;
const ttsAi = apiKey
  ? new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

function listCachedVoiceIds(): string[] {
  try {
    return fs
      .readdirSync(VOICE_DIR)
      .filter((f) => f.endsWith('.wav'))
      .map((f) => f.replace(/\.wav$/, ''));
  } catch {
    return [];
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/voice/status', (_req, res) => {
    res.json({
      ttsAvailable: Boolean(ttsAi),
      cachedClips: listCachedVoiceIds(),
    });
  });

  app.post('/api/voice/tts', async (req, res) => {
    const clipId = typeof req.body?.clipId === 'string' ? req.body.clipId : '';
    const line = DIALOGUE_BY_ID.get(clipId);
    if (!line) {
      res.status(400).json({ error: 'Unknown Jamshid dialogue clipId.' });
      return;
    }

    const diskPath = path.join(VOICE_DIR, `${line.id}.wav`);
    if (fs.existsSync(diskPath)) {
      res.setHeader('Content-Type', 'audio/wav');
      res.sendFile(diskPath);
      return;
    }

    if (!ttsAi) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    try {
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: line.text,
                speechMetadata: {
                  style: `${line.voiceStyle}. Speak natural colloquial Iranian Persian (Tehrani accent), lively and concise.`,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Fenrir' },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'Gemini TTS returned no audio data.' });
        return;
      }

      const wavBuf = Buffer.from(base64Audio, 'base64');
      fs.writeFileSync(diskPath, wavBuf);
      res.setHeader('Content-Type', 'audio/wav');
      res.send(wavBuf);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'TTS generation failed';
      res.status(500).json({ error: message });
    }
  });

  const server = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Jamshid Rider («جمشید موتوری») server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
