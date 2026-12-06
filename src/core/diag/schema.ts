import { CONTENT_MESSAGE_TYPES } from "../../shared/messages.js";
import { defaultKeymap } from "../keymap.js";

export type FieldValue = string | number | boolean | null;

export type DiagEvent = {
  ctx: "content" | "background";
  seq: number;
  t: number;
  type: DiagEventType;
  f: Record<string, FieldValue>;
  count?: number;
  lastT?: number;
};

const MODES = ["normal", "insert", "hint", "search"] as const;

export const SCHEMES = [
  "http",
  "https",
  "file",
  "about",
  "moz-extension",
  "view-source",
  "data",
  "blob",
  "other",
] as const;

export const ERR_CLASSES = [
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "DOMException",
  "NotAllowedError",
  "SecurityError",
  "AbortError",
  "non-error",
] as const;

export const ERR_CODES = [
  "no-receiver",
  "dead-object",
  "context-invalidated",
  "injected",
  "other",
  "non-error",
] as const;

export const FOCUS_KINDS = [
  "none",
  "body",
  "input",
  "textarea",
  "select",
  "contenteditable",
  "iframe",
  "shadow-host",
  "vimimin-ui",
  "other",
] as const;

type FieldSpec = "num" | "bool" | "stack" | readonly string[];

const ACTION = [
  ...Object.values(defaultKeymap.normal),
  "hint-click",
  "hint-new-tab",
  "hint-copy-url",
  "hint-copy-text",
  "hint-copy-markdown",
];
const FINDER = ["tab", "bookmark", "history"];
const ERR = {
  errClass: ERR_CLASSES,
  errCode: ERR_CODES,
  stack: "stack",
} as const;

const EVENT_SPECS = {
  "content.initialized": { configLoaded: "bool", scheme: SCHEMES },
  "content.init_failed": { stage: ["config", "enabled-state"], ...ERR },
  "enabled.changed": {
    enabled: "bool",
    source: ["init", "shortcut", "toolbar"],
  },
  "page.lifecycle": {
    kind: ["pageshow", "pagehide", "visible", "hidden", "spa-nav"],
    persisted: "bool",
    mode: MODES,
  },
  "focus.changed": { kind: FOCUS_KINDS, editable: "bool" },
  "input.ignored": {
    reason: ["composing", "disabled", "insert", "search"],
    mode: MODES,
  },
  "input.untrusted": { mode: MODES },
  "binding.unmatched": { seqLen: "num", mode: MODES },
  "mode.changed": {
    from: MODES,
    to: MODES,
    event: [
      "focus-input",
      "blur-input",
      "escape",
      "enter-hint",
      "hint-complete",
      "enter-search",
      "search-complete",
    ],
  },
  command: {
    action: ACTION,
    effect: ["moved", "none", "shown", "unknown"],
    rootScrollable: "bool",
    targetCount: "num",
  },
  "command.failed": { action: ACTION, ...ERR },
  "finder.fetch_failed": { finder: FINDER, ...ERR },
  "finder.late_response": { finder: FINDER },
  "state.invariant_violated": {
    rule: [
      "search-mode-without-session",
      "search-session-without-ui",
      "hint-mode-without-session",
    ],
    mode: MODES,
  },
  "message.failed": {
    msgType: [...CONTENT_MESSAGE_TYPES, "set-enabled"],
    ...ERR,
  },
  "background.started": {
    reason: ["wake", "startup", "install", "update", "other"],
  },
  "background.error": { source: ["error", "unhandledrejection"], ...ERR },
} as const satisfies Record<string, Record<string, FieldSpec>>;

export type DiagEventType = keyof typeof EVENT_SPECS;

const PINNED_TYPES: ReadonlySet<DiagEventType> = new Set([
  "state.invariant_violated",
  "command.failed",
  "message.failed",
  "finder.fetch_failed",
  "finder.late_response",
  "content.init_failed",
  "background.error",
]);

export function shouldPin(ev: DiagEvent): boolean {
  return PINNED_TYPES.has(ev.type);
}

export const STREAK_THRESHOLD = 3;

export function isStreak(ev: DiagEvent): boolean {
  return (
    ev.type === "input.ignored" ||
    ev.type === "binding.unmatched" ||
    (ev.type === "command" && ev.f.effect === "none")
  );
}

export function sanitizeFields(
  type: DiagEventType,
  raw: Record<string, unknown>,
  sanitizeStack: (s: string) => string,
): Record<string, FieldValue> {
  const spec: Record<string, FieldSpec> = EVENT_SPECS[type];
  const out: Record<string, FieldValue> = {};
  for (const [name, value] of Object.entries(raw)) {
    const fieldSpec = spec[name];
    if (fieldSpec === undefined || value === undefined) continue;
    if (fieldSpec === "num") {
      if (typeof value === "number" && Number.isFinite(value)) {
        out[name] = Math.round(value);
      }
    } else if (fieldSpec === "bool") {
      if (typeof value === "boolean") out[name] = value;
    } else if (fieldSpec === "stack") {
      if (typeof value === "string") out[name] = sanitizeStack(value);
    } else {
      out[name] =
        typeof value === "string" && fieldSpec.includes(value)
          ? value
          : "other";
    }
  }
  return out;
}
