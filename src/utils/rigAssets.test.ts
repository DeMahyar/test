import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  filterAndSortParts,
  getCategoryCounts,
  validateRigMetadata,
  type RigMetadataDocument,
} from './rigAssets';

const ASSET_ROOT = path.join(process.cwd(), 'Jamshid_Character_Assets');
const PUBLIC_ASSET_ROOT = path.join(process.cwd(), 'public', 'Jamshid_Character_Assets');
const META_PATH = path.join(ASSET_ROOT, 'Metadata', 'jamshid_rig_metadata.json');

const metadataDoc: RigMetadataDocument = JSON.parse(fs.readFileSync(META_PATH, 'utf8'));

test('Jamshid_Character_Assets folder structure matches required specification', () => {
  const requiredDirs = ['Head', 'Torso', 'Arms', 'Hands', 'Legs', 'Shoes', 'Preview', 'Metadata'];
  for (const dir of requiredDirs) {
    assert.equal(fs.existsSync(path.join(ASSET_ROOT, dir)), true, `Missing root dir: ${dir}`);
    assert.equal(fs.existsSync(path.join(PUBLIC_ASSET_ROOT, dir)), true, `Missing public dir: ${dir}`);
  }
  assert.equal(fs.existsSync(path.join(ASSET_ROOT, 'Preview', 'jamshid_parts_preview.png')), true);
  assert.equal(fs.existsSync(path.join(PUBLIC_ASSET_ROOT, 'Preview', 'jamshid_parts_preview.png')), true);
});

test('rig metadata validates cleanly with all 19 parts and 15 joint hierarchy edges', () => {
  const errors = validateRigMetadata(metadataDoc);
  assert.deepEqual(errors, []);
  assert.equal(metadataDoc.total_parts, 19);
  assert.equal(metadataDoc.joint_hierarchy.length, 15);
});

test('every PNG asset exists on disk, has RGBA transparency, and matches JSON dimensions', async () => {
  for (const part of metadataDoc.parts) {
    const absPath = path.join(ASSET_ROOT, part.file);
    const pubPath = path.join(PUBLIC_ASSET_ROOT, part.file);
    assert.equal(fs.existsSync(absPath), true, `Missing PNG: ${part.file}`);
    assert.equal(fs.existsSync(pubPath), true, `Missing public PNG: ${part.file}`);

    const meta = await sharp(absPath).metadata();
    assert.equal(meta.format, 'png', `${part.file} must be PNG`);
    assert.equal(meta.channels, 4, `${part.file} must have 4 RGBA channels`);
    assert.equal(meta.width, part.dimensions.width, `${part.file} width mismatch`);
    assert.equal(meta.height, part.dimensions.height, `${part.file} height mismatch`);

    // Verify top-left corner pixel is genuinely transparent (alpha = 0)
    const corner = await sharp(absPath).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
    assert.equal(corner[3], 0, `${part.file} background corner must be transparent`);
  }
});

test('category counts and filtering/sorting utilities behave deterministically', () => {
  const counts = getCategoryCounts(metadataDoc.parts);
  assert.equal(counts.All, 19);
  assert.equal(counts.Head, 4);
  assert.equal(counts.Torso, 2);
  assert.equal(counts.Arms, 4);
  assert.equal(counts.Hands, 2);
  assert.equal(counts.Legs, 5);
  assert.equal(counts.Shoes, 2);

  const armsOnly = filterAndSortParts(metadataDoc.parts, 'Arms', '', 'z_order');
  assert.equal(armsOnly.length, 4);
  assert.ok(armsOnly[0].z_order < armsOnly[3].z_order);

  const searchJacket = filterAndSortParts(metadataDoc.parts, 'All', 'کاپشن', 'anatomy');
  assert.equal(searchJacket.length, 1);
  assert.equal(searchJacket[0].id, 'torso_jacket');

  const emptySearch = filterAndSortParts(metadataDoc.parts, 'Shoes', 'helmet', 'anatomy');
  assert.equal(emptySearch.length, 0);
});
