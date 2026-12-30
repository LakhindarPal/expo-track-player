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
      const { toJSON } = await render(<AirPlayButton testID="airplay-btn" />);
      expect(toJSON()).not.toBeNull();
    });

    test("returns null on non-iOS platform", async () => {
      Object.defineProperty(Platform, "OS", { value: "android", configurable: true });
      const { toJSON } = await render(<AirPlayButton testID="airplay-btn" />);
      expect(toJSON()).toBeNull();
    });

    test("skips native view lookup when loaded on non-iOS platform", () => {
      jest.isolateModules(() => {
        const { Platform: IsolatedPlatform } = require("react-native");
        const { requireNativeView } = require("expo");
        (requireNativeView as jest.Mock).mockClear();
        Object.defineProperty(IsolatedPlatform, "OS", { value: "android", configurable: true });
        const mod =
          require("../components/AirPlayButton") as typeof import("../components/AirPlayButton");
        expect(requireNativeView).not.toHaveBeenCalled();
        expect(mod.AirPlayButton({ testID: "airplay-btn" })).toBeNull();
      });
    });
  });
});
