import type { ContentMessage } from "../shared/messages.js";
import type { HintActionType } from "../shared/types.js";

type ActionSpec =
  | { kind: "page"; scrolls: boolean }
  | { kind: "hint"; hint: HintActionType }
  | { kind: "search"; op: "start" | "next" | "prev" }
  | { kind: "finder"; finder: FinderName }
  | { kind: "background"; message: ContentMessage };

export type FinderName = "tab" | "bookmark" | "history";

const scroll = { kind: "page", scrolls: true } as const;
const page = { kind: "page", scrolls: false } as const;

export const ACTIONS = {
  "scroll-down": scroll,
  "scroll-up": scroll,
  "scroll-left": scroll,
  "scroll-right": scroll,
  "scroll-to-top": scroll,
  "scroll-to-bottom": scroll,
  "scroll-half-page-down": scroll,
  "scroll-half-page-up": scroll,
  "scroll-page-down": scroll,
  "scroll-page-up": scroll,
  "yank-url": page,
  "yank-markdown": page,
  "open-clipboard-url": page,
  reload: page,
  "go-back": page,
  "go-forward": page,
  "next-page": page,
  "prev-page": page,
  "hint-click": { kind: "hint", hint: "click" },
  "hint-new-tab": { kind: "hint", hint: "new-tab" },
  "hint-copy-url": { kind: "hint", hint: "copy-url" },
  "hint-copy-text": { kind: "hint", hint: "copy-text" },
  "hint-copy-markdown": { kind: "hint", hint: "copy-markdown" },
  "search-start": { kind: "search", op: "start" },
  "search-next": { kind: "search", op: "next" },
  "search-prev": { kind: "search", op: "prev" },
  "tab-finder": { kind: "finder", finder: "tab" },
  "bookmark-finder": { kind: "finder", finder: "bookmark" },
  "history-finder": { kind: "finder", finder: "history" },
  "tab-next": { kind: "background", message: { type: "tab-next" } },
  "tab-prev": { kind: "background", message: { type: "tab-prev" } },
  "tab-close": { kind: "background", message: { type: "tab-close" } },
  "tab-restore": { kind: "background", message: { type: "tab-restore" } },
  "tab-first": { kind: "background", message: { type: "tab-first" } },
  "tab-last": { kind: "background", message: { type: "tab-last" } },
  "bookmark-toggle": {
    kind: "background",
    message: { type: "bookmark-toggle" },
  },
} as const satisfies Record<string, ActionSpec>;

export type ActionName = keyof typeof ACTIONS;

export type PageActionName = {
  [K in ActionName]: (typeof ACTIONS)[K]["kind"] extends "page" ? K : never;
}[ActionName];

export function isActionName(value: string): value is ActionName {
  return Object.hasOwn(ACTIONS, value);
}

export const ACTION_NAMES = Object.keys(ACTIONS).filter(isActionName);

export function isPageActionName(name: ActionName): name is PageActionName {
  return ACTIONS[name].kind === "page";
}
