/**
 * Jamshid Character Dialogue & Reaction Manager for «جمشید موتوری».
 *
 * Responsibilities:
 * - Selects natural, non-repetitive Persian voice/text lines per game event.
 * - Enforces event priority so dramatic moments (crash, new record, upgrade) cleanly
 *   preempt lower-priority chatter (coin pickup, start), while preventing spam via
 *   per-event cooldowns and global minimum spacing.
 * - Guarantees only ONE active Jamshid utterance at a time (no overlapping speech!).
 * - Keeps UI speech bubble text and audio clip playback 100% synchronized.
 */

import {
  JAMSHID_DIALOGUES,
  type DialogueEventType,
  type JamshidDialogueLine,
} from '../i18n/strings';

export interface ActiveDialogue {
  instanceId: number;
  line: JamshidDialogueLine;
  priority: number;
  startedAtMs: number;
  expiresAtMs: number;
}

export interface DialogueTriggerOptions {
  /** Current timestamp in ms (injectable for deterministic unit testing). */
  nowMs?: number;
  /** Optional deterministic RNG in [0, 1) for unit tests. */
  random?: () => number;
}

const EVENT_PRIORITY: Record<DialogueEventType, number> = {
  coin: 10,
  start: 20,
  wheelie: 40,
  upgrade: 55,
  game_over: 65,
  record: 85,
  crash: 95,
};

/** Per-event minimum cooldown (ms) to keep dialogue natural and never annoying. */
const EVENT_COOLDOWN_MS: Record<DialogueEventType, number> = {
  coin: 9000,      // Occasional cheerful reaction, never on every coin!
  start: 4000,
  wheelie: 4500,
  upgrade: 1800,
  game_over: 2500,
  record: 5000,
  crash: 1800,
};

/** Display duration (ms) for Jamshid's visual speech bubble per event type. */
const EVENT_DURATION_MS: Record<DialogueEventType, number> = {
  coin: 2200,
  start: 2600,
  wheelie: 2500,
  upgrade: 2800,
  game_over: 3400,
  record: 3400,
  crash: 3000,
};

const GLOBAL_MIN_GAP_MS = 1400;

export class JamshidDialogueManager {
  private active: ActiveDialogue | null = null;
  private lastEventAt = new Map<DialogueEventType, number>();
  private lastLineId = new Map<DialogueEventType, string>();
  private lastAnyTriggerAt = -Infinity;
  private nextInstanceId = 1;
  private readonly listeners = new Set<(dialogue: ActiveDialogue | null) => void>();

  public subscribe(listener: (dialogue: ActiveDialogue | null) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) {
      fn(this.active);
    }
  }

  public getActive(nowMs = Date.now()): ActiveDialogue | null {
    if (this.active && nowMs >= this.active.expiresAtMs) {
      this.active = null;
      this.notify();
    }
    return this.active;
  }

  public clear(): void {
    if (this.active !== null) {
      this.active = null;
      this.notify();
    }
  }

  public resetSessionCooldowns(): void {
    this.lastEventAt.clear();
    this.lastAnyTriggerAt = -Infinity;
    this.clear();
  }

  /**
   * Attempts to trigger a Jamshid reaction for `event`.
   * Returns the activated `ActiveDialogue` if accepted, or `null` if suppressed by
   * cooldown, global rate-limiting, or a higher-priority active utterance.
   */
  public trigger(
    event: DialogueEventType,
    options?: DialogueTriggerOptions
  ): ActiveDialogue | null {
    const now = options?.nowMs ?? Date.now();
    const rand = options?.random ?? Math.random;
    const priority = EVENT_PRIORITY[event];

    // Expire stale active line if its duration elapsed
    if (this.active && now >= this.active.expiresAtMs) {
      this.active = null;
    }

    // Check per-event cooldown
    const lastForEvent = this.lastEventAt.get(event) ?? -Infinity;
    if (now - lastForEvent < EVENT_COOLDOWN_MS[event]) {
      return null;
    }

    // If another line is still active, only higher-priority events can interrupt it
    if (this.active && priority <= this.active.priority) {
      return null;
    }

    // Enforce global spacing for non-critical events so Jamshid never chatters nonstop
    const isUrgentInterrupt = priority >= EVENT_PRIORITY.record || priority >= EVENT_PRIORITY.upgrade;
    if (!isUrgentInterrupt && now - this.lastAnyTriggerAt < GLOBAL_MIN_GAP_MS) {
      return null;
    }

    const pool = JAMSHID_DIALOGUES[event];
    if (!pool || pool.length === 0) return null;

    // Non-repetitive selection: avoid picking the exact same line twice in a row
    const prevId = this.lastLineId.get(event);
    const candidates = pool.length > 1 ? pool.filter((l) => l.id !== prevId) : pool;
    const pickedIdx = Math.min(
      candidates.length - 1,
      Math.max(0, Math.floor(rand() * candidates.length))
    );
    const picked = candidates[pickedIdx];

    this.lastEventAt.set(event, now);
    this.lastLineId.set(event, picked.id);
    this.lastAnyTriggerAt = now;

    this.active = {
      instanceId: this.nextInstanceId++,
      line: picked,
      priority,
      startedAtMs: now,
      expiresAtMs: now + EVENT_DURATION_MS[event],
    };

    this.notify();
    return this.active;
  }
}

let sharedDialogueManager: JamshidDialogueManager | null = null;

export function getSharedDialogueManager(): JamshidDialogueManager {
  if (!sharedDialogueManager) {
    sharedDialogueManager = new JamshidDialogueManager();
  }
  return sharedDialogueManager;
}
