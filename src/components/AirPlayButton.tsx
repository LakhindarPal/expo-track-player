import { requireNativeView } from "expo";
import React, { type ComponentType } from "react";
import { Platform, type ViewProps } from "react-native";

const NativeAirPlayButton: ComponentType<ViewProps> | null =
  Platform.OS === "ios" ? requireNativeView("ExpoTrackPlayer", "ExpoAirPlayButton") : null;

/** Native iOS AirPlay route picker button (`AVRoutePickerView`). Renders `null` on Android and Web. */
export function AirPlayButton(props: ViewProps): React.JSX.Element | null {
  if (Platform.OS !== "ios" || !NativeAirPlayButton) {
    return null;
  }
  return <NativeAirPlayButton {...props} />;
}
