import type { Page } from "@playwright/test";
import {
  expect,
  openFixture,
  setUserConfig,
  test,
} from "./helpers/extension.js";

async function disableFromToolbar(page: Page): Promise<void> {
  await page.evaluate(() =>
    window.postMessage({ type: "vimimin-e2e-toolbar-disable" }, "*"),
  );
}

test.describe("disabling from the toolbar", () => {
  test.afterEach(async ({ page }) => {
    await setUserConfig(page, {});
  });

  test("closes an open hint overlay", async ({ page }) => {
    await openFixture(page, "hint-test.html");
    await page.keyboard.press("f");
    const container = page.locator("#vimimin-hint-container");
    await expect(container).toBeAttached();

    await disableFromToolbar(page);
    await expect(container).not.toBeAttached();
  });

  test("drops a pending key sequence", async ({ page }) => {
    await openFixture(page, "scroll-test.html");
    await setUserConfig(page, {
      keymap: { normal: { g: "scroll-to-bottom" } },
    });
    await openFixture(page, "scroll-test.html");

    await page.keyboard.press("g");
    await disableFromToolbar(page);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});
