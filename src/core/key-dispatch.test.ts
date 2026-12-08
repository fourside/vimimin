import { describe, expect, it } from "vitest";
import { gateKey } from "./key-dispatch.js";

type Input = Parameters<typeof gateKey>[0];

const press = (key: string, extra: Partial<Input> = {}): Input => ({
  key,
  shiftKey: false,
  isComposing: false,
  enabled: true,
  ...extra,
});

describe("gateKey", () => {
  it.each([
    [
      "composing wins over the toggle",
      press("Escape", { shiftKey: true, isComposing: true }),
      "composing",
    ],
    [
      "composing wins over disabled",
      press("a", { isComposing: true, enabled: false }),
      "composing",
    ],
    [
      "composing wins over the toggle while disabled",
      press("Escape", { shiftKey: true, isComposing: true, enabled: false }),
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
    ["Shift with another key passes", press("J", { shiftKey: true }), "pass"],
    [
      "Shift with another key is ignored while disabled",
      press("J", { shiftKey: true, enabled: false }),
      "disabled",
    ],
    ["other keys pass while enabled", press("j"), "pass"],
    ["plain Escape passes while enabled", press("Escape"), "pass"],
  ] as const)("%s", (_, input, expected) => {
    expect(gateKey(input)).toBe(expected);
  });
});
