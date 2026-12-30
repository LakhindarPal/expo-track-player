# expo-track-player

A modern, playback-only audio player module for Expo (iOS, Android, and Web) built with Expo Modules, Media3 (`ExoPlayer` + `DefaultPreloadManager`), `AVQueuePlayer`, and HTML5 Audio + Media Session.

## Features

- Background playback with lock screen / notification controls and audio focus / interruption handling
- Full queue management (`add`, `insert`, `remove`, `replace`, `move`, `setQueue`, `clearQueue`) with canonical order + shuffle `playbackOrder`
- Gapless **`RepeatMode.Autoplay`** with request-scoped recommendation loading and internal preloading
- On-demand **`Event.TrackSourceRequested`** for lazy URIs, expiring signed URLs (`expiresAt`), and auth/gone error retries
- Live stream support with **ICY timed metadata** extraction and optional automatic metadata merging
- **Android Auto** & **CarPlay** browse tree support (`setBrowseTree`)
- **AirPlay** picker component on iOS (`AirPlayButton`)
- Sleep timer, custom HTTP request headers, local asset (`require(...)`) & remote URI support
- TypeScript-first API with lightweight React hooks backed by `useSyncExternalStore`

## Platform Support

| Platform | Implementation                                                                |
| -------- | ----------------------------------------------------------------------------- |
| Android  | Media3 `1.11.2` (`ExoPlayer`, `MediaLibraryService`, `DefaultPreloadManager`) |
| iOS      | `AVQueuePlayer` + `MPNowPlayingInfoCenter` + CarPlay (iOS 16.4+)              |
| Web      | HTML5 `<audio>` (with preload swap) + `navigator.mediaSession`                |

## Installation

```bash
npx expo install expo-track-player expo-asset
```

Then rebuild your development build (`npx expo run:android` / `npx expo run:ios`) — Expo Go is not supported because this package includes native code.

## Config Plugin

Add `expo-track-player` to your `app.json` / `app.config.js` to configure background playback, Android Auto, and CarPlay:

```json
{
  "expo": {
    "plugins": [
      [
        "expo-track-player",
        {
          "enableBackgroundPlayback": true,
          "enableAndroidAuto": true,
          "enableCarPlay": true
        }
      ]
    ]
  }
}
```

| Option                     | Default | Description                                                                                       |
| -------------------------- | ------- | ------------------------------------------------------------------------------------------------- |
| `enableBackgroundPlayback` | `true`  | Adds iOS `audio` background mode and Android foreground service / `WAKE_LOCK` permissions.        |
| `enableAndroidAuto`        | `true`  | Exports `TrackPlayerService` with `MediaBrowserService` and writes `automotive_app_desc.xml`.     |
| `enableCarPlay`            | `true`  | Adds the `com.apple.developer.carplay-audio` entitlement and CarPlay scene manifest entry on iOS. |

## Quick Start

```tsx
import {
  Event,
  RemoteCommand,
  RepeatMode,
  TrackPlayer,
  useIsPlaying,
  useNowPlaying,
  useProgress,
} from "expo-track-player";
import { useEffect } from "react";

export function useSetupPlayer() {
  useEffect(() => {
    TrackPlayer.setup({
      contentType: "music",
      pauseOnDisconnect: true,
      updateMetadataFromIcy: true,
    }).then(() => {
      TrackPlayer.setRemoteControls({
        capabilities: [
          RemoteCommand.PlayPause,
          RemoteCommand.Next,
          RemoteCommand.Previous,
          RemoteCommand.Stop,
          RemoteCommand.Seek,
        ],
      });
      TrackPlayer.setQueue([
        {
          id: "track-1",
          uri: "https://example.com/audio.mp3",
          title: "Track One",
          artist: "Artist Name",
          artwork: "https://example.com/cover.jpg",
        },
      ]);
      TrackPlayer.setRepeatMode(RepeatMode.Autoplay);
      TrackPlayer.play();
    });

    const sub = TrackPlayer.addEventListener(Event.AutoplayTrackRequested, (event) => {
      // Supply a recommended track (or `null` to end playback normally).
      // `setAutoplayTrack` is single-use and scoped to this request.
      event.setAutoplayTrack({
        id: "recommended-1",
        uri: "https://example.com/next.mp3",
        title: "Recommended Track",
      });
    });

    return () => sub.remove();
  }, []);
}

export function MiniPlayer() {
  const isPlaying = useIsPlaying();
  const { track } = useNowPlaying();
  const { position, duration } = useProgress();
  // ...
}
```

