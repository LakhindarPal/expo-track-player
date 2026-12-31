import SegmentedControl from "@expo/ui/community/segmented-control";
import { Track, TrackPlayer } from "expo-track-player";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { ALL_TRACKS, LIBRARY, MediaKind } from "../assets/data/library";
import { ArtworkImage, formatTime, ICONS, VectorIcon } from "./icons";
import { useTheme } from "./theme";

const SUB_TABS = ["Library", "Queue", "Order"];

interface SongListViewProps {
  actualQueue: Track[];
  playbackOrder: number[];
  activeIndex: number;
  isShuffle: boolean;
  onPlayStarted: () => void;
  onLog: (msg: string) => void;
}

export function SongListView({
  actualQueue,
  playbackOrder,
  activeIndex,
  isShuffle,
  onPlayStarted,
  onLog,
}: SongListViewProps) {
  const { colorScheme, colors } = useTheme();
  const [subTab, setSubTab] = useState(0);

  const kindBadgeColors: Record<MediaKind, { bg: string; text: string }> = {
    Remote: { bg: colors.badgeRemoteBg, text: colors.badgeRemoteText },
    Local: { bg: colors.badgeLocalBg, text: colors.badgeLocalText },
    Live: { bg: colors.badgeLiveBg, text: colors.badgeLiveText },
  };

  const queueIndices =
    subTab === 1
      ? actualQueue.map((_, idx) => idx)
      : playbackOrder.length > 0
        ? playbackOrder
        : actualQueue.map((_, idx) => idx);

  return (
    <View style={styles.container}>
      <SegmentedControl
        values={SUB_TABS}
        selectedIndex={subTab}
        appearance={colorScheme}
        tintColor={colors.accentSoft}
        onChange={(e) => setSubTab(e.nativeEvent.selectedSegmentIndex)}
      />

      {subTab === 0 ? (
        <View style={styles.section}>
          <View style={styles.headerRow}>
            <Text style={[styles.countText, { color: colors.textMuted }]}>
              {`${LIBRARY.length} tracks`}
            </Text>
            <Pressable
              onPress={() => {
                TrackPlayer.setQueue(ALL_TRACKS, { startPlaying: true });
                onLog(`Playing all ${ALL_TRACKS.length} library tracks`);
                onPlayStarted();
              }}
              style={({ pressed }) => [
                styles.playAllBtn,
                { backgroundColor: colors.accent },
                pressed && styles.pressed,
              ]}
            >
              <VectorIcon icon={ICONS.play} size={16} color="#FFFFFF" />
              <Text style={styles.playAllText}>Play All</Text>
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          >
            {LIBRARY.map((item) => {
              const badge = kindBadgeColors[item.kind];
              return (
                <View
                  key={item.track.id}
                  style={[
                    styles.trackRow,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <ArtworkImage url={item.track.artwork} size={52} radius={10} />
                  <View style={styles.trackMeta}>
                    <Text numberOfLines={1} style={[styles.trackTitle, { color: colors.text }]}>
                      {item.track.title}
                    </Text>
                    <View style={styles.trackSubRow}>
                      <Text
                        numberOfLines={1}
                        style={[styles.trackArtist, { color: colors.textMuted }]}
                      >
                        {item.track.artist}
                      </Text>
                      <View style={[styles.kindBadge, { backgroundColor: badge.bg }]}>
                        <Text style={[styles.kindBadgeText, { color: badge.text }]}>
                          {item.kind}
                        </Text>
                      </View>
                    </View>
                  </View>
                  <View style={styles.trackActions}>
                    <Pressable
                      onPress={() => {
                        TrackPlayer.setQueue([item.track], { startPlaying: true });
                        onLog(`Playing "${item.track.title}"`);
                        onPlayStarted();
                      }}
                      style={({ pressed }) => [
                        styles.playBtn,
                        { backgroundColor: colors.accent },
                        pressed && styles.pressed,
                      ]}
                    >
                      <VectorIcon icon={ICONS.play} size={20} color="#FFFFFF" />
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        TrackPlayer.addTrack(item.track);
                        onLog(`Added "${item.track.title}" to queue`);
                      }}
                      style={({ pressed }) => [
                        styles.addBtn,
                        {
                          backgroundColor: pressed ? colors.accentSoft : colors.surfaceSubtle,
                          borderColor: pressed ? colors.accent : colors.borderStrong,
                        },
                      ]}
                    >
                      <VectorIcon icon={ICONS.add} size={20} color={colors.accent} />
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        </View>
      ) : (
        <View style={styles.section}>
          <View style={styles.headerRow}>
            <Text style={[styles.countText, { color: colors.textMuted }]}>
              {`${subTab === 1 ? "Queue" : "Playback Order"} (${queueIndices.length})`}
            </Text>
            <View style={styles.headerActions}>
              {subTab === 2 && (
                <Pressable onPress={() => TrackPlayer.reshuffle()} style={styles.textBtn}>
                  <Text style={[styles.primaryText, { color: colors.accent }]}>Reshuffle</Text>
                </Pressable>
              )}
              {subTab === 1 && (
                <Pressable
                  onPress={() => {
                    TrackPlayer.clearQueue();
                    onLog("Cleared Queue");
                  }}
                  style={styles.textBtn}
                >
                  <Text style={[styles.dangerText, { color: colors.danger }]}>Clear All</Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => TrackPlayer.setShuffleMode(!isShuffle)}
                style={styles.iconBtn}
              >
                <VectorIcon
                  icon={ICONS.shuffle}
                  size={20}
                  color={isShuffle ? colors.accent : colors.iconMuted}
                />
              </Pressable>
            </View>
          </View>

          {queueIndices.length === 0 ? (
            <View style={styles.empty}>
              <Text style={[styles.emptyText, { color: colors.textDisabled }]}>Queue is empty</Text>
            </View>
          ) : (
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
            >
              {queueIndices.map((queueIndex, i) => {
                const track = actualQueue[queueIndex];
                if (!track) {
                  return null;
                }
                const isActive = activeIndex === queueIndex;
                return (
                  <Pressable
                    key={`${track.id}-${queueIndex}-${i}`}
                    onPress={() => {
                      TrackPlayer.skipTo(queueIndex);
                      TrackPlayer.play();
                    }}
                    style={({ pressed }) => [
                      styles.trackRow,
                      {
                        backgroundColor: isActive
                          ? colors.accentSoft
                          : pressed
                            ? colors.borderSubtle
                            : colors.surface,
                        borderColor: isActive ? colors.accent : colors.border,
                      },
                    ]}
                  >
                    <ArtworkImage url={track.artwork} size={46} radius={8} />
                    <View style={styles.trackMeta}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.trackTitle,
                          { color: isActive ? colors.accentText : colors.text },
                        ]}
                      >
                        {track.title || "Unknown Track"}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[styles.trackArtist, { color: colors.textMuted }]}
                      >
                        {track.artist || "Unknown Artist"}
                      </Text>
                    </View>
                    <Text style={[styles.duration, { color: colors.textDisabled }]}>
                      {formatTime(track.duration || 0)}
                    </Text>
                    <Pressable
                      onPress={() => TrackPlayer.removeTrack(queueIndex)}
                      hitSlop={8}
                      style={styles.iconBtn}
                    >
                      <VectorIcon icon={ICONS.trash} size={20} color={colors.danger} />
                    </Pressable>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: 12,
  },
  section: {
    flex: 1,
    gap: 10,
  },
  scroll: {
    flex: 1,
  },
  listContent: {
    gap: 10,
    paddingBottom: 24,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
    minHeight: 34,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  countText: {
    fontSize: 13,
    fontWeight: "600",
  },
  playAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  playAllText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  textBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  primaryText: {
    fontSize: 13,
    fontWeight: "600",
  },
  dangerText: {
    fontSize: 13,
    fontWeight: "600",
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  trackRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1,
  },
  trackMeta: {
    flex: 1,
    gap: 3,
  },
  trackTitle: {
    fontSize: 14,
    fontWeight: "600",
  },
  trackSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  trackArtist: {
    fontSize: 12,
    flexShrink: 1,
  },
  kindBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  kindBadgeText: {
    fontSize: 10,
    fontWeight: "600",
  },
  trackActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  playBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  addBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  duration: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  empty: {
    paddingVertical: 48,
    alignItems: "center",
  },
  emptyText: {
    fontSize: 15,
  },
  pressed: {
    opacity: 0.85,
  },
});
