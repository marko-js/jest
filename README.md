<h1 align="center">
  <!-- Logo -->
  <img width="300" src="https://user-images.githubusercontent.com/1958812/60372848-03980180-99b3-11e9-87c2-0fa76c8b6ff4.png"/>
  <br/>
  @marko/jest
	<br/>

  <!-- Stability -->
  <a href="https://nodejs.org/api/documentation.html#documentation_stability_index">
    <img src="https://img.shields.io/badge/stability-stable-brightgreen.svg" alt="API Stability"/>
  </a>
  <!-- Language -->
  <a href="http://typescriptlang.org">
    <img src="https://img.shields.io/badge/%3C%2F%3E-typescript-blue.svg" alt="TypeScript"/>
  </a>
  <!-- Format -->
  <a href="https://github.com/prettier/prettier">
    <img src="https://img.shields.io/badge/styled_with-prettier-ff69b4.svg" alt="Styled with prettier"/>
  </a>
  <!-- CI -->
  <a href="https://travis-ci.org/marko-js/jest">
  <img src="https://img.shields.io/travis/marko-js/jest.svg" alt="Build status"/>
  </a>
  <!-- Coverage -->
  <a href="https://codecov.io/gh/marko-js/jest">
    <img src="https://codecov.io/gh/marko-js/jest/branch/master/graph/badge.svg?token=0WMSNt10pv" alt="Test Coverage"/>
  </a>
  <!-- NPM Version -->
  <a href="https://npmjs.org/package/@marko/jest">
    <img src="https://img.shields.io/npm/v/@marko/jest.svg" alt="NPM Version"/>
  </a>
  <!-- Downloads -->
  <a href="https://npmjs.org/package/@marko/jest">
    <img src="https://img.shields.io/npm/dm/@marko/jest.svg" alt="Downloads"/>
  </a>
</h1>

A preprocessor and preset to use Marko with Jest.
Templates are automatically compiled for the correct environment based on your Jest config. Browser tests are compiled to the dom api, and server tests to the html streaming api.

# Installation

```console
npm install @marko/jest -D
```

or

```console
yarn add @marko/jest -D
```

Browser tests also need `jest-environment-jsdom`, which Jest no longer includes.

## Upgrading from version 6

