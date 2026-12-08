import type { Page } from "@playwright/test";
import { isObject } from "../src/shared/guards.js";
import {
  expect,
  getDiagnostics,
  openFixture,
  recordIncident,
  setStorageItems,
  test,
} from "./helpers/extension.js";

type Ev = {
  type: string;
  f: Record<string, unknown>;
  count?: number;
};
type Log = {
  meta: Record<string, unknown>;
  events: Ev[];
  pinned: Ev[];
};
type IncidentJson = {
  trigger: string;
  snapshot: { status: string; state?: Record<string, unknown> };
  logs: {
    content: (Log & { key: string; focusTab: boolean })[];
    background: Log[];
  };
};

function isLog(value: unknown): value is Log {
  return (
    isObject(value) &&
    isObject(value.meta) &&
    Array.isArray(value.events) &&
    Array.isArray(value.pinned)
  );
}

function isIncident(value: unknown): value is IncidentJson {
  return (
    isObject(value) &&
    typeof value.trigger === "string" &&
    isObject(value.snapshot) &&
    isObject(value.logs)
  );
}

function toLog(value: unknown): Log {
  if (!isLog(value)) {
    throw new Error("not a diagnostics log");
  }
  return value;
}

async function ownLog(page: Page): Promise<Log> {
  const { data, inst } = await getDiagnostics(page);
  return toLog(data[inst]);
}

async function incidents(
  page: Page,
  trigger?: string,
): Promise<IncidentJson[]> {
  const { data } = await getDiagnostics(page);
  return Object.entries(data)
    .filter(([k]) => k.startsWith("diag:inc:"))
    .map(([, v]) => v)
    .filter(isIncident)
    .filter((i) => trigger === undefined || i.trigger === trigger);
}

test.describe("diagnostics", () => {
  test("records a successful scroll with its observed effect", async ({
    page,
  }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("j");
    await expect
      .poll(async () =>
        (await ownLog(page)).events.find(
          (e) => e.type === "command" && e.f.action === "scroll-down",
        ),
      )
      .toMatchObject({ f: { effect: "moved", rootScrollable: true } });
  });

  test("distinguishes ignored and unmatched input without key characters", async ({
    page,
  }) => {
    await openFixture(page, "scroll-test.html");
    await page.click("#text-input");
    await page.keyboard.type("Qz7SecretKq");
    await page.keyboard.press("Escape");
    await page.keyboard.press("z");

    const log = await ownLog(page);
    const ignored = log.events.find((e) => e.type === "input.ignored");
    expect(ignored?.f).toEqual({ reason: "insert", mode: "insert" });
    expect(ignored?.count).toBeGreaterThanOrEqual(10);
    const unmatched = log.events.find((e) => e.type === "binding.unmatched");
    expect(unmatched?.f).toEqual({ seqLen: 1, mode: "normal" });

    const all = JSON.stringify((await getDiagnostics(page)).data);
    expect(all).not.toContain("Qz7");
    expect(all).not.toContain("Secret");
    expect(all).not.toContain("localhost");
    expect(all).not.toContain("scroll-test");
  });

  test("records hint mode with its target count", async ({ page }) => {
    await openFixture(page, "hint-test.html");
    await page.keyboard.press("f");
    await page.keyboard.press("Escape");
    const log = await ownLog(page);
    const hint = log.events.find((e) => e.type === "command");
    expect(hint?.f).toMatchObject({ action: "hint-click", effect: "shown" });
    expect(hint?.f.targetCount).toBeGreaterThan(0);
  });

  test("keeps the previous document's log after navigation", async ({
    page,
  }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("j");
    const first = await getDiagnostics(page);
    await openFixture(page, "hint-test.html");
    const { data, inst } = await getDiagnostics(page);
    expect(inst).not.toBe(first.inst);
    expect(data[first.inst]).toBeDefined();
    const before = toLog(data[first.inst]);
    const after = toLog(data[inst]);
    expect(before.meta.tabId).toBe(after.meta.tabId);
  });

  test("manual record includes logs of other recent tabs", async ({
    page,
    extensionContext,
  }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("j");
    const firstKey = (await getDiagnostics(page)).inst;

    const [page2] = await Promise.all([
      extensionContext.waitForEvent("page"),
      page.evaluate(() =>
        window.open("http://localhost:8932/hint-test.html", "_blank"),
      ),
    ]);
    await page2.waitForSelector("html[data-vimimin-loaded]");

    const result = await recordIncident(page2, "manual");
    expect(result.status).toBe("ok");

    const [inc] = await incidents(page2, "manual");
    expect(inc?.snapshot.status).toBe("ok");
    expect(inc?.snapshot.state?.mode).toBe("normal");
    const other = inc?.logs.content.find((l) => l.key === firstKey);
    expect(other?.focusTab).toBe(false);
    expect(inc?.logs.content.some((l) => l.focusTab)).toBe(true);
    await page2.close();
  });

  test("records why keys are ignored in a stuck state", async ({ page }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("t");
    const finder = page.locator("#vimimin-tab-finder");
    await expect(finder).toBeVisible();
    await page.evaluate(() =>
      document.getElementById("vimimin-tab-finder")?.remove(),
    );
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("j");
    }

    await page.keyboard.press("Escape");
    await page.keyboard.press("j");
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);
    const log = await ownLog(page);
    const stuck = log.events.find((e) => e.type === "input.ignored");
    expect(stuck).toMatchObject({
      f: { reason: "search-no-ui", mode: "search" },
      count: 5,
    });
    expect(log.pinned).toContainEqual(stuck);
  });

  test("typing into the finder is not recorded as ignored input", async ({
    page,
  }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("t");
    await expect(page.locator("#vimimin-tab-finder input")).toBeFocused();
    await page.keyboard.type("abc");
    await page.keyboard.press("Escape");
    const log = await ownLog(page);
    expect(log.events.some((e) => e.type === "input.ignored")).toBe(false);
  });

  test("retroactive record needs no snapshot", async ({ page }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("j");
    await getDiagnostics(page);
    const result = await recordIncident(page, "retroactive");
    expect(result.status).toBe("ok");
    const [inc] = await incidents(page, "retroactive");
    expect(inc?.snapshot.status).toBe("unsupported");
    expect(inc?.logs.content.length).toBeGreaterThan(0);
  });

  test("records an invalid user config", async ({ page }) => {
    await openFixture(page, "scroll-test.html");
    await setStorageItems(page, { userConfig: { keymap: [] } });
    await openFixture(page, "scroll-test.html");
    const log = await ownLog(page);
    await setStorageItems(page, { userConfig: {} });
    expect(
      log.events.find((e) => e.type === "content.initialized")?.f,
    ).toMatchObject({ configLoaded: true, configIssues: 1 });
  });
});
