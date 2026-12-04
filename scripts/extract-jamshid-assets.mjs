import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const OUT_DIRS = [
  path.join(ROOT, 'Jamshid_Character_Assets'),
  path.join(ROOT, 'public', 'Jamshid_Character_Assets'),
];

const SHEETS = {
  headNeck: path.join(ROOT, 'src/assets/images/jamshid_sheet_head_neck_1796156111405.jpg'),
  torsoPelvis: path.join(ROOT, 'src/assets/images/jamshid_sheet_torso_pelvis_1796156114112.jpg'),
  arms: path.join(ROOT, 'src/assets/images/jamshid_sheet_arms_1796156118125.jpg'),
  legs: path.join(ROOT, 'src/assets/images/jamshid_sheet_legs_1796156119941.jpg'),
  handsShoes: path.join(ROOT, 'src/assets/images/jamshid_sheet_hands_shoes_1796156119432.jpg'),
};

const SUBFOLDERS = ['Head', 'Torso', 'Arms', 'Hands', 'Legs', 'Shoes', 'Preview', 'Metadata'];

for (const base of OUT_DIRS) {
  for (const sub of SUBFOLDERS) {
    fs.mkdirSync(path.join(base, sub), { recursive: true });
  }
}

/**
 * High-precision chroma-key removal + black-outline despill for #00FF00 background.
 * Because Jamshid's entire palette has zero pure-green hues and every piece has a thick
 * solid black outer contour, green dominance (G - max(R, B)) separates foreground from
 * background cleanly with smooth anti-aliased edges and zero green halo.
 */
function chromaKeyRGBA(data, width, height) {
  const out = Buffer.from(data);
  const lo = 22;
  const hi = 135;
  for (let i = 0; i < width * height * 4; i += 4) {
    const r = out[i];
    const g = out[i + 1];
    const b = out[i + 2];
    const maxRB = r > b ? r : b;
    const gExcess = g - maxRB;

    if (gExcess >= hi) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
    } else if (gExcess > lo) {
      const t = (gExcess - lo) / (hi - lo);
      const alpha = Math.max(0, Math.min(255, Math.round(255 * (1 - t))));
      // Despill green completely; dark edge pixels become clean comic ink black
      if (maxRB < 55) {
        out[i] = Math.min(r, 14);
        out[i + 1] = Math.min(r, 14);
        out[i + 2] = Math.min(b, 18);
      } else {
        out[i + 1] = maxRB;
      }
      out[i + 3] = alpha;
    } else {
      // Subtle despill on faint 1px edge bleed
      if (gExcess > 8 && maxRB < 45) {
        out[i + 1] = maxRB;
      }
      out[i + 3] = 255;
    }
  }
  return out;
}

/**
 * Remove tiny isolated noise specks (< minArea pixels) while preserving intentional
 * multi-piece parts like face.png (eyebrows, eyes, nose, mustache, smirk).
 */
function removeTinyNoise(rgba, w, h, minArea = 60) {
  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (visited[idx] || rgba[idx * 4 + 3] < 24) continue;
      let sp = 0;
      const pixels = [];
      stack[sp++] = idx;
      visited[idx] = 1;
      while (sp > 0) {
        const cur = stack[--sp];
        pixels.push(cur);
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx > 0) {
          const n = cur - 1;
          if (!visited[n] && rgba[n * 4 + 3] >= 24) { visited[n] = 1; stack[sp++] = n; }
        }
        if (cx + 1 < w) {
          const n = cur + 1;
          if (!visited[n] && rgba[n * 4 + 3] >= 24) { visited[n] = 1; stack[sp++] = n; }
        }
        if (cy > 0) {
          const n = cur - w;
          if (!visited[n] && rgba[n * 4 + 3] >= 24) { visited[n] = 1; stack[sp++] = n; }
        }
        if (cy + 1 < h) {
          const n = cur + w;
          if (!visited[n] && rgba[n * 4 + 3] >= 24) { visited[n] = 1; stack[sp++] = n; }
        }
      }
      if (pixels.length < minArea) {
        for (const p of pixels) {
          rgba[p * 4] = 0;
          rgba[p * 4 + 1] = 0;
          rgba[p * 4 + 2] = 0;
          rgba[p * 4 + 3] = 0;
        }
      }
    }
  }
  return rgba;
}

/**
 * Extract the largest connected component (or component closest to seed point)
 * from an RGBA buffer so diagonally close objects never bleed into each other.
 */
function keepComponentNear(rgba, w, h, seedX, seedY) {
  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let bestPixels = null;
  let bestScore = Infinity;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (visited[idx] || rgba[idx * 4 + 3] < 24) continue;
      let sp = 0;
      const pixels = [];
      let sumX = 0;
      let sumY = 0;
      stack[sp++] = idx;
      visited[idx] = 1;
      while (sp > 0) {
        const cur = stack[--sp];
        pixels.push(cur);
        const cx = cur % w;
        const cy = (cur - cx) / w;
        sumX += cx;
        sumY += cy;
        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < w ? cur + 1 : -1,
          cy > 0 ? cur - w : -1,
          cy + 1 < h ? cur + w : -1,
        ];
        for (const n of neighbors) {
          if (n >= 0 && !visited[n] && rgba[n * 4 + 3] >= 24) {
            visited[n] = 1;
            stack[sp++] = n;
          }
        }
      }
      if (pixels.length < 500) continue;
      const meanX = sumX / pixels.length;
      const meanY = sumY / pixels.length;
      const dist = Math.hypot(meanX - seedX, meanY - seedY);
      if (dist < bestScore) {
        bestScore = dist;
        bestPixels = pixels;
      }
    }
  }

  const out = Buffer.alloc(w * h * 4);
  if (bestPixels) {
    for (const p of bestPixels) {
      out[p * 4] = rgba[p * 4];
      out[p * 4 + 1] = rgba[p * 4 + 1];
      out[p * 4 + 2] = rgba[p * 4 + 2];
      out[p * 4 + 3] = rgba[p * 4 + 3];
    }
  }
  return out;
}

/**
 * Trim transparent margins tightly, resize to targetHeight (preserving exact aspect ratio),
 * and add clean uniform transparent safety margin around the piece.
 */
