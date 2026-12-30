import { requireNativeViewManager } from "expo-modules-core";
import React, { type ComponentType } from "react";
import { Platform, ViewProps } from "react-native";

const NativeAirPlayButton: ComponentType<ViewProps> | null =
  Platform.OS === "ios" ? requireNativeViewManager("ExpoTrackPlayer", "ExpoAirPlayButton") : null;

export function AirPlayButton(props: ViewProps): React.JSX.Element | null {
  if (Platform.OS !== "ios" || !NativeAirPlayButton) {
    return null;
  }
  return <NativeAirPlayButton {...props} />;
}
