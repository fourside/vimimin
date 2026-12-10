import { isBlacklisted } from "../core/blacklist.js";
import { classifyError } from "../core/diag/sanitize.js";
import { isObject } from "../shared/guards.js";
import type {
  BookmarkListResponse,
  ContentMessage,
  EnabledState,
  HistoryListResponse,
  TabListResponse,
} from "../shared/messages.js";
import { isContentMessage, isEnabledState } from "../shared/messages.js";
import { bgDiag, recordIncident } from "./diag.js";

declare const __E2E__: boolean;

async function applyE2EFault(type: string): Promise<void> {
  const { e2eFault } = await browser.storage.local.get("e2eFault");
  if (!isObject(e2eFault) || e2eFault.type !== type) {
    return;
  }
  if (e2eFault.mode === "fail") {
    throw new Error("e2e: injected failure");
  }
  const { ms } = e2eFault;
  if (e2eFault.mode === "delay" && typeof ms === "number") {
    await new Promise((r) => setTimeout(r, ms));
  }
}

function withE2EFault<T>(type: string, run: () => Promise<T>): Promise<T> {
  if (!__E2E__) {
    return run();
  }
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

const tabQueues = new Map<number, Promise<unknown>>();

function serialize<T>(tabId: number, run: () => Promise<T>): Promise<T> {
  const result = (tabQueues.get(tabId) ?? Promise.resolve()).then(run, run);
  const tail = result.catch(() => {});
  tabQueues.set(tabId, tail);
  void tail.then(() => {
    if (tabQueues.get(tabId) === tail) {
      tabQueues.delete(tabId);
    }
  });
  return result;
}

async function readState(tabId: number, url: string): Promise<EnabledState> {
  const key = storageKey(tabId);
  const stored = (await browser.storage.session.get(key))[key];
  if (isEnabledState(stored)) {
    return stored;
  }
  const { blacklist } = await browser.storage.local.get("blacklist");
  const patterns = Array.isArray(blacklist)
    ? blacklist.filter((p): p is string => typeof p === "string")
    : [];
  return { enabled: !isBlacklisted(url, patterns), version: 0 };
}

async function writeState(
  tabId: number,
  current: EnabledState,
  enabled: boolean,
): Promise<EnabledState> {
  const next = { enabled, version: current.version + 1 };
  await browser.storage.session.set({ [storageKey(tabId)]: next });
  await updateIcon(tabId, enabled);
  return next;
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
    tabs: tabs.flatMap((t) =>
      t.id === undefined
        ? []
        : [
            {
              id: t.id,
              title: t.title ?? "",
              url: t.url ?? "",
              active: t.active ?? false,
            },
          ],
    ),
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
    bookmarks: nodes.flatMap((n) =>
      n.url ? [{ title: n.title, url: n.url }] : [],
    ),
  };
}

async function historyList(): Promise<HistoryListResponse> {
  const items = await browser.history.search({
    text: "",
    maxResults: 1000,
    startTime: 0,
  });
  return {
    history: items.flatMap((h) =>
      h.url ? [{ title: h.title ?? "", url: h.url }] : [],
    ),
  };
}

bgDiag.record("background.started", { reason: "wake" });

browser.runtime.onStartup.addListener(() => {
  bgDiag.record("background.started", { reason: "startup" });
});

browser.runtime.onInstalled.addListener(({ reason }) => {
  bgDiag.record("background.started", { reason });
});

browser.runtime.onSuspend.addListener(() => {
  void bgDiag.flush();
});

self.addEventListener("error", (e) => {
  bgDiag.record("background.error", {
    source: "error",
    ...classifyError(e.error),
  });
});

self.addEventListener("unhandledrejection", (e) => {
  bgDiag.record("background.error", {
    source: "unhandledrejection",
    ...classifyError(e.reason),
  });
});

browser.commands.onCommand.addListener((command, tab) => {
  if (command === "record-incident") {
    void recordIncident("manual", tab?.id);
  }
});

browser.runtime.onMessage.addListener((message, sender) => {
  if (!isContentMessage(message)) {
    return;
  }
  return handleMessage(message, sender);
});

function handleMessage(
  message: ContentMessage,
  sender: browser.runtime.MessageSender,
): Promise<unknown> | undefined {
  const tabId = sender.tab?.id;
  const url = sender.tab?.url ?? "";

  switch (message.type) {
    case "get-enabled":
      if (tabId === undefined) {
        return;
      }
      return serialize(tabId, async () => {
        const state = await withE2EFault("get-enabled", () =>
          readState(tabId, url),
        );
        await updateIcon(tabId, state.enabled);
        return { ...state, tabId };
      });
    case "set-enabled": {
      if (tabId === undefined) {
        return;
      }
      const { enabled } = message;
      return serialize(tabId, async () =>
        writeState(tabId, await readState(tabId, url), enabled),
      );
    }
    case "tab-next":
      return tabNext();
    case "tab-prev":
      return tabPrev();
    case "tab-close": {
      const closeId = message.tabId ?? tabId;
      if (closeId === undefined) {
        return;
      }
      return tabClose(closeId);
    }
    case "tab-restore":
      return tabRestore();
    case "tab-first":
      return tabFirst();
    case "tab-last":
      return tabLast();
    case "tab-list":
      return withE2EFault("tab-list", tabList);
    case "tab-switch":
      return tabSwitch(message.tabId);
    case "tab-open":
      return tabOpen(message.url);
    case "bookmark-list":
      return withE2EFault("bookmark-list", bookmarkList);
    case "bookmark-toggle": {
      const toggleUrl = sender.tab?.url;
      const toggleTitle = sender.tab?.title ?? "";
      if (!toggleUrl) {
        return;
      }
      return bookmarkToggle(toggleUrl, toggleTitle);
    }
    case "history-list":
      return withE2EFault("history-list", historyList);
    case "diag-record":
      return message.minutes === undefined
        ? recordIncident("manual", tabId)
        : recordIncident("retroactive", undefined, message.minutes);
  }
}

browser.tabs.onRemoved.addListener((tabId) => {
  browser.storage.session.remove(storageKey(tabId));
});

browser.action.onClicked.addListener((tab) => {
  const tabId = tab.id;
  if (tabId === undefined) {
    return;
  }
  const url = tab.url ?? "";
  void serialize(tabId, async () => {
    const current = await readState(tabId, url);
    const next = await writeState(tabId, current, !current.enabled);
    browser.tabs
      .sendMessage(tabId, { type: "set-enabled", ...next })
      .catch(() => {});
  });
});

browser.tabs.onActivated.addListener(({ tabId }) => {
  void serialize(tabId, async () => {
    const tab = await browser.tabs.get(tabId);
    const { enabled } = await readState(tabId, tab.url ?? "");
    await updateIcon(tabId, enabled);
  }).catch(() => {});
});
