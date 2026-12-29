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
  onLog: (msg: string) => void;
  onOpenQueue: (type: "actual" | "playback") => void;
  children?: React.ReactNode;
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
  onLog,
  onOpenQueue,
  children,
}: PlayerControlsProps) {
  const remainingTime = duration > position ? duration - position : 0;
  const displayTitle = icyMetadata?.title || currentTrack?.title || "No Track Selected";
  const displayArtist = icyMetadata?.artist || currentTrack?.artist || "Unknown Artist";
  const displayAlbum = icyMetadata?.album || currentTrack?.album;
  const displayArtwork = icyMetadata?.artwork || currentTrack?.artwork || fallbackArtwork;
  const hasIcyMetadata = Boolean(
    icyMetadata?.title || icyMetadata?.artist || icyMetadata?.album || icyMetadata?.artwork,
  );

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
      spacing={14}
      style={{
        padding: 16,
        backgroundColor: "#FFFFFF",
        borderRadius: 16,
        borderColor: "#E5E7EB",
        borderWidth: 1,
        paddingBottom: 24,
      }}
    >
      <Column alignment="center">
        <ArtworkThumb url={displayArtwork} size={180} radius={12} />
      </Column>

      <Column alignment="center" spacing={4}>
        <Text textStyle={{ fontSize: 18, fontWeight: "bold", textAlign: "center" }}>
          {displayTitle}
        </Text>
        <Text textStyle={{ color: "#6B7280", fontSize: 14 }}>
          {displayAlbum ? `${displayArtist} • ${displayAlbum}` : displayArtist}
        </Text>
        {hasIcyMetadata && (
          <Text textStyle={{ color: "#4F46E5", fontSize: 12, fontWeight: "bold" }}>
            Live Stream Metadata
          </Text>
        )}
        <Text textStyle={{ color: "#9CA3AF", fontSize: 12 }}>
          {`State: ${state} | Playing: ${isPlaying ? "yes" : "no"} | Repeat: ${repeatMode}`}
        </Text>
      </Column>

      <Column spacing={4}>
        <Slider
          value={duration > 0 ? position / duration : 0}
          onValueChange={(val) => {
            if (duration > 0) {
              TrackPlayer.seekTo(val * duration);
            }
          }}
        />
        <Row alignment="center">
          <Text textStyle={{ fontSize: 11, color: "#6B7280" }}>{formatTime(position)}</Text>
          <Spacer />
          <Text
            textStyle={{ fontSize: 11, color: "#6B7280" }}
          >{`-${formatTime(remainingTime)}`}</Text>
        </Row>
      </Column>

      <Row spacing={8} alignment="center">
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
            color={repeatMode !== RepeatMode.None ? "#4F46E5" : "#6B7280"}
          />
        </Button>

        <Button variant="text" onPress={() => TrackPlayer.previous()}>
          <AppIcon icon={ICONS.prev} size={28} color="#1F2937" />
        </Button>

        <Button onPress={() => (isPlaying ? TrackPlayer.pause() : TrackPlayer.play())}>
          <AppIcon icon={isPlaying ? ICONS.pause : ICONS.play} size={26} color="#FFFFFF" />
        </Button>

        <Button variant="text" onPress={() => TrackPlayer.stop()}>
          <AppIcon icon={ICONS.stop} size={28} color="#1F2937" />
        </Button>

        <Button variant="text" onPress={() => TrackPlayer.next()}>
          <AppIcon icon={ICONS.next} size={28} color="#1F2937" />
        </Button>

        <Button
          variant="text"
          onPress={() => {
            const nextShuffle = !isShuffle;
            TrackPlayer.setShuffleMode(nextShuffle);
            onLog(`Shuffle: ${nextShuffle}`);
          }}
        >
          <AppIcon icon={ICONS.shuffle} size={22} color={isShuffle ? "#4F46E5" : "#6B7280"} />
        </Button>
        <Spacer />
      </Row>

      <Column spacing={4}>
        <Row alignment="center">
          <Text textStyle={{ fontSize: 12, color: "#6B7280" }}>Volume</Text>
          <Spacer />
          <Text
            textStyle={{ fontSize: 12, fontWeight: "bold" }}
          >{`${Math.round(volume * 100)}%`}</Text>
        </Row>
        <Slider value={volume} onValueChange={(val) => TrackPlayer.setVolume(val)} />
      </Column>

      <Column spacing={4}>
        <Row alignment="center">
          <Text textStyle={{ fontSize: 12, color: "#6B7280" }}>Playback Speed</Text>
          <Spacer />
          <Text textStyle={{ fontSize: 12, fontWeight: "bold" }}>{`${speed.toFixed(2)}x`}</Text>
        </Row>
        <Slider value={speed / 2} onValueChange={(val) => TrackPlayer.setPlaybackSpeed(val * 2)} />
      </Column>

      <Row spacing={8} alignment="center">
        <Button variant="outlined" label="Actual Queue" onPress={() => onOpenQueue("actual")} />
        <Spacer />
        <Button variant="outlined" label="Playback Queue" onPress={() => onOpenQueue("playback")} />
      </Row>

      {children}
    </Column>
  );
}
