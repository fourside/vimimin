import { isObject } from "./guards.js";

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

function isContentMessageType(type: string): type is ContentMessage["type"] {
  return Object.hasOwn(validators, type);
}

export const CONTENT_MESSAGE_TYPES =
  Object.keys(validators).filter(isContentMessageType);

export function isContentMessage(value: unknown): value is ContentMessage {
  return (
    isObject(value) &&
    typeof value.type === "string" &&
    isContentMessageType(value.type) &&
    validators[value.type](value)
  );
}

export function sendToBackground(message: ContentMessage): Promise<unknown> {
  return browser.runtime.sendMessage(message);
}

export type EnabledState = {
  enabled: boolean;
  version: number;
};

export function isEnabledState(value: unknown): value is EnabledState {
  return (
    isObject(value) &&
    typeof value.enabled === "boolean" &&
    Number.isSafeInteger(value.version)
  );
}

type BackgroundMessage =
  | ({ type: "set-enabled" } & EnabledState)
  | { type: "diag-snapshot" };

export function isBackgroundMessage(
  value: unknown,
): value is BackgroundMessage {
  if (!isObject(value)) {
    return false;
  }
  if (value.type === "diag-snapshot") {
    return true;
  }
  return value.type === "set-enabled" && isEnabledState(value);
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

export function isFinderEntry(value: unknown): value is FinderEntry {
  return (
    isObject(value) &&
    typeof value.title === "string" &&
    typeof value.url === "string"
  );
}

export function isTabInfo(value: unknown): value is TabInfo {
  return (
    isObject(value) &&
    typeof value.id === "number" &&
    typeof value.active === "boolean" &&
    isFinderEntry(value)
  );
}
