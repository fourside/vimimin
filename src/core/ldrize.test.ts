import { describe, expect, it } from "vitest";
import { findItemScroll } from "./ldrize.js";

const VIEWPORT = 720;

function layout(start: number, heights: number[]) {
  let y = start;
  return heights.map((height) => {
    const item = { y, height };
    y += height;
    return item;
  });
}

function rectsAt(items: { y: number; height: number }[], scrollY: number) {
  return items.map((item) => ({ top: item.y - scrollY, height: item.height }));
}

function walk(
  items: { y: number; height: number }[],
  direction: "next" | "prev",
  times: number,
  startY: number,
) {
  let scrollY = startY;
  const visited: number[] = [];
  for (let i = 0; i < times; i++) {
    const delta = findItemScroll(
      rectsAt(items, scrollY),
      VIEWPORT,
      5,
      direction,
    );
    if (delta === undefined) {
      break;
    }
    scrollY += delta;
    visited.push(
      rectsAt(items, scrollY).findIndex(
        (r) => Math.abs(r.top - (VIEWPORT - r.height) / 2) < 0.5,
      ),
    );
  }
  return visited;
}

describe("findItemScroll", () => {
  it("moves to the following item each time after centering", () => {
    const items = layout(100, Array(20).fill(150));
    expect(walk(items, "next", 5, 1000)).toEqual([8, 9, 10, 11, 12]);
  });

  it("moves to the preceding item each time", () => {
    const items = layout(100, Array(20).fill(150));
    const tenth = items[10];
    const scroll = tenth ? tenth.y + tenth.height / 2 - VIEWPORT / 2 : 0;
    expect(walk(items, "prev", 3, scroll)).toEqual([9, 8, 7]);
  });

  it("does not pick the item that is already centered", () => {
    const rects = [{ top: (VIEWPORT - 150) / 2, height: 150 }];
    expect(findItemScroll(rects, VIEWPORT, 5, "next")).toBeUndefined();
    expect(findItemScroll(rects, VIEWPORT, 5, "prev")).toBeUndefined();
  });

  it("aligns items taller than the viewport to the top", () => {
    const rects = [
      { top: 0, height: 2000 },
      { top: 2000, height: 2000 },
    ];
    expect(findItemScroll(rects, VIEWPORT, 5, "next")).toBe(2000);
  });

  it("ignores hidden items, which report a zero-size rect", () => {
    const items = layout(100, Array(20).fill(150));
    const hidden = { top: 0, height: 0 };
    const rects = [...rectsAt(items, 1000), hidden];
    expect(findItemScroll(rects, VIEWPORT, 5, "prev")).toBe(
      findItemScroll(rectsAt(items, 1000), VIEWPORT, 5, "prev"),
    );
    expect(findItemScroll([hidden], VIEWPORT, 5, "prev")).toBeUndefined();
  });

  it("returns undefined for an empty list", () => {
    expect(findItemScroll([], VIEWPORT, 5, "next")).toBeUndefined();
    expect(findItemScroll([], VIEWPORT, 5, "prev")).toBeUndefined();
  });
});
