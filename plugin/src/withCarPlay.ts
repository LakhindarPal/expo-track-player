import { ConfigPlugin, withEntitlementsPlist, withInfoPlist } from "expo/config-plugins";

interface SceneConfiguration {
  UISceneClassName: string;
  UISceneConfigurationName: string;
  UISceneDelegateClassName: string;
}

interface SceneManifest {
  UISceneConfigurations?: Record<string, SceneConfiguration[]>;
}

export const withCarPlay: ConfigPlugin = (config) => {
  // 1. Add the CarPlay entitlement
  config = withEntitlementsPlist(config, (config) => {
    config.modResults["com.apple.developer.carplay-audio"] = true;
    return config;
  });

  // 2. Inject UIApplicationSceneManifest for CPTemplateApplicationSceneSessionRoleApplication
  config = withInfoPlist(config, (config) => {
    if (!config.modResults.UIApplicationSceneManifest) {
      config.modResults.UIApplicationSceneManifest = {};
    }

    const sceneManifest = config.modResults.UIApplicationSceneManifest as SceneManifest;

    if (!sceneManifest.UISceneConfigurations) {
      sceneManifest.UISceneConfigurations = {};
    }

    // Intentionally omitting UIWindowSceneSessionRoleApplication to allow standard
    // AppDelegate fallback for the main iPhone application.
    sceneManifest.UISceneConfigurations["CPTemplateApplicationSceneSessionRoleApplication"] = [
      {
        UISceneClassName: "CPTemplateApplicationScene",
        UISceneConfigurationName: "CarPlay Configuration",
        UISceneDelegateClassName: "$(PRODUCT_MODULE_NAME).CarPlaySceneDelegate",
      },
    ];

    return config;
  });

  return config;
};
