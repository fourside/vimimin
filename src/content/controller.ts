import type { ActionRegistry } from "../core/action-registry.js";
import type { Diag } from "../core/diag/recorder.js";
import { classifyError } from "../core/diag/sanitize.js";
import { KeyHandler } from "../core/keyhandler.js";
import type { Keymap } from "../core/keymap.js";
import { nextMode } from "../core/mode.js";
import type { Mode, ModeEvent } from "../shared/types.js";
import { BookmarkFinderSession } from "./bookmark-finder-session.js";
import {
  describeFocus,
  type FinderEvents,
  isRootScrollable,
  isUiPresent,
} from "./diag.js";
import { HintSession, parseHintActionType } from "./hint-session.js";
import { HistoryFinderSession } from "./history-finder-session.js";
import { SearchSession } from "./search-session.js";
import { TabFinderSession } from "./tab-finder-session.js";

function isInputElement(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  return false;
}

function toKeyNotation(e: KeyboardEvent): string {
  if (e.ctrlKey && e.key.length === 1) {
    return `<C-${e.key}>`;
  }
  return e.key;
}

type Controller = {
  setEnabled(value: boolean, source: "init" | "toolbar"): void;
  getSnapshot(): Record<string, unknown>;
};

type FinderSession =
  | TabFinderSession
  | BookmarkFinderSession
  | HistoryFinderSession;

const FINDERS = {
  "tab-finder": [TabFinderSession, "tab"],
  "bookmark-finder": [BookmarkFinderSession, "bookmark"],
  "history-finder": [HistoryFinderSession, "history"],
} as const;

const SEARCH_UI_GRACE_MS = 3000;
const SCROLL_EFFECT_DELAY_MS = 100;

