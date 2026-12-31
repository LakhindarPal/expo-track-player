import { MaterialIcons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { View } from "react-native";

import { useTheme } from "./theme";

export const ICONS = {
  play: "play-arrow",
  pause: "pause",
  next: "skip-next",
  prev: "skip-previous",
  repeat: "repeat",
  repeatOne: "repeat-one",
  repeatAutoplay: "all-inclusive",
  shuffle: "shuffle",
  stop: "stop",
  trash: "delete",
  add: "add",
} as const;

export type IconName = (typeof ICONS)[keyof typeof ICONS];

export const formatTime = (secs: number) => {
  if (isNaN(secs) || secs < 0) {
    return "0:00";
  }
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
};

export function VectorIcon({
  icon,
  size,
  color = "#0F172A",
}: {
  icon: IconName;
  size: number;
  color?: string;
}) {
  return <MaterialIcons name={icon} size={size} color={color} />;
}

export function ArtworkImage({
  url,
  size,
  radius = 12,
}: {
  url: string | number | undefined;
  size: number;
  radius?: number;
}) {
  const { colors } = useTheme();
  const sourceKey = typeof url === "string" ? url : String(url ?? "empty");
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        overflow: "hidden",
        backgroundColor: colors.accentSoft,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {url ? (
        <Image
          key={sourceKey}
          recyclingKey={sourceKey}
          source={typeof url === "string" ? { uri: url } : url}
          style={{ width: "100%", height: "100%" }}
          contentFit="cover"
        />
      ) : (
        <MaterialIcons name="music-note" size={Math.round(size * 0.42)} color={colors.accent} />
      )}
    </View>
  );
}
