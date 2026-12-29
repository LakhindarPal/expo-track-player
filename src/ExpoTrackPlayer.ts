import type { EventSubscription } from "expo-modules-core";

import type {
  InternalAutoplayTrackRequestedEvent,
  InternalIsPlayingChangeEvent,
  InternalPlaybackEndedEvent,
  InternalPlaybackErrorEvent,
  InternalPlaybackProgressEvent,
  InternalPlaybackSpeedChangeEvent,
  InternalQueueChangeEvent,
  InternalRepeatModeChangeEvent,
  InternalShuffleModeChangeEvent,
  InternalStateChangeEvent,
  InternalTrackChangeEvent,
  InternalTrackSourceRequestedEvent,
  InternalVolumeChangeEvent,
} from "./types/events";
import type {
  AudioMetadata,
  AutoplayTrackRequestedEvent,
  BrowseNode,
  IcyMetadataEvent,
  IsPlayingChangedEvent,
  MetadataChangedEvent,
  PlaybackEndedEvent,
  PlaybackErrorEvent,
  PlaybackStateChangedEvent,
  QueueChangedEvent,
  RemoteBackwardEvent,
  RemoteControlConfig,
  RemoteForwardEvent,
  RemoteSeekEvent,
  SetQueueOptions,
  SetupOptions,
  Track,
  TrackChangedEvent,
  TrackChangedReason,
  TrackSourcePatch,
  TrackSourceRequestedEvent,
} from "./types/options";

import ExpoTrackPlayerModule from "./ExpoTrackPlayerModule";
import { store } from "./state/store";
import {
  Event,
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
  INTERNAL_REMOTE_FORWARD,
  INTERNAL_REMOTE_NEXT,
  INTERNAL_REMOTE_PAUSE,
  INTERNAL_REMOTE_PLAY,
  INTERNAL_REMOTE_PREVIOUS,
  INTERNAL_REMOTE_SEEK,
  INTERNAL_REMOTE_STOP,
  INTERNAL_REPEAT_MODE_CHANGED,
  INTERNAL_SHUFFLE_MODE_CHANGED,
  INTERNAL_SLEEP_TIMER_COMPLETE,
  INTERNAL_STATE_CHANGED,
  INTERNAL_TRACK_CHANGED,
  INTERNAL_TRACK_SOURCE_REQUESTED,
  INTERNAL_VOLUME_CHANGED,
} from "./types/events";
import { PlaybackState, RepeatMode } from "./types/options";
import { resolveSource, resolveSourcePatch, resolveSources } from "./utils/resolveSource";

export interface EventPayloadMap {
  [Event.PlaybackStateChanged]: PlaybackStateChangedEvent;
  [Event.IsPlayingChanged]: IsPlayingChangedEvent;
  [Event.TrackChanged]: TrackChangedEvent;
  [Event.PlaybackEnded]: PlaybackEndedEvent;
  [Event.PlaybackError]: PlaybackErrorEvent;
  [Event.QueueChanged]: QueueChangedEvent;
  [Event.MetadataChanged]: MetadataChangedEvent;
  [Event.IcyMetadataReceived]: IcyMetadataEvent;
  [Event.SleepTimerTriggered]: void;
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
}

const eventListeners: { [K in Event]: Set<(data: EventPayloadMap[K]) => void> } = {
  [Event.PlaybackStateChanged]: new Set(),
  [Event.IsPlayingChanged]: new Set(),
  [Event.TrackChanged]: new Set(),
  [Event.PlaybackEnded]: new Set(),
  [Event.PlaybackError]: new Set(),
  [Event.QueueChanged]: new Set(),
  [Event.MetadataChanged]: new Set(),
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
};

const VALID_REPEAT_MODES = new Set<string>(Object.values(RepeatMode));

const SIMPLE_REMOTE_EVENTS: [string, Event][] = [
  [INTERNAL_REMOTE_PLAY, Event.RemotePlay],
  [INTERNAL_REMOTE_PAUSE, Event.RemotePause],
  [INTERNAL_REMOTE_NEXT, Event.RemoteNext],
  [INTERNAL_REMOTE_PREVIOUS, Event.RemotePrevious],
  [INTERNAL_REMOTE_STOP, Event.RemoteStop],
];

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isNonNegInt = (v: unknown): v is number => isFiniteNumber(v) && Number.isInteger(v) && v >= 0;
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const normIndex = (v: unknown): number =>
  isFiniteNumber(v) && Number.isInteger(v) ? Math.max(0, v) : 0;

