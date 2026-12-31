import type { EventSubscription } from "expo";

import type { InternalEventMap, InternalEventName } from "./types/events";
import type {
  AudioMetadata,
  AutoplayTrackRequestedEvent,
  BrowseNode,
  IcyMetadataEvent,
  IsPlayingChangedEvent,
  MetadataChangedEvent,
  PlaybackEndedEvent,
  PlaybackErrorEvent,
  PlaybackSnapshot,
  PlaybackSpeedChangedEvent,
  PlaybackStateChangedEvent,
  QueueChangedEvent,
  RemoteBackwardEvent,
  RemoteControlConfig,
  RemoteForwardEvent,
  RemoteSeekEvent,
  RepeatModeChangedEvent,
  SetQueueOptions,
  SetupOptions,
  ShuffleModeChangedEvent,
  SleepTimerInput,
  SleepTimerTriggeredEvent,
  Track,
  TrackChangedEvent,
  TrackSourcePatch,
  TrackSourceRequestedEvent,
  VolumeChangedEvent,
} from "./types/options";

import ExpoTrackPlayerModule from "./ExpoTrackPlayerModule";
import { store } from "./state/store";
import {
  Event,
  INTERNAL_AUTOPLAY_TRACK_CHANGED,
  INTERNAL_AUTOPLAY_TRACK_REQUESTED,
  INTERNAL_ICY_METADATA_RECEIVED,
  INTERNAL_IS_PLAYING_CHANGED,
  INTERNAL_METADATA_CHANGED,
  INTERNAL_PLAYBACK_ENDED,
  INTERNAL_PLAYBACK_ERROR,
  INTERNAL_PLAYBACK_SPEED_CHANGED,
  INTERNAL_PROGRESS_UPDATE,
  INTERNAL_QUEUE_CHANGED,
  INTERNAL_REMOTE_BACKWARD,
  INTERNAL_REMOTE_FAVORITE,
  INTERNAL_REMOTE_FORWARD,
  INTERNAL_REMOTE_NEXT,
  INTERNAL_REMOTE_PAUSE,
  INTERNAL_REMOTE_PLAY,
  INTERNAL_REMOTE_PREVIOUS,
  INTERNAL_REMOTE_SEEK,
  INTERNAL_REMOTE_STOP,
  INTERNAL_REPEAT_MODE_CHANGED,
  INTERNAL_SHUFFLE_MODE_CHANGED,
  INTERNAL_SLEEP_TIMER_CHANGED,
  INTERNAL_SLEEP_TIMER_COMPLETE,
  INTERNAL_STATE_CHANGED,
  INTERNAL_TRACK_CHANGED,
  INTERNAL_TRACK_SOURCE_REQUESTED,
  INTERNAL_VOLUME_CHANGED,
} from "./types/events";
import { PlaybackState, RepeatMode } from "./types/options";
import {
  isPlainObject,
  resolveBrowseTree,
  resolveMetadata,
  resolveSource,
  resolveSourcePatch,
  resolveSources,
} from "./utils/resolveSource";

/** Maps each public {@link Event} name to the payload type passed to its listener. */
export interface EventPayloadMap {
  [Event.PlaybackStateChanged]: PlaybackStateChangedEvent;
  [Event.IsPlayingChanged]: IsPlayingChangedEvent;
  [Event.TrackChanged]: TrackChangedEvent;
  [Event.PlaybackEnded]: PlaybackEndedEvent;
  [Event.PlaybackError]: PlaybackErrorEvent;
  [Event.QueueChanged]: QueueChangedEvent;
  [Event.MetadataChanged]: MetadataChangedEvent;
  [Event.RepeatModeChanged]: RepeatModeChangedEvent;
  [Event.ShuffleModeChanged]: ShuffleModeChangedEvent;
  [Event.PlaybackSpeedChanged]: PlaybackSpeedChangedEvent;
  [Event.VolumeChanged]: VolumeChangedEvent;
  [Event.IcyMetadataReceived]: IcyMetadataEvent;
  [Event.SleepTimerTriggered]: SleepTimerTriggeredEvent;
  [Event.AutoplayTrackRequested]: AutoplayTrackRequestedEvent;
  [Event.TrackSourceRequested]: TrackSourceRequestedEvent;
  [Event.RemotePlay]: void;
  [Event.RemotePause]: void;
  [Event.RemoteNext]: void;
  [Event.RemotePrevious]: void;
  [Event.RemoteSeek]: RemoteSeekEvent;
  [Event.RemoteForward]: RemoteForwardEvent;
  [Event.RemoteBackward]: RemoteBackwardEvent;
  [Event.RemoteStop]: void;
  [Event.RemoteFavorite]: void;
}

