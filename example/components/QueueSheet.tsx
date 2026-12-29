import { BottomSheet, Button, Column, List, ListItem, Row, Spacer, Text } from "@expo/ui";
import { Track, TrackPlayer } from "expo-track-player";

import { AppIcon, ArtworkThumb, formatTime, ICONS } from "./icons";

interface QueueSheetProps {
  isOpen: boolean;
  queueType: "actual" | "playback";
  actualQueue: Track[];
  playbackOrder: number[];
  activeIndex: number;
  isShuffle: boolean;
  fallbackArtwork: string | number;
  onDismiss: () => void;
  onLog: (msg: string) => void;
}

export function QueueSheet({
  isOpen,
  queueType,
  actualQueue,
  playbackOrder,
  activeIndex,
  isShuffle,
  fallbackArtwork,
  onDismiss,
  onLog,
}: QueueSheetProps) {
  const activeQueueIndices =
    queueType === "actual"
      ? actualQueue.map((_, idx) => idx)
      : playbackOrder.length > 0
        ? playbackOrder
        : actualQueue.map((_, idx) => idx);

  return (
    <BottomSheet isPresented={isOpen} onDismiss={onDismiss} snapPoints={["half", "full"]}>
      <Row
        alignment="center"
        spacing={8}
        style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8, width: "100%" }}
      >
        <Text textStyle={{ fontSize: 18, fontWeight: "bold", color: "#0F172A" }}>
          {`${queueType === "actual" ? "Queue" : "Playback Order"} (${activeQueueIndices.length})`}
        </Text>
        <Spacer />
        {queueType === "playback" && (
          <Button variant="text" onPress={() => TrackPlayer.reshuffle()}>
            <Text textStyle={{ color: "#4F46E5", fontSize: 14, fontWeight: "600" }}>Reshuffle</Text>
          </Button>
        )}
        {queueType === "actual" && (
          <Button
            variant="text"
            onPress={() => {
              TrackPlayer.clearQueue();
              onLog("Cleared Queue");
            }}
          >
            <Text textStyle={{ color: "#DC2626", fontSize: 14, fontWeight: "600" }}>Clear All</Text>
          </Button>
        )}
        <Button variant="text" onPress={() => TrackPlayer.setShuffleMode(!isShuffle)}>
          <AppIcon icon={ICONS.shuffle} size={22} color={isShuffle ? "#4F46E5" : "#64748B"} />
        </Button>
      </Row>

      {activeQueueIndices.length === 0 ? (
        <Column style={{ paddingTop: 40, paddingBottom: 40 }} alignment="center">
          <Text textStyle={{ color: "#94A3B8", fontSize: 15 }}>Queue is empty</Text>
        </Column>
      ) : (
        <List>
          {activeQueueIndices.map((queueIndex, i) => {
            const track = actualQueue[queueIndex];
            if (!track) {
              return null;
            }
            const isActive = activeIndex === queueIndex;
            return (
              <ListItem
                key={`${track.id}-${queueIndex}-${i}`}
                onPress={() => {
                  TrackPlayer.skipTo(queueIndex);
                  TrackPlayer.play();
                }}
                supportingText={track.artist || "Unknown Artist"}
                trailing={
                  <Row alignment="center" spacing={8}>
                    <Text textStyle={{ fontSize: 12, color: "#94A3B8" }}>
                      {formatTime(track.duration || 0)}
                    </Text>
                    <Button variant="text" onPress={() => TrackPlayer.removeTrack(queueIndex)}>
                      <AppIcon icon={ICONS.trash} size={20} color="#DC2626" />
                    </Button>
                  </Row>
                }
              >
                <ListItem.Leading>
                  <ArtworkThumb url={track.artwork || fallbackArtwork} size={44} radius={8} />
                </ListItem.Leading>
                <Text
                  numberOfLines={1}
                  textStyle={{
                    fontWeight: isActive ? "bold" : "normal",
                    color: isActive ? "#4338CA" : "#0F172A",
                  }}
                >
                  {track.title || "Unknown Track"}
                </Text>
              </ListItem>
            );
          })}
        </List>
      )}
    </BottomSheet>
  );
}
