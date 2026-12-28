import { requireNativeModule } from "expo";

import type { NativeAudioModule } from "./types/events";

/**
 * @hidden
 */
export default requireNativeModule<NativeAudioModule>("ExpoTrackPlayer");
