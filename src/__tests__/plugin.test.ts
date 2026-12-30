import * as fs from "fs";

import { withAndroidAuto } from "../../plugin/src/withAndroidAuto";
import { withCarPlay } from "../../plugin/src/withCarPlay";
import withTrackPlayer from "../../plugin/src/withTrackPlayer";

type MockConfig = Record<string, unknown>;
type DangerousModCallback = (c: {
  modRequest: { platformProjectRoot: string };
}) => Promise<unknown> | unknown;

let mockCapturedDangerousMods: DangerousModCallback[] = [];

jest.mock("fs", () => ({
  existsSync: jest.fn(() => false),
  mkdirSync: jest.fn(),
  writeFileSync: jest.fn(),
}));

jest.mock("expo/config-plugins", () => {
  const apply = (config: MockConfig, key: string, value: unknown) => {
    config[key] = value;
    return config;
  };
  return {
    createRunOncePlugin: <T>(plugin: T) => plugin,
    withInfoPlist: (
      config: MockConfig,
      cb: (c: { modResults: { UIBackgroundModes?: unknown } }) => unknown,
    ) => {
      const modResults = (config.iosPlist ?? { UIBackgroundModes: [] }) as {
        UIBackgroundModes?: unknown;
      };
      cb({ modResults });
      return apply(config, "iosPlist", modResults);
    },
    withEntitlementsPlist: (
      config: MockConfig,
      cb: (c: { modResults: Record<string, unknown> }) => unknown,
    ) => {
      const modResults = (config.entitlements ?? {}) as Record<string, unknown>;
      cb({ modResults });
      return apply(config, "entitlements", modResults);
    },
    withDangerousMod: (config: MockConfig, mod: [string, DangerousModCallback]) => {
      mockCapturedDangerousMods.push(mod[1]);
      return config;
    },
    withAndroidManifest: (
      config: MockConfig,
      cb: (c: { modResults: Record<string, unknown> }) => unknown,
    ) => {
      const modResults = (config.manifest ?? { manifest: { application: [{}] } }) as Record<
        string,
        unknown
      >;
      cb({ modResults });
      return apply(config, "manifest", modResults);
    },
    AndroidConfig: {
      Permissions: {
        withPermissions: (config: MockConfig, perms: string[]) => {
          const existing = (config.permissions ?? []) as string[];
          return apply(config, "permissions", Array.from(new Set([...existing, ...perms])));
        },
      },
      Manifest: {
        getMainApplicationOrThrow: (modResults: {
          manifest: { application: Record<string, unknown>[] };
        }) => modResults.manifest.application[0],
        addMetaDataItemToMainApplication: (
          app: { "meta-data"?: unknown[] },
          name: string,
          value: string,
        ) => {
          app["meta-data"] = app["meta-data"] ?? [];
          app["meta-data"].push({ $: { "android:name": name, "android:value": value } });
        },
      },
    },
  };
});

