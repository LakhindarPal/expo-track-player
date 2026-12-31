# expo-track-player

[![npm version](https://img.shields.io/npm/v/expo-track-player)](https://www.npmjs.com/package/expo-track-player)
[![npm downloads](https://img.shields.io/npm/dm/expo-track-player)](https://www.npmjs.com/package/expo-track-player)
[![Platforms](https://img.shields.io/badge/platforms-Android%20%7C%20iOS%20%7C%20Web-000020)](https://lakhindarpal.github.io/expo-track-player)
[![Expo](https://img.shields.io/badge/expo-SDK%2058-000020?logo=expo&logoColor=white)](https://lakhindarpal.github.io/expo-track-player/guides/getting-started)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

A modern, playback-only audio player module for Expo (iOS, Android, and Web) built with Expo Modules, Media3 (`ExoPlayer` + `DefaultPreloadManager`), `AVQueuePlayer`, and HTML5 Audio + Media Session.

**[Read the Full Documentation →](https://lakhindarpal.github.io/expo-track-player)**

## Features

- Background playback with lock screen / notification controls (including opt-in `RemoteCommand.Favorite`) and audio focus handling
- Queue management with canonical insertion order and shuffle `playbackOrder`
- Gapless **`RepeatMode.Autoplay`** with request-scoped recommendation loading
- On-demand **`Event.TrackSourceRequested`** for lazy URIs, expiring signed URLs (`expiresAt`), and auth/gone retries
- Live stream support with **ICY timed metadata** extraction and optional metadata merging
- **Android Auto**, **CarPlay** (`setBrowseTree`), and **AirPlay** (`AirPlayButton`) support
- Duration & track-count sleep timer (`setSleepTimer`) and serializable snapshots (`getSnapshot` / `restoreSnapshot`)
- Reactive React hooks backed by `useSyncExternalStore`

## Platform Support

| Platform | Implementation                                                                |
| -------- | ----------------------------------------------------------------------------- |
| Android  | Media3 `1.11.2` (`ExoPlayer`, `MediaLibraryService`, `DefaultPreloadManager`) |
| iOS      | `AVQueuePlayer` + `MPNowPlayingInfoCenter` + CarPlay (iOS 16.4+)              |
| Web      | HTML5 `<audio>` (with preload swap) + `navigator.mediaSession`                |

## Installation

```bash
npx expo install expo-track-player expo-asset
```

Add the config plugin to `app.json` / `app.config.js` and rebuild your development client (`npx expo run:android` / `npx expo run:ios`) — Expo Go is not supported because this package includes native code.

```json
{
  "expo": {
    "plugins": [
      [
        "expo-track-player",
        {
          "enableBackgroundPlayback": true,
          "enableAndroidAuto": false,
          "enableCarPlay": false
        }
      ]
    ]
  }
}
```

## Quick Start

```tsx
import {
  Event,
  RemoteCommand,
  RepeatMode,
  TrackPlayer,
  useIsPlaying,
  useNowPlaying,
  useProgress,
} from "expo-track-player";
import { useEffect } from "react";

export function useSetupPlayer() {
  useEffect(() => {
    TrackPlayer.setup({
      contentType: "music",
      pauseOnDisconnect: true,
      updateMetadataFromIcy: true,
    }).then(() => {
      TrackPlayer.setRemoteControls({
        capabilities: [
          RemoteCommand.PlayPause,
          RemoteCommand.Next,
          RemoteCommand.Previous,
          RemoteCommand.Stop,
          RemoteCommand.Seek,
        ],
      });
      TrackPlayer.setQueue([
        {
          id: "track-1",
          uri: "https://example.com/audio.mp3",
          title: "Track One",
          artist: "Artist Name",
          artwork: "https://example.com/cover.jpg",
        },
      ]);
      TrackPlayer.setRepeatMode(RepeatMode.Autoplay);
      TrackPlayer.play();
    });

    const sub = TrackPlayer.addEventListener(Event.AutoplayTrackRequested, (event) => {
      event.setAutoplayTrack({
        id: "recommended-1",
        uri: "https://example.com/next.mp3",
        title: "Recommended Track",
      });
    });

    return () => sub.remove();
  }, []);
}

export function MiniPlayer() {
  const isPlaying = useIsPlaying();
  const { track } = useNowPlaying();
  const { position, duration } = useProgress();
  // ...
}
```

## Documentation

Full guides, platform behavior notes, and JSDoc-generated TypeScript API reference are available at **[lakhindarpal.github.io/expo-track-player](https://lakhindarpal.github.io/expo-track-player)**:

- **[Getting Started](https://lakhindarpal.github.io/expo-track-player/guides/getting-started)** — installation, config plugin options, setup, and remote controls
- **[Playback & Queue](https://lakhindarpal.github.io/expo-track-player/guides/playback-and-queue)** — queue mutations, shuffle `playbackOrder`, repeat modes, and hooks
- **[Autoplay](https://lakhindarpal.github.io/expo-track-player/guides/autoplay)** — gapless `RepeatMode.Autoplay` and `useAutoplayTrack()`
- **[Dynamic Sources](https://lakhindarpal.github.io/expo-track-player/guides/dynamic-sources)** — lazy URIs, `expiresAt` refresh, and 401/403/410 retries
- **[Sleep Timer](https://lakhindarpal.github.io/expo-track-player/guides/sleep-timer)** — duration & track countdowns and edge cases
- **[Snapshots](https://lakhindarpal.github.io/expo-track-player/guides/snapshots)** — saving and restoring playback state
- **[Remote Controls & Cars](https://lakhindarpal.github.io/expo-track-player/guides/remote-controls-and-cars)** — Android Auto, CarPlay, AirPlay, and custom metadata
- **[Live Streams & ICY](https://lakhindarpal.github.io/expo-track-player/guides/live-streams-and-icy)** — HLS/radio streams and ICY timed metadata
- **[Web Support](https://lakhindarpal.github.io/expo-track-player/guides/web)** — browser capabilities and caveats
- **[API Reference](https://lakhindarpal.github.io/expo-track-player/api)** — complete `TrackPlayer`, events, hooks, components, and types
- **LLM Docs:** [`/llms.txt`](https://lakhindarpal.github.io/expo-track-player/llms.txt) · [`/llms-full.txt`](https://lakhindarpal.github.io/expo-track-player/llms-full.txt)

## Agent Skills

This repository includes an [Agent Skill](./skills/expo-track-player/SKILL.md) (generated directly from our docs and JSDoc in [references](./skills/expo-track-player/references/api-controller.md)) to help AI coding agents integrate and debug `expo-track-player` accurately:

```bash
npx skills add LakhindarPal/expo-track-player
```

## License

[MIT](LICENSE)
