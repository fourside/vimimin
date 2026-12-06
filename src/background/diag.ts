import { DiagRecorder, type StoredLog } from "../core/diag/recorder.js";
import {
  type AutoHistory,
  BG_LOG_PREFIX,
  CONTENT_LOG_PREFIX,
  checkAutoIncident,
  fitIncident,
  INCIDENT_PREFIX,
  type Incident,
  type IncidentTrigger,
  listLogs,
  parseSettings,
  SETTINGS_KEY,
  type SectionStatus,
  selectKeysToPrune,
  selectLogsInWindow,
} from "../core/diag/retention.js";
import { classifyError, classifyUrl, randomId } from "../core/diag/sanitize.js";
import { FOCUS_KINDS } from "../core/diag/schema.js";

declare const __BUILD_ID__: string;

export const bootId = randomId();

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

const settingsLoaded: Promise<void> = browser.storage.local
  .get(SETTINGS_KEY)
  .then(
    (r) => bgDiag.setEnabled(parseSettings(r[SETTINGS_KEY]).enabled),
    () => {},
  );

browser.storage.onChanged.addListener((changes, area) => {
  const change = changes[SETTINGS_KEY];
  if (area === "local" && change) {
    bgDiag.setEnabled(parseSettings(change.newValue).enabled);
  }
});

async function pruneDiagnostics(): Promise<void> {
  try {
    const dump = await browser.storage.local.get(null);
    const remove = selectKeysToPrune(dump, Date.now());
    if (remove.length > 0) await browser.storage.local.remove(remove);
  } catch {
    // Pruning is best effort; it runs again on the next start or incident.
  }
}

void settingsLoaded.then(pruneDiagnostics);

// --- incident recording ------------------------------------------------------

const SNAPSHOT_TIMEOUT_MS = 500;
const DEFAULT_WINDOW_MIN = 30;
const AUTO_HISTORY_KEY = "diagAutoHistory";

type IncidentStatus =
  | "ok"
  | "partial"
  | "error"
  | "private"
  | "disabled"
  | "rate-limited";

type IncidentRequest = {
  trigger: IncidentTrigger;
  rule?: string;
  /** Tab to snapshot. Omitted: the active tab (none for retroactive). */
  tabId?: number;
  windowMin?: number;
};

const TIMEOUT = Symbol("timeout");

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(TIMEOUT), ms);
    p.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(id);
        reject(e);
      },
    );
  });
}

const STATE_SPEC: Record<string, "bool" | "num" | readonly string[]> = {
  mode: ["normal", "insert", "hint", "search"],
  enabled: "bool",
  keyBufferLen: "num",
  keyTimerPending: "bool",
  focusKind: FOCUS_KINDS,
  focusEditable: "bool",
  docHasFocus: "bool",
  visibility: ["visible", "hidden"],
  readyState: ["loading", "interactive", "complete"],
  rootScrollable: "bool",
  isTop: "bool",
  msSinceInit: "num",
  lastKeydownAgoMs: "num",
  lastPageshowPersisted: "bool",
};
const STATE_GROUPS = ["sessions", "ui"];

/** Copy only known, well-typed fields of the content snapshot. */
function pickState(raw: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof raw !== "object" || raw === null) return out;
  const obj = raw as Record<string, unknown>;
  for (const [key, spec] of Object.entries(STATE_SPEC)) {
    const v = obj[key];
    if (v === null) out[key] = null;
    else if (spec === "bool" && typeof v === "boolean") out[key] = v;
    else if (spec === "num" && typeof v === "number") out[key] = v;
    else if (Array.isArray(spec) && typeof v === "string" && spec.includes(v))
      out[key] = v;
  }
  for (const group of STATE_GROUPS) {
    const g = obj[group];
    if (typeof g !== "object" || g === null) continue;
    const flags: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(g)) {
      if (/^[a-zA-Z]{1,20}$/.test(k) && typeof v === "boolean") flags[k] = v;
    }
    out[group] = flags;
  }
  return out;
}

