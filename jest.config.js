module.exports = {
  preset: "jest-expo",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.js"],
  testPathIgnorePatterns: ["/node_modules/", "/example/", "/scripts/"],
  watchPathIgnorePatterns: [
    "/node_modules/",
    "/example/",
    "/build/",
    "/coverage/",
    "/android/",
    "/ios/",
  ],
};