async function finalizePart(rgba, w, h, targetHeight, { flop = false, pad = 16 } = {}) {
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    throw new Error('Empty extracted part!');
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  let pipeline = sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left: minX, top: minY, width: cropW, height: cropH });

  if (flop) {
    pipeline = pipeline.flop();
  }

  pipeline = pipeline
    .resize({ height: targetHeight, kernel: sharp.kernel.lanczos3 })
    .extend({
      top: pad,
      bottom: pad,
      left: pad,
      right: pad,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    });

  const buf = await pipeline.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
  const meta = await sharp(buf).metadata();
  return { buffer: buf, width: meta.width, height: meta.height };
}

async function loadChromaSheet(filePath) {
  const { data, info } = await sharp(filePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const keyed = chromaKeyRGBA(data, info.width, info.height);
  return { rgba: keyed, width: info.width, height: info.height };
}

function cropRGBA(rgba, srcW, x0, y0, cw, ch) {
  const out = Buffer.alloc(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const srcOff = ((y0 + y) * srcW + x0) * 4;
    const dstOff = y * cw * 4;
    rgba.copy(out, dstOff, srcOff, srcOff + cw * 4);
  }
  return out;
}

/**
 * Clean hair.png: removes the stray peach ear and the stray thin right-cheek contour arc
 * that bordered the hollow face opening, leaving 100% pure floating Jamshid mullet hair.
 */
function cleanHairPiece(rgba, w, h) {
  const out = Buffer.from(rgba);

  // 1. Identify all peach ear pixels in the ear region (relative to crop x0=562, y0=0 -> ear is x=203..270, y=260..352)
  const earMask = new Uint8Array(w * h);
  for (let y = 250; y < Math.min(h, 365); y++) {
    for (let x = 185; x < Math.min(w, 290); x++) {
      const i = (y * w + x) * 4;
      const r = out[i], g = out[i + 1], b = out[i + 2], a = out[i + 3];
      if (a > 20 && r > 135 && g > 80 && r - b > 32) {
        earMask[y * w + x] = 1;
      }
    }
  }

  // Dilate ear mask by 10px ONLY into dark outline pixels (r < 42, g < 42, b < 42)
  // so we remove the ear's black outline without eating into the dark-brown sideburn hair!
  const toErase = new Uint8Array(earMask);
  const rad = 11;
  for (let y = 240; y < Math.min(h, 375); y++) {
    for (let x = 175; x < Math.min(w, 300); x++) {
      if (!earMask[y * w + x]) continue;
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (dx * dx + dy * dy > rad * rad) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const ni = (ny * w + nx) * 4;
          const r = out[ni], g = out[ni + 1], b = out[ni + 2], a = out[ni + 3];
          // Erase ear skin and pure-black ear outline, stopping before warm brown/charcoal hair highlight
          if (a > 0 && ((r < 32 && g < 30 && b < 32) || (r > 125 && r - b > 28))) {
            // Protect the right sideburn vertical strip slightly to the right of ear (x > 266 && y < 325)
            if (nx > 266 && ny < 325 && r < 35) continue;
            toErase[ny * w + nx] = 1;
          }
        }
      }
    }
  }

  // 2. Remove the thin stray face-cheek/chin contour arc along the right/bottom of the empty green face cutout.
  // In crop coordinates (x0=562, y0=0), the face cutout is x=275..480, y=215..450.
  // Any dark pixel in x=280..490, y=225..445 that is NOT part of the top bangs (y < 235) or bottom hair locks
  // can be identified because the stray contour curve is strictly thin black outline (no brown/charcoal fill inside it
  // and surrounded by transparency to its left and right outside a ~16px stroke width).
  for (let y = 230; y < Math.min(h, 455); y++) {
    for (let x = 285; x < Math.min(w, 495); x++) {
      const i = (y * w + x) * 4;
      if (out[i + 3] < 20) continue;
      // Check if this pixel is on the isolated right-side cheek/jaw curve:
      // The real hair bangs end above y=238 on the right side (x > 410), and the real back mullet stays left of x=390 below y=370
      // Let's check for hollow face-border pixels: if to the left (x-24..x-12) is transparent AND to the right (x+16..x+35) is transparent
      let leftClear = true;
      for (let dx = 14; dx <= 28; dx++) {
        if (x - dx >= 0 && out[(y * w + (x - dx)) * 4 + 3] > 30) { leftClear = false; break; }
      }
      let rightClear = true;
      for (let dx = 14; dx <= 32; dx++) {
        if (x + dx < w && out[(y * w + (x + dx)) * 4 + 3] > 30) { rightClear = false; break; }
      }
      let aboveClear = true;
      for (let dy = 14; dy <= 34; dy++) {
        if (y - dy >= 0 && out[((y - dy) * w + x) * 4 + 3] > 30) { aboveClear = false; break; }
      }
      let belowClear = true;
      for (let dy = 14; dy <= 34; dy++) {
        if (y + dy < h && out[((y + dy) * w + x) * 4 + 3] > 30) { belowClear = false; break; }
      }
      const isThinVerticalContour = leftClear && rightClear && x > 380 && y > 228;
      const isThinJawContour = aboveClear && belowClear && x > 280 && y > 350 && y < 445;
      if (isThinVerticalContour || isThinJawContour) {
        toErase[y * w + x] = 1;
      }
    }
  }

  // Also clean any tiny remaining cheek-curve stubs strictly inside the right-cheek band (x=420..480, y=235..445)
  for (let y = 236; y < Math.min(h, 455); y++) {
    for (let x = 415; x < Math.min(w, 495); x++) {
      toErase[y * w + x] = 1;
    }
  }

  // Smooth erase
  for (let i = 0; i < w * h; i++) {
    if (toErase[i]) {
      out[i * 4] = 0;
      out[i * 4 + 1] = 0;
      out[i * 4 + 2] = 0;
      out[i * 4 + 3] = 0;
    }
  }

  // Remove any disconnected little black fragments left behind around the erased cheek/ear
  return removeTinyNoise(out, w, h, 350);
}

/**
 * Clean hand piece: trims the small stray upper-left wrist nub sticking above the wrist cuff
 * and adds a subtle smooth rounded wrist overlap dome so rotating the wrist leaves zero gaps.
 */
