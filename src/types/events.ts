import type { EventSubscription, NativeModule } from "expo";

import type {
  AudioMetadata,
  BrowseNode,
  ErrorCode,
  IcyMetadataEvent,
  MetadataChangedEvent,
  PlaybackState,
  QueueChangedReason,
  RemoteBackwardEvent,
  RemoteControlConfig,
  RemoteForwardEvent,
  RemoteSeekEvent,
  RepeatMode,
  SetQueueOptions,
  SetupOptions,
  SleepTimerMode,
  Track,
  TrackChangedReason,
  TrackSourcePatch,
  TrackSourceRequestedReason,
} from "./options";

/** Public events emitted by {@link TrackPlayer.addEventListener}. */
export const Event = {
  /** Fired when the playback lifecycle state changes. */
  PlaybackStateChanged: "player-state-changed",
  /** Fired when active playback starts or stops (`isPlaying` toggles). */
  IsPlayingChanged: "is-playing-changed",
  /** Fired when the active track or its canonical queue index changes. */
  TrackChanged: "track-changed",
  /** Fired when playback finishes the last item in `playbackOrder`. */
  PlaybackEnded: "playback-ended",
  /** Fired when playback encounters a network, decoding, timeout, or unknown error. */
  PlaybackError: "playback-error",
  /** Fired whenever the logical queue or its playback order changes. */
  QueueChanged: "queue-changed",
  /** Fired when active display metadata updates (track switch, manual update, or ICY merge). */
  MetadataChanged: "metadata-changed",
  /** Fired when `repeatMode` changes. */
  RepeatModeChanged: "repeat-mode-changed",
  /** Fired when `shuffleMode` is toggled on or off. */
  ShuffleModeChanged: "shuffle-mode-changed",
  /** Fired when playback speed changes. */
  PlaybackSpeedChanged: "playback-speed-changed",
  /** Fired when output volume changes. */
  VolumeChanged: "volume-changed",
  /** Fired when live ICY/timed metadata is extracted from the active stream. */
  IcyMetadataReceived: "icy-metadata-received",
  /** Fired when a duration or track-count sleep timer expires and pauses playback. */
  SleepTimerTriggered: "sleep-timer-triggered",
  /** Fired in `RepeatMode.Autoplay` when entering the last track in `playbackOrder`. */
  AutoplayTrackRequested: "autoplay-track-requested",
  /** Fired when a track URI is missing, expiring/expired, or fails with a retryable auth/gone error. */
  TrackSourceRequested: "track-source-requested",

  /** Fired when the user triggers play from system/lock-screen/headphone controls. */
  RemotePlay: "remote-play",
  /** Fired when the user triggers pause from system/lock-screen/headphone controls. */
  RemotePause: "remote-pause",
  /** Fired when the user triggers next track from system/lock-screen/headphone controls. */
  RemoteNext: "remote-next",
  /** Fired when the user triggers previous track from system/lock-screen/headphone controls. */
  RemotePrevious: "remote-previous",
  /** Fired when the user scrubs to a position from system/lock-screen controls. */
  RemoteSeek: "remote-seek",
  /** Fired when the user triggers jump forward from system/lock-screen controls. */
  RemoteForward: "remote-jump-forward",
  /** Fired when the user triggers jump backward from system/lock-screen controls. */
  RemoteBackward: "remote-jump-backward",
  /** Fired when the user triggers stop from system/lock-screen controls. */
  RemoteStop: "remote-stop",
  /** Fired when the user taps the heart/favorite button from system media controls (Android notification/Auto/Wear, iOS CarPlay/Watch). */
  RemoteFavorite: "remote-favorite",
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
export const INTERNAL_REMOTE_FAVORITE = "remoteFavorite";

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
  mode: SleepTimerMode;
}

export interface InternalTrackSourceRequestedEvent {
  requestId: string;
  index: number;
  reason: TrackSourceRequestedReason;
  error?: InternalPlaybackErrorEvent;
}

