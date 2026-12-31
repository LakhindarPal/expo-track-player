# Dynamic & Expiring Sources

For standard tracks with a non-empty, unexpired `uri`, [`Event.TrackSourceRequested`](./api-controller.md#event) **never fires** — there is zero JS bridge round-trip or preload latency. It is also listener-gated: when no listener is attached, errors fail immediately with no wait.

## When It Fires

With at least one listener subscribed via `TrackPlayer.addEventListener(Event.TrackSourceRequested, ...)`, requests fire in three cases:

1. **`reason: "missing"`** — `track.uri` is blank (`""`), enabling lazy resolution just before playback.
2. **`reason: "expired"`** — `track.expiresAt` (Unix ms) is within `10s` of expiry (`Date.now() >= track.expiresAt - 10_000`).
3. **`reason: "error"`** — HTTP `401`, `403`, or `410` on Android/iOS, or `MEDIA_ERR_NETWORK` (`2`) / `MEDIA_ERR_SRC_NOT_SUPPORTED` (`4`) on Web (at most **1 retry** per load attempt, resuming at the previous position and play state).

```ts
const sub = TrackPlayer.addEventListener(Event.TrackSourceRequested, async (event) => {
  const fresh = await refreshSignedUrl(event.track.id);
  // Single-use and request-scoped (10s timeout):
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

## Notes & Asset Resolution

- Calling `event.resolve(patch)` updates the track in the logical queue and syncs it to [`useActualQueue()`](./api-hooks.md#useactualqueue) and [`useNowPlaying()`](./api-hooks.md#usenowplaying).
- Supplying a fresh `uri` with `expiresAt` omitted clears any stale `expiresAt` on the track.
- `event.resolve({ uri: require("./local.mp3") })` resolves numeric local assets automatically before forwarding natively.
- Skipping, `clearQueue()`, `setQueue()`, or shifting/removing/replacing the pending index cancels the request and ignores late `resolve()` calls. `stop()` keeps the pending request armed with `wasPlaying: false` and `resumePosition: 0`.
