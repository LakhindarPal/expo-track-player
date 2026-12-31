import { Host, RNHostView } from "@expo/ui";
import SegmentedControl from "@expo/ui/community/segmented-control";
import * as SystemUI from "expo-system-ui";
import {
  AirPlayButton,
  Event,
  IcyMetadataEvent,
  RemoteCommand,
  TrackPlayer,
  useActualQueue,
  useIsPlaying,
  useNowPlaying,
  usePlaybackOrder,
  usePlaybackSpeed,
  usePlaybackState,
  useProgress,
  useRepeatMode,
  useShuffleMode,
  useSleepTimer,
  useVolume,
} from "expo-track-player";
import { useCallback, useEffect, useState } from "react";
import { Platform, StatusBar, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import { REMOTE_TRACKS } from "./assets/data/library";
import { PlayerControls } from "./components/PlayerControls";
import { SongListView } from "./components/SongListView";
import { TestActionsPanel } from "./components/TestActionsPanel";
import { useTheme } from "./components/theme";

const TABS = ["Player", "Songs"];

export default function App() {
  const state = usePlaybackState();
  const isPlaying = useIsPlaying();
  const nowPlaying = useNowPlaying();
  const { position, duration } = useProgress();
  const actualQueue = useActualQueue();
  const playbackOrder = usePlaybackOrder();
  const volume = useVolume();
  const speed = usePlaybackSpeed();
  const repeatMode = useRepeatMode();
  const isShuffle = useShuffleMode();
  const sleepTimer = useSleepTimer();

  const { isDark, colorScheme, colors } = useTheme();
  const [selectedTab, setSelectedTab] = useState(0);
  const [icyMetadata, setIcyMetadata] = useState<IcyMetadataEvent | null>(null);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.bg).catch(() => {});
  }, [colors.bg]);

  const addLog = useCallback(
    (msg: string) => console.log(`[${new Date().toLocaleTimeString()}] ${msg}`),
    [],
  );

  useEffect(() => {
    TrackPlayer.setup({
      contentType: "music",
      pauseOnDisconnect: true,
      updateMetadataFromIcy: true,
    })
      .then(() => {
        TrackPlayer.setVolume(1);
        TrackPlayer.setRemoteControls({
          capabilities: [
            RemoteCommand.PlayPause,
            RemoteCommand.Next,
            RemoteCommand.Previous,
            RemoteCommand.Stop,
            RemoteCommand.Seek,
          ],
        });
        addLog("TrackPlayer initialized");
      })
      .catch((e: unknown) => addLog(`Setup error: ${(e as Error)?.message || String(e)}`));

    let lastIcyAt = 0;
    let active = true;
    const pendingSourceTimers = new Set<ReturnType<typeof setTimeout>>();
    const subs = [
      TrackPlayer.addEventListener(Event.PlaybackStateChanged, (e) =>
        addLog(`State: ${e.previousState} -> ${e.currentState}`),
      ),
      TrackPlayer.addEventListener(Event.IsPlayingChanged, (e) =>
        addLog(`isPlaying: ${e.isPlaying}`),
      ),
      TrackPlayer.addEventListener(Event.TrackChanged, (e) => {
        // Avoid wiping ICY metadata that arrived immediately before TrackChanged.
        if (Date.now() - lastIcyAt > 500) {
          setIcyMetadata(null);
        }
        addLog(`Track changed to index ${e.currentIndex} (reason: ${e.reason})`);
      }),
      TrackPlayer.addEventListener(Event.QueueChanged, (e) =>
        addLog(`Queue updated (${e.queue.length} tracks, reason: ${e.reason})`),
      ),
      TrackPlayer.addEventListener(Event.RepeatModeChanged, (e) =>
        addLog(`RepeatMode: ${e.previousMode} -> ${e.currentMode}`),
      ),
      TrackPlayer.addEventListener(Event.ShuffleModeChanged, (e) =>
        addLog(`Shuffle: ${e.previousEnabled} -> ${e.currentEnabled}`),
      ),
      TrackPlayer.addEventListener(Event.PlaybackSpeedChanged, (e) =>
        addLog(`Speed: ${e.previousSpeed.toFixed(2)}x -> ${e.currentSpeed.toFixed(2)}x`),
      ),
      TrackPlayer.addEventListener(Event.VolumeChanged, (e) =>
        addLog(
          `Volume: ${Math.round(e.previousVolume * 100)}% -> ${Math.round(e.currentVolume * 100)}%`,
        ),
      ),
      TrackPlayer.addEventListener(Event.SleepTimerTriggered, (e) =>
        addLog(`Sleep Timer triggered (${e.mode})!`),
      ),
      TrackPlayer.addEventListener(Event.PlaybackEnded, (e) =>
        addLog(`Playback ended at index ${e.lastIndex}`),
      ),
      TrackPlayer.addEventListener(Event.PlaybackError, (e) =>
        addLog(`Playback error (${e.code}): ${e.message}`),
      ),
      TrackPlayer.addEventListener(Event.IcyMetadataReceived, (e: IcyMetadataEvent) => {
        lastIcyAt = Date.now();
        const parts = [
          e.title && `title="${e.title}"`,
          e.artist && `artist="${e.artist}"`,
          e.album && `album="${e.album}"`,
          e.artwork && `artwork="${e.artwork}"`,
        ].filter(Boolean);
        addLog(`ICY Metadata: ${parts.join(", ") || e.url || "Raw data received"}`);
        setIcyMetadata(e);
      }),
      TrackPlayer.addEventListener(Event.AutoplayTrackRequested, (event) => {
        const existingUris = new Set(event.queue.map((t) => String(t.uri)));
        const candidate = REMOTE_TRACKS.find((t) => !existingUris.has(String(t.uri))) ?? null;
        addLog(
          `Autoplay requested after "${event.lastTrack?.title ?? "unknown"}" -> ${candidate?.title ?? "none"}`,
        );
        event.setAutoplayTrack(candidate ? { ...candidate, id: `autoplay-${Date.now()}` } : null);
      }),
      TrackPlayer.addEventListener(Event.TrackSourceRequested, (event) => {
        const reasonInfo = event.error ? ` (${event.error.code}: ${event.error.message})` : "";
        addLog(
          `Source requested for "${event.track.title ?? event.track.id}" [index=${event.index}, reason=${event.reason}]${reasonInfo}`,
        );
        const targetUri = event.track.extras?.resolvedUri;
        if (typeof targetUri !== "string") {
          event.resolve(null);
          return;
        }
        const timer = setTimeout(() => {
          pendingSourceTimers.delete(timer);
          if (!active) {
            return;
          }
          addLog(`Resolved source for "${event.track.id}"`);
          event.resolve({ uri: targetUri, expiresAt: Date.now() + 60_000 });
        }, 400);
        pendingSourceTimers.add(timer);
      }),
    ];

    return () => {
      active = false;
      pendingSourceTimers.forEach(clearTimeout);
      pendingSourceTimers.clear();
      subs.forEach((s) => s.remove());
    };
  }, [addLog]);

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
      <SafeAreaView
        edges={["top", "bottom", "left", "right"]}
        style={[styles.safeArea, { backgroundColor: colors.bg }]}
      >
        <View style={styles.container}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={[styles.headerTitle, { color: colors.text }]}>Expo Track Player</Text>
              <Text style={[styles.headerSubtitle, { color: colors.textMuted }]}>
                {`${state.toUpperCase()} · ${isPlaying ? "Playing" : "Paused"} · ${actualQueue.length} in queue`}
              </Text>
            </View>
            {Platform.OS === "ios" && (
              <Host matchContents colorScheme={colorScheme} seedColor={colors.accent}>
                <RNHostView matchContents>
                  <AirPlayButton style={{ width: 36, height: 36 }} />
                </RNHostView>
              </Host>
            )}
          </View>

          <View style={styles.segmentWrapper}>
            <SegmentedControl
              values={TABS}
              selectedIndex={selectedTab}
              appearance={colorScheme}
              tintColor={colors.accentSoft}
              onChange={(e) => setSelectedTab(e.nativeEvent.selectedSegmentIndex)}
            />
          </View>

          <View style={styles.contentArea}>
            {selectedTab === 0 ? (
              <View style={styles.playerStack}>
                <PlayerControls
                  state={state}
                  isPlaying={isPlaying}
                  currentTrack={nowPlaying.track}
                  icyMetadata={icyMetadata}
                  position={position}
                  duration={duration}
                  volume={volume}
                  speed={speed}
                  repeatMode={repeatMode}
                  isShuffle={isShuffle}
                  sleepTimer={sleepTimer}
                  onLog={addLog}
                />
                <TestActionsPanel
                  queueLength={actualQueue.length}
                  remoteTracks={REMOTE_TRACKS}
                  onLog={addLog}
                />
              </View>
            ) : (
              <SongListView
                actualQueue={actualQueue}
                playbackOrder={playbackOrder}
                activeIndex={nowPlaying.index}
                isShuffle={isShuffle}
                onPlayStarted={() => setSelectedTab(0)}
                onLog={addLog}
              />
            )}
          </View>
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 4,
  },
  headerText: {
    gap: 2,
    flex: 1,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: "#0F172A",
  },
  headerSubtitle: {
    fontSize: 12,
    color: "#64748B",
  },
  segmentWrapper: {
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  contentArea: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  playerStack: {
    flex: 1,
    gap: 10,
  },
});
