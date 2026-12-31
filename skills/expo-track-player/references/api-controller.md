# Controller & Constants

## Event

```ts
const Event: object;
```

Public events emitted by [TrackPlayer.addEventListener](./api-controller.md#trackplayer).

### Type Declaration

| Name                     | Type                         | Description                                                                                                                        |
| ------------------------ | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `AutoplayTrackRequested` | `"autoplay-track-requested"` | Fired in `RepeatMode.Autoplay` when entering the last track in `playbackOrder`.                                                    |
| `IcyMetadataReceived`    | `"icy-metadata-received"`    | Fired when live ICY/timed metadata is extracted from the active stream.                                                            |
| `IsPlayingChanged`       | `"is-playing-changed"`       | Fired when active playback starts or stops (`isPlaying` toggles).                                                                  |
| `MetadataChanged`        | `"metadata-changed"`         | Fired when active display metadata updates (track switch, manual update, or ICY merge).                                            |
| `PlaybackEnded`          | `"playback-ended"`           | Fired when playback finishes the last item in `playbackOrder`.                                                                     |
| `PlaybackError`          | `"playback-error"`           | Fired when playback encounters a network, decoding, timeout, or unknown error.                                                     |
| `PlaybackSpeedChanged`   | `"playback-speed-changed"`   | Fired when playback speed changes.                                                                                                 |
| `PlaybackStateChanged`   | `"player-state-changed"`     | Fired when the playback lifecycle state changes.                                                                                   |
| `QueueChanged`           | `"queue-changed"`            | Fired whenever the logical queue or its playback order changes.                                                                    |
| `RemoteBackward`         | `"remote-jump-backward"`     | Fired when the user triggers jump backward from system/lock-screen controls.                                                       |
| `RemoteFavorite`         | `"remote-favorite"`          | Fired when the user taps the heart/favorite button from system media controls (Android notification/Auto/Wear, iOS CarPlay/Watch). |
| `RemoteForward`          | `"remote-jump-forward"`      | Fired when the user triggers jump forward from system/lock-screen controls.                                                        |
| `RemoteNext`             | `"remote-next"`              | Fired when the user triggers next track from system/lock-screen/headphone controls.                                                |
| `RemotePause`            | `"remote-pause"`             | Fired when the user triggers pause from system/lock-screen/headphone controls.                                                     |
| `RemotePlay`             | `"remote-play"`              | Fired when the user triggers play from system/lock-screen/headphone controls.                                                      |
| `RemotePrevious`         | `"remote-previous"`          | Fired when the user triggers previous track from system/lock-screen/headphone controls.                                            |
| `RemoteSeek`             | `"remote-seek"`              | Fired when the user scrubs to a position from system/lock-screen controls.                                                         |
| `RemoteStop`             | `"remote-stop"`              | Fired when the user triggers stop from system/lock-screen controls.                                                                |
| `RepeatModeChanged`      | `"repeat-mode-changed"`      | Fired when `repeatMode` changes.                                                                                                   |
| `ShuffleModeChanged`     | `"shuffle-mode-changed"`     | Fired when `shuffleMode` is toggled on or off.                                                                                     |
| `SleepTimerTriggered`    | `"sleep-timer-triggered"`    | Fired when a duration or track-count sleep timer expires and pauses playback.                                                      |
| `TrackChanged`           | `"track-changed"`            | Fired when the active track or its canonical queue index changes.                                                                  |
| `TrackSourceRequested`   | `"track-source-requested"`   | Fired when a track URI is missing, expiring/expired, or fails with a retryable auth/gone error.                                    |
| `VolumeChanged`          | `"volume-changed"`           | Fired when output volume changes.                                                                                                  |

---

## PlaybackState

```ts
const PlaybackState: object;
```

High-level playback lifecycle state.

### Type Declaration

| Name        | Type          | Description                                              |
| ----------- | ------------- | -------------------------------------------------------- |
| `Buffering` | `"buffering"` | Loading or waiting for enough data to continue playback. |
| `Ended`     | `"ended"`     | Playback reached the end of the queue.                   |
| `Error`     | `"error"`     | A fatal playback error occurred.                         |
| `Idle`      | `"idle"`      | No media loaded or playback stopped.                     |
| `Ready`     | `"ready"`     | Media is ready to play or paused on a loaded item.       |

---

## RemoteCommand

```ts
const RemoteCommand: object;
```

System remote transport commands configurable via [TrackPlayer.setRemoteControls](./api-controller.md#trackplayer).

### Type Declaration

| Name           | Type              | Description                                                                                                                                           |
| -------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Favorite`     | `"favorite"`      | Heart/favorite button on Android notifications/Auto/Wear and iOS CarPlay/Watch (`likeCommand`). No-op on Web (unsupported by browser `MediaSession`). |
| `JumpBackward` | `"jump-backward"` | -                                                                                                                                                     |
| `JumpForward`  | `"jump-forward"`  | -                                                                                                                                                     |
| `Next`         | `"next"`          | -                                                                                                                                                     |
| `PlayPause`    | `"play-pause"`    | -                                                                                                                                                     |
| `Previous`     | `"previous"`      | -                                                                                                                                                     |
| `Seek`         | `"seek"`          | -                                                                                                                                                     |
| `Stop`         | `"stop"`          | -                                                                                                                                                     |

---

## RepeatMode

```ts
const RepeatMode: object;
```

Queue repeat and autoplay behavior when reaching track/queue boundaries.

### Type Declaration

| Name       | Type         | Description                                                                                               |
| ---------- | ------------ | --------------------------------------------------------------------------------------------------------- |
| `Autoplay` | `"autoplay"` | Request and preload a recommended track via `Event.AutoplayTrackRequested` at the end of `playbackOrder`. |
| `None`     | `"none"`     | Stop when the last track finishes.                                                                        |
| `Queue`    | `"queue"`    | Loop back to the first track in `playbackOrder` after the last track.                                     |
| `Track`    | `"track"`    | Repeat the current track indefinitely.                                                                    |

---

## TrackPlayer

```ts
const TrackPlayer: object;
```

Primary playback controller for `expo-track-player`.
Call [TrackPlayer.setup](./api-controller.md#trackplayer) once before issuing playback or queue commands.

### Type Declaration

| Name                  | Type                                                             | Description                                                                                                                                                                                                                                                                                                                                      |
| --------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `clearQueue()`        | () => `void`                                                     | Removes all tracks, cancels any active sleep timer and autoplay preload, and resets playback to `Idle`.                                                                                                                                                                                                                                          |
| `next()`              | () => `void`                                                     | Skips to the next track in `playbackOrder` (or promotes/waits for autoplay at the tail).                                                                                                                                                                                                                                                         |
| `pause()`             | () => `void`                                                     | Pauses playback without clearing the queue or sleep timer.                                                                                                                                                                                                                                                                                       |
| `play()`              | () => `void`                                                     | Starts or resumes playback of the active track (or first track in `playbackOrder` if none is active).                                                                                                                                                                                                                                            |
| `previous()`          | () => `void`                                                     | Skips to the previous track in `playbackOrder` (or seeks to `0` when at the start without `RepeatMode.Queue`).                                                                                                                                                                                                                                   |
| `setShuffleMode()`    | (`enabled`) => `void`                                            | Enables or disables shuffle playback order, pinning the active track at `playbackOrder[0]` when enabled.                                                                                                                                                                                                                                         |
| `addEventListener()`  | (`event`, `listener`) => `object`                                | Subscribes to a public [Event](./api-controller.md#event) and returns `{ remove() }` to unsubscribe. Attaching the first `Event.TrackSourceRequested` listener enables lazy/expiring source resolution natively.                                                                                                                                 |
| `addTrack()`          | (`track`) => `void`                                              | Appends a single track to the end of the queue.                                                                                                                                                                                                                                                                                                  |
| `addTracks()`         | (`tracks`) => `void`                                             | Appends multiple tracks to the end of the queue.                                                                                                                                                                                                                                                                                                 |
| `clearSleepTimer()`   | () => `void`                                                     | Cancels any active sleep timer without emitting `Event.SleepTimerTriggered`.                                                                                                                                                                                                                                                                     |
| `getSnapshot()`       | () => [`PlaybackSnapshot`](./api-interfaces.md#playbacksnapshot) | Captures a serializable, detached [PlaybackSnapshot](./api-interfaces.md#playbacksnapshot) of queue and playback settings (excluding sleep timer and live ICY overrides).                                                                                                                                                                        |
| `insertTrack()`       | (`index`, `track`) => `void`                                     | Inserts a single track at canonical queue `index` (clamped to `[0, queue.length]`).                                                                                                                                                                                                                                                              |
| `insertTracks()`      | (`index`, `tracks`) => `void`                                    | Inserts multiple tracks starting at canonical queue `index` (clamped to `[0, queue.length]`).                                                                                                                                                                                                                                                    |
| `moveTrack()`         | (`fromIndex`, `toIndex`) => `void`                               | Moves the track at `fromIndex` to `toIndex`, remapping `currentIndex` and `playbackOrder`.                                                                                                                                                                                                                                                       |
| `removeTrack()`       | (`index`) => `void`                                              | Removes the track at canonical queue `index`.                                                                                                                                                                                                                                                                                                    |
| `removeTracks()`      | (`fromIndex`, `toIndex`) => `void`                               | Removes tracks in the half-open range `[fromIndex, toIndex)` (`toIndex` is exclusive).                                                                                                                                                                                                                                                           |
| `replaceTrack()`      | (`index`, `track`) => `void`                                     | Replaces the track at canonical queue `index`.                                                                                                                                                                                                                                                                                                   |
| `replaceTracks()`     | ( `fromIndex`, `toIndex`, `tracks` ) => `void`                   | Replaces tracks in the half-open range `[fromIndex, toIndex)` (`toIndex` is exclusive).                                                                                                                                                                                                                                                          |
| `reshuffle()`         | (`order?`) => `void`                                             | Re-shuffles the queue and enables shuffle mode (no-op when the queue is empty). Pass a permutation `order` of `[0..queue.length - 1]` to apply an explicit playback order.                                                                                                                                                                       |
| `restoreSnapshot()`   | (`snapshot?`) => `void`                                          | Restores a full or partial [PlaybackSnapshot](./api-interfaces.md#playbacksnapshot) while keeping playback paused. Invalid or unsupported-version inputs are ignored safely.                                                                                                                                                                     |
| `seekTo()`            | (`seconds`) => `void`                                            | Seeks the active track to `seconds` (clamped to `>= 0`). Non-finite values are ignored with a warning.                                                                                                                                                                                                                                           |
| `setBrowseTree()`     | (`tree`) => `void`                                               | Publishes the browsable media tree for Android Auto and CarPlay (no-op on Web).                                                                                                                                                                                                                                                                  |
| `setPlaybackSpeed()`  | (`rate`) => `void`                                               | Sets playback rate clamped to `[0.1, 2.0]`. Store updates once native/web confirms the change.                                                                                                                                                                                                                                                   |
| `setQueue()`          | (`tracks`, `options?`) => `void`                                 | Replaces the entire queue. Use `options.startIndex` and `options.startPlaying` to atomically select and start a track.                                                                                                                                                                                                                           |
| `setRemoteControls()` | (`options`) => `void`                                            | Configures lock-screen, notification, and headphone transport controls.                                                                                                                                                                                                                                                                          |
| `setRepeatMode()`     | (`mode`) => `void`                                               | Sets the active [RepeatMode](./api-controller.md#repeatmode). Invalid values fall back to `RepeatMode.None`.                                                                                                                                                                                                                                     |
| `setSleepTimer()`     | (`target`) => `void`                                             | Arms a sleep timer that pauses playback and emits `Event.SleepTimerTriggered`. Pass `{ duration }` (seconds, wall-clock) or `{ afterTracks }` (floored natural track completions). Empty, both-provided, or invalid inputs call [TrackPlayer.clearSleepTimer](./api-controller.md#trackplayer). Replaces any previously active timer atomically. |
| `setup()`             | (`options?`) => `Promise`\<`void`\>                              | Initializes the underlying native/web player and attaches internal event listeners. Safe to call multiple times (idempotent).                                                                                                                                                                                                                    |
| `setVolume()`         | (`volume`) => `void`                                             | Sets output volume clamped to `[0, 1]`. Store updates once native/web confirms the change.                                                                                                                                                                                                                                                       |
| `skipTo()`            | (`index`) => `void`                                              | Jumps to canonical queue `index`, preserving current playback intent (`playWhenReady`).                                                                                                                                                                                                                                                          |
| `stop()`              | () => `void`                                                     | Stops playback and seeks to `0` without clearing the queue or sleep timer. Use [TrackPlayer.clearQueue](./api-controller.md#trackplayer) to remove all tracks.                                                                                                                                                                                   |
| `updateMetadata()`    | (`metadata`) => `void`                                           | Overrides the active track's displayed metadata in system controls and `useNowPlaying().track` without mutating the queue entry.                                                                                                                                                                                                                 |
