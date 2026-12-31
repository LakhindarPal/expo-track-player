import { Host, Slider } from "@expo/ui";
import {
  IcyMetadataEvent,
  PlaybackState,
  RepeatMode,
  SleepTimerState,
  Track,
  TrackPlayer,
} from "expo-track-player";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { ArtworkImage, formatTime, ICONS, VectorIcon } from "./icons";
import { useTheme } from "./theme";

interface PlayerControlsProps {
  state: PlaybackState;
  isPlaying: boolean;
  currentTrack: Track | null;
  icyMetadata: IcyMetadataEvent | null;
  position: number;
  duration: number;
  volume: number;
  speed: number;
  repeatMode: RepeatMode;
  isShuffle: boolean;
  sleepTimer: SleepTimerState | null;
  onLog: (msg: string) => void;
}

export function PlayerControls({
  state,
  isPlaying,
  currentTrack,
  icyMetadata,
  position,
  duration,
  volume,
  speed,
  repeatMode,
  isShuffle,
  sleepTimer,
  onLog,
}: PlayerControlsProps) {
  const { colorScheme, colors } = useTheme();
  const remainingTime = duration > position ? duration - position : 0;
  const displayTitle = icyMetadata?.title || currentTrack?.title || "No Track Selected";
  const displayArtist = icyMetadata?.artist || currentTrack?.artist || "Open Songs to pick a track";
  const displayAlbum = icyMetadata?.album || currentTrack?.album;
  const displayArtwork = icyMetadata?.artwork || currentTrack?.artwork;
  const hasIcyMetadata = Boolean(
    icyMetadata?.title || icyMetadata?.artist || icyMetadata?.album || icyMetadata?.artwork,
  );
  const isLive = Boolean(currentTrack?.isLive || hasIcyMetadata);

  const cycleRepeatMode = () => {
    const nextMode =
      repeatMode === RepeatMode.None
        ? RepeatMode.Track
        : repeatMode === RepeatMode.Track
          ? RepeatMode.Queue
          : repeatMode === RepeatMode.Queue
            ? RepeatMode.Autoplay
            : RepeatMode.None;
    TrackPlayer.setRepeatMode(nextMode);
  };

  const cycleSpeed = () => {
    const snapped = Math.round(speed * 4) / 4;
    const nextSpeed = snapped >= 2 ? 0.25 : Math.min(2, Math.max(0.25, snapped + 0.25));
    TrackPlayer.setPlaybackSpeed(nextSpeed);
  };

  const adjustVolume = (delta: number) => {
    const next = Math.max(0, Math.min(1, Math.round((volume + delta) * 10) / 10));
    TrackPlayer.setVolume(next);
  };

  const toggleSleepTimer = () => {
    if (sleepTimer) {
      TrackPlayer.clearSleepTimer();
      onLog("Sleep timer cleared");
    } else {
      TrackPlayer.setSleepTimer({ duration: 10 });
      onLog("Sleep timer set to 10s");
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.artworkSection}>
        <View style={styles.artworkShadow}>
          <ArtworkImage url={displayArtwork} size={136} radius={14} />
        </View>

        <View style={styles.meta}>
          <Text numberOfLines={2} style={[styles.title, { color: colors.text }]}>
            {displayTitle}
          </Text>
          <Text numberOfLines={1} style={[styles.artist, { color: colors.textMuted }]}>
            {displayAlbum ? `${displayArtist} · ${displayAlbum}` : displayArtist}
          </Text>
          <View
            style={[
              styles.badge,
              { backgroundColor: isLive ? colors.accentSoft : colors.borderSubtle },
            ]}
          >
            <Text
              style={[styles.badgeText, { color: isLive ? colors.accentText : colors.textMuted }]}
            >
              {isLive
                ? hasIcyMetadata
                  ? "LIVE · ICY"
                  : "LIVE STREAM"
                : `${state.toUpperCase()} · repeat: ${repeatMode}`}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.sliderBlock}>
        <Host
          matchContents={{ vertical: true }}
          colorScheme={colorScheme}
          seedColor={colors.accent}
          style={styles.sliderHost}
        >
          <Slider
            value={duration > 0 ? Math.min(position, duration) : 0}
            min={0}
            max={duration > 0 ? duration : 1}
            disabled={duration <= 0}
            onValueChange={(val) => {
              if (duration > 0) {
                TrackPlayer.seekTo(val);
              }
            }}
          />
        </Host>
        <View style={styles.labelRow}>
          <Text style={[styles.timeText, { color: colors.textMuted }]}>{formatTime(position)}</Text>
          <Text style={[styles.timeText, { color: colors.textMuted }]}>
            {duration > 0 ? `-${formatTime(remainingTime)}` : "--:--"}
          </Text>
        </View>
      </View>

      <View style={styles.transportRow}>
        <Pressable
          onPress={cycleRepeatMode}
          hitSlop={8}
          style={({ pressed }) => [
            styles.iconBtn,
            pressed && { backgroundColor: colors.borderSubtle },
          ]}
        >
          <VectorIcon
            icon={
              repeatMode === RepeatMode.Track
                ? ICONS.repeatOne
                : repeatMode === RepeatMode.Autoplay
                  ? ICONS.repeatAutoplay
                  : ICONS.repeat
            }
            size={22}
            color={repeatMode !== RepeatMode.None ? colors.accent : colors.iconMuted}
          />
        </Pressable>

        <Pressable
          onPress={() => TrackPlayer.previous()}
          hitSlop={8}
          style={({ pressed }) => [
            styles.iconBtn,
            pressed && { backgroundColor: colors.borderSubtle },
          ]}
        >
          <VectorIcon icon={ICONS.prev} size={28} color={colors.text} />
        </Pressable>

        <Pressable
          onPress={() => (isPlaying ? TrackPlayer.pause() : TrackPlayer.play())}
          style={({ pressed }) => [
            styles.playBtn,
            { backgroundColor: colors.accent, shadowColor: colors.accent },
            pressed && styles.playBtnPressed,
          ]}
        >
          <VectorIcon icon={isPlaying ? ICONS.pause : ICONS.play} size={26} color="#FFFFFF" />
        </Pressable>

        <Pressable
          onPress={() => TrackPlayer.stop()}
          hitSlop={8}
          style={({ pressed }) => [
            styles.iconBtn,
            pressed && { backgroundColor: colors.borderSubtle },
          ]}
        >
          <VectorIcon icon={ICONS.stop} size={24} color={colors.textSubtle} />
        </Pressable>

        <Pressable
          onPress={() => TrackPlayer.next()}
          hitSlop={8}
          style={({ pressed }) => [
            styles.iconBtn,
            pressed && { backgroundColor: colors.borderSubtle },
          ]}
        >
          <VectorIcon icon={ICONS.next} size={28} color={colors.text} />
        </Pressable>

        <Pressable
          onPress={() => TrackPlayer.setShuffleMode(!isShuffle)}
          hitSlop={8}
          style={({ pressed }) => [
            styles.iconBtn,
            pressed && { backgroundColor: colors.borderSubtle },
          ]}
        >
          <VectorIcon
            icon={ICONS.shuffle}
            size={22}
            color={isShuffle ? colors.accent : colors.iconMuted}
          />
        </Pressable>
      </View>

      <View style={styles.quickRow}>
        <Pressable
          onPress={cycleSpeed}
          style={({ pressed }) => [
            styles.quickBtn,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: pressed ? colors.accent : colors.borderStrong,
            },
          ]}
        >
          <Text style={[styles.quickBtnLabel, { color: colors.textMuted }]}>Speed</Text>
          <Text
            style={[styles.quickBtnValue, { color: colors.text }]}
          >{`${speed.toFixed(2)}x`}</Text>
        </Pressable>

        <Pressable
          disabled={volume <= 0}
          onPress={() => adjustVolume(-0.1)}
          style={({ pressed }) => [
            styles.quickBtn,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor:
                volume <= 0 ? colors.border : pressed ? colors.accent : colors.borderStrong,
            },
          ]}
        >
          <Text
            style={[
              styles.quickBtnLabel,
              { color: volume <= 0 ? colors.textDisabled : colors.textMuted },
            ]}
          >
            Vol −
          </Text>
          <Text
            style={[
              styles.quickBtnValue,
              { color: volume <= 0 ? colors.textDisabled : colors.text },
            ]}
          >
            {`${Math.round(volume * 100)}%`}
          </Text>
        </Pressable>

        <Pressable
          disabled={volume >= 1}
          onPress={() => adjustVolume(0.1)}
          style={({ pressed }) => [
            styles.quickBtn,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor:
                volume >= 1 ? colors.border : pressed ? colors.accent : colors.borderStrong,
            },
          ]}
        >
          <Text
            style={[
              styles.quickBtnLabel,
              { color: volume >= 1 ? colors.textDisabled : colors.textMuted },
            ]}
          >
            Vol +
          </Text>
          <Text
            style={[
              styles.quickBtnValue,
              { color: volume >= 1 ? colors.textDisabled : colors.text },
            ]}
          >
            {`${Math.round(volume * 100)}%`}
          </Text>
        </Pressable>

        <Pressable
          onPress={toggleSleepTimer}
          style={({ pressed }) => [
            styles.quickBtn,
            {
              backgroundColor: sleepTimer ? colors.accentSoft : colors.surfaceSubtle,
              borderColor: sleepTimer || pressed ? colors.accent : colors.borderStrong,
            },
          ]}
        >
          <Text
            style={[
              styles.quickBtnLabel,
              { color: sleepTimer ? colors.accentText : colors.textMuted },
            ]}
          >
            Timer
          </Text>
          <Text
            style={[styles.quickBtnValue, { color: sleepTimer ? colors.accentText : colors.text }]}
          >
            {sleepTimer
              ? sleepTimer.mode === "duration"
                ? `${sleepTimer.remainingSeconds}s`
                : `${sleepTimer.remainingTracks} trk`
              : "10s"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  artworkSection: {
    alignItems: "center",
    gap: 8,
  },
  artworkShadow: {
    borderRadius: 14,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  meta: {
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 6,
  },
  title: {
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  artist: {
    fontSize: 12,
    textAlign: "center",
  },
  badge: {
    marginTop: 2,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "600",
  },
  sliderBlock: {
    gap: 2,
  },
  sliderHost: {
    width: "100%",
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  timeText: {
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  transportRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  playBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  playBtnPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
  quickRow: {
    flexDirection: "row",
    gap: 6,
  },
  quickBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  quickBtnLabel: {
    fontSize: 10,
    fontWeight: "500",
  },
  quickBtnValue: {
    fontSize: 12,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
});
