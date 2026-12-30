import type { NativeModule } from "expo";
import type { EventSubscription } from "expo-modules-core";

import type {
  AudioMetadata,
  BrowseNode,
  ErrorCode,
  PlaybackState,
  QueueChangedReason,
  RemoteControlConfig,
  RepeatMode,
  SetQueueOptions,
  SetupOptions,
  Track,
  TrackChangedReason,
  TrackSourcePatch,
  TrackSourceRequestedReason,
} from "./options";

/**
 * Enum of all public events emitted by expo-track-player.
 */
export const Event = {
  PlaybackStateChanged: "player-state-changed",
  IsPlayingChanged: "is-playing-changed",
  TrackChanged: "track-changed",
  PlaybackEnded: "playback-ended",
  PlaybackError: "playback-error",
  QueueChanged: "queue-changed",
  MetadataChanged: "metadata-changed",
  RepeatModeChanged: "repeat-mode-changed",
  ShuffleModeChanged: "shuffle-mode-changed",
  PlaybackSpeedChanged: "playback-speed-changed",
  VolumeChanged: "volume-changed",
  IcyMetadataReceived: "icy-metadata-received",
  SleepTimerTriggered: "sleep-timer-triggered",
  AutoplayTrackRequested: "autoplay-track-requested",
  TrackSourceRequested: "track-source-requested",

  RemotePlay: "remote-play",
  RemotePause: "remote-pause",
  RemoteNext: "remote-next",
  RemotePrevious: "remote-previous",
  RemoteSeek: "remote-seek",
  RemoteForward: "remote-jump-forward",
  RemoteBackward: "remote-jump-backward",
  RemoteStop: "remote-stop",
} as const;

export type Event = (typeof Event)[keyof typeof Event];

// Canonical internal native event names shared by Android, iOS, and Web
export const INTERNAL_PROGRESS_UPDATE = "playbackProgress";
export const INTERNAL_STATE_CHANGED = "playbackStateChanged";
export const INTERNAL_IS_PLAYING_CHANGED = "isPlayingChanged";
export const INTERNAL_QUEUE_CHANGED = "queueChanged";
export const INTERNAL_TRACK_CHANGED = "trackChanged";
export const INTERNAL_PLAYBACK_ENDED = "playbackEnded";
export const INTERNAL_PLAYBACK_ERROR = "playbackError";
export const INTERNAL_SHUFFLE_MODE_CHANGED = "shuffleModeChanged";
export const INTERNAL_REPEAT_MODE_CHANGED = "repeatModeChanged";
export const INTERNAL_VOLUME_CHANGED = "volumeChanged";
export const INTERNAL_PLAYBACK_SPEED_CHANGED = "playbackSpeedChanged";
export const INTERNAL_METADATA_CHANGED = "metadataChanged";
export const INTERNAL_SLEEP_TIMER_COMPLETE = "sleepTimerComplete";
export const INTERNAL_SLEEP_TIMER_CHANGED = "sleepTimerChanged";
export const INTERNAL_ICY_METADATA_RECEIVED = "icyMetadataReceived";
export const INTERNAL_AUTOPLAY_TRACK_REQUESTED = "autoplayTrackRequested";
export const INTERNAL_AUTOPLAY_TRACK_CHANGED = "autoplayTrackChanged";
export const INTERNAL_TRACK_SOURCE_REQUESTED = "trackSourceRequested";

export const INTERNAL_REMOTE_PLAY = "remotePlay";
export const INTERNAL_REMOTE_PAUSE = "remotePause";
export const INTERNAL_REMOTE_NEXT = "remoteNext";
export const INTERNAL_REMOTE_PREVIOUS = "remotePrevious";
export const INTERNAL_REMOTE_SEEK = "remoteSeek";
export const INTERNAL_REMOTE_FORWARD = "remoteForward";
export const INTERNAL_REMOTE_BACKWARD = "remoteBackward";
export const INTERNAL_REMOTE_STOP = "remoteStop";

