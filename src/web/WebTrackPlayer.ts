import { EventEmitter } from "expo-modules-core";

import type {
  AudioMetadata,
  BrowseNode,
  ErrorCode,
  RemoteControlConfig,
  SetupOptions,
  Track,
  TrackChangedReason,
} from "../types/options";

import {
  INTERNAL_AUTOPLAY_TRACK_REQUESTED,
  INTERNAL_ICY_METADATA_RECEIVED,
  INTERNAL_IS_PLAYING_CHANGED,
  INTERNAL_METADATA_CHANGED,
  INTERNAL_PLAYBACK_ENDED,
  INTERNAL_PLAYBACK_ERROR,
  INTERNAL_PLAYBACK_SPEED_CHANGED,
  INTERNAL_PROGRESS_UPDATE,
  INTERNAL_QUEUE_CHANGED,
  INTERNAL_REPEAT_MODE_CHANGED,
  INTERNAL_SHUFFLE_MODE_CHANGED,
  INTERNAL_SLEEP_TIMER_COMPLETE,
  INTERNAL_STATE_CHANGED,
  INTERNAL_TRACK_CHANGED,
  INTERNAL_VOLUME_CHANGED,
} from "../types/events";
import { PlaybackState, RepeatMode } from "../types/options";
import { AutoplayController } from "./AutoplayController";
import { type EngineState, HtmlAudioEngine } from "./engines/HtmlAudioEngine";
import { MediaSessionController } from "./MediaSessionController";
import { QueueOrder } from "./QueueOrder";
import { WebIcyMetadataExtractor } from "./utils/WebIcyMetadataExtractor";

export class WebTrackPlayer extends EventEmitter<Record<string, (...args: unknown[]) => void>> {
  private readonly queueOrder = new QueueOrder();
  private readonly autoplay: AutoplayController;
  private readonly engine: HtmlAudioEngine;
  private readonly mediaSession: MediaSessionController;
  private readonly icyExtractor: WebIcyMetadataExtractor;

  private speed = 1;
  private repeatMode: RepeatMode = RepeatMode.None;
  private updateMetadataFromIcy = false;
  private lastState: PlaybackState = PlaybackState.Idle;
  private lastIsPlaying = false;
  private sleepTimerTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    super();

    this.engine = new HtmlAudioEngine({
      onStateChange: (st) => this.handleEngineState(st),
      onEnded: () => this.handleEnded(),
      onTimeUpdate: (pos, dur, buffered) => this.handleTimeUpdate(pos, dur, buffered),
      onError: (code, msg) => this.handleError(code, msg),
    });

    this.autoplay = new AutoplayController({
      onRequestTrack: (requestId, currentIndex) => {
        this.emit(INTERNAL_AUTOPLAY_TRACK_REQUESTED, { requestId, currentIndex });
      },
      onPreload: (track) => {
        if (typeof track.uri === "string") {
          this.engine.preload(track.uri);
        }
      },
      onCancelPreload: () => this.engine.cancelPreload(),
      onPromote: (track) => {
        this.queueOrder.addTracks([track]);
        const newIndex = this.queueOrder.tracks.length - 1;
        this.emitQueueChanged("autoplay");
        this.skipTo(newIndex, "autoplay");
      },
      onWaitingForNext: () => this.emitState(PlaybackState.Buffering),
      onEndedWithoutTrack: () => this.emitQueueEnded(),
    });

    this.mediaSession = new MediaSessionController({
      play: () => this.play(),
      pause: () => this.pause(),
      stop: () => this.stop(),
      next: () => this.next(),
      previous: () => this.previous(),
      seekTo: (pos) => this.seekTo(pos),
      emit: (evt, payload) => this.emit(evt, payload),
    });

