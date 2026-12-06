import { expect, openFixture, test } from "./helpers/extension.js";

test.describe("search mode tests", () => {
  test.beforeEach(async ({ page }) => {
    await openFixture(page, "search-test.html");
  });

  test("/ opens search bar", async ({ page }) => {
    await page.keyboard.press("/");
    const searchBar = page.locator("#vimimin-search-bar");
    await expect(searchBar).toBeVisible();
  });

  test("search bar input is focused", async ({ page }) => {
    await page.keyboard.press("/");
    const input = page.locator("#vimimin-search-bar input");
    await expect(input).toBeFocused();
  });

  test("typing fox highlights 3 matches", async ({ page }) => {
    await page.keyboard.press("/");
    const input = page.locator("#vimimin-search-bar input");
    await input.pressSequentially("fox");
    const marks = page.locator("mark");
    await expect(marks).toHaveCount(3);
  });

  test("counter shows 1/3 after search", async ({ page }) => {
    await page.keyboard.press("/");
    const input = page.locator("#vimimin-search-bar input");
    await input.pressSequentially("fox");
    const counter = page.locator("#vimimin-search-bar span:last-child");
    await expect(counter).toHaveText("1/3");
  });

  test("Enter advances counter to 2/3", async ({ page }) => {
    await page.keyboard.press("/");
    const input = page.locator("#vimimin-search-bar input");
    await input.pressSequentially("fox");
    await page.keyboard.press("Enter");
    const counter = page.locator("#vimimin-search-bar span:last-child");
    await expect(counter).toHaveText("2/3");
  });

  test("Shift+Enter wraps counter to 3/3", async ({ page }) => {
    await page.keyboard.press("/");
    const input = page.locator("#vimimin-search-bar input");
    await input.pressSequentially("fox");
    // We're at 1/3, Shift+Enter goes prev → wraps to 3/3
    await page.keyboard.press("Shift+Enter");
    const counter = page.locator("#vimimin-search-bar span:last-child");
    await expect(counter).toHaveText("3/3");
  });

  test("Escape closes search bar and removes highlights", async ({ page }) => {
    await page.keyboard.press("/");
    const input = page.locator("#vimimin-search-bar input");
    await input.pressSequentially("fox");
    await page.keyboard.press("Escape");
    const searchBar = page.locator("#vimimin-search-bar");
    await expect(searchBar).not.toBeAttached();
    const marks = page.locator("mark");
    await expect(marks).toHaveCount(0);
  });

  test("after closing search, j scrolls (normal mode)", async ({ page }) => {
    await page.keyboard.press("/");
    const input = page.locator("#vimimin-search-bar input");
    await input.pressSequentially("fox");
    await page.keyboard.press("Escape");
    await page.keyboard.press("j");
    const scrollY = await page.evaluate(() => window.scrollY);
    expect(scrollY).toBeGreaterThan(0);
  });

  test("empty query produces no highlights", async ({ page }) => {
    await page.keyboard.press("/");
    const marks = page.locator("mark");
    await expect(marks).toHaveCount(0);
  });

  test("no-match query shows empty counter", async ({ page }) => {
    await page.keyboard.press("/");
    const input = page.locator("#vimimin-search-bar input");
    await input.pressSequentially("zzzznotfound");
    const counter = page.locator("#vimimin-search-bar span:last-child");
    await expect(counter).toHaveText("");
  });

  test("search excludes text in hidden elements", async ({ page }) => {
    const hiddenCount = await page.locator(".hidden-text").count();
    expect(hiddenCount).toBe(3);

    await page.keyboard.press("/");
    const input = page.locator("#vimimin-search-bar input");
    await input.pressSequentially("fox");
    const marks = page.locator("mark");
    await expect(marks).toHaveCount(3);
  });

  test("clicking outside search bar closes it", async ({ page }) => {
    await page.keyboard.press("/");
    const input = page.locator("#vimimin-search-bar input");
    await input.pressSequentially("fox");

    await page.click("p");

    const searchBar = page.locator("#vimimin-search-bar");
    await expect(searchBar).not.toBeAttached();
    const marks = page.locator("mark");
    await expect(marks).toHaveCount(0);
  });

  test("can reopen search with / after clicking outside", async ({ page }) => {
    await page.keyboard.press("/");
    const input = page.locator("#vimimin-search-bar input");
    await input.pressSequentially("fox");

    await page.click("p");
    await expect(page.locator("#vimimin-search-bar")).not.toBeAttached();

    await page.keyboard.press("/");
    await expect(page.locator("#vimimin-search-bar")).toBeVisible();
  });

  test("n and N move between matches of the last search after closing", async ({
    page,
  }) => {
    const current = () =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("mark")).findIndex((m) =>
          m.classList.contains("vimimin-search-current"),
        ),
      );
    await page.keyboard.press("/");
    await page.locator("#vimimin-search-bar input").pressSequentially("fox");
    await page.keyboard.press("Escape");
    await expect(page.locator("mark")).toHaveCount(0);

    await page.keyboard.press("n");
    await expect(page.locator("mark")).toHaveCount(3);
    expect(await current()).toBe(0);
    await page.keyboard.press("n");
    expect(await current()).toBe(1);
    await page.keyboard.press("N");
    expect(await current()).toBe(0);
    await page.keyboard.press("N");
    expect(await current()).toBe(2);
  });

  test("Escape clears highlights left by n", async ({ page }) => {
    await page.keyboard.press("/");
    await page.locator("#vimimin-search-bar input").pressSequentially("fox");
    await page.keyboard.press("Escape");
    await page.keyboard.press("n");
    await expect(page.locator("mark")).toHaveCount(3);
    await page.keyboard.press("Escape");
    await expect(page.locator("mark")).toHaveCount(0);
    await page.keyboard.press("j");
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);
  });

  test("n without a previous search does nothing", async ({ page }) => {
    await page.keyboard.press("n");
    await expect(page.locator("mark")).toHaveCount(0);
  });

  test("Enter that commits IME composition does not move to the next match", async ({
    page,
  }) => {
    await page.keyboard.press("/");
    await page.locator("#vimimin-search-bar input").pressSequentially("fox");
    await page.locator("#vimimin-search-bar input").dispatchEvent("keydown", {
      key: "Enter",
      isComposing: true,
    });
    await expect(
      page.locator("#vimimin-search-bar span:last-child"),
    ).toHaveText("1/3");
  });
});
