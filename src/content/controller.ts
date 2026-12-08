import type { ActionRegistry } from "../core/action-registry.js";
import type { Diag } from "../core/diag/recorder.js";
import { classifyError } from "../core/diag/sanitize.js";
import { toKeyNotation } from "../core/key-notation.js";
import { KeyHandler } from "../core/keyhandler.js";
import type { Keymap } from "../core/keymap.js";
import { nextMode } from "../core/mode.js";
import type { Mode, ModeEvent } from "../shared/types.js";
import { describeFocus, isRootScrollable, isUiPresent } from "./diag.js";
import { deepActiveElement, isEditable } from "./editable.js";
import {
  FINDER_SOURCES,
  FinderSession,
  type FinderSource,
} from "./finder-session.js";
import { HintSession, parseHintActionType } from "./hint-session.js";
import { SearchSession } from "./search-session.js";

type Controller = {
  setEnabled(value: boolean, source: "init" | "toolbar"): void;
  getSnapshot(): Record<string, unknown>;
};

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
  let lastSearch: SearchSession | null = null;
  let toggledByShortcut = false;
  let finderSession: FinderSession | null = null;
  const handler = new KeyHandler(keymap, handleAction);

  let lastKeydownAt: number | null = null;
  let lastFocusKind = "";
  let lastHref = location.href;

  function transition(event: ModeEvent): void {
    const from = mode;
    mode = nextMode(mode, event);
    if (from !== mode) {
      diag.record("mode.changed", { from, to: mode, event });
    }
  }

  function checkFocus(): void {
    const { kind, editable } = describeFocus();
    if (kind !== lastFocusKind) {
      lastFocusKind = kind;
      diag.record("focus.changed", { kind, editable });
    }
  }

  function send(message: {
    type: string;
    [key: string]: unknown;
  }): Promise<unknown> {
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
    if (!actionType) {
      return;
    }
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
    lastSearch?.clearHighlights();
    const session = new SearchSession();
    searchSession = session;
    lastSearch = session;
    transition("enter-search");
    session.start(() => {
      searchSession = null;
      transition("search-complete");
    });
  }

  function startFinderSession(actionName: string, source: FinderSource): void {
    const finder = source.name;
    const session = new FinderSession(
      source,
      () => {
        finderSession = null;
        transition("search-complete");
      },
      {
        onShown: () =>
          diag.record("command", { action: actionName, effect: "shown" }),
        onFetchFailed: (e) =>
          diag.record("finder.fetch_failed", { finder, ...classifyError(e) }),
        onLateResponse: () => diag.record("finder.late_response", { finder }),
      },
    );
    finderSession = session;
    transition("enter-search");
    void session.start();
  }

  function searchStuckReason(): string | null {
    if (!searchSession && !finderSession) {
      return "search-no-session";
    }
    if (finderSession && !finderSession.shown) {
      return "search-loading";
    }
    if (
      !isUiPresent("vimimin-search-bar") &&
      !isUiPresent("vimimin-tab-finder")
    ) {
      return "search-no-ui";
    }
    if (describeFocus().kind !== "vimimin-ui") {
      return "search-unfocused";
    }
    return null;
  }

  function endSearchSessions(): void {
    searchSession?.close();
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
    const finderSource = Object.hasOwn(FINDER_SOURCES, actionName)
      ? FINDER_SOURCES[actionName]
      : undefined;
    try {
      if (parseHintActionType(actionName)) {
        startHintSession(actionName);
      } else if (actionName === "search-start") {
        startSearchSession();
        diag.record("command", { action: actionName, effect: "shown" });
      } else if (actionName === "search-next" || actionName === "search-prev") {
        if (actionName === "search-next") {
          lastSearch?.next();
        } else {
          lastSearch?.prev();
        }
        diag.record("command", {
          action: actionName,
          effect: lastSearch ? "unknown" : "none",
        });
      } else if (finderSource) {
        startFinderSession(actionName, finderSource);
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
      if (!e.isTrusted) {
        diag.record("input.untrusted", { mode });
      }

      if (e.isComposing) {
        diag.record("input.ignored", { reason: "composing", mode });
        return;
      }

      if (e.key === "Escape" && e.shiftKey) {
        suppress(e);
        enabled = !enabled;
        diag.record("enabled.changed", { enabled, source: "shortcut" });
        if (mode === "hint") {
          endHintSession();
        }
        if (mode === "search") {
          endSearchSessions();
        }
        handler.reset();
        toggledByShortcut = true;
        send({ type: "set-enabled", enabled }).catch(() => {});
        return;
      }

      if (!enabled) {
        diag.record("input.ignored", { reason: "disabled", mode });
        return;
      }

      checkFocus();

      const focused = deepActiveElement();
      if (isEditable(focused)) {
        transition("focus-input");
      } else if (mode === "insert") {
        transition("blur-input");
      }

      if (mode === "insert") {
        if (e.key === "Escape") {
          transition("escape");
          if (focused instanceof HTMLElement) {
            focused.blur();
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
          diag.record("input.ignored", { reason: "hint-no-session", mode });
        }
        return;
      }

      if (mode === "search") {
        if (e.key === "Escape") {
          suppress(e);
          endSearchSessions();
          return;
        }
        const reason = searchStuckReason();
        if (reason) {
          diag.record("input.ignored", { reason, mode });
        }
        return;
      }

      if (e.key === "Escape" && lastSearch?.highlighted) {
        suppress(e);
        lastSearch.clearHighlights();
        return;
      }

      const key = toKeyNotation(e);
      if (key === null) {
        return;
      }
      const pendingBefore = handler.pendingLength;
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
    if (e.isTrusted) {
      checkFocus();
    }
    if (isEditable(deepActiveElement())) {
      if (mode === "hint") {
        endHintSession();
      }
      transition("focus-input");
      handler.reset();
    }
  });

  document.addEventListener("focusout", () => {
    if (mode === "insert") {
      transition("blur-input");
    }
  });

  window.addEventListener("blur", (e) => {
    if (e.isTrusted) {
      checkFocus();
    }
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
      if (source === "init" && toggledByShortcut) {
        return;
      }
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
