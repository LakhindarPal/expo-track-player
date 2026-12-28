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
    fromModule: jest.fn((uri) => ({ uri, localUri: `local-${uri}` })),
    fromURI: jest.fn((uri) => ({ uri, localUri: uri })),
  },
}));

jest.mock("expo-modules-core", () => {
  const actual = jest.requireActual("expo-modules-core");
  return {
    ...actual,
    requireNativeViewManager: jest.fn((viewName) => viewName),
  };
});