export interface InternalStateChangeEvent {
  state: PlaybackState;
  error?: string;
}

export interface InternalIsPlayingChangeEvent {
  isPlaying: boolean;
}

export interface InternalPlaybackErrorEvent {
  code?: ErrorCode;
  message: string;
  trackIndex?: number;
}

export interface InternalTrackChangeEvent {
  track: number;
  reason?: TrackChangedReason;
}

export interface InternalQueueChangeEvent {
  tracks: Track[];
  playbackOrder?: number[];
  reason?: QueueChangedReason;
  /** Canonical active index after the mutation (-1 when empty). Keeps store atomic. */
  currentIndex?: number;
}

export interface InternalPlaybackEndedEvent {
  track: number;
}

export interface InternalRepeatModeChangeEvent {
  repeatMode: RepeatMode;
}

export interface InternalVolumeChangeEvent {
  volume: number;
}

export interface InternalPlaybackSpeedChangeEvent {
  speed: number;
}

export interface InternalPlaybackProgressEvent {
  position: number;
  bufferedPosition: number;
  duration: number;
}

export interface InternalShuffleModeChangeEvent {
  isShuffleEnabled: boolean;
  playbackOrder: number[];
}

export interface InternalAutoplayTrackRequestedEvent {
  requestId: string;
  currentIndex: number;
}

export interface InternalAutoplayTrackChangedEvent {
  track: Track | null;
}

export type InternalSleepTimerState =
  | { mode: "duration"; endTimestamp: number }
  | { mode: "tracks"; remainingTracks: number };

export interface InternalSleepTimerChangedEvent {
  timer: InternalSleepTimerState | null;
}

export interface InternalSleepTimerCompleteEvent {
  mode: "duration" | "tracks";
}

export interface InternalTrackSourceRequestedEvent {
  requestId: string;
  index: number;
  reason: TrackSourceRequestedReason;
  error?: InternalPlaybackErrorEvent;
}

export interface NativeAudioModule extends NativeModule<
  Record<string, (...args: unknown[]) => void>
> {
  addListener<T = unknown>(eventName: string, listener: (event: T) => void): EventSubscription;
  removeListeners(count: number): void;

  setup(options?: SetupOptions): Promise<void>;

  play(): void;
  pause(): void;
  stop(): void;
  next(): void;
  previous(): void;
  seekTo(seconds: number): void;
  skipTo(index: number): void;

  addTracks(sources: Track[]): void;
  addTrack(source: Track): void;
  insertTracks(index: number, sources: Track[]): void;
  insertTrack(index: number, source: Track): void;
  removeTrack(index: number): void;
  removeTracks(fromIndex: number, toIndex: number): void;
  replaceTrack(index: number, source: Track): void;
  replaceTracks(fromIndex: number, toIndex: number, sources: Track[]): void;
  moveTrack(fromIndex: number, toIndex: number): void;
  reshuffle(order?: number[]): void;
  setQueue(sources: Track[], options?: SetQueueOptions): void;
  clearQueue(): void;

  setVolume(volume: number): void;
  setPlaybackSpeed(speed: number): void;
  setRepeatMode(mode: RepeatMode): void;
  setShuffleMode(enabled: boolean): void;

  setRemoteControls(options: RemoteControlConfig): void;
  updateMetadata(metadata: AudioMetadata): void;
  setBrowseTree(tree: BrowseNode[]): void;

  setSleepTimer(durationSeconds: number): void;
  setSleepTimerTracks(count: number): void;
  clearSleepTimer(): void;

  /**
   * Internal bridge method invoked only from the request-scoped closure
   * emitted with `AutoplayTrackRequested`. Not exposed on `TrackPlayer`.
   */
  setAutoplayTrack(requestId: string, track: Track | null): void;

  /**
   * Internal bridge methods for `Event.TrackSourceRequested`. Not exposed on `TrackPlayer`.
   */
  setTrackSourceListenerEnabled(enabled: boolean): void;
  resolveTrackSource(requestId: string, source: TrackSourcePatch | null): void;
}
