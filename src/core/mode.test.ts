import { describe, expect, it } from "vitest";
import { type ModeEvent, type ModeState, nextState } from "./mode.js";

type State = ModeState<string, string>;
const next = (state: State, event: ModeEvent<string, string>) =>
  nextState(state, event);

const normal: State = { mode: "normal" };
const insert: State = { mode: "insert" };
const hint: State = { mode: "hint", session: "h1" };
const search: State = { mode: "search", session: "s1" };

describe("nextState", () => {
  it("enters insert, hint and search from normal", () => {
    expect(next(normal, { type: "focus-input" })).toEqual(insert);
    expect(next(normal, { type: "enter-hint", session: "h1" })).toEqual(hint);
    expect(next(normal, { type: "enter-search", session: "s1" })).toEqual(
      search,
    );
  });

  it("leaves insert on escape or blur, and ignores other events", () => {
    expect(next(insert, { type: "escape" })).toEqual(normal);
    expect(next(insert, { type: "blur-input" })).toEqual(normal);
    expect(next(insert, { type: "enter-hint", session: "h1" })).toEqual(insert);
  });

  it("keeps hint and search while an input gains focus", () => {
    expect(next(hint, { type: "focus-input" })).toEqual(hint);
    expect(next(search, { type: "focus-input" })).toEqual(search);
  });

  it("leaves hint on escape or completion", () => {
    expect(next(hint, { type: "escape" })).toEqual(normal);
    expect(next(hint, { type: "hint-complete" })).toEqual(normal);
  });

  it("leaves search only when its own session completes", () => {
    expect(next(search, { type: "search-complete", session: "s1" })).toEqual(
      normal,
    );
    expect(next(search, { type: "search-complete", session: "old" })).toEqual(
      search,
    );
    expect(next(search, { type: "escape" })).toEqual(normal);
  });

  it("ignores blur and completion events in normal mode", () => {
    expect(next(normal, { type: "blur-input" })).toEqual(normal);
    expect(next(normal, { type: "hint-complete" })).toEqual(normal);
    expect(next(normal, { type: "search-complete", session: "s1" })).toEqual(
      normal,
    );
  });
});
