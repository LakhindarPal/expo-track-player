import type { ErrorCode } from "../../types/options";

export type EngineState = "idle" | "buffering" | "ready" | "playing" | "paused" | "ended" | "error";

interface HtmlAudioCallbacks {
  onStateChange(state: EngineState): void;
  onEnded(): void;
  onTimeUpdate(position: number, duration: number, bufferedPosition: number): void;
  onError(code: ErrorCode, message: string, mediaErrorCode?: number): void;
}

export const safeDuration = (duration: number): number =>
  Number.isFinite(duration) && duration > 0 ? duration : 0;

export function classifyMediaError(error: MediaError | null): ErrorCode {
  if (!error) {
    return "unknown";
  }
  switch (error.code) {
    case 2: // MEDIA_ERR_NETWORK
      return "network";
    case 3: // MEDIA_ERR_DECODE
    case 4: // MEDIA_ERR_SRC_NOT_SUPPORTED
      return "decoding";
    default:
      return "unknown";
  }
}

function hasErrorName(err: unknown, name: string): boolean {
  if (typeof DOMException !== "undefined" && err instanceof DOMException) {
    return err.name === name;
  }
  return Boolean(err && typeof err === "object" && (err as { name?: string }).name === name);
}

export function isAbortError(err: unknown): boolean {
  return hasErrorName(err, "AbortError");
}

export class HtmlAudioEngine {
  private audio: HTMLAudioElement | null = null;
  private preloadAudio: HTMLAudioElement | null = null;
  private preloadedUri: string | null = null;
  private volume = 1.0;
  private playbackRate = 1.0;
  private pendingSeekTime: number | null = null;
  private listeners: { event: string; handler: EventListener }[] = [];
  private loadToken = 0;
  private isDestroyed = false;

  constructor(private readonly callbacks: HtmlAudioCallbacks) {
    if (typeof window !== "undefined" && typeof Audio !== "undefined") {
      this.audio = new Audio();
      this.audio.preload = "auto";
      this.audio.preservesPitch = true;
      this.attachListeners(this.audio);
    }
  }

  get currentTime(): number {
    return this.audio?.currentTime ?? 0;
  }

  get duration(): number {
    return safeDuration(this.audio?.duration ?? 0);
  }

  private attachListeners(target: HTMLAudioElement): void {
    this.detachListeners(target);
    const bindings: [string, EventListener][] = [
      ["playing", () => this.callbacks.onStateChange("playing")],
      [
        "pause",
        () => {
          if (this.audio && !this.audio.ended) {
            this.callbacks.onStateChange("paused");
          }
        },
      ],
      ["waiting", () => this.callbacks.onStateChange("buffering")],
      ["canplay", () => this.callbacks.onStateChange("ready")],
      [
        "loadedmetadata",
        () => {
          if (!this.audio || this.pendingSeekTime === null) {
            return;
          }
          const target = this.pendingSeekTime;
          this.pendingSeekTime = null;
          try {
            this.audio.currentTime = target;
          } catch {
            // Ignore seek out of bounds errors
          }
        },
      ],
      [
        "ended",
        () => {
          this.callbacks.onStateChange("ended");
          this.callbacks.onEnded();
        },
      ],
      [
        "timeupdate",
        () => {
          if (!this.audio) {
            return;
          }
          const currentTime = this.audio.currentTime;
          const buffered = this.audio.buffered;
          let bufferedPosition = currentTime;
          if (buffered.length > 0) {
            let found = false;
            for (let i = 0; i < buffered.length; i++) {
              const start = buffered.start(i);
              const end = buffered.end(i);
              if (currentTime >= start && currentTime <= end) {
                bufferedPosition = end;
                found = true;
                break;
              }
            }
            if (!found) {
              bufferedPosition = buffered.end(buffered.length - 1);
            }
          }
          this.callbacks.onTimeUpdate(
            currentTime,
            safeDuration(this.audio.duration),
            Number.isFinite(bufferedPosition) ? bufferedPosition : currentTime,
          );
        },
      ],
      [
        "error",
        () => {
          if (this.audio) {
            this.emitElementError(this.audio);
          }
        },
      ],
    ];

    for (const [event, handler] of bindings) {
      target.addEventListener(event, handler);
      this.listeners.push({ event, handler });
    }
  }

  private detachListeners(target: HTMLAudioElement): void {
    for (const { event, handler } of this.listeners) {
      target.removeEventListener(event, handler);
    }
    this.listeners = [];
  }

