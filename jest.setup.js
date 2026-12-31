const { cleanup } = require("@testing-library/react-native");

afterEach(() => {
  cleanup();
});

if (!globalThis.expo) {
  globalThis.expo = {};
}
if (!globalThis.expo.modules) {
  globalThis.expo.modules = {};
}
globalThis.expo.modules.ExpoModulesCoreJSLogger = {
  addListener: jest.fn(),
  get: () => ({ warn: () => {}, error: () => {}, info: () => {}, log: () => {} }),
};

jest.mock("expo-asset", () => ({
  Asset: {
    fromModule: jest.fn((id) => ({ uri: `uri-${id}`, localUri: `local-${id}` })),
    fromURI: jest.fn((uri) => ({ uri, localUri: uri })),
  },
}));

jest.mock("expo", () => {
  const React = require("react");
  return {
    EventEmitter: jest.requireActual("expo-modules-core").EventEmitter,
    requireNativeView: jest.fn((moduleName, viewName) => {
      const name = viewName ?? moduleName;
      return function MockNativeView(props) {
        return React.createElement(name, props);
      };
    }),
  };
});

jest.mock("expo-modules-core", () => jest.requireActual("expo-modules-core"));
