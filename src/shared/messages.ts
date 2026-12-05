import { INVARIANT_RULES, type InvariantRule } from "../core/diag/schema.js";

export type ContentMessage =
  | { type: "get-enabled" }
  | { type: "toggle-enabled" }
  | { type: "tab-next" }
  | { type: "tab-prev" }
  | { type: "tab-close"; tabId?: number }
  | { type: "tab-restore" }
  | { type: "tab-first" }
  | { type: "tab-last" }
  | { type: "tab-list" }
  | { type: "tab-switch"; tabId: number }
  | { type: "tab-open"; url: string }
  | { type: "bookmark-list" }
  | { type: "bookmark-toggle" }
  | { type: "history-list" }
  | { type: "diag-auto-incident"; rule: InvariantRule }
  | {
      type: "diag-record";
      trigger: "manual" | "retroactive";
      minutes?: number;
    };

const validTypes: ReadonlySet<ContentMessage["type"]> = new Set([
  "get-enabled",
  "toggle-enabled",
  "tab-next",
  "tab-prev",
  "tab-close",
  "tab-restore",
  "tab-first",
  "tab-last",
  "tab-list",
  "tab-switch",
  "tab-open",
  "bookmark-list",
  "bookmark-toggle",
  "history-list",
  "diag-auto-incident",
  "diag-record",
] as const);

export function isContentMessage(value: unknown): value is ContentMessage {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as Record<string, unknown>;
  if (typeof obj.type !== "string") return false;
  if (!(validTypes as ReadonlySet<string>).has(obj.type)) return false;
  if (obj.type === "tab-switch" && typeof obj.tabId !== "number") return false;
  if (
    obj.type === "tab-close" &&
    obj.tabId !== undefined &&
    typeof obj.tabId !== "number"
  )
    return false;
  if (obj.type === "tab-open" && typeof obj.url !== "string") return false;
  if (
    obj.type === "diag-auto-incident" &&
    !(INVARIANT_RULES as readonly unknown[]).includes(obj.rule)
  )
    return false;
  if (obj.type === "diag-record") {
    if (obj.trigger !== "manual" && obj.trigger !== "retroactive") return false;
    if (
      obj.minutes !== undefined &&
      (typeof obj.minutes !== "number" ||
        !Number.isFinite(obj.minutes) ||
        obj.minutes <= 0 ||
        obj.minutes > 24 * 60)
    )
      return false;
  }
  return true;
}

const CORR_PATTERN = /^[0-9a-f]{4}-\d{1,9}$/;

/** Diagnostic correlation id attached to a content message, if valid. */
export function getCorrelationId(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const corr = (value as Record<string, unknown>).corr;
  return typeof corr === "string" && CORR_PATTERN.test(corr) ? corr : undefined;
}

export type BackgroundResponse = {
  enabled: boolean;
  /** Diagnostic context, so content logs can be correlated with the tab. */
  tabId?: number;
  frameId?: number;
  bootId?: string;
};

type BackgroundMessage =
  | { type: "set-enabled"; enabled: boolean }
  | { type: "diag-snapshot" };

export function isBackgroundMessage(
  value: unknown,
): value is BackgroundMessage {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as Record<string, unknown>;
  if (obj.type === "diag-snapshot") return true;
  return obj.type === "set-enabled" && typeof obj.enabled === "boolean";
}

export type TabInfo = {
  id: number;
  title: string;
  url: string;
  active: boolean;
};

export type TabListResponse = {
  tabs: TabInfo[];
};

export type FinderEntry = {
  title: string;
  url: string;
};

export type BookmarkListResponse = {
  bookmarks: FinderEntry[];
};

export type HistoryListResponse = {
  history: FinderEntry[];
};
