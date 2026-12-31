/** A playable audio item in the queue. */
export interface Track {
  /** Stable unique identifier for the track. */
  id: string;
  /** Audio URL, local file path, or static `require(...)` asset module ID. May be `""` when resolved lazily via `Event.TrackSourceRequested`. */
  uri: string | number;
  /** Custom HTTP request headers scoped to this track (e.g. `Authorization`). */
  headers?: Record<string, string>;
  /** Track title shown in lock-screen controls, notifications, and car integrations. */
  title?: string;
  /** Artist or creator name. */
  artist?: string;
  /** Album or collection name. */
  album?: string;
  /** Artwork URL or static `require(...)` image asset module ID. */
  artwork?: string | number;
  /** Optional known duration in seconds (used as a fallback before media metadata loads). */
  duration?: number;
  /** Set `true` for live streams (enables ICY metadata extraction when configured and disables seeking in system controls). */
  isLive?: boolean;
  /** Whether the track is marked as a favorite (drives the heart button in Android/iOS system controls when `RemoteCommand.Favorite` is enabled). */
  isFavorite?: boolean;
  /** Explicit MIME type hint (e.g. `"audio/mpeg"`, `"application/x-mpegURL"`). */
  mimeType?: string;
  /** Optional Unix timestamp in milliseconds when `uri` expires (triggers proactive refresh within 10s when a `TrackSourceRequested` listener is attached). */
  expiresAt?: number;
  /** Arbitrary app-specific metadata preserved across queue events and snapshots. */
  extras?: Record<string, unknown>;
}

/** Audio content hint used to configure platform audio attributes/session mode. */
export type AudioContentType = "music" | "speech";
/** Audio focus / mixing behavior with other apps playing audio. */
export type AudioMixingMode = "exclusive" | "mix";
/** Active sleep timer countdown mode. */
export type SleepTimerMode = "duration" | "tracks";

/** Configuration passed to {@link TrackPlayer.setup}. */
export interface SetupOptions {
  /** Hints whether audio is music or spoken word. Defaults to `"music"`. */
  contentType?: AudioContentType;
  /** Pause automatically when headphones or Bluetooth audio disconnect. Defaults to `true`. */
  pauseOnDisconnect?: boolean;
  /** `"exclusive"` requests audio focus / interrupts other apps; `"mix"` mixes with other audio. Defaults to `"exclusive"`. */
  audioMixing?: AudioMixingMode;
  /** Automatically merge incoming ICY stream metadata into the active track's displayed metadata. Defaults to `false`. */
  updateMetadataFromIcy?: boolean;
}

/** Options for {@link TrackPlayer.setQueue}. */
export interface SetQueueOptions {
  /** Canonical queue index to make active. Clamped to `[0, tracks.length - 1]`. */
  startIndex?: number;
  /** Whether to start playback immediately after setting the queue. Defaults to `false`. */
  startPlaying?: boolean;
}

/** Metadata parsed from a live ICY/timed metadata frame. */
export interface IcyMetadataEvent {
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string;
  url?: string;
  /** Raw unparsed metadata payload when available. */
  raw?: string;
}

/** Configuration for lock-screen, notification, and headphone remote controls. */
export interface RemoteControlConfig {
  /** Remote transport commands to expose in system media controls. */
  capabilities: RemoteCommand[];
  /** Forward jump interval in seconds for `RemoteCommand.JumpForward`. Defaults to `10`. */
  forwardInterval?: number;
  /** Backward jump interval in seconds for `RemoteCommand.JumpBackward`. Defaults to `10`. */
  backwardInterval?: number;
  /** Marks the active item as a live stream, disabling seeking controls in system UI. */
  isLiveStream?: boolean;
}

/** Metadata fields displayed in system media controls and `useNowPlaying().track`. */
export interface AudioMetadata {
  title?: string;
  artist?: string;
  album?: string;
  /** Artwork URL or static `require(...)` image asset module ID. */
  artwork?: string | number;
  /** Updates the favorite/heart state in Android/iOS system controls when `RemoteCommand.Favorite` is enabled. */
  isFavorite?: boolean;
}

