import { DiagRecorder } from "../core/diag/recorder.js";
import { CONTENT_LOG_PREFIX } from "../core/diag/retention.js";
import { classifyUrl, randomId } from "../core/diag/sanitize.js";
import type { FOCUS_KINDS } from "../core/diag/schema.js";

declare const __BUILD_ID__: string;

const UI_IDS = [
  "vimimin-hint-container",
  "vimimin-search-bar",
  "vimimin-tab-finder",
];

/**
 * Recorder for this document instance. Each document (including after a
 * navigation) gets its own storage key, so logs from before a navigation are
 * kept and tabs never write to the same key.
 */
export function createContentRecorder(enabled: boolean): DiagRecorder {
  const inst = randomId();
  const recorder = new DiagRecorder({
    ctx: "content",
    key: `${CONTENT_LOG_PREFIX}${inst}`,
    meta: {
      inst,
      createdAt: Date.now(),
      isTop: window === window.top,
      scheme: classifyUrl(location.href).scheme,
      extVersion: browser.runtime.getManifest().version,
      buildId: __BUILD_ID__,
    },
    storage: browser.storage.local,
  });
  // Private windows are never recorded, not even in memory.
  recorder.setEnabled(enabled && !browser.extension.inIncognitoContext);
  return recorder;
}

/** Lifecycle hooks reported by the finder sessions. */
export type FinderEvents = {
  onShown(): void;
  onFetchFailed(e: unknown): void;
  onLateResponse(): void;
};

type FocusKind = (typeof FOCUS_KINDS)[number];

/** Classify the focused element without reading its content or attributes. */
export function describeFocus(): { kind: FocusKind; editable: boolean } {
  const el = document.activeElement;
  if (!el) return { kind: "none", editable: false };
  if (el === document.body) return { kind: "body", editable: false };
  if (UI_IDS.some((id) => document.getElementById(id)?.contains(el))) {
    return { kind: "vimimin-ui", editable: true };
  }
  if (el.shadowRoot?.activeElement) {
    return { kind: "shadow-host", editable: false };
  }
  switch (el.tagName) {
    case "INPUT":
      return { kind: "input", editable: true };
    case "TEXTAREA":
      return { kind: "textarea", editable: true };
    case "SELECT":
      return { kind: "select", editable: true };
    case "IFRAME":
    case "FRAME":
      return { kind: "iframe", editable: false };
  }
  if (el instanceof HTMLElement && el.isContentEditable) {
    return { kind: "contenteditable", editable: true };
  }
  return { kind: "other", editable: false };
}

/** Whether the root scroller can scroll at all (false for inner-scroll SPAs). */
export function isRootScrollable(): boolean {
  const root = document.scrollingElement;
  if (!root) return false;
  return (
    root.scrollHeight > root.clientHeight || root.scrollWidth > root.clientWidth
  );
}

export function isUiPresent(id: string): boolean {
  return document.getElementById(id) !== null;
}
