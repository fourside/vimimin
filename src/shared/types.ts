export const MODES = ["normal", "insert", "hint", "search"] as const;

export type Mode = (typeof MODES)[number];

export type HintActionType =
  | "click"
  | "new-tab"
  | "copy-url"
  | "copy-text"
  | "copy-markdown";
