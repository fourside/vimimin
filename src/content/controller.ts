import {
  ACTIONS,
  type ActionName,
  type FinderName,
  isPageActionName,
} from "../core/actions.js";
import type { Diag } from "../core/diag/recorder.js";
import { classifyError } from "../core/diag/sanitize.js";
import { gateKey } from "../core/key-dispatch.js";
import { toKeyNotation } from "../core/key-notation.js";
import { KeyHandler } from "../core/keyhandler.js";
import type { Keymap } from "../core/keymap.js";
import { type ModeEvent, type ModeState, nextState } from "../core/mode.js";
import {
  type ContentMessage,
  type EnabledState,
  isEnabledState,
  sendToBackground,
} from "../shared/messages.js";
import type { HintActionType, Mode } from "../shared/types.js";
import type { PageActions } from "./actions/page-actions.js";
import { describeFocus, isRootScrollable, isUiPresent } from "./diag.js";
import { deepActiveElement, isEditable } from "./editable.js";
import { FINDER_SOURCES, FinderSession } from "./finder-session.js";
import { HintSession } from "./hint-session.js";
import { SearchSession } from "./search-session.js";

type Snapshot = {
  mode: Mode;
  enabled: boolean;
  sessions: { hint: boolean; search: boolean; finder: boolean };
  ui: { hint: boolean; searchBar: boolean; finder: boolean };
  keyBufferLen: number;
  focusKind: string;
  docHasFocus: boolean;
  rootScrollable: boolean;
  lastKeydownAgoMs: number | null;
};

type Controller = {
  applyState(state: EnabledState, source: "init" | "toolbar"): void;
  getSnapshot(): Snapshot;
};

type Search = SearchSession | FinderSession;

const SCROLL_EFFECT_DELAY_MS = 100;

