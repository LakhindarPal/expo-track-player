# Web Support

On Web, `expo-track-player` runs on `WebTrackPlayer` backed by HTML5 `<audio>` and `navigator.mediaSession`. No native build or extra config is needed.

## Platform Behavior

- **Next-track preloading:** Non-live upcoming tracks (and [`RepeatMode.Autoplay`](./api-controller.md#repeatmode) recommendations) preload into a background `<audio>` element that swaps cleanly on transition without calling `load()` again.
- **Playback intent parity:** `skipTo()`, `next()`, `previous()`, and queue mutations preserve `playWhenReady`, ignoring transient `<audio>.load()` `pause` events during intentional track switches.
- **Deferred seeks:** Calls to `seekTo()` while `readyState === 0` (`HAVE_METADATA` not reached yet) defer cleanly and apply once `loadedmetadata` fires (useful for mid-track error retries and snapshot restores).
- **Safari Media Session:** Remote commands and metadata are reasserted automatically once audio starts playing (iOS Safari ignores Media Session updates before active output).

## Platform Differences

| Feature                                         | Behavior on Web                                                                                             |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `setBrowseTree()`                               | No-op (Android Auto / CarPlay are native-only).                                                             |
| [`AirPlayButton`](./api-hooks.md#airplaybutton) | Renders `null`.                                                                                             |
| `SetupOptions` native audio hints               | `contentType`, `pauseOnDisconnect`, and `audioMixing` are ignored on Web.                                   |
| Autoplay cold start                             | Browsers require a user gesture before `.play()` is allowed when starting unmuted audio.                    |
| Sleep timer backgrounding                       | Uses JS timers on Web (may pause/throttle in suspended browser tabs, unlike native timers).                 |
| Live ICY metadata                               | Opens a second `fetch` stream (2× bandwidth); requires CORS + `Access-Control-Expose-Headers: icy-metaint`. |
| `headers` on `Track`                            | HTML5 `<audio>` cannot send custom HTTP request headers; ignored by browsers.                               |
