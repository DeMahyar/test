import test from 'node:test';
import assert from 'node:assert/strict';
import { JamshidDialogueManager } from './dialogueSystem';

test('JamshidDialogueManager avoids repeating the same line consecutively', () => {
  const dm = new JamshidDialogueManager();
  const first = dm.trigger('wheelie', { nowMs: 1000, random: () => 0 });
  assert.ok(first);
  // Advance past cooldown and expiration
  const second = dm.trigger('wheelie', { nowMs: 10000, random: () => 0 });
  assert.ok(second);
  assert.notEqual(first.line.id, second.line.id, 'must not repeat the same line back-to-back');
});

test('JamshidDialogueManager enforces cooldowns and priority preemption', () => {
  const dm = new JamshidDialogueManager();
  const coin = dm.trigger('coin', { nowMs: 1000, random: () => 0.1 });
  assert.ok(coin, 'first coin dialogue triggers cleanly');

  // Second coin inside 9s cooldown is suppressed
  const coinSpam = dm.trigger('coin', { nowMs: 4000, random: () => 0.5 });
  assert.equal(coinSpam, null, 'coin dialogue respects cooldown');

  // Crash (higher priority) immediately interrupts active coin dialogue
  const crash = dm.trigger('crash', { nowMs: 1500, random: () => 0.2 });
  assert.ok(crash, 'crash preempts lower-priority active dialogue');
  assert.equal(dm.getActive(1600)?.line.id, crash.line.id);

  // Lower-priority wheelie cannot interrupt active crash dialogue
  const blocked = dm.trigger('wheelie', { nowMs: 1800, random: () => 0.4 });
  assert.equal(blocked, null, 'lower-priority event cannot interrupt crash');
});

test('JamshidDialogueManager expires dialogue cleanly after its duration', () => {
  const dm = new JamshidDialogueManager();
  const start = dm.trigger('start', { nowMs: 5000, random: () => 0 });
  assert.ok(start);
  assert.ok(dm.getActive(6000) !== null);
  assert.equal(dm.getActive(9000), null, 'dialogue clears after expiration window');
});
