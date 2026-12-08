import type { BrowserContext, Page } from "@playwright/test";
import { expect, openFixture, test } from "./helpers/extension.js";

async function openFinderWithTwoTabs(
  page: Page,
  extensionContext: BrowserContext,
) {
  await openFixture(page, "scroll-test.html");
  const [page2] = await Promise.all([
    extensionContext.waitForEvent("page"),
    page.evaluate(() =>
      window.open("http://localhost:8932/search-test.html", "_blank"),
    ),
  ]);
  await page2.waitForSelector("html[data-vimimin-loaded]", { timeout: 5000 });
  await page2.keyboard.press("t");
  const items = page2.locator("#vimimin-tab-finder ul li");
  await expect(items.nth(1)).toBeVisible();
  return { page2, items };
}

test.describe("tab-finder tests", () => {
  test("b opens tab-finder modal", async ({ page }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("t");
    const finder = page.locator("#vimimin-tab-finder");
    await expect(finder).toBeVisible();
  });

  test("tab-finder input is focused", async ({ page }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("t");
    const input = page.locator("#vimimin-tab-finder input");
    await expect(input).toBeFocused();
  });

  test("tab-finder lists at least one tab", async ({ page }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("t");
    const items = page.locator("#vimimin-tab-finder ul li");
    await expect(items.first()).toBeVisible();
    expect(await items.count()).toBeGreaterThanOrEqual(1);
  });

  test("Escape closes tab-finder", async ({ page }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("t");
    const finder = page.locator("#vimimin-tab-finder");
    await expect(finder).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(finder).not.toBeAttached();
  });

  test("after closing tab-finder, j scrolls (normal mode)", async ({
    page,
  }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("t");
    await page.keyboard.press("Escape");
    await page.keyboard.press("j");
    const scrollY = await page.evaluate(() => window.scrollY);
    expect(scrollY).toBeGreaterThan(0);
  });

  test("tab-finder filters tabs by query", async ({
    page,
    extensionContext,
  }) => {
    const { page2, items } = await openFinderWithTwoTabs(
      page,
      extensionContext,
    );

    const input = page2.locator("#vimimin-tab-finder input");
    await input.fill("Scroll");
    await expect(items).toHaveCount(1);

    await page2.keyboard.press("Escape");
    await page2.close();
  });

  test("Ctrl+D closes selected tab and removes it from list", async ({
    page,
    extensionContext,
  }) => {
    const { page2, items } = await openFinderWithTwoTabs(
      page,
      extensionContext,
    );
    const countBefore = await items.count();

    await page2.keyboard.press("Control+d");
    await expect(items).toHaveCount(countBefore - 1);

    await page2.keyboard.press("Escape");
    await page2.close();
  });

  test("ArrowDown moves selection", async ({ page, extensionContext }) => {
    const { page2, items } = await openFinderWithTwoTabs(
      page,
      extensionContext,
    );

    await page2.keyboard.press("ArrowDown");

    const secondLi = items.nth(1);
    await expect(secondLi).toHaveCSS("border-left-color", "rgb(233, 69, 96)");

    await page2.keyboard.press("Escape");
    await page2.close();
  });

  test("Enter that commits IME composition does not select a tab", async ({
    page,
  }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("t");
    const input = page.locator("#vimimin-tab-finder input");
    await expect(input).toBeFocused();
    await input.dispatchEvent("keydown", { key: "Enter", isComposing: true });
    await page.waitForTimeout(100);
    await expect(page.locator("#vimimin-tab-finder")).toBeAttached();
  });
});
