import { Collapsible, Host, RNHostView } from "@expo/ui";
import { PlaybackSnapshot, Track, TrackPlayer } from "expo-track-player";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { useTheme } from "./theme";

interface TestActionsPanelProps {
  queueLength: number;
  remoteTracks: Track[];
  onLog: (msg: string) => void;
}

interface ActionChipProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}

function ActionChip({ label, onPress, disabled }: ActionChipProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: pressed && !disabled ? colors.accentSoft : colors.surfaceSubtle,
          borderColor: disabled ? colors.border : pressed ? colors.accent : colors.borderStrong,
        },
      ]}
    >
      <Text style={[styles.chipText, { color: disabled ? colors.textDisabled : colors.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

function ActionSection({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const { colorScheme, colors } = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Host
        matchContents={{ vertical: true }}
        colorScheme={colorScheme}
        seedColor={colors.accent}
        style={styles.host}
      >
        <Collapsible
          isOpen={open}
          onOpenChange={setOpen}
          label={title}
          labelStyle={{ fontSize: 13, fontWeight: "600", color: colors.textSubtle }}
        >
          <RNHostView matchContents={{ vertical: true }}>
            <View style={styles.chipGrid}>{children}</View>
          </RNHostView>
        </Collapsible>
      </Host>
    </View>
  );
}

export function TestActionsPanel({ queueLength, remoteTracks, onLog }: TestActionsPanelProps) {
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
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      showsVerticalScrollIndicator={false}
    >
      <ActionSection title="Source Refresh">
        <ActionChip
          label="Lazy URI"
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
        />
        <ActionChip
          label="Expired URL"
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
        />
        <ActionChip
          label="403 Retry"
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
        />
      </ActionSection>

      <ActionSection title="Queue Mutations">
        <ActionChip label="Insert 0" onPress={handleInsertSample} />
        <ActionChip label="Move 0" onPress={handleMoveTrack} />
        <ActionChip
          label="Replace 0"
          onPress={() => TrackPlayer.replaceTrack(0, remoteTracks[0])}
        />
        <ActionChip label="Remove 0–2" onPress={() => TrackPlayer.removeTracks(0, 2)} />
        <ActionChip
          label="Replace 1–3"
          onPress={() => TrackPlayer.replaceTracks(1, 3, remoteTracks)}
        />
        <ActionChip
          label="Queue @ 2"
          onPress={() => {
            TrackPlayer.setQueue(remoteTracks, { startIndex: 2, startPlaying: true });
            onLog("setQueue with startIndex=2, startPlaying=true");
          }}
        />
      </ActionSection>

      <ActionSection title="Snapshot">
        <ActionChip
          label="Save Snapshot"
          onPress={() => {
            const snap = TrackPlayer.getSnapshot();
            setSavedSnapshot(snap);
            onLog(
              `Saved snapshot (${snap.queue.length} tracks, idx=${snap.currentIndex}, t=${snap.currentTime.toFixed(1)}s, ${snap.repeatMode}, shuffle=${snap.shuffleMode}, ${snap.playbackSpeed.toFixed(2)}x, vol=${Math.round(snap.volume * 100)}%)`,
            );
          }}
        />
        <ActionChip
          label="Restore Snapshot"
          disabled={!savedSnapshot}
          onPress={() => {
            TrackPlayer.restoreSnapshot(savedSnapshot);
            onLog("Restored snapshot (paused)");
          }}
        />
      </ActionSection>

      <ActionSection title="Utilities & Stress">
        <ActionChip
          label="Update Meta"
          onPress={() => {
            TrackPlayer.updateMetadata({ title: `Live Meta ${new Date().getSeconds()}` });
            onLog("Updated Track Metadata");
          }}
        />
        <ActionChip label="Browse Tree" onPress={handleConfigureBrowseTree} />
        <ActionChip
          label="Edge Cases"
          onPress={() => {
            TrackPlayer.removeTracks(100, 200);
            TrackPlayer.replaceTracks(-5, -1, []);
            TrackPlayer.moveTrack(0, 1000);
            TrackPlayer.skipTo(999);
            onLog("Edge cases handled without crashing");
          }}
        />
        <ActionChip
          label="Bad Media"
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
        />
        <ActionChip label="Chaos Test" onPress={handleChaosTest} />
      </ActionSection>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  container: {
    gap: 10,
    paddingBottom: 24,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  host: {
    width: "100%",
  },
  chipGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
    fontWeight: "500",
  },
});
