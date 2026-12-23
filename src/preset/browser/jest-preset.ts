import common from "../common";

export = {
  ...common,
  testEnvironment: "jsdom",
  setupFiles: [require.resolve("./message-channel")],
  // preprocesses Marko files.
  transform: {
    "\\.marko$": require.resolve("../../transform/browser"),
    ...common.transform,
  },
};
