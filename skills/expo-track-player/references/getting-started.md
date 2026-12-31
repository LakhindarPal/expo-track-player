# Getting Started

## Install

```bash
npx expo install expo-track-player expo-asset
```

`expo-asset` is a peer dependency used to resolve static local `require(...)` audio and image assets across queue mutations, metadata updates, and browse trees.

## Config Plugin

Add `expo-track-player` to `app.json` or `app.config.js`:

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

| Option                     | Default | Effect                                                                                            |
| -------------------------- | ------- | ------------------------------------------------------------------------------------------------- |
| `enableBackgroundPlayback` | `true`  | Adds iOS `UIBackgroundModes: ["audio"]` and Android foreground service / `WAKE_LOCK` permissions. |
| `enableAndroidAuto`        | `true`  | Exports `TrackPlayerService` with `MediaBrowserService` and writes `automotive_app_desc.xml`.     |
| `enableCarPlay`            | `true`  | Adds `com.apple.developer.carplay-audio` entitlement and CarPlay scene manifest entry on iOS.     |

Setting `enableBackgroundPlayback: false` also disables Android Auto (even if `enableAndroidAuto: true`), logging a build-time warning because Android Auto requires the background playback service.

Run `npx expo prebuild --clean` or rebuild your native dev client (`npx expo run:android` / `npx expo run:ios`) after changing plugin options.

## Initialize the Player

Call [`TrackPlayer.setup()`](./api-controller.md#trackplayer) before issuing playback commands. It is idempotent and deduplicates concurrent calls. If native setup rejects, internal listeners are cleaned up so `setup()` can be retried later.

```ts
await TrackPlayer.setup({
  contentType: "music", // or "speech"
  pauseOnDisconnect: true,
  audioMixing: "exclusive", // or "mix"
  updateMetadataFromIcy: false,
});
```

| Option                  | Default       | Behavior                                                                                    |
| ----------------------- | ------------- | ------------------------------------------------------------------------------------------- |
| `contentType`           | `"music"`     | `"speech"` hints voice/podcast audio focus & attributes to Android/iOS.                     |
| `pauseOnDisconnect`     | `true`        | Pauses playback automatically when headphones or audio routes disconnect.                   |
| `audioMixing`           | `"exclusive"` | `"exclusive"` claims focus/pauses on interruptions; `"mix"` mixes/ducks instead of pausing. |
| `updateMetadataFromIcy` | `false`       | Merges live ICY timed metadata into Now Playing display metadata automatically.             |

`TrackPlayer.addEventListener()` listeners can be registered before or after `setup()`, isolate exceptions thrown inside callbacks, and unsubscribe via `subscription.remove()`.

| Option                  | Default       | Behavior                                                                                    |
| ----------------------- | ------------- | ------------------------------------------------------------------------------------------- |
| `contentType`           | `"music"`     | `"speech"` hints voice/podcast audio focus & attributes to Android/iOS.                     |
| `pauseOnDisconnect`     | `true`        | Pauses playback automatically when headphones or audio routes disconnect.                   |
| `audioMixing`           | `"exclusive"` | `"exclusive"` claims focus/pauses on interruptions; `"mix"` mixes/ducks instead of pausing. |
| `updateMetadataFromIcy` | `false`       | Merges live ICY timed metadata into Now Playing display metadata automatically.             |

`TrackPlayer.addEventListener()` listeners can be registered before or after `setup()`, isolate exceptions thrown inside callbacks, and unsubscribe via `subscription.remove()`.

### Difference from `react-native-track-player`

`expo-track-player` has a simpler Expo-native API:

| Avoid (RNTP)                                 | Use (`expo-track-player`)                                                                                 |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `TrackPlayer.setupPlayer()`                  | `TrackPlayer.setup(options?)`                                                                             |
| `TrackPlayer.registerPlaybackService()`      | Handled by the Expo config plugin                                                                         |
| `TrackPlayer.getActiveTrack()`               | [`useNowPlaying()`](./api-hooks.md#usenowplaying) or [`Event.TrackChanged`](./api-controller.md#event)    |
| `Capability.*`                               | [`RemoteCommand`](./api-controller.md#remotecommand)                                                      |
| `State.Playing` / `usePlaybackState().state` | [`useIsPlaying()`](./api-hooks.md#useisplaying) + [`usePlaybackState()`](./api-hooks.md#useplaybackstate) |
| `track.url`                                  | `track.uri`                                                                                               |
