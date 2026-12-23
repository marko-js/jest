import crypto from "crypto";
import fs from "fs";
import { getInstallStatePaths } from "@marko/compiler/project";
import path from "path";
import { threadId } from "worker_threads";
import type { TransformOptions } from "@jest/transform";
import type { Compiled, CompileRequest, Dependency } from "./compile";
import { getNested } from "./nested";

/** What a template's last compile was of, and the files it generated. */
interface Recorded {
  install: string;
  source: string;
  dependencies: Dependency[];
  files: { id: string; code: string }[];
}

const versions = new Map<string, string>();

/**
 * The cache key from what the template's last compile read, unless the template
 * or any of it changed since, in which case it must compile to know.
 */
export function getRecordedKey(
  request: CompileRequest,
  options: TransformOptions,
) {
  let recorded: Recorded;
  try {
    recorded = JSON.parse(
      fs.readFileSync(getRecordPath(request, options), "utf8"),
    );
  } catch {
    return;
  }

  if (
    recorded.install !== request.install ||
    recorded.source !== hash(request.source)
  )
    return;
  for (const [file, kind, state] of recorded.dependencies) {
    if (getState(file, kind, options.cacheFS) !== state) return;
  }

  return getKey(request, options, recorded);
}

/**
 * The cache key from what a compile read, recorded for the next run. Output that
 * a hook had a part in is keyed by itself, so each run compiles it to know.
 */
export function getCompiledKey(
  request: CompileRequest,
  options: TransformOptions,
  compiled: Compiled,
) {
  const recorded: Recorded = {
    install: request.install,
    source: hash(request.source),
    dependencies: compiled.dependencies,
    files: compiled.files.map(({ id, code }) => ({ id, code })),
  };
  if (compiled.hooked) {
    return hash(getKey(request, options, recorded) + JSON.stringify(compiled));
  }

  const recordPath = getRecordPath(request, options);
  const temp = `${recordPath}.${process.pid}.${threadId}`;
  fs.mkdirSync(path.dirname(recordPath), { recursive: true });
  fs.writeFileSync(temp, JSON.stringify(recorded));
  fs.renameSync(temp, recordPath);
  return getKey(request, options, recorded);
}

function getKey(
  { install, filename, source, output, modules }: CompileRequest,
  options: TransformOptions,
  { dependencies, files }: Recorded,
) {
  const { configString, instrument } = options;
  const key = crypto
    .createHash("sha1")
    .update(install)
    .update(`\0${filename}\0${output}\0${modules}\0${!!instrument}\0`)
    .update(configString)
    .update("\0")
    .update(source);
  for (const [file, kind, state] of dependencies) {
    key.update(`\0${kind}\0${file}\0${state}`);
  }
  // The output has these as their own transform leaves them.
  for (const { id, code } of files) {
    const [transformer, nestedOptions] = getNested(id, options) ?? [];
    const nestedKey = transformer?.getCacheKey?.(code, id, nestedOptions!);
    if (nestedKey) key.update(`\0${nestedKey}`);
  }

  return key.digest("hex");
}

function getRecordPath(request: CompileRequest, options: TransformOptions) {
  const { cacheDirectory } = options.config;
  return path.join(
    cacheDirectory,
    "marko-jest",
    `${hash(`${request.filename}\0${request.output}\0${request.modules}\0${options.configString}`)}.json`,
  );
}

// A nested project can use its own dependencies and hoisted ones. Check
// both once per Jest file cache, reusing hashes of unchanged lockfiles.
const locks = new Map<string, { mtime: number; ctime: number; hash: string }>();
const installs = new WeakMap<object, { root: string; key: string }>();

export function getInstallKey(
  root: string,
  cacheFS: TransformOptions["cacheFS"],
) {
  const previous = installs.get(cacheFS);
  if (previous?.root === root) return previous.key;
  let key = getVersions(root);
  for (const file of getInstallStatePaths(root)) {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile()) continue;
    let lock = locks.get(file);
    if (lock?.mtime !== stat.mtimeMs || lock.ctime !== stat.ctimeMs) {
      lock = {
        mtime: stat.mtimeMs,
        ctime: stat.ctimeMs,
        hash: hash(fs.readFileSync(file)),
      };
      locks.set(file, lock);
    }
    key += file + "\0" + lock.hash + "\0";
  }
  key = hash(key);
  if (cacheFS) installs.set(cacheFS, { root, key });
  return key;
}

// Installed packages are not among what a compile reads, so their versions stand in.
function getVersions(root: string) {
  let found = versions.get(root);
  if (found === undefined) {
    found = readVersion(path.join(__dirname, "../../package.json"));
    for (const name of ["@marko/compiler", "marko", "@marko/runtime-tags"]) {
      try {
        found += readVersion(
          require.resolve(`${name}/package.json`, { paths: [root] }),
        );
      } catch {
        // not installed
      }
    }
    versions.set(root, found);
  }

  return found;
}

function readVersion(pkg: string) {
  const { name, version } = JSON.parse(fs.readFileSync(pkg, "utf8"));
  return `${name}@${version}\0`;
}

const states = new WeakMap<object, Map<string, string>>();

function getState(
  file: string,
  kind: string,
  cacheFS: TransformOptions["cacheFS"],
) {
  if (!cacheFS) return readState(file, kind);
  let cache = states.get(cacheFS);
  if (!cache) states.set(cacheFS, (cache = new Map()));
  const key = kind + "\0" + file;
  let state = cache.get(key);
  if (state === undefined) {
    state = readState(file, kind);
    cache.set(key, state);
  }
  return state;
}

/** What tells one state of a path from another: empty where it is missing. */
export function readState(file: string, kind: string) {
  try {
    switch (kind) {
      case "file":
        return hash(fs.readFileSync(file));
      case "directory":
        return listNames(fs.readdirSync(file));
      default:
        fs.statSync(file);
        return "found";
    }
  } catch {
    return "";
  }
}

export function listNames(names: string[]) {
  return names.toSorted().join("/");
}

export function hash(data: string | Buffer) {
  return crypto.createHash("sha1").update(data).digest("hex");
}
