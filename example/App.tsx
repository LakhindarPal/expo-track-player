import { Button, Column, Host, RNHostView, Row, ScrollView, Spacer, Text } from "@expo/ui";
import {
  AirPlayButton,
  Event,
  IcyMetadataEvent,
  RemoteCommand,
  Track,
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
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import { albums } from "./assets/data/albums";
import { localTracks } from "./assets/data/local";
import { radioStations } from "./assets/data/radio";
import { remoteTracks } from "./assets/data/remote";
import { AppIcon, ArtworkThumb, ICONS } from "./components/icons";
import { PlayerControls } from "./components/PlayerControls";
import { QueueSheet } from "./components/QueueSheet";
import { TestActionsPanel } from "./components/TestActionsPanel";

const ALBUM_TRACKS: Track[][] = [remoteTracks[0], remoteTracks[1], localTracks, radioStations];
const FALLBACK_ARTWORK = albums[1].artwork;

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

  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [queueType, setQueueType] = useState<"actual" | "playback">("actual");
  const [icyMetadata, setIcyMetadata] = useState<IcyMetadataEvent | null>(null);

  const addLog = (msg: string) => console.log(`[${new Date().toLocaleTimeString()}] ${msg}`);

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
        const pool = [...remoteTracks[0], ...remoteTracks[1]];
        const existingUris = new Set(event.queue.map((t) => String(t.uri)));
        const candidate = pool.find((t) => !existingUris.has(String(t.uri))) ?? null;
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
        const targetUri =
          typeof event.track.extras?.resolvedUri === "string"
            ? event.track.extras.resolvedUri
            : remoteTracks[0][0].uri;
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
  }, []);

  return (
    <SafeAreaProvider>
      <SafeAreaView
        edges={["top", "bottom", "left", "right"]}
        style={{ flex: 1, backgroundColor: "#F8FAFC" }}
      >
        <Host seedColor="#4F46E5" style={{ flex: 1 }}>
          <ScrollView direction="vertical" showsIndicators={false}>
            <Column
              spacing={16}
              style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 28 }}
            >
              <Row alignment="center">
                <Column spacing={2}>
                  <Text textStyle={{ fontSize: 24, fontWeight: "bold", color: "#0F172A" }}>
                    Expo Track Player
                  </Text>
                  <Text textStyle={{ fontSize: 12, color: "#64748B" }}>
                    {`${state.toUpperCase()} · ${isPlaying ? "Playing" : "Paused"} · ${actualQueue.length} in queue`}
                  </Text>
                </Column>
                <Spacer />
                {Platform.OS === "ios" && (
                  <RNHostView matchContents>
                    <AirPlayButton style={{ width: 36, height: 36 }} />
                  </RNHostView>
                )}
              </Row>

              <Column spacing={10}>
                <Text textStyle={{ fontSize: 13, fontWeight: "600", color: "#475569" }}>
                  Library
                </Text>
                <ScrollView direction="horizontal" showsIndicators={false}>
                  <Row spacing={12}>
                    {albums.map((album, i) => (
                      <Column
                        key={album.title}
                        spacing={8}
                        style={{
                          backgroundColor: "#FFFFFF",
                          padding: 10,
                          borderRadius: 16,
                          borderColor: "#E2E8F0",
                          borderWidth: 1,
                          width: 156,
                        }}
                      >
                        <ArtworkThumb
                          url={"artwork" in album ? album.artwork : FALLBACK_ARTWORK}
                          size={136}
                          radius={12}
                        />
                        <Column spacing={2}>
                          <Text
                            numberOfLines={1}
                            textStyle={{ fontWeight: "600", fontSize: 14, color: "#0F172A" }}
                          >
                            {album.title}
                          </Text>
                          <Text numberOfLines={1} textStyle={{ color: "#64748B", fontSize: 12 }}>
                            {album.artist}
                          </Text>
                        </Column>
                        <Row spacing={8} alignment="center">
                          <Button
                            onPress={() => {
                              TrackPlayer.setQueue(ALBUM_TRACKS[i] ?? [], { startPlaying: true });
                              addLog(`Playing Album ${i + 1}`);
                            }}
                          >
                            <AppIcon icon={ICONS.play} size={16} color="#FFFFFF" />
                          </Button>
                          <Spacer />
                          <Button
                            variant="outlined"
                            onPress={() => {
                              TrackPlayer.addTracks(ALBUM_TRACKS[i] ?? []);
                              addLog(`Appended Album ${i + 1} tracks`);
                            }}
                          >
                            <AppIcon icon={ICONS.add} size={16} color="#4F46E5" />
                          </Button>
                        </Row>
                      </Column>
                    ))}
                  </Row>
                </ScrollView>
              </Column>

              <PlayerControls
                state={state}
                isPlaying={isPlaying}
                currentTrack={nowPlaying.track}
                fallbackArtwork={FALLBACK_ARTWORK}
                icyMetadata={icyMetadata}
                position={position}
                duration={duration}
                volume={volume}
                speed={speed}
                repeatMode={repeatMode}
                isShuffle={isShuffle}
                queueCount={actualQueue.length}
                onOpenQueue={(type) => {
                  setQueueType(type);
                  setIsQueueOpen(true);
                }}
              />

              <TestActionsPanel
                queueLength={actualQueue.length}
                sleepTimer={sleepTimer}
                remoteTracks={remoteTracks[0]}
                onLog={addLog}
              />
            </Column>
          </ScrollView>

          <QueueSheet
            isOpen={isQueueOpen}
            queueType={queueType}
            actualQueue={actualQueue}
            playbackOrder={playbackOrder}
            activeIndex={nowPlaying.index}
            isShuffle={isShuffle}
            fallbackArtwork={FALLBACK_ARTWORK}
            onDismiss={() => setIsQueueOpen(false)}
            onLog={addLog}
          />
        </Host>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
