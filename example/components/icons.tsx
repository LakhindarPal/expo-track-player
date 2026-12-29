import { Icon, RNHostView } from "@expo/ui";
import { MaterialIcons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { Platform, View } from "react-native";

export const ICONS = {
  play: {
    native: Icon.select({
      ios: "play.fill",
      android: import("@expo/material-symbols/play_arrow.xml"),
    }),
    web: "play-arrow" as const,
  },
  pause: {
    native: Icon.select({
      ios: "pause.fill",
      android: import("@expo/material-symbols/pause.xml"),
    }),
    web: "pause" as const,
  },
  next: {
    native: Icon.select({
      ios: "forward.fill",
      android: import("@expo/material-symbols/skip_next.xml"),
    }),
    web: "skip-next" as const,
  },
  prev: {
    native: Icon.select({
      ios: "backward.fill",
      android: import("@expo/material-symbols/skip_previous.xml"),
    }),
    web: "skip-previous" as const,
  },
  repeat: {
    native: Icon.select({
      ios: "repeat",
      android: import("@expo/material-symbols/repeat.xml"),
    }),
    web: "repeat" as const,
  },
  repeatOne: {
    native: Icon.select({
      ios: "repeat.1",
      android: import("@expo/material-symbols/repeat_one.xml"),
    }),
    web: "repeat-one" as const,
  },
  repeatAutoplay: {
    native: Icon.select({
      ios: "infinity",
      android: import("@expo/material-symbols/all_inclusive.xml"),
    }),
    web: "repeat-one" as const,
  },
  shuffle: {
    native: Icon.select({
      ios: "shuffle",
      android: import("@expo/material-symbols/shuffle.xml"),
    }),
    web: "shuffle" as const,
  },
  stop: {
    native: Icon.select({
      ios: "stop.fill",
      android: import("@expo/material-symbols/stop.xml"),
    }),
    web: "stop" as const,
  },
  trash: {
    native: Icon.select({
      ios: "trash.fill",
      android: import("@expo/material-symbols/delete.xml"),
    }),
    web: "delete" as const,
  },
  add: {
    native: Icon.select({
      ios: "plus",
      android: import("@expo/material-symbols/add.xml"),
    }),
    web: "add" as const,
  },
};

export const formatTime = (secs: number) => {
  if (isNaN(secs) || secs < 0) {
    return "0:00";
  }
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
};

export function AppIcon({
  icon,
  size,
  color,
}: {
  icon: (typeof ICONS)[keyof typeof ICONS];
  size: number;
  color?: string;
}) {
  if (Platform.OS === "web") {
    return <MaterialIcons name={icon.web} size={size} color={color || "#111827"} />;
  }
  return <Icon name={icon.native as never} size={size} color={color} />;
}

export function ArtworkThumb({
  url,
  size,
  radius = 8,
}: {
  url: string | number | undefined;
  size: number;
  radius?: number;
}) {
  const sourceKey = typeof url === "string" ? url : String(url ?? "empty");
  return (
    <RNHostView matchContents>
      <View
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          overflow: "hidden",
          backgroundColor: "#E5E7EB",
        }}
      >
        <Image
          key={sourceKey}
          recyclingKey={sourceKey}
          source={typeof url === "string" ? { uri: url } : url}
          style={{ width: "100%", height: "100%" }}
          contentFit="cover"
        />
      </View>
    </RNHostView>
  );
}
