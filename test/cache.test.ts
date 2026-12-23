import fs from "fs";
import path from "path";
import { Worker } from "worker_threads";
import type { TransformOptions } from "@jest/transform";

import { createProject, env, load } from "./project";

const createTransform: typeof import("../src/transform/create-transform").default =
  load("../src/transform/create-transform.ts").default;
const { Compiler }: typeof import("@marko/compiler/core") = load(
  "@marko/compiler/core",
);

afterEach(() => {
  jest.restoreAllMocks();
});

test("compiles again only once something a compile read changes", () => {
  const compile = jest.spyOn(Compiler.prototype, "compileSync");
  const project = createProject({
    "page.marko": "<child/>",
    "components/child.marko": "<span/>",
  });
  const countCompiles = () => {
    project.restart();
    // As a Jest config can, which is no sign of a hook.
    load(path.join(project.root, "package.json"));
    compile.mockClear();
    project.transform("page.marko");
    return compile.mock.calls.length;
  };
  expect(countCompiles()).toBe(1);
  expect(countCompiles()).toBe(0);
  for (const change of [
    () => project.write("page.marko", "<child/><p/>"),
    () => project.write("components/child.marko", "<div/>"),
    () => project.write("marko.json", "{}"),
    () => project.remove("marko.json"),
    () => project.write("components/other.marko", "<p/>"),
  ]) {
    change();
    expect(countCompiles()).toBe(1);
    expect(countCompiles()).toBe(0);
  }
});

test("caches each kind of output of a template apart", () => {
  const compile = jest.spyOn(Compiler.prototype, "compileSync");
  const project = createProject({ "page.marko": "<div/>" });
  const transformAll = () => {
    project.restart();
    compile.mockClear();
    return [
      {},
      { browser: false },
      { esm: true },
      { instrument: true },
      { config: { globals: { marko: { runtimeId: "other" } } } },
    ].map((options) => project.transform("page.marko", options));
  };
  const results = transformAll();
  expect(new Set(results).size).toBe(results.length);
  expect(transformAll()).toEqual(results);
  expect(compile).not.toHaveBeenCalled();
});

// Which of the two templates below a tag is.
const getTag = (code: string) => code.match(/\.\/([ab])\.marko/)![1];
const switched = {
  "page.marko": "<my-tag/>",
  "a.marko": "<div/>",
  "b.marko": "<div/>",
  "marko.json": '{ "<my-tag>": { "template": "./a.marko" } }',
};

test("keys output by what the compiler read, not what is there after", () => {
  const project = createProject(switched);
  const { compileSync } = Compiler.prototype;
  jest
    .spyOn(Compiler.prototype, "compileSync")
    .mockImplementationOnce(function (
      this: typeof Compiler.prototype,
      ...args
    ) {
      const result = compileSync.apply(this, args);
      project.write("marko.json", switched["marko.json"].replace("a.", "b."));
      return result;
    });
  expect(getTag(project.transform("page.marko").code)).toBe("a");
  project.restart();
  expect(getTag(project.transform("page.marko").code)).toBe("b");
});

test("sees a changed file in the next test file of a watch run", () => {
  const project = createProject(switched);
  expect(getTag(project.transform("page.marko").code)).toBe("a");
  project.write("marko.json", switched["marko.json"].replace("a.", "b."));
  expect(getTag(project.transform("page.marko").code)).toBe("b");
});

test("compiles again for another version of an installed package", () => {
  const manifest = "node_modules/@marko/runtime-tags/package.json";
  const versioned = (version: string) =>
    JSON.stringify({ name: "@marko/runtime-tags", version });
  const project = createProject({
    "page.marko": "<div/>",
    [manifest]: versioned("1.0.0"),
  });
  const first = project.transform("page.marko");
  project.write(manifest, versioned("1.0.1"));
  project.restart();
  expect(project.transform("page.marko")).not.toBe(first);
});

