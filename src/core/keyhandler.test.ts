import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KeyHandler } from "./keyhandler.js";
import type { Keymap } from "./keymap.js";

const keymap: Keymap = {
  normal: {
    j: "scroll-down",
    "<C-d>": "scroll-half-page-down",
    "g g": "scroll-to-top",
  },
  insert: {},
  hint: {},
  search: {},
};

const overlapKeymap: Keymap = {
  ...keymap,
  normal: { g: "reload", "g g": "scroll-to-top" },
};

describe("KeyHandler", () => {
  const onTimeout = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    onTimeout.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves a single-key binding immediately", () => {
    const h = new KeyHandler(keymap, onTimeout);
    expect(h.feed("j", "normal")).toBe("scroll-down");
    expect(h.feed("<C-d>", "normal")).toBe("scroll-half-page-down");
  });

  it("only uses bindings of the given mode", () => {
    const h = new KeyHandler(keymap, onTimeout);
    expect(h.feed("j", "insert")).toBeNull();
  });

  it("returns null for an unbound key and starts over afterwards", () => {
    const h = new KeyHandler(keymap, onTimeout);
    expect(h.feed("x", "normal")).toBeNull();
    expect(h.pendingLength).toBe(0);
    expect(h.feed("j", "normal")).toBe("scroll-down");
  });

  describe("key sequences", () => {
    it("holds the first key and resolves on the second", () => {
      const h = new KeyHandler(keymap, onTimeout);
      expect(h.feed("g", "normal")).toBeNull();
      expect(h.pendingLength).toBe(1);
      expect(h.feed("g", "normal")).toBe("scroll-to-top");
      expect(h.pendingLength).toBe(0);
    });

    it("drops a sequence that cannot complete", () => {
      const h = new KeyHandler(keymap, onTimeout);
      h.feed("g", "normal");
      expect(h.feed("x", "normal")).toBeNull();
      expect(h.feed("j", "normal")).toBe("scroll-down");
    });

    it("abandons an unbound prefix after 300ms without firing", () => {
      const h = new KeyHandler(keymap, onTimeout);
      h.feed("g", "normal");
      vi.advanceTimersByTime(300);
      expect(onTimeout).not.toHaveBeenCalled();
      expect(h.feed("g", "normal")).toBeNull();
    });

    it("forgets the held key on reset()", () => {
      const h = new KeyHandler(keymap, onTimeout);
      h.feed("g", "normal");
      h.reset();
      expect(h.feed("g", "normal")).toBeNull();
      expect(h.feed("g", "normal")).toBe("scroll-to-top");
    });
  });

  describe("single key that is also a sequence prefix", () => {
    it("resolves the longer sequence when completed in time", () => {
      const h = new KeyHandler(overlapKeymap, onTimeout);
      expect(h.feed("g", "normal")).toBeNull();
      vi.advanceTimersByTime(299);
      expect(h.feed("g", "normal")).toBe("scroll-to-top");
      vi.runAllTimers();
      expect(onTimeout).not.toHaveBeenCalled();
    });

    it("fires the single-key binding once 300ms pass", () => {
      const h = new KeyHandler(overlapKeymap, onTimeout);
      h.feed("g", "normal");
      vi.advanceTimersByTime(299);
      expect(onTimeout).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onTimeout).toHaveBeenCalledExactlyOnceWith("reload");
      expect(h.pendingLength).toBe(0);
    });
  });
});