async function cleanHandPiece(rgba, w, h, fillHex, shadeHex) {
  const out = Buffer.from(rgba);
  // In the 600x461 top-left crop, the stray wrist nub sits strictly in x <= 228, y < 154
  for (let y = 0; y < 155; y++) {
    for (let x = 0; x <= 228; x++) {
      const i = (y * w + x) * 4;
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
    }
  }
  // Remove any tiny debris left by cut
  removeTinyNoise(out, w, h, 400);

  // Add a smooth thick-black-outlined rounded wrist overlap dome on the left wrist edge (x≈118..185, y≈156..348)
  const capSvg = Buffer.from(`
    <svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">
      <path d="M 188 158 C 122 158, 102 195, 102 252 C 102 310, 122 346, 188 346 L 210 346 L 210 158 Z"
            fill="${fillHex}" stroke="#0a0a0c" stroke-width="11" stroke-linejoin="round"/>
      <path d="M 114 282 C 118 322, 140 338, 195 338 L 204 338 L 204 316 C 160 318, 128 310, 114 282 Z"
            fill="${shadeHex}" opacity="0.85"/>
    </svg>
  `);

  // Place the rounded wrist cap BEHIND the hand so the hand's original fingers, palm, and outline stay 100% untouched!
  const composed = await sharp(capSvg)
    .composite([{ input: out, raw: { width: w, height: h, channels: 4 } }])
    .raw()
    .toBuffer();

  return composed;
}

/**
 * Splits a bent leather sleeve into separate, straightened upper-arm and forearm pieces,
 * adding a matched thick-black-outlined rounded elbow joint overlap cap to each piece.
 */
async function splitArmSleeve(sheetRgba, sheetW, box, elbowY, upperAngle, forearmAngle, palette) {
  const cw = box.x1 - box.x0;
  const ch = box.y1 - box.y0;
  const crop = cropRGBA(sheetRgba, sheetW, box.x0, box.y0, cw, ch);
  const localElbowY = elbowY - box.y0;

  // Measure horizontal bounds at elbowY to size the rounded elbow cap seamlessly
  let eLeft = cw, eRight = 0;
  for (let x = 0; x < cw; x++) {
    if (crop[(localElbowY * cw + x) * 4 + 3] > 128) {
      if (x < eLeft) eLeft = x;
      if (x > eRight) eRight = x;
    }
  }
  const eCx = (eLeft + eRight) / 2;
  const eRx = (eRight - eLeft) / 2 - 4;
  const eRy = eRx * 0.62;

  // --- UPPER ARM: keep everything above localElbowY + curved overlap cap at bottom ---
  const upperBuf = Buffer.from(crop);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      if (y > localElbowY + 6) {
        const dx = (x - eCx) / (eRx + 4);
        const dy = (y - localElbowY) / (eRy + 4);
        if (dx * dx + dy * dy > 1.0) {
          const i = (y * cw + x) * 4;
          upperBuf[i] = 0; upperBuf[i + 1] = 0; upperBuf[i + 2] = 0; upperBuf[i + 3] = 0;
        }
      }
    }
  }
  // Draw clean rounded bottom elbow overlap cap (half-ellipse closing bottom with exact ink stroke)
  const upperCapSvg = Buffer.from(`
    <svg width="${cw}" height="${ch}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <clipPath id="botHalf">
          <rect x="0" y="${localElbowY - 2}" width="${cw}" height="${ch}" />
        </clipPath>
      </defs>
      <g clip-path="url(#botHalf)">
        <ellipse cx="${eCx}" cy="${localElbowY - 4}" rx="${eRx}" ry="${eRy}"
                 fill="${palette.base}" stroke="#0a0a0c" stroke-width="9" />
        <ellipse cx="${eCx}" cy="${localElbowY - 8}" rx="${eRx - 4}" ry="${eRy * 0.58}"
                 fill="${palette.base}" />
        <ellipse cx="${eCx + eRx * 0.14}" cy="${localElbowY + eRy * 0.12}" rx="${eRx * 0.45}" ry="${eRy * 0.35}"
                 fill="${palette.highlight}" opacity="0.35" />
      </g>
    </svg>
  `);
  const upperWithCap = await sharp(upperBuf, { raw: { width: cw, height: ch, channels: 4 } })
    .composite([{ input: upperCapSvg, blend: 'over' }])
    .rotate(upperAngle, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .raw()
    .toBuffer({ resolveWithObject: true });

  // --- FOREARM: keep everything below localElbowY + rounded elbow overlap cap at top ---
  const foreBuf = Buffer.from(crop);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      if (y < localElbowY - 6) {
        const dx = (x - eCx) / (eRx + 4);
        const dy = (y - localElbowY) / (eRy + 4);
        if (dx * dx + dy * dy > 1.0) {
          const i = (y * cw + x) * 4;
          foreBuf[i] = 0; foreBuf[i + 1] = 0; foreBuf[i + 2] = 0; foreBuf[i + 3] = 0;
        }
      }
    }
  }
  const foreCapSvg = Buffer.from(`
    <svg width="${cw}" height="${ch}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <clipPath id="topHalf">
          <rect x="0" y="0" width="${cw}" height="${localElbowY + 2}" />
        </clipPath>
      </defs>
      <g clip-path="url(#topHalf)">
        <ellipse cx="${eCx}" cy="${localElbowY + 4}" rx="${eRx}" ry="${eRy}"
                 fill="${palette.base}" stroke="#0a0a0c" stroke-width="9" />
        <ellipse cx="${eCx}" cy="${localElbowY + 8}" rx="${eRx - 4}" ry="${eRy * 0.58}"
                 fill="${palette.base}" />
        <ellipse cx="${eCx + eRx * 0.14}" cy="${localElbowY - eRy * 0.14}" rx="${eRx * 0.45}" ry="${eRy * 0.35}"
                 fill="${palette.highlight}" opacity="0.35" />
      </g>
    </svg>
  `);
  const foreWithCap = await sharp(foreBuf, { raw: { width: cw, height: ch, channels: 4 } })
    .composite([{ input: foreCapSvg, blend: 'over' }])
    .rotate(forearmAngle, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .raw()
    .toBuffer({ resolveWithObject: true });

  return { upper: upperWithCap, forearm: foreWithCap };
}

async function savePart(relPath, buffer) {
  for (const base of OUT_DIRS) {
    fs.writeFileSync(path.join(base, relPath), buffer);
  }
}

