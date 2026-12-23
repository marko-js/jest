import { SourceMap } from "module";
import { createProject, load, type RunOptions } from "./project";

test.each([false, true])(
  "drops only the imports of assets Jest cannot load (ESM %s)",
  (esm) => {
    const project = createProject({
      "page.marko": `
import "./style.less"
import "./mapped.less"
import "./transformed.css"
import "./ignored.css"
import "./typed.css"
import "./missing.css"
import "./dotted.setup"
import "./module.svg"
<div/>`,
      "style.less": "",
      "mapped.less": "",
      "transformed.css": "",
      "ignored.css": "",
      "typed.css.ts": "",
      "dotted.setup.js": "",
      "module.svg": "",
    });
    const { code } = project.transform("page.marko", {
      esm,
      config: {
        moduleFileExtensions: ["js", "marko", "svg"],
        moduleNameMapper: [["mapped", "stub.js"]],
        transform: [["css$", require.resolve("jest-transform-css"), {}]],
        transformIgnorePatterns: ["ignored"],
      },
    });
    expect(code.match(/(?<=")\.\/[^"]+/g)).toEqual([
      "./mapped.less",
      "./transformed.css",
      "./typed.css",
      "./missing.css",
      "./dotted.setup",
      "./module.svg",
    ]);
  },
);

test("drops the import of a missing style once it is added", () => {
  const project = createProject({
    "page.marko": 'import "./styles/page.css"\n<div/>',
    "styles/other.css": "",
  });
  expect(project.transform("page.marko").code).toContain("page.css");
  project.write("styles/page.css", "");
  project.restart();
  expect(project.transform("page.marko").code).not.toContain("page.css");
});

test.each([false, true])(
  "keeps the import of an asset whose exports are also used (ESM %s)",
  (esm) => {
    const project = createProject({
      "page.marko": `
import "./style.less"
import styles from "./style.less"
<div class=styles.a/>`,
      "style.less": "",
    });
    const { code } = project.transform("page.marko", { esm });
    expect(code.match(/(?<=")\.\/[^"]+/g)).toEqual(["./style.less"]);
  },
);

const css = {
  transform: [["css$", require.resolve("jest-transform-css"), {}]],
} as RunOptions["config"];

test.each([
  ["CommonJS", false, ""],
  ["compact CommonJS", false, " ".repeat(500001)],
  ["ESM", true, ""],
])(
  "maps positions after inline styles and dropped imports (%s)",
  (_, esm, padding) => {
    const source = `style { a { color: red } }
import "./dropped.less"
$ const value = failing(input);
<div>\${value}</div>${padding}`;
    const project = createProject({ "page.marko": source, "dropped.less": "" });
    const { code, map } = project.transform("page.marko", { esm, config: css });
    const before = code.slice(0, code.indexOf("failing(")).split("\n");
    const sourceMap = new SourceMap(
      typeof map === "string" ? JSON.parse(map) : map,
    );
    expect(
      sourceMap.findEntry(before.length - 1, before.at(-1)!.length),
    ).toMatchObject({
      originalLine: 2,
      originalColumn: source.split("\n")[2].indexOf("failing"),
    });
  },
);

test.each([false, true])(
  "inlines the style of a template with any filename (ESM %s)",
  (esm) => {
    const project = createProject({
      "caf\u00e9 $\u{1f600}.marko": "style { a { color: red } }\n<div/>",
    });
    const { code } = project.transform("caf\u00e9 $\u{1f600}.marko", {
      esm,
      config: css,
    });
    expect(code).toContain("color: red");
    expect(code).not.toContain("marko-virtual");
  },
);

test("leaves out an inline style that transformIgnorePatterns has", () => {
  const project = createProject({
    "page.marko": "style { a { color: red } }\n<div/>",
  });
  const { code } = project.transform("page.marko", {
    config: { ...css, transformIgnorePatterns: ["css$"] },
  });
  expect(code).not.toMatch(/color: red|marko-virtual/);
});

test("rejects an option the compiler does not have", () => {
  const project = createProject({ "page.marko": "<div/>" });
  const config = { globals: { marko: { taglib: { register: ["ui"] } } } };
  expect(() => project.transform("page.marko", { config })).toThrow("taglib");
});

test("presets transform only templates and styles in node_modules", () => {
  const preset: typeof import("../src/preset/common").default = load(
    "../src/preset/common.ts",
  ).default;
  const files = ["a.marko", "a.css", "a.module.less", "a.js", "a.css.js"];
  expect(
    files.filter(
      (file) =>
        !preset.transformIgnorePatterns.some((pattern) =>
          new RegExp(pattern).test(`/app/node_modules/ui/${file}`),
        ),
    ),
  ).toEqual(["a.marko", "a.css", "a.module.less"]);
});
