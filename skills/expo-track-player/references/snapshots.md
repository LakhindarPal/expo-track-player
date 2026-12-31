# Snapshots & Persistence

Capture a serializable, detached [`PlaybackSnapshot`](./api-interfaces.md#playbacksnapshot) with `TrackPlayer.getSnapshot()` and restore it later with `TrackPlayer.restoreSnapshot()`:

```ts
import AsyncStorage from "@react-native-async-storage/async-storage";
import { TrackPlayer } from "expo-track-player";

// Save state
const snapshot = TrackPlayer.getSnapshot();
await AsyncStorage.setItem("player-snapshot", JSON.stringify(snapshot));

// Restore later (always starts paused)
const raw = await AsyncStorage.getItem("player-snapshot");
if (raw) {
  TrackPlayer.restoreSnapshot(JSON.parse(raw));
}
```

## What Is Preserved

- `version` (currently `1`), `queue` (deep-cloned without live ICY overlays), canonical `currentIndex`, `currentTime`, `playbackOrder`
- `repeatMode`, `shuffleMode`, `playbackSpeed`, `volume`, and `savedAt`

## Behavior Notes

- `restoreSnapshot()` restores **paused** (`startPlaying: false`) so opening the app never auto-blasts audio unexpectedly.
- Partial snapshots (e.g., `{ volume: 0.7, shuffleMode: false }`) apply only the provided valid fields; invalid objects or unsupported `version !== 1` values are ignored safely with a warning.
- Restored values are sanitized automatically: `volume` clamps to `[0, 1]`, `playbackSpeed` clamps to `[0.1, 2.0]`, `currentTime` clamps to `>= 0`, out-of-range `currentIndex` clamps safely, malformed track items are skipped, and invalid `playbackOrder` permutations fall back cleanly.
- Active sleep timers are ephemeral and excluded from snapshots.
- On Web, seeks to `currentTime` applied before `loadedmetadata` automatically defer until metadata is ready.
