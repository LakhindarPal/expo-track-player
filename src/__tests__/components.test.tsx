import { render } from "@testing-library/react-native";
import { Platform } from "react-native";

import { AirPlayButton } from "../components";

describe("UI Components Unit Tests (RNTL v14)", () => {
  const originalPlatform = Platform.OS;

  afterEach(() => {
    Object.defineProperty(Platform, "OS", { value: originalPlatform, configurable: true });
  });

  describe("AirPlayButton", () => {
    test("renders native AirPlayButton on iOS platform", async () => {
      Object.defineProperty(Platform, "OS", { value: "ios", configurable: true });
      const { requireNativeView } = require("expo");
      expect(requireNativeView).toHaveBeenCalledWith("ExpoTrackPlayer", "ExpoAirPlayButton");
      const { toJSON } = await render(<AirPlayButton testID="airplay-btn" />);
      const tree = toJSON() as { type: string; props: Record<string, unknown> } | null;
      expect(tree?.type).toBe("ExpoAirPlayButton");
      expect(tree?.props.testID).toBe("airplay-btn");
    });

    test.each(["android", "web"] as const)("returns null on %s platform", async (os) => {
      Object.defineProperty(Platform, "OS", { value: os, configurable: true });
      const { toJSON } = await render(<AirPlayButton testID="airplay-btn" />);
      expect(toJSON()).toBeNull();
    });

    test.each(["android", "web"] as const)(
      "skips native view lookup when loaded on %s platform",
      (os) => {
        jest.isolateModules(() => {
          const { Platform: IsolatedPlatform } = require("react-native");
          const { requireNativeView } = require("expo");
          (requireNativeView as jest.Mock).mockClear();
          Object.defineProperty(IsolatedPlatform, "OS", { value: os, configurable: true });
          const mod =
            require("../components/AirPlayButton") as typeof import("../components/AirPlayButton");
          expect(requireNativeView).not.toHaveBeenCalled();
          expect(mod.AirPlayButton({ testID: "airplay-btn" })).toBeNull();
        });
      },
    );
  });
});
