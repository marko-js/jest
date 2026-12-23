import StyleModule from "./fixtures/style-module.marko";
import Example from "./fixtures/example.marko";
import Mockable from "./fixtures/mockable.marko";
import Project from "./fixtures/project/index.marko";
import StyledInline from "./fixtures/styled-inline.marko";
import StyledExternal from "./fixtures/styled-external.marko";
import TagsCounter from "./fixtures/tags-counter.marko";

afterEach(() => {
  document.body.innerHTML = "";
});

test("works in the browser", async () => {
  const result = await Example.render({});
  result.appendTo(document.body).getComponent();
  expect(document.body.innerHTML).toMatchInlineSnapshot(
    `"<div>Hello World</div>"`,
  );
});

jest.mock("./fixtures/mockable.marko");
test("can be mocked", async () => {
  const result = await Mockable.render({});
  result.appendTo(document.body).getComponent();
  expect(document.body.innerHTML).toMatchInlineSnapshot(
    `"<div>Hello Mocked</div>"`,
  );
});

test("transforms templates and their styles in node_modules", async () => {
  const result = await Project.render({});
  result.appendTo(document.body).getComponent();
  expect(document.body.innerHTML).toMatchInlineSnapshot(
    `"<div class="direct"><div class="indirect">Hello World</div></div>"`,
  );

  expect(
    getComputedStyle(document.querySelector(".indirect")!).color,
  ).toMatchInlineSnapshot(`"rgb(0, 0, 255)"`);
});

test("includes inline styles in jsdom", async () => {
  const result = await StyledInline.render({});
  result.appendTo(document.body).getComponent();
  expect(document.body.innerHTML).toMatchInlineSnapshot(
    `"<div class="inline">Hello world</div>"`,
  );

  expect(
    getComputedStyle(document.body.firstElementChild!).color,
  ).toMatchInlineSnapshot(`"rgb(0, 128, 0)"`);
});

test("includes external styles in jsdom", async () => {
  const result = await StyledExternal.render({});
  result.appendTo(document.body).getComponent();
  expect(document.body.innerHTML).toMatchInlineSnapshot(
    `"<div class="external">Hello world</div>"`,
  );

  expect(
    getComputedStyle(document.body.firstElementChild!).color,
  ).toMatchInlineSnapshot(`"rgb(0, 0, 255)"`);
});

test("mounts a Tags API template with its styles in jsdom", async () => {
  TagsCounter.mount({}, document.body);
  const button = document.body.querySelector("button")!;
  button.click();
  await new Promise((resolve) => setTimeout(resolve));
  expect(document.body.innerHTML).toMatchInlineSnapshot(
    `"<button class="tags">1</button>"`,
  );
  expect(getComputedStyle(button).color).toMatchInlineSnapshot(
    `"rgb(255, 0, 0)"`,
  );
});

test("uses the exports of an inline CSS module", () => {
  StyleModule.mount({}, document.body);
  const div = document.body.firstElementChild!;
  expect(div.className).toBeTruthy();
  expect(getComputedStyle(div).color).toEqual("rgb(255, 0, 0)");
});