type ContentSnapshot = {
  section: { status: SectionStatus } & Record<string, unknown>;
  liveLog?: { key: string; log: StoredLog };
};

async function snapshotContent(tabId: number): Promise<ContentSnapshot> {
  try {
    const res = await withTimeout(
      browser.tabs.sendMessage(
        tabId,
        { type: "diag-snapshot" },
        { frameId: 0 },
      ),
      SNAPSHOT_TIMEOUT_MS,
    );
    const obj = (typeof res === "object" && res !== null ? res : {}) as {
      state?: unknown;
      log?: unknown;
      recording?: unknown;
    };
    const inst = (obj.log as StoredLog | undefined)?.meta?.inst;
    const live =
      typeof inst === "string" && /^[0-9a-f]{1,32}$/.test(inst)
        ? listLogs({ [`${CONTENT_LOG_PREFIX}${inst}`]: obj.log }, "")[0]
        : undefined;
    return {
      section: {
        status: "ok",
        recording: obj.recording === true,
        state: pickState(obj.state),
      },
      ...(live ? { liveLog: live } : {}),
    };
  } catch (e) {
    if (e === TIMEOUT) return { section: { status: "timeout" } };
    const { errCode } = classifyError(e);
    return {
      section: {
        status: errCode === "no-receiver" ? "no-receiver" : "error",
        errCode,
      },
    };
  }
}

async function hostPermission(
  url: string | undefined,
): Promise<boolean | null> {
  if (!url) return null;
  try {
    const { protocol, origin } = new URL(url);
    if (protocol !== "http:" && protocol !== "https:") return null;
    return await browser.permissions.contains({ origins: [`${origin}/*`] });
  } catch {
    return null;
  }
}

async function environment(tab: browser.tabs.Tab | undefined) {
  const [browserInfo, platform] = await Promise.all([
    browser.runtime.getBrowserInfo().catch(() => null),
    browser.runtime.getPlatformInfo().catch(() => null),
  ]);
  return {
    extVersion: browser.runtime.getManifest().version,
    buildId: __BUILD_ID__,
    browser: browserInfo ? `${browserInfo.name} ${browserInfo.version}` : null,
    os: platform?.os ?? null,
    bgBootId: bootId,
    tab: tab
      ? {
          ...classifyUrl(tab.url),
          status: tab.status ?? null,
          discarded: tab.discarded ?? null,
          hostPermission: await hostPermission(tab.url),
        }
      : null,
  };
}

async function allowAuto(rule: string, tabId: number): Promise<boolean> {
  const stored = await browser.storage.session.get(AUTO_HISTORY_KEY);
  const history = Array.isArray(stored[AUTO_HISTORY_KEY])
    ? (stored[AUTO_HISTORY_KEY] as AutoHistory)
    : [];
  const result = checkAutoIncident(history, rule, tabId, Date.now());
  await browser.storage.session.set({ [AUTO_HISTORY_KEY]: result.history });
  return result.allowed;
}

async function resolveTab(
  req: IncidentRequest,
): Promise<browser.tabs.Tab | undefined> {
  if (req.trigger === "retroactive") return undefined;
  if (req.tabId !== undefined) {
    return browser.tabs.get(req.tabId).catch(() => undefined);
  }
  const [active] = await browser.tabs.query({
    active: true,
    currentWindow: true,
  });
  return active;
}

