import type { AudioMetadata, NowPlaying, Progress, Track } from "../types";
import type { InternalSleepTimerState } from "../types/events";

import { PlaybackState, RepeatMode } from "../types";

const EMPTY_NOW_PLAYING: NowPlaying = { index: -1, track: null };
const EMPTY_ORDER: number[] = [];

interface State {
  playbackState: PlaybackState;
  isPlaying: boolean;
  progress: Progress;
  nowPlaying: number;
  activeMetadata: AudioMetadata | null;
  queue: Track[];
  playbackOrder: number[];
  volume: number;
  playbackSpeed: number;
  shuffleMode: boolean;
  repeatMode: RepeatMode;
  sleepTimer: InternalSleepTimerState | null;
  autoplayTrack: Track | null;
}

const createDefaultState = (): State => ({
  playbackState: PlaybackState.Idle,
  isPlaying: false,
  progress: { position: 0, buffered: 0, duration: 0 },
  nowPlaying: -1,
  activeMetadata: null,
  queue: [],
  playbackOrder: [],
  volume: 1.0,
  playbackSpeed: 1.0,
  shuffleMode: false,
  repeatMode: RepeatMode.None,
  sleepTimer: null,
  autoplayTrack: null,
});

class TrackPlayerStore {
  private listeners = new Set<() => void>();
  private progressListeners = new Set<() => void>();
  private sleepTimerTickListeners = new Set<() => void>();
  private sleepTimerTickInterval: ReturnType<typeof setInterval> | null = null;
  private sleepTimerNow = Date.now();
  private state: State = createDefaultState();
  private cachedNowPlaying: NowPlaying = EMPTY_NOW_PLAYING;
  private cachedNowPlayingIndex = -1;
  private cachedNowPlayingTrack: Track | null = null;
  private cachedNowPlayingMetadata: AudioMetadata | null = null;
  private cachedSequentialOrder: number[] = EMPTY_ORDER;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  subscribeProgress = (listener: () => void): (() => void) => {
    this.progressListeners.add(listener);
    return () => {
      this.progressListeners.delete(listener);
    };
  };

  subscribeSleepTimerTick = (listener: () => void): (() => void) => {
    this.sleepTimerTickListeners.add(listener);
    if (this.sleepTimerTickInterval === null) {
      this.sleepTimerNow = Date.now();
      this.sleepTimerTickInterval = setInterval(() => {
        this.sleepTimerNow = Date.now();
        this.sleepTimerTickListeners.forEach((cb) => {
          try {
            cb();
          } catch (err) {
            console.error("[expo-track-player] Error in sleep timer tick listener:", err);
          }
        });
      }, 1000);
    }
    return () => {
      this.sleepTimerTickListeners.delete(listener);
      if (this.sleepTimerTickListeners.size === 0 && this.sleepTimerTickInterval !== null) {
        clearInterval(this.sleepTimerTickInterval);
        this.sleepTimerTickInterval = null;
      }
    };
  };

