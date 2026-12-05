import { describe, expect, it } from "vitest";
import {
  classifyError,
  classifyUrl,
  randomId,
  sanitizeStack,
} from "./sanitize.js";
import { sanitizeFields, toActionId } from "./schema.js";

describe("classifyError", () => {
  it("maps known messages to codes without keeping the message", () => {
    const e = new Error(
      "Could not establish connection. Receiving end does not exist.",
    );
    const info = classifyError(e);
    expect(info.errClass).toBe("Error");
    expect(info.errCode).toBe("no-receiver");
    expect(JSON.stringify(info)).not.toContain("Receiving");
  });

  it("drops messages that may contain user data", () => {
    const info = classifyError(
      new TypeError("failed for https://secret.example/?token=abc"),
    );
    expect(info.errClass).toBe("TypeError");
    expect(info.errCode).toBe("other");
    expect(JSON.stringify(info)).not.toContain("secret");
  });

  it("handles non-errors", () => {
    expect(classifyError("boom").errCode).toBe("non-error");
    expect(classifyError(undefined).errClass).toBe("non-error");
  });

  it("normalizes unknown error names", () => {
    const e = new Error("x");
    e.name = "MyCustomSecretError";
    expect(classifyError(e).errClass).toBe("Error");
  });
});

describe("sanitizeStack", () => {
  it("keeps only own-bundle frames without the extension UUID", () => {
    const stack = [
      "handleAction@moz-extension://0123abcd-0123-4567-89ab-0123456789ab/content.js:120:7",
      "pageFn@https://example.com/app.js?token=abc:1:2",
      "@moz-extension://0123abcd-0123-4567-89ab-0123456789ab/background.js:5:3",
    ].join("\n");
    expect(sanitizeStack(stack)).toBe(
      "handleAction@content.js:120:7\n@background.js:5:3",
    );
  });

  it("rejects frames that only look like extension frames", () => {
    const stack = [
      "secret.example/path@https://evil.example/x/content.js:1:2",
      "a<b>@moz-extension://0123abcd-0123-4567-89ab-0123456789ab/content.js:1:2",
    ].join("\n");
    expect(sanitizeStack(stack)).toBe("");
  });

  it("limits the number of frames", () => {
    const stack = Array.from(
      { length: 30 },
      (_, i) =>
        `f${i}@moz-extension://0123abcd-0123-4567-89ab-0123456789ab/content.js:${i}:1`,
    ).join("\n");
    expect(sanitizeStack(stack).split("\n")).toHaveLength(10);
  });
});

describe("classifyUrl", () => {
  it("keeps only the scheme", () => {
    const c = classifyUrl("https://example.com/private/path?q=secret#frag");
    expect(c).toEqual({ scheme: "https", restrictedDomain: false });
  });

  it("detects restricted domains", () => {
    expect(
      classifyUrl("https://addons.mozilla.org/en-US/").restrictedDomain,
    ).toBe(true);
  });

  it("classifies browser pages", () => {
    expect(classifyUrl("about:addons").scheme).toBe("about");
    expect(classifyUrl("view-source:https://a.b").scheme).toBe("view-source");
    expect(classifyUrl("chrome://x").scheme).toBe("other");
    expect(classifyUrl(undefined).scheme).toBe("other");
    expect(classifyUrl("not a url").scheme).toBe("other");
  });
});

describe("sanitizeFields", () => {
  it("drops unknown fields and rejects free-form strings", () => {
    const f = sanitizeFields(
      "binding.unmatched",
      { seqLen: 2, mode: "normal", key: "x", sequence: "g x" },
      sanitizeStack,
    );
    expect(f).toEqual({ seqLen: 2, mode: "normal" });
  });

  it("replaces invalid enum values with 'invalid'", () => {
    const f = sanitizeFields(
      "input.ignored",
      { reason: "password typed: hunter2", mode: "insert" },
      sanitizeStack,
    );
    expect(f.reason).toBe("invalid");
  });

  it("rejects wrong types", () => {
    const f = sanitizeFields(
      "command.completed",
      { durMs: "12", rootScrollable: "yes", targetCount: Number.NaN },
      sanitizeStack,
    );
    expect(f).toEqual({});
  });
});

describe("toActionId", () => {
  it("keeps built-in actions and hides custom ones", () => {
    expect(toActionId("scroll-down")).toBe("scroll-down");
    expect(toActionId("hint-copy-url")).toBe("hint-copy-url");
    expect(toActionId("my-secret-macro")).toBe("custom");
  });
});

describe("randomId", () => {
  it("returns hex of the requested length", () => {
    expect(randomId(4)).toMatch(/^[0-9a-f]{8}$/);
  });
});
