import { describe, expect, it } from "vitest";
import {
  isBackgroundMessage,
  isContentMessage,
  isFinderEntry,
  isTabInfo,
} from "./messages.js";

describe("isContentMessage", () => {
  it("accepts valid simple message", () => {
    expect(isContentMessage({ type: "get-enabled" })).toBe(true);
  });

  it("accepts valid tab-switch message with tabId", () => {
    expect(isContentMessage({ type: "tab-switch", tabId: 42 })).toBe(true);
  });

  it("rejects null", () => {
    expect(isContentMessage(null)).toBe(false);
  });

  it("rejects string", () => {
    expect(isContentMessage("get-enabled")).toBe(false);
  });

  it("rejects object without type", () => {
    expect(isContentMessage({ foo: "bar" })).toBe(false);
  });

  it("rejects object with non-string type", () => {
    expect(isContentMessage({ type: 123 })).toBe(false);
  });

  it("rejects unknown type", () => {
    expect(isContentMessage({ type: "unknown-action" })).toBe(false);
  });

  it.each(["constructor", "toString", "__proto__"])(
    "rejects the type %s named like an Object.prototype member",
    (type) => {
      expect(isContentMessage({ type })).toBe(false);
    },
  );

  it("rejects tab-switch without tabId", () => {
    expect(isContentMessage({ type: "tab-switch" })).toBe(false);
  });

  it("rejects tab-switch with non-number tabId", () => {
    expect(isContentMessage({ type: "tab-switch", tabId: "42" })).toBe(false);
  });

  it("accepts valid tab-open message with url", () => {
    expect(
      isContentMessage({ type: "tab-open", url: "https://example.com" }),
    ).toBe(true);
  });

  it("rejects tab-open without url", () => {
    expect(isContentMessage({ type: "tab-open" })).toBe(false);
  });

  it("rejects tab-open with non-string url", () => {
    expect(isContentMessage({ type: "tab-open", url: 123 })).toBe(false);
  });

  it("accepts tab-close without tabId", () => {
    expect(isContentMessage({ type: "tab-close" })).toBe(true);
  });

  it("accepts tab-close with numeric tabId", () => {
    expect(isContentMessage({ type: "tab-close", tabId: 7 })).toBe(true);
  });

  it("rejects tab-close with non-number tabId", () => {
    expect(isContentMessage({ type: "tab-close", tabId: "7" })).toBe(false);
  });

  it("accepts all valid message types", () => {
    const types = [
      "get-enabled",
      "tab-next",
      "tab-prev",
      "tab-close",
      "tab-restore",
      "tab-first",
      "tab-last",
      "tab-list",
      "bookmark-list",
      "bookmark-toggle",
      "history-list",
    ];
    for (const type of types) {
      expect(isContentMessage({ type })).toBe(true);
    }
  });
});

describe("diag-record", () => {
  it("accepts an optional positive number of minutes", () => {
    expect(isContentMessage({ type: "diag-record" })).toBe(true);
    expect(isContentMessage({ type: "diag-record", minutes: 30 })).toBe(true);
    expect(isContentMessage({ type: "diag-record", minutes: 0 })).toBe(false);
    expect(isContentMessage({ type: "diag-record", minutes: -1 })).toBe(false);
    expect(
      isContentMessage({ type: "diag-record", minutes: Number("1e400") }),
    ).toBe(false);
    expect(isContentMessage({ type: "diag-record", minutes: "30" })).toBe(
      false,
    );
  });
});

describe("set-enabled", () => {
  it("requires a boolean", () => {
    expect(isContentMessage({ type: "set-enabled", enabled: false })).toBe(
      true,
    );
    expect(isContentMessage({ type: "set-enabled" })).toBe(false);
    expect(isContentMessage({ type: "set-enabled", enabled: "true" })).toBe(
      false,
    );
  });
});

describe("isBackgroundMessage", () => {
  it("accepts the messages the background sends to content scripts", () => {
    expect(isBackgroundMessage({ type: "diag-snapshot" })).toBe(true);
    expect(
      isBackgroundMessage({ type: "set-enabled", enabled: true, version: 1 }),
    ).toBe(true);
    expect(
      isBackgroundMessage({ type: "set-enabled", enabled: false, version: 0 }),
    ).toBe(true);
  });

  it("rejects set-enabled without a boolean and an integer version", () => {
    expect(isBackgroundMessage({ type: "set-enabled", version: 1 })).toBe(
      false,
    );
    expect(
      isBackgroundMessage({ type: "set-enabled", enabled: "true", version: 1 }),
    ).toBe(false);
    expect(isBackgroundMessage({ type: "set-enabled", enabled: true })).toBe(
      false,
    );
  });

  it.each(["1", 1.5, Number.NaN])(
    "rejects set-enabled with version %s",
    (version) => {
      expect(
        isBackgroundMessage({ type: "set-enabled", enabled: true, version }),
      ).toBe(false);
    },
  );

  it("rejects types the background never sends and non-objects", () => {
    expect(isBackgroundMessage({ type: "tab-next" })).toBe(false);
    expect(isBackgroundMessage(null)).toBe(false);
    expect(isBackgroundMessage("diag-snapshot")).toBe(false);
  });
});

describe("finder items", () => {
  const entry = { title: "Example", url: "https://example.com" };
  const tab = { ...entry, id: 3, active: false };

  it("accepts an entry with title and url", () => {
    expect(isFinderEntry(entry)).toBe(true);
    expect(isFinderEntry(tab)).toBe(true);
  });

  it("rejects an entry without string title and url", () => {
    expect(isFinderEntry({ url: entry.url })).toBe(false);
    expect(isFinderEntry({ title: entry.title })).toBe(false);
    expect(isFinderEntry({ title: 1, url: entry.url })).toBe(false);
    expect(isFinderEntry({ title: entry.title, url: 1 })).toBe(false);
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", "x"],
    ["an array of entries", [entry]],
  ])("rejects %s as an item without throwing", (_, item) => {
    expect(isFinderEntry(item)).toBe(false);
    expect(isTabInfo(item)).toBe(false);
  });

  it("accepts a tab only with numeric id and boolean active", () => {
    expect(isTabInfo(tab)).toBe(true);
    expect(isTabInfo(entry)).toBe(false);
    expect(isTabInfo({ ...tab, id: "3" })).toBe(false);
    expect(isTabInfo({ ...tab, active: undefined })).toBe(false);
    expect(isTabInfo({ ...tab, active: "false" })).toBe(false);
    expect(isTabInfo({ id: 3, active: true, url: entry.url })).toBe(false);
    expect(isTabInfo({ id: 3, active: true, title: entry.title })).toBe(false);
  });
});
