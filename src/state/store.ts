import type { Track } from "../types";

import { PlaybackState, RepeatMode } from "../types";

interface State {
  playbackState: PlaybackState;
  isPlaying: boolean;
  progress: { position: number; buffered: number; duration: number };
  nowPlaying: number;
  queue: Track[];
  playbackOrder: number[];
  volume: number;
  playbackSpeed: number;
  shuffleMode: boolean;
  repeatMode: RepeatMode;
  sleepTimerEnd: number | null;
}

const createDefaultState = (): State => ({
  playbackState: PlaybackState.Idle,
  isPlaying: false,
  progress: { position: 0, buffered: 0, duration: 0 },
  nowPlaying: -1,
  queue: [],
  playbackOrder: [],
  volume: 1.0,
  playbackSpeed: 1.0,
  shuffleMode: false,
  repeatMode: RepeatMode.None,
  sleepTimerEnd: null,
});

class TrackPlayerStore {
  private listeners = new Set<() => void>();
  private state: State = createDefaultState();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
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

  updateNowPlaying(track: number) {
    const validTrack = typeof track === "number" && Number.isInteger(track) ? track : -1;
    this.update("nowPlaying", validTrack);
  }

  updateQueue(tracks: Track[], playbackOrder?: number[]) {
    const nextQueue = Array.isArray(tracks) ? tracks : [];
    const nextOrder = Array.isArray(playbackOrder) ? playbackOrder : [];
    if (
      nextQueue.length === 0 &&
      this.state.queue.length === 0 &&
      nextOrder.length === 0 &&
      this.state.playbackOrder.length === 0
    ) {
      return;
    }
    this.state.queue = nextQueue;
    this.state.playbackOrder = nextOrder;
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

  updateSleepTimer(endTime: number | null) {
    const validEndTime =
      typeof endTime === "number" && Number.isFinite(endTime) && endTime > 0 ? endTime : null;
    this.update("sleepTimerEnd", validEndTime);
  }

  getPlaybackStateSnapshot = () => this.state.playbackState;
  getIsPlayingSnapshot = () => this.state.isPlaying;
  getProgressSnapshot = () => this.state.progress;
  getNowPlayingSnapshot = () => this.state.nowPlaying;
  getQueueSnapshot = () => this.state.queue;
  getPlaybackOrderSnapshot = () => this.state.playbackOrder;
  getVolumeSnapshot = () => this.state.volume;
  getPlaybackSpeedSnapshot = () => this.state.playbackSpeed;
  getShuffleModeSnapshot = () => this.state.shuffleMode;
  getRepeatModeSnapshot = () => this.state.repeatMode;
  getSleepTimerEndSnapshot = () => this.state.sleepTimerEnd;
}

export const store = new TrackPlayerStore();
