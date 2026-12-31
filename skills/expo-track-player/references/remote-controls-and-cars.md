# Remote Controls, Cars & AirPlay

## System Media Controls

Configure transport capabilities with [`TrackPlayer.setRemoteControls()`](./api-controller.md#trackplayer) after `TrackPlayer.setup()`:

```ts
import { Event, RemoteCommand, TrackPlayer } from "expo-track-player";

TrackPlayer.setRemoteControls({
  capabilities: [
    RemoteCommand.PlayPause,
    RemoteCommand.Next,
    RemoteCommand.Previous,
    RemoteCommand.Stop,
    RemoteCommand.Seek,
  ],
  forwardInterval: 15,
  backwardInterval: 15,
});

const sub = TrackPlayer.addEventListener(Event.RemoteSeek, ({ position }) => {
  console.log("User scrubbed to", position);
});
```

On Android, Media3's built-in `DefaultMediaNotificationProvider` and `setMediaButtonPreferences` drive phone notifications, lock-screen controls, and Android Auto from a single source of truth. On iOS, `MPRemoteCommandCenter` targets are registered once and toggled cleanly via capabilities.

- **`forwardInterval` / `backwardInterval`** default to `10` seconds across all platforms (minimum `0.1s` on iOS/Web); set `isLiveStream: true` to hide timeline scrubbers on live broadcasts.
- **Native execution + JS events:** Remote transport commands execute natively and emit their matching [`Event`](./api-controller.md#event) notifications (`RemotePlay`, `RemotePause`, `RemoteNext`, `RemotePrevious`, `RemoteSeek`, `RemoteForward`, `RemoteBackward`, `RemoteStop`).

### Overriding Active Metadata

Use `TrackPlayer.updateMetadata({ title, artist, album, artwork })` to update system controls and `useNowPlaying().track` without mutating the underlying queue entry. Numeric `require(...)` artwork assets are resolved automatically.

## Android Auto & CarPlay Browse Trees

Publish a hierarchical [`BrowseNode`](./api-interfaces.md#browsenode) array via `TrackPlayer.setBrowseTree()`:

```ts
TrackPlayer.setBrowseTree([
  {
    id: "favorites",
    title: "Favorites",
    children: [
      {
        id: "fav-1",
        title: "Track One",
        subtitle: "Artist Name",
        track: { id: "1", uri: "https://example.com/1.mp3", title: "Track One" },
      },
    ],
  },
]);
```

Selecting a playable leaf node queues its sibling playable tracks starting at that item and begins playback atomically on both Android Auto and CarPlay. Numeric `artwork` and nested `track` assets inside `BrowseNode` trees are resolved recursively.

## AirPlay (iOS)

Render [`AirPlayButton`](./api-hooks.md#airplaybutton) (`AVRoutePickerView`) in your UI — it accepts standard `ViewProps` and renders `null` on Android and Web:

```tsx
import { AirPlayButton } from "expo-track-player";

<AirPlayButton style={{ width: 28, height: 28 }} />;
```