const eventListeners: { [K in Event]: Set<(data: EventPayloadMap[K]) => void> } = {
  [Event.PlaybackStateChanged]: new Set(),
  [Event.IsPlayingChanged]: new Set(),
  [Event.TrackChanged]: new Set(),
  [Event.PlaybackEnded]: new Set(),
  [Event.PlaybackError]: new Set(),
  [Event.QueueChanged]: new Set(),
  [Event.MetadataChanged]: new Set(),
  [Event.RepeatModeChanged]: new Set(),
  [Event.ShuffleModeChanged]: new Set(),
  [Event.PlaybackSpeedChanged]: new Set(),
  [Event.VolumeChanged]: new Set(),
  [Event.IcyMetadataReceived]: new Set(),
  [Event.SleepTimerTriggered]: new Set(),
  [Event.AutoplayTrackRequested]: new Set(),
  [Event.TrackSourceRequested]: new Set(),
  [Event.RemotePlay]: new Set(),
  [Event.RemotePause]: new Set(),
  [Event.RemoteNext]: new Set(),
  [Event.RemotePrevious]: new Set(),
  [Event.RemoteSeek]: new Set(),
  [Event.RemoteForward]: new Set(),
  [Event.RemoteBackward]: new Set(),
  [Event.RemoteStop]: new Set(),
  [Event.RemoteFavorite]: new Set(),
};

const VALID_REPEAT_MODES = new Set<string>(Object.values(RepeatMode));

type VoidInternalRemoteEventName =
  | typeof INTERNAL_REMOTE_PLAY
  | typeof INTERNAL_REMOTE_PAUSE
  | typeof INTERNAL_REMOTE_NEXT
  | typeof INTERNAL_REMOTE_PREVIOUS
  | typeof INTERNAL_REMOTE_STOP
  | typeof INTERNAL_REMOTE_FAVORITE;

type VoidPublicEvent =
  | typeof Event.RemotePlay
  | typeof Event.RemotePause
  | typeof Event.RemoteNext
  | typeof Event.RemotePrevious
  | typeof Event.RemoteStop
  | typeof Event.RemoteFavorite;

const SIMPLE_REMOTE_EVENTS: readonly (readonly [VoidInternalRemoteEventName, VoidPublicEvent])[] = [
  [INTERNAL_REMOTE_PLAY, Event.RemotePlay],
  [INTERNAL_REMOTE_PAUSE, Event.RemotePause],
  [INTERNAL_REMOTE_NEXT, Event.RemoteNext],
  [INTERNAL_REMOTE_PREVIOUS, Event.RemotePrevious],
  [INTERNAL_REMOTE_STOP, Event.RemoteStop],
  [INTERNAL_REMOTE_FAVORITE, Event.RemoteFavorite],
];

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isNonNegInt = (v: unknown): v is number => isFiniteNumber(v) && Number.isInteger(v) && v >= 0;
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const normIndex = (v: unknown): number => (isFiniteNumber(v) ? Math.max(0, Math.floor(v)) : 0);

function emit<K extends Event>(event: K, payload: EventPayloadMap[K]): void {
  for (const cb of Array.from(eventListeners[event])) {
    try {
      cb(payload);
    } catch (err) {
      console.error(`[expo-track-player] Error in listener for ${event}:`, err);
    }
  }
}

function resolveAndValidateTrack(method: string, track: Track): Track | null {
  if (!isPlainObject(track)) {
    console.warn(`[expo-track-player] ${method} expected a track object`);
    return null;
  }
  const resolved = resolveSource(track);
  if (!resolved) {
    console.warn(`[expo-track-player] ${method} expected a valid track object`);
    return null;
  }
  return resolved;
}

function resolveAndValidateTracks(method: string, tracks: Track[]): Track[] | null {
  if (!Array.isArray(tracks)) {
    console.warn(`[expo-track-player] ${method} expected an array of tracks`);
    return null;
  }
  const valid: Track[] = [];
  for (const item of tracks) {
    const resolved = resolveSource(item);
    if (resolved) {
      valid.push(resolved);
    } else {
      console.warn(`[expo-track-player] ${method} expected a valid track object`);
    }
  }
  if (tracks.length > 0 && valid.length === 0) {
    return null;
  }
  return valid;
}

function cloneTrackForSnapshot(track: Track): Track {
  let extras = track.extras;
  if (extras) {
    try {
      extras = structuredClone(extras);
    } catch {
      extras = { ...extras };
    }
  }
  return {
    ...track,
    ...(track.headers ? { headers: { ...track.headers } } : {}),
    ...(extras ? { extras } : {}),
  };
}

function isValidPermutation(order: unknown, length: number): order is number[] {
  if (!Array.isArray(order) || order.length !== length || length === 0) {
    return false;
  }
  const seen = new Set<number>();
  for (const idx of order) {
    if (!isNonNegInt(idx) || idx >= length || seen.has(idx)) {
      return false;
    }
    seen.add(idx);
  }
  return true;
}

function isTrackLike(item: unknown): item is Track {
  if (!isPlainObject(item)) {
    return false;
  }
  return (
    typeof item.id === "string" && (typeof item.uri === "string" || typeof item.uri === "number")
  );
}

