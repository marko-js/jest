import { defaults } from "jest-config";
import assetReg from "../transform/assets";

export default {
  // allows for stuff like file watching of `.marko` files
  moduleFileExtensions: defaults.moduleFileExtensions.concat("marko"),
  transform: { "\\.js$": "babel-jest" },
  // Jest ignores node_module transforms by default.
  // Here we allow all `.marko` files, and the styles and assets they import,
  // except those that are scripts, such as `theme.css.js`.
  transformIgnorePatterns: [
    "node_modules/.*\\.[cm]?[jt]s$",
    `node_modules/(?!.*(?:\\.marko$|${assetReg.source}))`,
  ],
};
