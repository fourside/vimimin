import type { Page } from "@playwright/test";
import { expect, openFixture, test } from "./helpers/extension.js";

async function toggleBookmark(page: Page): Promise<void> {
  await page.keyboard.press("a");
  await page.waitForTimeout(300);
}

async function expectBookmarkCount(page: Page, url: string, count: number) {
  await page.keyboard.press("b");
  const finder = page.locator("#vimimin-tab-finder");
  await expect(finder).toBeVisible();
  await finder.locator("input").fill(url);
  await expect(finder.locator("ul li")).toHaveCount(count);
  await page.keyboard.press("Escape");
  await expect(finder).not.toBeAttached();
}

test.describe("bookmark-toggle tests", () => {
  test("a adds bookmark, second a removes it", async ({ page }) => {
    await openFixture(page, "scroll-test.html");
    const pageUrl = page.url();

    await toggleBookmark(page);
    await expectBookmarkCount(page, pageUrl, 1);

    await toggleBookmark(page);
    await expectBookmarkCount(page, pageUrl, 0);
  });
});