describe("withTrackPlayer Config Plugin", () => {
  beforeEach(() => {
    mockCapturedDangerousMods = [];
    jest.clearAllMocks();
  });

  test("default config enables background playback, WAKE_LOCK, Android Auto, CarPlay, and NO Cast", () => {
    const result = withTrackPlayer({ name: "TestApp", slug: "test" } as never) as MockConfig;
    const permissions = result.permissions as string[];
    const plist = result.iosPlist as { UIBackgroundModes: string[] };
    const manifest = result.manifest as {
      manifest: {
        application: {
          service?: {
            $: Record<string, string>;
            "intent-filter"?: { action: { $: Record<string, string> }[] }[];
          }[];
        }[];
      };
    };
    const service = manifest.manifest.application[0].service?.[0];

    expect(plist.UIBackgroundModes).toContain("audio");
    expect(permissions).toContain("android.permission.MODIFY_AUDIO_SETTINGS");
    expect(permissions).toContain("android.permission.FOREGROUND_SERVICE");
    expect(permissions).toContain("android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK");
    expect(permissions).toContain("android.permission.WAKE_LOCK");

    expect(service?.$["android:exported"]).toBe("true");
    expect(service?.$["android:foregroundServiceType"]).toBe("mediaPlayback");
    const actions = service?.["intent-filter"]?.[0].action.map((a) => a.$["android:name"]) ?? [];
    expect(actions).toContain("androidx.media3.session.MediaLibraryService");
    expect(actions).toContain("android.media.browse.MediaBrowserService");
    expect(JSON.stringify(result)).not.toMatch(/CastOptionsProvider|cast/i);
  });

  test("enableBackgroundPlayback: false omits service, foreground perms, and UIBackgroundModes", () => {
    const result = withTrackPlayer({ name: "TestApp", slug: "test" } as never, {
      enableBackgroundPlayback: false,
      enableAndroidAuto: false,
      enableCarPlay: false,
    }) as MockConfig;

    const permissions = result.permissions as string[];
    expect(permissions).toEqual(["android.permission.MODIFY_AUDIO_SETTINGS"]);
    expect(result.iosPlist).toBeUndefined();
    const app = (result.manifest as { manifest: { application: { service?: unknown[] }[] } })
      .manifest.application[0];
    expect(app.service).toBeUndefined();
  });

  test("enableAndroidAuto: false sets android:exported=false and omits MediaBrowserService", () => {
    const result = withTrackPlayer({ name: "TestApp", slug: "test" } as never, {
      enableAndroidAuto: false,
      enableCarPlay: false,
    }) as MockConfig;

    const app = (
      result.manifest as {
        manifest: {
          application: {
            service?: {
              $: Record<string, string>;
              "intent-filter"?: { action: { $: Record<string, string> }[] }[];
            }[];
          }[];
        };
      }
    ).manifest.application[0];
    const service = app.service?.[0];
    expect(service?.$["android:exported"]).toBe("false");
    const actions = service?.["intent-filter"]?.[0].action.map((a) => a.$["android:name"]) ?? [];
    expect(actions).not.toContain("android.media.browse.MediaBrowserService");
  });

  test("is idempotent when applied twice", () => {
    const once = withTrackPlayer({ name: "TestApp", slug: "test" } as never);
    const twice = withTrackPlayer(once) as MockConfig;
    const plist = twice.iosPlist as { UIBackgroundModes: string[] };
    const app = (twice.manifest as { manifest: { application: { service?: unknown[] }[] } })
      .manifest.application[0];

    expect(plist.UIBackgroundModes.filter((m) => m === "audio")).toHaveLength(1);
    expect(app.service).toHaveLength(1);
  });

  test("withAndroidAuto writes automotive_app_desc.xml when missing and skips when present", async () => {
    const existsMock = fs.existsSync as jest.Mock;
    const mkdirMock = fs.mkdirSync as jest.Mock;
    const writeMock = fs.writeFileSync as jest.Mock;

    existsMock.mockReturnValue(false);
    withAndroidAuto({ name: "TestApp", slug: "test" } as never);
    expect(mockCapturedDangerousMods).toHaveLength(1);
    await mockCapturedDangerousMods[0]({ modRequest: { platformProjectRoot: "/tmp/android" } });
    expect(mkdirMock).toHaveBeenCalledWith("/tmp/android/app/src/main/res/xml", {
      recursive: true,
    });
    expect(writeMock).toHaveBeenCalledWith(
      "/tmp/android/app/src/main/res/xml/automotive_app_desc.xml",
      expect.stringContaining('<uses name="media"/>'),
    );

    jest.clearAllMocks();
    existsMock.mockReturnValue(true);
    await mockCapturedDangerousMods[0]({ modRequest: { platformProjectRoot: "/tmp/android" } });
    expect(mkdirMock).not.toHaveBeenCalled();
    expect(writeMock).not.toHaveBeenCalled();
  });

  test("removes existing TrackPlayerService when background playback is disabled and initializes non-array UIBackgroundModes", () => {
    const withService = withTrackPlayer({
      name: "TestApp",
      slug: "test",
      iosPlist: { UIBackgroundModes: "invalid" },
    } as never) as MockConfig;

    expect((withService.iosPlist as { UIBackgroundModes: string[] }).UIBackgroundModes).toEqual([
      "audio",
    ]);

    const disabled = withTrackPlayer(withService as never, {
      enableBackgroundPlayback: false,
      enableAndroidAuto: false,
      enableCarPlay: false,
    }) as MockConfig;
    const app = (disabled.manifest as { manifest: { application: { service?: unknown[] }[] } })
      .manifest.application[0];
    expect(app.service).toEqual([]);
  });

  test("skips Android Auto with warning when enableBackgroundPlayback is false and removes stale metadata", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const result = withTrackPlayer({ name: "TestApp", slug: "test" } as never, {
        enableBackgroundPlayback: false,
        enableAndroidAuto: true,
        enableCarPlay: false,
      }) as MockConfig;

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("enableAndroidAuto requires enableBackgroundPlayback: true"),
      );
      expect(mockCapturedDangerousMods).toHaveLength(0);
      const app = (
        result.manifest as {
          manifest: {
            application: { service?: unknown[]; "meta-data"?: { $: Record<string, string> }[] }[];
          };
        }
      ).manifest.application[0];
      expect(app.service).toBeUndefined();
      expect(app["meta-data"]).toBeUndefined();

      // Re-running with enableBackgroundPlayback: false removes previously injected Android Auto meta-data
      const withAuto = withTrackPlayer({ name: "TestApp", slug: "test" } as never);
      const disabled = withTrackPlayer(withAuto as never, {
        enableBackgroundPlayback: false,
        enableAndroidAuto: true,
        enableCarPlay: false,
      }) as MockConfig;
      const disabledApp = (
        disabled.manifest as {
          manifest: {
            application: { service?: unknown[]; "meta-data"?: { $: Record<string, string> }[] }[];
          };
        }
      ).manifest.application[0];
      expect(disabledApp["meta-data"]).toEqual([]);
      expect(disabledApp.service).toEqual([]);
    } finally {
      warnSpy.mockRestore();
    }
  });

  test("updates existing TrackPlayerService exported flag and intent-filter when enableAndroidAuto changes", () => {
    const withAuto = withTrackPlayer({ name: "TestApp", slug: "test" } as never);
    const withoutAuto = withTrackPlayer(withAuto as never, {
      enableBackgroundPlayback: true,
      enableAndroidAuto: false,
      enableCarPlay: false,
    }) as MockConfig;

    const app = (
      withoutAuto.manifest as {
        manifest: {
          application: {
            service?: {
              $: Record<string, string>;
              "intent-filter"?: { action: { $: Record<string, string> }[] }[];
            }[];
            "meta-data"?: { $: Record<string, string> }[];
          }[];
        };
      }
    ).manifest.application[0];
    const service = app.service?.[0];
    expect(service?.$["android:exported"]).toBe("false");
    const actions = service?.["intent-filter"]?.[0].action.map((a) => a.$["android:name"]) ?? [];
    expect(actions).not.toContain("android.media.browse.MediaBrowserService");
    expect(app["meta-data"]).toEqual([]);
  });

  test("withCarPlay is idempotent and preserves existing UIWindowSceneSessionRoleApplication", () => {
    const existingWindowScene = [
      {
        UISceneClassName: "UIWindowScene",
        UISceneConfigurationName: "Default Configuration",
        UISceneDelegateClassName: "AppSceneDelegate",
      },
    ];
    const initial = {
      name: "TestApp",
      slug: "test",
      iosPlist: {
        UIApplicationSceneManifest: {
          UISceneConfigurations: {
            UIWindowSceneSessionRoleApplication: existingWindowScene,
          },
        },
      },
    };

    const once = withCarPlay(initial as never) as MockConfig;
    const twice = withCarPlay(once as never) as MockConfig;
    const entitlements = twice.entitlements as Record<string, unknown>;
    const manifest = (
      twice.iosPlist as {
        UIApplicationSceneManifest: {
          UISceneConfigurations: Record<string, unknown[]>;
        };
      }
    ).UIApplicationSceneManifest;

    expect(entitlements["com.apple.developer.carplay-audio"]).toBe(true);
    expect(manifest.UISceneConfigurations.UIWindowSceneSessionRoleApplication).toEqual(
      existingWindowScene,
    );
    expect(
      manifest.UISceneConfigurations.CPTemplateApplicationSceneSessionRoleApplication,
    ).toHaveLength(1);
  });
});
