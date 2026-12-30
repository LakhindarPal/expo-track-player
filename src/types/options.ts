export interface Track {
  id: string;
  uri: string | number;
  headers?: Record<string, string>;
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string | number;
  duration?: number;
  isLive?: boolean;
  mimeType?: string;
  /** Optional Unix ms timestamp when `uri` expires. */
  expiresAt?: number;
  extras?: Record<string, unknown>;
}

export type AudioContentType = "music" | "speech";
export type AudioMixingMode = "exclusive" | "mix";
export type SleepTimerMode = "duration" | "tracks";

export interface SetupOptions {
  contentType?: AudioContentType;
  pauseOnDisconnect?: boolean;
  audioMixing?: AudioMixingMode;
  updateMetadataFromIcy?: boolean;
}

export interface SetQueueOptions {
  /** Canonical queue index to make active. Clamped to `[0, tracks.length - 1]`. */
  startIndex?: number;
  /** Whether to start playback immediately after setting the queue. Defaults to `false`. */
  startPlaying?: boolean;
}

export interface IcyMetadataEvent {
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string;
  url?: string;
  raw?: string;
}

export interface RemoteControlConfig {
  capabilities: RemoteCommand[];
  forwardInterval?: number;
  backwardInterval?: number;
  isLiveStream?: boolean;
}

export interface AudioMetadata {
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string | number;
}

export interface BrowseNode {
  id: string;
  title: string;
  subtitle?: string;
  artwork?: string | number;
  track?: Track;
  extras?: Record<string, unknown>;
  children?: BrowseNode[];
}

export interface Progress {
  position: number;
  buffered: number;
  duration: number;
}

export interface NowPlaying {
  index: number;
  track: Track | null;
}

export interface PlaybackSnapshot {
  version: 1;
  queue: Track[];
  playbackOrder: number[];
  currentIndex: number;
  currentTime: number;
  repeatMode: RepeatMode;
  shuffleMode: boolean;
  playbackSpeed: number;
  volume: number;
  savedAt: number;
}

export const PlaybackState = {
  Idle: "idle",
  Ready: "ready",
  Buffering: "buffering",
  Ended: "ended",
  Error: "error",
} as const;

export type PlaybackState = (typeof PlaybackState)[keyof typeof PlaybackState];

export const RepeatMode = {
  None: "none",
  Track: "track",
  Queue: "queue",
  Autoplay: "autoplay",
} as const;

export type RepeatMode = (typeof RepeatMode)[keyof typeof RepeatMode];

export const RemoteCommand = {
  PlayPause: "play-pause",
  Next: "next",
  Previous: "previous",
  Stop: "stop",
  Seek: "seek",
  JumpForward: "jump-forward",
  JumpBackward: "jump-backward",
} as const;

export type RemoteCommand = (typeof RemoteCommand)[keyof typeof RemoteCommand];

export type ErrorCode = "network" | "decoding" | "timeout" | "unknown";

export type TrackChangedReason =
  | "completed"
  | "skipped-next"
  | "skipped-previous"
  | "skipped-to"
  | "removed"
  | "replaced"
  | "moved"
  | "repeated"
  | "autoplay";

export type QueueChangedReason =
  | "add"
  | "insert"
  | "remove"
  | "replace"
  | "clear"
  | "move"
  | "reshuffle"
  | "autoplay";

export interface PlaybackStateChangedEvent {
  previousState: PlaybackState;
  currentState: PlaybackState;
}

export interface IsPlayingChangedEvent {
  isPlaying: boolean;
}

export interface MetadataChangedEvent {
  metadata: AudioMetadata;
}

export interface RepeatModeChangedEvent {
  previousMode: RepeatMode;
  currentMode: RepeatMode;
}

export interface ShuffleModeChangedEvent {
  previousEnabled: boolean;
  currentEnabled: boolean;
}

export interface PlaybackSpeedChangedEvent {
  previousSpeed: number;
  currentSpeed: number;
}

export interface VolumeChangedEvent {
  previousVolume: number;
  currentVolume: number;
}

export interface PlaybackErrorEvent {
  code: ErrorCode;
  message: string;
  trackIndex?: number;
  track?: Track;
}

export interface TrackChangedEvent {
  previousIndex: number;
  previousTrack: Track | null;
  currentIndex: number;
  currentTrack: Track | null;
  reason: TrackChangedReason;
}

export interface QueueChangedEvent {
  queue: Track[];
  playbackOrder: number[];
  reason: QueueChangedReason;
}

export interface PlaybackEndedEvent {
  lastIndex: number;
  lastTrack: Track | null;
}

export interface AutoplayTrackRequestedEvent {
  lastTrack: Track | null;
  queue: Track[];
  /**
   * Single-use, request-scoped callback to supply the recommended track
   * (or pass `null` to end playback normally when the queue finishes).
   */
  setAutoplayTrack: (track: Track | null) => void;
}

export interface RemoteSeekEvent {
  position: number;
}

export interface RemoteForwardEvent {
  interval: number;
}

export interface RemoteBackwardEvent {
  interval: number;
}

export type SleepTimerInput = { duration: number } | { afterTracks: number };

export type SleepTimerState =
  | { mode: "duration"; remainingSeconds: number }
  | { mode: "tracks"; remainingTracks: number };

export interface SleepTimerTriggeredEvent {
  mode: SleepTimerMode;
}

export type TrackSourceRequestedReason = "missing" | "expired" | "error";

export type TrackSourcePatch = Partial<Pick<Track, "uri" | "headers" | "mimeType" | "expiresAt">>;

export interface TrackSourceRequestedEvent {
  index: number;
  track: Track;
  reason: TrackSourceRequestedReason;
  error?: PlaybackErrorEvent;
  /**
   * Single-use, request-scoped resolver to supply a fresh source patch
   * (or pass `null` to fail/abort normally).
   */
  resolve: (source: TrackSourcePatch | null) => void;
}
