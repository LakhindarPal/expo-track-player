# expo-track-player API Reference

Complete TypeScript reference for `expo-track-player`.

## Exports

The package entry point re-exports:

- `TrackPlayer` (singleton player object)
- All React hooks (`usePlaybackState`, `useIsPlaying`, `useProgress`, `useNowPlaying`, `useActualQueue`, `usePlaybackOrder`, `useVolume`, `usePlaybackSpeed`, `useShuffleMode`, `useRepeatMode`, `useSleepTimer`, `useAutoplayTrack`)
- Constants/enums & types (`Event`, `PlaybackState`, `RepeatMode`, `RemoteCommand`, and payload/option interfaces)
- `AirPlayButton` component

## `TrackPlayer` Methods

### Setup & Lifecycle

| Method  | Signature                                   | Description                                                                                                                                                         |
| ------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setup` | `(options?: SetupOptions) => Promise<void>` | Initializes the player and attaches internal native listeners. Idempotent and deduplicates concurrent calls. Must succeed before audio playback works.              |
| `stop`  | `() => void`                                | Stops playback, clears the queue, and immediately resets the JS store (`Idle`, `isPlaying: false`, `index: -1`, empty queue, zeroed progress, cleared sleep timer). |

### Playback

| Method     | Signature                   | Description                                                                                          |
| ---------- | --------------------------- | ---------------------------------------------------------------------------------------------------- |
| `play`     | `() => void`                | Starts or resumes playback.                                                                          |
| `pause`    | `() => void`                | Pauses playback.                                                                                     |
| `next`     | `() => void`                | Skips to the next track (or promotes autoplay on the last track in playback order).                  |
| `previous` | `() => void`                | Skips to the previous track (or restarts if past 3 seconds).                                         |
| `seekTo`   | `(seconds: number) => void` | Seeks to a position in seconds. Clamps to `[0, Infinity)`; ignores non-finite values with a warning. |
| `skipTo`   | `(index: number) => void`   | Skips to a queue item by canonical queue index. Requires a non-negative integer.                     |

### Queue Management

All queue methods below that accept `Track` / `Track[]` automatically resolve local `require(...)` numbers for `uri` (via `expo-asset`) and `artwork` (via `Image.resolveAssetSource`).

| Method          | Signature                                                       | Description                                                                                                                                                                   |
| --------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `addTrack`      | `(track: Track) => void`                                        | Appends a single track to the queue.                                                                                                                                          |
| `addTracks`     | `(tracks: Track[]) => void`                                     | Appends tracks to the queue.                                                                                                                                                  |
| `insertTrack`   | `(index: number, track: Track) => void`                         | Inserts a single track at the specified index (non-integer/negative normalized to `0`).                                                                                       |
| `insertTracks`  | `(index: number, tracks: Track[]) => void`                      | Inserts tracks at the specified index (non-integer/negative normalized to `0`).                                                                                               |
| `removeTrack`   | `(index: number) => void`                                       | Removes a track at the specified non-negative integer index.                                                                                                                  |
| `removeTracks`  | `(fromIndex: number, toIndex: number) => void`                  | Removes tracks in the half-open range `[fromIndex, toIndex)` (`toIndex` is exclusive).                                                                                        |
| `replaceTrack`  | `(index: number, track: Track) => void`                         | Replaces a queue item preserving its index.                                                                                                                                   |
| `replaceTracks` | `(fromIndex: number, toIndex: number, tracks: Track[]) => void` | Replaces tracks in the half-open range `[fromIndex, toIndex)` (`toIndex` is exclusive).                                                                                       |
| `moveTrack`     | `(fromIndex: number, toIndex: number) => void`                  | Moves a track from one index to another. No-op when `fromIndex === toIndex`.                                                                                                  |
| `setQueue`      | `(tracks: Track[], options?: SetQueueOptions) => void`          | Replaces the current queue. Optionally sets `startIndex` (clamped; pinned at `playbackOrder[0]` when shuffled) and `startPlaying` (defaults to `false`).                      |
| `clearQueue`    | `() => void`                                                    | Removes every track from the queue.                                                                                                                                           |
| `reshuffle`     | `(order?: number[]) => void`                                    | Generates a new playback order, or applies `order` if it is a complete, duplicate-free permutation of `0..queue.length - 1`. Otherwise silently falls back to random shuffle. |

### Settings & Remote Controls

| Method              | Signature                                | Description                                                                                                                                   |
| ------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `setVolume`         | `(volume: number) => void`               | Sets playback volume (`0.0` – `1.0`). Clamped and applied on native/web; store updates when `volumeChanged` fires (no-op if unchanged).       |
| `setPlaybackSpeed`  | `(rate: number) => void`                 | Sets playback speed (`0.1` – `2.0`). Clamped and applied on native/web; store updates when `playbackSpeedChanged` fires (no-op if unchanged). |
| `setRepeatMode`     | `(mode: RepeatMode) => void`             | Sets the repeat mode. Invalid values fall back to `RepeatMode.None`.                                                                          |
| `setShuffleMode`    | `(enabled: boolean) => void`             | Enables or disables shuffle.                                                                                                                  |
| `setRemoteControls` | `(options: RemoteControlConfig) => void` | Configures native lock screen / notification / media session controls.                                                                        |

### Utilities

| Method             | Signature                                                                                             | Description                                                                                                                                                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getSnapshot`      | `() => PlaybackSnapshot`                                                                              | Returns a detached, serializable `PlaybackSnapshot` (`version: 1`, canonical `queue` without ICY overlay, `playbackOrder`, `currentIndex`, `currentTime`, `repeatMode`, `shuffleMode`, `playbackSpeed`, `volume`, `savedAt`).                   |
| `restoreSnapshot`  | `(snapshot?: Partial<PlaybackSnapshot> \| null) => void`                                              | Best-effort restores a full or partial `PlaybackSnapshot` (always paused, safe against broken entries; skips unknown `version !== 1`). On Web, `currentTime` seeking right after setting a brand-new URL may be ignored until `loadedmetadata`. |
| `updateMetadata`   | `(metadata: AudioMetadata) => void`                                                                   | Updates lock screen and notification metadata. Resolves local `require(...)` numbers for `artwork`.                                                                                                                                             |
| `setBrowseTree`    | `(tree: BrowseNode[]) => void`                                                                        | Sets the Android Auto / CarPlay media browse tree. Recursively resolves local `require(...)` numbers for `artwork` and nested `track` items.                                                                                                    |
| `setSleepTimer`    | `(target: SleepTimerInput) => void`                                                                   | Starts a `{ duration }` (seconds, wall-clock) or `{ afterTracks }` (floored integer) sleep timer, atomically replacing any active timer. Calls `clearSleepTimer()` if invalid, empty, or both fields are set.                                   |
| `clearSleepTimer`  | `() => void`                                                                                          | Cancels the active sleep timer (either mode) without emitting `SleepTimerTriggered`.                                                                                                                                                            |
| `addEventListener` | `<E extends Event>(event: E, listener: (data: EventPayloadMap[E]) => void) => { remove: () => void }` | Subscribes to a public event. Listener exceptions are caught and logged without breaking other subscribers.                                                                                                                                     |