  private notify(): void {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch (err) {
        console.error("[expo-track-player] Error in store listener:", err);
      }
    });
  }

  private notifyProgress(): void {
    this.progressListeners.forEach((listener) => {
      try {
        listener();
      } catch (err) {
        console.error("[expo-track-player] Error in progress listener:", err);
      }
    });
  }

  private update<K extends keyof State>(key: K, value: State[K]): void {
    if (this.state[key] !== value) {
      this.state[key] = value;
      this.notify();
    }
  }

  reset(): void {
    if (this.sleepTimerTickInterval !== null) {
      clearInterval(this.sleepTimerTickInterval);
      this.sleepTimerTickInterval = null;
    }
    this.sleepTimerTickListeners.clear();
    this.state = createDefaultState();
    this.cachedNowPlaying = EMPTY_NOW_PLAYING;
    this.cachedNowPlayingIndex = -1;
    this.cachedNowPlayingTrack = null;
    this.cachedNowPlayingMetadata = null;
    this.cachedSequentialOrder = EMPTY_ORDER;
    this.sleepTimerNow = Date.now();
    this.notify();
    this.notifyProgress();
  }

  resetForStop(): void {
    const p = this.state.progress;
    const progressDirty = p.position !== 0 || p.buffered !== 0 || p.duration !== 0;
    const stateDirty =
      this.state.playbackState !== PlaybackState.Idle ||
      this.state.isPlaying ||
      this.state.nowPlaying !== -1 ||
      this.state.activeMetadata !== null ||
      this.state.queue.length !== 0 ||
      this.state.playbackOrder.length !== 0 ||
      this.state.sleepTimer !== null ||
      this.state.autoplayTrack !== null;
    if (!stateDirty && !progressDirty) {
      return;
    }
    this.state = {
      ...this.state,
      playbackState: PlaybackState.Idle,
      isPlaying: false,
      progress: progressDirty ? { position: 0, buffered: 0, duration: 0 } : p,
      nowPlaying: -1,
      activeMetadata: null,
      queue: [],
      playbackOrder: [],
      sleepTimer: null,
      autoplayTrack: null,
    };
    if (stateDirty) {
      this.notify();
    }
    if (progressDirty) {
      this.notifyProgress();
    }
  }

  updatePlaybackState(state: PlaybackState): void {
    this.update("playbackState", state);
  }

  updateIsPlaying(isPlaying: boolean): void {
    this.update("isPlaying", Boolean(isPlaying));
  }

  updateProgress(position: number, buffered: number, duration: number): void {
    const validPos = Number.isFinite(position) && position >= 0 ? position : 0;
    const validBuf = Number.isFinite(buffered) && buffered >= 0 ? buffered : 0;
    const validDur = Number.isFinite(duration) && duration >= 0 ? duration : 0;

    const current = this.state.progress;
    if (
      current.position !== validPos ||
      current.duration !== validDur ||
      current.buffered !== validBuf
    ) {
      this.state.progress = { position: validPos, buffered: validBuf, duration: validDur };
      this.notifyProgress();
    }
  }

  updateNowPlaying(track: number, clearMetadata = true): void {
    const validTrack = typeof track === "number" && Number.isInteger(track) ? track : -1;
    const shouldClearMetadata = clearMetadata || validTrack < 0;
    const indexChanged = this.state.nowPlaying !== validTrack;
    const metadataChanged = shouldClearMetadata && this.state.activeMetadata !== null;
    if (!indexChanged && !metadataChanged) {
      return;
    }
    this.state.nowPlaying = validTrack;
    if (shouldClearMetadata) {
      this.state.activeMetadata = null;
    }
    this.notify();
  }

  updateActiveMetadata(metadata: AudioMetadata): void {
    if (
      this.state.nowPlaying < 0 ||
      !metadata ||
      typeof metadata !== "object" ||
      Array.isArray(metadata)
    ) {
      return;
    }
    const prev = this.state.activeMetadata;
    const merged: AudioMetadata = { ...prev, ...metadata };
    if (
      prev &&
      prev.title === merged.title &&
      prev.artist === merged.artist &&
      prev.album === merged.album &&
      prev.artwork === merged.artwork &&
      prev.isFavorite === merged.isFavorite
    ) {
      return;
    }
    this.state.activeMetadata = merged;
    this.notify();
  }

  updateQueue(tracks: Track[], playbackOrder?: number[], currentIndex?: number): void {
    const nextQueue = Array.isArray(tracks) ? tracks : [];
    const nextOrder = Array.isArray(playbackOrder) ? playbackOrder : [];
    const nextIndex =
      nextQueue.length === 0
        ? -1
        : typeof currentIndex === "number" && Number.isInteger(currentIndex)
          ? currentIndex
          : this.state.nowPlaying;
    if (
      nextQueue.length === 0 &&
      this.state.queue.length === 0 &&
      nextOrder.length === 0 &&
      this.state.playbackOrder.length === 0 &&
      this.state.nowPlaying === -1 &&
      this.state.activeMetadata === null &&
      this.state.progress.position === 0 &&
      this.state.progress.buffered === 0 &&
      this.state.progress.duration === 0
    ) {
      return;
    }
    this.state.queue = nextQueue;
    this.state.playbackOrder = nextOrder;
    let progressChanged = false;
    if (nextQueue.length === 0) {
      const p = this.state.progress;
      progressChanged = p.position !== 0 || p.buffered !== 0 || p.duration !== 0;
      this.state.nowPlaying = -1;
      this.state.activeMetadata = null;
      if (progressChanged) {
        this.state.progress = { position: 0, buffered: 0, duration: 0 };
      }
    } else if (typeof currentIndex === "number" && Number.isInteger(currentIndex)) {
      if (this.state.nowPlaying !== nextIndex) {
        this.state.activeMetadata = null;
      }
      this.state.nowPlaying = nextIndex;
    }
    this.notify();
    if (progressChanged) {
      this.notifyProgress();
    }
  }

  updatePlaybackOrder(playbackOrder: number[]): void {
    this.update("playbackOrder", Array.isArray(playbackOrder) ? playbackOrder : []);
  }

  updateVolume(volume: number): void {
    const validVolume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1.0;
    this.update("volume", validVolume);
  }

  updatePlaybackSpeed(speed: number): void {
    const validSpeed = Number.isFinite(speed) ? Math.max(0.1, Math.min(2.0, speed)) : 1.0;
    this.update("playbackSpeed", validSpeed);
  }

  updateShuffleMode(enabled: boolean): void {
    this.update("shuffleMode", Boolean(enabled));
  }

  updateRepeatMode(mode: RepeatMode): void {
    this.update("repeatMode", mode);
  }

  updateSleepTimer(timer: InternalSleepTimerState | null): void {
    let next: InternalSleepTimerState | null = null;
    if (timer && typeof timer === "object") {
      if (
        timer.mode === "duration" &&
        typeof timer.endTimestamp === "number" &&
        Number.isFinite(timer.endTimestamp) &&
        timer.endTimestamp > 0
      ) {
        next = { mode: "duration", endTimestamp: timer.endTimestamp };
      } else if (
        timer.mode === "tracks" &&
        typeof timer.remainingTracks === "number" &&
        Number.isFinite(timer.remainingTracks) &&
        Math.floor(timer.remainingTracks) >= 1
      ) {
        next = { mode: "tracks", remainingTracks: Math.floor(timer.remainingTracks) };
      }
    }

    const current = this.state.sleepTimer;
    if (current === null && next === null) {
      return;
    }
    if (
      current &&
      next &&
      current.mode === next.mode &&
      (current.mode === "duration"
        ? next.mode === "duration" && current.endTimestamp === next.endTimestamp
        : next.mode === "tracks" && current.remainingTracks === next.remainingTracks)
    ) {
      return;
    }
    if (next?.mode === "duration") {
      this.sleepTimerNow = Date.now();
    }
    this.state.sleepTimer = next;
    this.notify();
  }

  updateAutoplayTrack(track: Track | null): void {
    this.update("autoplayTrack", track ?? null);
  }

  getPlaybackStateSnapshot = (): PlaybackState => this.state.playbackState;
  getIsPlayingSnapshot = (): boolean => this.state.isPlaying;
  getProgressSnapshot = (): Progress => this.state.progress;
  getNowPlayingSnapshot = (): number => this.state.nowPlaying;
  getActiveMetadataSnapshot = (): AudioMetadata | null => this.state.activeMetadata;
  getQueueSnapshot = (): Track[] => this.state.queue;
  getPlaybackOrderSnapshot = (): number[] => this.state.playbackOrder;
  getVolumeSnapshot = (): number => this.state.volume;
  getPlaybackSpeedSnapshot = (): number => this.state.playbackSpeed;
  getShuffleModeSnapshot = (): boolean => this.state.shuffleMode;
  getRepeatModeSnapshot = (): RepeatMode => this.state.repeatMode;
  getSleepTimerSnapshot = (): InternalSleepTimerState | null => this.state.sleepTimer;
  getSleepTimerNowSnapshot = (): number => this.sleepTimerNow;
  getNowPlayingViewSnapshot = (): NowPlaying => {
    const index = this.state.nowPlaying;
    const queue = this.state.queue;
    if (index < 0 || index >= queue.length || queue.length === 0) {
      return EMPTY_NOW_PLAYING;
    }
    const currentTrack = queue[index] ?? null;
    const activeMetadata = this.state.activeMetadata;
    if (
      index !== this.cachedNowPlayingIndex ||
      currentTrack !== this.cachedNowPlayingTrack ||
      activeMetadata !== this.cachedNowPlayingMetadata
    ) {
      this.cachedNowPlayingIndex = index;
      this.cachedNowPlayingTrack = currentTrack;
      this.cachedNowPlayingMetadata = activeMetadata;
      this.cachedNowPlaying = {
        index,
        track:
          currentTrack && activeMetadata ? { ...currentTrack, ...activeMetadata } : currentTrack,
      };
    }
    return this.cachedNowPlaying;
  };
  getEffectivePlaybackOrderSnapshot = (): number[] => {
    if (this.state.shuffleMode) {
      return this.state.playbackOrder;
    }
    const len = this.state.queue.length;
    if (len === 0) {
      return EMPTY_ORDER;
    }
    if (this.cachedSequentialOrder.length !== len) {
      this.cachedSequentialOrder = Array.from({ length: len }, (_, i) => i);
    }
    return this.cachedSequentialOrder;
  };
  getAutoplayTrackSnapshot = (): Track | null => this.state.autoplayTrack;
}

export const store = new TrackPlayerStore();
