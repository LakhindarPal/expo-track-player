---
name: expo-track-player
description: >-
  Use this skill when integrating, configuring, or debugging audio playback with
  expo-track-player in Expo apps (iOS, Android, Web) — including setup, queues,
  shuffle and playbackOrder, RepeatMode.Autoplay, Event.TrackSourceRequested
  (lazy/expiring URLs), remote controls, ICY live-stream metadata, Android
  Auto/CarPlay browse trees, AirPlayButton, sleep timers, and React hooks.
license: MIT
---

# expo-track-player

Playback-only audio module for Expo built on Expo Modules:

- **Android:** Media3 `1.11.2` (`ExoPlayer`, `MediaLibraryService`, `DefaultPreloadManager`)
- **iOS:** `AVQueuePlayer` + `MPNowPlayingInfoCenter` + CarPlay (iOS 16.4+)
- **Web:** HTML5 `<audio>` (preload swap) + `navigator.mediaSession`

For exhaustive method signatures, event payloads, hooks, types, and enums, see [api-reference.md](./references/api-reference.md).

## Do Not Confuse with `react-native-track-player`

`expo-track-player` has a completely different API. Never use RNTP names:

| Avoid (RNTP)                                 | Use (`expo-track-player`)                                                          |
| -------------------------------------------- | ---------------------------------------------------------------------------------- |
| `TrackPlayer.setupPlayer()`                  | `TrackPlayer.setup(options?)`                                                      |
| `TrackPlayer.registerPlaybackService()`      | Not needed (configured via Expo config plugin)                                     |
| `TrackPlayer.getActiveTrack()`               | `useNowPlaying()` or `Event.TrackChanged`                                          |
| `Capability.Play`, `Capability.SkipToNext`   | `RemoteCommand.PlayPause`, `RemoteCommand.Next`, etc.                              |
| `State.Playing` / `usePlaybackState().state` | `useIsPlaying()` (boolean) + `usePlaybackState()` (returns `PlaybackState` string) |
| `useTrackPlayerEvents()`                     | `TrackPlayer.addEventListener(Event.*, cb)` in `useEffect`                         |
| `track.url`                                  | `track.uri`                                                                        |

## 1. Installation & Config Plugin

Install both packages (local `require(...)` resolution uses `expo-asset` as a peer dependency):

```bash
npx expo install expo-track-player expo-asset
```

Expo Go is **not** supported because this package includes native code. Rebuild your dev client (`npx expo run:android` / `npx expo run:ios`) after installing or changing plugin options.

Configure `app.json` / `app.config.js`:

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

- All three options default to `true`.
- Setting `enableBackgroundPlayback: false` disables Android Auto as well (logs a warning, skips `withAndroidAuto`, and removes `TrackPlayerService` and Android Auto manifest metadata, since Android Auto requires the background playback service).

## 2. Core Workflows

### Setup, Remote Controls & UI Hooks

`TrackPlayer.setup()` is idempotent and deduplicates concurrent calls. Listeners registered with `TrackPlayer.addEventListener()` are stored in JS sets, so registering them before or after `setup()` is safe.

```tsx
import {
  AirPlayButton,
  Event,
  PlaybackState,
  RemoteCommand,
  TrackPlayer,
  useIsPlaying,
  useNowPlaying,
  useProgress,
} from "expo-track-player";
import { useEffect } from "react";

export function useSetupPlayer() {
  useEffect(() => {
    let active = true;

    const onError = TrackPlayer.addEventListener(Event.PlaybackError, (err) => {
      console.warn(`[player] ${err.code}: ${err.message}`, err.track?.id);
    });

    TrackPlayer.setup({
      contentType: "music", // or "speech"
      pauseOnDisconnect: true,
      audioMixing: "exclusive", // or "mix"
      updateMetadataFromIcy: true,
    })
      .then(() => {
        if (!active) return;
        TrackPlayer.setRemoteControls({
          capabilities: [
            RemoteCommand.PlayPause,
            RemoteCommand.Next,
            RemoteCommand.Previous,
            RemoteCommand.Stop,
            RemoteCommand.Seek,
          ],
        });
      })
      .catch((error) => {
        console.error("[player] setup failed:", error);
      });

    return () => {
      active = false;
      onError.remove();
    };
  }, []);
}

export function MiniPlayer() {
  const isPlaying = useIsPlaying();
  const { index, track } = useNowPlaying();
  const { position, buffered, duration } = useProgress();
  // AirPlayButton accepts ViewProps and returns null on Android/Web.
  return <AirPlayButton style={{ width: 28, height: 28 }} />;
}
```

