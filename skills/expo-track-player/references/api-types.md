# Types

## AudioContentType

```ts
type AudioContentType = "music" | "speech";
```

Audio content hint used to configure platform audio attributes/session mode.

---

## AudioMixingMode

```ts
type AudioMixingMode = "exclusive" | "mix";
```

Audio focus / mixing behavior with other apps playing audio.

---

## ErrorCode

```ts
type ErrorCode = "network" | "decoding" | "timeout" | "unknown";
```

Normalized playback error category.

---

## Event

```ts
type Event = (typeof Event)[keyof typeof Event];
```

Public events emitted by [TrackPlayer.addEventListener](./api-controller.md#trackplayer).

---

## PlaybackState

```ts
type PlaybackState = (typeof PlaybackState)[keyof typeof PlaybackState];
```

High-level playback lifecycle state.

---

## QueueChangedReason

```ts
type QueueChangedReason =
  | "add"
  | "insert"
  | "remove"
  | "replace"
  | "clear"
  | "move"
  | "reshuffle"
  | "autoplay";
```

Reason why the queue or its playback order changed.

---

## RemoteCommand

```ts
type RemoteCommand = (typeof RemoteCommand)[keyof typeof RemoteCommand];
```

System remote transport commands configurable via [TrackPlayer.setRemoteControls](./api-controller.md#trackplayer).

---

## RepeatMode

```ts
type RepeatMode = (typeof RepeatMode)[keyof typeof RepeatMode];
```

Queue repeat and autoplay behavior when reaching track/queue boundaries.

---

## SleepTimerInput

```ts
type SleepTimerInput =
  | {
      duration: number;
    }
  | {
      afterTracks: number;
    };
```

Input for [TrackPlayer.setSleepTimer](./api-controller.md#trackplayer).
Pass either `{ duration }` (seconds) or `{ afterTracks }` (natural completions), not both.

---

## SleepTimerMode

```ts
type SleepTimerMode = "duration" | "tracks";
```

Active sleep timer countdown mode.

---

## SleepTimerState

```ts
type SleepTimerState =
  | {
      mode: "duration";
      remainingSeconds: number;
    }
  | {
      mode: "tracks";
      remainingTracks: number;
    };
```

Current active sleep timer state returned by [useSleepTimer](./api-hooks.md#usesleeptimer).

---

## TrackChangedReason

```ts
type TrackChangedReason =
  | "completed"
  | "skipped-next"
  | "skipped-previous"
  | "skipped-to"
  | "removed"
  | "replaced"
  | "moved"
  | "repeated"
  | "autoplay";
```

Reason why the active track changed.

---

## TrackSourcePatch

```ts
type TrackSourcePatch = Partial<Pick<Track, "uri" | "headers" | "mimeType" | "expiresAt">>;
```

Partial source fields accepted by [TrackSourceRequestedEvent.resolve](./api-interfaces.md#tracksourcerequestedevent).

---

## TrackSourceRequestedReason

```ts
type TrackSourceRequestedReason = "missing" | "expired" | "error";
```

Reason why `Event.TrackSourceRequested` was emitted.
