import fs from "fs";
import path from "path";
import type {
  SyncTransformer,
  TransformedSource,
  TransformOptions,
} from "@jest/transform";

/** Loads a module as Jest loads a transform: outside the test VM and its mocks. */
export const load = (
  globalThis as unknown as { requireOutside: NodeJS.Require }
).requireOutside;
const src = path.resolve(__dirname, "../src/transform");

/** The environment of Jest itself. A test has a copy. */
export const { env } = load("process") as NodeJS.Process;

export interface RunOptions {
  esm?: boolean;
  browser?: boolean;
  instrument?: boolean;
  /** Jest's copy of each source, for one test file. A new one unless given. */
  cacheFS?: Map<string, string>;
  config?: Partial<TransformOptions["config"]>;
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true });
});

/** A project on disk, removed after its test, with what Jest would keep in its cache for it. */
export function createProject(files: Record<string, string>) {
  // Within this package, so that Marko resolves.
  const dir = fs.mkdtempSync(path.join(__dirname, "project-"));
  dirs.push(dir);
  const root = path.join(dir, "app");
  const cache = path.join(dir, "cache");
  const cached = new Map<string, TransformedSource>();
  let transforms: Record<string, SyncTransformer> = {};
  const project = {
    root,
    write(file: string, source: string) {
      file = path.join(root, file);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, source);
    },
    remove(file: string) {
      fs.rmSync(path.join(root, file), { recursive: true });
    },
    clearCache() {
      fs.rmSync(cache, { recursive: true });
      cached.clear();
    },
    /** Forgets all that is in memory, as a new process has none of it. */
    restart() {
      for (const file of Object.keys(load.cache)) {
        if (file.startsWith(src) || file.startsWith(root)) {
          delete load.cache[file];
        }
      }
      transforms = {};
    },
    /** What Jest passes a transform in one test file. */
    options({
      esm = false,
      instrument = false,
      cacheFS = new Map(),
      config,
    }: RunOptions = {}) {
      return {
        config: {
          cacheDirectory: cache,
          rootDir: root,
          globals: {},
          transform: [],
          moduleFileExtensions: ["js", "marko"],
          moduleNameMapper: [],
          transformIgnorePatterns: [],
          ...config,
        },
        configString: JSON.stringify(config) || "",
        instrument,
        cacheFS,
        supportsStaticESM: esm,
      } as unknown as TransformOptions;
    },
    /** What Jest loads for a file in one test file: from its cache, or transformed. */
    transform(file: string, runOptions: RunOptions = {}) {
      const { browser = true } = runOptions;
      const options = project.options(runOptions);
      file = path.join(root, file);
      const transform = (transforms[`${browser}`] ??= load(
        path.join(src, "create-transform.ts"),
      ).default({ browser }) as SyncTransformer);
      const source = fs.readFileSync(file, "utf8");
      const key = transform.getCacheKey!(source, file, options);
      let result = cached.get(key);
      if (!result) {
        result = transform.process(source, file, options);
        cached.set(key, result);
      }
      return result;
    },
  };
  project.write("package.json", '{ "dependencies": { "marko": "*" } }');
  for (const file in files) project.write(file, files[file]);
  project.restart();
  return project;
}