> Note: `_resetSetupStateForTesting()` exists on `TrackPlayer` for unit tests only; do not call it in app code.

## Events

```ts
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
```

| Event                    | Payload                       | When Emitted                                                                                                                                                                                                                                                             |
| ------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PlaybackStateChanged`   | `PlaybackStateChangedEvent`   | Whenever `PlaybackState` changes.                                                                                                                                                                                                                                        |
| `IsPlayingChanged`       | `IsPlayingChangedEvent`       | Whenever audio output starts or stops playing.                                                                                                                                                                                                                           |
| `TrackChanged`           | `TrackChangedEvent`           | Whenever the current track changes, regardless of cause.                                                                                                                                                                                                                 |
| `PlaybackEnded`          | `PlaybackEndedEvent`          | When playback naturally reaches the end of the queue.                                                                                                                                                                                                                    |
| `PlaybackError`          | `PlaybackErrorEvent`          | When playback fails due to an error (also emitted when state transitions to `PlaybackState.Error` with an error message).                                                                                                                                                |
| `QueueChanged`           | `QueueChangedEvent`           | Whenever the logical queue or `playbackOrder` changes.                                                                                                                                                                                                                   |
| `MetadataChanged`        | `MetadataChangedEvent`        | After the current track's runtime metadata is updated.                                                                                                                                                                                                                   |
| `RepeatModeChanged`      | `RepeatModeChangedEvent`      | When the repeat mode changes.                                                                                                                                                                                                                                            |
| `ShuffleModeChanged`     | `ShuffleModeChangedEvent`     | When shuffle mode is toggled (not on `reshuffle()` while already shuffled; `playbackOrder` stays out).                                                                                                                                                                   |
| `PlaybackSpeedChanged`   | `PlaybackSpeedChangedEvent`   | When playback speed changes.                                                                                                                                                                                                                                             |
| `VolumeChanged`          | `VolumeChangedEvent`          | When playback volume changes.                                                                                                                                                                                                                                            |
| `IcyMetadataReceived`    | `IcyMetadataEvent`            | When ICY timed metadata is received from a live stream.                                                                                                                                                                                                                  |
| `AutoplayTrackRequested` | `AutoplayTrackRequestedEvent` | On entering the last track in playback order while `RepeatMode.Autoplay` is active.                                                                                                                                                                                      |
| `TrackSourceRequested`   | `TrackSourceRequestedEvent`   | Listener-gated; fires only when `track.uri` is blank (`"missing"`), `Date.now() >= expiresAt - 10_000` (`"expired"`), or on HTTP `401`/`403`/`410` (Android/iOS) / `MEDIA_ERR_NETWORK` or `MEDIA_ERR_SRC_NOT_SUPPORTED` (Web) (`"error"`, max 1 retry per load attempt). |
| `SleepTimerTriggered`    | `SleepTimerTriggeredEvent`    | After the sleep timer pauses playback (`{ mode: "duration" \| "tracks" }`).                                                                                                                                                                                              |
| `RemotePlay`             | `void`                        | Play requested from a native media controller.                                                                                                                                                                                                                           |
| `RemotePause`            | `void`                        | Pause requested from a native media controller.                                                                                                                                                                                                                          |
| `RemoteNext`             | `void`                        | Next-track command from a native media controller.                                                                                                                                                                                                                       |
| `RemotePrevious`         | `void`                        | Previous-track command from a native media controller.                                                                                                                                                                                                                   |
| `RemoteSeek`             | `RemoteSeekEvent`             | Seek requested from a native media controller.                                                                                                                                                                                                                           |
| `RemoteForward`          | `RemoteForwardEvent`          | Forward jump requested from a native media controller.                                                                                                                                                                                                                   |
| `RemoteBackward`         | `RemoteBackwardEvent`         | Backward jump requested from a native media controller.                                                                                                                                                                                                                  |
| `RemoteStop`             | `void`                        | Stop requested from a native media controller.                                                                                                                                                                                                                           |

### Event Payload Interfaces

```ts
interface PlaybackStateChangedEvent {
  previousState: PlaybackState;
  currentState: PlaybackState;
}

