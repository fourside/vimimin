import { expect, openFixture, test } from "./helpers/extension.js";

test("p opens a URL copied on another origin in a new tab", async ({
  page,
  extensionContext,
}) => {
  await page.goto("http://127.0.0.1:8932/scroll-test.html");
  await page.waitForSelector("html[data-vimimin-loaded]");
  await page.keyboard.press("y");
  const copied = page.url();

  await openFixture(page, "scroll-test.html");
  const [opened] = await Promise.all([
    extensionContext.waitForEvent("page", { timeout: 5000 }),
    page.keyboard.press("p"),
  ]);
  await opened.waitForLoadState();
  expect(opened.url()).toBe(copied);
  await opened.close();
});
