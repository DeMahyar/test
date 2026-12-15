import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const rootDir = process.cwd();
const androidResDir = path.join(rootDir, 'android/app/src/main/res');
const myketAssetsDir = path.join(rootDir, 'myket-assets');
const logoSourcePath = path.join(rootDir, 'src/assets/images/jamshid_logo.jpg');
const webFaviconPath = path.join(rootDir, 'public/favicon.png');

if (!fs.existsSync(logoSourcePath)) {
  console.error('Missing logo asset:', logoSourcePath);
  process.exit(1);
}

const ADAPTIVE_MASTER = 1024;
const LEGACY_MASTER = 1024;
const CREAM_BG_HEX = '#F7F3E7';

// Warm cream backdrop matching the outer field of the Jamshid Motori badge logo
const backgroundSvg = `
<svg width="${ADAPTIVE_MASTER}" height="${ADAPTIVE_MASTER}" viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <radialGradient id="creamBg" cx="50%" cy="48%" r="58%">
      <stop offset="0%" stop-color="#FCF9F2"/>
      <stop offset="68%" stop-color="${CREAM_BG_HEX}"/>
      <stop offset="100%" stop-color="#EFE7D6"/>
    </radialGradient>
  </defs>
  <rect width="1024" height="1024" fill="url(#creamBg)"/>
</svg>
`;

/**
 * Extracts the emblem from the cream outer frame via border-seeded flood fill so
 * interior whites (clouds, sneakers, eyes) remain 100% opaque while edges blend cleanly.
 */
async function extractTrimmedLogoForeground() {
  const { data, info } = await sharp(logoSourcePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const rgba = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);

  const isOuterCream = (idx) => {
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const a = rgba[idx + 3];
    if (a < 180) return false;
    return r >= 224 && g >= 216 && b >= 202 && Math.max(r, g, b) - Math.min(r, g, b) <= 28;
  };

  const removed = new Uint8Array(w * h);
  const queue = [];
  const trySeed = (x, y) => {
    const pi = y * w + x;
    if (!removed[pi] && isOuterCream(pi * 4)) {
      removed[pi] = 1;
      queue.push(pi);
    }
  };

  for (let x = 0; x < w; x++) {
    trySeed(x, 0);
    trySeed(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const cx = cur % w;
    const cy = (cur / w) | 0;
    rgba[cur * 4 + 3] = 0;

    if (cx + 1 < w) trySeed(cx + 1, cy);
    if (cx - 1 >= 0) trySeed(cx - 1, cy);
    if (cy + 1 < h) trySeed(cx, cy + 1);
    if (cy - 1 >= 0) trySeed(cx, cy - 1);
  }

  // Soft 1px edge feathering on perimeter adjacent to cleared cream pixels
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const pi = y * w + x;
      if (removed[pi]) continue;
      const idx = pi * 4;
      const a = rgba[idx + 3];
      if (a === 0) continue;
      const touchesRemoved =
        removed[pi - 1] || removed[pi + 1] || removed[pi - w] || removed[pi + w];
      if (touchesRemoved) {
        const minC = Math.min(rgba[idx], rgba[idx + 1], rgba[idx + 2]);
        const maxC = Math.max(rgba[idx], rgba[idx + 1], rgba[idx + 2]);
        if (minC > 195 && maxC - minC < 32) {
          rgba[idx + 3] = Math.round(a * 0.3);
        }
      }
    }
  }

  const cleanBuffer = await sharp(
    Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength),
    { raw: { width: w, height: h, channels: 4 } }
  )
    .png()
    .toBuffer();

  return sharp(cleanBuffer).trim().png().toBuffer();
}

async function compositeCenteredEmblem(trimmedEmblemBuffer, canvasPx, fillRatio) {
  const targetBox = Math.round(canvasPx * fillRatio);
  const resized = await sharp(trimmedEmblemBuffer)
    .resize(targetBox, targetBox, { fit: 'inside', kernel: 'lanczos3' })
    .png()
    .toBuffer();

  const meta = await sharp(resized).metadata();
  const rw = meta.width ?? targetBox;
  const rh = meta.height ?? targetBox;
  const left = Math.round((canvasPx - rw) / 2);
  const top = Math.round((canvasPx - rh) / 2);

  return sharp({
    create: {
      width: canvasPx,
      height: canvasPx,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: resized, top, left }])
    .png()
    .toBuffer();
}

