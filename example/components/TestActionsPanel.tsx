import { Button, Collapsible, Column, Row, Spacer, Text } from "@expo/ui";
import { PlaybackSnapshot, SleepTimerState, Track, TrackPlayer } from "expo-track-player";
import { useState } from "react";

interface TestActionsPanelProps {
  queueLength: number;
  sleepTimer: SleepTimerState | null;
  remoteTracks: Track[];
  onLog: (msg: string) => void;
}

export function TestActionsPanel({
  queueLength,
  sleepTimer,
  remoteTracks,
  onLog,
}: TestActionsPanelProps) {
  const [isOpen, setIsOpen] = useState(true);
  const [savedSnapshot, setSavedSnapshot] = useState<PlaybackSnapshot | null>(null);

  const playTestTrack = (track: Track, logMessage: string) => {
    TrackPlayer.addTrack(track);
    TrackPlayer.skipTo(queueLength);
    TrackPlayer.play();
    onLog(logMessage);
  };

  const handleInsertSample = () => {
    TrackPlayer.insertTracks(0, [
      {
        id: `inserted-${Date.now()}`,
        uri: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
        title: "Inserted Track",
        artist: "Expo Track Player",
      },
    ]);
    onLog("Inserted sample track at index 0");
  };

  const handleMoveTrack = () => {
    if (queueLength > 1) {
      TrackPlayer.moveTrack(0, queueLength - 1);
      onLog(`Moved track 0 to index ${queueLength - 1}`);
    }
  };

  const handleConfigureBrowseTree = () => {
    TrackPlayer.setBrowseTree([
      {
        id: "root",
        title: "Root Category",
        children: [
          { id: "child1", title: "Child Track 1", track: remoteTracks[0] },
          { id: "child2", title: "Child Track 2", track: remoteTracks[1] },
        ],
      },
    ]);
    onLog("Set CarPlay / Android Auto browse tree");
  };

  const handleChaosTest = () => {
    for (let i = 0; i < 20; i++) {
      TrackPlayer.play();
      TrackPlayer.seekTo(Math.random() * 100);
      TrackPlayer.pause();
      TrackPlayer.setVolume(Math.random());
      TrackPlayer.setPlaybackSpeed(0.5 + Math.random() * 1.5);
      if (i % 2 === 0) {
        TrackPlayer.skipTo(i % 3);
      }
    }
    TrackPlayer.play();
    TrackPlayer.setVolume(1);
    TrackPlayer.setPlaybackSpeed(1);
    onLog("Chaos test finished cleanly");
  };

  return (
    <Column
      style={{
        padding: 16,
        backgroundColor: "#FFFFFF",
        borderRadius: 20,
        borderColor: "#E2E8F0",
        borderWidth: 1,
      }}
    >
      <Collapsible
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        label="Test Actions"
        labelStyle={{ fontSize: 15, fontWeight: "600", color: "#0F172A" }}
      >
        <Column spacing={14} style={{ paddingTop: 12 }}>
          <Column spacing={8}>
            <Text textStyle={{ fontSize: 12, fontWeight: "600", color: "#64748B" }}>
              Source Refresh
            </Text>
            <Row spacing={8} alignment="center">
              <Button
                variant="outlined"
                onPress={() => {
                  const target = remoteTracks[0];
                  playTestTrack(
                    {
                      id: `lazy-${Date.now()}`,
                      uri: "",
                      title: `${target.title} (Lazy URI)`,
                      artist: target.artist,
                      extras: { resolvedUri: target.uri },
                    },
                    "Added lazy track (missing URI)",
                  );
                }}
              >
                <Text textStyle={{ fontSize: 11 }}>Lazy URI</Text>
              </Button>
              <Spacer />
              <Button
                variant="outlined"
                onPress={() => {
                  const target = remoteTracks[1] ?? remoteTracks[0];
                  playTestTrack(
                    {
                      id: `expired-${Date.now()}`,
                      uri: "https://example.com/expired.mp3",
                      expiresAt: Date.now() - 1000,
                      title: `${target.title} (Expired URL)`,
                      artist: target.artist,
                      extras: { resolvedUri: target.uri },
                    },
                    "Added expired track (proactive refresh)",
                  );
                }}
              >
                <Text textStyle={{ fontSize: 11 }}>Expired URL</Text>
              </Button>
              <Spacer />
              <Button
                variant="outlined"
                onPress={() => {
                  const target = remoteTracks[2] ?? remoteTracks[0];
                  playTestTrack(
                    {
                      id: `retry403-${Date.now()}`,
                      uri: "https://httpbin.org/status/403",
                      title: `${target.title} (403 Retry)`,
                      artist: target.artist,
                      extras: { resolvedUri: target.uri },
                    },
                    "Added HTTP 403 track (reactive retry)",
                  );
                }}
              >
                <Text textStyle={{ fontSize: 11 }}>403 Retry</Text>
              </Button>
            </Row>
          </Column>

          <Column spacing={8}>
            <Text textStyle={{ fontSize: 12, fontWeight: "600", color: "#64748B" }}>Queue</Text>
            <Row spacing={8} alignment="center">
              <Button variant="outlined" onPress={handleInsertSample}>
                <Text textStyle={{ fontSize: 11 }}>Insert 0</Text>
              </Button>
              <Spacer />
              <Button variant="outlined" onPress={handleMoveTrack}>
                <Text textStyle={{ fontSize: 11 }}>Move 0</Text>
              </Button>
              <Spacer />
              <Button
                variant="outlined"
                onPress={() => TrackPlayer.replaceTrack(0, remoteTracks[0])}
              >
                <Text textStyle={{ fontSize: 11 }}>Replace 0</Text>
              </Button>
            </Row>
            <Row spacing={8} alignment="center">
              <Button variant="outlined" onPress={() => TrackPlayer.removeTracks(0, 2)}>
                <Text textStyle={{ fontSize: 11 }}>Remove 0–2</Text>
              </Button>
              <Spacer />
              <Button
                variant="outlined"
                onPress={() => TrackPlayer.replaceTracks(1, 3, remoteTracks)}
              >
                <Text textStyle={{ fontSize: 11 }}>Replace 1–3</Text>
              </Button>
              <Spacer />
              <Button
                variant="outlined"
                onPress={() => {
                  TrackPlayer.setQueue(remoteTracks, { startIndex: 2, startPlaying: true });
                  onLog("setQueue with startIndex=2, startPlaying=true");
                }}
              >
                <Text textStyle={{ fontSize: 11 }}>Queue @ 2</Text>
              </Button>
            </Row>
          </Column>

          <Column spacing={8}>
            <Text textStyle={{ fontSize: 12, fontWeight: "600", color: "#64748B" }}>Snapshot</Text>
            <Row spacing={8} alignment="center">
              <Button
                variant="outlined"
                onPress={() => {
                  const snap = TrackPlayer.getSnapshot();
                  setSavedSnapshot(snap);
                  onLog(
                    `Saved snapshot (${snap.queue.length} tracks, idx=${snap.currentIndex}, t=${snap.currentTime.toFixed(1)}s, ${snap.repeatMode}, shuffle=${snap.shuffleMode}, ${snap.playbackSpeed.toFixed(2)}x, vol=${Math.round(snap.volume * 100)}%)`,
                  );
                }}
              >
                <Text textStyle={{ fontSize: 11 }}>Save Snap</Text>
              </Button>
              <Spacer />
              <Button
                variant="outlined"
                disabled={!savedSnapshot}
                onPress={() => {
                  TrackPlayer.restoreSnapshot(savedSnapshot);
                  onLog("Restored snapshot (paused)");
                }}
              >
                <Text textStyle={{ fontSize: 11 }}>Restore Snap</Text>
              </Button>
            </Row>
          </Column>

          <Column spacing={8}>
            <Text textStyle={{ fontSize: 12, fontWeight: "600", color: "#64748B" }}>
              Utilities & Stress
            </Text>
            <Row spacing={8} alignment="center">
              <Button
                variant="outlined"
                onPress={() => {
                  if (sleepTimer) {
                    TrackPlayer.clearSleepTimer();
                    onLog("Sleep timer cleared");
                  } else {
                    TrackPlayer.setSleepTimer({ duration: 10 });
                    onLog("Sleep timer set to 10s");
                  }
                }}
              >
                <Text textStyle={{ fontSize: 11 }}>
                  {sleepTimer
                    ? sleepTimer.mode === "duration"
                      ? `Cancel (${sleepTimer.remainingSeconds}s)`
                      : `Cancel (${sleepTimer.remainingTracks} trk)`
                    : "Sleep 10s"}
                </Text>
              </Button>
              <Spacer />
              <Button
                variant="outlined"
                onPress={() => {
                  TrackPlayer.updateMetadata({ title: `Live Meta ${new Date().getSeconds()}` });
                  onLog("Updated Track Metadata");
                }}
              >
                <Text textStyle={{ fontSize: 11 }}>Update Meta</Text>
              </Button>
              <Spacer />
              <Button variant="outlined" onPress={handleConfigureBrowseTree}>
                <Text textStyle={{ fontSize: 11 }}>Browse Tree</Text>
              </Button>
            </Row>
            <Row spacing={8} alignment="center">
              <Button
                variant="outlined"
                onPress={() => {
                  TrackPlayer.removeTracks(100, 200);
                  TrackPlayer.replaceTracks(-5, -1, []);
                  TrackPlayer.moveTrack(0, 1000);
                  TrackPlayer.skipTo(999);
                  onLog("Edge cases handled without crashing");
                }}
              >
                <Text textStyle={{ fontSize: 11 }}>Edge Cases</Text>
              </Button>
              <Spacer />
              <Button
                variant="outlined"
                onPress={() =>
                  playTestTrack(
                    {
                      id: "bad-media",
                      uri: "http://localhost/nonexistent.mp3",
                      title: "Bad Media",
                    },
                    "Loading bad media...",
                  )
                }
              >
                <Text textStyle={{ fontSize: 11 }}>Bad Media</Text>
              </Button>
              <Spacer />
              <Button variant="outlined" onPress={handleChaosTest}>
                <Text textStyle={{ fontSize: 11 }}>Chaos Test</Text>
              </Button>
            </Row>
          </Column>
        </Column>
      </Collapsible>
    </Column>
  );
}