Use `useIsPlaying()` or `Event.IsPlayingChanged` to know whether audio is actually producing output — `PlaybackState.Buffering` covers both initial load and mid-playback rebuffering.

### Queue Management & Shuffle

- The queue is stored in canonical insertion order (`useActualQueue()`). Shuffle maintains a separate `playbackOrder: number[]` (`usePlaybackOrder()`) of canonical indices.
- `skipTo(index)` and `useNowPlaying().index` always use the **canonical** queue index.
- `removeTracks(from, to)` and `replaceTracks(from, to, tracks)` use **half-open** ranges `[from, to)` (`to` is exclusive).
- `moveTrack(from, to)` is a no-op when `from === to`.
- `reshuffle(order?)` accepts a custom `order` only if it is a complete, duplicate-free permutation of `0..queue.length - 1`; otherwise it silently generates a random permutation.
- `setQueue(tracks, { startIndex?, startPlaying? })` atomically sets the queue, activates `startIndex` (clamped to `[0, tracks.length - 1]`, pinned at `playbackOrder[0]` when shuffled), and optionally starts playback without loading index `0` first.
- `stop()` immediately resets the JS store (`Idle`, `isPlaying: false`, `index: -1`, empty queue, zeroed progress, cleared sleep timer).

### Gapless `RepeatMode.Autoplay`

1. Enable with `TrackPlayer.setRepeatMode(RepeatMode.Autoplay)`.
2. When playback enters the **last track in playback order** (respecting shuffle), `Event.AutoplayTrackRequested` fires with `{ lastTrack, queue, setAutoplayTrack }` (`queue` is a shallow copy).
3. Call `event.setAutoplayTrack(track)` to preload without mutating the logical queue yet, or `event.setAutoplayTrack(null)` to end playback normally.
4. `setAutoplayTrack` is **single-use and request-scoped** — calling it twice is a no-op, and changing repeat mode, toggling shuffle, mutating the queue, skipping, calling `previous()`, or calling `stop()` cancels the preload and invalidates stale requests. Use `useAutoplayTrack()` to reactively read the currently preloaded recommendation (`Track | null`); it clears automatically whenever the preload is promoted or invalidated.
5. On natural end (gaplessly within the final 2s window on native) or `TrackPlayer.next()`, the recommended track is appended and played. If `setAutoplayTrack` hasn't settled yet on `next()`, the player buffers with a 10s safety timeout.

```ts
const sub = TrackPlayer.addEventListener(Event.AutoplayTrackRequested, async (event) => {
  const next = await fetchRecommendation(event.lastTrack, event.queue);
  event.setAutoplayTrack(next); // Track | null
});
```

### Lazy & Expiring Sources (`Event.TrackSourceRequested`)

- Zero cost for normal tracks — never fires unless a listener is attached **and** one of 3 cases holds:
  1. `reason: "missing"` — `track.uri` is blank/empty (lazy resolution).
  2. `reason: "expired"` — `track.expiresAt` is set and `Date.now() >= track.expiresAt - 10_000`.
  3. `reason: "error"` — HTTP `401`/`403`/`410` on Android/iOS, or `MEDIA_ERR_NETWORK` (`2`) / `MEDIA_ERR_SRC_NOT_SUPPORTED` (`4`) on Web (max 1 reactive retry per load attempt, preserving position and play state).
