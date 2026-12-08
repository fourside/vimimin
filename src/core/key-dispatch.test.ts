import { describe, expect, it } from "vitest";
import { decideKey, gateKey } from "./key-dispatch.js";

const press = (
  key: string,
  extra: Partial<Parameters<typeof gateKey>[0]> = {},
) => ({
  key,
  shiftKey: false,
  isComposing: false,
  enabled: true,
  ...extra,
});

describe("gateKey", () => {
  it.each([
    [
      "composing wins over everything",
      press("Escape", { shiftKey: true, isComposing: true }),
      "composing",
    ],
    [
      "Shift+Escape toggles while enabled",
      press("Escape", { shiftKey: true }),
      "toggle-enabled",
    ],
    [
      "Shift+Escape toggles while disabled",
      press("Escape", { shiftKey: true, enabled: false }),
      "toggle-enabled",
    ],
    [
      "other keys are ignored while disabled",
      press("j", { enabled: false }),
      "disabled",
    ],
    [
      "plain Escape is ignored while disabled",
      press("Escape", { enabled: false }),
      "disabled",
    ],
    ["other keys pass while enabled", press("j"), null],
    ["plain Escape passes while enabled", press("Escape"), null],
  ] as const)("%s", (_, input, expected) => {
    expect(gateKey(input)).toBe(expected);
  });
});

describe("decideKey", () => {
  it.each([
    ["insert", "Escape", false, "leave-insert"],
    ["insert", "j", false, "ignore-insert"],
    ["hint", "Escape", false, "cancel-hint"],
    ["hint", "a", false, "feed-hint"],
    ["search", "Escape", false, "cancel-search"],
    ["search", "a", false, "pass-to-search"],
    ["normal", "Escape", true, "clear-highlights"],
    ["normal", "Escape", false, "feed-keymap"],
    ["normal", "j", true, "feed-keymap"],
    ["normal", "j", false, "feed-keymap"],
  ] as const)(
    "%s mode, %s (highlighted: %s) → %s",
    (mode, key, highlighted, expected) => {
      expect(decideKey({ key, mode, searchHighlighted: highlighted })).toBe(
        expected,
      );
    },
  );

  it("only clears highlights in normal mode", () => {
    for (const mode of ["insert", "hint", "search"] as const) {
      expect(
        decideKey({ key: "Escape", mode, searchHighlighted: true }),
      ).not.toBe("clear-highlights");
    }
  });
});
