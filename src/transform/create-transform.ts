import path from "path";
import type {
  SyncTransformer,
  TransformedSource,
  TransformOptions,
} from "@jest/transform";
import { parse } from "@marko/compiler/internal/babel/parser";
import { getCompiledKey, getRecordedKey, getInstallKey } from "./cache";
import { type Compiled, type CompileRequest, compileSync } from "./compile";
import { findTransform, getNested } from "./nested";

const revalidated = new WeakSet<object>();

export default ({ browser }: { browser: boolean }) => {
  const output = browser ? "dom" : "html";
  // Jest calls process after getCacheKey only on a miss. Keep the last
  // compile in that test's cache lifetime, without retaining the cache.
  const pending = new WeakMap<
    object,
    { request: CompileRequest; compiled: Compiled }
  >();
  const transformer: SyncTransformer = {
    getCacheKey(src, filename, options) {
      const request = toRequest(src, filename, options, output);
      try {
        pending.delete(options.cacheFS);
        const key = getRecordedKey(request, options);
        if (key) return key;
        const compiled = compileSync(toCompile(request, options));
        if (options.cacheFS)
          pending.set(options.cacheFS, { request, compiled });
        return getCompiledKey(request, options, compiled);
      } catch (err) {
        throw withFrame(err);
      }
    },
    process(src, filename, options) {
      const request = toRequest(src, filename, options, output);
      try {
        const cached = pending.get(options.cacheFS);
        if (cached) {
          pending.delete(options.cacheFS);
          const last = cached.request;
          if (
            last.filename === filename &&
            last.source === src &&
            last.modules === request.modules
          )
            return finish(cached.compiled, filename, options);
        }
        return finish(
          compileSync(toCompile(request, options)),
          filename,
          options,
        );
      } catch (err) {
        throw withFrame(err);
      }
    },
  };

  return transformer;
};

// Jest reads files afresh for each test file, so the compiler checks what it read
// once for each, before it first compiles for it, as a watch run would change it.
function toCompile(
  request: CompileRequest,
  { cacheFS }: TransformOptions,
): CompileRequest {
  if (!cacheFS || revalidated.has(cacheFS)) return request;
  revalidated.add(cacheFS);
  return { ...request, revalidate: true };
}

function toRequest(
  source: string,
  filename: string,
  options: TransformOptions,
  output: CompileRequest["output"],
): CompileRequest {
  const { config } = options;
  const { NODE_ENV, MARKO_DEBUG } = process.env;
  return {
    root: config.rootDir,
    // As JSON, for which an unset one is not the string "undefined".
    install: JSON.stringify([
      NODE_ENV,
      MARKO_DEBUG,
      getInstallKey(config.rootDir, options.cacheFS),
    ]),
    options: config.globals.marko as CompileRequest["options"],
    modules: options.supportsStaticESM ? "esm" : "cjs",
    filename,
    source,
    output,
  };
}

// Only inline styles and imports of assets Jest cannot load need edits.
// Keep the generated positions intact for Jest's stack traces and coverage.
function finish(
  { code, map, files, assets }: Compiled,
  filename: string,
  options: TransformOptions,
): TransformedSource {
  const dir = path.dirname(filename);
  const esm = options.supportsStaticESM;
  const changes = new Map<string, string>();
  for (const [request, file] of assets) {
    if (!isLoadable(request, file, options)) changes.set(request, "");
  }

  // A CSS module is imported for its namespace, not for side effects.
  let modules = "";
  let prefix = "";
  const name = "$marko_virtual";
  for (const file of files) {
    let request = path.relative(dir, file.id).replace(/\\/g, "/");
    if (!request.startsWith("../")) request = "./" + request;
    const nested = getNested(file.id, options);
    if (!nested && !/\.[cm]?js$/.test(file.id)) {
      changes.set(request, "({})");
      continue;
    }
    if (esm && /\.[cm]?js$/.test(file.id)) {
      throw new Error(
        `@marko/jest: Cannot inline generated ES module ${file.id}`,
      );
    }
    const transformed = nested
      ? nested[0].process(file.code, file.id, nested[1])
      : file;
    const fn = `${name}_${changes.size}`;
    if (esm && !modules) {
      prefix = `import {createRequire as ${name}} from "node:module";`;
    }
    modules += `\nfunction ${fn}() {
  var module = { exports: {} };
  (function (module, exports, require) {
${transformed.code}
  })(module, module.exports, ${esm ? name + "(import.meta.url)" : "require"});
  return module.exports;
}`;
    changes.set(request, `${fn}()`);
  }
  if (!changes.size) return { code, map };

  let result = "";
  let offset = 0;
  if (esm) {
    // An ESM binding can be used before the import, including in the
    // template's static HTML. Initialize it before any generated code.
    for (const node of parse(code, { sourceType: "module" }).program.body) {
      if (node.type !== "ImportDeclaration") continue;
      const value = changes.get(node.source.value);
      if (value === undefined) continue;
      if (node.specifiers.length) {
        if (!value) continue;
        prefix += `const ${node.specifiers[0].local.name}=${value};`;
      } else if (value && value !== "({})") {
        prefix += value + ";";
      }
      result +=
        code.slice(offset, node.start!) +
        code.slice(node.start!, node.end!).replace(/[^\r\n]/g, " ");
      offset = node.end!;
    }
    if (prefix) {
      prefix += "\n";
      if (map) {
        const parsed = typeof map === "string" ? JSON.parse(map) : map;
        map = { ...parsed, mappings: ";" + parsed.mappings };
      }
    }
  } else {
    // CommonJS emits the calls before user code, with normalized quotes.
    // Find each once, even when the generator switches to compact output.
    const edits = [];
    for (const [request, replacement] of changes) {
      const call = `require(${quote(request)})`;
      const start = code.indexOf(call);
      // An import for effects is a statement. Keep one whose exports are used.
      if (start === -1 || (!replacement && !/[\n;]/.test(code[start - 1])))
        continue;
      edits.push({ start, length: call.length, replacement });
    }
    for (const { start, length, replacement } of edits.sort(
      (a, b) => a.start - b.start,
    )) {
      result += code.slice(offset, start) + replacement.padEnd(length);
      offset = start + length;
    }
  }
  return { code: prefix + result + code.slice(offset) + modules, map };
}

// CommonJS emits generated literals with non-ASCII characters escaped.
function quote(request: string) {
  return JSON.stringify(request).replace(/[\u007f-\uffff]/g, (char) => {
    const hex = char.charCodeAt(0).toString(16).toUpperCase();
    return hex.length > 2 ? `\\u${hex.padStart(4, "0")}` : `\\x${hex}`;
  });
}

// Whether Jest loads an asset: as another module, as JavaScript, or through a transform.
function isLoadable(
  request: string,
  file: string,
  { config }: TransformOptions,
) {
  return (
    config.moduleNameMapper.some(([it]) => new RegExp(it).test(request)) ||
    config.moduleFileExtensions.includes(path.extname(file).slice(1)) ||
    !!findTransform(file, config)
  );
}

// A template error's code frame, as Babel's syntax errors carry theirs: Jest prints a
// stack's first line as the message (core's, one line saying where the error is) and
// its lines after as the trace, and the stack alone for an error in a test.
function withFrame(err: unknown) {
  const error = err as Error & { frame?: string };
  if (error.frame) error.stack = `${error.message}\n${error.frame}`;
  return err;
}