export type InternalRemoteEventName =
  | typeof INTERNAL_REMOTE_PLAY
  | typeof INTERNAL_REMOTE_PAUSE
  | typeof INTERNAL_REMOTE_NEXT
  | typeof INTERNAL_REMOTE_PREVIOUS
  | typeof INTERNAL_REMOTE_SEEK
  | typeof INTERNAL_REMOTE_FORWARD
  | typeof INTERNAL_REMOTE_BACKWARD
  | typeof INTERNAL_REMOTE_STOP
  | typeof INTERNAL_REMOTE_FAVORITE;

export type InternalEventMap = {
  [INTERNAL_PROGRESS_UPDATE]: (event: InternalPlaybackProgressEvent) => void;
  [INTERNAL_STATE_CHANGED]: (event: InternalStateChangeEvent) => void;
  [INTERNAL_IS_PLAYING_CHANGED]: (event: InternalIsPlayingChangeEvent) => void;
  [INTERNAL_QUEUE_CHANGED]: (event: InternalQueueChangeEvent) => void;
  [INTERNAL_TRACK_CHANGED]: (event: InternalTrackChangeEvent) => void;
  [INTERNAL_PLAYBACK_ENDED]: (event: InternalPlaybackEndedEvent) => void;
  [INTERNAL_PLAYBACK_ERROR]: (event: InternalPlaybackErrorEvent) => void;
  [INTERNAL_SHUFFLE_MODE_CHANGED]: (event: InternalShuffleModeChangeEvent) => void;
  [INTERNAL_REPEAT_MODE_CHANGED]: (event: InternalRepeatModeChangeEvent) => void;
  [INTERNAL_VOLUME_CHANGED]: (event: InternalVolumeChangeEvent) => void;
  [INTERNAL_PLAYBACK_SPEED_CHANGED]: (event: InternalPlaybackSpeedChangeEvent) => void;
  [INTERNAL_METADATA_CHANGED]: (event: MetadataChangedEvent) => void;
  [INTERNAL_SLEEP_TIMER_CHANGED]: (event: InternalSleepTimerChangedEvent) => void;
  [INTERNAL_SLEEP_TIMER_COMPLETE]: (event: InternalSleepTimerCompleteEvent) => void;
  [INTERNAL_ICY_METADATA_RECEIVED]: (event: IcyMetadataEvent) => void;
  [INTERNAL_AUTOPLAY_TRACK_REQUESTED]: (event: InternalAutoplayTrackRequestedEvent) => void;
  [INTERNAL_AUTOPLAY_TRACK_CHANGED]: (event: InternalAutoplayTrackChangedEvent) => void;
  [INTERNAL_TRACK_SOURCE_REQUESTED]: (event: InternalTrackSourceRequestedEvent) => void;
  [INTERNAL_REMOTE_PLAY]: () => void;
  [INTERNAL_REMOTE_PAUSE]: () => void;
  [INTERNAL_REMOTE_NEXT]: () => void;
  [INTERNAL_REMOTE_PREVIOUS]: () => void;
  [INTERNAL_REMOTE_SEEK]: (event: RemoteSeekEvent) => void;
  [INTERNAL_REMOTE_FORWARD]: (event: RemoteForwardEvent) => void;
  [INTERNAL_REMOTE_BACKWARD]: (event: RemoteBackwardEvent) => void;
  [INTERNAL_REMOTE_STOP]: () => void;
  [INTERNAL_REMOTE_FAVORITE]: () => void;
};

export type InternalEventName = keyof InternalEventMap;

export interface NativeAudioModule extends NativeModule<InternalEventMap> {
  // Explicit overload required: expo-modules-core 58.2's NativeModule<TEventsMap> drops TEventsMap.
  addListener<K extends InternalEventName>(
    eventName: K,
    listener: InternalEventMap[K],
  ): EventSubscription;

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
