const common = {
  transform: {
    // Babel looks for its config in a project's `rootDir`, which `test/marko-6` has its own of.
    "\\.[cm]?[jt]s$": [
      "babel-jest",
      { configFile: require.resolve("./babel.config.json") },
    ],
    "\\.module\\.css$": ["jest-transform-css", { modules: true }],
    "\\.css$": "jest-transform-css",
  },
  globals: {
    marko: {
      taglibs: ["./test/fixtures/registered/marko.json"],
    },
  },
};

module.exports = {
  projects: [
    {
      ...common,
      preset: "./src/preset/node/jest-preset.ts",
      testEnvironment: "./test/environment.ts",
      testMatch: [
        "<rootDir>/test/server.test.ts",
        "<rootDir>/test/cache.test.ts",
        "<rootDir>/test/transform.test.ts",
      ],
    },
    {
      ...common,
      preset: "./src/preset/browser/jest-preset.ts",
      testMatch: ["<rootDir>/test/browser.test.ts"],
    },
    {
      transform: common.transform,
      rootDir: "./test/marko-6",
      preset: "../../src/preset/node/jest-preset.ts",
      testMatch: ["<rootDir>/server.test.ts"],
    },
    {
      transform: common.transform,
      rootDir: "./test/marko-6",
      preset: "../../src/preset/browser/jest-preset.ts",
      testMatch: ["<rootDir>/browser.test.ts"],
    },
  ],
};
