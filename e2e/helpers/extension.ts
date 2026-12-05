import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type BrowserContext,
  test as base,
  expect,
  type Page,
} from "@playwright/test";
import { withExtension } from "playwright-webextext";

const extensionPath = new URL("../../dist/", import.meta.url).pathname;

export const test = base.extend<
  { page: Page },
  { extensionContext: BrowserContext }
>({
  extensionContext: [
    async ({ playwright }, use) => {
      const userDataDir = mkdtempSync(join(tmpdir(), "vimimin-e2e-"));
      const browserType = withExtension(playwright.firefox, extensionPath);
      const context = await browserType.launchPersistentContext(userDataDir, {
        headless: false,
      });
      await use(context);
      await context.close();
      rmSync(userDataDir, { recursive: true, force: true });
    },
    { scope: "worker" },
  ],
  page: async ({ extensionContext }, use) => {
    const page = await extensionContext.newPage();
    await use(page);
    await page.close();
  },
});

export { expect };

const BASE_URL = "http://localhost:8932";

export async function setUserConfig(page: Page, config: object): Promise<void> {
  await setStorageItems(page, { userConfig: config });
}

/**
 * Writes arbitrary keys to the extension's storage.local through the
 * E2E-only content-script bridge.
 */
export async function setStorageItems(
  page: Page,
  items: Record<string, unknown>,
): Promise<void> {
  await page.evaluate((i) => {
    return new Promise<void>((resolve) => {
      window.addEventListener("message", function handler(event: MessageEvent) {
        if (event.data?.type === "vimimin-e2e-storage-done") {
          window.removeEventListener("message", handler);
          resolve();
        }
      });
      window.postMessage({ type: "vimimin-e2e-set-storage", items: i }, "*");
    });
  }, items);
}

export async function openFixture(page: Page, fixture: string): Promise<void> {
  await page.goto(`${BASE_URL}/${fixture}`);
  await page.waitForSelector("html[data-vimimin-loaded]", { timeout: 5000 });
}

/** All diagnostic keys in storage.local, after flushing this page's log. */
export async function getDiagnostics(
  page: Page,
): Promise<{ data: Record<string, unknown>; inst: string }> {
  // `inst` is the storage key of this page's log.
  return page.evaluate(() => {
    return new Promise((resolve) => {
      window.addEventListener("message", function handler(event: MessageEvent) {
        if (event.data?.type === "vimimin-e2e-diag") {
          window.removeEventListener("message", handler);
          resolve({ data: event.data.data, inst: event.data.inst });
        }
      });
      window.postMessage({ type: "vimimin-e2e-get-diag" }, "*");
    });
  });
}

/** Ask the background to record an incident ("manual" or "retroactive"). */
export async function recordIncident(
  page: Page,
  trigger: "manual" | "retroactive",
): Promise<{ status: string; id?: string }> {
  return page.evaluate((t) => {
    return new Promise((resolve) => {
      window.addEventListener("message", function handler(event: MessageEvent) {
        if (event.data?.type === "vimimin-e2e-record-done") {
          window.removeEventListener("message", handler);
          resolve(event.data.result);
        }
      });
      window.postMessage({ type: "vimimin-e2e-record", trigger: t }, "*");
    });
  }, trigger);
}
