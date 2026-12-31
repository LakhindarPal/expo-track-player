# Hooks & Components

## AirPlayButton

```ts
function AirPlayButton(props): Element | null;
```

Native iOS AirPlay route picker button (`AVRoutePickerView`). Renders `null` on Android and Web.

### Parameters

| Parameter | Type        |
| --------- | ----------- |
| `props`   | `ViewProps` |

### Returns

`Element` \| `null`

---

## useActualQueue

```ts
function useActualQueue(): Track[];
```

Returns the logical queue in canonical insertion order (unaffected by shuffle).

### Returns

[`Track`](./api-interfaces.md#track)[]

---

## useAutoplayTrack

```ts
function useAutoplayTrack(): Track | null;
```

Returns the preloaded upcoming track queued by `RepeatMode.Autoplay`, or `null`
when none is preloaded or the preload has been invalidated.

### Returns

[`Track`](./api-interfaces.md#track) \| `null`

---

## useIsPlaying

```ts
function useIsPlaying(): boolean;
```

Returns `true` while audio is actively playing.

### Returns

`boolean`

---

## useNowPlaying

```ts
function useNowPlaying(): NowPlaying;
```

Returns the active track's canonical queue `index` and merged `track` (including live metadata overrides).

### Returns

[`NowPlaying`](./api-interfaces.md#nowplaying)

---

## usePlaybackOrder

```ts
function usePlaybackOrder(): number[];
```

Returns the effective playback order of canonical queue indices (shuffled when enabled, else `[0..n-1]`).

### Returns

`number`[]

---

## usePlaybackSpeed

```ts
function usePlaybackSpeed(): number;
```

Returns the current playback rate in `[0.1, 2.0]`.

### Returns

`number`

---

## usePlaybackState

```ts
function usePlaybackState(): PlaybackState;
```

Returns the current [PlaybackState](./api-controller.md#playbackstate) (`"idle"`, `"ready"`, `"buffering"`, `"ended"`, or `"error"`).

### Returns

[`PlaybackState`](./api-types.md#playbackstate)

---

## useProgress

```ts
function useProgress(): Progress;
```

Returns the active track's playback `position`, `buffered` position, and `duration` in seconds.

### Returns

[`Progress`](./api-interfaces.md#progress)

---

## useRepeatMode

```ts
function useRepeatMode(): RepeatMode;
```

Returns the active [RepeatMode](./api-controller.md#repeatmode) (`"none"`, `"track"`, `"queue"`, or `"autoplay"`).

### Returns

[`RepeatMode`](./api-types.md#repeatmode)

---

## useShuffleMode

```ts
function useShuffleMode(): boolean;
```

Returns `true` when shuffle playback order is enabled.

### Returns

`boolean`

---

## useSleepTimer

```ts
function useSleepTimer(): SleepTimerState | null;
```

Returns the active [SleepTimerState](./api-types.md#sleeptimerstate), or `null` when no timer is armed.
Duration timers tick every second via a shared store interval; track timers hold without polling.

### Returns

[`SleepTimerState`](./api-types.md#sleeptimerstate) \| `null`

---

## useVolume

```ts
function useVolume(): number;
```

Returns the current player output volume in `[0, 1]`.

### Returns

`number`
