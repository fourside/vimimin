import type { Page } from "@playwright/test";
import {
  expect,
  getDiagnostics,
  openFixture,
  recordIncident,
  test,
} from "./helpers/extension.js";

type Ev = {
  type: string;
  f: Record<string, unknown>;
  count?: number;
  corr?: string;
};
type Log = {
  meta: Record<string, unknown>;
  events: Ev[];
  pinned: Ev[];
};
type IncidentJson = {
  trigger: string;
  rule?: string;
  snapshot: { content: { status: string; state?: Record<string, unknown> } };
  logs: {
    content: (Log & { key: string; focusTab: boolean })[];
    background: Log[];
  };
};

async function ownLog(page: Page): Promise<Log> {
  const { data, inst } = await getDiagnostics(page);
  return data[inst] as Log;
}

/** Incidents in storage. Storage is shared by tests in a worker. */
async function incidents(
  page: Page,
  trigger?: string,
): Promise<IncidentJson[]> {
  const { data } = await getDiagnostics(page);
  return Object.entries(data)
    .filter(([k]) => k.startsWith("diag:inc:"))
    .map(([, v]) => v as IncidentJson)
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
          (e) => e.type === "command.completed" && e.f.action === "scroll-down",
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

  test("links hint start and cancellation", async ({ page }) => {
    await openFixture(page, "hint-test.html");
    await page.keyboard.press("f");
    await page.keyboard.press("Escape");
    const log = await ownLog(page);
    const started = log.events.find((e) => e.type === "command.started");
    const completed = log.events.find((e) => e.type === "command.completed");
    expect(started?.f.action).toBe("hint-click");
    expect(started?.f.targetCount).toBeGreaterThan(0);
    expect(completed?.f.effect).toBe("cancelled");
    expect(completed?.corr).toBe(started?.corr);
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
    const before = data[first.inst] as Log;
    const after = data[inst] as Log;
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
    expect(inc?.snapshot.content.status).toBe("ok");
    expect(inc?.snapshot.content.state?.mode).toBe("normal");
    const other = inc?.logs.content.find((l) => l.key === firstKey);
    expect(other?.focusTab).toBe(false);
    expect(inc?.logs.content.some((l) => l.focusTab)).toBe(true);
    await page2.close();
  });

  test("detects a stuck state, records it once, and keeps it after recovery", async ({
    page,
  }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("t");
    const finder = page.locator("#vimimin-tab-finder");
    await expect(finder).toBeVisible();
    // A page script removes vimimin's UI: the finder session is left
    // without UI and search mode would swallow all keys.
    await page.evaluate(() =>
      document.getElementById("vimimin-tab-finder")?.remove(),
    );
    await page.waitForTimeout(3200);
    for (let i = 0; i < 5; i++) await page.keyboard.press("j");

    await expect
      .poll(async () => (await incidents(page, "auto")).length, {
        timeout: 5000,
      })
      .toBe(1);
    const [inc] = await incidents(page, "auto");
    expect(inc?.trigger).toBe("auto");
    expect(inc?.rule).toBe("search-session-without-ui");
    expect(inc?.snapshot.content.state?.mode).toBe("search");

    // Flailing then recovering does not erase how it started.
    await page.keyboard.press("Escape");
    await page.keyboard.press("j");
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);
    const log = await ownLog(page);
    expect(log.pinned.some((e) => e.type === "state.invariant_violated")).toBe(
      true,
    );
    expect(log.pinned.some((e) => e.type === "input.ignored")).toBe(true);
    expect(await incidents(page, "auto")).toHaveLength(1);
  });

  test("retroactive record needs no snapshot", async ({ page }) => {
    await openFixture(page, "scroll-test.html");
    await page.keyboard.press("j");
    await getDiagnostics(page);
    const result = await recordIncident(page, "retroactive");
    expect(result.status).toBe("ok");
    const [inc] = await incidents(page, "retroactive");
    expect(inc?.snapshot.content.status).toBe("unsupported");
    expect(inc?.logs.content.length).toBeGreaterThan(0);
  });
});
