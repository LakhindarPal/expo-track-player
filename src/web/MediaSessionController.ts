import type { RemoteControlConfig, Track } from "../types";
import type { InternalEventMap, InternalRemoteEventName } from "../types/events";

import {
  INTERNAL_REMOTE_BACKWARD,
  INTERNAL_REMOTE_FORWARD,
  INTERNAL_REMOTE_NEXT,
  INTERNAL_REMOTE_PAUSE,
  INTERNAL_REMOTE_PLAY,
  INTERNAL_REMOTE_PREVIOUS,
  INTERNAL_REMOTE_SEEK,
  INTERNAL_REMOTE_STOP,
} from "../types/events";
import { RemoteCommand } from "../types/options";

interface MediaSessionActions {
  play(): void;
  pause(): void;
  stop(): void;
  next(): void;
  previous(): void;
  seekTo(position: number): void;
  seekRelative(deltaSeconds: number): void;
  emit<K extends InternalRemoteEventName>(event: K, ...args: Parameters<InternalEventMap[K]>): void;
}

type SessionLike = Pick<MediaSession, "setActionHandler"> &
  Partial<Pick<MediaSession, "setPositionState">> & {
    metadata: MediaMetadata | MediaMetadataInit | null;
    playbackState: MediaSessionPlaybackState;
  };

const ALL_ACTIONS = [
  "play",
  "pause",
  "stop",
  "seekto",
  "seekforward",
  "seekbackward",
  "previoustrack",
  "nexttrack",
] as const;

function defaultSession(): SessionLike | null {
  return typeof navigator !== "undefined" && "mediaSession" in navigator
    ? (navigator.mediaSession as unknown as SessionLike)
    : null;
}

export class MediaSessionController {
  private lastCommands: RemoteControlConfig | null = null;
  private lastItem: Track | null = null;
  private hasReasserted = false;

  constructor(
    private actions: MediaSessionActions,
    private session: SessionLike | null = defaultSession(),
  ) {}

  setCommands(config: RemoteControlConfig): void {
    this.lastCommands = config;
    if (this.session == null) {
      return;
    }
    for (const action of ALL_ACTIONS) {
      this.setHandler(action, null);
    }

    const forwardInterval = Math.max(0.1, config?.forwardInterval ?? 10);
    const backwardInterval = Math.max(0.1, config?.backwardInterval ?? 10);
    const isLive = config?.isLiveStream ?? Boolean(this.lastItem?.isLive);
    const capabilities = config?.capabilities || [];

    for (const cmd of capabilities) {
      switch (cmd) {
        case RemoteCommand.PlayPause:
          this.setHandler("play", () => {
            this.actions.emit(INTERNAL_REMOTE_PLAY);
            this.actions.play();
          });
          this.setHandler("pause", () => {
            this.actions.emit(INTERNAL_REMOTE_PAUSE);
            this.actions.pause();
          });
          break;
        case RemoteCommand.Stop:
          this.setHandler("stop", () => {
            this.actions.emit(INTERNAL_REMOTE_STOP);
            this.actions.stop();
          });
          break;
        case RemoteCommand.Next:
          this.setHandler("nexttrack", () => {
            this.actions.emit(INTERNAL_REMOTE_NEXT);
            this.actions.next();
          });
          break;
        case RemoteCommand.Previous:
          this.setHandler("previoustrack", () => {
            this.actions.emit(INTERNAL_REMOTE_PREVIOUS);
            this.actions.previous();
          });
          break;
        case RemoteCommand.Seek:
          if (!isLive) {
            this.setHandler("seekto", (details) => {
              const position = Math.max(0, details?.seekTime ?? 0);
              this.actions.emit(INTERNAL_REMOTE_SEEK, { position });
              this.actions.seekTo(position);
            });
          }
          break;
        case RemoteCommand.JumpForward:
          if (!isLive) {
            this.setHandler("seekforward", (details) => {
              const interval = details?.seekOffset ?? forwardInterval;
              this.actions.emit(INTERNAL_REMOTE_FORWARD, { interval });
              this.actions.seekRelative(interval);
            });
          }
          break;
        case RemoteCommand.JumpBackward:
          if (!isLive) {
            this.setHandler("seekbackward", (details) => {
              const interval = details?.seekOffset ?? backwardInterval;
              this.actions.emit(INTERNAL_REMOTE_BACKWARD, { interval });
              this.actions.seekRelative(-interval);
            });
          }
          break;
        case RemoteCommand.Favorite:
          // W3C MediaSession has no standard favorite/like action; no-op on Web.
          break;
      }
    }
  }

  updateMetadata(item: Track | null): void {
    const prevLive = Boolean(this.lastItem?.isLive);
    this.lastItem = item;
    if (item != null && this.lastCommands && this.lastCommands.isLiveStream === undefined) {
      const nextLive = Boolean(item.isLive);
      if (prevLive !== nextLive) {
        this.setCommands(this.lastCommands);
      }
    }
    if (this.session == null) {
      return;
    }
    if (item == null) {
      this.session.metadata = null;
      return;
    }

    const artworkUrl =
      typeof item.artwork === "string" && item.artwork.trim().length > 0 ? item.artwork : undefined;
    const init: MediaMetadataInit = {
      title: item.title ?? "",
      artist: item.artist ?? "",
      album: item.album ?? "",
      artwork: artworkUrl != null ? [{ src: artworkUrl }] : [],
    };
    this.session.metadata = typeof MediaMetadata !== "undefined" ? new MediaMetadata(init) : init;
    if (item.isLive) {
      try {
        this.session.setPositionState?.();
      } catch {
        // Ignore browsers rejecting empty setPositionState
      }
    }
  }

  updatePlaybackState(state: MediaSessionPlaybackState): void {
    if (this.session) {
      this.session.playbackState = state;
    }
  }

  updatePositionState(p: { duration: number; position: number; playbackRate: number }): void {
    if (this.session?.setPositionState == null || this.lastItem?.isLive) {
      return;
    }
    if (!Number.isFinite(p.duration) || p.duration <= 0) {
      return;
    }
    try {
      this.session.setPositionState({
        duration: p.duration,
        position: Math.min(Math.max(0, p.position), p.duration),
        playbackRate: p.playbackRate || 1,
      });
    } catch {
      // Ignore setPositionState errors if position exceeds duration bounds
    }
  }

  /**
   * Reasserts commands & metadata once after playback starts (iOS Safari ignores MediaSession
   * configuration applied before audio output begins).
   */
  reassertOnce(): void {
    if (this.hasReasserted) {
      return;
    }
    this.hasReasserted = true;
    if (this.lastCommands) {
      this.setCommands(this.lastCommands);
    }
    if (this.lastItem) {
      this.updateMetadata(this.lastItem);
    }
  }

  destroy(): void {
    this.hasReasserted = false;
    this.lastCommands = null;
    this.lastItem = null;
    if (this.session == null) {
      return;
    }
    for (const action of ALL_ACTIONS) {
      this.setHandler(action, null);
    }
    this.session.metadata = null;
    this.session.playbackState = "none";
  }

  private setHandler(
    action: (typeof ALL_ACTIONS)[number],
    handler: ((details: MediaSessionActionDetails) => void) | null,
  ): void {
    try {
      this.session?.setActionHandler(action as MediaSessionAction, handler);
    } catch {
      // Ignore unsupported action handlers
    }
  }
}
