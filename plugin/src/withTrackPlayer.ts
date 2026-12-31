import {
  AndroidConfig,
  type ConfigPlugin,
  createRunOncePlugin,
  withAndroidManifest,
  withInfoPlist,
} from "expo/config-plugins";

import { withAndroidAuto } from "./withAndroidAuto";
import { withCarPlay } from "./withCarPlay";

const pkg = require("../../package.json");

const PLAYBACK_SERVICE_NAME = "expo.modules.trackplayer.service.TrackPlayerService";
const ANDROID_AUTO_META_NAME = "com.google.android.gms.car.application";

export type Props = {
  /**
   * Whether to enable background audio playback.
   * @default true
   */
  enableBackgroundPlayback?: boolean;
  /**
   * Whether to enable Android Auto support.
   * Opt-in to avoid Play Store Android Auto review requirements when not implemented.
   * @default false
   */
  enableAndroidAuto?: boolean;
  /**
   * Whether to enable CarPlay support.
   * Requires Apple's `com.apple.developer.carplay-audio` entitlement approval.
   * @default false
   */
  enableCarPlay?: boolean;
};

const withTrackPlayer: ConfigPlugin<Props | void> = (
  config,
  { enableBackgroundPlayback = true, enableAndroidAuto = false, enableCarPlay = false } = {},
) => {
  if (enableAndroidAuto && !enableBackgroundPlayback) {
    console.warn(
      "[expo-track-player] enableAndroidAuto requires enableBackgroundPlayback: true. Skipping Android Auto configuration.",
    );
  }
  const androidAutoEnabled = enableAndroidAuto && enableBackgroundPlayback;

  if (enableCarPlay) {
    config = withCarPlay(config);
  }

  if (androidAutoEnabled) {
    config = withAndroidAuto(config);
  }

  if (enableBackgroundPlayback) {
    config = withInfoPlist(config, (config) => {
      if (!Array.isArray(config.modResults.UIBackgroundModes)) {
        config.modResults.UIBackgroundModes = [];
      }
      if (!config.modResults.UIBackgroundModes.includes("audio")) {
        config.modResults.UIBackgroundModes.push("audio");
      }
      return config;
    });
  }

  const androidPermissions = ["android.permission.MODIFY_AUDIO_SETTINGS"];

  if (enableBackgroundPlayback) {
    androidPermissions.push("android.permission.FOREGROUND_SERVICE");
    androidPermissions.push("android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK");
    androidPermissions.push("android.permission.WAKE_LOCK");
  }

  config = AndroidConfig.Permissions.withPermissions(config, androidPermissions);

  config = withAndroidManifest(config, (config) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);

    type ManifestService = NonNullable<
      NonNullable<AndroidConfig.Manifest.AndroidManifest["manifest"]["application"]>[0]["service"]
    >[0];
    const toggleService = (
      serviceName: string,
      isEnabled: boolean,
      serviceDefinition: ManifestService,
    ) => {
      const existingService = application.service?.find(
        (service) => service.$?.["android:name"] === serviceName,
      );

      if (isEnabled) {
        if (!existingService) {
          if (!application.service) {
            application.service = [];
          }
          application.service.push(serviceDefinition);
        } else {
          existingService.$ = serviceDefinition.$;
          existingService["intent-filter"] = serviceDefinition["intent-filter"];
        }
      } else {
        if (application.service && existingService) {
          application.service = application.service.filter(
            (service) => service.$?.["android:name"] !== serviceName,
          );
        }
      }
    };

    toggleService(PLAYBACK_SERVICE_NAME, enableBackgroundPlayback, {
      $: {
        "android:name": PLAYBACK_SERVICE_NAME,
        "android:exported": androidAutoEnabled ? "true" : "false",
        "android:foregroundServiceType": "mediaPlayback",
      },
      "intent-filter": [
        {
          action: [
            { $: { "android:name": "androidx.media3.session.MediaSessionService" } },
            { $: { "android:name": "androidx.media3.session.MediaLibraryService" } },
            ...(androidAutoEnabled
              ? [{ $: { "android:name": "android.media.browse.MediaBrowserService" } }]
              : []),
          ],
        },
      ],
    });

    if (!androidAutoEnabled && application["meta-data"]) {
      application["meta-data"] = application["meta-data"].filter(
        (meta) => meta.$?.["android:name"] !== ANDROID_AUTO_META_NAME,
      );
    }

    return config;
  });

  return config;
};

export default createRunOncePlugin(withTrackPlayer, pkg.name, pkg.version);