export function setupController(
  keymap: Keymap,
  pageActions: PageActions,
  diag: Diag,
): Controller {
  let enabled = true;
  let version = -1;
  let state: ModeState<HintSession, Search> = { mode: "normal" };
  let lastSearch: SearchSession | null = null;
  const handler = new KeyHandler(keymap, handleAction);

  let lastKeydownAt: number | null = null;
  let lastFocusKind = "";
  let lastHref = location.href;

  function transition(event: ModeEvent<HintSession, Search>): void {
    const from = state.mode;
    state = nextState(state, event);
    if (from !== state.mode) {
      diag.record("mode.changed", {
        from,
        to: state.mode,
        event: event.type,
      });
    }
  }

  function checkFocus(): void {
    const { kind, editable } = describeFocus();
    if (kind !== lastFocusKind) {
      lastFocusKind = kind;
      diag.record("focus.changed", { kind, editable });
    }
  }

  function send(message: ContentMessage): Promise<unknown> {
    return sendToBackground(message).catch((e: unknown) => {
      diag.record("message.failed", {
        msgType: message.type,
        ...classifyError(e),
      });
      throw e;
    });
  }

  function startHintSession(
    actionName: ActionName,
    actionType: HintActionType,
  ): void {
    const session = new HintSession(actionType);
    diag.record("command", {
      action: actionName,
      effect: "shown",
      targetCount: session.targetCount,
    });
    transition({ type: "enter-hint", session });
  }

  function endHintSession(): void {
    if (state.mode === "hint") {
      state.session.destroy();
    }
    transition({ type: "hint-complete" });
  }

  function startSearchSession(): void {
    lastSearch?.clearHighlights();
    const session = new SearchSession();
    lastSearch = session;
    transition({ type: "enter-search", session });
    session.start(() => {
      transition({ type: "search-complete", session });
    });
  }

  function startFinderSession(
    actionName: ActionName,
    finder: FinderName,
  ): void {
    const source = FINDER_SOURCES[finder];
    const session: FinderSession = new FinderSession(
      source,
      () => {
        transition({ type: "search-complete", session });
      },
      {
        onShown: () =>
          diag.record("command", { action: actionName, effect: "shown" }),
        onFetchFailed: (e) =>
          diag.record("finder.fetch_failed", { finder, ...classifyError(e) }),
        onLateResponse: () => diag.record("finder.late_response", { finder }),
      },
    );
    transition({ type: "enter-search", session });
    void session.start();
  }

  function searchStuckReason(session: Search): string | null {
    if (session instanceof FinderSession && !session.shown) {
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

  function endSearchSession(): void {
    if (state.mode === "search") {
      state.session.close();
    }
  }

  function runPageAction(
    actionName: keyof PageActions,
    scrolls: boolean,
  ): void {
    const before = [window.scrollX, window.scrollY];
    pageActions[actionName]();
    if (!scrolls) {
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

  function runSearchOp(
    actionName: ActionName,
    op: "start" | "next" | "prev",
  ): void {
    if (op === "start") {
      startSearchSession();
      diag.record("command", { action: actionName, effect: "shown" });
      return;
    }
    if (op === "next") {
      lastSearch?.next();
    } else {
      lastSearch?.prev();
    }
    diag.record("command", {
      action: actionName,
      effect: lastSearch ? "unknown" : "none",
    });
  }

  function handleAction(actionName: ActionName): void {
    const spec = ACTIONS[actionName];
    try {
      switch (spec.kind) {
        case "page":
          if (isPageActionName(actionName)) {
            runPageAction(actionName, spec.scrolls);
          }
          break;
        case "hint":
          startHintSession(actionName, spec.hint);
          break;
        case "search":
          runSearchOp(actionName, spec.op);
          break;
        case "finder":
          startFinderSession(actionName, spec.finder);
          break;
        case "background":
          diag.record("command", { action: actionName, effect: "unknown" });
          send(spec.message).catch(() => {});
          break;
      }
    } catch (e) {
      diag.record("command.failed", {
        action: actionName,
        ...classifyError(e),
      });
      throw e;
    }
  }

  function applyState(
    next: EnabledState,
    source: "init" | "toolbar" | "shortcut",
  ): void {
    if (next.version > version) {
      version = next.version;
      setEnabled(next.enabled, source);
    }
  }

  function setEnabled(
    value: boolean,
    source: "init" | "toolbar" | "shortcut",
  ): void {
    enabled = value;
    diag.record("enabled.changed", { enabled, source });
    if (!enabled) {
      endHintSession();
      endSearchSession();
      handler.reset();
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
        diag.record("page.lifecycle", { kind: "spa-nav", mode: state.mode });
      }
      if (!e.isTrusted) {
        diag.record("input.untrusted", { mode: state.mode });
      }

      const gate = gateKey({
        key: e.key,
        shiftKey: e.shiftKey,
        isComposing: e.isComposing,
        enabled,
      });
      switch (gate) {
        case "composing":
          diag.record("input.ignored", {
            reason: "composing",
            mode: state.mode,
          });
          return;
        case "toggle-enabled":
          suppress(e);
          setEnabled(!enabled, "shortcut");
          send({ type: "set-enabled", enabled }).then(
            (res) => {
              if (isEnabledState(res)) {
                applyState(res, "shortcut");
              }
            },
            () => {},
          );
          return;
        case "disabled":
          diag.record("input.ignored", {
            reason: "disabled",
            mode: state.mode,
          });
          return;
        case "pass":
          break;
        default:
          gate satisfies never;
      }

      checkFocus();

      const focused = deepActiveElement();
      if (isEditable(focused)) {
        transition({ type: "focus-input" });
      } else {
        transition({ type: "blur-input" });
      }

      switch (state.mode) {
        case "insert":
          if (e.key === "Escape") {
            transition({ type: "escape" });
            if (focused instanceof HTMLElement) {
              focused.blur();
            }
          } else {
            diag.record("input.ignored", {
              reason: "insert",
              mode: state.mode,
            });
          }
          return;
        case "hint":
          suppress(e);
          if (e.key === "Escape") {
            endHintSession();
          } else if (state.session.feedKey(e.key) !== "continue") {
            transition({ type: "hint-complete" });
          }
          return;
        case "search":
          if (e.key === "Escape") {
            suppress(e);
            endSearchSession();
          } else {
            const reason = searchStuckReason(state.session);
            if (reason) {
              diag.record("input.ignored", { reason, mode: state.mode });
            }
          }
          return;
        case "normal":
          if (e.key === "Escape" && lastSearch?.highlighted) {
            suppress(e);
            lastSearch.clearHighlights();
            return;
          }
          break;
        default:
          state satisfies never;
      }

      const key = toKeyNotation(e);
      if (key === null) {
        return;
      }
      const pendingBefore = handler.pendingLength;
      const actionName = handler.feed(key);
      if (actionName) {
        suppress(e);
        handleAction(actionName);
      } else if (handler.pendingLength === 0) {
        diag.record("binding.unmatched", {
          seqLen: pendingBefore + 1,
          mode: state.mode,
        });
      }
    },
    true,
  );

  document.addEventListener("focusin", (e) => {
    if (e.isTrusted) {
      checkFocus();
    }
    if (isEditable(deepActiveElement())) {
      endHintSession();
      transition({ type: "focus-input" });
      handler.reset();
    }
  });

  document.addEventListener("focusout", () => {
    transition({ type: "blur-input" });
  });

  window.addEventListener("blur", (e) => {
    if (e.isTrusted) {
      checkFocus();
    }
  });

  for (const kind of ["pageshow", "pagehide"] as const) {
    window.addEventListener(kind, (e) => {
      if (e.isTrusted) {
        diag.record("page.lifecycle", {
          kind,
          persisted: e.persisted,
          mode: state.mode,
        });
      }
    });
  }
  document.addEventListener("visibilitychange", (e) => {
    if (e.isTrusted) {
      diag.record("page.lifecycle", {
        kind: document.visibilityState === "hidden" ? "hidden" : "visible",
        mode: state.mode,
      });
    }
  });

  return {
    applyState,
    getSnapshot() {
      return {
        mode: state.mode,
        enabled,
        sessions: {
          hint: state.mode === "hint",
          search:
            state.mode === "search" && state.session instanceof SearchSession,
          finder:
            state.mode === "search" && state.session instanceof FinderSession,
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
