import { describe, expect, it } from "vitest";
import { createMatcher } from "./search-match.js";

describe("createMatcher", () => {
  it("returns empty array for empty query", () => {
    expect(createMatcher("")("hello world")).toEqual([]);
  });

  it("finds a single match", () => {
    expect(createMatcher("world")("hello world")).toEqual([
      { start: 6, length: 5 },
    ]);
  });

  it("finds multiple matches", () => {
    expect(createMatcher("ab")("ab cd ab ef ab")).toEqual([
      { start: 0, length: 2 },
      { start: 6, length: 2 },
      { start: 12, length: 2 },
    ]);
  });

  it("is case-insensitive", () => {
    expect(createMatcher("Hello")("HELLO hello Hello")).toEqual([
      { start: 0, length: 5 },
      { start: 6, length: 5 },
      { start: 12, length: 5 },
    ]);
  });

  it("returns empty array when no match", () => {
    expect(createMatcher("xyz")("hello world")).toEqual([]);
  });

  it("finds overlapping matches", () => {
    expect(createMatcher("aa")("aaa")).toEqual([
      { start: 0, length: 2 },
      { start: 1, length: 2 },
    ]);
  });

  it("reports offsets of the original text when lowercasing changes length", () => {
    expect(createMatcher("x")("İx")).toEqual([{ start: 1, length: 1 }]);
  });

  it("steps over surrogate pairs", () => {
    expect(createMatcher("😀")("😀😀")).toEqual([
      { start: 0, length: 2 },
      { start: 2, length: 2 },
    ]);
  });

  it("can be reused across texts", () => {
    const find = createMatcher("a");
    expect(find("xxa")).toEqual([{ start: 2, length: 1 }]);
    expect(find("a")).toEqual([{ start: 0, length: 1 }]);
  });

  it("handles query longer than text", () => {
    expect(createMatcher("long query")("short")).toEqual([]);
  });
});
