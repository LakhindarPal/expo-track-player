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
  private attemptedProactiveForIndex: number | null = null;
  private attemptedErrorForIndex: number | null = null;

  constructor(
    private readonly callbacks: TrackSourceCallbacks,
    private readonly timeoutMs = DEFAULT_TIMEOUT_MS,
  ) {}

  needsProactiveRefresh(
    index: number,
    track: Track | null,
    nowMs = Date.now(),
  ): "missing" | "expired" | null {
    if (!this.hasListener || !track || this.attemptedProactiveForIndex === index) {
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

  canRetryError(index: number): boolean {
    return this.hasListener && index >= 0 && this.attemptedErrorForIndex !== index;
  }

  request(params: Omit<TrackSourceRequest, "requestId">): void {
    this.cancel();
    const requestId = `source-${++this.counter}`;
    const req: TrackSourceRequest = { ...params, requestId };
    this.pending = req;
    if (params.reason === "error") {
      this.attemptedErrorForIndex = params.index;
    } else {
      this.attemptedProactiveForIndex = params.index;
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
    if (!patch || (patch.uri != null && typeof patch.uri === "string" && !patch.uri.trim())) {
      this.callbacks.onFailed(req);
      return;
    }
    this.callbacks.onResolved(req, patch);
  }

  cancel(): void {
    this.clearPending();
  }

  resetAttemptState(): void {
    this.attemptedProactiveForIndex = null;
    this.attemptedErrorForIndex = null;
  }

  private clearPending(): void {
    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = null;
    }
    this.pending = null;
  }
}
