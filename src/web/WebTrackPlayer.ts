import { EventEmitter } from "expo-modules-core";

import type { InternalEventMap } from "../types/events";
import type {
  AudioMetadata,
  BrowseNode,
  ErrorCode,
  QueueChangedReason,
  RemoteControlConfig,
  SetQueueOptions,
  SetupOptions,
  Track,
  TrackChangedReason,
  TrackSourcePatch,
} from "../types/options";

import {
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
  INTERNAL_REPEAT_MODE_CHANGED,
  INTERNAL_SHUFFLE_MODE_CHANGED,
  INTERNAL_SLEEP_TIMER_CHANGED,
  INTERNAL_SLEEP_TIMER_COMPLETE,
  INTERNAL_STATE_CHANGED,
  INTERNAL_TRACK_CHANGED,
  INTERNAL_TRACK_SOURCE_REQUESTED,
  INTERNAL_VOLUME_CHANGED,
} from "../types/events";
import { PlaybackState, RepeatMode } from "../types/options";
import { AutoplayController } from "./AutoplayController";
import { type EngineState, HtmlAudioEngine } from "./engines/HtmlAudioEngine";
import { MediaSessionController } from "./MediaSessionController";
import { QueueOrder } from "./QueueOrder";
import { SleepTimerController } from "./SleepTimerController";
import { TrackSourceController } from "./TrackSourceController";
import { WebIcyMetadataExtractor } from "./utils/WebIcyMetadataExtractor";

export class WebTrackPlayer extends EventEmitter<InternalEventMap> {
  private readonly queueOrder = new QueueOrder();
  private readonly autoplay: AutoplayController;
  private readonly trackSource: TrackSourceController;
  private readonly engine: HtmlAudioEngine;
  private readonly mediaSession: MediaSessionController;
  private readonly icyExtractor: WebIcyMetadataExtractor;
  private readonly sleepTimer: SleepTimerController;

  private volume = 1;
  private speed = 1;
  private repeatMode: RepeatMode = RepeatMode.None;
  private updateMetadataFromIcy = false;
  private lastState: PlaybackState = PlaybackState.Idle;
  private lastIsPlaying = false;
  private playWhenReady = false;
  private pendingAutoplayLoad = false;

  constructor() {
    super();

    this.engine = new HtmlAudioEngine({
      onStateChange: (st) => this.handleEngineState(st),
      onEnded: () => this.handleEnded(),
      onTimeUpdate: (pos, dur, buffered) => this.handleTimeUpdate(pos, dur, buffered),
      onError: (code, msg, mediaErrorCode) => this.handleError(code, msg, mediaErrorCode),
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
        this.skipTo(newIndex, "autoplay", true);
      },
      onWaitingForNext: () => this.emitState(PlaybackState.Buffering),
      onEndedWithoutTrack: () => this.emitQueueEnded(),
      onTrackChanged: (track) => {
        this.emit(INTERNAL_AUTOPLAY_TRACK_CHANGED, { track });
      },
    });

    this.trackSource = new TrackSourceController({
      onRequest: (req) => {
        this.emit(INTERNAL_TRACK_SOURCE_REQUESTED, {
          requestId: req.requestId,
          index: req.index,
          reason: req.reason,
          error: req.error,
        });
      },
      onWaiting: () => this.emitState(PlaybackState.Buffering),
      onResolved: (req, patch) => {
        const existing = this.queueOrder.tracks[req.index];
        if (!existing) {
          return;
        }
        const updated: Track = {
          ...existing,
          ...patch,
        };
        if (patch.uri !== undefined && patch.expiresAt === undefined) {
          delete updated.expiresAt;
        }
        this.queueOrder.tracks[req.index] = updated;
        this.emitQueueChanged("replace");
        if (req.index === this.queueOrder.currentIndex) {
          this.mediaSession.updateMetadata(updated);
          this.loadTrackAudio(updated, req.wasPlaying);
          if (
            typeof updated.uri === "string" &&
            updated.uri.trim().length > 0 &&
            req.resumePosition > 0
          ) {
            this.engine.seekTo(req.resumePosition);
          }
          this.preloadNextIfNeeded();
          this.evaluateAutoplay();
        }
      },
      onFailed: (req) => {
        const code = req.error?.code ?? "network";
        const message =
          req.error?.message ??
          (req.reason === "missing"
            ? "Track source URI is missing"
            : "Track source URL expired and refresh failed");
        this.emitErrorAndState(code, message, req.index);
      },
    });

