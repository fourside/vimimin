import {
  DiagRecorder,
  isStoredLog,
  type StoredLog,
} from "../core/diag/recorder.js";
import {
  BG_LOG_PREFIX,
  CONTENT_LOG_PREFIX,
  INCIDENT_PREFIX,
  type Incident,
  type IncidentTrigger,
  listLogs,
  parseSettings,
  SETTINGS_KEY,
  selectKeysToPrune,
} from "../core/diag/retention.js";
import {
  classifyError,
  classifyScheme,
  randomId,
} from "../core/diag/sanitize.js";
import { isObject } from "../shared/guards.js";

declare const __BUILD_ID__: string;

const bootId = randomId();

export const bgDiag = new DiagRecorder({
  ctx: "background",
  key: `${BG_LOG_PREFIX}${bootId}`,
  meta: {
    bootId,
    createdAt: Date.now(),
    extVersion: browser.runtime.getManifest().version,
    buildId: __BUILD_ID__,
  },
  storage: browser.storage.local,
});

let settingsChanged = false;

browser.storage.onChanged.addListener((changes, area) => {
  const change = changes[SETTINGS_KEY];
  if (area === "local" && change) {
    settingsChanged = true;
    bgDiag.setEnabled(parseSettings(change.newValue).enabled);
  }
});

const settingsLoaded = browser.storage.local.get(SETTINGS_KEY).then(
  (r) => {
    if (!settingsChanged) {
      bgDiag.setEnabled(parseSettings(r[SETTINGS_KEY]).enabled);
    }
  },
  () => {},
);

async function prune(): Promise<void> {
  const remove = selectKeysToPrune(await browser.storage.local.get(null));
  if (remove.length > 0) {
    await browser.storage.local.remove(remove);
  }
}

void settingsLoaded.then(prune).catch(() => {});

const SNAPSHOT_TIMEOUT_MS = 500;
const DEFAULT_WINDOW_MIN = 30;

type Status = "ok" | "partial" | "error" | "private" | "disabled";

async function snapshotContent(
  tabId: number,
): Promise<{ status: string; state?: unknown; log?: StoredLog }> {
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject("timeout"), SNAPSHOT_TIMEOUT_MS),
  );
  try {
    const res = await Promise.race([
      browser.tabs.sendMessage(
        tabId,
        { type: "diag-snapshot" },
        { frameId: 0 },
      ),
      timeout,
    ]);
    if (!isObject(res)) {
      return { status: "ok" };
    }
    return {
      status: "ok",
      state: res.state,
      log: isStoredLog(res.log) ? res.log : undefined,
    };
  } catch (e) {
    if (e === "timeout") {
      return { status: "timeout" };
    }
    const { errCode } = classifyError(e);
    return { status: errCode === "no-receiver" ? errCode : "error" };
  }
}

async function hostPermission(
  url: string | undefined,
): Promise<boolean | null> {
  try {
    const { protocol, origin } = new URL(url ?? "");
    if (protocol !== "http:" && protocol !== "https:") {
      return null;
    }
    return await browser.permissions.contains({ origins: [`${origin}/*`] });
  } catch {
    return null;
  }
}

async function environment(tab: browser.tabs.Tab | undefined) {
  const [info, platform] = await Promise.all([
    browser.runtime.getBrowserInfo().catch(() => null),
    browser.runtime.getPlatformInfo().catch(() => null),
  ]);
  return {
    extVersion: browser.runtime.getManifest().version,
    buildId: __BUILD_ID__,
    browser: info ? `${info.name} ${info.version}` : null,
    os: platform?.os ?? null,
    tab: tab && {
      scheme: classifyScheme(tab.url),
      status: tab.status ?? null,
      discarded: tab.discarded ?? null,
      hostPermission: await hostPermission(tab.url),
    },
  };
}

async function recordIncidentNow(
  trigger: IncidentTrigger,
  tabId: number | undefined,
  minutes = DEFAULT_WINDOW_MIN,
): Promise<Status> {
  await settingsLoaded;
  if (!bgDiag.isEnabled()) {
    return "disabled";
  }
  const tab =
    tabId === undefined
      ? undefined
      : await browser.tabs.get(tabId).catch(() => undefined);
  if (tab?.incognito) {
    return "private";
  }

  const now = Date.now();
  const { log: contentLog, ...snapshot } =
    tabId === undefined
      ? { status: "unsupported", log: undefined }
      : await snapshotContent(tabId);

  await bgDiag.flush();
  const dump = await browser.storage.local.get(null);
  if (contentLog && typeof contentLog.meta?.inst === "string") {
    dump[`${CONTENT_LOG_PREFIX}${contentLog.meta.inst}`] = contentLog;
  }
  const fromT = now - minutes * 60 * 1000;
  const inWindow = (prefix: string) =>
    listLogs(dump, prefix).filter((e) => e.log.meta.updatedAt >= fromT);

  const id = `${now.toString(36)}-${randomId(4)}`;
  const incident: Incident = {
    id,
    createdAt: now,
    trigger,
    window: { fromT, toT: now },
    env: await environment(tab),
    snapshot,
    logs: {
      content: inWindow(CONTENT_LOG_PREFIX).map(({ key, log }) => ({
        key,
        ...log,
        focusTab: tabId !== undefined && log.meta.tabId === tabId,
      })),
      background: inWindow(BG_LOG_PREFIX).map(({ key, log }) => ({
        key,
        ...log,
      })),
    },
  };
  await browser.storage.local.set({ [`${INCIDENT_PREFIX}${id}`]: incident });
  await prune();
  return snapshot.status === "ok" || trigger === "retroactive"
    ? "ok"
    : "partial";
}

const BADGES: Record<Status, [string, string]> = {
  ok: ["OK", "#058b00"],
  partial: ["!", "#d76e00"],
  error: ["ERR", "#d70022"],
  private: ["PRV", "#737373"],
  disabled: ["OFF", "#737373"],
};

async function showBadge(tabId: number, status: Status): Promise<void> {
  const [text, color] = BADGES[status];
  await browser.action.setBadgeBackgroundColor({ color, tabId });
  await browser.action.setBadgeText({ text, tabId });
  setTimeout(() => {
    browser.action.setBadgeText({ text: "", tabId }).catch(() => {});
  }, 4000);
}

export async function recordIncident(
  trigger: IncidentTrigger,
  tabId?: number,
  minutes?: number,
): Promise<{ status: Status }> {
  const status = await recordIncidentNow(trigger, tabId, minutes).catch(
    (e: unknown) => {
      bgDiag.record("background.error", {
        source: "error",
        ...classifyError(e),
      });
      return "error" as const;
    },
  );
  if (tabId !== undefined) {
    await showBadge(tabId, status).catch(() => {});
  }
  return { status };
}
