# Playback & Queue

## Transport Controls

- `TrackPlayer.play()` / `TrackPlayer.pause()`
- `TrackPlayer.stop()` (pauses and seeks to `0` without clearing the queue or sleep timer)
- `TrackPlayer.next()` / `TrackPlayer.previous()` (steps forward or backward in `playbackOrder`)
- `TrackPlayer.seekTo(seconds)` (clamped to `>= 0`)
- `TrackPlayer.skipTo(index)` (canonical queue index; preserves current playback intent)

[`PlaybackState.Buffering`](./api-controller.md#playbackstate) covers both initial load and mid-playback rebuffering. Combine [`usePlaybackState()`](./api-hooks.md#useplaybackstate), [`useIsPlaying()`](./api-hooks.md#useisplaying), and [`useProgress()`](./api-hooks.md#useprogress) (`{ position, buffered, duration }`) for playback UI:

- Use `useIsPlaying()` to know whether audio is actively producing output.
- Subscribe to [`Event.PlaybackError`](./api-controller.md#event) (`{ code, message, trackIndex?, track? }`, where `code` is `"network" | "decoding" | "timeout" | "unknown"`) and `Event.PlaybackEnded` (`{ lastIndex, lastTrack }`) for failure handling and end-of-queue completion hooks.

## Queue & Shuffle Model

`expo-track-player` keeps two distinct concepts:

- **Logical queue (`useActualQueue()`):** tracks in canonical insertion order (`0..n-1`).
- **Playback order (`usePlaybackOrder()`):** canonical indices in play order (sequential `[0..n-1]` when shuffle is off; shuffled with the active track pinned at index `0` when shuffle is enabled).

```ts
TrackPlayer.setQueue(tracks, { startIndex: 2, startPlaying: true });
```

Passing `startIndex` and `startPlaying` to [`TrackPlayer.setQueue()`](./api-controller.md#trackplayer) atomically jumps to that track without loading index `0` first.

### Mutations

- `addTrack(track)` / `addTracks(tracks)`
- `insertTrack(index, track)` / `insertTracks(index, tracks)`
- `removeTrack(index)` / `removeTracks(from, to)` (**half-open** `[from, to)`, `to` exclusive)
- `replaceTrack(index, track)` / `replaceTracks(from, to, tracks)` (**half-open** `[from, to)`)
- `moveTrack(fromIndex, toIndex)` (no-op when `fromIndex === toIndex`)
- `reshuffle(order?)` (applies a valid complete permutation of `0..n-1` or generates a new random order; no-op on empty queues)
- `clearQueue()` (removes all tracks and cancels active sleep timers and autoplay preloads)

## Settings & Repeat Modes

- `TrackPlayer.setVolume(volume)` — clamped to `[0, 1]`
- `TrackPlayer.setPlaybackSpeed(rate)` — clamped to `[0.1, 2.0]`
- `TrackPlayer.setShuffleMode(enabled)` — pins current track at `playbackOrder[0]` when enabled
- `TrackPlayer.setRepeatMode(mode)` — [`RepeatMode.None`](./api-controller.md#repeatmode), `RepeatMode.Track`, `RepeatMode.Queue`, or `RepeatMode.Autoplay`

Settings updates are confirmed by native/web events before [`useVolume()`](./api-hooks.md#usevolume), [`usePlaybackSpeed()`](./api-hooks.md#useplaybackspeed), [`useShuffleMode()`](./api-hooks.md#useshufflemode), and [`useRepeatMode()`](./api-hooks.md#userepeatmode) update. Calling `setVolume` or `setPlaybackSpeed` with the current value is a no-op.

## Edge Cases & Input Validation

- **Mutating the active track:**
  - Removing the active track emits `Event.TrackChanged` with `reason: "removed"` and advances to the next track in `playbackOrder` (or resets to `Idle` if the queue becomes empty).
  - Replacing the active track emits `reason: "replaced"` and reloads the replacement item.
  - Moving or shifting the active track emits `reason: "moved"` while continuing playback seamlessly and preserving active metadata overlays.
- **Clamping & invalid inputs:**
  - Non-finite values passed to `seekTo()`, `setVolume()`, or `setPlaybackSpeed()` are ignored with a warning; valid numbers clamp to `[0, Infinity)`, `[0, 1]`, and `[0.1, 2.0]`.
  - `insertTrack()` / `insertTracks()` normalize non-integer or negative indices to `0`.
  - `skipTo()`, `removeTrack()`, `replaceTrack()`, and `moveTrack()` require non-negative integer indices; empty or inverted `[from, to)` ranges on `removeTracks()` / `replaceTracks()` are ignored safely.
  - Invalid `RepeatMode` values fall back to `RepeatMode.None`.
- **Local asset resolution:** Static `require(...)` numeric assets for `uri` and `artwork` are resolved automatically across all queue methods, `updateMetadata()`, `setBrowseTree()`, `event.setAutoplayTrack()`, and `TrackSourceRequested` `event.resolve()`.