function isValidRange(method: string, from: number, to: number): boolean {
  if (!isNonNegInt(from) || !isNonNegInt(to) || to < from) {
    console.warn(`[expo-track-player] Invalid range parameters for ${method}:`, from, to);
    return false;
  }
  return true;
}

function registerInternalListeners(): EventSubscription {
  const subs: EventSubscription[] = [];
  const on = <K extends InternalEventName>(event: K, handler: InternalEventMap[K]): void => {
    subs.push(ExpoTrackPlayerModule.addListener(event, handler));
  };

  on(INTERNAL_STATE_CHANGED, (event) => {
    const previousState = store.getPlaybackStateSnapshot();
    store.updatePlaybackState(event.state);
    if (previousState !== event.state) {
      emit(Event.PlaybackStateChanged, { previousState, currentState: event.state });
    }
    if (event.state === PlaybackState.Error && event.error) {
      const index = store.getNowPlayingSnapshot();
      emit(Event.PlaybackError, {
        code: "unknown",
        message: event.error,
        trackIndex: index >= 0 ? index : undefined,
        track: index >= 0 ? store.getQueueSnapshot()[index] : undefined,
      });
    }
  });

  on(INTERNAL_IS_PLAYING_CHANGED, (event) => {
    const next = Boolean(event.isPlaying);
    if (store.getIsPlayingSnapshot() !== next) {
      store.updateIsPlaying(next);
      emit(Event.IsPlayingChanged, { isPlaying: next });
    }
  });

  on(INTERNAL_PLAYBACK_ERROR, (event) => {
    const index =
      typeof event.trackIndex === "number" ? event.trackIndex : store.getNowPlayingSnapshot();
    emit(Event.PlaybackError, {
      code: event.code ?? "unknown",
      message: event.message ?? "",
      trackIndex: index >= 0 ? index : undefined,
      track: index >= 0 ? store.getQueueSnapshot()[index] : undefined,
    });
  });

  on(INTERNAL_PROGRESS_UPDATE, (e) => {
    store.updateProgress(e.position, e.bufferedPosition, e.duration);
  });

  on(INTERNAL_TRACK_CHANGED, (event) => {
    const storeIndex = store.getNowPlayingSnapshot();
    const queue = store.getQueueSnapshot();
    const currentTrack = event.track >= 0 ? (queue[event.track] ?? null) : null;
    const prevSnapshot = pendingPrevious;
    pendingPrevious = null;
    const usePending =
      prevSnapshot !== null &&
      prevSnapshot.expectedCurrentIndex === event.track &&
      prevSnapshot.expectedTrackId === (currentTrack?.id ?? null);
    const previousIndex = usePending ? prevSnapshot.previousIndex : storeIndex;
    const previousTrack = usePending
      ? prevSnapshot.previousTrack
      : previousIndex >= 0
        ? (queue[previousIndex] ?? null)
        : null;

    const reason = event.reason ?? "completed";
    store.updateNowPlaying(event.track, reason !== "moved");
    emit(Event.TrackChanged, {
      previousIndex,
      previousTrack,
      currentIndex: event.track,
      currentTrack,
      reason,
    });
  });

  on(INTERNAL_QUEUE_CHANGED, (event) => {
    const prevIndex = store.getNowPlayingSnapshot();
    const prevQueue = store.getQueueSnapshot();
    const prevTrack = prevIndex >= 0 ? (prevQueue[prevIndex] ?? null) : null;

    store.updateQueue(event.tracks, event.playbackOrder, event.currentIndex);

    const nextIndex = store.getNowPlayingSnapshot();
    const nextTrack = nextIndex >= 0 ? (event.tracks[nextIndex] ?? null) : null;
    if (
      prevIndex !== nextIndex ||
      prevTrack?.id !== nextTrack?.id ||
      prevTrack?.uri !== nextTrack?.uri
    ) {
      pendingPrevious = {
        previousIndex: prevIndex,
        previousTrack: prevTrack,
        expectedCurrentIndex: nextIndex,
        expectedTrackId: nextTrack?.id ?? null,
      };
    } else {
      pendingPrevious = null;
    }

    emit(Event.QueueChanged, {
      queue: [...event.tracks],
      playbackOrder:
        event.playbackOrder ??
        (store.getShuffleModeSnapshot() ? [] : event.tracks.map((_, i) => i)),
      reason: event.reason ?? "add",
    });
  });

  const emitIfChanged = <T, K extends Event>(
    getPrev: () => T,
    apply: () => void,
    getNext: () => T,
    event: K,
    toPayload: (previous: T, current: T) => EventPayloadMap[K],
  ): void => {
    const prev = getPrev();
    apply();
    const next = getNext();
    if (prev !== next) {
      emit(event, toPayload(prev, next));
    }
  };

  on(INTERNAL_SHUFFLE_MODE_CHANGED, (e) =>
    emitIfChanged(
      store.getShuffleModeSnapshot,
      () => {
        store.updateShuffleMode(e.isShuffleEnabled);
        store.updatePlaybackOrder(e.playbackOrder);
      },
      store.getShuffleModeSnapshot,
      Event.ShuffleModeChanged,
      (previousEnabled, currentEnabled) => ({ previousEnabled, currentEnabled }),
    ),
  );
  on(INTERNAL_REPEAT_MODE_CHANGED, (event) =>
    emitIfChanged(
      store.getRepeatModeSnapshot,
      () => store.updateRepeatMode(event.repeatMode),
      store.getRepeatModeSnapshot,
      Event.RepeatModeChanged,
      (previousMode, currentMode) => ({ previousMode, currentMode }),
    ),
  );
  on(INTERNAL_VOLUME_CHANGED, (event) =>
    emitIfChanged(
      store.getVolumeSnapshot,
      () => store.updateVolume(event.volume),
      store.getVolumeSnapshot,
      Event.VolumeChanged,
      (previousVolume, currentVolume) => ({ previousVolume, currentVolume }),
    ),
  );
  on(INTERNAL_PLAYBACK_SPEED_CHANGED, (event) =>
    emitIfChanged(
      store.getPlaybackSpeedSnapshot,
      () => store.updatePlaybackSpeed(event.speed),
      store.getPlaybackSpeedSnapshot,
      Event.PlaybackSpeedChanged,
      (previousSpeed, currentSpeed) => ({ previousSpeed, currentSpeed }),
    ),
  );
  on(INTERNAL_METADATA_CHANGED, (evt) => {
    store.updateActiveMetadata(evt.metadata);
    emit(Event.MetadataChanged, evt);
  });
  on(INTERNAL_ICY_METADATA_RECEIVED, (event) => emit(Event.IcyMetadataReceived, event));
  on(INTERNAL_PLAYBACK_ENDED, (event) => {
    const idx = event.track;
    emit(Event.PlaybackEnded, {
      lastIndex: idx,
      lastTrack: idx >= 0 ? (store.getQueueSnapshot()[idx] ?? null) : null,
    });
  });
  on(INTERNAL_SLEEP_TIMER_CHANGED, (event) => {
    store.updateSleepTimer(event?.timer ?? null);
  });
  on(INTERNAL_SLEEP_TIMER_COMPLETE, (event) => {
    store.updateSleepTimer(null);
    emit(Event.SleepTimerTriggered, { mode: event?.mode ?? "duration" });
  });
  on(INTERNAL_AUTOPLAY_TRACK_CHANGED, (event) => {
    store.updateAutoplayTrack(event.track ?? null);
  });
  on(INTERNAL_AUTOPLAY_TRACK_REQUESTED, (event) => {
    const queue = store.getQueueSnapshot();
    let settled = false;
    emit(Event.AutoplayTrackRequested, {
      lastTrack: event.currentIndex >= 0 ? (queue[event.currentIndex] ?? null) : null,
      queue: [...queue],
      setAutoplayTrack: (track: Track | null) => {
        if (settled) {
          return;
        }
        settled = true;
        ExpoTrackPlayerModule.setAutoplayTrack(
          event.requestId,
          track ? resolveSource(track) : null,
        );
      },
    });
  });
  on(INTERNAL_TRACK_SOURCE_REQUESTED, (event) => {
    const queue = store.getQueueSnapshot();
    const track = event.index >= 0 ? queue[event.index] : undefined;
    if (!track) {
      ExpoTrackPlayerModule.resolveTrackSource?.(event.requestId, null);
      return;
    }
    let settled = false;
    activeTrackSourceEmitDepth++;
    try {
      emit(Event.TrackSourceRequested, {
        index: event.index,
        track,
        reason: event.reason,
        error: event.error
          ? {
              code: event.error.code ?? "unknown",
              message: event.error.message ?? "",
              trackIndex: event.index,
              track,
            }
          : undefined,
        resolve: (source: TrackSourcePatch | null) => {
          if (settled) {
            return;
          }
          settled = true;
          ExpoTrackPlayerModule.resolveTrackSource?.(
            event.requestId,
            source ? resolveSourcePatch(source) : null,
          );
        },
      });
    } finally {
      activeTrackSourceEmitDepth--;
      if (
        activeTrackSourceEmitDepth === 0 &&
        pendingDisableTrackSourceListener &&
        eventListeners[Event.TrackSourceRequested].size === 0
      ) {
        pendingDisableTrackSourceListener = false;
        ExpoTrackPlayerModule.setTrackSourceListenerEnabled?.(false);
      }
    }
  });

  for (const [internalName, publicEvent] of SIMPLE_REMOTE_EVENTS) {
    on(internalName, () => emit(publicEvent, undefined));
  }
  on(INTERNAL_REMOTE_SEEK, (event) => emit(Event.RemoteSeek, event));
  on(INTERNAL_REMOTE_FORWARD, (event) => emit(Event.RemoteForward, event));
  on(INTERNAL_REMOTE_BACKWARD, (event) => emit(Event.RemoteBackward, event));

  return { remove: () => subs.forEach((s) => s.remove()) };
}