## `TrackPlayer` API

### Setup

| Method            | Description                                                  |
| ----------------- | ------------------------------------------------------------ |
| `setup(options?)` | Initializes the player. Must be called before any other API. |
| `stop()`          | Stops playback, clears the queue, and resets the player.     |

### Playback

| Method            | Description                                                   |
| ----------------- | ------------------------------------------------------------- |
| `play()`          | Starts or resumes playback.                                   |
| `pause()`         | Pauses playback.                                              |
| `next()`          | Skips to the next track (or promotes autoplay on last track). |
| `previous()`      | Skips to the previous track (or restarts if past 3 seconds).  |
| `seekTo(seconds)` | Seeks to a position in the current track.                     |
| `skipTo(index)`   | Skips to a queue item by canonical queue index.               |

### Queue

| Method                            | Description                                                                        |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| `addTrack(track)`                 | Appends a single track to the queue.                                               |
| `addTracks(tracks)`               | Appends tracks to the queue.                                                       |
| `insertTrack(index, track)`       | Inserts a single track at the specified index.                                     |
| `insertTracks(index, tracks)`     | Inserts tracks at the specified index.                                             |
| `removeTrack(index)`              | Removes a track from the queue.                                                    |
| `removeTracks(from, to)`          | Removes tracks in half-open range `[from, to)` (`to` is exclusive).                |
| `moveTrack(fromIndex, toIndex)`   | Moves a track from one index to another in the queue.                              |
| `replaceTrack(index, track)`      | Replaces a queue item preserving its index.                                        |
| `replaceTracks(from, to, tracks)` | Replaces tracks in half-open range `[from, to)` (`to` is exclusive).               |
| `setQueue(tracks, options?)`      | Replaces the current queue (optionally starting at `startIndex` / `startPlaying`). |
| `clearQueue()`                    | Removes every track from the queue.                                                |
| `reshuffle(order?)`               | Generates a new playback order (or applies a valid permutation).                   |

### Player Settings

| Method                      | Description                             |
| --------------------------- | --------------------------------------- |
| `setVolume(volume)`         | Sets the playback volume (`0.0 – 1.0`). |
| `setPlaybackSpeed(rate)`    | Sets the playback speed (`0.1 – 2.0`).  |
| `setRepeatMode(mode)`       | Sets the repeat mode.                   |
| `setShuffleMode(enabled)`   | Enables or disables shuffle.            |
| `setRemoteControls(config)` | Configures native media controls.       |

### Utilities

| Method                       | Description                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| `getSnapshot()`              | Returns a serializable `PlaybackSnapshot` (without ICY overlay).                   |
| `restoreSnapshot(snapshot?)` | Best-effort restores a full or partial `PlaybackSnapshot` (always paused).         |
| `updateMetadata(metadata)`   | Updates lock screen and notification metadata.                                     |
| `setBrowseTree(tree)`        | Sets the Android Auto / CarPlay media browse tree.                                 |
| `setSleepTimer(target)`      | Starts a duration (`{ duration }`) or track-count (`{ afterTracks }`) sleep timer. |
| `clearSleepTimer()`          | Cancels the active sleep timer.                                                    |

## Events

Subscribe using:

```ts
const subscription = TrackPlayer.addEventListener(event, listener);
// Later:
subscription.remove();
```

