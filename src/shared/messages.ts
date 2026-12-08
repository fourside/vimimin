export type ContentMessage =
  | { type: "get-enabled" }
  | { type: "set-enabled"; enabled: boolean }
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
  | { type: "diag-record"; minutes?: number };

type Fields = Record<string, unknown>;

const optional =
  (check: (v: unknown) => boolean) =>
  (v: unknown): boolean =>
    v === undefined || check(v);
const isNumber = (v: unknown): boolean => typeof v === "number";
const isPositive = (v: unknown): boolean =>
  typeof v === "number" && Number.isFinite(v) && v > 0;
const none = (): boolean => true;

const validators: {
  [T in ContentMessage["type"]]: (m: Fields) => boolean;
} = {
  "get-enabled": none,
  "set-enabled": (m) => typeof m.enabled === "boolean",
  "tab-next": none,
  "tab-prev": none,
  "tab-close": (m) => optional(isNumber)(m.tabId),
  "tab-restore": none,
  "tab-first": none,
  "tab-last": none,
  "tab-list": none,
  "tab-switch": (m) => isNumber(m.tabId),
  "tab-open": (m) => typeof m.url === "string",
  "bookmark-list": none,
  "bookmark-toggle": none,
  "history-list": none,
  "diag-record": (m) => optional(isPositive)(m.minutes),
};

export const CONTENT_MESSAGE_TYPES = Object.keys(
  validators,
) as ContentMessage["type"][];

export function isContentMessage(value: unknown): value is ContentMessage {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const m = value as Fields;
  return (
    typeof m.type === "string" &&
    Object.hasOwn(validators, m.type) &&
    validators[m.type as ContentMessage["type"]](m)
  );
}

export function sendToBackground(message: ContentMessage): Promise<unknown> {
  return browser.runtime.sendMessage(message);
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
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  if (obj.type === "diag-snapshot") {
    return true;
  }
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