async function main() {
  console.log('Loading chroma-keyed sheets...');
  const headSheet = await loadChromaSheet(SHEETS.headNeck);
  const torsoSheet = await loadChromaSheet(SHEETS.torsoPelvis);
  const armsSheet = await loadChromaSheet(SHEETS.arms);
  const legsSheet = await loadChromaSheet(SHEETS.legs);
  const handsSheet = await loadChromaSheet(SHEETS.handsShoes);

  const extracted = {};

  // === 1. HEAD & NECK ===
  // Head Base (top-left: x=0..562, y=0..522)
  {
    const cw = 562, ch = 522;
    const raw = removeTinyNoise(cropRGBA(headSheet.rgba, headSheet.width, 0, 0, cw, ch), cw, ch, 200);
    extracted.head_base = await finalizePart(raw, cw, ch, 260);
    await savePart('Head/head_base.png', extracted.head_base.buffer);
  }
  // Hair (top-right: x=562..1200, y=0..522) with surgical ear & cheek-line cleanup
  {
    const cw = headSheet.width - 562, ch = 522;
    const raw = cropRGBA(headSheet.rgba, headSheet.width, 562, 0, cw, ch);
    const cleaned = cleanHairPiece(raw, cw, ch);
    extracted.hair = await finalizePart(cleaned, cw, ch, 340);
    await savePart('Head/hair.png', extracted.hair.buffer);
  }
  // Face (bottom-left: x=0..562, y=522..896)
  {
    const cw = 562, ch = headSheet.height - 522;
    const raw = removeTinyNoise(cropRGBA(headSheet.rgba, headSheet.width, 0, 522, cw, ch), cw, ch, 45);
    extracted.face = await finalizePart(raw, cw, ch, 200);
    await savePart('Head/face.png', extracted.face.buffer);
  }
  // Neck (bottom-right: x=562..1200, y=522..896)
  {
    const cw = headSheet.width - 562, ch = headSheet.height - 522;
    const raw = removeTinyNoise(cropRGBA(headSheet.rgba, headSheet.width, 562, 522, cw, ch), cw, ch, 200);
    extracted.neck = await finalizePart(raw, cw, ch, 120);
    await savePart('Head/neck.png', extracted.neck.buffer);
  }

  // === 2. TORSO & PELVIS (using connected-component separation so zero diagonal overlap occurs!) ===
  {
    // Torso Jacket (left third: x=0..475)
    const cw = 475, ch = torsoSheet.height;
    const raw = keepComponentNear(cropRGBA(torsoSheet.rgba, torsoSheet.width, 0, 0, cw, ch), cw, ch, 230, 380);
    extracted.torso_jacket = await finalizePart(raw, cw, ch, 340);
    await savePart('Torso/torso_jacket.png', extracted.torso_jacket.buffer);
  }
  {
    // Torso T-Shirt + Gold Chain (from right 901px, keep component centered near x=220, y=380)
    const cw = torsoSheet.width - 475, ch = torsoSheet.height;
    const sub = cropRGBA(torsoSheet.rgba, torsoSheet.width, 475, 0, cw, ch);
    const tshirtRaw = keepComponentNear(sub, cw, ch, 215, 390);
    extracted.torso_tshirt = await finalizePart(tshirtRaw, cw, ch, 315);
    await savePart('Torso/torso_tshirt.png', extracted.torso_tshirt.buffer);

    // Pelvis (from right 901px, keep component centered near x=670, y=420)
    const pelvisRaw = keepComponentNear(sub, cw, ch, 670, 420);
    extracted.pelvis = await finalizePart(pelvisRaw, cw, ch, 210);
    await savePart('Legs/pelvis.png', extracted.pelvis.buffer);
  }

  // === 3. ARMS (Near Right & Far Left, each cleanly split at elbow with rounded overlap caps) ===
  {
    // Right near-side arm from cell[0,1]
    const rightArm = await splitArmSleeve(
      armsSheet.rgba,
      armsSheet.width,
      { x0: 365, y0: 35, x1: 565, y1: 425 },
      248,
      -12,
      14,
      { base: '#2c2f36', highlight: '#4b4f5a' }
    );
    extracted.arm_right_upper = await finalizePart(rightArm.upper.data, rightArm.upper.info.width, rightArm.upper.info.height, 195);
    await savePart('Arms/arm_right_upper.png', extracted.arm_right_upper.buffer);

    extracted.arm_right_forearm = await finalizePart(rightArm.forearm.data, rightArm.forearm.info.width, rightArm.forearm.info.height, 190);
    await savePart('Arms/arm_right_forearm.png', extracted.arm_right_forearm.buffer);

    // Left far-side arm from cell[1,0] (darker shaded for far-limb depth)
    const leftArm = await splitArmSleeve(
      armsSheet.rgba,
      armsSheet.width,
      { x0: 95, y0: 465, x1: 280, y1: 860 },
      692,
      -9,
      16,
      { base: '#23252c', highlight: '#383b45' }
    );
    extracted.arm_left_upper = await finalizePart(leftArm.upper.data, leftArm.upper.info.width, leftArm.upper.info.height, 195);
    await savePart('Arms/arm_left_upper.png', extracted.arm_left_upper.buffer);

    extracted.arm_left_forearm = await finalizePart(leftArm.forearm.data, leftArm.forearm.info.width, leftArm.forearm.info.height, 190);
    await savePart('Arms/arm_left_forearm.png', extracted.arm_left_forearm.buffer);
  }

  // === 4. HANDS (both facing right consistently, clean wrist overlap caps) ===
  {
    const cw = 600, ch = 461;
    // Right near-side hand
    const rawR = cropRGBA(handsSheet.rgba, handsSheet.width, 0, 0, cw, ch);
    const cleanR = await cleanHandPiece(rawR, cw, ch, '#f5b38a', '#d78b66');
    extracted.hand_right = await finalizePart(cleanR, cw, ch, 115);
    await savePart('Hands/hand_right.png', extracted.hand_right.buffer);

    // Left far-side hand (flopped horizontally FIRST so the wrist is on the left, then cleaned with darker peach shade!)
    const rawL0 = cropRGBA(handsSheet.rgba, handsSheet.width, 600, 0, cw, ch);
    const floppedL = await sharp(rawL0, { raw: { width: cw, height: ch, channels: 4 } }).flop().raw().toBuffer();
    const cleanL = await cleanHandPiece(floppedL, cw, ch, '#ba7151', '#955338');
    extracted.hand_left = await finalizePart(cleanL, cw, ch, 115);
    await savePart('Hands/hand_left.png', extracted.hand_left.buffer);
  }

  // === 5. LEGS (Thighs & Shins) ===
  {
    const xSplit = 596, ySplit = 441;
    // Right Thigh (top-left)
    const rtRaw = removeTinyNoise(cropRGBA(legsSheet.rgba, legsSheet.width, 0, 0, xSplit, ySplit), xSplit, ySplit, 200);
    extracted.leg_right_thigh = await finalizePart(rtRaw, xSplit, ySplit, 235);
    await savePart('Legs/leg_right_thigh.png', extracted.leg_right_thigh.buffer);

    // Right Shin (top-right)
    const rsW = legsSheet.width - xSplit;
    const rsRaw = removeTinyNoise(cropRGBA(legsSheet.rgba, legsSheet.width, xSplit, 0, rsW, ySplit), rsW, ySplit, 200);
    extracted.leg_right_shin = await finalizePart(rsRaw, rsW, ySplit, 235);
    await savePart('Legs/leg_right_shin.png', extracted.leg_right_shin.buffer);

    // Left Thigh (bottom-left)
    const lbH = legsSheet.height - ySplit;
    const ltRaw = removeTinyNoise(cropRGBA(legsSheet.rgba, legsSheet.width, 0, ySplit, xSplit, lbH), xSplit, lbH, 200);
    extracted.leg_left_thigh = await finalizePart(ltRaw, xSplit, lbH, 235);
    await savePart('Legs/leg_left_thigh.png', extracted.leg_left_thigh.buffer);

    // Left Shin (bottom-right)
    const lsRaw = removeTinyNoise(cropRGBA(legsSheet.rgba, legsSheet.width, xSplit, ySplit, rsW, lbH), rsW, lbH, 200);
    extracted.leg_left_shin = await finalizePart(lsRaw, rsW, lbH, 235);
    await savePart('Legs/leg_left_shin.png', extracted.leg_left_shin.buffer);
  }

  // === 6. SHOES (both facing right consistently) ===
  {
    const cw = 600, ch = handsSheet.height - 461;
    const srRaw = removeTinyNoise(cropRGBA(handsSheet.rgba, handsSheet.width, 0, 461, cw, ch), cw, ch, 200);
    extracted.shoe_right = await finalizePart(srRaw, cw, ch, 130);
    await savePart('Shoes/shoe_right.png', extracted.shoe_right.buffer);

    const slRaw = removeTinyNoise(cropRGBA(handsSheet.rgba, handsSheet.width, 600, 461, cw, ch), cw, ch, 200);
    extracted.shoe_left = await finalizePart(slRaw, cw, ch, 130, { flop: true });
    await savePart('Shoes/shoe_left.png', extracted.shoe_left.buffer);
  }

  // === 7. METADATA JSON (Jamshid Rig Specification) ===
  const partDefs = [
    {
      id: 'arm_left_upper',
      name: 'Left Upper Arm',
      name_fa: 'بازوی چپ',
      category: 'Arms',
      file: 'Arms/arm_left_upper.png',
      side: 'left',
      z_order: 1,
      pivot_normalized: { x: 0.50, y: 0.16 },
      parent_part: 'torso_jacket',
      connection_joint: 'shoulder_left',
      child_joints: [{ name: 'elbow_left', target_part: 'arm_left_forearm', normalized_pos: { x: 0.50, y: 0.84 } }],
      overlap_notes: 'Rounded shoulder cap nests behind jacket shoulder; rounded elbow cap overlaps forearm top.',
    },
    {
      id: 'arm_left_forearm',
      name: 'Left Forearm',
      name_fa: 'ساعد چپ',
      category: 'Arms',
      file: 'Arms/arm_left_forearm.png',
      side: 'left',
      z_order: 2,
      pivot_normalized: { x: 0.50, y: 0.15 },
      parent_part: 'arm_left_upper',
      connection_joint: 'elbow_left',
      child_joints: [{ name: 'wrist_left', target_part: 'hand_left', normalized_pos: { x: 0.50, y: 0.87 } }],
      overlap_notes: 'Rounded elbow overlap cap nests cleanly at elbow pivot; cuffed wrist receives hand wrist cap.',
    },
    {
      id: 'hand_left',
      name: 'Left Hand',
      name_fa: 'دست چپ',
      category: 'Hands',
      file: 'Hands/hand_left.png',
      side: 'left',
      z_order: 3,
      pivot_normalized: { x: 0.18, y: 0.50 },
      parent_part: 'arm_left_forearm',
      connection_joint: 'wrist_left',
      child_joints: [],
      overlap_notes: 'Rounded wrist overlap dome tucks inside left forearm cuff for gap-free wrist flexion.',
    },
    {
      id: 'leg_left_thigh',
      name: 'Left Thigh',
      name_fa: 'ران چپ',
      category: 'Legs',
      file: 'Legs/leg_left_thigh.png',
      side: 'left',
      z_order: 4,
      pivot_normalized: { x: 0.50, y: 0.16 },
      parent_part: 'pelvis',
      connection_joint: 'hip_left',
      child_joints: [{ name: 'knee_left', target_part: 'leg_left_shin', normalized_pos: { x: 0.52, y: 0.85 } }],
      overlap_notes: 'Rounded hip cap rotates cleanly behind pelvis socket; rounded knee cap bridges knee bend.',
    },
    {
      id: 'leg_left_shin',
      name: 'Left Shin',
      name_fa: 'ساق پای چپ',
      category: 'Legs',
      file: 'Legs/leg_left_shin.png',
      side: 'left',
      z_order: 5,
      pivot_normalized: { x: 0.48, y: 0.14 },
      parent_part: 'leg_left_thigh',
      connection_joint: 'knee_left',
      child_joints: [{ name: 'ankle_left', target_part: 'shoe_left', normalized_pos: { x: 0.50, y: 0.86 } }],
      overlap_notes: 'Upper knee cap overlaps behind left thigh; rolled denim cuff covers shoe ankle collar.',
    },
    {
      id: 'shoe_left',
      name: 'Left Shoe',
      name_fa: 'کفش چپ',
      category: 'Shoes',
      file: 'Shoes/shoe_left.png',
      side: 'left',
      z_order: 6,
      pivot_normalized: { x: 0.32, y: 0.28 },
      parent_part: 'leg_left_shin',
      connection_joint: 'ankle_left',
      child_joints: [],
      overlap_notes: 'Ankle collar extends upward into rolled denim cuff to prevent ankle gaps during suspension bounce.',
    },
    {
      id: 'pelvis',
      name: 'Pelvis / Hips',
      name_fa: 'لگن',
      category: 'Legs',
      file: 'Legs/pelvis.png',
      side: 'center',
      z_order: 7,
      pivot_normalized: { x: 0.50, y: 0.35 },
      parent_part: null,
      connection_joint: 'root_hip',
      child_joints: [
        { name: 'waist', target_part: 'torso_tshirt', normalized_pos: { x: 0.50, y: 0.18 } },
        { name: 'hip_left', target_part: 'leg_left_thigh', normalized_pos: { x: 0.62, y: 0.72 } },
        { name: 'hip_right', target_part: 'leg_right_thigh', normalized_pos: { x: 0.38, y: 0.74 } },
      ],
      overlap_notes: 'Root skeletal anchor; upper waist extension tucks underneath jacket & t-shirt hem.',
    },
    {
      id: 'neck',
      name: 'Neck',
      name_fa: 'گردن',
      category: 'Head',
      file: 'Head/neck.png',
      side: 'center',
      z_order: 8,
      pivot_normalized: { x: 0.50, y: 0.80 },
      parent_part: 'torso_tshirt',
      connection_joint: 'neck_base',
      child_joints: [{ name: 'head_pivot', target_part: 'head_base', normalized_pos: { x: 0.50, y: 0.22 } }],
      overlap_notes: 'Extended top and bottom capsule ends sit behind head jaw and inside t-shirt/jacket collar.',
    },
    {
      id: 'torso_tshirt',
      name: 'Torso T-Shirt & Gold Chain',
      name_fa: 'تی‌شرت سفید و زنجیر گردن',
      category: 'Torso',
      file: 'Torso/torso_tshirt.png',
      side: 'center',
      z_order: 9,
      pivot_normalized: { x: 0.50, y: 0.84 },
      parent_part: 'pelvis',
      connection_joint: 'waist',
      child_joints: [
        { name: 'neck_base', target_part: 'neck', normalized_pos: { x: 0.52, y: 0.14 } },
        { name: 'torso_shell', target_part: 'torso_jacket', normalized_pos: { x: 0.50, y: 0.50 } },
      ],
      overlap_notes: 'Inner upper-body layer with gold chain; rounded lower waist hem overlaps pelvis smoothly.',
    },
    {
      id: 'torso_jacket',
      name: 'Torso Leather Jacket',
      name_fa: 'تنه همراه با کاپشن چرمی',
      category: 'Torso',
      file: 'Torso/torso_jacket.png',
      side: 'center',
      z_order: 10,
      pivot_normalized: { x: 0.50, y: 0.84 },
      parent_part: 'torso_tshirt',
      connection_joint: 'torso_shell',
      child_joints: [
        { name: 'shoulder_left', target_part: 'arm_left_upper', normalized_pos: { x: 0.72, y: 0.28 } },
        { name: 'shoulder_right', target_part: 'arm_right_upper', normalized_pos: { x: 0.26, y: 0.30 } },
      ],
      overlap_notes: 'Open biker jacket shell layered directly over torso_tshirt with clean shoulder sockets.',
    },
    {
      id: 'head_base',
      name: 'Head Base',
      name_fa: 'سر (پایه)',
      category: 'Head',
      file: 'Head/head_base.png',
      side: 'center',
      z_order: 11,
      pivot_normalized: { x: 0.44, y: 0.84 },
      parent_part: 'neck',
      connection_joint: 'head_pivot',
      child_joints: [
        { name: 'face_anchor', target_part: 'face', normalized_pos: { x: 0.62, y: 0.56 } },
        { name: 'hair_anchor', target_part: 'hair', normalized_pos: { x: 0.42, y: 0.42 } },
      ],
      overlap_notes: 'Clean skin head silhouette with ear; chin overlaps top of neck cylinder cleanly.',
    },
    {
      id: 'face',
      name: 'Face Features',
      name_fa: 'صورت (ابرو، چشم، بینی، سبیل)',
      category: 'Head',
      file: 'Head/face.png',
      side: 'center',
      z_order: 12,
      pivot_normalized: { x: 0.50, y: 0.50 },
      parent_part: 'head_base',
      connection_joint: 'face_anchor',
      child_joints: [],
      overlap_notes: 'Fully transparent facial feature layer enabling independent blinks/expression swaps over head_base.',
    },
    {
      id: 'hair',
      name: 'Mullet Hair',
      name_fa: 'موها (مدل پشت‌مو / Mullet)',
      category: 'Head',
      file: 'Head/hair.png',
      side: 'center',
      z_order: 13,
      pivot_normalized: { x: 0.56, y: 0.44 },
      parent_part: 'head_base',
      connection_joint: 'hair_anchor',
      child_joints: [],
      overlap_notes: 'Hollow face cutout aligns over head_base & face; back mullet locks support optional secondary physics.',
    },
    {
      id: 'leg_right_thigh',
      name: 'Right Thigh',
      name_fa: 'ران راست',
      category: 'Legs',
      file: 'Legs/leg_right_thigh.png',
      side: 'right',
      z_order: 14,
      pivot_normalized: { x: 0.50, y: 0.16 },
      parent_part: 'pelvis',
      connection_joint: 'hip_right',
      child_joints: [{ name: 'knee_right', target_part: 'leg_right_shin', normalized_pos: { x: 0.52, y: 0.85 } }],
      overlap_notes: 'Near-side thigh with rounded upper hip cap & lower knee cap for 140° knee flexion.',
    },
    {
      id: 'shoe_right',
      name: 'Right Shoe',
      name_fa: 'کفش راست',
      category: 'Shoes',
      file: 'Shoes/shoe_right.png',
      side: 'right',
      z_order: 15,
      pivot_normalized: { x: 0.32, y: 0.28 },
      parent_part: 'leg_right_shin',
      connection_joint: 'ankle_right',
      child_joints: [],
      overlap_notes: 'Near-side white sneaker with black stripes; upper collar extends beneath rolled denim cuff.',
    },
    {
      id: 'leg_right_shin',
      name: 'Right Shin',
      name_fa: 'ساق پای راست',
      category: 'Legs',
      file: 'Legs/leg_right_shin.png',
      side: 'right',
      z_order: 16,
      pivot_normalized: { x: 0.48, y: 0.14 },
      parent_part: 'leg_right_thigh',
      connection_joint: 'knee_right',
      child_joints: [{ name: 'ankle_right', target_part: 'shoe_right', normalized_pos: { x: 0.50, y: 0.86 } }],
      overlap_notes: 'Near-side shin layered over right shoe collar; rounded knee cap nests over thigh knee.',
    },
    {
      id: 'arm_right_upper',
      name: 'Right Upper Arm',
      name_fa: 'بازوی راست',
      category: 'Arms',
      file: 'Arms/arm_right_upper.png',
      side: 'right',
      z_order: 17,
      pivot_normalized: { x: 0.50, y: 0.16 },
      parent_part: 'torso_jacket',
      connection_joint: 'shoulder_right',
      child_joints: [{ name: 'elbow_right', target_part: 'arm_right_forearm', normalized_pos: { x: 0.50, y: 0.84 } }],
      overlap_notes: 'Near-side leather sleeve upper arm with rounded shoulder cap and rounded elbow cap.',
    },
    {
      id: 'hand_right',
      name: 'Right Hand',
      name_fa: 'دست راست',
      category: 'Hands',
      file: 'Hands/hand_right.png',
      side: 'right',
      z_order: 18,
      pivot_normalized: { x: 0.18, y: 0.50 },
      parent_part: 'arm_right_forearm',
      connection_joint: 'wrist_right',
      child_joints: [],
      overlap_notes: 'Near-side gripping fist with rounded wrist overlap dome tucked inside right forearm cuff.',
    },
    {
      id: 'arm_right_forearm',
      name: 'Right Forearm',
      name_fa: 'ساعد راست',
      category: 'Arms',
      file: 'Arms/arm_right_forearm.png',
      side: 'right',
      z_order: 19,
      pivot_normalized: { x: 0.50, y: 0.15 },
      parent_part: 'arm_right_upper',
      connection_joint: 'elbow_right',
      child_joints: [{ name: 'wrist_right', target_part: 'hand_right', normalized_pos: { x: 0.50, y: 0.87 } }],
      overlap_notes: 'Near-side forearm layered over wrist dome of hand_right; rounded elbow cap overlaps upper arm.',
    },
  ];

  const partsMetadata = partDefs.map((def) => {
    const img = extracted[def.id];
    const pivotPx = {
      x: Math.round(img.width * def.pivot_normalized.x),
      y: Math.round(img.height * def.pivot_normalized.y),
    };
    const childJointsPx = def.child_joints.map((j) => ({
      name: j.name,
      target_part: j.target_part,
      normalized: j.normalized_pos,
      pixel: {
        x: Math.round(img.width * j.normalized_pos.x),
        y: Math.round(img.height * j.normalized_pos.y),
      },
    }));
    return {
      id: def.id,
      name: def.name,
      name_fa: def.name_fa,
      category: def.category,
      file: def.file,
      side: def.side,
      dimensions: { width: img.width, height: img.height },
      pivot: {
        normalized: def.pivot_normalized,
        pixel: pivotPx,
      },
      parent_part: def.parent_part,
      connection_joint: def.connection_joint,
      child_joints: childJointsPx,
      z_order: def.z_order,
      overlap_notes: def.overlap_notes,
    };
  });

  const metadataDoc = {
    character: 'Jamshid',
    character_fa: 'جمشید',
    style: '2D Side-View Cartoon Game Character (Hill Climb Racing Style)',
    orientation: 'right_facing',
    master_rig_height_px: 1024,
    total_parts: partsMetadata.length,
    format: 'PNG-32 (RGBA Transparent Background)',
    folder_structure: [
      'Head/',
      'Torso/',
      'Arms/',
      'Hands/',
      'Legs/',
      'Shoes/',
      'Preview/',
      'Metadata/',
    ],
    joint_hierarchy: [
      { joint: 'neck_base', from: 'torso_tshirt', to: 'neck' },
      { joint: 'head_pivot', from: 'neck', to: 'head_base' },
      { joint: 'shoulder_left', from: 'torso_jacket', to: 'arm_left_upper' },
      { joint: 'shoulder_right', from: 'torso_jacket', to: 'arm_right_upper' },
      { joint: 'elbow_left', from: 'arm_left_upper', to: 'arm_left_forearm' },
      { joint: 'elbow_right', from: 'arm_right_upper', to: 'arm_right_forearm' },
      { joint: 'wrist_left', from: 'arm_left_forearm', to: 'hand_left' },
      { joint: 'wrist_right', from: 'arm_right_forearm', to: 'hand_right' },
      { joint: 'waist', from: 'pelvis', to: 'torso_tshirt' },
      { joint: 'hip_left', from: 'pelvis', to: 'leg_left_thigh' },
      { joint: 'hip_right', from: 'pelvis', to: 'leg_right_thigh' },
      { joint: 'knee_left', from: 'leg_left_thigh', to: 'leg_left_shin' },
      { joint: 'knee_right', from: 'leg_right_thigh', to: 'leg_right_shin' },
      { joint: 'ankle_left', from: 'leg_left_shin', to: 'shoe_left' },
      { joint: 'ankle_right', from: 'leg_right_shin', to: 'shoe_right' },
    ],
    parts: partsMetadata,
  };

  const jsonString = JSON.stringify(metadataDoc, null, 2);
  for (const base of OUT_DIRS) {
    fs.writeFileSync(path.join(base, 'Metadata', 'jamshid_rig_metadata.json'), jsonString, 'utf8');
  }

  // === 8. PREVIEW SHEET (Preview/jamshid_parts_preview.png) ===
  // Clean organized studio contact sheet displaying all 19 independent parts side-by-side in 5x4 grid
  const sheetW = 2000;
  const sheetH = 1480;
  const cols = 5;
  const padX = 56;
  const headerH = 118;
  const cellW = Math.floor((sheetW - padX * 2) / cols);
  const cellH = 316;

  // Order parts cleanly by anatomy group for the preview contact sheet
  const previewOrder = [
    'head_base', 'hair', 'face', 'neck', 'torso_jacket',
    'torso_tshirt', 'pelvis', 'arm_right_upper', 'arm_right_forearm', 'hand_right',
    'arm_left_upper', 'arm_left_forearm', 'hand_left', 'leg_right_thigh', 'leg_right_shin',
    'shoe_right', 'leg_left_thigh', 'leg_left_shin', 'shoe_left',
  ];

  // Build clean dark-slate studio background SVG with subtle transparency-grid cell tiles and crisp labels
  const escXml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let cellsSvg = '';
  let pivotOverlaySvg = '';
  const composites = [];

  for (let idx = 0; idx < previewOrder.length; idx++) {
    const id = previewOrder[idx];
    const meta = partsMetadata.find((p) => p.id === id);
    const img = extracted[id];
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = padX + col * cellW;
    const cy = headerH + row * cellH;
    const cardW = cellW - 18;
    const cardH = cellH - 18;

    // Fit part inside preview box (cardW - 36 x cardH - 86) while maintaining clean proportional look
    const maxW = cardW - 44;
    const maxH = cardH - 92;
    const scale = Math.min(maxW / img.width, maxH / img.height, 0.72);
    const drawW = Math.max(1, Math.round(img.width * scale));
    const drawH = Math.max(1, Math.round(img.height * scale));
    const resizedBuf = await sharp(img.buffer).resize(drawW, drawH).png().toBuffer();

    const drawX = cx + Math.round((cardW - drawW) / 2);
    const drawY = cy + 20 + Math.round((maxH - drawH) / 2);
    composites.push({ input: resizedBuf, left: drawX, top: drawY });

    // Pivot dot on preview (subtle amber crosshair drawn above part)
    const pvx = drawX + Math.round(drawW * meta.pivot.normalized.x);
    const pvy = drawY + Math.round(drawH * meta.pivot.normalized.y);

    cellsSvg += `
      <rect x="${cx}" y="${cy}" width="${cardW}" height="${cardH}" rx="12" fill="#18202c" stroke="#2c3749" stroke-width="1.5"/>
      <rect x="${cx + 12}" y="${cy + 12}" width="${cardW - 24}" height="${cardH - 76}" rx="8" fill="url(#checker)" stroke="#232e3f" stroke-width="1"/>
      <text x="${cx + 16}" y="${cy + cardH - 36}" fill="#f1f5f9" font-family="DejaVu Sans, Arial, sans-serif" font-size="16" font-weight="700">${escXml(meta.name)}</text>
      <text x="${cx + 16}" y="${cy + cardH - 15}" fill="#94a3b8" font-family="DejaVu Sans Mono, monospace" font-size="12">${escXml(meta.file)}  •  ${img.width}×${img.height}  •  Z:${meta.z_order}</text>
    `;

    pivotOverlaySvg += `
      <circle cx="${pvx}" cy="${pvy}" r="5" fill="#0f151f" fill-opacity="0.55" stroke="#f59e0b" stroke-width="2"/>
      <line x1="${pvx - 9}" y1="${pvy}" x2="${pvx + 9}" y2="${pvy}" stroke="#f59e0b" stroke-width="1.6"/>
      <line x1="${pvx}" y1="${pvy - 9}" x2="${pvx}" y2="${pvy + 9}" stroke="#f59e0b" stroke-width="1.6"/>
    `;
  }

  // 20th summary card in bottom-right slot
  const sumCol = 4, sumRow = 3;
  const scx = padX + sumCol * cellW;
  const scy = headerH + sumRow * cellH;
  const scW = cellW - 18;
  const scH = cellH - 18;
  cellsSvg += `
    <rect x="${scx}" y="${scy}" width="${scW}" height="${scH}" rx="12" fill="#141b26" stroke="#334155" stroke-width="1.5"/>
    <text x="${scx + 24}" y="${scy + 48}" fill="#f59e0b" font-family="DejaVu Sans, Arial, sans-serif" font-size="15" font-weight="700">RIG ASSET SPECIFICATION</text>
    <text x="${scx + 24}" y="${scy + 84}" fill="#e2e8f0" font-family="DejaVu Sans, Arial, sans-serif" font-size="14">Character: Jamshid (Side-View)</text>
    <text x="${scx + 24}" y="${scy + 114}" fill="#cbd5e1" font-family="DejaVu Sans, Arial, sans-serif" font-size="14">Total Parts: 19 Independent PNGs</text>
    <text x="${scx + 24}" y="${scy + 144}" fill="#cbd5e1" font-family="DejaVu Sans, Arial, sans-serif" font-size="14">Background: 100% Alpha Transparent</text>
    <text x="${scx + 24}" y="${scy + 174}" fill="#cbd5e1" font-family="DejaVu Sans, Arial, sans-serif" font-size="14">Master Scale: 1024px Rig Height</text>
    <text x="${scx + 24}" y="${scy + 204}" fill="#cbd5e1" font-family="DejaVu Sans, Arial, sans-serif" font-size="14">Joints: 15 Standard Rig Connections</text>
    <text x="${scx + 24}" y="${scy + 244}" fill="#94a3b8" font-family="DejaVu Sans Mono, monospace" font-size="12">Metadata/jamshid_rig_metadata.json</text>
    <text x="${scx + 24}" y="${scy + 270}" fill="#f59e0b" font-family="DejaVu Sans, Arial, sans-serif" font-size="12">Amber crosshair = Pivot origin</text>
  `;

  const bgSvg = Buffer.from(`
    <svg width="${sheetW}" height="${sheetH}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <pattern id="checker" width="16" height="16" patternUnits="userSpaceOnUse">
          <rect width="16" height="16" fill="#232b38"/>
          <rect width="8" height="8" fill="#2b3545"/>
          <rect x="8" y="8" width="8" height="8" fill="#2b3545"/>
        </pattern>
      </defs>
      <rect width="${sheetW}" height="${sheetH}" fill="#0f151f"/>
      <text x="${padX}" y="58" fill="#f8fafc" font-family="DejaVu Sans, Arial, sans-serif" font-size="30" font-weight="700">Jamshid — 2D Rig-Ready Character Parts Sheet</text>
      <text x="${padX}" y="88" fill="#94a3b8" font-family="DejaVu Sans, Arial, sans-serif" font-size="15">19 Independent Transparent PNG-32 Assets  •  Uniform Outline Weight  •  Joint Overlap Prepared  •  Right-Facing Side View</text>
      ${cellsSvg}
    </svg>
  `);

  const overlaySvg = Buffer.from(`
    <svg width="${sheetW}" height="${sheetH}" xmlns="http://www.w3.org/2000/svg">
      ${pivotOverlaySvg}
    </svg>
  `);

  const previewBuf = await sharp(bgSvg)
    .composite([...composites, { input: overlaySvg, left: 0, top: 0 }])
    .png({ compressionLevel: 9 })
    .toBuffer();

  await savePart('Preview/jamshid_parts_preview.png', previewBuf);

  console.log('Successfully generated all 19 transparent PNGs, Preview sheet, and Rig Metadata JSON!');
  for (const p of partsMetadata) {
    console.log(`  [Z:${String(p.z_order).padStart(2, '0')}] ${p.file.padEnd(32)} ${p.dimensions.width}x${p.dimensions.height}  pivot=(${p.pivot.pixel.x},${p.pivot.pixel.y})`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
