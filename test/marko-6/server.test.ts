import Plain from "./components/plain.marko";
import Page from "./page.marko";

jest.mock("./tags/site-header.marko");

test("renders a template with a mocked tag", async () => {
  const html = await Page.render({});
  expect(
    html.replace(/<script>.*<\/script>|<!--.*?-->/gs, ""),
  ).toMatchInlineSnapshot(
    `"<h1>Mocked <!>Clicked 0</h1><button class=count>0</button>"`,
  );
});

// Marko 5 takes one in `components` for the Class API, which renders to an object.
test("compiles any template with the Tags API", async () => {
  expect(await Plain.render({ text: "Hello" })).toBe("<p>Hello</p>");
});