/** Node in the hierarchical media browse tree for Android Auto and CarPlay. */
export interface BrowseNode {
  /** Unique node identifier within the browse tree. */
  id: string;
  /** Primary display title. */
  title: string;
  /** Optional secondary subtitle text. */
  subtitle?: string;
  /** Optional artwork URL or static `require(...)` image asset module ID. */
  artwork?: string | number;
  /** Playable track for leaf nodes. Selecting a leaf queues its playable siblings starting at this node. */
  track?: Track;
  /** Arbitrary app-specific metadata attached to this node. */
  extras?: Record<string, unknown>;
  /** Nested child nodes for browsable folders/collections. */
  children?: BrowseNode[];
}

/** Playback timing snapshot in seconds returned by {@link useProgress}. */
export interface Progress {
  /** Current playback position in seconds. */
  position: number;
  /** Buffered position in seconds. */
  buffered: number;
  /** Total media duration in seconds (`0` when unknown or live). */
  duration: number;
}

/** Active track state returned by {@link useNowPlaying}. */
export interface NowPlaying {
  /** Canonical index inside the queue (`-1` when empty or unset). */
  index: number;
  /** Active track merged with any live metadata overrides, or `null` when none is active. */
  track: Track | null;
}

/** Serializable playback state snapshot returned by {@link TrackPlayer.getSnapshot}. Sleep timers are excluded. */
export interface PlaybackSnapshot {
  /** Snapshot schema version (currently `1`). */
  version: 1;
  /** Copy of the logical queue without live ICY metadata overlays. */
  queue: Track[];
  /** Canonical-index playback order matching `queue`. */
  playbackOrder: number[];
  /** Active canonical queue index (`-1` when empty or out of bounds). */
  currentIndex: number;
  /** Playback position in seconds (`>= 0`). */
  currentTime: number;
  repeatMode: RepeatMode;
  shuffleMode: boolean;
  /** Playback rate in `[0.1, 2.0]`. */
  playbackSpeed: number;
  /** Output volume in `[0, 1]`. */
  volume: number;
  /** Unix timestamp in milliseconds when the snapshot was captured. */
  savedAt: number;
}

/** High-level playback lifecycle state. */
export const PlaybackState = {
  /** No media loaded or playback stopped. */
  Idle: "idle",
  /** Media is ready to play or paused on a loaded item. */
  Ready: "ready",
  /** Loading or waiting for enough data to continue playback. */
  Buffering: "buffering",
  /** Playback reached the end of the queue. */
  Ended: "ended",
  /** A fatal playback error occurred. */
  Error: "error",
} as const;

export type PlaybackState = (typeof PlaybackState)[keyof typeof PlaybackState];

/** Queue repeat and autoplay behavior when reaching track/queue boundaries. */
export const RepeatMode = {
  /** Stop when the last track finishes. */
  None: "none",
  /** Repeat the current track indefinitely. */
  Track: "track",
  /** Loop back to the first track in `playbackOrder` after the last track. */
  Queue: "queue",
  /** Request and preload a recommended track via `Event.AutoplayTrackRequested` at the end of `playbackOrder`. */
  Autoplay: "autoplay",
} as const;

export type RepeatMode = (typeof RepeatMode)[keyof typeof RepeatMode];

/** System remote transport commands configurable via {@link TrackPlayer.setRemoteControls}. */
export const RemoteCommand = {
  PlayPause: "play-pause",
  Next: "next",
  Previous: "previous",
  Stop: "stop",
  Seek: "seek",
  JumpForward: "jump-forward",
  JumpBackward: "jump-backward",
  /** Heart/favorite button on Android notifications/Auto/Wear and iOS CarPlay/Watch (`likeCommand`). No-op on Web (unsupported by browser `MediaSession`). */
  Favorite: "favorite",
} as const;

export type RemoteCommand = (typeof RemoteCommand)[keyof typeof RemoteCommand];

/** Normalized playback error category. */
export type ErrorCode = "network" | "decoding" | "timeout" | "unknown";

/** Reason why the active track changed. */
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

/** Reason why the queue or its playback order changed. */
export type QueueChangedReason =
  | "add"
  | "insert"
  | "remove"
  | "replace"
  | "clear"
  | "move"
  | "reshuffle"
  | "autoplay";

