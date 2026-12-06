import { isBlacklisted } from "../core/blacklist.js";
import { classifyError } from "../core/diag/sanitize.js";
import type {
  BackgroundResponse,
  BookmarkListResponse,
  ContentMessage,
  HistoryListResponse,
  TabListResponse,
} from "../shared/messages.js";
import { getCorrelationId, isContentMessage } from "../shared/messages.js";
import { bgDiag, bootId, recordIncident } from "./diag.js";

declare const __E2E__: boolean;

/**
 * E2E-only fault injection: tests write `e2eFault` to storage.local to make
 * a given message type fail or respond late. Compiled out of normal builds.
 */
async function applyE2EFault(type: string): Promise<void> {
  const { e2eFault } = await browser.storage.local.get("e2eFault");
  const fault = e2eFault as
    | { type?: unknown; mode?: unknown; ms?: unknown }
    | undefined;
  if (!fault || fault.type !== type) return;
  if (fault.mode === "fail") throw new Error("e2e: injected failure");
  if (fault.mode === "delay" && typeof fault.ms === "number") {
    await new Promise((r) => setTimeout(r, fault.ms as number));
  }
}

function withE2EFault<T>(type: string, run: () => Promise<T>): Promise<T> {
  if (!__E2E__) return run();
  return applyE2EFault(type).then(run);
}

async function updateIcon(tabId: number, enabled: boolean): Promise<void> {
  const path = enabled ? "icons/enabled.svg" : "icons/disabled.svg";
  const title = enabled ? "vimimin (enabled)" : "vimimin (disabled)";
  await browser.action.setIcon({ path, tabId });
  await browser.action.setTitle({ title, tabId });
}

function storageKey(tabId: number): string {
  return `tab:${tabId}:enabled`;
}

async function getEnabled(
  tabId: number,
  url: string,
): Promise<BackgroundResponse> {
  const key = storageKey(tabId);
  const result = await browser.storage.session.get(key);
  if (key in result) {
    return { enabled: result[key] as boolean };
  }
  const data = await browser.storage.local.get("blacklist");
  const patterns = (data.blacklist as string[] | undefined) ?? [];
  return { enabled: !isBlacklisted(url, patterns) };
}

async function toggleEnabled(
  tabId: number,
  url: string,
): Promise<BackgroundResponse> {
  const current = await getEnabled(tabId, url);
  const next = !current.enabled;
  await browser.storage.session.set({ [storageKey(tabId)]: next });
  return { enabled: next };
}

async function tabNext(): Promise<void> {
  const tabs = await browser.tabs.query({ currentWindow: true });
  const current = tabs.findIndex((t) => t.active);
  const next = tabs[(current + 1) % tabs.length];
  if (next?.id !== undefined) {
    await browser.tabs.update(next.id, { active: true });
  }
}

async function tabPrev(): Promise<void> {
  const tabs = await browser.tabs.query({ currentWindow: true });
  const current = tabs.findIndex((t) => t.active);
  const prev = tabs[(current - 1 + tabs.length) % tabs.length];
  if (prev?.id !== undefined) {
    await browser.tabs.update(prev.id, { active: true });
  }
}

async function tabClose(tabId: number): Promise<void> {
  await browser.tabs.remove(tabId);
}

async function tabRestore(): Promise<void> {
  await browser.sessions.restore();
}

async function tabFirst(): Promise<void> {
  const tabs = await browser.tabs.query({ currentWindow: true });
  const first = tabs[0];
  if (first?.id !== undefined) {
    await browser.tabs.update(first.id, { active: true });
  }
}

async function tabLast(): Promise<void> {
  const tabs = await browser.tabs.query({ currentWindow: true });
  const last = tabs[tabs.length - 1];
  if (last?.id !== undefined) {
    await browser.tabs.update(last.id, { active: true });
  }
}

async function tabList(): Promise<TabListResponse> {
  const tabs = await browser.tabs.query({ currentWindow: true });
  return {
    tabs: tabs
      .filter((t) => t.id !== undefined)
      .map((t) => ({
        id: t.id as number,
        title: t.title ?? "",
        url: t.url ?? "",
        active: t.active ?? false,
      })),
  };
}

async function tabSwitch(tabId: number): Promise<void> {
  await browser.tabs.update(tabId, { active: true });
}

async function tabOpen(url: string): Promise<void> {
  await browser.tabs.create({ url, active: false });
}

async function bookmarkToggle(url: string, title: string): Promise<void> {
  const nodes = await browser.bookmarks.search({ url });
  const existing = nodes.find((n) => n.url === url);
  if (existing) {
    await browser.bookmarks.remove(existing.id);
  } else {
    await browser.bookmarks.create({ title, url });
  }
}

async function bookmarkList(): Promise<BookmarkListResponse> {
  const nodes = await browser.bookmarks.search({});
  return {
    bookmarks: nodes
      .filter((n) => n.url)
      .map((n) => ({ title: n.title, url: n.url as string })),
  };
}

async function historyList(): Promise<HistoryListResponse> {
  const items = await browser.history.search({
    text: "",
    maxResults: 1000,
    startTime: 0,
  });
  return {
    history: items
      .filter((h) => h.url)
      .map((h) => ({ title: h.title ?? "", url: h.url as string })),
  };
}

