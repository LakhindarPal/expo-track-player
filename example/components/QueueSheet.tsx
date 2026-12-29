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
        style={{ paddingHorizontal: 20, paddingTop: 16, width: "100%" }}
      >
        <Text textStyle={{ fontSize: 18, fontWeight: "bold" }}>
          {queueType === "actual" ? "Actual Queue" : "Playback Queue"}
        </Text>
        <Spacer />
        {queueType === "playback" && (
          <Button variant="text" onPress={() => TrackPlayer.reshuffle()}>
            <Text textStyle={{ color: "#4F46E5", fontSize: 14 }}>Reshuffle</Text>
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
            <Text textStyle={{ color: "red", fontSize: 14 }}>Clear All</Text>
          </Button>
        )}
        <Button variant="text" onPress={() => TrackPlayer.setShuffleMode(!isShuffle)}>
          <AppIcon icon={ICONS.shuffle} size={22} color={isShuffle ? "#4F46E5" : "#6B7280"} />
        </Button>
      </Row>

      {activeQueueIndices.length === 0 ? (
        <Column style={{ paddingTop: 40 }} alignment="center">
          <Text textStyle={{ color: "#9CA3AF", fontSize: 15 }}>Queue is empty</Text>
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
                    <Text textStyle={{ fontSize: 12, color: "#9CA3AF" }}>
                      {formatTime(track.duration || 0)}
                    </Text>
                    <Button variant="text" onPress={() => TrackPlayer.removeTrack(queueIndex)}>
                      <AppIcon icon={ICONS.trash} size={20} color="red" />
                    </Button>
                  </Row>
                }
              >
                <ListItem.Leading>
                  <ArtworkThumb url={track.artwork || fallbackArtwork} size={44} radius={8} />
                </ListItem.Leading>
                <Text
                  textStyle={{
                    fontWeight: isActive ? "bold" : "normal",
                    color: isActive ? "#4338CA" : "#111827",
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
