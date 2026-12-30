import type { AudioMetadata, Track } from "../types";
import type { InternalSleepTimerState } from "../types/events";

import { PlaybackState, RepeatMode } from "../types";

interface State {
  playbackState: PlaybackState;
  isPlaying: boolean;
  progress: { position: number; buffered: number; duration: number };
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
  private sleepTimerTickListeners = new Set<() => void>();
  private sleepTimerTickInterval: ReturnType<typeof setInterval> | null = null;
  private sleepTimerNow = Date.now();
  private state: State = createDefaultState();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  subscribeSleepTimerTick = (listener: () => void) => {
    this.sleepTimerTickListeners.add(listener);
    if (this.sleepTimerTickInterval === null) {
      this.sleepTimerNow = Date.now();
      this.sleepTimerTickInterval = setInterval(() => {
        this.sleepTimerNow = Date.now();
        this.sleepTimerTickListeners.forEach((cb) => cb());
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

  private notify() {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch (err) {
        console.error("[expo-track-player] Error in store listener:", err);
      }
    });
  }

  private update<K extends keyof State>(key: K, value: State[K]) {
    if (this.state[key] !== value) {
      this.state[key] = value;
      this.notify();
    }
  }

  reset() {
    this.state = createDefaultState();
    this.sleepTimerNow = Date.now();
    this.notify();
  }

  updatePlaybackState(state: PlaybackState) {
    this.update("playbackState", state);
  }

  updateIsPlaying(isPlaying: boolean) {
    this.update("isPlaying", Boolean(isPlaying));
  }

  updateProgress(position: number, buffered: number, duration: number) {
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
      this.notify();
    }
  }

  updateNowPlaying(track: number, clearMetadata = true) {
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

  updateActiveMetadata(metadata: AudioMetadata) {
    if (this.state.nowPlaying < 0 || !metadata || typeof metadata !== "object") {
      return;
    }
    this.state.activeMetadata = { ...this.state.activeMetadata, ...metadata };
    this.notify();
  }

  updateQueue(tracks: Track[], playbackOrder?: number[], currentIndex?: number) {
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
      this.state.activeMetadata === null
    ) {
      return;
    }
    this.state.queue = nextQueue;
    this.state.playbackOrder = nextOrder;
    if (nextQueue.length === 0) {
      this.state.nowPlaying = -1;
      this.state.activeMetadata = null;
    } else if (typeof currentIndex === "number" && Number.isInteger(currentIndex)) {
      this.state.nowPlaying = nextIndex;
    }
    this.notify();
  }

  updatePlaybackOrder(playbackOrder: number[]) {
    this.update("playbackOrder", Array.isArray(playbackOrder) ? playbackOrder : []);
  }

  updateVolume(volume: number) {
    const validVolume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1.0;
    this.update("volume", validVolume);
  }

  updatePlaybackSpeed(speed: number) {
    const validSpeed = Number.isFinite(speed) ? Math.max(0.1, Math.min(2.0, speed)) : 1.0;
    this.update("playbackSpeed", validSpeed);
  }

  updateShuffleMode(enabled: boolean) {
    this.update("shuffleMode", Boolean(enabled));
  }

  updateRepeatMode(mode: RepeatMode) {
    this.update("repeatMode", mode);
  }

  updateSleepTimer(timer: InternalSleepTimerState | null) {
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

  updateAutoplayTrack(track: Track | null) {
    this.update("autoplayTrack", track ?? null);
  }

  getPlaybackStateSnapshot = () => this.state.playbackState;
  getIsPlayingSnapshot = () => this.state.isPlaying;
  getProgressSnapshot = () => this.state.progress;
  getNowPlayingSnapshot = () => this.state.nowPlaying;
  getActiveMetadataSnapshot = () => this.state.activeMetadata;
  getQueueSnapshot = () => this.state.queue;
  getPlaybackOrderSnapshot = () => this.state.playbackOrder;
  getVolumeSnapshot = () => this.state.volume;
  getPlaybackSpeedSnapshot = () => this.state.playbackSpeed;
  getShuffleModeSnapshot = () => this.state.shuffleMode;
  getRepeatModeSnapshot = () => this.state.repeatMode;
  getSleepTimerSnapshot = () => this.state.sleepTimer;
  getSleepTimerNowSnapshot = () => this.sleepTimerNow;
  getAutoplayTrackSnapshot = () => this.state.autoplayTrack;
}

export const store = new TrackPlayerStore();
