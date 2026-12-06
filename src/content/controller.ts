import type { ActionRegistry } from "../core/action-registry.js";
import type { Diag } from "../core/diag/recorder.js";
import { classifyError } from "../core/diag/sanitize.js";
import { type InvariantRule, toActionId } from "../core/diag/schema.js";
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

type ControllerDiag = Diag & {
  nextCorr(): string;
  isEnabled(): boolean;
};

type Controller = {
  setEnabled(value: boolean, source: "init" | "toolbar"): void;
  /** Current internal state for a diagnostic snapshot. No page content. */
  getSnapshot(): Record<string, unknown>;
};

/** How a command was triggered, recorded with its command.* events. */
type CommandCtx = {
  action: string;
  seqLen: number;
  viaTimeout: boolean;
  corr: string;
  startedAt: number;
};

/** A session may legitimately have no UI while its list is being fetched. */
const SEARCH_UI_GRACE_MS = 3000;
/** Smooth scrolling needs a moment before the position changes. */
const SCROLL_EFFECT_DELAY_MS = 100;

export function setupController(
  keymap: Keymap,
  registry: ActionRegistry,
  diag: ControllerDiag,
): Controller {
  let enabled = true;
  let mode: Mode = "normal";
  let hintSession: HintSession | null = null;
  let hintCtx: CommandCtx | null = null;
  let searchSession: SearchSession | null = null;
  let tabFinderSession: TabFinderSession | null = null;
  let bookmarkFinderSession: BookmarkFinderSession | null = null;
  let historyFinderSession: HistoryFinderSession | null = null;
  const handler = new KeyHandler(keymap);

  const initAt = performance.now();
  let lastKeydownAt: number | null = null;
  let searchStartedAt = 0;
  let lastFocusKind = "";
  let lastHref = location.href;
  let lastPageshowPersisted: boolean | null = null;
  const reportedRules = new Set<InvariantRule>();
  const activeViolations = new Set<InvariantRule>();

  // --- diagnostics helpers -------------------------------------------------

  function transition(event: ModeEvent): void {
    const from = mode;
    mode = nextMode(mode, event);
    if (from !== mode) {
      diag.record("mode.changed", { from, to: mode, event });
      activeViolations.clear();
    }
  }

  function newCommand(actionName: string, seqLen: number, viaTimeout: boolean) {
    return {
      action: toActionId(actionName),
      seqLen,
      viaTimeout,
      corr: diag.nextCorr(),
      startedAt: performance.now(),
    };
  }

  function commandStarted(
    ctx: CommandCtx,
    extra: Record<string, unknown> = {},
  ) {
    diag.record(
      "command.started",
      {
        action: ctx.action,
        seqLen: ctx.seqLen,
        viaTimeout: ctx.viaTimeout,
        ...extra,
      },
      { corr: ctx.corr },
    );
  }

  function commandCompleted(ctx: CommandCtx, extra: Record<string, unknown>) {
    diag.record(
      "command.completed",
      {
        action: ctx.action,
        seqLen: ctx.seqLen,
        viaTimeout: ctx.viaTimeout,
        durMs: performance.now() - ctx.startedAt,
        ...extra,
      },
      { corr: ctx.corr },
    );
  }

  function commandFailed(ctx: CommandCtx, e: unknown) {
    safely(() =>
      diag.record(
        "command.failed",
        {
          action: ctx.action,
          durMs: performance.now() - ctx.startedAt,
          ...classifyError(e),
        },
        { corr: ctx.corr },
      ),
    );
  }

  /** Send to background, recording failures instead of leaving them unhandled. */
  function send(message: { type: string }, ctx?: CommandCtx): Promise<unknown> {
    const startedAt = performance.now();
    const corr = ctx?.corr;
    let pending: Promise<unknown>;
    try {
      pending = browser.runtime.sendMessage(
        corr ? { ...message, corr } : message,
      );
    } catch (e) {
      pending = Promise.reject(e);
    }
    return pending.catch((e: unknown) => {
      safely(() =>
        diag.record(
          "message.failed",
          {
            msgType: message.type,
            durMs: performance.now() - startedAt,
            ...classifyError(e),
          },
          corr ? { corr } : {},
        ),
      );
      throw e;
    });
  }

  function checkFocus(): void {
    const { kind, editable } = describeFocus();
    if (kind !== lastFocusKind) {
      lastFocusKind = kind;
      diag.record("focus.changed", { kind, editable });
    }
  }

  function violated(rule: InvariantRule): void {
    // Record once per episode (until the mode changes), so that repeated
    // keys fold into a single input.ignored streak.
    if (activeViolations.has(rule)) return;
    activeViolations.add(rule);
    diag.record("state.invariant_violated", { rule, mode });
    if (reportedRules.has(rule) || !diag.isEnabled()) return;
    reportedRules.add(rule);
    // Ask the background to capture an incident right away. The background
    // applies rate limits; failures are recorded by send().
    safely(() => {
      send({ type: "diag-auto-incident", rule } as { type: string }).catch(
        () => {},
      );
    });
  }

  function checkSearchInvariants(): void {
    const session =
      searchSession ??
      tabFinderSession ??
      bookmarkFinderSession ??
      historyFinderSession;
    if (!session) {
      violated("search-mode-without-session");
      return;
    }
    const uiShown =
      isUiPresent("vimimin-search-bar") || isUiPresent("vimimin-tab-finder");
    if (!uiShown && performance.now() - searchStartedAt > SEARCH_UI_GRACE_MS) {
      violated("search-session-without-ui");
    }
  }

  function checkHintInvariants(): void {
    if (!hintSession) {
      violated("hint-mode-without-session");
    } else if (!isUiPresent("vimimin-hint-container")) {
      violated("hint-session-without-ui");
    }
  }

  /** Run diagnostics code without ever disturbing key handling. */
  function safely(fn: () => void): void {
    try {
      fn();
    } catch {
      // Diagnostics must not affect behavior.
    }
  }

  function finderEvents(
    ctx: CommandCtx,
    finder: "tab" | "bookmark" | "history",
  ): FinderEvents {
    return {
      onShown: () => safely(() => commandCompleted(ctx, { effect: "shown" })),
      onFetchFailed: (e) =>
        safely(() => {
          diag.record(
            "finder.fetch_failed",
            { finder, ...classifyError(e) },
            { corr: ctx.corr },
          );
          commandFailed(ctx, e);
        }),
      onLateResponse: () =>
        safely(() =>
          diag.record("finder.late_response", { finder }, { corr: ctx.corr }),
        ),
    };
  }

  // --- sessions --------------------------------------------------------------

  function startHintSession(actionName: string, ctx: CommandCtx): void {
    const actionType = parseHintActionType(actionName);
    if (!actionType) return;
    hintSession = new HintSession(actionType);
    hintCtx = ctx;
    commandStarted(ctx, { targetCount: hintSession.targetCount });
    transition("enter-hint");
  }

  function finishHint(effect: "unknown" | "cancelled"): void {
    if (hintCtx) commandCompleted(hintCtx, { effect });
    hintCtx = null;
  }

  function endHintSession(): void {
    hintSession?.destroy();
    hintSession = null;
    finishHint("cancelled");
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

  function endSearchSession(): void {
    searchSession?.destroy();
  }

  function startTabFinderSession(ctx: CommandCtx): void {
    tabFinderSession = new TabFinderSession();
    searchStartedAt = performance.now();
    transition("enter-search");
    tabFinderSession.start(
      () => {
        tabFinderSession = null;
        transition("search-complete");
      },
      finderEvents(ctx, "tab"),
    );
  }

  function endTabFinderSession(): void {
    tabFinderSession?.destroy();
  }

  function startBookmarkFinderSession(ctx: CommandCtx): void {
    bookmarkFinderSession = new BookmarkFinderSession();
    searchStartedAt = performance.now();
    transition("enter-search");
    bookmarkFinderSession.start(
      () => {
        bookmarkFinderSession = null;
        transition("search-complete");
      },
      finderEvents(ctx, "bookmark"),
    );
  }

  function endBookmarkFinderSession(): void {
    bookmarkFinderSession?.destroy();
  }

  function startHistoryFinderSession(ctx: CommandCtx): void {
    historyFinderSession = new HistoryFinderSession();
    searchStartedAt = performance.now();
    transition("enter-search");
    historyFinderSession.start(
      () => {
        historyFinderSession = null;
        transition("search-complete");
      },
      finderEvents(ctx, "history"),
    );
  }

  function endHistoryFinderSession(): void {
    historyFinderSession?.destroy();
  }

  function endAllSearchSessions(): void {
    endSearchSession();
    endTabFinderSession();
    endBookmarkFinderSession();
    endHistoryFinderSession();
  }

  // --- commands ----------------------------------------------------------------

  function runRegistryAction(actionName: string, ctx: CommandCtx): void {
    const action = registry.get(actionName);
    if (!action) {
      commandCompleted(ctx, { effect: "none" });
      return;
    }
    if (!actionName.startsWith("scroll-")) {
      action();
      commandCompleted(ctx, { effect: "n/a" });
      return;
    }
    const beforeX = window.scrollX;
    const beforeY = window.scrollY;
    action();
    // Observe the effect later without delaying the key handling.
    setTimeout(() => {
      const moved = window.scrollX !== beforeX || window.scrollY !== beforeY;
      commandCompleted(ctx, {
        effect: moved ? "moved" : "none",
        rootScrollable: isRootScrollable(),
      });
    }, SCROLL_EFFECT_DELAY_MS);
  }

  function handleAction(
    actionName: string,
    seqLen: number,
    viaTimeout: boolean,
  ): void {
    const ctx = newCommand(actionName, seqLen, viaTimeout);
    try {
      if (parseHintActionType(actionName)) {
        startHintSession(actionName, ctx);
      } else if (actionName === "search-start") {
        startSearchSession();
        commandCompleted(ctx, { effect: "shown" });
      } else if (actionName === "search-next" || actionName === "search-prev") {
        if (!searchSession) {
          commandCompleted(ctx, { effect: "none" });
        } else {
          if (actionName === "search-next") searchSession.next();
          else searchSession.prev();
          commandCompleted(ctx, { effect: "unknown" });
        }
      } else if (actionName === "tab-finder") {
        commandStarted(ctx);
        startTabFinderSession(ctx);
      } else if (actionName === "bookmark-finder") {
        commandStarted(ctx);
        startBookmarkFinderSession(ctx);
      } else if (actionName === "history-finder") {
        commandStarted(ctx);
        startHistoryFinderSession(ctx);
      } else if (
        actionName === "bookmark-toggle" ||
        actionName.startsWith("tab-")
      ) {
        commandStarted(ctx);
        send({ type: actionName }, ctx).then(
          () => commandCompleted(ctx, { effect: "n/a" }),
          (e: unknown) => commandFailed(ctx, e),
        );
      } else {
        runRegistryAction(actionName, ctx);
      }
    } catch (e) {
      commandFailed(ctx, e);
      throw e;
    }
  }

  handler.onTimeout = (actionName) => {
    handleAction(actionName, handler.pendingLength || 1, true);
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
        if (mode === "search") endAllSearchSessions();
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
            finishHint(result === "complete" ? "unknown" : "cancelled");
            transition("hint-complete");
          }
        } else {
          checkHintInvariants();
        }
        return;
      }

      if (mode === "search") {
        // The search bar / finder input handles its own Escape. An Escape that
        // reaches here comes from outside our UI, e.g. while a finder is still
        // waiting for its list: cancel so we never get stuck in search mode.
        if (e.key === "Escape" && !isInputElement(e.target)) {
          suppress(e);
          endAllSearchSessions();
          return;
        }
        checkSearchInvariants();
        diag.record("input.ignored", { reason: "search", mode });
        return;
      }

      const pendingBefore = handler.pendingLength;
      const key = toKeyNotation(e);
      const actionName = handler.feed(key, mode);
      if (actionName) {
        suppress(e);
        handleAction(actionName, pendingBefore + 1, false);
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

  // Focus moving into an iframe (where vimimin does not run) shows up here.
  window.addEventListener("blur", (e) => {
    if (e.isTrusted) checkFocus();
  });

  // Page scripts can dispatch synthetic events; only record real ones.
  window.addEventListener("pageshow", (e) => {
    if (!e.isTrusted) return;
    lastPageshowPersisted = e.persisted;
    diag.record("page.lifecycle", {
      kind: "pageshow",
      persisted: e.persisted,
      mode,
    });
  });
  window.addEventListener("pagehide", (e) => {
    if (!e.isTrusted) return;
    diag.record("page.lifecycle", {
      kind: "pagehide",
      persisted: e.persisted,
      mode,
    });
  });
  document.addEventListener("visibilitychange", (e) => {
    if (!e.isTrusted) return;
    diag.record("page.lifecycle", {
      kind: document.visibilityState === "hidden" ? "hidden" : "visible",
      mode,
    });
  });

  return {
    setEnabled(value: boolean, source: "init" | "toolbar") {
      enabled = value;
      diag.record("enabled.changed", { enabled, source });
    },
    getSnapshot() {
      const focus = describeFocus();
      const now = performance.now();
      return {
        mode,
        enabled,
        sessions: {
          hint: hintSession !== null,
          search: searchSession !== null,
          tabFinder: tabFinderSession !== null,
          bookmarkFinder: bookmarkFinderSession !== null,
          historyFinder: historyFinderSession !== null,
        },
        ui: {
          hint: isUiPresent("vimimin-hint-container"),
          searchBar: isUiPresent("vimimin-search-bar"),
          finder: isUiPresent("vimimin-tab-finder"),
        },
        keyBufferLen: handler.pendingLength,
        keyTimerPending: handler.timerPending,
        focusKind: focus.kind,
        focusEditable: focus.editable,
        docHasFocus: document.hasFocus(),
        visibility: document.visibilityState,
        readyState: document.readyState,
        rootScrollable: isRootScrollable(),
        isTop: window === window.top,
        msSinceInit: Math.round(now - initAt),
        lastKeydownAgoMs:
          lastKeydownAt === null ? null : Math.round(now - lastKeydownAt),
        lastPageshowPersisted,
      };
    },
  };
}