interface IsPlayingChangedEvent {
  isPlaying: boolean;
}

interface TrackChangedEvent {
  previousIndex: number;
  previousTrack: Track | null;
  currentIndex: number;
  currentTrack: Track | null;
  reason: TrackChangedReason;
}

interface PlaybackEndedEvent {
  lastIndex: number;
  lastTrack: Track | null;
}

interface PlaybackErrorEvent {
  code: ErrorCode;
  message: string;
  trackIndex?: number;
  track?: Track;
}

interface QueueChangedEvent {
  queue: Track[];
  playbackOrder: number[];
  reason: QueueChangedReason;
}

interface AutoplayTrackRequestedEvent {
  lastTrack: Track | null;
  queue: Track[];
  /** Single-use, request-scoped callback to supply (or decline with null) the recommended track. */
  setAutoplayTrack: (track: Track | null) => void;
}

type TrackSourceRequestedReason = "missing" | "expired" | "error";

type TrackSourcePatch = Partial<Pick<Track, "uri" | "headers" | "mimeType" | "expiresAt">>;

interface TrackSourceRequestedEvent {
  index: number;
  track: Track;
  reason: TrackSourceRequestedReason;
  error?: PlaybackErrorEvent;
  /**
   * Single-use, request-scoped resolver to supply a fresh source patch (or null to abort/fail).
   * Local `require(...)` numbers for `uri` are automatically resolved.
   * Passing a new `uri` with `expiresAt` omitted clears any stale `expiresAt`.
   * Pending requests time out after 10s and are cancelled on skip/stop/clearQueue/setQueue.
   */
  resolve: (source: TrackSourcePatch | null) => void;
}

interface MetadataChangedEvent {
  metadata: AudioMetadata;
}

interface RepeatModeChangedEvent {
  previousMode: RepeatMode;
  currentMode: RepeatMode;
}

interface ShuffleModeChangedEvent {
  previousEnabled: boolean;
  currentEnabled: boolean;
}

interface PlaybackSpeedChangedEvent {
  previousSpeed: number;
  currentSpeed: number;
}

interface VolumeChangedEvent {
  previousVolume: number;
  currentVolume: number;
}

interface IcyMetadataEvent {
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string;
  url?: string;
  raw?: string;
}

interface RemoteSeekEvent {
  position: number;
}

interface RemoteForwardEvent {
  interval: number;
}

interface RemoteBackwardEvent {
  interval: number;
}

type SleepTimerInput = { duration: number } | { afterTracks: number };

type SleepTimerState =
  | { mode: "duration"; remainingSeconds: number }
  | { mode: "tracks"; remainingTracks: number };

