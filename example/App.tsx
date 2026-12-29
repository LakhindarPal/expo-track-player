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
import { Dimensions, Platform } from "react-native";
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
      TrackPlayer.addEventListener(Event.SleepTimerTriggered, () =>
        addLog("Sleep Timer triggered!"),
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
    ];

    return () => subs.forEach((s) => s.remove());
  }, []);

  return (
    <SafeAreaProvider>
      <SafeAreaView>
        <Host style={{ backgroundColor: "#F9FAFB", height: Dimensions.get("window").height }}>
          <Column style={{ height: Dimensions.get("window").height }}>
            <ScrollView direction="vertical">
              <Column spacing={16} style={{ paddingHorizontal: 16, paddingTop: 12 }}>
                <Row alignment="center">
                  <Text textStyle={{ fontSize: 24, fontWeight: "bold" }}>Expo Track Player</Text>
                  <Spacer />
                  {Platform.OS === "ios" && (
                    <RNHostView matchContents>
                      <AirPlayButton style={{ width: 36, height: 36 }} />
                    </RNHostView>
                  )}
                </Row>

                <ScrollView direction="horizontal" showsIndicators={false}>
                  <Row spacing={16}>
                    {albums.map((album, i) => (
                      <Column
                        key={i}
                        spacing={8}
                        style={{
                          backgroundColor: "#FFFFFF",
                          padding: 12,
                          borderRadius: 12,
                          borderColor: "#E5E7EB",
                          borderWidth: 1,
                          width: 165,
                        }}
                      >
                        <ArtworkThumb
                          url={(album as Record<string, unknown>).artwork as string | number}
                          size={141}
                        />
                        <Text textStyle={{ fontWeight: "bold", fontSize: 14 }}>{album.title}</Text>
                        <Text textStyle={{ color: "#6B7280", fontSize: 12 }}>{album.artist}</Text>
                        <Row spacing={8}>
                          <Button
                            onPress={() => {
                              TrackPlayer.setQueue(ALBUM_TRACKS[i] ?? []);
                              TrackPlayer.play();
                              addLog(`Playing Album ${i + 1}`);
                            }}
                          >
                            <AppIcon icon={ICONS.play} size={16} color="#FFFFFF" />
                          </Button>
                          <Button
                            variant="outlined"
                            onPress={() => {
                              TrackPlayer.addTracks(ALBUM_TRACKS[i] ?? []);
                              addLog(`Appended Album ${i + 1} tracks`);
                            }}
                          >
                            <AppIcon icon={ICONS.add} size={16} />
                          </Button>
                        </Row>
                      </Column>
                    ))}
                  </Row>
                </ScrollView>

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
                  onLog={addLog}
                  onOpenQueue={(type) => {
                    setQueueType(type);
                    setIsQueueOpen(true);
                  }}
                >
                  <TestActionsPanel
                    queueLength={actualQueue.length}
                    sleepTimer={sleepTimer}
                    remoteTracks={remoteTracks[0]}
                    onLog={addLog}
                  />
                </PlayerControls>
              </Column>
            </ScrollView>
          </Column>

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
