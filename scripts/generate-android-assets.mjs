import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const rootDir = process.cwd();
const androidResDir = path.join(rootDir, 'android/app/src/main/res');
const myketAssetsDir = path.join(rootDir, 'myket-assets');
const showcasePath = path.join(rootDir, 'public/assets/baked/garage/combined_showcase.webp');

if (!fs.existsSync(showcasePath)) {
  console.error('Missing showcase asset:', showcasePath);
  process.exit(1);
}

const ADAPTIVE_MASTER = 1024;
const LEGACY_MASTER = 1024;

// Warm nostalgic Tehran dusk + Alborz mountain skyline + road arc SVG (no text, Myket-compliant)
const backgroundSvg = `
<svg width="${ADAPTIVE_MASTER}" height="${ADAPTIVE_MASTER}" viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1E140E"/>
      <stop offset="48%" stop-color="#6E3516"/>
      <stop offset="82%" stop-color="#D97E26"/>
      <stop offset="100%" stop-color="#F5B841"/>
    </linearGradient>
    <radialGradient id="sunGlow" cx="50%" cy="46%" r="48%">
      <stop offset="0%" stop-color="#FFE082" stop-opacity="0.95"/>
      <stop offset="35%" stop-color="#F5B841" stop-opacity="0.55"/>
      <stop offset="75%" stop-color="#C85D1A" stop-opacity="0.15"/>
      <stop offset="100%" stop-color="#1E140E" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="roadGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#352B24"/>
      <stop offset="100%" stop-color="#17120E"/>
    </linearGradient>
  </defs>
  <rect width="1024" height="1024" fill="url(#skyGrad)"/>
  <rect width="1024" height="1024" fill="url(#sunGlow)"/>
  <!-- Sun disc -->
  <circle cx="512" cy="450" r="245" fill="#FDE08D" opacity="0.24"/>
  <circle cx="512" cy="450" r="185" fill="#FFE79E" opacity="0.32"/>
  <!-- Far Alborz peaks -->
  <path d="M0 640 L150 470 L280 560 L430 410 L585 545 L745 430 L900 545 L1024 460 L1024 1024 L0 1024 Z" fill="#3B2316" opacity="0.72"/>
  <!-- Mid hills -->
  <path d="M0 700 Q240 600 490 675 T1024 645 L1024 1024 L0 1024 Z" fill="#271911"/>
  <!-- Foreground road curve -->
  <path d="M0 765 Q480 685 1024 760 L1024 1024 L0 1024 Z" fill="url(#roadGrad)"/>
  <path d="M0 768 Q480 688 1024 763" stroke="#E8A938" stroke-width="10" fill="none" opacity="0.7"/>
</svg>
`;

async function getCleanedShowcaseBuffer() {
  const { data, info } = await sharp(showcasePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const rgba = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);

  // Flood-fill enclosed pure-white background pockets (arm/tank gap + hair loops)
  // while leaving Jamshid's white eyes, shirt, and sneakers intact.
  const isPureWhiteBg = (idx) => {
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const a = rgba[idx + 3];
    if (a < 180) return false;
    return r >= 225 && g >= 225 && b >= 225 && Math.max(r, g, b) - Math.min(r, g, b) <= 28;
  };

  const seeds = [
    [476, 334], // enclosed triangle between chest, arms & tank
    [561, 47],  // hair loop top-right
    [564, 115], // hair loop right
    [521, 26],  // hair loop top
    [346, 107], // hair loop left
    [602, 283], // handlebar gap
    [602, 296], // handlebar gap 2
  ];

  const removed = new Uint8Array(w * h);
  const queue = [];
  for (const [sx, sy] of seeds) {
    if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
      const pi = sy * w + sx;
      if (!removed[pi] && isPureWhiteBg(pi * 4)) {
        removed[pi] = 1;
        queue.push(pi);
      }
    }
  }

  while (queue.length > 0) {
    const cur = queue.pop();
    const cx = cur % w;
    const cy = (cur / w) | 0;
    rgba[cur * 4 + 3] = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
        const ni = ny * w + nx;
        if (!removed[ni] && isPureWhiteBg(ni * 4)) {
          removed[ni] = 1;
          queue.push(ni);
        }
      }
    }
  }

  // Soft 1px edge de-fringe around newly cleared pockets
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
        if (minC > 190 && maxC - minC < 32) {
          rgba[idx + 3] = Math.round(a * 0.25);
        }
      }
    }
  }

  return sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), {
    raw: { width: w, height: h, channels: 4 },
  })
    .png()
    .toBuffer();
}

