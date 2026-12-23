import fs from "fs";
import { createRequire } from "module";
import path from "path";
import {
  Compiler,
  type CompileResult,
  type CompilerOptions,
  forEachDependency,
} from "@marko/compiler/core";
import assetReg from "./assets";
import { hash, listNames, readState } from "./cache";

export interface CompileRequest {
  /** Jest's `rootDir`, the compiler's project. */
  root: string;
  /** What is installed, and the environment a compiler reads as it is made. */
  install: string;
  /** Jest's `globals.marko`. */
  options: CompilerOptions | undefined;
  modules: "cjs" | "esm";
  filename: string;
  source: string;
  output: "html" | "dom";
  /** Whether to check first what the compiler read for changes, as a watch run starts. */
  revalidate?: boolean;
}

/** A compile's result, with what it read. */
export type Compiled = Pick<CompileResult, "code" | "map" | "files"> & {
  /** The style and asset files it imports for their effects alone. */
  assets: [request: string, file: string][];
  /**
   * Whether a tag's own code, such as its `transform.js`, had a part in the output.
   * Node loads that, so which state of it ran, and of what it requires, is not known.
   */
  hooked: boolean;
  dependencies: Dependency[];
};

/** A path the output depends on, and its state when the compiler read it. */
export type Dependency = [path: string, kind: string, state: string];

interface Project {
  install: string;
  compiler: Compiler;
  /** The state of each file and directory when the compiler last read it. */
  states: Map<string, string>;
  /** Paths it read again and found changed, so its older analyses are stale. */
  changed: Set<string>;
}

// One compiler per project, shared by the browser and node transforms. Keyed by
// value so it outlives a test file: a worker gets each one a copy of Jest's config.
const projects = new Map<string, Project>();

export function compileSync(request: CompileRequest): Compiled {
  const { filename, source, output, modules, revalidate } = request;
  const { compiler, states, changed } = getProject(request);
  // A compile asked for once it is called sees what it marks stale.
  if (revalidate) compiler.project.revalidate();
  let result: CompileResult;
  do {
    // Compile again without what came of a file's older state, so that `states`
    // is what all of the output is from.
    if (changed.size) compiler.project.invalidate(changed);
    changed.clear();
    result = compiler.compileSync(filename, { source, output, modules });
  } while (changed.size);

  const { code, map, files, sideEffectImports } = result;
  const dependencies = new Map<string, Dependency>();
  // By kind too: a path both read and found missing changed in between, and no
  // later run matches both.
  const depend = (file: string, kind: string, state: string) =>
    dependencies.set(kind + file, [file, kind, state]);
  let hooked = false;
  forEachDependency(result.dependencies, (file, kind) => {
    // The key has the source it was given instead.
    if (file === filename) return;
    const state = kind === "missing" ? "" : states.get(file);
    // The compiler may also read a hook to check it for changes. JSON is no hook,
    // though a Jest config can load the package.json.
    const loaded =
      kind === "file" && !/\.json$/.test(file) && require.cache[file];
    if (loaded || state === undefined) hooked = true;
    else depend(file, kind, state);
  });

  const assets: Compiled["assets"] = [];
  for (const request of sideEffectImports) {
    if (!assetReg.test(request)) continue;
    const file = resolve(request, filename);
    // Jest finds it another way, or says it is missing.
    if (!file) continue;
    const state = readState(file, "asset");
    depend(file, "asset", state);
    if (state) assets.push([request, file]);
  }
  return {
    code,
    map,
    files,
    assets,
    hooked,
    dependencies: Array.from(dependencies.values()),
  };
}

/** The file a request names outright: `./theme.css`, though Jest may load `theme.css.ts`. */
function resolve(request: string, from: string) {
  if (request[0] === ".") return path.resolve(from, "..", request);
  try {
    return createRequire(from).resolve(request);
  } catch {
    // not installed
  }
}

function getProject({ root, options, install }: CompileRequest) {
  const key = JSON.stringify([root, options]);
  const cached = projects.get(key);
  if (cached?.install === install) return cached;
  const states: Project["states"] = new Map();
  const changed: Project["changed"] = new Set();
  const setState = (file: string, state: string) => {
    if ((states.get(file) ?? state) !== state) changed.add(file);
    states.set(file, state);
  };
  const compiler = new Compiler({
    ...options,
    root,
    // Jest takes the map, and maps coverage and stack traces through it.
    sourceMaps: true,
    // The compiler lists the hooks of an inline one only if its id is a full path.
    taglibs: options?.taglibs?.map((it) =>
      typeof it === "string" ? it : [path.resolve(it[0]), it[1]],
    ),
    // A file can change once read, so its state is that of what was read.
    fileSystem: {
      ...fs,
      readFileSync(file) {
        const source = fs.readFileSync(file, "utf8");
        setState(file, hash(source));
        return source;
      },
      readdirSync(dir) {
        const names = fs.readdirSync(dir);
        setState(dir, listNames(names));
        return names;
      },
    },
  });
  const project: Project = { install, compiler, states, changed };
  projects.set(key, project);
  return project;
}