export function setupController(
  keymap: Keymap,
  registry: ActionRegistry,
  diag: Diag,
): Controller {
  let enabled = true;
  let mode: Mode = "normal";
  let hintSession: HintSession | null = null;
  let searchSession: SearchSession | null = null;
  let finderSession: FinderSession | null = null;
  const handler = new KeyHandler(keymap);

  let lastKeydownAt: number | null = null;
  let searchStartedAt = 0;
  let lastFocusKind = "";
  let lastHref = location.href;
  const violations = new Set<string>();

  function transition(event: ModeEvent): void {
    const from = mode;
    mode = nextMode(mode, event);
    if (from !== mode) {
      diag.record("mode.changed", { from, to: mode, event });
      violations.clear();
    }
  }

  function violated(rule: string): void {
    if (violations.has(rule)) return;
    violations.add(rule);
    diag.record("state.invariant_violated", { rule, mode });
  }

  function checkFocus(): void {
    const { kind, editable } = describeFocus();
    if (kind !== lastFocusKind) {
      lastFocusKind = kind;
      diag.record("focus.changed", { kind, editable });
    }
  }

  function send(message: { type: string }): Promise<unknown> {
    return browser.runtime.sendMessage(message).catch((e: unknown) => {
      diag.record("message.failed", {
        msgType: message.type,
        ...classifyError(e),
      });
      throw e;
    });
  }

  function startHintSession(actionName: string): void {
    const actionType = parseHintActionType(actionName);
    if (!actionType) return;
    hintSession = new HintSession(actionType);
    diag.record("command", {
      action: actionName,
      effect: "shown",
      targetCount: hintSession.targetCount,
    });
    transition("enter-hint");
  }

  function endHintSession(): void {
    hintSession?.destroy();
    hintSession = null;
    transition("hint-complete");
  }

  function startSearchSession(): void {
    searchSession = new SearchSession();
    searchStartedAt = performance.now();
    transition("enter-search");
    searchSession.start(() => {
      searchSession = null;
      transition("search-complete");
    });
  }

  function startFinderSession(actionName: keyof typeof FINDERS): void {
    const [Session, finder] = FINDERS[actionName];
    const events: FinderEvents = {
      onShown: () =>
        diag.record("command", { action: actionName, effect: "shown" }),
      onFetchFailed: (e) =>
        diag.record("finder.fetch_failed", { finder, ...classifyError(e) }),
      onLateResponse: () => diag.record("finder.late_response", { finder }),
    };
    const session = new Session();
    finderSession = session;
    searchStartedAt = performance.now();
    transition("enter-search");
    session.start(() => {
      finderSession = null;
      transition("search-complete");
    }, events);
  }

  function endSearchSessions(): void {
    searchSession?.destroy();
    finderSession?.destroy();
  }

  function runRegistryAction(actionName: string): void {
    const action = registry.get(actionName);
    if (!action) {
      diag.record("command", { action: actionName, effect: "none" });
      return;
    }
    const before = [window.scrollX, window.scrollY];
    action();
    if (!actionName.startsWith("scroll-")) {
      diag.record("command", { action: actionName, effect: "unknown" });
      return;
    }
    setTimeout(() => {
      const moved =
        window.scrollX !== before[0] || window.scrollY !== before[1];
      diag.record("command", {
        action: actionName,
        effect: moved ? "moved" : "none",
        rootScrollable: isRootScrollable(),
      });
    }, SCROLL_EFFECT_DELAY_MS);
  }

  function handleAction(actionName: string): void {
    try {
      if (parseHintActionType(actionName)) {
        startHintSession(actionName);
      } else if (actionName === "search-start") {
        startSearchSession();
        diag.record("command", { action: actionName, effect: "shown" });
      } else if (actionName === "search-next" || actionName === "search-prev") {
        if (actionName === "search-next") searchSession?.next();
        else searchSession?.prev();
        diag.record("command", {
          action: actionName,
          effect: searchSession ? "unknown" : "none",
        });
      } else if (actionName in FINDERS) {
        startFinderSession(actionName as keyof typeof FINDERS);
      } else if (
        actionName === "bookmark-toggle" ||
        actionName.startsWith("tab-")
      ) {
        diag.record("command", { action: actionName, effect: "unknown" });
        send({ type: actionName }).catch(() => {});
      } else {
        runRegistryAction(actionName);
      }
    } catch (e) {
      diag.record("command.failed", {
        action: actionName,
        ...classifyError(e),
      });
      throw e;
    }
  }

  handler.onTimeout = (actionName) => {
    handleAction(actionName);
  };

  const consumedKeys = new Set<string>();

  function suppress(e: KeyboardEvent): void {
    e.preventDefault();
    e.stopPropagation();
    consumedKeys.add(e.key);
  }

  document.addEventListener(
    "keyup",
    (e) => {
      if (consumedKeys.delete(e.key)) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );

  document.addEventListener(
    "keydown",
    (e) => {
      lastKeydownAt = performance.now();
      if (location.href !== lastHref) {
        lastHref = location.href;
        diag.record("page.lifecycle", { kind: "spa-nav", mode });
      }
      if (!e.isTrusted) diag.record("input.untrusted", { mode });

      if (e.isComposing) {
        diag.record("input.ignored", { reason: "composing", mode });
        return;
      }

      if (e.key === "Escape" && e.shiftKey) {
        suppress(e);
        enabled = !enabled;
        diag.record("enabled.changed", { enabled, source: "shortcut" });
        if (mode === "hint") endHintSession();
        if (mode === "search") endSearchSessions();
        handler.reset();
        send({ type: "toggle-enabled" }).catch(() => {});
        return;
      }

      if (!enabled) {
        diag.record("input.ignored", { reason: "disabled", mode });
        return;
      }

      checkFocus();

      if (isInputElement(e.target)) {
        transition("focus-input");
      }

      if (mode === "insert") {
        if (e.key === "Escape") {
          transition("escape");
          if (e.target instanceof HTMLElement) {
            e.target.blur();
          }
        } else {
          diag.record("input.ignored", { reason: "insert", mode });
        }
        return;
      }

      if (mode === "hint") {
        suppress(e);
        if (e.key === "Escape") {
          endHintSession();
          return;
        }
        if (hintSession) {
          const result = hintSession.feedKey(e.key);
          if (result === "complete" || result === "cancel") {
            hintSession = null;
            transition("hint-complete");
          }
        } else {
          violated("hint-mode-without-session");
        }
        return;
      }

      if (mode === "search") {
        if (e.key === "Escape" && !isInputElement(e.target)) {
          suppress(e);
          endSearchSessions();
          return;
        }
        if (!searchSession && !finderSession) {
          violated("search-mode-without-session");
        } else if (
          !isUiPresent("vimimin-search-bar") &&
          !isUiPresent("vimimin-tab-finder") &&
          performance.now() - searchStartedAt > SEARCH_UI_GRACE_MS
        ) {
          violated("search-session-without-ui");
        }
        diag.record("input.ignored", { reason: "search", mode });
        return;
      }

      const pendingBefore = handler.pendingLength;
      const key = toKeyNotation(e);
      const actionName = handler.feed(key, mode);
      if (actionName) {
        suppress(e);
        handleAction(actionName);
      } else if (handler.pendingLength === 0) {
        diag.record("binding.unmatched", { seqLen: pendingBefore + 1, mode });
      }
    },
    true,
  );

  document.addEventListener("focusin", (e) => {
    if (e.isTrusted) checkFocus();
    if (isInputElement(e.target)) {
      if (mode === "hint") {
        endHintSession();
      }
      transition("focus-input");
      handler.reset();
    }
  });

  document.addEventListener("focusout", (e) => {
    if (isInputElement(e.target)) {
      transition("blur-input");
    }
  });

  window.addEventListener("blur", (e) => {
    if (e.isTrusted) checkFocus();
  });

  for (const kind of ["pageshow", "pagehide"] as const) {
    window.addEventListener(kind, (e) => {
      if (e.isTrusted) {
        diag.record("page.lifecycle", { kind, persisted: e.persisted, mode });
      }
    });
  }
  document.addEventListener("visibilitychange", (e) => {
    if (e.isTrusted) {
      diag.record("page.lifecycle", {
        kind: document.visibilityState === "hidden" ? "hidden" : "visible",
        mode,
      });
    }
  });

  return {
    setEnabled(value: boolean, source: "init" | "toolbar") {
      enabled = value;
      diag.record("enabled.changed", { enabled, source });
    },
    getSnapshot() {
      return {
        mode,
        enabled,
        sessions: {
          hint: hintSession !== null,
          search: searchSession !== null,
          finder: finderSession !== null,
        },
        ui: {
          hint: isUiPresent("vimimin-hint-container"),
          searchBar: isUiPresent("vimimin-search-bar"),
          finder: isUiPresent("vimimin-tab-finder"),
        },
        keyBufferLen: handler.pendingLength,
        focusKind: describeFocus().kind,
        docHasFocus: document.hasFocus(),
        rootScrollable: isRootScrollable(),
        lastKeydownAgoMs:
          lastKeydownAt === null
            ? null
            : Math.round(performance.now() - lastKeydownAt),
      };
    },
  };
}
