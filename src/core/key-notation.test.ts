import { describe, expect, it } from "vitest";
import { toKeyNotation } from "./key-notation.js";

const key = (k: string, mods: Partial<Record<string, boolean>> = {}) => ({
  key: k,
  ctrlKey: mods.ctrl ?? false,
  altKey: mods.alt ?? false,
  metaKey: mods.meta ?? false,
  getModifierState: (m: string) => m === "AltGraph" && (mods.altGraph ?? false),
});

describe("toKeyNotation", () => {
  it("returns plain and shifted keys as is", () => {
    expect(toKeyNotation(key("j"))).toBe("j");
    expect(toKeyNotation(key("T"))).toBe("T");
    expect(toKeyNotation(key("$"))).toBe("$");
    expect(toKeyNotation(key("Escape"))).toBe("Escape");
  });

  it("ignores modifiers pressed on their own", () => {
    for (const m of ["Shift", "Control", "Alt", "Meta", "CapsLock"]) {
      expect(toKeyNotation(key(m))).toBeNull();
    }
  });

  it("maps Ctrl combinations to <C-x>", () => {
    expect(toKeyNotation(key("d", { ctrl: true }))).toBe("<C-d>");
  });

  it("leaves Alt and Meta combinations to the browser", () => {
    expect(toKeyNotation(key("d", { alt: true }))).toBeNull();
    expect(toKeyNotation(key("d", { meta: true }))).toBeNull();
    expect(toKeyNotation(key("d", { ctrl: true, meta: true }))).toBeNull();
  });

  it("treats AltGr as typing a character", () => {
    expect(
      toKeyNotation(key("@", { ctrl: true, alt: true, altGraph: true })),
    ).toBe("@");
  });
});