- `event.resolve(patch | null)` is **single-use and request-scoped** (10s safety timeout; cancelled on skip, `stop()`, `clearQueue()`, or `setQueue()`).
- Resolved patches (`uri`, `headers`, `mimeType`, `expiresAt`) update the queue item and sync back to the JS store. Providing a fresh `uri` with `expiresAt` omitted clears any stale `expiresAt`.

```ts
const sub = TrackPlayer.addEventListener(Event.TrackSourceRequested, async (event) => {
  const fresh = await refreshSignedUrl(event.track.id);
  event.resolve(fresh ? { uri: fresh.url, expiresAt: fresh.expiresAt } : null);
});
```

### Live Streams & ICY Metadata

- Set `isLive: true` on the `Track` and `isLiveStream: true` in `setRemoteControls(...)`.
- Set `updateMetadataFromIcy: true` in `TrackPlayer.setup(...)` to automatically merge timed ICY metadata into Now Playing metadata.
- Listen to `Event.IcyMetadataReceived` (`{ title?, artist?, album?, artwork?, url?, raw? }`) if you also want to render live stream metadata in UI.

### Android Auto, CarPlay & Sleep Timer

- Provide a nested `BrowseNode[]` tree via `TrackPlayer.setBrowseTree(tree)`.
- `TrackPlayer.setSleepTimer({ duration })` starts a wall-clock countdown (keeps ticking while paused); `TrackPlayer.setSleepTimer({ afterTracks })` floors the count and pauses natively before advancing/repeating/promoting autoplay when it hits `0`. Invalid, empty, or both-provided inputs call `clearSleepTimer()`. `Event.SleepTimerTriggered` emits `{ mode: "duration" | "tracks" }`. `useSleepTimer()` returns `SleepTimerState | null` (`{ mode: "duration"; remainingSeconds }` or `{ mode: "tracks"; remainingTracks }`).

## 3. Gotchas & Subtle Contracts

- **Asset resolution:** `addTrack`, `addTracks`, `insertTrack`, `insertTracks`, `replaceTrack`, `replaceTracks`, `setQueue`, `setAutoplayTrack`, `updateMetadata` (`artwork`), and `setBrowseTree` (recursively across `artwork`, `track`, and `children`) automatically resolve local `require(...)` numbers. `TrackSourceRequested`'s `event.resolve(...)` also resolves local `require(...)` numbers for `uri`.
- **Internal request-scoped callbacks:** Never call `setAutoplayTrack`, `resolveTrackSource`, or `setTrackSourceListenerEnabled` directly on `TrackPlayer` — they are internal bridge methods only. Use `event.setAutoplayTrack(...)` and `event.resolve(...)`. `TrackSourceRequested` is listener-gated (`0 ↔ 1` sync toggle, re-synced after `setup()`), so apps without a subscriber fail immediately without a 10s wait.
- **Clamping & silent fallbacks:**
  - `seekTo(s)`: clamped to `[0, Infinity)`; non-finite ignored with warning.
  - `setVolume(v)`: clamped to `[0, 1]`.
  - `setPlaybackSpeed(r)`: clamped to `[0.1, 2.0]`.
  - `setRepeatMode(mode)`: invalid value falls back to `RepeatMode.None`.
  - `setSleepTimer(s)`: `<= 0` or non-finite calls `clearSleepTimer()`.
- **Setup failure cleanup:** If `TrackPlayer.setup()` rejects, internal native listeners are torn down and `setup()` can be retried later.
- **Headers & MIME type:** Pass `headers` and `mimeType` directly on each `Track` for authenticated streams or non-obvious container types.

## 4. Verification Checklist

1. Confirm `expo-track-player` and `expo-asset` are both installed in `package.json`.
2. Confirm the plugin entry exists in `app.json` / `app.config.js` and run `npx expo prebuild --clean` (or rebuild your dev client) after plugin changes.
3. Run TypeScript typechecking (`npx tsc --noEmit`) to verify imports, `Track` fields (`uri`, not `url`), `Event` listeners, and hook return types.
4. Test playback on a development build (not Expo Go), verifying lock screen controls, backgrounding, and `Event.PlaybackError` handling.
