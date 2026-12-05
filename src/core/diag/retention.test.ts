import { describe, expect, it } from "vitest";
import type { StoredLog } from "./recorder.js";
import {
  AUTO_LIMITS,
  buildExport,
  checkAutoIncident,
  fitIncident,
  type Incident,
  parseSettings,
  sanitizeLog,
  selectKeysToPrune,
  selectLogsInWindow,
} from "./retention.js";
import type { DiagEvent } from "./schema.js";

function log(updatedAt: number, events: DiagEvent[] = []): StoredLog {
  return { meta: { updatedAt, dropped: 0 }, events, pinned: [] };
}

function incident(id: string, createdAt: number, extra = 0): Incident {
  return {
    id,
    createdAt,
    trigger: "manual",
    note: "x".repeat(extra),
    window: { fromT: 0, toT: createdAt },
    env: {},
    snapshot: { content: { status: "ok" } },
    logs: { background: [], content: [] },
    gaps: { droppedEvents: 0, truncated: false, focusTabHasLogs: true },
  };
}

const DAY = 24 * 60 * 60 * 1000;

describe("selectKeysToPrune", () => {
  it("keeps the most recently updated content logs", () => {
    const dump: Record<string, unknown> = {};
    for (let i = 0; i < 45; i++) dump[`diag:c:${i}`] = log(i);
    dump.userConfig = { keymap: {} };
    const removed = selectKeysToPrune(dump, 100);
    expect(removed).toHaveLength(5);
    expect(removed).toContain("diag:c:0");
    expect(removed).not.toContain("diag:c:44");
    expect(removed).not.toContain("userConfig");
  });

  it("removes malformed log entries", () => {
    expect(selectKeysToPrune({ "diag:bg:x": "garbage" }, 0)).toEqual([
      "diag:bg:x",
    ]);
  });

  it("expires old incidents and enforces count and byte limits", () => {
    const now = 100 * DAY;
    const dump: Record<string, unknown> = {
      "diag:inc:old": incident("old", now - 31 * DAY),
    };
    for (let i = 0; i < 32; i++) {
      dump[`diag:inc:n${i}`] = incident(`n${i}`, now - i);
    }
    const removed = selectKeysToPrune(dump, now);
    expect(removed).toContain("diag:inc:old");
    expect(removed).toContain("diag:inc:n31");
    expect(removed).toContain("diag:inc:n30");
    expect(removed).not.toContain("diag:inc:n0");

    const big = {
      "diag:inc:a": incident("a", now, 3e6),
      "diag:inc:b": incident("b", now - 1, 3e6),
    };
    expect(selectKeysToPrune(big, now)).toEqual(["diag:inc:b"]);
  });
});

describe("auto incident retention", () => {
  it("keeps few auto incidents so they cannot crowd out manual ones", () => {
    const now = 100 * DAY;
    const dump: Record<string, unknown> = {
      "diag:inc:manual": incident("manual", now - 100),
    };
    for (let i = 0; i < 10; i++) {
      dump[`diag:inc:a${i}`] = {
        ...incident(`a${i}`, now - i),
        trigger: "auto",
      };
    }
    const removed = selectKeysToPrune(dump, now);
    expect(removed).toHaveLength(5);
    expect(removed).not.toContain("diag:inc:manual");
    expect(removed).toContain("diag:inc:a9");
  });
});

describe("sanitizeLog", () => {
  it("re-validates events and metadata read from storage", () => {
    const tampered = {
      meta: {
        updatedAt: 5,
        dropped: 0,
        inst: "abcd",
        url: "https://secret.example/path?q=1",
      },
      events: [
        {
          v: 1,
          ctx: "content",
          seq: 1,
          t: 1,
          type: "binding.unmatched",
          sev: "info",
          corr: "not a corr id",
          f: { seqLen: 1, mode: "normal", key: "hunter2" },
        },
        { type: "made.up", f: {} },
      ],
      pinned: "nope",
    } as unknown as StoredLog;
    const clean = sanitizeLog(tampered);
    expect(clean.meta.inst).toBe("abcd");
    expect(JSON.stringify(clean)).not.toContain("secret");
    expect(JSON.stringify(clean)).not.toContain("hunter2");
    expect(clean.events).toHaveLength(1);
    expect(clean.events[0]?.corr).toBeUndefined();
    expect(clean.pinned).toEqual([]);
  });
});

describe("selectLogsInWindow", () => {
  it("returns logs updated in the window across all tabs", () => {
    const dump = {
      "diag:c:a": log(10),
      "diag:c:b": log(50),
      "diag:c:c": log(90),
    };
    expect(selectLogsInWindow(dump, "diag:c:", 40).map((e) => e.key)).toEqual([
      "diag:c:c",
      "diag:c:b",
    ]);
  });
});

describe("checkAutoIncident", () => {
  it("allows one incident per rule and tab within the window", () => {
    let history: { rule: string; tabId: number; t: number }[] = [];
    let r = checkAutoIncident(history, "rule-a", 1, 0);
    expect(r.allowed).toBe(true);
    history = r.history;
    expect(checkAutoIncident(history, "rule-a", 1, 1000).allowed).toBe(false);
    expect(checkAutoIncident(history, "rule-a", 2, 1000).allowed).toBe(true);
    r = checkAutoIncident(history, "rule-a", 1, AUTO_LIMITS.perRuleTabMs + 1);
    expect(r.allowed).toBe(true);
  });

  it("caps the number per day", () => {
    let history: { rule: string; tabId: number; t: number }[] = [];
    for (let i = 0; i < AUTO_LIMITS.perDay; i++) {
      history = checkAutoIncident(history, "r", i, i).history;
    }
    expect(checkAutoIncident(history, "r", 999, 100).allowed).toBe(false);
    expect(checkAutoIncident(history, "r", 999, DAY + 100).allowed).toBe(true);
  });
});

describe("fitIncident", () => {
  it("truncates non-focus logs first and marks the gap", () => {
    const filler = (n: number): DiagEvent[] =>
      Array.from({ length: n }, (_, i) => ({
        v: 1,
        ctx: "content",
        seq: i,
        t: i,
        type: "mode.changed",
        sev: "info",
        f: { from: "normal", to: "insert", pad: "x".repeat(200) },
      }));
    const inc = incident("i", 0);
    inc.logs.content = [
      { key: "diag:c:focus", focusTab: true, ...log(1, filler(2000)) },
      { key: "diag:c:other", focusTab: false, ...log(1, filler(4000)) },
    ];
    const fitted = fitIncident(inc);
    expect(JSON.stringify(fitted).length).toBeLessThanOrEqual(1024 * 1024);
    expect(fitted.gaps.truncated).toBe(true);
    expect(fitted.logs.content[0]?.events).toHaveLength(2000);
  });
});

describe("parseSettings / buildExport", () => {
  it("defaults to enabled", () => {
    expect(parseSettings(undefined).enabled).toBe(true);
    expect(parseSettings({ enabled: false }).enabled).toBe(false);
  });

  it("produces a versioned export with an untrusted-data notice", () => {
    const out = buildExport(
      [incident("a", 1)],
      { version: "1", buildId: "b" },
      2,
    ) as Record<string, unknown>;
    expect(out.format).toBe("vimimin-diagnostics");
    expect(out.formatVersion).toBe(1);
    expect(String(out.notice)).toContain("untrusted");
  });
});
