import { describe, expect, it } from "vitest";
import { EventRing } from "./ring.js";
import type { DiagEvent, DiagEventType, DiagFields } from "./schema.js";

let seq = 0;
function ev(type: DiagEventType, f: DiagFields, t = seq): DiagEvent {
  seq++;
  return { v: 1, ctx: "content", seq, t, type, sev: "info", f };
}

describe("EventRing", () => {
  it("enforces the event count limit", () => {
    const ring = new EventRing({ maxEvents: 3, maxBytes: 1e6, maxPinned: 4 });
    for (let i = 0; i < 5; i++) {
      ring.push(ev("mode.changed", { from: "normal", to: "insert" }));
    }
    expect(ring.getEvents()).toHaveLength(3);
    expect(ring.evicted).toBe(2);
  });

  it("enforces the byte limit", () => {
    const ring = new EventRing({ maxEvents: 100, maxBytes: 500, maxPinned: 4 });
    for (let i = 0; i < 20; i++) {
      ring.push(ev("mode.changed", { from: "normal", to: "insert" }));
    }
    expect(ring.byteSize).toBeLessThanOrEqual(500);
    expect(ring.getEvents().length).toBeLessThan(20);
  });

  it("folds 100 identical no-effect commands into one event", () => {
    const ring = new EventRing();
    for (let i = 0; i < 100; i++) {
      ring.push(
        ev("command.completed", { action: "scroll-down", effect: "none" }, i),
      );
    }
    const events = ring.getEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.count).toBe(100);
    expect(events[0]?.t).toBe(0);
    expect(events[0]?.lastT).toBe(99);
  });

  it("starts a new event when the outcome changes", () => {
    const ring = new EventRing();
    ring.push(
      ev("command.completed", { action: "scroll-down", effect: "none" }),
    );
    ring.push(
      ev("command.completed", { action: "scroll-down", effect: "moved" }),
    );
    ring.push(
      ev("command.completed", { action: "scroll-down", effect: "none" }),
    );
    expect(ring.getEvents()).toHaveLength(3);
  });

  it("does not fold types without an identity", () => {
    const ring = new EventRing();
    ring.push(ev("mode.changed", { from: "normal", to: "insert" }));
    ring.push(ev("mode.changed", { from: "normal", to: "insert" }));
    expect(ring.getEvents()).toHaveLength(2);
  });

  it("pins anomalies so they survive ring overflow", () => {
    const ring = new EventRing({ maxEvents: 5, maxBytes: 1e6, maxPinned: 20 });
    ring.push(
      ev("state.invariant_violated", {
        rule: "search-mode-without-session",
        mode: "search",
      }),
    );
    for (let i = 0; i < 50; i++) {
      ring.push(ev("mode.changed", { from: "normal", to: "insert" }));
    }
    expect(
      ring.getEvents().some((e) => e.type === "state.invariant_violated"),
    ).toBe(false);
    expect(ring.getPinned()[0]?.type).toBe("state.invariant_violated");
  });

  it("pins the start of a streak once the threshold is reached", () => {
    const ring = new EventRing();
    for (let i = 0; i < 10; i++) {
      ring.push(ev("input.ignored", { reason: "search", mode: "search" }, i));
    }
    const pinned = ring.getPinned();
    expect(pinned).toHaveLength(1);
    expect(pinned[0]?.t).toBe(0);
    expect(pinned[0]?.count).toBe(3);
  });

  it("keeps the first and latest halves of the pinned area", () => {
    const ring = new EventRing({ maxEvents: 100, maxBytes: 1e6, maxPinned: 4 });
    for (let i = 0; i < 10; i++) {
      ring.push(ev("message.timeout", { msgType: "tab-list", ms: i }, i));
      // Break folding between timeouts.
      ring.push(ev("mode.changed", { from: "normal", to: "insert" }));
    }
    expect(ring.getPinned().map((e) => e.f.ms)).toEqual([0, 1, 8, 9]);
  });
});
