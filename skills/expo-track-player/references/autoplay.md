# Autoplay

When [`RepeatMode.Autoplay`](./api-controller.md#repeatmode) is active, `expo-track-player` requests a next track as soon as playback reaches the **last track in playback order** (respecting shuffle).

## Lifecycle

1. Playback enters the final track in `playbackOrder` while `RepeatMode.Autoplay` is active.
2. [`Event.AutoplayTrackRequested`](./api-controller.md#event) fires with `{ lastTrack, queue, setAutoplayTrack }`.
3. Call `event.setAutoplayTrack(track)` to internally preload the track without modifying `useActualQueue()` yet, or call `event.setAutoplayTrack(null)` to let playback end normally.
4. On natural track completion (staged gaplessly in the final `2s` on native) or manual `TrackPlayer.next()`, the recommended track is promoted to the queue and played.

If the user calls `TrackPlayer.next()` before `setAutoplayTrack(...)` responds, the player emits `PlaybackState.Buffering` and waits up to `10s`.

```ts
const sub = TrackPlayer.addEventListener(Event.AutoplayTrackRequested, async (event) => {
  const recommended = await fetchNextTrack(event.lastTrack, event.queue);
  // Single-use and request-scoped:
  event.setAutoplayTrack(recommended);
});
```

## Reactive Preload UI

Use [`useAutoplayTrack()`](./api-hooks.md#useautoplaytrack) to show an "Up Next (Autoplay)" preview row in your UI. It returns the preloaded `Track | null` and clears automatically whenever:

- The recommendation promotes into the queue
- `RepeatMode` changes away from `RepeatMode.Autoplay`
- Shuffle is toggled or the queue is mutated
- Playback skips (`skipTo`, `previous`) or `clearQueue()` is called