| Event                    | Description                                                                                        | Payload                       |
| ------------------------ | -------------------------------------------------------------------------------------------------- | ----------------------------- |
| `PlaybackStateChanged`   | Emitted whenever the playback state changes.                                                       | `PlaybackStateChangedEvent`   |
| `IsPlayingChanged`       | Emitted whenever audio output starts or stops playing.                                             | `IsPlayingChangedEvent`       |
| `TrackChanged`           | Emitted whenever the current track changes, regardless of the cause.                               | `TrackChangedEvent`           |
| `PlaybackEnded`          | Emitted when playback naturally reaches the end of the queue.                                      | `PlaybackEndedEvent`          |
| `PlaybackError`          | Emitted when playback fails due to an error.                                                       | `PlaybackErrorEvent`          |
| `QueueChanged`           | Emitted whenever the logical queue or playback order changes.                                      | `QueueChangedEvent`           |
| `MetadataChanged`        | Emitted after the current track's runtime metadata is updated.                                     | `MetadataChangedEvent`        |
| `RepeatModeChanged`      | Emitted when the repeat mode changes.                                                              | `RepeatModeChangedEvent`      |
| `ShuffleModeChanged`     | Emitted when shuffle mode is toggled (`playbackOrder` stays out).                                  | `ShuffleModeChangedEvent`     |
| `PlaybackSpeedChanged`   | Emitted when playback speed changes.                                                               | `PlaybackSpeedChangedEvent`   |
| `VolumeChanged`          | Emitted when playback volume changes.                                                              | `VolumeChangedEvent`          |
| `IcyMetadataReceived`    | Emitted when ICY stream timed metadata is received from a stream.                                  | `IcyMetadataEvent`            |
| `AutoplayTrackRequested` | Emitted on the last track in playback order when `RepeatMode.Autoplay` is active.                  | `AutoplayTrackRequestedEvent` |
| `TrackSourceRequested`   | Emitted only when a track URI is missing, expiring, or fails with HTTP 401/403/410 (or Web error). | `TrackSourceRequestedEvent`   |
| `SleepTimerTriggered`    | Emitted after the sleep timer pauses playback.                                                     | `SleepTimerTriggeredEvent`    |
| `RemotePlay`             | Emitted when playback is started from a native media controller.                                   | `void`                        |
| `RemotePause`            | Emitted when playback is paused from a native media controller.                                    | `void`                        |
| `RemoteNext`             | Emitted when the next-track command is received from a native media controller.                    | `void`                        |
| `RemotePrevious`         | Emitted when the previous-track command is received from a native media controller.                | `void`                        |
| `RemoteSeek`             | Emitted when a native media controller requests seeking.                                           | `RemoteSeekEvent`             |
| `RemoteForward`          | Emitted when a native media controller requests a forward jump.                                    | `RemoteForwardEvent`          |
| `RemoteBackward`         | Emitted when a native media controller requests a backward jump.                                   | `RemoteBackwardEvent`         |
| `RemoteStop`             | Emitted when playback is stopped from a native media controller.                                   | `void`                        |

### How `RepeatMode.Autoplay` Works

1. When `RepeatMode.Autoplay` is enabled and playback enters the **last track in playback order** (respecting shuffle), `Event.AutoplayTrackRequested` fires with `{ lastTrack, queue, setAutoplayTrack }`.
2. Call `event.setAutoplayTrack(track)` to internally preload the track **without** mutating the logical queue yet, or `event.setAutoplayTrack(null)` to end playback normally.
3. The callback is **single-use and request-scoped** — changing repeat mode, toggling shuffle, mutating the queue, skipping, calling `previous()`, or calling `stop()` automatically cancels the preload and invalidates any stale request.
4. When the last track finishes (gaplessly within the final 2s window on native) — or when the user calls `TrackPlayer.next()` — the recommended track is appended to the queue and played. If `setAutoplayTrack` hasn't responded yet when `next()` is called, the player buffers until it arrives (with a 10s safety timeout).

### Lazy & Expiring Sources (`Event.TrackSourceRequested`)

For normal tracks (non-empty `uri`, not expired, loads cleanly), this event **never fires** — there is zero JS bridge round-trip and no preload latency. It is also listener-gated: when no listener is subscribed, errors fail immediately with no wait.

When at least one listener is attached, `Event.TrackSourceRequested` fires only in three cases:

1. **`reason: "missing"`** — `track.uri` is blank/empty, allowing lazy stream resolution when a track is played.
2. **`reason: "expired"`** — `track.expiresAt` is set and `Date.now() >= track.expiresAt - 10_000` (proactive refresh before load).
3. **`reason: "error"`** — playback hits HTTP `401` / `403` / `410` on Android/iOS, or `MEDIA_ERR_NETWORK` (`code: 2`) / `MEDIA_ERR_SRC_NOT_SUPPORTED` (`code: 4`) on Web (max 1 reactive retry per load attempt, preserving position and play state).

```ts
const sub = TrackPlayer.addEventListener(Event.TrackSourceRequested, async (event) => {
  const fresh = await refreshSignedUrl(event.track.id);
  // Single-use and request-scoped; pass `null` to abort/fail normally.
  event.resolve(
    fresh
      ? {
          uri: fresh.url,
          headers: fresh.headers,
          mimeType: fresh.mimeType,
          expiresAt: fresh.expiresAt,
        }
      : null,
  );
});
```

