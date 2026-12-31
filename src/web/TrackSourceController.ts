import type {
  ErrorCode,
  Track,
  TrackSourcePatch,
  TrackSourceRequestedReason,
} from "../types/options";

export interface TrackSourceRequest {
  requestId: string;
  index: number;
  reason: TrackSourceRequestedReason;
  resumePosition: number;
  wasPlaying: boolean;
  error?: { code: ErrorCode; message: string };
}

export interface TrackSourceCallbacks {
  onRequest(request: TrackSourceRequest): void;
  onWaiting(): void;
  onResolved(request: TrackSourceRequest, patch: TrackSourcePatch): void;
  onFailed(request: TrackSourceRequest): void;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const EXPIRY_LEAD_MS = 10_000;

/**
 * Pure state machine for lazy/expiring `TrackSourceRequested` resolution.
 * Fires only when `uri` is missing, `expiresAt` is within 10s, or a single reactive retry runs.
 */
export class TrackSourceController {
  hasListener = false;
  pending: TrackSourceRequest | null = null;

  private counter = 0;
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private attemptedProactiveForKey: string | null = null;
  private attemptedErrorForKey: string | null = null;

  constructor(
    private readonly callbacks: TrackSourceCallbacks,
    private readonly timeoutMs = DEFAULT_TIMEOUT_MS,
  ) {}

  private trackKey(index: number, track?: Track | null): string {
    return track?.id ? `id:${track.id}` : `idx:${index}`;
  }

  needsProactiveRefresh(
    index: number,
    track: Track | null,
    nowMs = Date.now(),
  ): "missing" | "expired" | null {
    if (
      !this.hasListener ||
      !track ||
      this.attemptedProactiveForKey === this.trackKey(index, track)
    ) {
      return null;
    }
    if (track.uri == null || (typeof track.uri === "string" && track.uri.trim().length === 0)) {
      return "missing";
    }
    if (typeof track.expiresAt === "number" && Number.isFinite(track.expiresAt)) {
      if (nowMs >= track.expiresAt - EXPIRY_LEAD_MS) {
        return "expired";
      }
    }
    return null;
  }

  canRetryError(index: number, track?: Track | null): boolean {
    return (
      this.hasListener && index >= 0 && this.attemptedErrorForKey !== this.trackKey(index, track)
    );
  }

  request(params: Omit<TrackSourceRequest, "requestId"> & { track?: Track | null }): void {
    this.cancel();
    const requestId = `source-${++this.counter}`;
    const { track, ...rest } = params;
    const req: TrackSourceRequest = { ...rest, requestId };
    this.pending = req;
    const key = this.trackKey(params.index, track);
    if (params.reason === "error") {
      this.attemptedErrorForKey = key;
    } else {
      this.attemptedProactiveForKey = key;
    }
    this.callbacks.onWaiting();
    this.callbacks.onRequest(req);
    this.timeout = setTimeout(() => {
      if (this.pending?.requestId === requestId) {
        const failed = this.pending;
        this.clearPending();
        this.callbacks.onFailed(failed);
      }
    }, this.timeoutMs);
  }

  resolve(requestId: string, patch: TrackSourcePatch | null): void {
    if (!this.pending || this.pending.requestId !== requestId) {
      return;
    }
    const req = this.pending;
    this.clearPending();
    if (
      !patch ||
      (patch.uri !== undefined && (typeof patch.uri !== "string" || !patch.uri.trim()))
    ) {
      this.callbacks.onFailed(req);
      return;
    }
    this.callbacks.onResolved(req, patch);
  }

  cancel(): void {
    this.clearPending();
  }

  resetAttemptState(): void {
    this.attemptedProactiveForKey = null;
    this.attemptedErrorForKey = null;
  }

  resetProactiveAttempt(index: number, track?: Track | null): void {
    if (this.attemptedProactiveForKey === this.trackKey(index, track)) {
      this.attemptedProactiveForKey = null;
    }
  }

  private clearPending(): void {
    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = null;
    }
    this.pending = null;
  }
}
