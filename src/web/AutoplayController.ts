import { RepeatMode, type Track } from "../types/options";

export type AutoplayState =
  | "inactive"
  | "requested"
  | "preloading"
  | "waiting-for-next"
  | "exhausted";

export interface AutoplayCallbacks {
  onRequestTrack(requestId: string, currentIndex: number): void;
  onPreload(track: Track): void;
  onCancelPreload(): void;
  onPromote(track: Track): void;
  onWaitingForNext(): void;
  onEndedWithoutTrack(): void;
  onTrackChanged?(track: Track | null): void;
}

const DEFAULT_WAIT_TIMEOUT_MS = 10_000;

/**
 * Pure state machine for `RepeatMode.Autoplay` recommendation requests,
 * preloading, cancellation, and manual `next()` wait/promote handling.
 */
export class AutoplayController {
  state: AutoplayState = "inactive";
  pendingTrack: Track | null = null;

  private activeRequestId: string | null = null;
  private lastRequestKey: string | null = null;
  private counter = 0;
  private waitTimeout: ReturnType<typeof setTimeout> | null = null;
  private hasEmittedTrack = false;

  constructor(
    private readonly callbacks: AutoplayCallbacks,
    private readonly waitTimeoutMs = DEFAULT_WAIT_TIMEOUT_MS,
  ) {}

  evaluate(params: {
    repeatMode: RepeatMode;
    currentIndex: number;
    currentTrack: Track | null;
    queueVersion: number;
    isLastInPlaybackOrder: boolean;
  }): void {
    const { repeatMode, currentIndex, currentTrack, queueVersion, isLastInPlaybackOrder } = params;
    if (repeatMode !== RepeatMode.Autoplay || currentIndex < 0 || !isLastInPlaybackOrder) {
      if (this.state !== "inactive") {
        this.cancel();
      }
      return;
    }

    const key = `${currentIndex}#${currentTrack?.id ?? currentTrack?.uri ?? ""}#${queueVersion}`;
    if (key === this.lastRequestKey && this.state !== "inactive") {
      return;
    }

    this.cancel();
    this.lastRequestKey = key;
    const requestId = `autoplay-${++this.counter}`;
    this.activeRequestId = requestId;
    this.state = "requested";
    this.callbacks.onRequestTrack(requestId, currentIndex);
  }

  setTrack(requestId: string, track: Track | null): void {
    if (requestId !== this.activeRequestId) {
      return;
    }
    const wasWaiting = this.state === "waiting-for-next";
    this.clearWaitTimeout();

    if (!track) {
      this.pendingTrack = null;
      this.activeRequestId = null;
      this.state = wasWaiting ? "inactive" : "exhausted";
      this.emitTrackChanged(null);
      if (wasWaiting) {
        this.callbacks.onEndedWithoutTrack();
      }
      return;
    }

    this.pendingTrack = track;
    this.activeRequestId = null;
    if (wasWaiting) {
      this.promote();
      return;
    }

    this.state = "preloading";
    this.emitTrackChanged(track);
    this.callbacks.onPreload(track);
  }

  onManualNext(): boolean {
    return this.promoteOrWait();
  }

  onQueueEnded(): boolean {
    return this.promoteOrWait();
  }

  private promoteOrWait(): boolean {
    if (this.state === "preloading" && this.pendingTrack) {
      this.promote();
      return true;
    }
    if (this.state === "requested") {
      this.state = "waiting-for-next";
      this.callbacks.onWaitingForNext();
      this.waitTimeout = setTimeout(() => {
        if (this.state === "waiting-for-next") {
          this.waitTimeout = null;
          this.activeRequestId = null;
          this.lastRequestKey = null;
          this.state = "inactive";
          this.emitTrackChanged(null);
          this.callbacks.onEndedWithoutTrack();
        }
      }, this.waitTimeoutMs);
      return true;
    }
    return this.state === "waiting-for-next";
  }

  cancel(): void {
    this.clearWaitTimeout();
    if (this.state === "preloading") {
      this.callbacks.onCancelPreload();
    }
    this.pendingTrack = null;
    this.activeRequestId = null;
    this.lastRequestKey = null;
    this.state = "inactive";
    this.emitTrackChanged(null);
  }

  private promote(): void {
    const track = this.pendingTrack;
    if (!track) {
      return;
    }
    this.clearWaitTimeout();
    this.pendingTrack = null;
    this.activeRequestId = null;
    this.lastRequestKey = null;
    this.state = "inactive";
    this.emitTrackChanged(null);
    this.callbacks.onPromote(track);
  }

  private emitTrackChanged(track: Track | null): void {
    if (track === null && !this.hasEmittedTrack) {
      return;
    }
    this.hasEmittedTrack = track !== null;
    this.callbacks.onTrackChanged?.(track);
  }

  private clearWaitTimeout(): void {
    if (this.waitTimeout) {
      clearTimeout(this.waitTimeout);
      this.waitTimeout = null;
    }
  }
}
