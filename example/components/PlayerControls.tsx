import { Button, Column, Row, Slider, Spacer, Text } from "@expo/ui";
import { IcyMetadataEvent, PlaybackState, RepeatMode, Track, TrackPlayer } from "expo-track-player";

import { AppIcon, ArtworkThumb, formatTime, ICONS } from "./icons";

interface PlayerControlsProps {
  state: PlaybackState;
  isPlaying: boolean;
  currentTrack: Track | null;
  fallbackArtwork: string | number;
  icyMetadata: IcyMetadataEvent | null;
  position: number;
  duration: number;
  volume: number;
  speed: number;
  repeatMode: RepeatMode;
  isShuffle: boolean;
  queueCount: number;
  onLog: (msg: string) => void;
  onOpenQueue: (type: "actual" | "playback") => void;
}

export function PlayerControls({
  state,
  isPlaying,
  currentTrack,
  fallbackArtwork,
  icyMetadata,
  position,
  duration,
  volume,
  speed,
  repeatMode,
  isShuffle,
  queueCount,
  onLog,
  onOpenQueue,
}: PlayerControlsProps) {
  const remainingTime = duration > position ? duration - position : 0;
  const displayTitle = icyMetadata?.title || currentTrack?.title || "No Track Selected";
  const displayArtist = icyMetadata?.artist || currentTrack?.artist || "Select an album to play";
  const displayAlbum = icyMetadata?.album || currentTrack?.album;
  const displayArtwork = icyMetadata?.artwork || currentTrack?.artwork || fallbackArtwork;
  const hasIcyMetadata = Boolean(
    icyMetadata?.title || icyMetadata?.artist || icyMetadata?.album || icyMetadata?.artwork,
  );
  const isLive = Boolean(currentTrack?.isLive || hasIcyMetadata);

  const cycleRepeatMode = () => {
    const nextMode =
      repeatMode === RepeatMode.None
        ? RepeatMode.Queue
        : repeatMode === RepeatMode.Queue
          ? RepeatMode.Track
          : repeatMode === RepeatMode.Track
            ? RepeatMode.Autoplay
            : RepeatMode.None;
    TrackPlayer.setRepeatMode(nextMode);
    onLog(`RepeatMode: ${nextMode}`);
  };

  return (
    <Column
      spacing={16}
      style={{
        padding: 18,
        backgroundColor: "#FFFFFF",
        borderRadius: 20,
        borderColor: "#E2E8F0",
        borderWidth: 1,
      }}
    >
      <Column alignment="center" spacing={12}>
        <ArtworkThumb url={displayArtwork} size={220} radius={16} />

        <Column alignment="center" spacing={4}>
          <Text
            numberOfLines={2}
            textStyle={{ fontSize: 19, fontWeight: "bold", color: "#0F172A", textAlign: "center" }}
          >
            {displayTitle}
          </Text>
          <Text
            numberOfLines={1}
            textStyle={{ color: "#64748B", fontSize: 14, textAlign: "center" }}
          >
            {displayAlbum ? `${displayArtist} · ${displayAlbum}` : displayArtist}
          </Text>
          <Text
            textStyle={{
              color: isLive ? "#4F46E5" : "#94A3B8",
              fontSize: 12,
              fontWeight: isLive ? "600" : "normal",
            }}
          >
            {isLive
              ? hasIcyMetadata
                ? "LIVE · ICY Metadata"
                : "LIVE STREAM"
              : `${state} · repeat: ${repeatMode}`}
          </Text>
        </Column>
      </Column>

      <Column spacing={4}>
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
        <Row alignment="center">
          <Text textStyle={{ fontSize: 11, color: "#64748B" }}>{formatTime(position)}</Text>
          <Spacer />
          <Text textStyle={{ fontSize: 11, color: "#64748B" }}>
            {duration > 0 ? `-${formatTime(remainingTime)}` : "--:--"}
          </Text>
        </Row>
      </Column>

      <Row spacing={4} alignment="center">
        <Spacer />
        <Button variant="text" onPress={cycleRepeatMode}>
          <AppIcon
            icon={
              repeatMode === RepeatMode.Track
                ? ICONS.repeatOne
                : repeatMode === RepeatMode.Autoplay
                  ? ICONS.repeatAutoplay
                  : ICONS.repeat
            }
            size={22}
            color={repeatMode !== RepeatMode.None ? "#4F46E5" : "#64748B"}
          />
        </Button>

        <Button variant="text" onPress={() => TrackPlayer.previous()}>
          <AppIcon icon={ICONS.prev} size={28} color="#0F172A" />
        </Button>

        <Button onPress={() => (isPlaying ? TrackPlayer.pause() : TrackPlayer.play())}>
          <AppIcon icon={isPlaying ? ICONS.pause : ICONS.play} size={28} color="#FFFFFF" />
        </Button>

        <Button variant="text" onPress={() => TrackPlayer.stop()}>
          <AppIcon icon={ICONS.stop} size={24} color="#475569" />
        </Button>

        <Button variant="text" onPress={() => TrackPlayer.next()}>
          <AppIcon icon={ICONS.next} size={28} color="#0F172A" />
        </Button>

        <Button
          variant="text"
          onPress={() => {
            const nextShuffle = !isShuffle;
            TrackPlayer.setShuffleMode(nextShuffle);
            onLog(`Shuffle: ${nextShuffle}`);
          }}
        >
          <AppIcon icon={ICONS.shuffle} size={22} color={isShuffle ? "#4F46E5" : "#64748B"} />
        </Button>
        <Spacer />
      </Row>

      <Column spacing={10}>
        <Column spacing={2}>
          <Row alignment="center">
            <Text textStyle={{ fontSize: 12, color: "#64748B" }}>Volume</Text>
            <Spacer />
            <Text textStyle={{ fontSize: 12, fontWeight: "600", color: "#0F172A" }}>
              {`${Math.round(volume * 100)}%`}
            </Text>
          </Row>
          <Slider
            value={volume}
            min={0}
            max={1}
            onValueChange={(val) => TrackPlayer.setVolume(val)}
          />
        </Column>

        <Column spacing={2}>
          <Row alignment="center">
            <Text textStyle={{ fontSize: 12, color: "#64748B" }}>Playback Speed</Text>
            <Spacer />
            <Text textStyle={{ fontSize: 12, fontWeight: "600", color: "#0F172A" }}>
              {`${speed.toFixed(2)}x`}
            </Text>
          </Row>
          <Slider
            value={speed}
            min={0.25}
            max={2}
            step={0.05}
            onValueChange={(val) => TrackPlayer.setPlaybackSpeed(val)}
          />
        </Column>
      </Column>

      <Row spacing={10} alignment="center">
        <Button
          variant="outlined"
          label={`Queue (${queueCount})`}
          onPress={() => onOpenQueue("actual")}
        />
        <Spacer />
        <Button
          variant="outlined"
          label={`Order (${queueCount})`}
          onPress={() => onOpenQueue("playback")}
        />
      </Row>
    </Column>
  );
}