  private emitElementError(el: HTMLAudioElement): void {
    const err = el.error ?? null;
    const message = err
      ? `Audio playback error code ${err.code}: ${err.message || "unknown"}`
      : "Playback error";
    this.callbacks.onError(classifyMediaError(err), message, err?.code);
  }

  private clearElementSource(el: HTMLAudioElement): void {
    el.pause();
    if (typeof el.removeAttribute === "function") {
      el.removeAttribute("src");
    }
    if (typeof el.load === "function") {
      el.load();
    }
  }

  load(uri: string, autoplay = false): void {
    if (!this.audio || this.isDestroyed) {
      return;
    }
    this.loadToken++;
    this.pendingSeekTime = null;

    if (this.preloadAudio && this.preloadedUri === uri) {
      this.detachListeners(this.audio);
      this.clearElementSource(this.audio);

      const promoted = this.preloadAudio;
      this.preloadAudio = null;
      this.preloadedUri = null;
      promoted.volume = this.volume;
      promoted.playbackRate = this.playbackRate;
      promoted.preservesPitch = true;

      this.audio = promoted;
      this.attachListeners(this.audio);
      if (promoted.error) {
        this.emitElementError(promoted);
        return;
      }
      if (promoted.readyState >= 3) {
        this.callbacks.onStateChange("ready");
      }
      if (autoplay) {
        this.play();
      }
      return;
    }

    this.audio.src = uri;
    this.audio.volume = this.volume;
    this.audio.playbackRate = this.playbackRate;
    this.audio.load();
    if (autoplay) {
      this.play();
    }
  }

  preload(uri: string): void {
    if (typeof window === "undefined" || typeof Audio === "undefined" || this.isDestroyed) {
      return;
    }
    if (!uri.trim()) {
      return;
    }
    if (this.preloadedUri === uri && this.preloadAudio) {
      return;
    }
    this.cancelPreload();
    const element = new Audio();
    element.preload = "auto";
    element.src = uri;
    element.load();
    this.preloadAudio = element;
    this.preloadedUri = uri;
  }

  cancelPreload(): void {
    if (this.preloadAudio) {
      this.clearElementSource(this.preloadAudio);
      this.preloadAudio = null;
    }
    this.preloadedUri = null;
  }

  play(): void {
    if (!this.audio || this.isDestroyed) {
      return;
    }
    const target = this.audio;
    const token = this.loadToken;
    const promise = target.play();
    if (promise !== undefined) {
      promise.catch((err: unknown) => {
        if (this.isDestroyed || this.audio !== target || this.loadToken !== token) {
          return;
        }
        // Defer NotSupportedError to the <audio> element's error event so
        // MediaError.code (e.g. 4) is preserved for TrackSourceRequested retry.
        if (isAbortError(err) || hasErrorName(err, "NotSupportedError")) {
          return;
        }
        const message = err instanceof Error ? err.message : String(err);
        this.callbacks.onError("unknown", `Play failure: ${message}`);
      });
    }
  }

  pause(): void {
    this.audio?.pause();
  }

  stop(): void {
    this.cancelPreload();
    this.pendingSeekTime = null;
    this.loadToken++;
    if (!this.audio) {
      return;
    }
    try {
      this.audio.currentTime = 0;
    } catch {
      // Ignore reset errors before metadata loads
    }
    this.clearElementSource(this.audio);
    this.callbacks.onStateChange("idle");
  }

  seekTo(seconds: number): void {
    if (!this.audio || !Number.isFinite(seconds)) {
      return;
    }
    const target = Math.max(0, seconds);
    // Setting currentTime before HAVE_METADATA is ignored or reset by browsers.
    if (this.audio.readyState < 1) {
      this.pendingSeekTime = target;
      return;
    }
    this.pendingSeekTime = null;
    try {
      this.audio.currentTime = target;
    } catch {
      // Ignore seek out of bounds errors
    }
  }

  setVolume(volume: number): void {
    if (!Number.isFinite(volume)) {
      return;
    }
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.audio) {
      this.audio.volume = this.volume;
    }
  }

  setPlaybackSpeed(speed: number): void {
    if (!Number.isFinite(speed)) {
      return;
    }
    this.playbackRate = Math.max(0.1, Math.min(2.0, speed));
    if (this.audio) {
      this.audio.playbackRate = this.playbackRate;
    }
  }

  destroy(): void {
    this.isDestroyed = true;
    this.loadToken++;
    this.cancelPreload();
    this.pendingSeekTime = null;
    if (!this.audio) {
      return;
    }
    this.detachListeners(this.audio);
    this.clearElementSource(this.audio);
    this.audio = null;
  }
}
