import * as fs from "fs";

import { withAndroidAuto } from "../../plugin/src/withAndroidAuto";
import { withCarPlay } from "../../plugin/src/withCarPlay";
import withTrackPlayer from "../../plugin/src/withTrackPlayer";

type MockConfig = Record<string, unknown>;
type DangerousModCallback = (c: {
  modRequest: { platformProjectRoot: string };
}) => Promise<unknown> | unknown;

let mockCapturedDangerousMods: { platform: string; cb: DangerousModCallback }[] = [];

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
      mockCapturedDangerousMods.push({ platform: mod[0], cb: mod[1] });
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
          manifest?: { application?: Record<string, unknown>[] };
        }) => {
          const app = modResults.manifest?.application?.[0];
          if (!app) {
            throw new Error("Missing Android <application> element");
          }
          return app;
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

  test("default config enables background playback and WAKE_LOCK, disables Android Auto and CarPlay, and has NO Cast", () => {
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

    expect(service?.$["android:exported"]).toBe("false");
    expect(service?.$["android:foregroundServiceType"]).toBe("mediaPlayback");
    const actions = service?.["intent-filter"]?.[0].action.map((a) => a.$["android:name"]) ?? [];
    expect(actions).toContain("androidx.media3.session.MediaLibraryService");
    expect(actions).toContain("androidx.media3.session.MediaSessionService");
    expect(actions).not.toContain("android.media.browse.MediaBrowserService");
    expect(result.entitlements).toBeUndefined();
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

  test("withAndroidAuto adds meta-data idempotently and writes automotive_app_desc.xml when missing", async () => {
    const existsMock = fs.existsSync as jest.Mock;
    const mkdirMock = fs.mkdirSync as jest.Mock;
    const writeMock = fs.writeFileSync as jest.Mock;

    existsMock.mockReturnValue(false);
    const once = withAndroidAuto({ name: "TestApp", slug: "test" } as never) as MockConfig;
    const twice = withAndroidAuto(once as never) as MockConfig;
    const metaData = (
      twice.manifest as {
        manifest: { application: { "meta-data"?: { $: Record<string, string> }[] }[] };
      }
    ).manifest.application[0]["meta-data"];
    expect(metaData).toEqual([
      {
        $: {
          "android:name": "com.google.android.gms.car.application",
          "android:resource": "@xml/automotive_app_desc",
        },
      },
    ]);

    expect(mockCapturedDangerousMods).toHaveLength(2);
    expect(mockCapturedDangerousMods[0].platform).toBe("android");
    await mockCapturedDangerousMods[0].cb({ modRequest: { platformProjectRoot: "/tmp/android" } });
    expect(mkdirMock).toHaveBeenCalledWith("/tmp/android/app/src/main/res/xml", {
      recursive: true,
    });
    expect(writeMock).toHaveBeenCalledWith(
      "/tmp/android/app/src/main/res/xml/automotive_app_desc.xml",
      '<?xml version="1.0" encoding="utf-8"?>\n<automotiveApp>\n    <uses name="media"/>\n</automotiveApp>',
    );

    // resDir exists but XML file is missing -> does not mkdir, still writes XML
    jest.clearAllMocks();
    existsMock.mockImplementation((p: string) => p.endsWith("/res/xml"));
    await mockCapturedDangerousMods[0].cb({ modRequest: { platformProjectRoot: "/tmp/android" } });
    expect(mkdirMock).not.toHaveBeenCalled();
    expect(writeMock).toHaveBeenCalledTimes(1);

    // XML file already exists -> skips both mkdir and write
    jest.clearAllMocks();
    existsMock.mockReturnValue(true);
    await mockCapturedDangerousMods[0].cb({ modRequest: { platformProjectRoot: "/tmp/android" } });
    expect(mkdirMock).not.toHaveBeenCalled();
    expect(writeMock).not.toHaveBeenCalled();
  });

  test("removes existing TrackPlayerService while preserving unrelated services and meta-data", () => {
    const unrelatedService = { $: { "android:name": ".OtherService" } };
    const unrelatedMeta = { $: { "android:name": "com.example.OTHER", "android:value": "1" } };
    const withService = withTrackPlayer({
      name: "TestApp",
      slug: "test",
      iosPlist: { UIBackgroundModes: "invalid" },
      manifest: {
        manifest: {
          application: [{ service: [unrelatedService], "meta-data": [unrelatedMeta] }],
        },
      },
    } as never) as MockConfig;

    expect((withService.iosPlist as { UIBackgroundModes: string[] }).UIBackgroundModes).toEqual([
      "audio",
    ]);

    const disabled = withTrackPlayer(withService as never, {
      enableBackgroundPlayback: false,
      enableAndroidAuto: false,
      enableCarPlay: false,
    }) as MockConfig;
    const app = (
      disabled.manifest as {
        manifest: { application: { service?: unknown[]; "meta-data"?: unknown[] }[] };
      }
    ).manifest.application[0];
    expect(app.service).toEqual([unrelatedService]);
    expect(app["meta-data"]).toEqual([unrelatedMeta]);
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
      const withAuto = withTrackPlayer({ name: "TestApp", slug: "test" } as never, {
        enableAndroidAuto: true,
      });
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

  test("updates existing TrackPlayerService exported flag and intent-filter across false->true->false toggles", () => {
    const withoutAutoInitial = withTrackPlayer({ name: "TestApp", slug: "test" } as never, {
      enableAndroidAuto: false,
    });
    const withAuto = withTrackPlayer(withoutAutoInitial as never, {
      enableAndroidAuto: true,
    });
    const enabledApp = (
      withAuto.manifest as {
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
    expect(enabledApp.service?.[0]?.$["android:exported"]).toBe("true");
    const enabledActions =
      enabledApp.service?.[0]?.["intent-filter"]?.[0].action.map((a) => a.$["android:name"]) ?? [];
    expect(enabledActions).toContain("android.media.browse.MediaBrowserService");
    expect(enabledActions).toContain("androidx.media3.session.MediaLibraryService");
    expect(enabledActions).toContain("androidx.media3.session.MediaSessionService");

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
    expect(actions).toContain("androidx.media3.session.MediaLibraryService");
    expect(actions).toContain("androidx.media3.session.MediaSessionService");
    expect(app["meta-data"]).toEqual([]);
  });

  test("withCarPlay is idempotent and preserves existing scene manifest settings", () => {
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
          UIApplicationSupportsMultipleScenes: true,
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
          UIApplicationSupportsMultipleScenes: boolean;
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
    expect(
      manifest.UISceneConfigurations.CPTemplateApplicationSceneSessionRoleApplication[0],
    ).toMatchObject({
      UISceneClassName: "CPTemplateApplicationScene",
      UISceneConfigurationName: "CarPlay Configuration",
      UISceneDelegateClassName: "CarPlaySceneDelegate",
    });
    expect(manifest.UIApplicationSupportsMultipleScenes).toBe(true);
  });

  test("withCarPlay initializes missing UIApplicationSceneManifest and UISceneConfigurations", () => {
    const result = withCarPlay({ name: "TestApp", slug: "test" } as never) as MockConfig;
    const manifest = (
      result.iosPlist as {
        UIApplicationSceneManifest: {
          UIApplicationSupportsMultipleScenes: boolean;
          UISceneConfigurations: Record<string, { UISceneDelegateClassName: string }[]>;
        };
      }
    ).UIApplicationSceneManifest;

    expect(manifest.UIApplicationSupportsMultipleScenes).toBe(false);
    expect(
      manifest.UISceneConfigurations.CPTemplateApplicationSceneSessionRoleApplication[0]
        .UISceneDelegateClassName,
    ).toBe("CarPlaySceneDelegate");
  });

  test("withTrackPlayer enables CarPlay only when enableCarPlay: true", () => {
    const result = withTrackPlayer({ name: "TestApp", slug: "test" } as never, {
      enableCarPlay: true,
    }) as MockConfig;
    const entitlements = result.entitlements as Record<string, unknown>;
    expect(entitlements["com.apple.developer.carplay-audio"]).toBe(true);
  });
});
