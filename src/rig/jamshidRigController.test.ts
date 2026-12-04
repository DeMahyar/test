import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  JamshidRigController,
  clampJointAngle,
  lerpPose,
  resolveAttachments,
  solveForwardKinematics,
  validateRigIntegrity,
  type RigConfigDefinition,
  type SkeletonDefinition,
} from '../../Jamshid_Rig/Character_Controller/jamshidRigController';

const RIG_ROOT = path.join(process.cwd(), 'Jamshid_Rig');
const skeleton: SkeletonDefinition = JSON.parse(
  fs.readFileSync(path.join(RIG_ROOT, 'Skeleton/jamshid_skeleton.json'), 'utf8')
);
const config: RigConfigDefinition = JSON.parse(
  fs.readFileSync(path.join(RIG_ROOT, 'Rig_Config/jamshid_rig_config.json'), 'utf8')
);

test('Jamshid_Rig folder structure contains all required deliverables', () => {
  const expectedFiles = [
    'Skeleton/jamshid_skeleton.json',
    'Rig_Config/jamshid_rig_config.json',
    'Character_Controller/jamshidRigController.ts',
    'Preview/jamshid_rig_preview.html',
    'Metadata/jamshid_rig_bindings.json',
    'Metadata/jamshid_game_integration.json',
    'Documentation/JAMSHID_RIG_DOCUMENTATION.md',
  ];
  for (const rel of expectedFiles) {
    assert.equal(fs.existsSync(path.join(RIG_ROOT, rel)), true, `Missing ${rel}`);
    assert.equal(
      fs.existsSync(path.join(process.cwd(), 'public', 'Jamshid_Rig', rel)),
      true,
      `Missing public mirror ${rel}`
    );
  }
});

test('skeleton and rig configuration pass integrity validation with 17 bones, 19 PNG bindings, and 9 poses including motorcycle_riding', () => {
  const errors = validateRigIntegrity(skeleton, config);
  assert.deepEqual(errors, []);
  assert.equal(skeleton.bones.length, 17);
  assert.equal(config.attachments.length, 19);
  assert.equal(config.validation_poses.length, 9);

  const ridingPose = config.validation_poses.find((p) => p.id === 'motorcycle_riding');
  assert.ok(ridingPose, 'Missing Phase 3 motorcycle_riding pose');

  // Verify every attachment has a valid two-pass straddling renderPass and unmodified Stage-1 PNG
  const backSlots = config.attachments.filter((a) => a.renderPass === 'back');
  const frontSlots = config.attachments.filter((a) => a.renderPass === 'front');
  assert.equal(backSlots.length, 6, 'Expected 6 far-side back-pass limbs');
  assert.equal(frontSlots.length, 13, 'Expected 13 front-pass core/near parts');

  for (const att of config.attachments) {
    const pngPath = path.join(process.cwd(), 'Jamshid_Character_Assets', att.assetFile);
    assert.equal(fs.existsSync(pngPath), true, `Missing Stage-1 PNG: ${att.assetFile}`);
  }

  // Verify Phase 4 game integration JSON metadata integrity
  const integrationDoc = JSON.parse(
    fs.readFileSync(path.join(RIG_ROOT, 'Metadata/jamshid_game_integration.json'), 'utf8')
  );
  assert.equal(integrationDoc.assets.length, 19);
  assert.equal(integrationDoc.animation_states.length, 8);
});

test('Forward Kinematics propagates parent spine rotation to head and shoulders while preserving bone distances', () => {
  const ctrl = new JamshidRigController(skeleton, config);
  ctrl.applyPosePreset('natural_standing');
  const before = ctrl.evaluate().bones;

  const spineBefore = before.get('spine')!;
  const headBefore = before.get('head')!;
  const distBefore = Math.hypot(
    headBefore.worldPos.x - spineBefore.worldPos.x,
    headBefore.worldPos.y - spineBefore.worldPos.y
  );

  ctrl.setBoneAngle('spine', 35);
  const after = ctrl.evaluate().bones;
  const spineAfter = after.get('spine')!;
  const headAfter = after.get('head')!;
  const distAfter = Math.hypot(
    headAfter.worldPos.x - spineAfter.worldPos.x,
    headAfter.worldPos.y - spineAfter.worldPos.y
  );

  // Rigid bone chain length must stay invariant under rotation
  assert.ok(Math.abs(distAfter - distBefore) < 0.01, 'Spine-to-head distance drifted');
  // Rotating spine clockwise (+35 deg) shifts head forward (+X)
  assert.ok(headAfter.worldPos.x > headBefore.worldPos.x + 80, 'Head did not lean forward with spine');
  // Right elbow must also inherit spine rotation
  assert.ok(
    after.get('right_elbow')!.worldAngleDeg > before.get('right_elbow')!.worldAngleDeg + 20
  );
});

test('joint clamping prevents anatomical hyperextension and Z-order overrides reorder attachments', () => {
  assert.equal(clampJointAngle(180, { min: -138, max: 12 }), 12);
  assert.equal(clampJointAngle(-200, { min: -138, max: 12 }), -138);

  const ctrl = new JamshidRigController(skeleton, config);
  ctrl.setBoneAngle('right_knee', -90); // Should clamp to -8
  assert.equal(ctrl.pose.angles.right_knee, -8);

  ctrl.setSlotZOrder('arm_left_upper', 99);
  ctrl.toggleSlotVisibility('hair');
  const { bones } = ctrl.evaluate();
  const resolved = resolveAttachments(config, bones, ctrl.zOrderOverrides, ctrl.hiddenSlots);

  assert.equal(resolved[resolved.length - 1].slotId, 'arm_left_upper');
  const hair = resolved.find((r) => r.slotId === 'hair')!;
  assert.equal(hair.visible, false);
});

test('lerpPose smoothly interpolates between validation poses', () => {
  const standing = config.validation_poses[0];
  const kneesBent = config.validation_poses.find((p) => p.id === 'knees_bent')!;
  const mid = lerpPose(
    { rootOffset: standing.rootOffset, angles: standing.angles },
    { rootOffset: kneesBent.rootOffset, angles: kneesBent.angles },
    0.5
  );
  assert.ok(mid.angles.right_knee > standing.angles.right_knee);
  assert.ok(mid.angles.right_knee < kneesBent.angles.right_knee);
  assert.ok(mid.rootOffset.y > standing.rootOffset.y);
  assert.ok(mid.rootOffset.y < kneesBent.rootOffset.y);

  // Verify solveForwardKinematics handles all 8 poses cleanly without NaN
  for (const preset of config.validation_poses) {
    const solved = solveForwardKinematics(skeleton, {
      rootOffset: preset.rootOffset,
      angles: preset.angles,
    });
    for (const [, tr] of solved) {
      assert.equal(Number.isFinite(tr.worldPos.x), true);
      assert.equal(Number.isFinite(tr.worldPos.y), true);
      assert.equal(Number.isFinite(tr.worldAngleDeg), true);
    }
  }
});
