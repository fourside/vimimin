export type ModeState<H, S> =
  | { mode: "normal" }
  | { mode: "insert" }
  | { mode: "hint"; session: H }
  | { mode: "search"; session: S };

export type ModeEvent<H, S> =
  | { type: "focus-input" }
  | { type: "blur-input" }
  | { type: "escape" }
  | { type: "enter-hint"; session: H }
  | { type: "hint-complete" }
  | { type: "enter-search"; session: S }
  | { type: "search-complete"; session: S };

const modeEventTypes: Record<ModeEvent<unknown, unknown>["type"], true> = {
  "focus-input": true,
  "blur-input": true,
  escape: true,
  "enter-hint": true,
  "hint-complete": true,
  "enter-search": true,
  "search-complete": true,
};

export const MODE_EVENT_TYPES = Object.keys(modeEventTypes);

const NORMAL = { mode: "normal" } as const;

export function nextState<H, S>(
  state: ModeState<H, S>,
  event: ModeEvent<H, S>,
): ModeState<H, S> {
  switch (state.mode) {
    case "normal":
      switch (event.type) {
        case "focus-input":
          return { mode: "insert" };
        case "enter-hint":
          return { mode: "hint", session: event.session };
        case "enter-search":
          return { mode: "search", session: event.session };
        default:
          return state;
      }
    case "insert":
      return event.type === "escape" || event.type === "blur-input"
        ? NORMAL
        : state;
    case "hint":
      return event.type === "escape" || event.type === "hint-complete"
        ? NORMAL
        : state;
    case "search":
      if (event.type === "escape") {
        return NORMAL;
      }
      return event.type === "search-complete" && event.session === state.session
        ? NORMAL
        : state;
  }
}