- Calling `event.resolve(...)` patches the logical queue item and syncs it to the JS store so `useActualQueue()` and `useNowPlaying()` stay up to date.
- Passing a fresh `uri` with `expiresAt` omitted clears any stale `expiresAt` to prevent immediate re-triggers on the same load attempt.
- Skipping, stopping, clearing, or replacing the queue cancels pending requests and ignores late `resolve()` calls; unacknowledged requests fail after a 10s safety timeout.

## React Hooks

| Hook                 | Description                                                      | Returns                            |
| -------------------- | ---------------------------------------------------------------- | ---------------------------------- |
| `usePlaybackState()` | Returns the current playback state.                              | `PlaybackState`                    |
| `useIsPlaying()`     | Returns whether the player is currently producing audio output.  | `boolean`                          |
| `useProgress()`      | Returns the current playback progress and buffering information. | `{ position, buffered, duration }` |
| `useNowPlaying()`    | Returns the currently active track and its queue index.          | `{ index, track }`                 |
| `useActualQueue()`   | Returns the logical queue in insertion order.                    | `Track[]`                          |
| `usePlaybackOrder()` | Returns the current playback order used for navigation.          | `number[]`                         |
| `useVolume()`        | Returns the current playback volume.                             | `number`                           |
| `usePlaybackSpeed()` | Returns the current playback speed.                              | `number`                           |
| `useShuffleMode()`   | Returns whether shuffle mode is enabled.                         | `boolean`                          |
| `useRepeatMode()`    | Returns the current repeat mode.                                 | `RepeatMode`                       |
| `useSleepTimer()`    | Returns the active sleep timer state, or `null` if inactive.     | `SleepTimerState \| null`          |
| `useAutoplayTrack()` | Returns the preloaded next autoplay track, or `null` if none.    | `Track \| null`                    |

## Components

| Component       | Description                                                                   |
| --------------- | ----------------------------------------------------------------------------- |
| `AirPlayButton` | Native iOS `AVRoutePickerView` button for selecting an AirPlay output device. |

## Types

### Track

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
```

### SetupOptions

```ts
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
```

### RemoteControlConfig

```ts
interface RemoteControlConfig {
  capabilities: RemoteCommand[];
  forwardInterval?: number;
  backwardInterval?: number;
  isLiveStream?: boolean;
}
```

### AudioMetadata

```ts
interface AudioMetadata {
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string | number;
}
```

### BrowseNode

```ts
interface BrowseNode {
  id: string;
  title: string;
  subtitle?: string;
  artwork?: string | number;
  track?: Track;
  extras?: Record<string, unknown>;
  children?: BrowseNode[];
}
```

### IcyMetadataEvent

```ts
interface IcyMetadataEvent {
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string;
  url?: string;
  raw?: string;
}
```

### Progress

```ts
interface Progress {
  position: number;
  buffered: number;
  duration: number;
}
```

### NowPlaying

```ts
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

## Enums

### PlaybackState

```ts
export const PlaybackState = {
  Idle: "idle",
  Ready: "ready",
  Buffering: "buffering",
  Ended: "ended",
  Error: "error",
} as const;

export type PlaybackState = (typeof PlaybackState)[keyof typeof PlaybackState];
```

`Buffering` covers both initial load and mid-playback rebuffering. Use `useIsPlaying()` or `Event.IsPlayingChanged` to check whether audio is currently producing output.

### RepeatMode

```ts
export const RepeatMode = {
  None: "none",
  Track: "track",
  Queue: "queue",
  Autoplay: "autoplay",
} as const;

export type RepeatMode = (typeof RepeatMode)[keyof typeof RepeatMode];
```

### Event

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

### RemoteCommand

```ts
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
```

### ErrorCode

```ts
type ErrorCode = "network" | "decoding" | "timeout" | "unknown";
```

### TrackChangedReason

```ts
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
```

### QueueChangedReason

```ts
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

### Event Payloads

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
  /** Single-use, request-scoped resolver to supply a fresh source patch (or null to abort/fail). */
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

## Agent Skills

This repository includes an [Agent Skill](./skills/expo-track-player/SKILL.md) (with a full [API reference](./skills/expo-track-player/references/api-reference.md)) to help AI coding agents correctly integrate and debug `expo-track-player` without confusing it with similar libraries like `react-native-track-player`.

Install it with:

```bash
npx skills add LakhindarPal/expo-track-player
```

Or copy the `skills/expo-track-player/` directory into your agent's skills folder.

## License

[MIT](LICENSE)
