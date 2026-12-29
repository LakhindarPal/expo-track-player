import { Button, Row, Spacer, Text } from "@expo/ui";
import { Track, TrackPlayer } from "expo-track-player";

interface TestActionsPanelProps {
  queueLength: number;
  sleepTimer: number;
  remoteTracks: Track[];
  onLog: (msg: string) => void;
}

export function TestActionsPanel({
  queueLength,
  sleepTimer,
  remoteTracks,
  onLog,
}: TestActionsPanelProps) {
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
    <>
      <Row spacing={8} alignment="center">
        <Button
          variant="outlined"
          onPress={() => {
            if (sleepTimer > 0) {
              TrackPlayer.clearSleepTimer();
              onLog("Sleep timer cleared");
            } else {
              TrackPlayer.setSleepTimer(10);
              onLog("Sleep timer set to 10s");
            }
          }}
        >
          <Text textStyle={{ fontSize: 11 }}>
            {sleepTimer > 0 ? `Cancel Timer (${Math.ceil(sleepTimer)})` : "Sleep 10s"}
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
        <Button variant="outlined" onPress={handleInsertSample}>
          <Text textStyle={{ fontSize: 11 }}>Insert Track</Text>
        </Button>
      </Row>

      <Row spacing={8} alignment="center">
        <Button variant="outlined" onPress={handleMoveTrack}>
          <Text textStyle={{ fontSize: 11 }}>Move Track 0</Text>
        </Button>
        <Spacer />
        <Button variant="outlined" onPress={handleConfigureBrowseTree}>
          <Text textStyle={{ fontSize: 11 }}>Browse Tree</Text>
        </Button>
        <Spacer />
        <Button variant="outlined" onPress={handleChaosTest}>
          <Text textStyle={{ fontSize: 11 }}>Chaos Test</Text>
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
          onPress={() => {
            TrackPlayer.addTrack({
              id: "bad-media",
              uri: "http://localhost/nonexistent.mp3",
              title: "Bad Media",
            });
            TrackPlayer.skipTo(queueLength);
            TrackPlayer.play();
            onLog("Loading bad media...");
          }}
        >
          <Text textStyle={{ fontSize: 11 }}>Bad Media</Text>
        </Button>
      </Row>

      <Row spacing={8} alignment="center">
        <Button variant="outlined" onPress={() => TrackPlayer.removeTracks(0, 2)}>
          <Text textStyle={{ fontSize: 11 }}>Remove Range (0-2)</Text>
        </Button>
        <Spacer />
        <Button variant="outlined" onPress={() => TrackPlayer.replaceTracks(1, 3, remoteTracks)}>
          <Text textStyle={{ fontSize: 11 }}>Replace Range (1-3)</Text>
        </Button>
        <Spacer />
        <Button variant="outlined" onPress={() => TrackPlayer.replaceTrack(0, remoteTracks[0])}>
          <Text textStyle={{ fontSize: 11 }}>Replace Track 0</Text>
        </Button>
      </Row>
    </>
  );
}
