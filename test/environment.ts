import { createRequire } from "module";
import { TestEnvironment } from "jest-environment-node";

/** Gives tests a `require` that loads as Jest loads a transform: outside the test VM and its mocks. */
export default class extends TestEnvironment {
  async setup() {
    await super.setup();
    this.global.requireOutside = createRequire(__filename);
  }
}
