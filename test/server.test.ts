import { stripVTControlCharacters } from "util";

import Example from "./fixtures/example.marko";
import Mockable from "./fixtures/mockable.marko";
import Project from "./fixtures/project/index.marko";
import TagsCounter from "./fixtures/tags-counter.marko";
import UsesRegistered from "./fixtures/uses-registered.marko";

test("server rendering", () => {
  expect(Example.renderSync({}).toString()).toMatchInlineSnapshot(
    `"<div>Hello World</div>"`,
  );
});

jest.mock("./fixtures/mockable.marko");
test("can be mocked", async () => {
  expect(Mockable.renderSync({}).toString()).toMatchInlineSnapshot(
    `"<div>Hello Mocked</div>"`,
  );
});

test("transforms templates in node_modules", () => {
  expect(Project.renderSync({}).toString()).toMatchInlineSnapshot(
    `"<div class=direct><div class=indirect>Hello World</div></div>"`,
  );
});

test("renders a Tags API template", async () => {
  const html = await TagsCounter.render({});
  expect(
    html.replace(/<script>.*<\/script>|<!--.*?-->/gs, ""),
  ).toMatchInlineSnapshot(`"<button class=tags>0</button>"`);
});

test("renders a tag from a registered taglib", () => {
  expect(UsesRegistered.renderSync({}).toString()).toMatchInlineSnapshot(
    `"<div class=registered>Hello Registered</div>"`,
  );
});

test("throws a template error with its code frame", () => {
  let error: Error | undefined;
  try {
    require("./fixtures/broken.marko");
  } catch (err) {
    error = err as Error;
  }

  // Jest prints the stack of an error in a test. Its frame is colored where
  // colors are forced, as they are in CI.
  expect(stripVTControlCharacters(error!.stack!)).toMatchInlineSnapshot(`
   "Unable to find entry point for custom tag <no-such-tag>. (test/fixtures/broken.marko:2:4)
     1 | <div>
   > 2 |   <no-such-tag/>
       |    ^^^^^^^^^^^ Unable to find entry point for custom tag <no-such-tag>.
     3 | </div>
     4 |"
  `);
});
