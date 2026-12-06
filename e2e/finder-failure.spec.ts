import {
  expect,
  openFixture,
  setStorageItems,
  test,
} from "./helpers/extension.js";

const FINDERS = [
  { key: "t", type: "tab-list" },
  { key: "b", type: "bookmark-list" },
  { key: "o", type: "history-list" },
] as const;

test.describe("finder failure handling", () => {
  test.afterEach(async ({ page }) => {
    await setStorageItems(page, { e2eFault: null });
  });

  for (const { key, type } of FINDERS) {
    test(`${key}: failed ${type} returns to normal mode`, async ({ page }) => {
      await openFixture(page, "scroll-test.html");
      await setStorageItems(page, { e2eFault: { type, mode: "fail" } });

      await page.keyboard.press(key);
      await expect
        .poll(async () => {
          await page.keyboard.press("j");
          return page.evaluate(() => window.scrollY);
        })
        .toBeGreaterThan(0);
      await expect(page.locator("#vimimin-tab-finder")).not.toBeAttached();
    });

    test(`${key}: late ${type} response after cancel does not open finder`, async ({
      page,
    }) => {
      await openFixture(page, "scroll-test.html");
      await setStorageItems(page, {
        e2eFault: { type, mode: "delay", ms: 1000 },
      });

      await page.keyboard.press(key);
      await page.keyboard.press("Shift+Escape");
      await page.waitForTimeout(1500);
      await expect(page.locator("#vimimin-tab-finder")).not.toBeAttached();

      await page.keyboard.press("Shift+Escape");
      await page.keyboard.press("j");
      await expect
        .poll(() => page.evaluate(() => window.scrollY))
        .toBeGreaterThan(0);
    });
  }

  test("Escape while the list is pending cancels the finder", async ({
    page,
  }) => {
    await openFixture(page, "scroll-test.html");
    await setStorageItems(page, {
      e2eFault: { type: "tab-list", mode: "delay", ms: 1000 },
    });

    await page.keyboard.press("t");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1500);
    await expect(page.locator("#vimimin-tab-finder")).not.toBeAttached();

    await page.keyboard.press("j");
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);
  });

  test("moving focus out of the finder returns to normal mode", async ({
    page,
  }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("t");
    const finder = page.locator("#vimimin-tab-finder");
    await expect(finder).toBeVisible();

    await page.mouse.click(10, 400);
    await expect(finder).not.toBeAttached();

    await page.keyboard.press("j");
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);
  });

  test("clicking inside the finder list keeps it open", async ({ page }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("t");
    const finder = page.locator("#vimimin-tab-finder");
    await expect(finder).toBeVisible();
    await page.locator("#vimimin-tab-finder ul").click();
    await page.waitForTimeout(100);
    await expect(finder).toBeAttached();
  });
});
