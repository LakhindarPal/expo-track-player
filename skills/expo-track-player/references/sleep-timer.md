# Sleep Timer

Arm a sleep timer with [`TrackPlayer.setSleepTimer()`](./api-controller.md#trackplayer) using either wall-clock seconds or a number of natural track completions:

```ts
// Wall-clock countdown (keeps counting while paused)
TrackPlayer.setSleepTimer({ duration: 15 * 60 });

// Pause after the current track finishes
TrackPlayer.setSleepTimer({ afterTracks: 1 });

// Pause after 3 natural completions
TrackPlayer.setSleepTimer({ afterTracks: 3 });

// Cancel either mode without emitting SleepTimerTriggered
TrackPlayer.clearSleepTimer();
```

## Hook & Event

[`useSleepTimer()`](./api-hooks.md#usesleeptimer) returns `SleepTimerState | null`:

- `{ mode: "duration", remainingSeconds: number }` — ticks every second in React using a shared store interval.
- `{ mode: "tracks", remainingTracks: number }` — holds its count cleanly with zero polling.

When a timer reaches `0`, playback pauses cleanly **before** repeating, wrapping (`RepeatMode.Queue`), or promoting autoplay, and [`Event.SleepTimerTriggered`](./api-controller.md#event) emits `{ mode: "duration" | "tracks" }`.

## Edge-Case Behavior

- **Invalid, empty, or both-provided inputs** (`duration <= 0`, `afterTracks < 1`, `NaN`, `{}`, `{ duration, afterTracks }`) call `clearSleepTimer()`.
- **Fractional `afterTracks`** (e.g. `2.7`) floors to an integer (`2`).
- **Replacing a timer** atomically cancels the previous timer (`last write wins`).
- **Manual `skipTo()`, `next()`, `previous()`** and other-track queue edits do not decrement `afterTracks` or cancel either timer.
- **Removing or replacing the current track** keeps `{ afterTracks }` armed with the same `remainingTracks` for the track taking over (unless the queue becomes empty).
- **`RepeatMode.Track` / `Queue` / `Autoplay`:** Every natural completion counts as `1` (so `{ afterTracks: 3 }` with `RepeatMode.Track` loops twice and pauses on the third completion before repeating).
- **Last track ending with `RepeatMode.None`:** Emits `Event.SleepTimerTriggered` only if `remainingTracks` reaches `0` at that boundary; higher remaining counts clear silently.
- **Emptying the queue (`clearQueue()`, removing last track)** clears any armed timer silently without emitting `SleepTimerTriggered`. `stop()` pauses and seeks to `0` without cancelling the timer.
- **Background execution:** Duration and track-count timers execute natively when the app is backgrounded on Android/iOS; Web uses JS timers, which browsers may throttle in inactive tabs.
- **Snapshots:** Sleep timers are ephemeral and excluded from [`PlaybackSnapshot`](./api-interfaces.md#playbacksnapshot).
