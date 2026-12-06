import { describe, expect, it } from "vitest";
import { DiagRecorder, type DiagTimer, type StoredLog } from "./recorder.js";

function setup(opts: { fail?: boolean; rateLimit?: number } = {}) {
  let now = 1000;
  const timers = new Map<number, { fn: () => void; at: number }>();
  let nextId = 1;
  const timer: DiagTimer = {
    set(fn, ms) {
      const id = nextId++;
      timers.set(id, { fn, at: now + ms });
      return id;
    },
    clear(id) {
      timers.delete(id as number);
    },
  };
  const writes: Record<string, unknown>[] = [];
  const recorder = new DiagRecorder({
    ctx: "content",
    key: "diag:c:abcd",
    meta: { inst: "abcd" },
    storage: {
      async set(items) {
        if (opts.fail) throw new Error("QuotaExceededError");
        writes.push(items);
      },
    },
    timer,
    now: () => now,
    rateLimit: opts.rateLimit,
  });
  return {
    recorder,
    writes,
    advance(ms: number) {
      now += ms;
      for (const [id, t] of [...timers]) {
        if (t.at <= now) {
          timers.delete(id);
          t.fn();
        }
      }
    },
    lastWrite(): StoredLog | undefined {
      return writes[writes.length - 1]?.["diag:c:abcd"] as
        | StoredLog
        | undefined;
    },
  };
}

const flushMicrotasks = () => new Promise((r) => setTimeout(r, 0));

describe("DiagRecorder", () => {
  it("does not write synchronously and debounces writes", async () => {
    const s = setup();
    s.recorder.record("mode.changed", { from: "normal", to: "insert" });
    expect(s.writes).toHaveLength(0);
    s.advance(1000);
    s.recorder.record("mode.changed", { from: "insert", to: "normal" });
    s.advance(1999);
    expect(s.writes).toHaveLength(0);
    s.advance(1);
    await flushMicrotasks();
    expect(s.writes).toHaveLength(1);
    expect(s.lastWrite()?.events).toHaveLength(2);
  });

  it("writes within the max delay even with continuous events", async () => {
    const s = setup();
    for (let i = 0; i < 20; i++) {
      s.recorder.record("mode.changed", { from: "normal", to: "insert" });
      s.advance(1000);
    }
    await flushMicrotasks();
    expect(s.writes.length).toBeGreaterThanOrEqual(1);
  });

  it("survives storage failures and counts them", async () => {
    const s = setup({ fail: true });
    s.recorder.record("mode.changed", { from: "normal", to: "insert" });
    await s.recorder.flush();
    expect(s.recorder.snapshot().meta.dropped).toBe(1);
  });

  it("rate-limits event floods", () => {
    const s = setup({ rateLimit: 5 });
    for (let i = 0; i < 10; i++) {
      s.recorder.record("mode.changed", { from: "normal", to: "insert" });
    }
    const snap = s.recorder.snapshot();
    expect(snap.events).toHaveLength(5);
    expect(snap.meta.dropped).toBe(5);
  });

  it("discards memory and stops writing when disabled", async () => {
    const s = setup();
    s.recorder.record("mode.changed", { from: "normal", to: "insert" });
    s.recorder.setEnabled(false);
    s.recorder.record("mode.changed", { from: "insert", to: "normal" });
    await s.recorder.flush();
    s.advance(20000);
    expect(s.writes).toHaveLength(0);
    expect(s.recorder.snapshot().events).toHaveLength(0);
  });

  it("assigns sequence numbers and sanitizes fields", () => {
    const s = setup();
    s.recorder.record("binding.unmatched", {
      seqLen: 1,
      mode: "normal",
      key: "x",
    });
    s.recorder.record("command.completed", {
      action: "scroll-down",
      effect: "moved",
    });
    const [a, b] = s.recorder.snapshot().events;
    expect(a?.seq).toBe(1);
    expect(b?.seq).toBe(2);
    expect(a?.f).toEqual({ seqLen: 1, mode: "normal" });
  });

  it("issues unique correlation ids", () => {
    const s = setup();
    expect(s.recorder.nextCorr()).not.toBe(s.recorder.nextCorr());
  });
});
