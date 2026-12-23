import Page from "./page.marko";

jest.mock("./tags/site-header.marko");

afterEach(() => document.body.replaceChildren());

/** Waits for the message that ends an update, a frame after its microtask. */
async function updated() {
  await null;
  await new Promise((resolve) =>
    requestAnimationFrame(() => setTimeout(resolve)),
  );
}

test("mounts a template with its styles and a mocked tag", async () => {
  Page.mount({}, document.body);
  const button = document.body.querySelector("button")!;
  button.click();
  await new Promise((resolve) => setTimeout(resolve));
  expect(document.body.innerHTML).toMatchInlineSnapshot(
    `"<h1>Mocked Clicked 1</h1><button class="count">1</button>"`,
  );
  expect(getComputedStyle(button).color).toMatchInlineSnapshot(
    `"rgb(255, 0, 0)"`,
  );
});

test("updates again after a frame", async () => {
  Page.mount({}, document.body);
  const button = document.body.querySelector("button")!;
  for (const count of ["1", "2"]) {
    button.click();
    await updated();
    expect(button.textContent).toBe(count);
  }
});

test("updates with real timers again after fake ones", async () => {
  jest.useFakeTimers();
  Page.mount({}, document.body);
  const button = document.body.querySelector("button")!;
  button.click();
  jest.advanceTimersToNextFrame();
  expect(button.textContent).toBe("1");
  jest.runOnlyPendingTimers();
  jest.useRealTimers();

  button.click();
  await updated();
  expect(button.textContent).toBe("2");
});