function emit<K extends Event>(event: K, payload: EventPayloadMap[K]): void {
  eventListeners[event].forEach((cb) => {
    try {
      cb(payload);
    } catch (err) {
      console.error(`[expo-track-player] Error in listener for ${event}:`, err);
    }
  });
}

function resolveAndValidateTrack(method: string, track: Track): Track | null {
  if (!track) {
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

function isValidRange(method: string, from: number, to: number): boolean {
  if (!isNonNegInt(from) || !isNonNegInt(to) || to < from) {
    console.warn(`[expo-track-player] Invalid range parameters for ${method}:`, from, to);
    return false;
  }
  return true;
}

function registerInternalListeners(): EventSubscription {
  const subs: EventSubscription[] = [];
  const on = (event: string, handler: (raw: unknown) => void) => {
    subs.push(ExpoTrackPlayerModule.addListener(event, handler));
  };

  on(INTERNAL_STATE_CHANGED, (raw) => {
    const event = raw as InternalStateChangeEvent;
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

  on(INTERNAL_IS_PLAYING_CHANGED, (raw) => {
    const next = Boolean((raw as InternalIsPlayingChangeEvent).isPlaying);
    if (store.getIsPlayingSnapshot() !== next) {
      store.updateIsPlaying(next);
      emit(Event.IsPlayingChanged, { isPlaying: next });
    }
  });

  on(INTERNAL_PLAYBACK_ERROR, (raw) => {
    const event = raw as InternalPlaybackErrorEvent;
    const index =
      typeof event.trackIndex === "number" ? event.trackIndex : store.getNowPlayingSnapshot();
    emit(Event.PlaybackError, {
      code: event.code ?? "unknown",
      message: event.message ?? "",
      trackIndex: index >= 0 ? index : undefined,
      track: index >= 0 ? store.getQueueSnapshot()[index] : undefined,
    });
  });

  on(INTERNAL_PROGRESS_UPDATE, (raw) => {
    const e = raw as InternalPlaybackProgressEvent;
    store.updateProgress(e.position, e.bufferedPosition, e.duration);
  });

  on(INTERNAL_TRACK_CHANGED, (raw) => {
    const event = raw as InternalTrackChangeEvent;
    const previousIndex = store.getNowPlayingSnapshot();
    const queue = store.getQueueSnapshot();
    const reason = (event.reason as TrackChangedReason) ?? "completed";
    store.updateNowPlaying(event.track, reason !== "moved");
    emit(Event.TrackChanged, {
      previousIndex,
      previousTrack: previousIndex >= 0 ? (queue[previousIndex] ?? null) : null,
      currentIndex: event.track,
      currentTrack: event.track >= 0 ? (queue[event.track] ?? null) : null,
      reason,
    });
  });

  on(INTERNAL_QUEUE_CHANGED, (raw) => {
    const event = raw as InternalQueueChangeEvent;
    store.updateQueue(event.tracks, event.playbackOrder, event.currentIndex);
    emit(Event.QueueChanged, {
      queue: event.tracks,
      playbackOrder: event.playbackOrder ?? [],
      reason: event.reason ?? "add",
    });
  });

  on(INTERNAL_SHUFFLE_MODE_CHANGED, (raw) => {
    const e = raw as InternalShuffleModeChangeEvent;
    store.updateShuffleMode(e.isShuffleEnabled);
    store.updatePlaybackOrder(e.playbackOrder);
  });
  on(INTERNAL_REPEAT_MODE_CHANGED, (raw) =>
    store.updateRepeatMode((raw as InternalRepeatModeChangeEvent).repeatMode),
  );
  on(INTERNAL_VOLUME_CHANGED, (raw) =>
    store.updateVolume((raw as InternalVolumeChangeEvent).volume),
  );
  on(INTERNAL_PLAYBACK_SPEED_CHANGED, (raw) =>
    store.updatePlaybackSpeed((raw as InternalPlaybackSpeedChangeEvent).speed),
  );
  on(INTERNAL_METADATA_CHANGED, (raw) => {
    const evt = raw as MetadataChangedEvent;
    store.updateActiveMetadata(evt.metadata);
    emit(Event.MetadataChanged, evt);
  });
  on(INTERNAL_ICY_METADATA_RECEIVED, (raw) =>
    emit(Event.IcyMetadataReceived, raw as IcyMetadataEvent),
  );
  on(INTERNAL_PLAYBACK_ENDED, (raw) => {
    const idx = (raw as InternalPlaybackEndedEvent).track;
    emit(Event.PlaybackEnded, {
      lastIndex: idx,
      lastTrack: idx >= 0 ? (store.getQueueSnapshot()[idx] ?? null) : null,
    });
  });
  on(INTERNAL_SLEEP_TIMER_COMPLETE, () => {
    store.updateSleepTimer(null);
    emit(Event.SleepTimerTriggered, undefined);
  });
  on(INTERNAL_AUTOPLAY_TRACK_REQUESTED, (raw) => {
    const event = raw as InternalAutoplayTrackRequestedEvent;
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
  on(INTERNAL_TRACK_SOURCE_REQUESTED, (raw) => {
    const event = raw as InternalTrackSourceRequestedEvent;
    const queue = store.getQueueSnapshot();
    const track = event.index >= 0 ? queue[event.index] : undefined;
    if (!track) {
      ExpoTrackPlayerModule.resolveTrackSource?.(event.requestId, null);
      return;
    }
    let settled = false;
    emit(Event.TrackSourceRequested, {
      index: event.index,
      track,
      reason: event.reason,
      error: event.error
        ? {
            code: event.error.code ?? "unknown",
            message: event.error.message ?? "",
            trackIndex: event.index >= 0 ? event.index : undefined,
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
  });

  for (const [internalName, publicEvent] of SIMPLE_REMOTE_EVENTS) {
    on(internalName, () => emit(publicEvent, undefined as never));
  }
  on(INTERNAL_REMOTE_SEEK, (raw) => emit(Event.RemoteSeek, raw as RemoteSeekEvent));
  on(INTERNAL_REMOTE_FORWARD, (raw) => emit(Event.RemoteForward, raw as RemoteForwardEvent));
  on(INTERNAL_REMOTE_BACKWARD, (raw) => emit(Event.RemoteBackward, raw as RemoteBackwardEvent));

  return { remove: () => subs.forEach((s) => s.remove()) };
}

let nativeSubscription: EventSubscription | null = null;
let isSetup = false;
let setupPromise: Promise<void> | null = null;

export const TrackPlayer = {
  _resetSetupStateForTesting(): void {
    nativeSubscription?.remove();
    nativeSubscription = null;
    isSetup = false;
    setupPromise = null;
  },

  async setup(options: SetupOptions = {}): Promise<void> {
    if (isSetup) {
      return;
    }
    if (setupPromise) {
      return setupPromise;
    }

    nativeSubscription = registerInternalListeners();
    setupPromise = (async () => {
      try {
        await ExpoTrackPlayerModule.setup(options);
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

  play: (): void => ExpoTrackPlayerModule.play(),
  pause: (): void => ExpoTrackPlayerModule.pause(),
  next: (): void => ExpoTrackPlayerModule.next(),
  previous: (): void => ExpoTrackPlayerModule.previous(),

  seekTo(seconds: number): void {
    if (!isFiniteNumber(seconds)) {
      console.warn("[expo-track-player] Invalid seek position:", seconds);
      return;
    }
    ExpoTrackPlayerModule.seekTo(clamp(seconds, 0, Infinity));
  },

  skipTo(index: number): void {
    if (!isNonNegInt(index)) {
      console.warn("[expo-track-player] Invalid index for skipTo:", index);
      return;
    }
    ExpoTrackPlayerModule.skipTo(index);
  },

  stop(): void {
    ExpoTrackPlayerModule.stop();
    store.updatePlaybackState(PlaybackState.Idle);
    store.updateIsPlaying(false);
    store.updateNowPlaying(-1);
    store.updateQueue([], []);
    store.updateProgress(0, 0, 0);
    store.updateSleepTimer(null);
  },

  isPlaying(): boolean {
    return typeof ExpoTrackPlayerModule.isPlaying === "function"
      ? Boolean(ExpoTrackPlayerModule.isPlaying())
      : store.getIsPlayingSnapshot();
  },

  setVolume(volume: number): void {
    if (!isFiniteNumber(volume)) {
      console.warn("[expo-track-player] Invalid volume value:", volume);
      return;
    }
    const clamped = clamp(volume, 0, 1);
    ExpoTrackPlayerModule.setVolume(clamped);
    store.updateVolume(clamped);
  },

  setPlaybackSpeed(rate: number): void {
    if (!isFiniteNumber(rate)) {
      console.warn("[expo-track-player] Invalid playback speed:", rate);
      return;
    }
    const clamped = clamp(rate, 0.1, 2.0);
    ExpoTrackPlayerModule.setPlaybackSpeed(clamped);
    store.updatePlaybackSpeed(clamped);
  },

  setRepeatMode(mode: RepeatMode): void {
    ExpoTrackPlayerModule.setRepeatMode(VALID_REPEAT_MODES.has(mode) ? mode : RepeatMode.None);
  },

  setShuffleMode: (enabled: boolean): void =>
    ExpoTrackPlayerModule.setShuffleMode(Boolean(enabled)),

  setRemoteControls(options: RemoteControlConfig): void {
    if (options && typeof options === "object") {
      ExpoTrackPlayerModule.setRemoteControls(options);
    }
  },

  addTrack(track: Track): void {
    const resolved = resolveAndValidateTrack("addTrack", track);
    if (resolved) {
      ExpoTrackPlayerModule.addTrack(resolved);
    }
  },

  addTracks(tracks: Track[]): void {
    if (!Array.isArray(tracks)) {
      console.warn("[expo-track-player] addTracks expected an array of tracks");
      return;
    }
    ExpoTrackPlayerModule.addTracks(resolveSources(tracks));
  },

  insertTrack(index: number, track: Track): void {
    const resolved = resolveAndValidateTrack("insertTrack", track);
    if (resolved) {
      ExpoTrackPlayerModule.insertTrack(normIndex(index), resolved);
    }
  },

  insertTracks(index: number, tracks: Track[]): void {
    if (!Array.isArray(tracks)) {
      console.warn("[expo-track-player] insertTracks expected an array of tracks");
      return;
    }
    ExpoTrackPlayerModule.insertTracks(normIndex(index), resolveSources(tracks));
  },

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
    if (!Array.isArray(tracks)) {
      console.warn("[expo-track-player] replaceTracks expected an array of tracks");
      return;
    }
    ExpoTrackPlayerModule.replaceTracks(fromIndex, toIndex, resolveSources(tracks));
  },

  moveTrack(fromIndex: number, toIndex: number): void {
    if (!isNonNegInt(fromIndex) || !isNonNegInt(toIndex)) {
      console.warn("[expo-track-player] Invalid indices for moveTrack:", fromIndex, toIndex);
      return;
    }
    if (fromIndex !== toIndex) {
      ExpoTrackPlayerModule.moveTrack(fromIndex, toIndex);
    }
  },

  reshuffle(order?: number[]): void {
    const queueLength = store.getQueueSnapshot().length;
    const validOrder = Array.isArray(order)
      ? order
          .filter((i) => isNonNegInt(i) && i < queueLength)
          .filter((value, index, array) => array.indexOf(value) === index)
      : [];
    ExpoTrackPlayerModule.reshuffle(
      queueLength > 0 && validOrder.length === queueLength ? validOrder : undefined,
    );
  },

  setQueue(tracks: Track[], options?: SetQueueOptions): void {
    if (!Array.isArray(tracks)) {
      console.warn("[expo-track-player] setQueue expected an array of tracks");
      return;
    }
    const resolved = resolveSources(tracks);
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

  clearQueue: (): void => ExpoTrackPlayerModule.clearQueue(),

  updateMetadata(metadata: AudioMetadata): void {
    if (metadata && typeof metadata === "object") {
      ExpoTrackPlayerModule.updateMetadata(metadata);
    }
  },

  setSleepTimer(durationSeconds: number): void {
    if (!isFiniteNumber(durationSeconds) || durationSeconds <= 0) {
      this.clearSleepTimer();
      return;
    }
    store.updateSleepTimer(Date.now() + durationSeconds * 1000);
    ExpoTrackPlayerModule.setSleepTimer(durationSeconds);
  },

  clearSleepTimer(): void {
    store.updateSleepTimer(null);
    ExpoTrackPlayerModule.clearSleepTimer();
  },

  setBrowseTree(tree: BrowseNode[]): void {
    if (!Array.isArray(tree)) {
      console.warn("[expo-track-player] setBrowseTree expected an array of nodes");
      return;
    }
    ExpoTrackPlayerModule.setBrowseTree(tree);
  },

  addEventListener<E extends Event>(
    event: E,
    listener: (data: EventPayloadMap[E]) => void,
  ): { remove: () => void } {
    const listeners = eventListeners[event] as Set<(data: EventPayloadMap[E]) => void> | undefined;
    if (listeners) {
      const wasEmpty = listeners.size === 0;
      listeners.add(listener);
      if (event === Event.TrackSourceRequested && wasEmpty) {
        ExpoTrackPlayerModule.setTrackSourceListenerEnabled?.(true);
      }
    } else {
      console.warn(`[expo-track-player] Event ${event} is not supported by addEventListener.`);
    }
    return {
      remove: () => {
        const deleted = listeners?.delete(listener);
        if (event === Event.TrackSourceRequested && deleted && listeners?.size === 0) {
          ExpoTrackPlayerModule.setTrackSourceListenerEnabled?.(false);
        }
      },
    };
  },
};

export * from "./hooks";
