import { type ConfigPlugin, withEntitlementsPlist, withInfoPlist } from "expo/config-plugins";

interface SceneConfiguration {
  UISceneClassName: string;
  UISceneConfigurationName: string;
  UISceneDelegateClassName: string;
}

interface SceneManifest {
  UIApplicationSupportsMultipleScenes?: boolean;
  UISceneConfigurations?: Record<string, SceneConfiguration[]>;
}

export const withCarPlay: ConfigPlugin = (config) => {
  config = withEntitlementsPlist(config, (config) => {
    config.modResults["com.apple.developer.carplay-audio"] = true;
    return config;
  });

  config = withInfoPlist(config, (config) => {
    if (!config.modResults.UIApplicationSceneManifest) {
      config.modResults.UIApplicationSceneManifest = {};
    }

    const sceneManifest = config.modResults.UIApplicationSceneManifest as SceneManifest;

    if (sceneManifest.UIApplicationSupportsMultipleScenes === undefined) {
      sceneManifest.UIApplicationSupportsMultipleScenes = false;
    }

    if (!sceneManifest.UISceneConfigurations) {
      sceneManifest.UISceneConfigurations = {};
    }

    sceneManifest.UISceneConfigurations["CPTemplateApplicationSceneSessionRoleApplication"] = [
      {
        UISceneClassName: "CPTemplateApplicationScene",
        UISceneConfigurationName: "CarPlay Configuration",
        // Matches @objc(CarPlaySceneDelegate) in ios/Delegates/CarPlaySceneDelegate.swift
        UISceneDelegateClassName: "CarPlaySceneDelegate",
      },
    ];

    return config;
  });

  return config;
};
