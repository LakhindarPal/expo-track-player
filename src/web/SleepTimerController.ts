import type { InternalSleepTimerState } from "../types/events";
import type { SleepTimerMode } from "../types/options";

export interface SleepTimerCallbacks {
  onPause(): void;
  onStateChanged(timer: InternalSleepTimerState | null): void;
  onTriggered(mode: SleepTimerMode): void;
}

const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Pure controller managing mutually exclusive duration (wall-clock) and
 * afterTracks sleep timers on Web.
 */
export class SleepTimerController {
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private state: InternalSleepTimerState | null = null;

  constructor(
    private readonly callbacks: SleepTimerCallbacks,
    private readonly now: () => number = () => Date.now(),
  ) {}

  get currentState(): InternalSleepTimerState | null {
    return this.state;
  }

  get remainingTracks(): number | null {
    return this.state?.mode === "tracks" ? this.state.remainingTracks : null;
  }

  startDuration(durationSeconds: number): void {
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      this.clear();
      return;
    }
    this.cancelTimeoutOnly();
    const durationMs = durationSeconds * 1000;
    const endTimestamp = this.now() + durationMs;
    this.state = { mode: "duration", endTimestamp };
    this.callbacks.onStateChanged(this.state);
    this.scheduleChunk(durationMs, endTimestamp);
  }

  private scheduleChunk(remainingMs: number, endTimestamp: number): void {
    if (remainingMs <= 0) {
      this.fireDurationExpiry();
      return;
    }
    const delay = Math.min(remainingMs, MAX_TIMEOUT_MS);
    const chunkStart = this.now();
    this.timeout = setTimeout(() => {
      this.timeout = null;
      if (this.state?.mode !== "duration" || this.state.endTimestamp !== endTimestamp) {
        return;
      }
      if (delay >= remainingMs && remainingMs <= MAX_TIMEOUT_MS) {
        this.fireDurationExpiry();
        return;
      }
      const elapsed = Math.max(delay, this.now() - chunkStart);
      this.scheduleChunk(Math.max(0, remainingMs - elapsed), endTimestamp);
    }, delay);
  }

  private fireDurationExpiry(): void {
    this.timeout = null;
    this.state = null;
    this.callbacks.onStateChanged(null);
    this.callbacks.onPause();
    this.callbacks.onTriggered("duration");
  }

  startTracks(count: number): void {
    if (!Number.isFinite(count) || Math.floor(count) < 1) {
      this.clear();
      return;
    }
    this.cancelTimeoutOnly();
    const remainingTracks = Math.floor(count);
    this.state = { mode: "tracks", remainingTracks };
    this.callbacks.onStateChanged(this.state);
  }

  /**
   * Called on natural track completion BEFORE advancing, repeating, or promoting autoplay.
   * Returns `true` when the timer triggered and paused playback (caller must stop advancing).
   */
  onTrackCompleted(hasNextOrRepeat: boolean): boolean {
    if (this.state?.mode !== "tracks") {
      return false;
    }
    const nextRemaining = this.state.remainingTracks - 1;
    if (nextRemaining <= 0) {
      this.state = null;
      this.callbacks.onStateChanged(null);
      this.callbacks.onPause();
      this.callbacks.onTriggered("tracks");
      return true;
    }
    if (!hasNextOrRepeat) {
      this.state = null;
      this.callbacks.onStateChanged(null);
      return false;
    }
    this.state = { mode: "tracks", remainingTracks: nextRemaining };
    this.callbacks.onStateChanged(this.state);
    return false;
  }

  clear(): void {
    this.cancelTimeoutOnly();
    if (this.state === null) {
      return;
    }
    this.state = null;
    this.callbacks.onStateChanged(null);
  }

  private cancelTimeoutOnly(): void {
    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = null;
    }
  }
}
