import type { Page } from "@playwright/test";
import {
  expect,
  openFixture,
  setStorageItems,
  test,
} from "./helpers/extension.js";

async function jScrolls(page: Page): Promise<boolean> {
  const before = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("j");
  await page.waitForTimeout(150);
  return (await page.evaluate(() => window.scrollY)) > before;
}

test.describe("enabled state", () => {
  test.afterEach(async ({ page }) => {
    await setStorageItems(page, { e2eFault: null, blacklist: [] });
  });

  test("Shift+Escape before the initial state arrives stays in sync", async ({
    page,
  }) => {
    await openFixture(page, "scroll-test.html");
    await setStorageItems(page, {
      blacklist: ["localhost"],
      e2eFault: { type: "get-enabled", mode: "delay", ms: 1000 },
    });
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("Shift+Escape");
    await page.waitForTimeout(1500);
    await page.keyboard.press("Shift+Escape");
    expect(await jScrolls(page)).toBe(true);

    await setStorageItems(page, { e2eFault: null });
    await openFixture(page, "scroll-test.html");
    expect(await jScrolls(page)).toBe(true);
  });

  test("disabling before the initial state arrives is not overwritten by it", async ({
    page,
  }) => {
    await openFixture(page, "scroll-test.html");
    await setStorageItems(page, {
      e2eFault: { type: "get-enabled", mode: "delay", ms: 1000 },
    });
    await openFixture(page, "scroll-test.html");
    await page.evaluate(() =>
      window.postMessage({ type: "vimimin-e2e-toolbar-disable" }, "*"),
    );
    await page.waitForTimeout(1500);
    expect(await jScrolls(page)).toBe(false);
  });
});