bgDiag.record("background.started", { reason: "wake" });

browser.runtime.onStartup.addListener(() => {
  bgDiag.record("background.started", { reason: "startup" });
});

browser.runtime.onInstalled.addListener(({ reason }) => {
  bgDiag.record("background.started", {
    reason: reason === "install" || reason === "update" ? reason : "other",
  });
});

browser.runtime.onSuspend.addListener(() => {
  bgDiag.record("background.suspend");
  void bgDiag.flush();
});

self.addEventListener("error", (e) => {
  bgDiag.record("background.error", {
    source: "error",
    ...classifyError((e as ErrorEvent).error),
  });
});

self.addEventListener("unhandledrejection", (e) => {
  bgDiag.record("background.error", {
    source: "unhandledrejection",
    ...classifyError((e as PromiseRejectionEvent).reason),
  });
});

browser.commands.onCommand.addListener((command, tab) => {
  if (command === "record-incident") {
    void recordIncident({ trigger: "manual", tabId: tab?.id });
  }
});

browser.runtime.onMessage.addListener((message, sender) => {
  if (!isContentMessage(message)) return;
  const result = handleMessage(message, sender);
  // Never record activity of private windows.
  if (result === undefined || sender.tab?.incognito) return result;
  const corr = getCorrelationId(message);
  const opts = corr ? { corr } : {};
  const startedAt = performance.now();
  return result.then(
    (value) => {
      bgDiag.record(
        "message.handled",
        {
          msgType: message.type,
          durMs: performance.now() - startedAt,
          ok: true,
        },
        opts,
      );
      return value;
    },
    (e: unknown) => {
      bgDiag.record(
        "message.handled",
        {
          msgType: message.type,
          durMs: performance.now() - startedAt,
          ok: false,
          ...classifyError(e),
        },
        opts,
      );
      throw e;
    },
  );
});

function handleMessage(
  message: ContentMessage,
  sender: browser.runtime.MessageSender,
): Promise<unknown> | undefined {
  const tabId = sender.tab?.id;
  const url = sender.tab?.url ?? "";

  switch (message.type) {
    case "get-enabled":
      if (tabId === undefined) return;
      return getEnabled(tabId, url).then(async (res) => {
        await updateIcon(tabId, res.enabled);
        return { ...res, tabId, frameId: sender.frameId, bootId };
      });
    case "toggle-enabled":
      if (tabId === undefined) return;
      return toggleEnabled(tabId, url).then(async (res) => {
        await updateIcon(tabId, res.enabled);
        return res;
      });
    case "tab-next":
      return tabNext() as Promise<unknown>;
    case "tab-prev":
      return tabPrev() as Promise<unknown>;
    case "tab-close": {
      const closeId = message.tabId ?? tabId;
      if (closeId === undefined) return;
      return tabClose(closeId) as Promise<unknown>;
    }
    case "tab-restore":
      return tabRestore() as Promise<unknown>;
    case "tab-first":
      return tabFirst() as Promise<unknown>;
    case "tab-last":
      return tabLast() as Promise<unknown>;
    case "tab-list":
      return withE2EFault("tab-list", tabList);
    case "tab-switch":
      return tabSwitch(message.tabId) as Promise<unknown>;
    case "tab-open":
      return tabOpen(message.url) as Promise<unknown>;
    case "bookmark-list":
      return withE2EFault("bookmark-list", bookmarkList);
    case "bookmark-toggle": {
      const toggleUrl = sender.tab?.url;
      const toggleTitle = sender.tab?.title ?? "";
      if (!toggleUrl) return;
      return bookmarkToggle(toggleUrl, toggleTitle) as Promise<unknown>;
    }
    case "history-list":
      return withE2EFault("history-list", historyList);
    case "diag-auto-incident":
      if (tabId === undefined) return;
      return recordIncident({ trigger: "auto", rule: message.rule, tabId });
    case "diag-record":
      if (message.trigger === "retroactive") {
        return recordIncident({
          trigger: "retroactive",
          windowMin: message.minutes,
        });
      }
      // Manual recording is triggered by the commands shortcut; the message
      // form exists only so that E2E tests can trigger it.
      if (!__E2E__ || tabId === undefined) return;
      return recordIncident({ trigger: "manual", tabId });
  }
}

browser.tabs.onRemoved.addListener((tabId) => {
  browser.storage.session.remove(storageKey(tabId));
});

browser.action.onClicked.addListener(async (tab) => {
  if (tab.id === undefined) return;
  const url = tab.url ?? "";
  const res = await toggleEnabled(tab.id, url);
  await updateIcon(tab.id, res.enabled);
  await browser.tabs
    .sendMessage(tab.id, { type: "set-enabled", enabled: res.enabled })
    .catch((e: unknown) => {
      // Expected on pages where content scripts cannot run.
      if (tab.incognito) return;
      bgDiag.record("message.failed", {
        msgType: "set-enabled",
        ...classifyError(e),
      });
    });
});

browser.tabs.onActivated.addListener(async ({ tabId }) => {
  const key = storageKey(tabId);
  const result = await browser.storage.session.get(key);
  const enabled = key in result ? (result[key] as boolean) : true;
  await updateIcon(tabId, enabled);
});
