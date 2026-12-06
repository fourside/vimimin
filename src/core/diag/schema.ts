import { defaultKeymap } from "../keymap.js";

/**
 * Diagnostic event schema.
 *
 * Every field written to the diagnostic log must be declared here. Values are
 * restricted to numbers, booleans and members of fixed enums so that free-form
 * strings (key presses, URLs, page text, error messages) can never be stored.
 * See docs/diagnostics.md for the meaning of each event.
 */

export const DIAG_SCHEMA_VERSION = 1;

export type DiagContext = "content" | "background";
export type Severity = "debug" | "info" | "warn" | "error";
export type FieldValue = string | number | boolean | null;
export type DiagFields = Record<string, FieldValue>;

export type DiagEvent = {
  v: typeof DIAG_SCHEMA_VERSION;
  ctx: DiagContext;
  /** Per-context monotonically increasing sequence number. */
  seq: number;
  /** Wall clock (ms). Only a hint when comparing across contexts. */
  t: number;
  type: DiagEventType;
  sev: Severity;
  /** Correlation id linking command / message events. */
  corr?: string;
  /** Number of identical consecutive occurrences folded into this event. */
  count?: number;
  /** Wall clock of the last folded occurrence (t is the first). */
  lastT?: number;
  f: DiagFields;
};

const MODES = ["normal", "insert", "hint", "search"] as const;
const MODE_EVENTS = [
  "focus-input",
  "blur-input",
  "escape",
  "enter-hint",
  "hint-complete",
  "enter-search",
  "search-complete",
] as const;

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

