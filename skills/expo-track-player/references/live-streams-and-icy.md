# Live Streams & ICY Metadata

Mark live streams with `isLive: true` on the [`Track`](./api-interfaces.md#track) (optionally override with `isLiveStream` in [`RemoteControlConfig`](./api-interfaces.md#remotecontrolconfig) — when omitted, all platforms fall back to the active track's `isLive` value):

```ts
await TrackPlayer.setup({
  updateMetadataFromIcy: true,
});

TrackPlayer.setQueue([
  {
    id: "radio-1",
    uri: "https://stream.example.com/live.mp3",
    title: "Live FM",
    isLive: true,
  },
]);
```

## Subscribing to Stream Metadata

- [`Event.IcyMetadataReceived`](./api-controller.md#event) emits `{ title?, artist?, album?, artwork?, url?, raw? }` whenever ICY metadata changes (duplicate consecutive payloads are deduplicated). On Android, only actual ICY (`IcyInfo`) frames are emitted — non-ICY ID3/Vorbis frames are ignored.
- Live streams report `duration: 0` in [`useProgress()`](./api-hooks.md#useprogress) across all platforms.
- When `StreamTitle` uses `"Artist - Title"` format, all three platforms split on the first `" - "` into `artist` and `title`.
- When `updateMetadataFromIcy: true`, incoming metadata is merged automatically over the active track's display metadata (triggering [`Event.MetadataChanged`](./api-controller.md#event), updating system controls, and updating `useNowPlaying().track` without mutating `useActualQueue()`).

## Web CORS Note

On Web, HTML5 `<audio>` elements do not expose raw ICY in-band frames directly. When `track.isLive` and `updateMetadataFromIcy: true` are both set, `WebTrackPlayer` opens a separate [`fetch`](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API) request with `Icy-MetaData: 1` and deinterleaves metadata, which **doubles stream bandwidth** and requires the streaming server to allow CORS reads and expose the `icy-metaint` header (`Access-Control-Expose-Headers: icy-metaint`).
