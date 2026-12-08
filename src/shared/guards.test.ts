import { describe, expect, it } from "vitest";
import { isObject } from "./guards.js";

describe("isObject", () => {
  it.each([
    ["an empty object", {}],
    ["an object with fields", { a: 1 }],
    ["an Error", new Error("x")],
  ])("accepts %s", (_, value) => {
    expect(isObject(value)).toBe(true);
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["an empty array", []],
    ["an array", [1]],
    ["a string", "a"],
    ["a number", 1],
    ["a boolean", true],
    ["a function", () => {}],
  ])("rejects %s", (_, value) => {
    expect(isObject(value)).toBe(false);
  });
});
