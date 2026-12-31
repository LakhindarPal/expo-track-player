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

On Android, Media3's built-in `DefaultMediaNotificationProvider`, `ForwardingSimpleBasePlayer`, and `setMediaButtonPreferences` drive phone notifications, lock-screen controls, and Android Auto from a single `MediaLibrarySession` (accepting only trusted system/auto/companion/own-package callers). On iOS, `MPRemoteCommandCenter` targets are registered once and kept synced as queue state or `isLive` changes.

- **`forwardInterval` / `backwardInterval`** default to `10` seconds across all platforms (minimum `0.1s` on iOS/Web); when `isLiveStream` is omitted, seeking and jump controls automatically follow the active track's `isLive` flag.
- **Strict `capabilities`:** Passing `capabilities: []` disables all remote controls (including `PlayPause`) uniformly across Android, iOS, and Web.
- **Primary slot priority:** When both `Next`/`Previous` and `JumpForward`/`JumpBackward` are requested together, `Next`/`Previous` take the primary lock-screen/notification slots on both Android and iOS (on Android, skip ±interval moves to overflow; on iOS, skip is disabled whenever `Next`/`Previous` are requested to avoid an asymmetric last-track layout). Omit `Next`/`Previous` for podcast-style skip controls in the primary slots.
- **Native execution + JS events:** Remote transport commands execute directly and emit their matching [`Event`](./api-controller.md#event) notifications (`RemotePlay`, `RemotePause`, `RemoteNext`, `RemotePrevious`, `RemoteSeek`, `RemoteForward`, `RemoteBackward`, `RemoteStop`, `RemoteFavorite`).

### Favorite / Heart Button

Opt in with `RemoteCommand.Favorite` and initialize each track with `isFavorite?: boolean` (so the heart resets automatically on track switches). When the user taps the heart, listen for `Event.RemoteFavorite`, persist the toggle in your app, and update the system UI with `TrackPlayer.updateMetadata({ isFavorite })`:

```ts
TrackPlayer.setRemoteControls({
  capabilities: [
    RemoteCommand.PlayPause,
    RemoteCommand.Next,
    RemoteCommand.Previous,
    RemoteCommand.Seek,
    RemoteCommand.Favorite,
  ],
});

TrackPlayer.setQueue([{ id: "1", uri: "https://example.com/1.mp3", isFavorite: true }]);

const favSub = TrackPlayer.addEventListener(Event.RemoteFavorite, () => {
  const next = !isFav;
  saveFavorite(currentTrack.id, next);
  TrackPlayer.updateMetadata({ isFavorite: next });
});
```

- **Android (Media3):** Rendered in the notification/lock-screen overflow slot, Android Auto, and Wear OS using `ICON_HEART_FILLED` / `ICON_HEART_UNFILLED` and `HeartRating`.
- **iOS (`MPRemoteCommandCenter`):** Wired to `likeCommand` (`isActive` reflects `isFavorite`). Appears on CarPlay, Apple Watch, and supported accessories (Apple generally hides `likeCommand` on the iOS Lock Screen).
- **Web (`MediaSession`):** Clean no-op (the W3C `MediaSessionAction` spec has no favorite/like action).

### Overriding Active Metadata

Use `TrackPlayer.updateMetadata({ title, artist, album, artwork, isFavorite })` to update system controls and `useNowPlaying().track` without mutating the underlying queue entry. Numeric `require(...)` artwork assets are resolved automatically.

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