- Use Node 22.12 or later, Jest 29 or 30, and Marko 5.44 or later, or 6.6 or later. Upgrade `marko` together with `@marko/compiler`, which must be 5.46 or later.
- If you use `marko-widgets`, upgrade it to 8.1 or later, which needs Marko 5.44.1 and `@marko/compiler` 5.47.
- Remove Babel options, such as `babelConfig`, from `globals.marko`, along with any other option the compiler says it does not have.
- Rename `taglib.register` to `taglibs` there, and remove `ignoreUnrecognizedTags`, `taglib.excludeDirs` and `taglib.excludePackages`. To keep a tag out of a test, [mock it](#mocking-a-tag).
- Remove `resolver` if you copied it from the preset, which no longer has one.

# Examples

**jest.config.js**

```javascript
module.exports = {
  preset: "@marko/jest/preset/browser",
};
```

The above is roughly equivalent to:

```javascript
const { defaults } = require("jest-config");

module.exports = {
  testEnvironment: "jsdom",
  // adds the `MessageChannel` that the Tags API needs and jsdom lacks
  setupFiles: ["@marko/jest/dist/preset/browser/message-channel"],
  // allows for stuff like file watching of `.marko` files
  moduleFileExtensions: defaults.moduleFileExtensions.concat("marko"),
  // preprocesses Marko files.
  transform: {
    "\\.marko$": "@marko/jest/transform/browser",
    "\\.js$": "babel-jest",
  },
  // transforms `.marko` files in node_modules as well, and the styles they import
  transformIgnorePatterns: ["node_modules/.*(?<!\\.(marko|css))$"],
};
```

If a browser test of the Tags API uses fake timers, call `jest.runOnlyPendingTimers()` before `jest.useRealTimers()`. Otherwise the last update never ends, and later ones in that file are not shown.

## Customizing the preset

Jest presets are extensible by default, meaning you should be able to continue to use your existing config with the Marko preset. For example, if you want typescript support you could have a config like:

**jest.config.js**

```javascript
module.exports = {
  preset: "@marko/jest/preset/browser",
  transform: {
    "\\.ts$": "ts-jest",
  },
};
```

You can also get access to the preset configuration manually by importing `@marko/jest/preset/browser/jest-preset` and use it like so:

```javascript
const markoJest = require("@marko/jest/preset/browser/jest-preset");
module.exports = {
  transform: markoJest.transform,
  testEnvironment: markoJest.testEnvironment,
  moduleFileExtensions: markoJest.moduleFileExtensions,
  transformIgnorePatterns: markoJest.transformIgnorePatterns,
};
```

## Customizing the Marko compiler

Templates compile with `@marko/compiler/core`, one compiler per Jest `rootDir`, whose `package.json` picks the translator (`marko` or `@marko/runtime-tags`). You can pass that compiler's options (`translator`, `optimize`, `taglibs`…) by adding a Jest "globals" config with a `marko` property. For example, `taglibs` makes a taglib (a package with a `marko.json`, or the path to one) available to every template.

**jest.config.js**

```javascript
module.exports = {
  preset: "@marko/jest/preset/browser",
  globals: {
    marko: {
      taglibs: ["@marko/compat-v4"],
    },
  },
};
```

With `jest --watch -i`, restart Jest after you change a tag's `transform.js` or anything it loads, since one process runs every test.

## Mocking a tag

Jest's [manual mocks](https://jestjs.io/docs/manual-mocks) work for templates. Put a stand-in in a `__mocks__` folder beside the tag's template, and mock that template before loading the one that uses the tag. The tag itself must still exist, since Marko looks for it when it compiles the parent.

The tests below use `import`, so they need [a Babel config](https://jestjs.io/docs/getting-started#using-babel).

### Class API

For example, `page.marko` uses `<site-header/>` from `components/site-header.marko`. Put a stand-in at `components/__mocks__/site-header.marko`.

```marko
<header>Test</header>
```

In `page.test.js`, enable the mock before loading the page.

```js
jest.mock("./components/site-header.marko");
import Page from "./page.marko";

test("renders the test header", async () => {
  const result = await Page.render({});
  expect(result.toString()).toContain("<header>Test</header>");
});
```

### Tags API

For example, `page.marko` uses `<site-header title="Welcome"/>` from `tags/site-header.marko`, which shows `input.title`. Put a stand-in at `tags/__mocks__/site-header.marko`.

```marko
<header>Test ${input.title}</header>
```

In `page.test.js`, enable the mock before mounting the page.

```js
jest.mock("./tags/site-header.marko");
import Page from "./page.marko";

test("renders the test header", () => {
  Page.mount({}, document.body);
  expect(document.body.innerHTML).toContain("<header>Test Welcome</header>");
});
```

The page is compiled for the real tag, so the stand-in must use every input the real tag does. If it skips one, the browser test fails with an error such as `$input_title is not a function`.

## Test both server & browser

For many Marko projects you may have a mix of server and browser components. You can test all of these with Jest by using the [projects configuration](https://jestjs.io/docs/en/configuration#projects-array-string-projectconfig) [like this project does](./blob/master/jest.config.js)! Simply make sure to use `@marko/jest/preset/node` and `@marko/jest/preset/browser` according to the test environment.

**jest.config.js**

```javascript
module.exports = {
  projects: [
    {
      displayName: "browser",
      preset: "@marko/jest/preset/browser",
      testMatch: ["**/__tests__/**/*.browser.js"],
    },
    {
      displayName: "server",
      preset: "@marko/jest/preset/node",
      testMatch: ["**/__tests__/**/*.server.js"],
    },
  ],
};
```

In the above example config, any tests with `*.browser.js` will run in a JSDOM context with browser path resolution and Marko's DOM API, those with `*.server.js` will instead be run in a node context with the Marko HTML streaming API.

## Using tags from npm

By default Jest will not transform any files within your `node_modules` folder. Marko recommends publishing the original source Marko files when publishing to npm. To get around this you can use the [`transformIgnorePatterns`](https://jestjs.io/docs/en/tutorial-react-native#transformignorepatterns-customization) option in Jest to allow `.marko` files and the styles they import.

The `@marko/jest/preset/*` helpers set the ignore pattern for you. If you are using the `@marko/jest/transform/*` directly then you will have to do this yourself, like so:

**jest.config.js**

```javascript
module.exports = {
  // ...
  transformIgnorePatterns: ["node_modules/.*(?<!\\.(marko|css))$"],
};
```

## Including `style` files

Since jest is uses JSDOM, which has limited support for stylesheets, including styles in the page often does not add a ton of value. However in some cases it can be useful to include these styles, for example with [visual-html](https://github.com/ebay/visual-html) or [jsdom-screenshot](https://github.com/dferber90/jsdom-screenshot).

This plugin will automatically include any Marko dependencies, including style files, if an appropriate jest transform is available.
To have Marko include a `style.css` file you could add [jest-transform-css](https://github.com/dferber90/jest-transform-css) to your `jest.config.js`.

## Code of Conduct

This project adheres to the [eBay Code of Conduct](./.github/CODE_OF_CONDUCT.md). By participating in this project you agree to abide by its terms.