async function recordIncidentNow(
  req: IncidentRequest,
): Promise<{ status: IncidentStatus; tabId?: number; id?: string }> {
  await settingsLoaded;
  const tab = await resolveTab(req);
  const tabId = tab?.id;
  if (!bgDiag.isEnabled()) return { status: "disabled", tabId };
  if (tab?.incognito) return { status: "private", tabId };
  if (req.trigger === "auto") {
    if (tabId === undefined || !(await allowAuto(req.rule ?? "", tabId))) {
      return { status: "rate-limited", tabId };
    }
  }

  const now = Date.now();
  const content: ContentSnapshot =
    tabId === undefined
      ? { section: { status: "unsupported" } }
      : await snapshotContent(tabId);

  await bgDiag.flush();
  const dump = await browser.storage.local.get(null);
  const fromT = now - (req.windowMin ?? DEFAULT_WINDOW_MIN) * 60 * 1000;

  const contentLogs = selectLogsInWindow(
    dump,
    CONTENT_LOG_PREFIX,
    fromT,
  ).filter((e) => e.key !== content.liveLog?.key);
  if (content.liveLog) contentLogs.unshift(content.liveLog);
  const bgLogs = selectLogsInWindow(dump, BG_LOG_PREFIX, fromT);

  const content_ = contentLogs.map(({ key, log }) => ({
    key,
    ...log,
    focusTab: tabId !== undefined && log.meta.tabId === tabId,
  }));
  const id = `${now.toString(36)}-${randomId(4)}`;
  const incident: Incident = fitIncident({
    id,
    createdAt: now,
    trigger: req.trigger,
    ...(req.rule ? { rule: req.rule } : {}),
    note: null,
    window: { fromT, toT: now },
    env: await environment(tab),
    snapshot: { content: content.section },
    logs: {
      background: bgLogs.map(({ key, log }) => ({ key, ...log })),
      content: content_,
    },
    gaps: {
      droppedEvents: [...contentLogs, ...bgLogs].reduce(
        (n, e) => n + (e.log.meta.dropped ?? 0),
        0,
      ),
      truncated: false,
      focusTabHasLogs: content_.some((l) => l.focusTab),
    },
  });

  const key = `${INCIDENT_PREFIX}${id}`;
  await browser.storage.local.set({ [key]: incident });
  await pruneDiagnostics();

  const status: IncidentStatus =
    content.section.status === "ok" || req.trigger === "retroactive"
      ? "ok"
      : "partial";
  bgDiag.record("incident.recorded", { trigger: req.trigger, status });
  return { status, tabId, id };
}

const BADGES: Partial<Record<IncidentStatus, [string, string]>> = {
  ok: ["OK", "#058b00"],
  partial: ["!", "#d76e00"],
  error: ["ERR", "#d70022"],
  private: ["PRV", "#737373"],
  disabled: ["OFF", "#737373"],
};
const BADGE_MS = 4000;

async function showBadge(
  tabId: number | undefined,
  status: IncidentStatus,
): Promise<void> {
  const badge = BADGES[status];
  if (tabId === undefined || !badge) return;
  try {
    await browser.action.setBadgeBackgroundColor({ color: badge[1], tabId });
    await browser.action.setBadgeText({ text: badge[0], tabId });
    // Best effort: the event page may unload before this fires.
    setTimeout(() => {
      browser.action.setBadgeText({ text: "", tabId }).catch(() => {});
    }, BADGE_MS);
  } catch {
    // The tab may be gone.
  }
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Record an incident. Requests are serialized so that pruning and the
 * auto-incident rate limit never race with each other.
 */
export function recordIncident(
  req: IncidentRequest,
): Promise<{ status: IncidentStatus; id?: string }> {
  const run = queue.then(async () => {
    let result: { status: IncidentStatus; tabId?: number; id?: string };
    try {
      result = await recordIncidentNow(req);
    } catch (e) {
      bgDiag.record("background.error", {
        source: "error",
        ...classifyError(e),
      });
      result = { status: "error", tabId: req.tabId };
    }
    if (req.trigger !== "retroactive" && result.status !== "rate-limited") {
      await showBadge(result.tabId, result.status);
    }
    return result.id
      ? { status: result.status, id: result.id }
      : { status: result.status };
  });
  queue = run.catch(() => {});
  return run;
}