    this.icyExtractor = new WebIcyMetadataExtractor((metadata) => {
      this.emit(INTERNAL_ICY_METADATA_RECEIVED, metadata);
      const current = this.queueOrder.currentTrack;
      if (this.updateMetadataFromIcy && current) {
        const updated: AudioMetadata = {
          title: metadata.title ?? current.title,
          artist: metadata.artist ?? current.artist,
          album: metadata.album ?? current.album,
          artwork: metadata.artwork ?? current.artwork,
        };
        this.queueOrder.tracks[this.queueOrder.currentIndex] = { ...current, ...updated };
        this.mediaSession.updateMetadata(this.queueOrder.currentTrack);
        this.emit(INTERNAL_METADATA_CHANGED, { metadata: updated });
      }
    });
  }

  async setup(options: SetupOptions = {}): Promise<void> {
    this.updateMetadataFromIcy = options.updateMetadataFromIcy ?? false;
  }

  isPlaying(): boolean {
    return this.lastIsPlaying;
  }

  play(): void {
    if (this.queueOrder.currentIndex < 0 && this.queueOrder.tracks.length > 0) {
      this.skipTo(this.queueOrder.playbackOrder[0] ?? 0, "skipped-to");
    } else {
      this.engine.play();
    }
  }

  pause(): void {
    this.engine.pause();
  }

  stop(): void {
    this.clearSleepTimer();
    this.autoplay.cancel();
    this.icyExtractor.stop();
    this.queueOrder.clear();
    this.engine.stop();
    this.emitIsPlaying(false);
    this.emitState(PlaybackState.Idle);
    this.emitQueueChanged("clear");
  }

  seekTo(seconds: number): void {
    this.engine.seekTo(seconds);
  }

  next(): void {
    if (this.queueOrder.tracks.length === 0) {
      return;
    }
    if (
      this.repeatMode === RepeatMode.Autoplay &&
      this.queueOrder.isLastInPlaybackOrder() &&
      this.autoplay.onManualNext()
    ) {
      return;
    }
    const nextIdx = this.queueOrder.getNextIndex(this.repeatMode);
    if (nextIdx !== null) {
      this.skipTo(nextIdx, "skipped-next");
    }
  }

  previous(): void {
    if (this.queueOrder.tracks.length === 0) {
      return;
    }
    if (this.engine.currentTime > 3.0) {
      this.seekTo(0);
      return;
    }
    this.autoplay.cancel();
    const prevIdx = this.queueOrder.getPreviousIndex(this.repeatMode);
    if (prevIdx !== null) {
      this.skipTo(prevIdx, "skipped-previous");
    } else {
      this.seekTo(0);
    }
  }

  skipTo(index: number, reason: TrackChangedReason = "skipped-to"): void {
    if (index < 0 || index >= this.queueOrder.tracks.length) {
      return;
    }
    if (reason === "skipped-to" || reason === "skipped-previous") {
      this.autoplay.cancel();
    }
    this.queueOrder.currentIndex = index;
    const track = this.queueOrder.tracks[index];

    this.emit(INTERNAL_TRACK_CHANGED, { track: index, reason });
    this.mediaSession.updateMetadata(track);

    if (typeof track.uri === "string") {
      this.engine.load(track.uri, true);
      if (track.isLive && this.updateMetadataFromIcy) {
        this.icyExtractor.start(track.uri);
      } else {
        this.icyExtractor.stop();
      }
    }

    this.preloadNextIfNeeded();
    this.evaluateAutoplay();
  }

  setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol));
    this.engine.setVolume(clamped);
    this.emit(INTERNAL_VOLUME_CHANGED, { volume: clamped });
  }

  setPlaybackSpeed(speed: number): void {
    const clamped = Math.max(0.1, Math.min(2.0, speed));
    this.speed = clamped;
    this.engine.setPlaybackSpeed(clamped);
    this.emit(INTERNAL_PLAYBACK_SPEED_CHANGED, { speed: clamped });
  }

  setRepeatMode(mode: RepeatMode): void {
    const prev = this.repeatMode;
    this.repeatMode =
      mode === RepeatMode.Track || mode === RepeatMode.Queue || mode === RepeatMode.Autoplay
        ? mode
        : RepeatMode.None;
    if (this.repeatMode !== RepeatMode.Autoplay) {
      this.autoplay.cancel();
    }
    this.emit(INTERNAL_REPEAT_MODE_CHANGED, { repeatMode: this.repeatMode });
    if (this.repeatMode === RepeatMode.Autoplay && prev !== RepeatMode.Autoplay) {
      this.evaluateAutoplay();
    } else {
      this.preloadNextIfNeeded();
    }
  }

  setShuffleMode(enabled: boolean): void {
    this.autoplay.cancel();
    this.queueOrder.setShuffle(enabled);
    this.emit(INTERNAL_SHUFFLE_MODE_CHANGED, {
      isShuffleEnabled: this.queueOrder.isShuffle,
      playbackOrder: [...this.queueOrder.playbackOrder],
    });
    this.preloadNextIfNeeded();
    this.evaluateAutoplay();
  }

  setRemoteControls(config: RemoteControlConfig): void {
    this.mediaSession.setCommands(config);
  }

  addTrack(track: Track): void {
    this.addTracks([track]);
  }

  addTracks(tracks: Track[]): void {
    if (!this.queueOrder.addTracks(tracks)) {
      return;
    }
    this.afterQueueMutation("add");
  }

  insertTrack(index: number, track: Track): void {
    this.insertTracks(index, [track]);
  }

  insertTracks(index: number, tracks: Track[]): void {
    const wasEmpty = this.queueOrder.tracks.length === 0;
    const previousIndex = this.queueOrder.currentIndex;
    if (!this.queueOrder.insertTracks(index, tracks)) {
      return;
    }
    this.autoplay.cancel();
    this.emitQueueChanged("insert");
    if (wasEmpty && this.queueOrder.currentIndex >= 0) {
      this.emit(INTERNAL_TRACK_CHANGED, {
        track: this.queueOrder.currentIndex,
        reason: "skipped-to",
      });
    } else if (
      this.queueOrder.currentIndex !== previousIndex &&
      this.queueOrder.currentIndex >= 0
    ) {
      this.emit(INTERNAL_TRACK_CHANGED, { track: this.queueOrder.currentIndex, reason: "moved" });
    }
    this.preloadNextIfNeeded();
    this.evaluateAutoplay();
  }

  removeTrack(index: number): void {
    this.removeTracks(index, index + 1);
  }

  removeTracks(fromIndex: number, toIndex: number): void {
    const wasPlaying = this.lastIsPlaying;
    const previousIndex = this.queueOrder.currentIndex;
    const { changed, removedCurrent } = this.queueOrder.removeTracks(fromIndex, toIndex);
    if (!changed) {
      return;
    }
    this.autoplay.cancel();
    if (this.queueOrder.tracks.length === 0) {
      this.engine.stop();
      this.icyExtractor.stop();
      this.mediaSession.updateMetadata(null);
      this.emitIsPlaying(false);
      this.emitState(PlaybackState.Idle);
      this.emitQueueChanged("remove");
      return;
    }
    this.emitQueueChanged("remove");
    if (removedCurrent) {
      this.reloadCurrentTrack(wasPlaying);
      this.emit(INTERNAL_TRACK_CHANGED, { track: this.queueOrder.currentIndex, reason: "removed" });
    } else if (
      this.queueOrder.currentIndex !== previousIndex &&
      this.queueOrder.currentIndex >= 0
    ) {
      this.emit(INTERNAL_TRACK_CHANGED, { track: this.queueOrder.currentIndex, reason: "removed" });
    }
    this.preloadNextIfNeeded();
    this.evaluateAutoplay();
  }

  replaceTrack(index: number, track: Track): void {
    this.replaceTracks(index, index + 1, [track]);
  }

  replaceTracks(fromIndex: number, toIndex: number, tracks: Track[]): void {
    const wasPlaying = this.lastIsPlaying;
    const previousIndex = this.queueOrder.currentIndex;
    const { replacedCurrent } = this.queueOrder.replaceTracks(fromIndex, toIndex, tracks);
    this.autoplay.cancel();
    if (this.queueOrder.tracks.length === 0) {
      this.engine.stop();
      this.icyExtractor.stop();
      this.mediaSession.updateMetadata(null);
      this.emitIsPlaying(false);
      this.emitState(PlaybackState.Idle);
      this.emitQueueChanged("replace");
      return;
    }
    this.emitQueueChanged("replace");
    if (replacedCurrent) {
      this.reloadCurrentTrack(wasPlaying);
      this.emit(INTERNAL_TRACK_CHANGED, {
        track: this.queueOrder.currentIndex,
        reason: "replaced",
      });
    } else if (
      this.queueOrder.currentIndex !== previousIndex &&
      this.queueOrder.currentIndex >= 0
    ) {
      this.emit(INTERNAL_TRACK_CHANGED, {
        track: this.queueOrder.currentIndex,
        reason: "replaced",
      });
    }
    this.preloadNextIfNeeded();
    this.evaluateAutoplay();
  }

  private reloadCurrentTrack(autoplay: boolean): void {
    const track = this.queueOrder.currentTrack;
    this.mediaSession.updateMetadata(track);
    if (track && typeof track.uri === "string") {
      this.engine.load(track.uri, autoplay);
      if (track.isLive && this.updateMetadataFromIcy) {
        this.icyExtractor.start(track.uri);
      } else {
        this.icyExtractor.stop();
      }
    } else {
      this.icyExtractor.stop();
    }
  }

  moveTrack(fromIndex: number, toIndex: number): void {
    const previousIndex = this.queueOrder.currentIndex;
    if (!this.queueOrder.moveTrack(fromIndex, toIndex)) {
      return;
    }
    this.autoplay.cancel();
    this.emitQueueChanged("move");
    if (this.queueOrder.currentIndex !== previousIndex && this.queueOrder.currentIndex >= 0) {
      this.emit(INTERNAL_TRACK_CHANGED, { track: this.queueOrder.currentIndex, reason: "moved" });
    }
    this.preloadNextIfNeeded();
    this.evaluateAutoplay();
  }

  reshuffle(order?: number[]): void {
    this.queueOrder.reshuffle(order);
    this.afterQueueMutation("reshuffle");
    this.emit(INTERNAL_SHUFFLE_MODE_CHANGED, {
      isShuffleEnabled: this.queueOrder.isShuffle,
      playbackOrder: [...this.queueOrder.playbackOrder],
    });
  }

  setQueue(tracks: Track[]): void {
    this.autoplay.cancel();
    const reason = this.queueOrder.setQueue(tracks);
    this.emitQueueChanged(reason);
    if (this.queueOrder.currentIndex >= 0) {
      this.emit(INTERNAL_TRACK_CHANGED, {
        track: this.queueOrder.currentIndex,
        reason: "skipped-to",
      });
      this.mediaSession.updateMetadata(this.queueOrder.currentTrack);
      this.preloadNextIfNeeded();
      this.evaluateAutoplay();
    } else {
      this.engine.stop();
      this.icyExtractor.stop();
      this.mediaSession.updateMetadata(null);
      this.emitIsPlaying(false);
      this.emitState(PlaybackState.Idle);
    }
  }

  clearQueue(): void {
    this.clearSleepTimer();
    this.autoplay.cancel();
    this.queueOrder.clear();
    this.engine.stop();
    this.icyExtractor.stop();
    this.mediaSession.updateMetadata(null);
    this.emitIsPlaying(false);
    this.emitState(PlaybackState.Idle);
    this.emitQueueChanged("clear");
  }

  updateMetadata(metadata: AudioMetadata): void {
    const current = this.queueOrder.currentTrack;
    if (!current) {
      return;
    }
    this.mediaSession.updateMetadata({ ...current, ...metadata });
    this.emit(INTERNAL_METADATA_CHANGED, { metadata });
  }

  setSleepTimer(durationSeconds: number): void {
    this.clearSleepTimer();
    if (durationSeconds <= 0) {
      return;
    }
    this.sleepTimerTimeout = setTimeout(() => {
      this.sleepTimerTimeout = null;
      this.pause();
      this.emit(INTERNAL_SLEEP_TIMER_COMPLETE, {});
    }, durationSeconds * 1000);
  }

  clearSleepTimer(): void {
    if (this.sleepTimerTimeout) {
      clearTimeout(this.sleepTimerTimeout);
      this.sleepTimerTimeout = null;
    }
  }

  setBrowseTree(_tree: BrowseNode[]): void {
    // No-op on web
  }

  setAutoplayTrack(requestId: string, track: Track | null): void {
    this.autoplay.setTrack(requestId, track);
  }

  private afterQueueMutation(reason: string): void {
    this.autoplay.cancel();
    this.emitQueueChanged(reason);
    this.preloadNextIfNeeded();
    this.evaluateAutoplay();
  }

  private evaluateAutoplay(): void {
    this.autoplay.evaluate({
      repeatMode: this.repeatMode,
      currentIndex: this.queueOrder.currentIndex,
      currentTrack: this.queueOrder.currentTrack,
      queueVersion: this.queueOrder.version,
      isLastInPlaybackOrder: this.queueOrder.isLastInPlaybackOrder(),
    });
  }

  private preloadNextIfNeeded(): void {
    if (this.autoplay.state === "preloading") {
      return;
    }
    const nextIdx = this.queueOrder.getNextIndex(this.repeatMode);
    if (nextIdx === null) {
      return;
    }
    const nextTrack = this.queueOrder.tracks[nextIdx];
    if (nextTrack && typeof nextTrack.uri === "string" && !nextTrack.isLive) {
      this.engine.preload(nextTrack.uri);
    }
  }

  private handleEngineState(st: EngineState): void {
    switch (st) {
      case "buffering":
        this.emitState(PlaybackState.Buffering);
        break;
      case "ready":
        this.emitState(PlaybackState.Ready);
        break;
      case "playing":
        this.emitIsPlaying(true);
        this.emitState(PlaybackState.Ready);
        this.mediaSession.updatePlaybackState("playing");
        this.mediaSession.reassertOnce();
        this.evaluateAutoplay();
        break;
      case "paused":
        this.emitIsPlaying(false);
        this.emitState(
          this.queueOrder.tracks.length > 0 ? PlaybackState.Ready : PlaybackState.Idle,
        );
        this.mediaSession.updatePlaybackState("paused");
        break;
      case "ended":
        this.emitIsPlaying(false);
        this.mediaSession.updatePlaybackState("none");
        break;
      case "error":
        this.emitIsPlaying(false);
        this.emitState(PlaybackState.Error);
        this.mediaSession.updatePlaybackState("none");
        break;
      default:
        this.emitIsPlaying(false);
        this.emitState(PlaybackState.Idle);
        this.mediaSession.updatePlaybackState("none");
        break;
    }
  }

  private handleEnded(): void {
    if (this.repeatMode === RepeatMode.Track && this.queueOrder.currentIndex >= 0) {
      this.skipTo(this.queueOrder.currentIndex, "repeated");
      return;
    }
    if (
      this.repeatMode === RepeatMode.Autoplay &&
      this.queueOrder.isLastInPlaybackOrder() &&
      this.autoplay.onQueueEnded()
    ) {
      return;
    }
    const nextIdx = this.queueOrder.getNextIndex(this.repeatMode);
    if (nextIdx !== null) {
      this.skipTo(nextIdx, "completed");
      return;
    }
    this.emitQueueEnded();
  }

  private handleTimeUpdate(position: number, duration: number, bufferedPosition: number): void {
    this.emit(INTERNAL_PROGRESS_UPDATE, { position, duration, bufferedPosition });
    this.mediaSession.updatePositionState({ position, duration, playbackRate: this.speed });
  }

  private handleError(code: ErrorCode, message: string): void {
    this.emitIsPlaying(false);
    this.emit(INTERNAL_PLAYBACK_ERROR, {
      code,
      message,
      trackIndex: this.queueOrder.currentIndex >= 0 ? this.queueOrder.currentIndex : undefined,
    });
    this.lastState = PlaybackState.Error;
    this.emit(INTERNAL_STATE_CHANGED, { state: PlaybackState.Error, error: message });
  }

  private emitQueueChanged(reason: string): void {
    this.emit(INTERNAL_QUEUE_CHANGED, {
      tracks: [...this.queueOrder.tracks],
      playbackOrder: [...this.queueOrder.playbackOrder],
      currentIndex: this.queueOrder.currentIndex,
      reason,
    });
  }

  private emitQueueEnded(): void {
    this.emitIsPlaying(false);
    this.emitState(PlaybackState.Ended);
    this.emit(INTERNAL_PLAYBACK_ENDED, { track: this.queueOrder.currentIndex });
  }

  private emitState(state: PlaybackState): void {
    if (this.lastState === state) {
      return;
    }
    this.lastState = state;
    this.emit(INTERNAL_STATE_CHANGED, { state });
  }

  private emitIsPlaying(playing: boolean): void {
    if (this.lastIsPlaying === playing) {
      return;
    }
    this.lastIsPlaying = playing;
    this.emit(INTERNAL_IS_PLAYING_CHANGED, { isPlaying: playing });
  }
}
