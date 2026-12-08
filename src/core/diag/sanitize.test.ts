import { describe, expect, it } from "vitest";
import {
  classifyError,
  classifyScheme,
  randomId,
  sanitizeStack,
} from "./sanitize.js";
import { sanitizeFields } from "./schema.js";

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

describe("classifyScheme", () => {
  it("keeps only the scheme", () => {
    expect(classifyScheme("https://example.com/private?q=secret")).toBe(
      "https",
    );
    expect(classifyScheme("chrome://x")).toBe("other");
    expect(classifyScheme("not a url")).toBe("other");
    expect(classifyScheme(undefined)).toBe("other");
  });
});

describe("randomId", () => {
  it("returns two hex digits per requested byte", () => {
    expect(randomId(4)).toMatch(/^[0-9a-f]{8}$/);
  });
});

const stack = (s: string) => `clean:${s.length}`;

describe("sanitizeFields", () => {
  it("keeps only declared fields with valid values", () => {
    expect(
      sanitizeFields(
        "input.ignored",
        { reason: "insert", mode: "insert", key: "Q", url: "https://x" },
        stack,
      ),
    ).toEqual({ reason: "insert", mode: "insert" });
  });

  it("replaces values outside the enum", () => {
    expect(
      sanitizeFields("command", { action: "my-secret-action" }, stack),
    ).toEqual({ action: "other" });
  });

  it("rounds numbers and drops wrong types", () => {
    expect(
      sanitizeFields("binding.unmatched", { seqLen: 1.6, mode: 3 }, stack),
    ).toEqual({ seqLen: 2, mode: "other" });
  });

  it("ignores fields named like Object.prototype members", () => {
    expect(
      sanitizeFields(
        "command",
        { constructor: "x", toString: "y", action: "reload" },
        stack,
      ),
    ).toEqual({ action: "reload" });
  });

  it("passes stacks through the sanitizer", () => {
    expect(sanitizeFields("command.failed", { stack: "abc" }, stack)).toEqual({
      stack: "clean:3",
    });
  });
});
