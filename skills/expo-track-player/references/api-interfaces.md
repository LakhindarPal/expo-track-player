# Interfaces

## AudioMetadata

Metadata fields displayed in system media controls and `useNowPlaying().track`.

### Properties

| Property      | Type                 | Description                                                                                               |
| ------------- | -------------------- | --------------------------------------------------------------------------------------------------------- |
| `album?`      | `string`             | -                                                                                                         |
| `artist?`     | `string`             | -                                                                                                         |
| `artwork?`    | `string` \| `number` | Artwork URL or static `require(...)` image asset module ID.                                               |
| `isFavorite?` | `boolean`            | Updates the favorite/heart state in Android/iOS system controls when `RemoteCommand.Favorite` is enabled. |
| `title?`      | `string`             | -                                                                                                         |

---

## AutoplayTrackRequestedEvent

Payload for `Event.AutoplayTrackRequested`.

### Properties

| Property           | Type                                           | Description                                                                                                                            |
| ------------------ | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `lastTrack`        | [`Track`](./api-interfaces.md#track) \| `null` | -                                                                                                                                      |
| `queue`            | [`Track`](./api-interfaces.md#track)[]         | -                                                                                                                                      |
| `setAutoplayTrack` | (`track`) => `void`                            | Single-use, request-scoped callback to supply the recommended track (or pass `null` to end playback normally when the queue finishes). |

---

## BrowseNode

Node in the hierarchical media browse tree for Android Auto and CarPlay.

### Properties

| Property    | Type                                 | Description                                                                                         |
| ----------- | ------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `artwork?`  | `string` \| `number`                 | Optional artwork URL or static `require(...)` image asset module ID.                                |
| `children?` | `BrowseNode`[]                       | Nested child nodes for browsable folders/collections.                                               |
| `extras?`   | `Record`\<`string`, `unknown`\>      | Arbitrary app-specific metadata attached to this node.                                              |
| `id`        | `string`                             | Unique node identifier within the browse tree.                                                      |
| `subtitle?` | `string`                             | Optional secondary subtitle text.                                                                   |
| `title`     | `string`                             | Primary display title.                                                                              |
| `track?`    | [`Track`](./api-interfaces.md#track) | Playable track for leaf nodes. Selecting a leaf queues its playable siblings starting at this node. |

---

## EventPayloadMap

Maps each public [Event](./api-controller.md#event) name to the payload type passed to its listener.

### Properties

| Property                   | Type                                                                             |
| -------------------------- | -------------------------------------------------------------------------------- |
| `autoplay-track-requested` | [`AutoplayTrackRequestedEvent`](./api-interfaces.md#autoplaytrackrequestedevent) |
| `icy-metadata-received`    | [`IcyMetadataEvent`](./api-interfaces.md#icymetadataevent)                       |
| `is-playing-changed`       | [`IsPlayingChangedEvent`](./api-interfaces.md#isplayingchangedevent)             |
| `metadata-changed`         | [`MetadataChangedEvent`](./api-interfaces.md#metadatachangedevent)               |
| `playback-ended`           | [`PlaybackEndedEvent`](./api-interfaces.md#playbackendedevent)                   |
| `playback-error`           | [`PlaybackErrorEvent`](./api-interfaces.md#playbackerrorevent)                   |
| `playback-speed-changed`   | [`PlaybackSpeedChangedEvent`](./api-interfaces.md#playbackspeedchangedevent)     |
| `player-state-changed`     | [`PlaybackStateChangedEvent`](./api-interfaces.md#playbackstatechangedevent)     |
| `queue-changed`            | [`QueueChangedEvent`](./api-interfaces.md#queuechangedevent)                     |
| `remote-favorite`          | `void`                                                                           |
| `remote-jump-backward`     | [`RemoteBackwardEvent`](./api-interfaces.md#remotebackwardevent)                 |
| `remote-jump-forward`      | [`RemoteForwardEvent`](./api-interfaces.md#remoteforwardevent)                   |
| `remote-next`              | `void`                                                                           |
| `remote-pause`             | `void`                                                                           |
| `remote-play`              | `void`                                                                           |
| `remote-previous`          | `void`                                                                           |
| `remote-seek`              | [`RemoteSeekEvent`](./api-interfaces.md#remoteseekevent)                         |
| `remote-stop`              | `void`                                                                           |
| `repeat-mode-changed`      | [`RepeatModeChangedEvent`](./api-interfaces.md#repeatmodechangedevent)           |
| `shuffle-mode-changed`     | [`ShuffleModeChangedEvent`](./api-interfaces.md#shufflemodechangedevent)         |
| `sleep-timer-triggered`    | [`SleepTimerTriggeredEvent`](./api-interfaces.md#sleeptimertriggeredevent)       |
| `track-changed`            | [`TrackChangedEvent`](./api-interfaces.md#trackchangedevent)                     |
| `track-source-requested`   | [`TrackSourceRequestedEvent`](./api-interfaces.md#tracksourcerequestedevent)     |
| `volume-changed`           | [`VolumeChangedEvent`](./api-interfaces.md#volumechangedevent)                   |

---

## IcyMetadataEvent

Metadata parsed from a live ICY/timed metadata frame.

### Properties

| Property   | Type     | Description                                   |
| ---------- | -------- | --------------------------------------------- |
| `album?`   | `string` | -                                             |
| `artist?`  | `string` | -                                             |
| `artwork?` | `string` | -                                             |
| `raw?`     | `string` | Raw unparsed metadata payload when available. |
| `title?`   | `string` | -                                             |
| `url?`     | `string` | -                                             |

---

## IsPlayingChangedEvent

Payload for `Event.IsPlayingChanged`.

### Properties

| Property    | Type      |
| ----------- | --------- |
| `isPlaying` | `boolean` |

---

## MetadataChangedEvent

Payload for `Event.MetadataChanged`.

### Properties

| Property   | Type                                                 |
| ---------- | ---------------------------------------------------- |
| `metadata` | [`AudioMetadata`](./api-interfaces.md#audiometadata) |

---

## NowPlaying

Active track state returned by [useNowPlaying](./api-hooks.md#usenowplaying).

### Properties

| Property | Type                                           | Description                                                                          |
| -------- | ---------------------------------------------- | ------------------------------------------------------------------------------------ |
| `index`  | `number`                                       | Canonical index inside the queue (`-1` when empty or unset).                         |
| `track`  | [`Track`](./api-interfaces.md#track) \| `null` | Active track merged with any live metadata overrides, or `null` when none is active. |

---

## PlaybackEndedEvent

Payload for `Event.PlaybackEnded`.

### Properties

| Property    | Type                                           |
| ----------- | ---------------------------------------------- |
| `lastIndex` | `number`                                       |
| `lastTrack` | [`Track`](./api-interfaces.md#track) \| `null` |

---

## PlaybackErrorEvent

Payload for `Event.PlaybackError`.

### Properties

| Property      | Type                                    |
| ------------- | --------------------------------------- |
| `code`        | [`ErrorCode`](./api-types.md#errorcode) |
| `message`     | `string`                                |
| `track?`      | [`Track`](./api-interfaces.md#track)    |
| `trackIndex?` | `number`                                |

---

## PlaybackSnapshot

Serializable playback state snapshot returned by [TrackPlayer.getSnapshot](./api-controller.md#trackplayer). Sleep timers are excluded.

### Properties

| Property        | Type                                      | Description                                                      |
| --------------- | ----------------------------------------- | ---------------------------------------------------------------- |
| `currentIndex`  | `number`                                  | Active canonical queue index (`-1` when empty or out of bounds). |
| `currentTime`   | `number`                                  | Playback position in seconds (`>= 0`).                           |
| `playbackOrder` | `number`[]                                | Canonical-index playback order matching `queue`.                 |
| `playbackSpeed` | `number`                                  | Playback rate in `[0.1, 2.0]`.                                   |
| `queue`         | [`Track`](./api-interfaces.md#track)[]    | Copy of the logical queue without live ICY metadata overlays.    |
| `repeatMode`    | [`RepeatMode`](./api-types.md#repeatmode) | -                                                                |
| `savedAt`       | `number`                                  | Unix timestamp in milliseconds when the snapshot was captured.   |
| `shuffleMode`   | `boolean`                                 | -                                                                |
| `version`       | `1`                                       | Snapshot schema version (currently `1`).                         |
| `volume`        | `number`                                  | Output volume in `[0, 1]`.                                       |

---

## PlaybackSpeedChangedEvent

Payload for `Event.PlaybackSpeedChanged`.

### Properties

| Property        | Type     |
| --------------- | -------- |
| `currentSpeed`  | `number` |
| `previousSpeed` | `number` |

---

## PlaybackStateChangedEvent

Payload for `Event.PlaybackStateChanged`.

### Properties

| Property        | Type                                            |
| --------------- | ----------------------------------------------- |
| `currentState`  | [`PlaybackState`](./api-types.md#playbackstate) |
| `previousState` | [`PlaybackState`](./api-types.md#playbackstate) |

---

## Progress

Playback timing snapshot in seconds returned by [useProgress](./api-hooks.md#useprogress).

### Properties

| Property   | Type     | Description                                                 |
| ---------- | -------- | ----------------------------------------------------------- |
| `buffered` | `number` | Buffered position in seconds.                               |
| `duration` | `number` | Total media duration in seconds (`0` when unknown or live). |
| `position` | `number` | Current playback position in seconds.                       |

---

## QueueChangedEvent

Payload for `Event.QueueChanged`.

### Properties

| Property        | Type                                                      |
| --------------- | --------------------------------------------------------- |
| `playbackOrder` | `number`[]                                                |
| `queue`         | [`Track`](./api-interfaces.md#track)[]                    |
| `reason`        | [`QueueChangedReason`](./api-types.md#queuechangedreason) |

---

## RemoteBackwardEvent

Payload for `Event.RemoteBackward`.

### Properties

| Property   | Type     | Description                        |
| ---------- | -------- | ---------------------------------- |
| `interval` | `number` | Backward jump interval in seconds. |

---

## RemoteControlConfig

Configuration for lock-screen, notification, and headphone remote controls.

### Properties

| Property            | Type                                              | Description                                                                           |
| ------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `backwardInterval?` | `number`                                          | Backward jump interval in seconds for `RemoteCommand.JumpBackward`. Defaults to `10`. |
| `capabilities`      | [`RemoteCommand`](./api-types.md#remotecommand)[] | Remote transport commands to expose in system media controls.                         |
| `forwardInterval?`  | `number`                                          | Forward jump interval in seconds for `RemoteCommand.JumpForward`. Defaults to `10`.   |
| `isLiveStream?`     | `boolean`                                         | Marks the active item as a live stream, disabling seeking controls in system UI.      |

---

## RemoteForwardEvent

Payload for `Event.RemoteForward`.

### Properties

| Property   | Type     | Description                       |
| ---------- | -------- | --------------------------------- |
| `interval` | `number` | Forward jump interval in seconds. |

---

## RemoteSeekEvent

Payload for `Event.RemoteSeek`.

### Properties

| Property   | Type     | Description                       |
| ---------- | -------- | --------------------------------- |
| `position` | `number` | Requested seek target in seconds. |

---

## RepeatModeChangedEvent

Payload for `Event.RepeatModeChanged`.

### Properties

| Property       | Type                                      |
| -------------- | ----------------------------------------- |
| `currentMode`  | [`RepeatMode`](./api-types.md#repeatmode) |
| `previousMode` | [`RepeatMode`](./api-types.md#repeatmode) |

---

## SetQueueOptions

Options for [TrackPlayer.setQueue](./api-controller.md#trackplayer).

### Properties

| Property        | Type      | Description                                                                         |
| --------------- | --------- | ----------------------------------------------------------------------------------- |
| `startIndex?`   | `number`  | Canonical queue index to make active. Clamped to `[0, tracks.length - 1]`.          |
| `startPlaying?` | `boolean` | Whether to start playback immediately after setting the queue. Defaults to `false`. |

---

## SetupOptions

Configuration passed to [TrackPlayer.setup](./api-controller.md#trackplayer).

### Properties

| Property                 | Type                                                  | Description                                                                                                            |
| ------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `audioMixing?`           | [`AudioMixingMode`](./api-types.md#audiomixingmode)   | `"exclusive"` requests audio focus / interrupts other apps; `"mix"` mixes with other audio. Defaults to `"exclusive"`. |
| `contentType?`           | [`AudioContentType`](./api-types.md#audiocontenttype) | Hints whether audio is music or spoken word. Defaults to `"music"`.                                                    |
| `pauseOnDisconnect?`     | `boolean`                                             | Pause automatically when headphones or Bluetooth audio disconnect. Defaults to `true`.                                 |
| `updateMetadataFromIcy?` | `boolean`                                             | Automatically merge incoming ICY stream metadata into the active track's displayed metadata. Defaults to `false`.      |

---

## ShuffleModeChangedEvent

Payload for `Event.ShuffleModeChanged`.

### Properties

| Property          | Type      |
| ----------------- | --------- |
| `currentEnabled`  | `boolean` |
| `previousEnabled` | `boolean` |

---

## SleepTimerTriggeredEvent

Payload for `Event.SleepTimerTriggered`.

### Properties

| Property | Type                                              |
| -------- | ------------------------------------------------- |
| `mode`   | [`SleepTimerMode`](./api-types.md#sleeptimermode) |

---

## Track

A playable audio item in the queue.

### Properties

| Property      | Type                            | Description                                                                                                                                            |
| ------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `album?`      | `string`                        | Album or collection name.                                                                                                                              |
| `artist?`     | `string`                        | Artist or creator name.                                                                                                                                |
| `artwork?`    | `string` \| `number`            | Artwork URL or static `require(...)` image asset module ID.                                                                                            |
| `duration?`   | `number`                        | Optional known duration in seconds (used as a fallback before media metadata loads).                                                                   |
| `expiresAt?`  | `number`                        | Optional Unix timestamp in milliseconds when `uri` expires (triggers proactive refresh within 10s when a `TrackSourceRequested` listener is attached). |
| `extras?`     | `Record`\<`string`, `unknown`\> | Arbitrary app-specific metadata preserved across queue events and snapshots.                                                                           |
| `headers?`    | `Record`\<`string`, `string`\>  | Custom HTTP request headers scoped to this track (e.g. `Authorization`).                                                                               |
| `id`          | `string`                        | Stable unique identifier for the track.                                                                                                                |
| `isFavorite?` | `boolean`                       | Whether the track is marked as a favorite (drives the heart button in Android/iOS system controls when `RemoteCommand.Favorite` is enabled).           |
| `isLive?`     | `boolean`                       | Set `true` for live streams (enables ICY metadata extraction when configured and disables seeking in system controls).                                 |
| `mimeType?`   | `string`                        | Explicit MIME type hint (e.g. `"audio/mpeg"`, `"application/x-mpegURL"`).                                                                              |
| `title?`      | `string`                        | Track title shown in lock-screen controls, notifications, and car integrations.                                                                        |
| `uri`         | `string` \| `number`            | Audio URL, local file path, or static `require(...)` asset module ID. May be `""` when resolved lazily via `Event.TrackSourceRequested`.               |

---

## TrackChangedEvent

Payload for `Event.TrackChanged`.

### Properties

| Property        | Type                                                      |
| --------------- | --------------------------------------------------------- |
| `currentIndex`  | `number`                                                  |
| `currentTrack`  | [`Track`](./api-interfaces.md#track) \| `null`            |
| `previousIndex` | `number`                                                  |
| `previousTrack` | [`Track`](./api-interfaces.md#track) \| `null`            |
| `reason`        | [`TrackChangedReason`](./api-types.md#trackchangedreason) |

---

## TrackSourceRequestedEvent

Payload for `Event.TrackSourceRequested`.

### Properties

| Property  | Type                                                                      | Description                                                                                                 |
| --------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `error?`  | [`PlaybackErrorEvent`](./api-interfaces.md#playbackerrorevent)            | Underlying error details when `reason === "error"`.                                                         |
| `index`   | `number`                                                                  | Canonical queue index needing source resolution.                                                            |
| `reason`  | [`TrackSourceRequestedReason`](./api-types.md#tracksourcerequestedreason) | -                                                                                                           |
| `resolve` | (`source`) => `void`                                                      | Single-use, request-scoped resolver to supply a fresh source patch (or pass `null` to fail/abort normally). |
| `track`   | [`Track`](./api-interfaces.md#track)                                      | Current track object at `index`.                                                                            |

---

## VolumeChangedEvent

Payload for `Event.VolumeChanged`.

### Properties

| Property         | Type     |
| ---------------- | -------- |
| `currentVolume`  | `number` |
| `previousVolume` | `number` |
