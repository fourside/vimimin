import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiagRecorder, isStoredLog, type StoredLog } from "./recorder.js";

function setup(fail = false) {
  const writes: StoredLog[] = [];
  const stored = new Map<string, StoredLog>();
  let landWrite: Promise<void> = Promise.resolve();
  const recorder = new DiagRecorder({
    ctx: "content",
    key: "diag:c:abcd",
    meta: { inst: "abcd" },
    storage: {
      async set(items) {
        if (fail) {
          throw new Error("QuotaExceededError");
        }
        const log = items["diag:c:abcd"];
        if (!isStoredLog(log)) {
          throw new Error("recorder wrote a malformed log");
        }
        await landWrite;
        writes.push(log);
        stored.set("diag:c:abcd", log);
      },
      async remove(key) {
        stored.delete(key);
      },
    },
  });
  const holdWrites = () => {
    let release: (() => void) | undefined;
    landWrite = new Promise((resolve) => {
      release = resolve;
    });
    return () => release?.();
  };
  return { recorder, writes, stored, holdWrites };
}

describe("DiagRecorder", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces writes", async () => {
    const { recorder, writes } = setup();
    recorder.record("mode.changed", { from: "normal", to: "insert" });
    await vi.advanceTimersByTimeAsync(1000);
    recorder.record("mode.changed", { from: "insert", to: "normal" });
    await vi.advanceTimersByTimeAsync(1500);
    expect(writes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(500);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.events).toHaveLength(2);
  });

  it("writes within 10s even while events keep coming", async () => {
    const { recorder, writes } = setup();
    for (let i = 0; i < 9; i++) {
      recorder.record("binding.unmatched", { seqLen: i });
      await vi.advanceTimersByTimeAsync(1000);
    }
    recorder.record("binding.unmatched", { seqLen: 9 });
    expect(writes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.events).toHaveLength(10);
  });

  it("assigns increasing sequence numbers and sanitizes fields", () => {
    const { recorder } = setup();
    recorder.record("input.ignored", { reason: "insert", key: "Q" });
    recorder.record("binding.unmatched", { seqLen: 1 });
    const { events } = recorder.snapshot();
    expect(events.map((e) => e.seq)).toEqual([1, 2]);
    expect(events[0]?.f).toEqual({ reason: "insert" });
  });

  it("never throws when storage fails", async () => {
    const { recorder } = setup(true);
    recorder.record("binding.unmatched", { seqLen: 1 });
    await expect(recorder.flush()).resolves.toBeUndefined();
  });

  it("disabling discards events and stops recording", async () => {
    const { recorder, writes } = setup();
    recorder.record("binding.unmatched", { seqLen: 1 });
    recorder.setEnabled(false);
    recorder.record("binding.unmatched", { seqLen: 2 });
    await vi.advanceTimersByTimeAsync(20000);
    expect(writes).toHaveLength(0);
    expect(recorder.snapshot().events).toHaveLength(0);
  });

  it("disabling removes the stored log", async () => {
    const { recorder, stored } = setup();
    recorder.record("binding.unmatched", { seqLen: 1 });
    await recorder.flush();
    expect(stored.has("diag:c:abcd")).toBe(true);

    recorder.setEnabled(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(stored.has("diag:c:abcd")).toBe(false);
  });

  it("disabling during a write removes the log after the write lands", async () => {
    const { recorder, stored, holdWrites } = setup();
    const release = holdWrites();
    recorder.record("binding.unmatched", { seqLen: 1 });
    const flushed = recorder.flush();

    recorder.setEnabled(false);
    release();
    await flushed;
    await vi.advanceTimersByTimeAsync(0);
    expect(stored.has("diag:c:abcd")).toBe(false);
  });

  it("stores meta with update time and dropped count", async () => {
    const { recorder } = setup();
    recorder.setMeta({ tabId: 7 });
    expect(recorder.snapshot().meta).toMatchObject({
      inst: "abcd",
      tabId: 7,
      dropped: 0,
    });
  });
});