interface PendingPreviousTrack {
  previousIndex: number;
  previousTrack: Track | null;
  expectedCurrentIndex: number;
  expectedTrackId: string | null;
}

let nativeSubscription: EventSubscription | null = null;
let isSetup = false;
let setupPromise: Promise<void> | null = null;
let pendingPrevious: PendingPreviousTrack | null = null;
let activeTrackSourceEmitDepth = 0;
let pendingDisableTrackSourceListener = false;

export function _resetSetupStateForTesting(): void {
  nativeSubscription?.remove();
  nativeSubscription = null;
  isSetup = false;
  setupPromise = null;
  pendingPrevious = null;
  activeTrackSourceEmitDepth = 0;
  pendingDisableTrackSourceListener = false;
  for (const set of Object.values(eventListeners)) {
    set.clear();
  }
}

/**
 * Primary playback controller for `expo-track-player`.
 * Call {@link TrackPlayer.setup} once before issuing playback or queue commands.
 */
export const TrackPlayer = {
  /** Initializes the underlying native/web player and attaches internal event listeners. Safe to call multiple times (idempotent). */
  async setup(options: SetupOptions = {}): Promise<void> {
    if (isSetup) {
      return;
    }
    if (setupPromise) {
      return setupPromise;
    }

    const normalizedOptions = isPlainObject(options) ? options : {};
    setupPromise = (async () => {
      try {
        nativeSubscription = registerInternalListeners();
        await ExpoTrackPlayerModule.setup(normalizedOptions);
        isSetup = true;
        if (eventListeners[Event.TrackSourceRequested].size > 0) {
          ExpoTrackPlayerModule.setTrackSourceListenerEnabled?.(true);
        }
      } catch (error) {
        nativeSubscription?.remove();
        nativeSubscription = null;
        throw error;
      } finally {
        setupPromise = null;
      }
    })();

    return setupPromise;
  },

  /** Starts or resumes playback of the active track (or first track in `playbackOrder` if none is active). */
  play: (): void => ExpoTrackPlayerModule.play(),
  /** Pauses playback without clearing the queue or sleep timer. */
  pause: (): void => ExpoTrackPlayerModule.pause(),
  /** Skips to the next track in `playbackOrder` (or promotes/waits for autoplay at the tail). */
  next: (): void => ExpoTrackPlayerModule.next(),
  /** Skips to the previous track in `playbackOrder` (or seeks to `0` when at the start without `RepeatMode.Queue`). */
  previous: (): void => ExpoTrackPlayerModule.previous(),

  /** Seeks the active track to `seconds` (clamped to `>= 0`). Non-finite values are ignored with a warning. */
  seekTo(seconds: number): void {
    if (!isFiniteNumber(seconds)) {
      console.warn("[expo-track-player] Invalid seek position:", seconds);
      return;
    }
    ExpoTrackPlayerModule.seekTo(clamp(seconds, 0, Infinity));
  },

  /** Jumps to canonical queue `index`, preserving current playback intent (`playWhenReady`). */
  skipTo(index: number): void {
    if (!isNonNegInt(index)) {
      console.warn("[expo-track-player] Invalid index for skipTo:", index);
      return;
    }
    ExpoTrackPlayerModule.skipTo(index);
  },

  /** Stops playback and seeks to `0` without clearing the queue or sleep timer. Use {@link TrackPlayer.clearQueue} to remove all tracks. */
  stop(): void {
    ExpoTrackPlayerModule.stop();
  },

  /** Sets output volume clamped to `[0, 1]`. Store updates once native/web confirms the change. */
  setVolume(volume: number): void {
    if (!isFiniteNumber(volume)) {
      console.warn("[expo-track-player] Invalid volume value:", volume);
      return;
    }
    ExpoTrackPlayerModule.setVolume(clamp(volume, 0, 1));
  },

  /** Sets playback rate clamped to `[0.1, 2.0]`. Store updates once native/web confirms the change. */
  setPlaybackSpeed(rate: number): void {
    if (!isFiniteNumber(rate)) {
      console.warn("[expo-track-player] Invalid playback speed:", rate);
      return;
    }
    ExpoTrackPlayerModule.setPlaybackSpeed(clamp(rate, 0.1, 2.0));
  },

  /** Sets the active {@link RepeatMode}. Invalid values fall back to `RepeatMode.None`. */
  setRepeatMode(mode: RepeatMode): void {
    ExpoTrackPlayerModule.setRepeatMode(VALID_REPEAT_MODES.has(mode) ? mode : RepeatMode.None);
  },

  /** Enables or disables shuffle playback order, pinning the active track at `playbackOrder[0]` when enabled. */
  setShuffleMode: (enabled: boolean): void =>
    ExpoTrackPlayerModule.setShuffleMode(Boolean(enabled)),

  /** Configures lock-screen, notification, and headphone transport controls. */
  setRemoteControls(options: RemoteControlConfig): void {
    if (isPlainObject(options)) {
      ExpoTrackPlayerModule.setRemoteControls(options);
    }
  },

  /** Appends a single track to the end of the queue. */
  addTrack(track: Track): void {
    const resolved = resolveAndValidateTrack("addTrack", track);
    if (resolved) {
      ExpoTrackPlayerModule.addTrack(resolved);
    }
  },

  /** Appends multiple tracks to the end of the queue. */
  addTracks(tracks: Track[]): void {
    const resolved = resolveAndValidateTracks("addTracks", tracks);
    if (resolved && resolved.length > 0) {
      ExpoTrackPlayerModule.addTracks(resolved);
    }
  },

  /** Inserts a single track at canonical queue `index` (clamped to `[0, queue.length]`). */
  insertTrack(index: number, track: Track): void {
    const resolved = resolveAndValidateTrack("insertTrack", track);
    if (resolved) {
      ExpoTrackPlayerModule.insertTrack(normIndex(index), resolved);
    }
  },

  /** Inserts multiple tracks starting at canonical queue `index` (clamped to `[0, queue.length]`). */
  insertTracks(index: number, tracks: Track[]): void {
    const resolved = resolveAndValidateTracks("insertTracks", tracks);
    if (resolved && resolved.length > 0) {
      ExpoTrackPlayerModule.insertTracks(normIndex(index), resolved);
    }
  },

  /** Removes the track at canonical queue `index`. */
  removeTrack(index: number): void {
    if (!isNonNegInt(index)) {
      console.warn("[expo-track-player] Invalid track index for removeTrack:", index);
      return;
    }
    ExpoTrackPlayerModule.removeTrack(index);
  },

  /** Removes tracks in the half-open range `[fromIndex, toIndex)` (`toIndex` is exclusive). */
  removeTracks(fromIndex: number, toIndex: number): void {
    if (isValidRange("removeTracks", fromIndex, toIndex)) {
      ExpoTrackPlayerModule.removeTracks(fromIndex, toIndex);
    }
  },

  /** Replaces the track at canonical queue `index`. */
  replaceTrack(index: number, track: Track): void {
    if (!isNonNegInt(index)) {
      console.warn("[expo-track-player] Invalid track index for replaceTrack:", index);
      return;
    }
    const resolved = resolveAndValidateTrack("replaceTrack", track);
    if (resolved) {
      ExpoTrackPlayerModule.replaceTrack(index, resolved);
    }
  },

  /** Replaces tracks in the half-open range `[fromIndex, toIndex)` (`toIndex` is exclusive). */
  replaceTracks(fromIndex: number, toIndex: number, tracks: Track[]): void {
    if (!isValidRange("replaceTracks", fromIndex, toIndex)) {
      return;
    }
    const resolved = resolveAndValidateTracks("replaceTracks", tracks);
    if (resolved) {
      ExpoTrackPlayerModule.replaceTracks(fromIndex, toIndex, resolved);
    }
  },

  /** Moves the track at `fromIndex` to `toIndex`, remapping `currentIndex` and `playbackOrder`. */
  moveTrack(fromIndex: number, toIndex: number): void {
    if (!isNonNegInt(fromIndex) || !isNonNegInt(toIndex)) {
      console.warn("[expo-track-player] Invalid indices for moveTrack:", fromIndex, toIndex);
      return;
    }
    if (fromIndex !== toIndex) {
      ExpoTrackPlayerModule.moveTrack(fromIndex, toIndex);
    }
  },

  /**
   * Re-shuffles the queue and enables shuffle mode (no-op when the queue is empty).
   * Pass a permutation `order` of `[0..queue.length - 1]` to apply an explicit playback order.
   */
  reshuffle(order?: number[]): void {
    const queueLength = store.getQueueSnapshot().length;
    if (queueLength === 0) {
      return;
    }
    ExpoTrackPlayerModule.reshuffle(
      isValidPermutation(order, queueLength) ? [...order] : undefined,
    );
  },

  /** Replaces the entire queue. Use `options.startIndex` and `options.startPlaying` to atomically select and start a track. */
  setQueue(tracks: Track[], options?: SetQueueOptions): void {
    const resolved = resolveAndValidateTracks("setQueue", tracks);
    if (!resolved) {
      return;
    }
    if (!options) {
      ExpoTrackPlayerModule.setQueue(resolved);
      return;
    }
    const sanitized: SetQueueOptions = {
      startPlaying: Boolean(options.startPlaying),
    };
    if (options.startIndex !== undefined) {
      if (isFiniteNumber(options.startIndex)) {
        sanitized.startIndex = Math.max(0, Math.floor(options.startIndex));
      } else {
        console.warn("[expo-track-player] Invalid startIndex for setQueue:", options.startIndex);
      }
    }
    ExpoTrackPlayerModule.setQueue(resolved, sanitized);
  },

  /** Removes all tracks, cancels any active sleep timer and autoplay preload, and resets playback to `Idle`. */
  clearQueue: (): void => ExpoTrackPlayerModule.clearQueue(),

  /** Captures a serializable, detached {@link PlaybackSnapshot} of queue and playback settings (excluding sleep timer and live ICY overrides). */
  getSnapshot(): PlaybackSnapshot {
    const queue = store.getQueueSnapshot().map(cloneTrackForSnapshot);
    const shuffleMode = store.getShuffleModeSnapshot();
    const rawOrder = store.getEffectivePlaybackOrderSnapshot();
    const playbackOrder =
      queue.length === 0
        ? []
        : rawOrder.length === queue.length
          ? [...rawOrder]
          : queue.map((_, i) => i);
    const rawIndex = store.getNowPlayingSnapshot();
    const currentIndex = rawIndex >= 0 && rawIndex < queue.length ? rawIndex : -1;
    const rawPos = store.getProgressSnapshot().position;
    const currentTime = isFiniteNumber(rawPos) && rawPos >= 0 ? rawPos : 0;

    return {
      version: 1,
      queue,
      playbackOrder,
      currentIndex,
      currentTime,
      repeatMode: store.getRepeatModeSnapshot(),
      shuffleMode,
      playbackSpeed: store.getPlaybackSpeedSnapshot(),
      volume: store.getVolumeSnapshot(),
      savedAt: Date.now(),
    };
  },

  /** Restores a full or partial {@link PlaybackSnapshot} while keeping playback paused. Invalid or unsupported-version inputs are ignored safely. */
  restoreSnapshot(snapshot?: Partial<PlaybackSnapshot> | null): void {
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
      return;
    }
    if (snapshot.version !== undefined && snapshot.version !== 1) {
      console.warn("[expo-track-player] Unsupported snapshot version:", snapshot.version);
      return;
    }

    if (isFiniteNumber(snapshot.volume)) {
      TrackPlayer.setVolume(snapshot.volume);
    }
    if (isFiniteNumber(snapshot.playbackSpeed)) {
      TrackPlayer.setPlaybackSpeed(snapshot.playbackSpeed);
    }

    const applyRepeatMode = () => {
      if (typeof snapshot.repeatMode === "string" && VALID_REPEAT_MODES.has(snapshot.repeatMode)) {
        TrackPlayer.setRepeatMode(snapshot.repeatMode);
      }
    };

    if (Array.isArray(snapshot.queue)) {
      const validQueue = resolveSources(snapshot.queue.filter(isTrackLike));
      if (snapshot.queue.length > 0 && validQueue.length === 0) {
        if (typeof snapshot.shuffleMode === "boolean") {
          TrackPlayer.setShuffleMode(snapshot.shuffleMode);
        }
        applyRepeatMode();
        return;
      }
      if (validQueue.length === 0) {
        ExpoTrackPlayerModule.setQueue([]);
        if (typeof snapshot.shuffleMode === "boolean") {
          TrackPlayer.setShuffleMode(snapshot.shuffleMode);
        }
        applyRepeatMode();
        return;
      }

      const queueIntact = validQueue.length === snapshot.queue.length;
      const startIndex =
        queueIntact &&
        isNonNegInt(snapshot.currentIndex) &&
        snapshot.currentIndex < validQueue.length
          ? snapshot.currentIndex
          : undefined;
      ExpoTrackPlayerModule.setQueue(
        validQueue,
        startIndex !== undefined ? { startIndex, startPlaying: false } : { startPlaying: false },
      );

      if (snapshot.shuffleMode === true) {
        if (queueIntact && isValidPermutation(snapshot.playbackOrder, validQueue.length)) {
          // Validate against validQueue.length rather than stale store.queue length.
          ExpoTrackPlayerModule.reshuffle([...snapshot.playbackOrder]);
        } else {
          TrackPlayer.setShuffleMode(true);
        }
      } else if (snapshot.shuffleMode === false) {
        TrackPlayer.setShuffleMode(false);
      }

      applyRepeatMode();

      if (
        isFiniteNumber(snapshot.currentTime) &&
        snapshot.currentTime >= 0 &&
        !(isFiniteNumber(snapshot.currentIndex) && snapshot.currentIndex < 0)
      ) {
        TrackPlayer.seekTo(snapshot.currentTime);
      }
      return;
    }

    const currentLength = store.getQueueSnapshot().length;
    const shouldReshuffle =
      snapshot.shuffleMode === true ||
      (snapshot.shuffleMode === undefined && store.getShuffleModeSnapshot());
    if (typeof snapshot.shuffleMode === "boolean") {
      TrackPlayer.setShuffleMode(snapshot.shuffleMode);
    }
    if (
      shouldReshuffle &&
      currentLength > 0 &&
      isValidPermutation(snapshot.playbackOrder, currentLength)
    ) {
      ExpoTrackPlayerModule.reshuffle([...snapshot.playbackOrder]);
    }
    applyRepeatMode();
    if (
      currentLength > 0 &&
      isNonNegInt(snapshot.currentIndex) &&
      snapshot.currentIndex < currentLength
    ) {
      TrackPlayer.skipTo(snapshot.currentIndex);
    }
    if (
      currentLength > 0 &&
      isFiniteNumber(snapshot.currentTime) &&
      snapshot.currentTime >= 0 &&
      !(isFiniteNumber(snapshot.currentIndex) && snapshot.currentIndex < 0)
    ) {
      TrackPlayer.seekTo(snapshot.currentTime);
    }
  },

  /** Overrides the active track's displayed metadata in system controls and `useNowPlaying().track` without mutating the queue entry. */
  updateMetadata(metadata: AudioMetadata): void {
    if (isPlainObject(metadata)) {
      ExpoTrackPlayerModule.updateMetadata(resolveMetadata(metadata));
    }
  },

  /**
   * Arms a sleep timer that pauses playback and emits `Event.SleepTimerTriggered`.
   * Pass `{ duration }` (seconds, wall-clock) or `{ afterTracks }` (floored natural track completions).
   * Empty, both-provided, or invalid inputs call {@link TrackPlayer.clearSleepTimer}.
   * Replaces any previously active timer atomically.
   */
  setSleepTimer(target: SleepTimerInput): void {
    if (!target || typeof target !== "object" || Array.isArray(target)) {
      TrackPlayer.clearSleepTimer();
      return;
    }

    const duration = "duration" in target ? target.duration : undefined;
    const afterTracks = "afterTracks" in target ? target.afterTracks : undefined;
    const hasDuration = duration !== undefined;
    const hasAfterTracks = afterTracks !== undefined;

    if (hasDuration && hasAfterTracks) {
      console.warn(
        "[expo-track-player] setSleepTimer expects either { duration } or { afterTracks }, not both",
      );
      TrackPlayer.clearSleepTimer();
      return;
    }

    if (hasDuration) {
      if (!isFiniteNumber(duration) || duration <= 0) {
        TrackPlayer.clearSleepTimer();
        return;
      }
      store.updateSleepTimer({
        mode: "duration",
        endTimestamp: Date.now() + duration * 1000,
      });
      ExpoTrackPlayerModule.setSleepTimer(duration);
      return;
    }

    if (hasAfterTracks) {
      if (!isFiniteNumber(afterTracks) || Math.floor(afterTracks) < 1) {
        TrackPlayer.clearSleepTimer();
        return;
      }
      const count = Math.floor(afterTracks);
      store.updateSleepTimer({ mode: "tracks", remainingTracks: count });
      ExpoTrackPlayerModule.setSleepTimerTracks(count);
      return;
    }

    TrackPlayer.clearSleepTimer();
  },

  /** Cancels any active sleep timer without emitting `Event.SleepTimerTriggered`. */
  clearSleepTimer(): void {
    store.updateSleepTimer(null);
    ExpoTrackPlayerModule.clearSleepTimer();
  },

  /** Publishes the browsable media tree for Android Auto and CarPlay (no-op on Web). */
  setBrowseTree(tree: BrowseNode[]): void {
    if (!Array.isArray(tree)) {
      console.warn("[expo-track-player] setBrowseTree expected an array of nodes");
      return;
    }
    ExpoTrackPlayerModule.setBrowseTree(resolveBrowseTree(tree));
  },

  /**
   * Subscribes to a public {@link Event} and returns `{ remove() }` to unsubscribe.
   * Attaching the first `Event.TrackSourceRequested` listener enables lazy/expiring source resolution natively.
   */
  addEventListener<E extends Event>(
    event: E,
    listener: (data: EventPayloadMap[E]) => void,
  ): { remove: () => void } {
    const listeners = eventListeners[event] as Set<(data: EventPayloadMap[E]) => void> | undefined;
    if (listeners) {
      const wasEmpty = listeners.size === 0;
      listeners.add(listener);
      if (event === Event.TrackSourceRequested) {
        pendingDisableTrackSourceListener = false;
        if (wasEmpty) {
          ExpoTrackPlayerModule.setTrackSourceListenerEnabled?.(true);
        }
      }
    } else {
      console.warn(`[expo-track-player] Event ${event} is not supported by addEventListener.`);
    }
    return {
      remove: () => {
        const deleted = listeners?.delete(listener);
        if (event === Event.TrackSourceRequested && deleted && listeners?.size === 0) {
          if (activeTrackSourceEmitDepth > 0) {
            pendingDisableTrackSourceListener = true;
          } else {
            ExpoTrackPlayerModule.setTrackSourceListenerEnabled?.(false);
          }
        }
      },
    };
  },
};