async function renderForeground(cleanedShowcaseBuffer, sizePx, safeRatio = 0.56) {
  // Trim transparent padding around Jamshid + bike, tilt into a lively wheelie, place cleanly
  const trimmed = await sharp(cleanedShowcaseBuffer)
    .trim()
    .rotate(-10, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  const targetBox = Math.round(sizePx * safeRatio);
  const resized = await sharp(trimmed)
    .resize(targetBox, targetBox, { fit: 'inside', kernel: 'lanczos3' })
    .png()
    .toBuffer();

  const meta = await sharp(resized).metadata();
  const rw = meta.width ?? targetBox;
  const rh = meta.height ?? targetBox;

  // Soft drop shadow beneath bike
  const shadowSvg = `
    <svg width="${sizePx}" height="${sizePx}" xmlns="http://www.w3.org/2000/svg">
      <ellipse cx="${Math.round(sizePx * 0.5)}" cy="${Math.round(sizePx * 0.5 + rh * 0.45)}"
        rx="${Math.round(rw * 0.38)}" ry="${Math.round(sizePx * 0.032)}"
        fill="#000000" opacity="0.45"/>
    </svg>
  `;

  const left = Math.round((sizePx - rw) / 2);
  const top = Math.round((sizePx - rh) / 2 - sizePx * 0.01);

  return sharp({
    create: {
      width: sizePx,
      height: sizePx,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([
      { input: Buffer.from(shadowSvg), top: 0, left: 0 },
      { input: resized, top, left },
    ])
    .png()
    .toBuffer();
}

async function generateIcons() {
  const cleanedShowcase = await getCleanedShowcaseBuffer();
  const bgBuffer = await sharp(Buffer.from(backgroundSvg)).png().toBuffer();
  const fgAdaptiveMaster = await renderForeground(cleanedShowcase, ADAPTIVE_MASTER, 0.56);

  // Adaptive safe zone is the center 72/108 (= 66.67%) of the 108dp canvas.
  // Crop the center 68% of the adaptive composite so legacy & Myket 512px icons match adaptive launchers!
  const adaptiveFull = await sharp(bgBuffer)
    .composite([{ input: fgAdaptiveMaster, top: 0, left: 0 }])
    .png()
    .toBuffer();

  const cropSize = Math.round(ADAPTIVE_MASTER * (72 / 108));
  const cropOffset = Math.round((ADAPTIVE_MASTER - cropSize) / 2);
  const legacySquareMaster = await sharp(adaptiveFull)
    .extract({ left: cropOffset, top: cropOffset, width: cropSize, height: cropSize })
    .resize(LEGACY_MASTER, LEGACY_MASTER, { kernel: 'lanczos3' })
    .png()
    .toBuffer();

  const circleMaskSvg = `
    <svg width="${LEGACY_MASTER}" height="${LEGACY_MASTER}" xmlns="http://www.w3.org/2000/svg">
      <circle cx="${LEGACY_MASTER / 2}" cy="${LEGACY_MASTER / 2}" r="${LEGACY_MASTER / 2}" fill="#ffffff"/>
    </svg>
  `;
  const legacyRoundMaster = await sharp(legacySquareMaster)
    .composite([{ input: Buffer.from(circleMaskSvg), blend: 'dest-in' }])
    .png()
    .toBuffer();

  // Always export the exact 512x512 Myket store icon
  fs.mkdirSync(myketAssetsDir, { recursive: true });
  await sharp(legacySquareMaster)
    .resize(512, 512, { kernel: 'lanczos3' })
    .png({ compressionLevel: 9 })
    .toFile(path.join(myketAssetsDir, 'myket-icon-512.png'));
  console.log('Generated myket-assets/myket-icon-512.png');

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

  // Point adaptive XMLs directly to mipmap raster background + foreground so all launchers render identically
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

  // Update fallback background color & remove Capacitor default vector placeholders
  const bgColorXmlPath = path.join(androidResDir, 'values/ic_launcher_background.xml');
  fs.writeFileSync(
    bgColorXmlPath,
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#2A1A10</color>\n</resources>\n`,
    'utf8'
  );
  for (const stale of [
    path.join(androidResDir, 'drawable/ic_launcher_background.xml'),
    path.join(androidResDir, 'drawable-v24/ic_launcher_foreground.xml'),
  ]) {
    if (fs.existsSync(stale)) fs.rmSync(stale, { force: true });
  }
  console.log('Generated Android adaptive & legacy mipmap launcher icons.');

  // Generate warm dark #120f0d splash screens matching PlayableGameView readiness screen
  const trimmedBike = await sharp(cleanedShowcase).trim().png().toBuffer();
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
    const minSide = Math.min(t.w, t.h);
    const bikeSize = Math.round(minSide * 0.44);
    const bikeBuf = await sharp(trimmedBike)
      .resize(bikeSize, bikeSize, { fit: 'inside', kernel: 'lanczos3' })
      .png()
      .toBuffer();
    const bm = await sharp(bikeBuf).metadata();
    const bw = bm.width ?? bikeSize;
    const bh = bm.height ?? bikeSize;

    const glowSvg = `
      <svg width="${t.w}" height="${t.h}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <radialGradient id="g" cx="50%" cy="50%" r="48%">
            <stop offset="0%" stop-color="#F5B841" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#120F0D" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="${t.w}" height="${t.h}" fill="#120F0D"/>
        <rect width="${t.w}" height="${t.h}" fill="url(#g)"/>
      </svg>
    `;

    await sharp(Buffer.from(glowSvg))
      .composite([
        {
          input: bikeBuf,
          left: Math.round((t.w - bw) / 2),
          top: Math.round((t.h - bh) / 2),
        },
      ])
      .png({ compressionLevel: 9 })
      .toFile(outPath);
  }
  console.log('Generated Android splash screen drawables.');
}

generateIcons().catch((err) => {
  console.error(err);
  process.exit(1);
});