const ERR_CODES = [
  "no-receiver",
  "dead-object",
  "context-invalidated",
  "injected",
  "timeout",
  "quota",
  "other",
  "non-error",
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

export const INVARIANT_RULES = [
  "search-mode-without-session",
  "search-session-without-ui",
  "hint-mode-without-session",
  "hint-session-without-ui",
] as const;
export type InvariantRule = (typeof INVARIANT_RULES)[number];

const MESSAGE_TYPES = [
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
  "set-enabled",
  "diag-snapshot",
  "diag-auto-incident",
  "diag-record",
  "other",
] as const;

const HINT_ACTIONS = [
  "hint-click",
  "hint-new-tab",
  "hint-copy-url",
  "hint-copy-text",
  "hint-copy-markdown",
] as const;

/**
 * Built-in action ids. User-defined keymaps may map to arbitrary strings;
 * those are recorded as "custom" (see toActionId).
 */
const KNOWN_ACTIONS: ReadonlySet<string> = new Set([
  ...Object.values(defaultKeymap.normal),
  ...HINT_ACTIONS,
]);

export function toActionId(name: string): string {
  return KNOWN_ACTIONS.has(name) ? name : "custom";
}

type FieldSpec = "num" | "bool" | "stack" | readonly string[];

const ACTION: FieldSpec = [...KNOWN_ACTIONS, "custom"];
const ERR = {
  errClass: ERR_CLASSES,
  errCode: ERR_CODES,
  stack: "stack",
} as const;

/** Allowlisted fields per event type. */
export const EVENT_SPECS = {
  // --- content lifecycle
  "content.initialized": {
    msSinceNavStart: "num",
    configLoaded: "bool",
    isTop: "bool",
    scheme: SCHEMES,
  },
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
  // --- input pipeline (stages 1-3)
  "input.ignored": {
    reason: ["composing", "disabled", "insert", "search"],
    mode: MODES,
  },
  "input.untrusted": { mode: MODES },
  "binding.unmatched": { seqLen: "num", mode: MODES },
  "mode.changed": { from: MODES, to: MODES, event: MODE_EVENTS },
  "focus.changed": { kind: FOCUS_KINDS, editable: "bool" },
  // --- commands (stages 4-6)
  "command.started": {
    action: ACTION,
    seqLen: "num",
    viaTimeout: "bool",
    targetCount: "num",
  },
  "command.completed": {
    action: ACTION,
    seqLen: "num",
    viaTimeout: "bool",
    durMs: "num",
    effect: ["moved", "none", "cancelled", "shown", "unknown", "n/a"],
    rootScrollable: "bool",
    targetCount: "num",
  },
  "command.failed": { action: ACTION, durMs: "num", ...ERR },
  "finder.fetch_failed": { finder: ["tab", "bookmark", "history"], ...ERR },
  "finder.late_response": { finder: ["tab", "bookmark", "history"] },
  "state.invariant_violated": { rule: INVARIANT_RULES, mode: MODES },
  // --- messaging (stage 5)
  "message.failed": { msgType: MESSAGE_TYPES, durMs: "num", ...ERR },
  "message.timeout": { msgType: MESSAGE_TYPES, ms: "num" },
  "message.handled": {
    msgType: MESSAGE_TYPES,
    durMs: "num",
    ok: "bool",
    ...ERR,
  },
  // --- background
  "background.started": {
    reason: ["wake", "startup", "install", "update", "other"],
  },
  "background.suspend": {},
  "background.error": { source: ["error", "unhandledrejection"], ...ERR },
  "incident.recorded": {
    trigger: ["manual", "retroactive", "auto"],
    status: ["ok", "partial", "error", "private", "rate-limited"],
  },
} as const satisfies Record<string, Record<string, FieldSpec>>;

export type DiagEventType = keyof typeof EVENT_SPECS;

/**
 * Fields that identify "the same thing happening again". Consecutive events
 * with equal identity are folded into one event with a count.
 */
export const COALESCE_IDENTITY: Partial<
  Record<DiagEventType, readonly string[]>
> = {
  "input.ignored": ["reason", "mode"],
  "input.untrusted": ["mode"],
  "binding.unmatched": ["seqLen", "mode"],
  "command.completed": ["action", "effect"],
  "command.failed": ["action", "errCode"],
  "message.failed": ["msgType", "errCode"],
  "message.handled": ["msgType", "ok", "errCode"],
  "state.invariant_violated": ["rule"],
  "finder.fetch_failed": ["finder", "errCode"],
};

/**
 * Event types whose repetition suggests the user is struggling ("flailing").
 * The start of such a streak is copied into the pinned area.
 */
export const STREAK_TYPES: ReadonlySet<DiagEventType> = new Set([
  "input.ignored",
  "binding.unmatched",
  "command.completed",
]);
export const STREAK_THRESHOLD = 3;

/** Types that are always copied into the pinned area. */
export const PIN_TYPES: ReadonlySet<DiagEventType> = new Set([
  "state.invariant_violated",
  "command.failed",
  "message.failed",
  "message.timeout",
  "finder.fetch_failed",
  "finder.late_response",
  "content.init_failed",
  "background.error",
]);

const MAX_NUM = 1e9;

/**
 * Keep only allowlisted fields with valid values. Unknown fields are dropped;
 * invalid enum values become "invalid" so that the anomaly stays visible
 * without leaking the original value.
 */
export function sanitizeFields(
  type: DiagEventType,
  raw: Record<string, unknown>,
  sanitizeStack: (s: string) => string,
): DiagFields {
  const spec = EVENT_SPECS[type] as Record<string, FieldSpec>;
  const out: DiagFields = {};
  for (const [name, value] of Object.entries(raw)) {
    const fieldSpec = spec[name];
    if (fieldSpec === undefined || value === undefined) continue;
    if (fieldSpec === "num") {
      if (typeof value === "number" && Number.isFinite(value)) {
        out[name] = Math.max(-MAX_NUM, Math.min(MAX_NUM, Math.round(value)));
      }
    } else if (fieldSpec === "bool") {
      if (typeof value === "boolean") out[name] = value;
    } else if (fieldSpec === "stack") {
      if (typeof value === "string") out[name] = sanitizeStack(value);
    } else {
      out[name] =
        typeof value === "string" && fieldSpec.includes(value)
          ? value
          : "invalid";
    }
  }
  return out;
}