    this.mediaSession = new MediaSessionController({
      play: () => this.play(),
      pause: () => this.pause(),
      stop: () => this.stop(),
      next: () => this.next(),
      previous: () => this.previous(),
      seekTo: (pos) => this.seekTo(pos),
      emit: (evt, ...args) => this.emit(evt, ...args),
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
        this.mediaSession.updateMetadata({ ...current, ...updated });
        this.emit(INTERNAL_METADATA_CHANGED, { metadata: updated });
      }
    });

    this.sleepTimer = new SleepTimerController({
      onPause: () => this.pause(),
      onStateChanged: (timer) => this.emit(INTERNAL_SLEEP_TIMER_CHANGED, { timer }),
      onTriggered: (mode) => this.emit(INTERNAL_SLEEP_TIMER_COMPLETE, { mode }),
    });
  }

  async setup(options: SetupOptions = {}): Promise<void> {
    this.updateMetadataFromIcy = options.updateMetadataFromIcy ?? false;
  }

  play(): void {
    this.playWhenReady = true;
    if (this.queueOrder.currentIndex < 0 && this.queueOrder.tracks.length > 0) {
      this.skipTo(this.queueOrder.playbackOrder[0] ?? 0, "skipped-to", true);
      return;
    }
    if (
      this.requestProactiveRefreshIfNeeded(
        this.queueOrder.currentIndex,
        this.queueOrder.currentTrack,
        this.engine.currentTime,
        true,
      )
    ) {
      return;
    }
    this.engine.play();
  }

  pause(): void {
    this.playWhenReady = false;
    this.pendingAutoplayLoad = false;
    this.engine.pause();
  }

  stop(): void {
    this.clearSleepTimer();
    this.autoplay.cancel();
    this.resetTrackSource();
    this.queueOrder.clear();
    this.resetToEmptyQueue();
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

  skipTo(index: number, reason: TrackChangedReason = "skipped-to", autoplay?: boolean): void {
    if (index < 0 || index >= this.queueOrder.tracks.length) {
      return;
    }
    if (reason === "skipped-to" || reason === "skipped-previous") {
      this.autoplay.cancel();
    }
    const shouldPlay = autoplay ?? this.playWhenReady;
    this.playWhenReady = shouldPlay;
    this.resetTrackSource();
    this.queueOrder.currentIndex = index;
    const track = this.queueOrder.tracks[index];

    this.emit(INTERNAL_TRACK_CHANGED, { track: index, reason });
    this.mediaSession.updateMetadata(track);

    if (this.requestProactiveRefreshIfNeeded(index, track, 0, shouldPlay)) {
      return;
    }

    this.loadTrackAudio(track, shouldPlay);
    this.preloadNextIfNeeded();
    this.evaluateAutoplay();
  }

  setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol));
    if (this.volume === clamped) {
      return;
    }
    this.volume = clamped;
    this.engine.setVolume(clamped);
    this.emit(INTERNAL_VOLUME_CHANGED, { volume: clamped });
  }

  setPlaybackSpeed(speed: number): void {
    const clamped = Math.max(0.1, Math.min(2.0, speed));
    if (this.speed === clamped) {
      return;
    }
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
    const insertAt = Math.max(0, Math.min(index, this.queueOrder.tracks.length));
    if (!this.queueOrder.insertTracks(index, tracks)) {
      return;
    }
    this.cancelTrackSourceIfFrom(insertAt);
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
    const wasPlaying = this.playWhenReady;
    const previousIndex = this.queueOrder.currentIndex;
    const safeFrom = Math.max(0, Math.min(fromIndex, this.queueOrder.tracks.length));
    const { changed, removedCurrent } = this.queueOrder.removeTracks(fromIndex, toIndex);
    if (!changed) {
      return;
    }
    this.cancelTrackSourceIfFrom(safeFrom);
    this.autoplay.cancel();
    if (this.queueOrder.tracks.length === 0) {
      this.clearSleepTimer();
      this.resetToEmptyQueue();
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
    const wasPlaying = this.playWhenReady;
    const previousIndex = this.queueOrder.currentIndex;
    const safeFrom = Math.max(0, Math.min(fromIndex, this.queueOrder.tracks.length));
    const { changed, replacedCurrent } = this.queueOrder.replaceTracks(fromIndex, toIndex, tracks);
    if (!changed) {
      return;
    }
    this.cancelTrackSourceIfFrom(safeFrom);
    this.autoplay.cancel();
    if (this.queueOrder.tracks.length === 0) {
      this.clearSleepTimer();
      this.resetToEmptyQueue();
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
    const index = this.queueOrder.currentIndex;
    const track = this.queueOrder.currentTrack;
    this.resetTrackSource();
    this.mediaSession.updateMetadata(track);

    if (this.requestProactiveRefreshIfNeeded(index, track, 0, autoplay)) {
      return;
    }

    this.loadTrackAudio(track, autoplay);
  }

  moveTrack(fromIndex: number, toIndex: number): void {
    const previousIndex = this.queueOrder.currentIndex;
    if (!this.queueOrder.moveTrack(fromIndex, toIndex)) {
      return;
    }
    this.cancelTrackSourceIfInRange(Math.min(fromIndex, toIndex), Math.max(fromIndex, toIndex));
    this.autoplay.cancel();
    this.emitQueueChanged("move");
    if (this.queueOrder.currentIndex !== previousIndex && this.queueOrder.currentIndex >= 0) {
      this.emit(INTERNAL_TRACK_CHANGED, { track: this.queueOrder.currentIndex, reason: "moved" });
    }
    this.preloadNextIfNeeded();
    this.evaluateAutoplay();
  }

  reshuffle(order?: number[]): void {
    if (this.queueOrder.tracks.length === 0) {
      return;
    }
    this.queueOrder.reshuffle(order);
    this.afterQueueMutation("reshuffle");
    this.emit(INTERNAL_SHUFFLE_MODE_CHANGED, {
      isShuffleEnabled: this.queueOrder.isShuffle,
      playbackOrder: [...this.queueOrder.playbackOrder],
    });
  }

  setQueue(tracks: Track[], options?: SetQueueOptions): void {
    this.autoplay.cancel();
    this.resetTrackSource();
    const startPlaying = Boolean(options?.startPlaying);
    this.playWhenReady = startPlaying;
    this.pendingAutoplayLoad = false;
    const reason = this.queueOrder.setQueue(tracks, options?.startIndex);
    this.emitQueueChanged(reason);
    const index = this.queueOrder.currentIndex;
    const track = this.queueOrder.currentTrack;
    if (index >= 0) {
      this.emit(INTERNAL_TRACK_CHANGED, {
        track: index,
        reason: "skipped-to",
      });
      this.mediaSession.updateMetadata(track);
      if (this.requestProactiveRefreshIfNeeded(index, track, 0, startPlaying)) {
        return;
      }
      this.loadTrackAudio(track, startPlaying);
      this.preloadNextIfNeeded();
      this.evaluateAutoplay();
    } else {
      this.clearSleepTimer();
      this.resetToEmptyQueue();
    }
  }

  clearQueue(): void {
    this.clearSleepTimer();
    this.autoplay.cancel();
    this.resetTrackSource();
    this.queueOrder.clear();
    this.resetToEmptyQueue();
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
    this.sleepTimer.startDuration(durationSeconds);
  }

  setSleepTimerTracks(count: number): void {
    this.sleepTimer.startTracks(count);
  }

  clearSleepTimer(): void {
    this.sleepTimer.clear();
  }

  setBrowseTree(_tree: BrowseNode[]): void {
    // No-op on web
  }

  setAutoplayTrack(requestId: string, track: Track | null): void {
    this.autoplay.setTrack(requestId, track);
  }

  setTrackSourceListenerEnabled(enabled: boolean): void {
    this.trackSource.hasListener = Boolean(enabled);
    if (!enabled) {
      this.trackSource.cancel();
    }
  }

  resolveTrackSource(requestId: string, patch: TrackSourcePatch | null): void {
    this.trackSource.resolve(requestId, patch);
  }

  private resetTrackSource(): void {
    this.trackSource.cancel();
    this.trackSource.resetAttemptState();
  }

  private cancelTrackSourceIfFrom(fromIndex: number): void {
    const pending = this.trackSource.pending;
    if (pending && pending.index >= fromIndex) {
      this.resetTrackSource();
    }
  }

  private cancelTrackSourceIfInRange(low: number, high: number): void {
    const pending = this.trackSource.pending;
    if (pending && pending.index >= low && pending.index <= high) {
      this.resetTrackSource();
    }
  }

  private requestProactiveRefreshIfNeeded(
    index: number,
    track: Track | null,
    resumePosition: number,
    wasPlaying: boolean,
  ): boolean {
    const refreshReason = this.trackSource.needsProactiveRefresh(index, track);
    if (!refreshReason) {
      return false;
    }
    this.engine.pause();
    this.icyExtractor.stop();
    this.trackSource.request({ index, reason: refreshReason, resumePosition, wasPlaying });
    return true;
  }

  private loadTrackAudio(track: Track | null, autoplay: boolean): void {
    if (track && typeof track.uri === "string" && track.uri.trim().length > 0) {
      this.pendingAutoplayLoad = autoplay;
      this.engine.load(track.uri, autoplay);
      if (track.isLive && this.updateMetadataFromIcy) {
        this.icyExtractor.start(track.uri);
      } else {
        this.icyExtractor.stop();
      }
    } else {
      this.pendingAutoplayLoad = false;
      this.icyExtractor.stop();
    }
  }

  private resetToEmptyQueue(): void {
    this.playWhenReady = false;
    this.pendingAutoplayLoad = false;
    this.engine.stop();
    this.icyExtractor.stop();
    this.mediaSession.updateMetadata(null);
    this.emitIsPlaying(false);
    this.emitState(PlaybackState.Idle);
  }

  private afterQueueMutation(reason: QueueChangedReason): void {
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
        this.playWhenReady = true;
        this.pendingAutoplayLoad = false;
        this.emitIsPlaying(true);
        this.emitState(PlaybackState.Ready);
        this.mediaSession.updatePlaybackState("playing");
        this.mediaSession.reassertOnce();
        this.evaluateAutoplay();
        break;
      case "paused":
        // Ignore transient pause emitted by <audio>.load() during an intentional autoplay switch.
        if (!this.pendingAutoplayLoad) {
          this.playWhenReady = false;
        }
        this.emitIsPlaying(false);
        this.emitState(
          this.queueOrder.tracks.length > 0 ? PlaybackState.Ready : PlaybackState.Idle,
        );
        this.mediaSession.updatePlaybackState("paused");
        break;
      case "ended":
        this.playWhenReady = false;
        this.pendingAutoplayLoad = false;
        this.emitIsPlaying(false);
        this.mediaSession.updatePlaybackState("none");
        break;
      case "error":
        this.playWhenReady = false;
        this.pendingAutoplayLoad = false;
        this.emitIsPlaying(false);
        this.emitState(PlaybackState.Error);
        this.mediaSession.updatePlaybackState("none");
        break;
      default:
        this.playWhenReady = false;
        this.pendingAutoplayLoad = false;
        this.emitIsPlaying(false);
        this.emitState(PlaybackState.Idle);
        this.mediaSession.updatePlaybackState("none");
        break;
    }
  }

  private handleEnded(): void {
    const canRepeatTrack =
      this.repeatMode === RepeatMode.Track && this.queueOrder.currentIndex >= 0;
    const canPromoteAutoplay =
      this.repeatMode === RepeatMode.Autoplay &&
      this.queueOrder.isLastInPlaybackOrder() &&
      this.autoplay.state === "preloading";
    const nextIdx = this.queueOrder.getNextIndex(this.repeatMode);
    const hasNextOrRepeat = canRepeatTrack || canPromoteAutoplay || nextIdx !== null;

    if (this.sleepTimer.onTrackCompleted(hasNextOrRepeat)) {
      return;
    }
    if (canRepeatTrack) {
      this.skipTo(this.queueOrder.currentIndex, "repeated", true);
      return;
    }
    if (
      this.repeatMode === RepeatMode.Autoplay &&
      this.queueOrder.isLastInPlaybackOrder() &&
      this.autoplay.onQueueEnded()
    ) {
      return;
    }
    if (nextIdx !== null) {
      this.skipTo(nextIdx, "completed", true);
      return;
    }
    this.emitQueueEnded();
  }

  private handleTimeUpdate(position: number, duration: number, bufferedPosition: number): void {
    this.emit(INTERNAL_PROGRESS_UPDATE, { position, duration, bufferedPosition });
    this.mediaSession.updatePositionState({ position, duration, playbackRate: this.speed });
  }

  private handleError(code: ErrorCode, message: string, mediaErrorCode?: number): void {
    const index = this.queueOrder.currentIndex;
    const isRetryable = mediaErrorCode === 2 || mediaErrorCode === 4;
    if (isRetryable && this.trackSource.canRetryError(index)) {
      this.trackSource.request({
        index,
        reason: "error",
        resumePosition: this.engine.currentTime,
        wasPlaying: this.playWhenReady,
        error: { code, message },
      });
      return;
    }
    this.emitErrorAndState(code, message, index);
  }

  private emitErrorAndState(code: ErrorCode, message: string, index: number): void {
    this.playWhenReady = false;
    this.pendingAutoplayLoad = false;
    this.emitIsPlaying(false);
    this.emit(INTERNAL_PLAYBACK_ERROR, {
      code,
      message,
      trackIndex: index >= 0 ? index : undefined,
    });
    this.lastState = PlaybackState.Error;
    this.emit(INTERNAL_STATE_CHANGED, { state: PlaybackState.Error });
  }

  private emitQueueChanged(reason: QueueChangedReason): void {
    this.emit(INTERNAL_QUEUE_CHANGED, {
      tracks: [...this.queueOrder.tracks],
      playbackOrder: [...this.queueOrder.playbackOrder],
      currentIndex: this.queueOrder.currentIndex,
      reason,
    });
  }

  private emitQueueEnded(): void {
    this.playWhenReady = false;
    this.pendingAutoplayLoad = false;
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
