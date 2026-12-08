import type { Page } from "@playwright/test";
import {
  expect,
  openFixture,
  setUserConfig,
  test,
} from "./helpers/extension.js";

async function scrollY(page: Page): Promise<number> {
  return page.evaluate(() => window.scrollY);
}

async function expectJScrolls(page: Page): Promise<void> {
  const before = await scrollY(page);
  await page.keyboard.press("j");
  await expect.poll(() => scrollY(page)).toBeGreaterThan(before);
}

test.describe("insert mode detection", () => {
  test.beforeEach(async ({ page }) => {
    await openFixture(page, "focus-test.html");
  });

  test("focused input removed from the page: j scrolls again", async ({
    page,
  }) => {
    await page.click("#text-input");
    await page.keyboard.press("j");
    expect(await scrollY(page)).toBe(0);
    await page.evaluate(() => document.getElementById("text-input")?.remove());
    await expectJScrolls(page);
  });

  for (const id of ["checkbox", "radio", "submit", "select"]) {
    test(`j scrolls while ${id} is focused`, async ({ page }) => {
      await page.focus(`#${id}`);
      await expectJScrolls(page);
    });
  }

  test("checkbox clicked with the mouse: j scrolls", async ({ page }) => {
    await page.click("#checkbox");
    await expectJScrolls(page);
  });

  test("typing in an open shadow DOM input is not intercepted", async ({
    page,
  }) => {
    const input = page.locator("#open-host input");
    await input.click();
    await page.keyboard.type("jk");
    await expect(input).toHaveValue("jk");
    expect(await scrollY(page)).toBe(0);
  });

  test("typing in a closed shadow DOM input is not intercepted", async ({
    page,
  }) => {
    await page.evaluate(() =>
      (
        window as unknown as { __closedInput: HTMLInputElement }
      ).__closedInput.focus(),
    );
    await page.keyboard.type("jk");
    const value = await page.evaluate(
      () =>
        (window as unknown as { __closedInput: HTMLInputElement }).__closedInput
          .value,
    );
    expect(value).toBe("jk");
    expect(await scrollY(page)).toBe(0);
  });

  test("Escape in a shadow DOM input returns to normal mode", async ({
    page,
  }) => {
    await page.locator("#open-host input").click();
    await page.keyboard.press("Escape");
    await expectJScrolls(page);
  });
});

test.describe("modifier keys", () => {
  test.afterEach(async ({ page }) => {
    await setUserConfig(page, {});
  });

  test("sequence with a shifted key (g T) resolves", async ({ page }) => {
    await openFixture(page, "focus-test.html");
    await setUserConfig(page, {
      keymap: { normal: { "g T": "scroll-to-bottom" } },
    });
    await openFixture(page, "focus-test.html");
    await page.keyboard.press("g");
    await page.keyboard.press("Shift+T");
    await expect.poll(() => scrollY(page)).toBeGreaterThan(1000);
  });

  test("sequence ending in $ (g $) resolves", async ({ page }) => {
    await openFixture(page, "focus-test.html");
    await setUserConfig(page, {
      keymap: { normal: { "g $": "scroll-to-bottom" } },
    });
    await openFixture(page, "focus-test.html");
    await page.keyboard.press("g");
    await page.keyboard.press("Shift+Digit4");
    await expect.poll(() => scrollY(page)).toBeGreaterThan(1000);
  });

  for (const combo of ["Alt+j", "Meta+j"]) {
    test(`${combo} is left to the page and the browser`, async ({ page }) => {
      await openFixture(page, "focus-test.html");
      await page.evaluate(() => {
        const seen: boolean[] = [];
        Object.defineProperty(window, "__prevented", { value: seen });
        window.addEventListener("keydown", (e) => {
          if (e.key === "j") {
            seen.push(e.defaultPrevented);
          }
        });
      });
      await page.keyboard.press(combo);
      const prevented = await page.evaluate(
        () => (window as unknown as { __prevented: boolean[] }).__prevented,
      );
      expect(prevented).toEqual([false]);
      expect(await scrollY(page)).toBe(0);
    });
  }
});

test.describe("LDRize", () => {
  test.beforeEach(async ({ page }) => {
    await openFixture(page, "ldrize-test.html");
    await setUserConfig(page, {
      siteinfo: [{ pattern: "localhost", selector: "article" }],
    });
    await openFixture(page, "ldrize-test.html");
  });

  test.afterEach(async ({ page }) => {
    await setUserConfig(page, {});
  });

  async function centered(page: Page): Promise<number> {
    return page.evaluate(() => {
      const mid = window.innerHeight / 2;
      let best = -1;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const a of document.querySelectorAll<HTMLElement>("article")) {
        const r = a.getBoundingClientRect();
        const dist = Math.abs(r.top + r.height / 2 - mid);
        if (dist < bestDist) {
          bestDist = dist;
          best = Number(a.dataset.index);
        }
      }
      return best;
    });
  }

  test("j moves to the next item each time", async ({ page }) => {
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("j");
    }
    const start = await centered(page);
    expect(await scrollY(page)).toBeGreaterThan(0);
    for (let i = 1; i <= 3; i++) {
      await page.keyboard.press("j");
      expect(await centered(page)).toBe(start + i);
    }
  });

  test("k moves to the previous item each time", async ({ page }) => {
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("j");
    }
    const start = await centered(page);
    for (let i = 1; i <= 3; i++) {
      await page.keyboard.press("k");
      expect(await centered(page)).toBe(start - i);
    }
  });
});