interface SleepTimerTriggeredEvent {
  mode: "duration" | "tracks";
}
```

## React Hooks

All hooks are backed by `useSyncExternalStore` and return primitive values or memoized/snapshot objects directly (no wrapper objects like `{ state }`).

| Hook                 | Return Type                                     | Description                                                                                                                                        |
| -------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `usePlaybackState()` | `PlaybackState`                                 | Current playback state.                                                                                                                            |
| `useIsPlaying()`     | `boolean`                                       | Whether audio output is currently active.                                                                                                          |
| `useProgress()`      | `Progress` (`{ position, buffered, duration }`) | Current playback progress and buffering info.                                                                                                      |
| `useNowPlaying()`    | `NowPlaying` (`{ index, track }`)               | Currently active track and its canonical queue index (`{ index: -1, track: null }` when empty/idle).                                               |
| `useActualQueue()`   | `Track[]`                                       | Logical queue in canonical insertion order.                                                                                                        |
| `usePlaybackOrder()` | `number[]`                                      | Playback order (array of canonical indices) used for navigation.                                                                                   |
| `useVolume()`        | `number`                                        | Current playback volume (`0.0` – `1.0`).                                                                                                           |
| `usePlaybackSpeed()` | `number`                                        | Current playback speed (`0.1` – `2.0`).                                                                                                            |
| `useShuffleMode()`   | `boolean`                                       | Whether shuffle mode is enabled.                                                                                                                   |
| `useRepeatMode()`    | `RepeatMode`                                    | Current repeat mode.                                                                                                                               |
| `useSleepTimer()`    | `SleepTimerState \| null`                       | Active sleep timer (`{ mode: "duration"; remainingSeconds }` ticking every 1s, or `{ mode: "tracks"; remainingTracks }`), or `null` when inactive. |
| `useAutoplayTrack()` | `Track \| null`                                 | Currently preloaded (not-yet-promoted) `RepeatMode.Autoplay` track, or `null` when absent/cleared.                                                 |

## Components

| Component       | Props       | Description                                                                                               |
| --------------- | ----------- | --------------------------------------------------------------------------------------------------------- |
| `AirPlayButton` | `ViewProps` | Native iOS `AVRoutePickerView` for selecting an AirPlay output device. Renders `null` on Android and Web. |

## Types

```ts
interface Track {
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

interface SetupOptions {
  contentType?: "music" | "speech";
  pauseOnDisconnect?: boolean;
  audioMixing?: "exclusive" | "mix";
  updateMetadataFromIcy?: boolean;
}

interface SetQueueOptions {
  /** Canonical queue index to make active. Clamped to `[0, tracks.length - 1]`. */
  startIndex?: number;
  /** Whether to start playback immediately after setting the queue. Defaults to `false`. */
  startPlaying?: boolean;
}

interface RemoteControlConfig {
  capabilities: RemoteCommand[];
  forwardInterval?: number;
  backwardInterval?: number;
  isLiveStream?: boolean;
}

interface AudioMetadata {
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string | number;
}

interface BrowseNode {
  id: string;
  title: string;
  subtitle?: string;
  artwork?: string | number;
  track?: Track;
  extras?: Record<string, unknown>;
  children?: BrowseNode[];
}

interface Progress {
  position: number;
  buffered: number;
  duration: number;
}

interface NowPlaying {
  index: number;
  track: Track | null;
}

interface PlaybackSnapshot {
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
```

## Enums & Union Types

```ts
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

type ErrorCode = "network" | "decoding" | "timeout" | "unknown";

type TrackChangedReason =
  | "completed"
  | "skipped-next"
  | "skipped-previous"
  | "skipped-to"
  | "removed"
  | "replaced"
  | "moved"
  | "repeated"
  | "autoplay";

type QueueChangedReason =
  | "add"
  | "insert"
  | "remove"
  | "replace"
  | "clear"
  | "move"
  | "reshuffle"
  | "autoplay";
```

## Config Plugin Options

| Option                     | Default | Effect                                                                                                                                                                                                                                                                 |
| -------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enableBackgroundPlayback` | `true`  | Adds iOS `UIBackgroundModes: ["audio"]`, Android `FOREGROUND_SERVICE` / `FOREGROUND_SERVICE_MEDIA_PLAYBACK` / `WAKE_LOCK` permissions, and registers `TrackPlayerService`. Setting this to `false` removes `TrackPlayerService` even if `enableAndroidAuto` is `true`. |
| `enableAndroidAuto`        | `true`  | Sets `android:exported="true"` on `TrackPlayerService`, adds `MediaBrowserService` intent filter, and writes `automotive_app_desc.xml`.                                                                                                                                |
| `enableCarPlay`            | `true`  | Adds the `com.apple.developer.carplay-audio` entitlement and CarPlay scene manifest entry on iOS.                                                                                                                                                                      |
