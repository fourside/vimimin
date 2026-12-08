import { describe, expect, it } from "vitest";
import { isObject } from "./guards.js";

describe("isObject", () => {
  it("accepts plain objects and other non-array objects", () => {
    expect(isObject({})).toBe(true);
    expect(isObject({ a: 1 })).toBe(true);
    expect(isObject(new Error("x"))).toBe(true);
  });

  it("rejects null, arrays and primitives", () => {
    for (const value of [null, undefined, [], [1], "a", 1, true]) {
      expect(isObject(value)).toBe(false);
    }
  });
});
