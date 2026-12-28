import {
  AndroidConfig,
  ConfigPlugin,
  withAndroidManifest,
  withDangerousMod,
} from "expo/config-plugins";
import * as fs from "fs";
import * as path from "path";

export const withAndroidAuto: ConfigPlugin = (config) => {
  // Add the application metadata for Android Auto
  config = withAndroidManifest(config, (config) => {
    const mainApplication = config.modResults.manifest.application?.[0];
    if (mainApplication) {
      if (!mainApplication["meta-data"]) {
        mainApplication["meta-data"] = [];
      }

      const hasAutoMeta = mainApplication["meta-data"].some(
        (
          meta: NonNullable<
            NonNullable<
              AndroidConfig.Manifest.AndroidManifest["manifest"]["application"]
            >[0]["meta-data"]
          >[0],
        ) => meta.$["android:name"] === "com.google.android.gms.car.application",
      );

      if (!hasAutoMeta) {
        mainApplication["meta-data"].push({
          $: {
            "android:name": "com.google.android.gms.car.application",
            "android:resource": "@xml/automotive_app_desc",
          },
        });
      }
    }
    return config;
  });

  // Write the XML file
  config = withDangerousMod(config, [
    "android",
    async (config) => {
      const resDir = path.join(
        config.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "res",
        "xml",
      );
      if (!fs.existsSync(resDir)) {
        fs.mkdirSync(resDir, { recursive: true });
      }

      const xmlPath = path.join(resDir, "automotive_app_desc.xml");
      if (!fs.existsSync(xmlPath)) {
        fs.writeFileSync(
          xmlPath,
          `<?xml version="1.0" encoding="utf-8"?>\n<automotiveApp>\n    <uses name="media"/>\n</automotiveApp>`,
        );
      }

      return config;
    },
  ]);

  return config;
};
