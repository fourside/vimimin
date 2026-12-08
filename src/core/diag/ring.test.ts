import { describe, expect, it } from "vitest";
import { EventRing } from "./ring.js";
import type { DiagEvent, DiagEventType, FieldValue } from "./schema.js";

let seq = 0;
function ev(
  type: DiagEventType,
  f: Record<string, FieldValue> = {},
): DiagEvent {
  seq++;
  return { ctx: "content", seq, t: seq * 10, type, f };
}

describe("EventRing", () => {
  it("keeps at most maxEvents, counting evictions", () => {
    const ring = new EventRing({ maxEvents: 3, maxPinned: 4 });
    for (let i = 0; i < 5; i++) {
      ring.push(ev("binding.unmatched", { seqLen: i }));
    }
    expect(ring.getEvents().map((e) => e.f.seqLen)).toEqual([2, 3, 4]);
    expect(ring.evicted).toBe(2);
  });

  it("folds identical consecutive events", () => {
    const ring = new EventRing();
    ring.push(ev("command", { action: "scroll-down", effect: "moved" }));
    const second = ev("command", { action: "scroll-down", effect: "moved" });
    ring.push(second);
    ring.push(ev("command", { action: "scroll-down", effect: "none" }));
    const [first] = ring.getEvents();
    expect(ring.getEvents()).toHaveLength(2);
    expect(first?.count).toBe(2);
    expect(first?.lastT).toBe(second.t);
  });

  it("pins failures and the start of a no-effect streak", () => {
    const ring = new EventRing();
    ring.push(ev("finder.late_response", { finder: "tab" }));
    for (let i = 0; i < 5; i++) {
      ring.push(ev("input.ignored", { reason: "search", mode: "search" }));
    }
    for (let i = 0; i < 5; i++) {
      ring.push(ev("command", { action: "scroll-down", effect: "moved" }));
    }
    expect(ring.getPinned().map((e) => [e.type, e.count])).toEqual([
      ["finder.late_response", undefined],
      ["input.ignored", 5],
    ]);
  });

  it("keeps the first and the latest pinned events", () => {
    const ring = new EventRing({ maxEvents: 300, maxPinned: 4 });
    for (let i = 0; i < 10; i++) {
      ring.push(ev("command.failed", { action: "reload", errCode: `${i}` }));
      ring.push(ev("binding.unmatched", { seqLen: 1 }));
    }
    expect(ring.getPinned().map((e) => e.f.errCode)).toEqual([
      "0",
      "1",
      "8",
      "9",
    ]);
  });
});
