import { describe, expect, it } from "vitest";
import { getCorrelationId, isContentMessage } from "./messages.js";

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
      "toggle-enabled",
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

describe("diagnostic messages", () => {
  it("accepts auto-incident requests only for known rules", () => {
    expect(
      isContentMessage({
        type: "diag-auto-incident",
        rule: "search-mode-without-session",
      }),
    ).toBe(true);
    expect(
      isContentMessage({ type: "diag-auto-incident", rule: "anything" }),
    ).toBe(false);
  });

  it("validates diag-record triggers and minutes", () => {
    expect(
      isContentMessage({
        type: "diag-record",
        trigger: "retroactive",
        minutes: 30,
      }),
    ).toBe(true);
    expect(isContentMessage({ type: "diag-record", trigger: "manual" })).toBe(
      true,
    );
    expect(isContentMessage({ type: "diag-record", trigger: "auto" })).toBe(
      false,
    );
    expect(
      isContentMessage({
        type: "diag-record",
        trigger: "retroactive",
        minutes: 1e9,
      }),
    ).toBe(false);
  });

  it("extracts only well-formed correlation ids", () => {
    expect(getCorrelationId({ type: "tab-next", corr: "ab12-3" })).toBe(
      "ab12-3",
    );
    expect(getCorrelationId({ type: "tab-next", corr: "x".repeat(500) })).toBe(
      undefined,
    );
    expect(getCorrelationId({ type: "tab-next" })).toBe(undefined);
  });
});