async function generateIcons() {
  const trimmedEmblem = await extractTrimmedLogoForeground();
  const bgBuffer = await sharp(Buffer.from(backgroundSvg)).png().toBuffer();

  // Adaptive icon safe zone is ~66.67% (72/108dp); 62% preserves full circle + Persian title cleanly
  const fgAdaptiveMaster = await compositeCenteredEmblem(trimmedEmblem, ADAPTIVE_MASTER, 0.62);

  // Full legacy square icon fills 90% cleanly on the warm cream backdrop
  const fgLegacySquare = await compositeCenteredEmblem(trimmedEmblem, LEGACY_MASTER, 0.90);
  const legacySquareMaster = await sharp(bgBuffer)
    .composite([{ input: fgLegacySquare, top: 0, left: 0 }])
    .png()
    .toBuffer();

  // Round legacy icon uses 84% emblem so text corners sit neatly inside circular mask
  const fgRoundSquare = await compositeCenteredEmblem(trimmedEmblem, LEGACY_MASTER, 0.84);
  const roundComposed = await sharp(bgBuffer)
    .composite([{ input: fgRoundSquare, top: 0, left: 0 }])
    .png()
    .toBuffer();

  const circleMaskSvg = `
    <svg width="${LEGACY_MASTER}" height="${LEGACY_MASTER}" xmlns="http://www.w3.org/2000/svg">
      <circle cx="${LEGACY_MASTER / 2}" cy="${LEGACY_MASTER / 2}" r="${LEGACY_MASTER / 2}" fill="#ffffff"/>
    </svg>
  `;
  const legacyRoundMaster = await sharp(roundComposed)
    .composite([{ input: Buffer.from(circleMaskSvg), blend: 'dest-in' }])
    .png()
    .toBuffer();

  // Export exact 512x512 Myket store icon & crisp web favicon
  fs.mkdirSync(myketAssetsDir, { recursive: true });
  await sharp(legacySquareMaster)
    .resize(512, 512, { kernel: 'lanczos3' })
    .png({ compressionLevel: 9 })
    .toFile(path.join(myketAssetsDir, 'myket-icon-512.png'));
  console.log('Generated myket-assets/myket-icon-512.png from jamshid_logo.jpg');

  fs.mkdirSync(path.dirname(webFaviconPath), { recursive: true });
  await sharp(legacyRoundMaster)
    .resize(192, 192, { kernel: 'lanczos3' })
    .png({ compressionLevel: 9 })
    .toFile(webFaviconPath);
  console.log('Generated public/favicon.png');

  if (!fs.existsSync(androidResDir)) {
    console.log('android/ res directory not present yet; skipped Android res icon generation.');
    return;
  }

  const densities = [
    { name: 'mdpi', legacy: 48, adaptive: 108 },
    { name: 'hdpi', legacy: 72, adaptive: 162 },
    { name: 'xhdpi', legacy: 96, adaptive: 216 },
    { name: 'xxhdpi', legacy: 144, adaptive: 324 },
    { name: 'xxxhdpi', legacy: 192, adaptive: 432 },
  ];

  for (const d of densities) {
    const dir = path.join(androidResDir, `mipmap-${d.name}`);
    fs.mkdirSync(dir, { recursive: true });
    await sharp(legacySquareMaster)
      .resize(d.legacy, d.legacy, { kernel: 'lanczos3' })
      .png({ compressionLevel: 9 })
      .toFile(path.join(dir, 'ic_launcher.png'));
    await sharp(legacyRoundMaster)
      .resize(d.legacy, d.legacy, { kernel: 'lanczos3' })
      .png({ compressionLevel: 9 })
      .toFile(path.join(dir, 'ic_launcher_round.png'));
    await sharp(fgAdaptiveMaster)
      .resize(d.adaptive, d.adaptive, { kernel: 'lanczos3' })
      .png({ compressionLevel: 9 })
      .toFile(path.join(dir, 'ic_launcher_foreground.png'));
    await sharp(bgBuffer)
      .resize(d.adaptive, d.adaptive, { kernel: 'lanczos3' })
      .png({ compressionLevel: 9 })
      .toFile(path.join(dir, 'ic_launcher_background.png'));
  }

  const anyDpiDir = path.join(androidResDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(anyDpiDir, { recursive: true });
  const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`;
  fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher.xml'), adaptiveXml, 'utf8');
  fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher_round.xml'), adaptiveXml, 'utf8');

  // Dark launch backdrop color for styles.xml / simple image-free startup splash
  const bgColorXmlPath = path.join(androidResDir, 'values/ic_launcher_background.xml');
  fs.writeFileSync(
    bgColorXmlPath,
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#14120F</color>\n</resources>\n`,
    'utf8'
  );
  for (const stale of [
    path.join(androidResDir, 'drawable/ic_launcher_background.xml'),
    path.join(androidResDir, 'drawable-v24/ic_launcher_foreground.xml'),
  ]) {
    if (fs.existsSync(stale)) fs.rmSync(stale, { force: true });
  }
  console.log('Generated Android adaptive & legacy mipmap launcher icons.');

  // Simple, smooth, image-free game-themed Android splash drawables matching PlayableGameView
  const splashTargets = [
    { rel: 'drawable/splash.png', w: 1280, h: 720 },
    { rel: 'drawable-land-mdpi/splash.png', w: 480, h: 320 },
    { rel: 'drawable-land-hdpi/splash.png', w: 800, h: 480 },
    { rel: 'drawable-land-xhdpi/splash.png', w: 1280, h: 720 },
    { rel: 'drawable-land-xxhdpi/splash.png', w: 1600, h: 960 },
    { rel: 'drawable-land-xxxhdpi/splash.png', w: 1920, h: 1280 },
    { rel: 'drawable-port-mdpi/splash.png', w: 320, h: 480 },
    { rel: 'drawable-port-hdpi/splash.png', w: 480, h: 800 },
    { rel: 'drawable-port-xhdpi/splash.png', w: 720, h: 1280 },
    { rel: 'drawable-port-xxhdpi/splash.png', w: 960, h: 1600 },
    { rel: 'drawable-port-xxxhdpi/splash.png', w: 1280, h: 1920 },
  ];

  for (const t of splashTargets) {
    const outPath = path.join(androidResDir, t.rel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const glowSvg = `
      <svg width="${t.w}" height="${t.h}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <radialGradient id="g" cx="50%" cy="48%" r="52%">
            <stop offset="0%" stop-color="#E8A938" stop-opacity="0.16"/>
            <stop offset="100%" stop-color="#14120F" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="${t.w}" height="${t.h}" fill="#14120F"/>
        <rect width="${t.w}" height="${t.h}" fill="url(#g)"/>
      </svg>
    `;

    await sharp(Buffer.from(glowSvg))
      .png({ compressionLevel: 9 })
      .toFile(outPath);
  }
  console.log('Generated image-free game-themed Android splash drawables.');
}

generateIcons().catch((err) => {
  console.error(err);
  process.exit(1);
});