test.each([1, 1000])(
  "compiles again for an edited hook (times to %i ms)",
  (ms) => {
    // The compiler hashes a file whose times are too coarse to tell a change.
    const { statSync } = fs;
    jest.spyOn(fs, "statSync").mockImplementation(((...args) => {
      const stat = statSync(...args) as fs.Stats | undefined;
      if (stat) {
        stat.mtimeMs -= stat.mtimeMs % ms;
        stat.ctimeMs -= stat.ctimeMs % ms;
      }
      return stat;
    }) as typeof statSync);
    const hook = (name: string) => `
    const value = require("./helper") + require("fs").readFileSync(__dirname + "/helper.txt", "utf8");
    module.exports = (tag, t) => {
      tag.pushContainer("attributes", t.markoAttribute("title", t.stringLiteral("${name}" + value)));
    };`;
    const project = createProject({
      "page.marko": "<child/>",
      "components/child/index.marko": "<div/>",
      "components/child/marko-tag.json":
        '{ "template": "./index.marko", "transform": "./transform.js" }',
      "components/child/transform.js": hook("a"),
      "components/child/helper.js": "module.exports = 1",
      "components/child/helper.txt": "1",
    });
    const getTitle = () =>
      project.transform("page.marko").code.match(/title": "(.+?)"/)![1];
    expect(getTitle()).toBe("a11");
    for (const [file, source, title] of [
      ["transform.js", hook("b"), "b11"],
      ["helper.js", "module.exports = 2", "b21"],
      ["helper.txt", "2", "b22"],
    ]) {
      project.write(`components/child/${file}`, source);
      // This process has loaded the last state, and must not cache it as the new one.
      getTitle();
      project.restart();
      expect(getTitle()).toBe(title);
    }
  },
);

test("compiles again for an edited hook of an inline taglib", () => {
  const project = createProject({
    "page.marko": "<child/>",
    "child.marko": "<div/>",
    "hook.js": `
      const value = require("./helper");
      module.exports = (tag, t) => {
        tag.pushContainer("attributes", t.markoAttribute("title", t.stringLiteral(value)));
      };`,
    "helper.js": "module.exports = 'a'",
  });
  const template = path.join(project.root, "child.marko");
  const transform = path.join(project.root, "hook.js");
  const taglibs = [["inline", { "<child>": { template, transform } }]];
  const config = { globals: { marko: { taglibs } } };
  expect(project.transform("page.marko", { config }).code).toContain('"a"');
  project.write("helper.js", "module.exports = 'b'");
  project.restart();
  expect(project.transform("page.marko", { config }).code).toContain('"b"');
});

test("compiles all of a template from one state of its tags", () => {
  const project = createProject({
    "page.marko": "<let/x=1/><mid title=x other=x/><leaf title=x/>",
    "tags/mid.marko": "<leaf title=input.title other=input.other/>",
    "tags/leaf.marko": "<b>${input.title}</b>",
  });
  // A tag changes in the middle of a test file.
  const cacheFS = new Map();
  project.transform("tags/mid.marko", { cacheFS });
  project.write("tags/leaf.marko", "<b>${input.title}${input.other}</b>");
  const { code } = project.transform("page.marko", { cacheFS });
  project.clearCache();
  project.restart();
  expect(code).toBe(project.transform("page.marko").code);
});

test("keys output by the key of each inline style's own transform", () => {
  const project = createProject({
    "page.marko": "style { a { color: red } }\n<div/>",
    "css.js": `
      const read = () => require("fs").readFileSync(__dirname + "/css/config", "utf8");
      exports.getCacheKey = (source, id, options) => source + id + options.transformerConfig.name + read();
      exports.process = (source, id, options) => ({
        code: "/* " + [read(), options.transformerConfig.name, options.supportsStaticESM] + " */",
      });`,
  });
  const config = {
    transform: [["css$", path.join(project.root, "css.js"), { name: "css" }]],
  } as Partial<TransformOptions["config"]>;
  for (const value of ["one", "two"]) {
    project.write("css/config", value);
    project.restart();
    // It goes in a function, so it is CommonJS even in an ES module.
    expect(
      project.transform("page.marko", { config, esm: true }).code,
    ).toContain(`/* ${value},css,false */`);
  }
});

test.each([true, false])(
  "compiles again for another environment (new process %s)",
  (restart) => {
    const project = createProject({ "page.marko": "<div/>" });
    const { NODE_ENV } = env;
    const getRuntime = (vars: NodeJS.ProcessEnv) => {
      Object.assign(env, vars);
      if (restart) project.restart();
      const { code } = project.transform("page.marko");
      return code.match(/marko\/(src|dist)/)![1];
    };
    try {
      expect(getRuntime({ NODE_ENV: "test" })).toBe("dist");
      expect(getRuntime({ NODE_ENV: "development" })).toBe("src");
      expect(getRuntime({ NODE_ENV: "test" })).toBe("dist");
      // Any string turns it on.
      expect(getRuntime({ MARKO_DEBUG: "undefined" })).toBe("src");
    } finally {
      env.NODE_ENV = NODE_ENV;
      delete env.MARKO_DEBUG;
    }
  },
);

test("lets worker threads cache one template at once", async () => {
  const project = createProject({ "page.marko": "<div/>" });
  const written = new Int32Array(new SharedArrayBuffer(4));
  const run = () =>
    new Promise((resolve, reject) => {
      new Worker(
        `const fs = require("fs");
        const { workerData } = require("worker_threads");
        const { transform, file, options, written } = workerData;
        const { writeFileSync } = fs;
        // Hold what each thread writes until the other has written too.
        fs.writeFileSync = (...args) => {
          writeFileSync(...args);
          if (Atomics.add(written, 0, 1)) Atomics.notify(written, 0);
          else Atomics.wait(written, 0, 1, 10000);
        };
        require(transform).default({ browser: true }).getCacheKey("<div/>", file, options);`,
        {
          eval: true,
          execArgv: ["-r", "esbuild-register"],
          workerData: {
            transform: path.resolve(
              __dirname,
              "../src/transform/create-transform.ts",
            ),
            file: path.join(project.root, "page.marko"),
            options: project.options(),
            written,
          },
        },
      )
        .on("error", reject)
        .on("exit", resolve);
    });
  await expect(Promise.all([run(), run()])).resolves.toEqual([0, 0]);
});

function browserOptions(root: string, esm = false) {
  return {
    config: {
      cacheDirectory: path.join(root, ".cache"),
      rootDir: root,
      globals: {},
      transform: [],
      moduleFileExtensions: ["marko", "js"],
      moduleNameMapper: [],
      transformIgnorePatterns: [],
    },
    configString: "{}",
    cacheFS: new Map(),
    supportsStaticESM: esm,
  } as unknown as TransformOptions;
}

test("invalidates installed taglibs when a workspace lock changes", () => {
  const dir = fs.mkdtempSync(path.join(__dirname, "marko-install-"));
  const root = path.join(dir, "app");
  const filename = path.join(root, "page.marko");
  const lock = path.join(dir, "pnpm-lock.yaml");
  fs.mkdirSync(root);
  fs.mkdirSync(path.join(root, ".cache"));
  fs.mkdirSync(path.join(dir, ".git"));
  fs.writeFileSync(path.join(root, "package.json"), "{}");
  fs.writeFileSync(path.join(root, "yarn.lock"), "local");
  fs.writeFileSync(lock, "v1");
  const tag = path.join(root, "node_modules/ui/index.marko");
  fs.mkdirSync(path.dirname(tag), { recursive: true });
  fs.writeFileSync(
    path.join(root, "node_modules/ui/package.json"),
    '{"name":"ui","version":"1.0.0"}',
  );
  const transform = createTransform({ browser: true });
  const source = 'import UI from "ui/index.marko"\n<UI/>';
  const key = () =>
    transform.getCacheKey!(source, filename, browserOptions(root));
  try {
    fs.writeFileSync(tag, "<span>first</span>");
    const first = key();
    expect(key()).toBe(first);
    // The lock can change before the install does.
    fs.writeFileSync(lock, "v2");
    const beforeInstall = key();
    expect(beforeInstall).not.toBe(first);
    const installed = path.join(root, "node_modules/.package-lock.json");
    fs.writeFileSync(installed, "{}");
    fs.writeFileSync(tag, "<span>other</span>");
    const afterInstall = key();
    expect(afterInstall).not.toBe(beforeInstall);
    fs.writeFileSync(installed, '{"lockfileVersion":3}');
    expect(key()).not.toBe(afterInstall);
    fs.rmSync(lock);
    expect(key()).not.toBe(first);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test.each([true, false])(
  "drops only unsupported style imports (ESM %s)",
  (esm) => {
    const transform = createTransform({ browser: true });
    const file = path.resolve(__dirname, "fixtures/example.marko");
    for (const padding of ["", " ".repeat(500001)]) {
      const { code } = transform.process(
        "import './styled-external.style.css'\nstyle { div { color: red } }\n<div/>" +
          padding,
        file,
        browserOptions(process.cwd(), esm),
      );
      expect(code).not.toContain("styled-external");
      expect(code).not.toContain("marko-virtual");
    }
  },
);

test("initializes ESM style bindings before static template expressions", () => {
  const transform = createTransform({ browser: true });
  const file = path.resolve(__dirname, "fixtures/style-module.marko");
  const options = browserOptions(process.cwd(), true);
  const { code, map } = transform.process(fs.readFileSync(file, "utf8"), file, {
    ...options,
    config: {
      ...options.config,
      transform: [
        ["css$", require.resolve("jest-transform-css"), { modules: true }],
      ],
    },
  });
  expect(code).not.toContain("marko-virtual");
  expect(code.indexOf("const s=")).toBeGreaterThan(-1);
  expect(code.indexOf("const s=")).toBeLessThan(code.indexOf("s.foo"));
  expect(map).toMatchObject({ mappings: expect.stringMatching(/^;/) });
});
