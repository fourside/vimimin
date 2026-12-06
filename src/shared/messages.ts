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
  | {
      type: "diag-record";
      trigger: "manual" | "retroactive";
      minutes?: number;
    };

export const CONTENT_MESSAGE_TYPES = [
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
  "diag-record",
] as const satisfies readonly ContentMessage["type"][];

const validTypes: ReadonlySet<string> = new Set(CONTENT_MESSAGE_TYPES);

export function isContentMessage(value: unknown): value is ContentMessage {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as Record<string, unknown>;
  if (typeof obj.type !== "string") return false;
  if (!validTypes.has(obj.type)) return false;
  if (obj.type === "tab-switch" && typeof obj.tabId !== "number") return false;
  if (
    obj.type === "tab-close" &&
    obj.tabId !== undefined &&
    typeof obj.tabId !== "number"
  )
    return false;
  if (obj.type === "tab-open" && typeof obj.url !== "string") return false;
  if (obj.type === "diag-record") {
    if (obj.trigger !== "manual" && obj.trigger !== "retroactive") return false;
    if (obj.minutes !== undefined && !((obj.minutes as number) > 0)) {
      return false;
    }
  }
  return true;
}

export type BackgroundResponse = {
  enabled: boolean;
  tabId?: number;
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