/** Payload for `Event.PlaybackStateChanged`. */
export interface PlaybackStateChangedEvent {
  previousState: PlaybackState;
  currentState: PlaybackState;
}

/** Payload for `Event.IsPlayingChanged`. */
export interface IsPlayingChangedEvent {
  isPlaying: boolean;
}

/** Payload for `Event.MetadataChanged`. */
export interface MetadataChangedEvent {
  metadata: AudioMetadata;
}

/** Payload for `Event.RepeatModeChanged`. */
export interface RepeatModeChangedEvent {
  previousMode: RepeatMode;
  currentMode: RepeatMode;
}

/** Payload for `Event.ShuffleModeChanged`. */
export interface ShuffleModeChangedEvent {
  previousEnabled: boolean;
  currentEnabled: boolean;
}

/** Payload for `Event.PlaybackSpeedChanged`. */
export interface PlaybackSpeedChangedEvent {
  previousSpeed: number;
  currentSpeed: number;
}

/** Payload for `Event.VolumeChanged`. */
export interface VolumeChangedEvent {
  previousVolume: number;
  currentVolume: number;
}

/** Payload for `Event.PlaybackError`. */
export interface PlaybackErrorEvent {
  code: ErrorCode;
  message: string;
  trackIndex?: number;
  track?: Track;
}

/** Payload for `Event.TrackChanged`. */
export interface TrackChangedEvent {
  previousIndex: number;
  previousTrack: Track | null;
  currentIndex: number;
  currentTrack: Track | null;
  reason: TrackChangedReason;
}

/** Payload for `Event.QueueChanged`. */
export interface QueueChangedEvent {
  queue: Track[];
  playbackOrder: number[];
  reason: QueueChangedReason;
}

/** Payload for `Event.PlaybackEnded`. */
export interface PlaybackEndedEvent {
  lastIndex: number;
  lastTrack: Track | null;
}

/** Payload for `Event.AutoplayTrackRequested`. */
export interface AutoplayTrackRequestedEvent {
  lastTrack: Track | null;
  queue: Track[];
  /**
   * Single-use, request-scoped callback to supply the recommended track
   * (or pass `null` to end playback normally when the queue finishes).
   */
  setAutoplayTrack: (track: Track | null) => void;
}

/** Payload for `Event.RemoteSeek`. */
export interface RemoteSeekEvent {
  /** Requested seek target in seconds. */
  position: number;
}

/** Payload for `Event.RemoteForward`. */
export interface RemoteForwardEvent {
  /** Forward jump interval in seconds. */
  interval: number;
}

/** Payload for `Event.RemoteBackward`. */
export interface RemoteBackwardEvent {
  /** Backward jump interval in seconds. */
  interval: number;
}

/**
 * Input for {@link TrackPlayer.setSleepTimer}.
 * Pass either `{ duration }` (seconds) or `{ afterTracks }` (natural completions), not both.
 */
export type SleepTimerInput = { duration: number } | { afterTracks: number };

/** Current active sleep timer state returned by {@link useSleepTimer}. */
export type SleepTimerState =
  | { mode: "duration"; remainingSeconds: number }
  | { mode: "tracks"; remainingTracks: number };

/** Payload for `Event.SleepTimerTriggered`. */
export interface SleepTimerTriggeredEvent {
  mode: SleepTimerMode;
}

/** Reason why `Event.TrackSourceRequested` was emitted. */
export type TrackSourceRequestedReason = "missing" | "expired" | "error";

/** Partial source fields accepted by {@link TrackSourceRequestedEvent.resolve}. */
export type TrackSourcePatch = Partial<Pick<Track, "uri" | "headers" | "mimeType" | "expiresAt">>;

/** Payload for `Event.TrackSourceRequested`. */
export interface TrackSourceRequestedEvent {
  /** Canonical queue index needing source resolution. */
  index: number;
  /** Current track object at `index`. */
  track: Track;
  reason: TrackSourceRequestedReason;
  /** Underlying error details when `reason === "error"`. */
  error?: PlaybackErrorEvent;
  /**
   * Single-use, request-scoped resolver to supply a fresh source patch
   * (or pass `null` to fail/abort normally).
   */
  resolve: (source: TrackSourcePatch | null) => void;
}
