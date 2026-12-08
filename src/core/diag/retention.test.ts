import { describe, expect, it } from "vitest";
import {
  buildExport,
  listIncidents,
  listLogs,
  parseSettings,
  selectKeysToPrune,
} from "./retention.js";

const log = (updatedAt: number) => ({
  meta: { updatedAt, dropped: 0 },
  events: [],
  pinned: [],
});

describe("parseSettings", () => {
  it("is enabled unless explicitly disabled", () => {
    expect(parseSettings(undefined).enabled).toBe(true);
    expect(parseSettings({ enabled: true }).enabled).toBe(true);
    expect(parseSettings({ enabled: false }).enabled).toBe(false);
  });
});

describe("listLogs / listIncidents", () => {
  it("returns entries of the prefix, newest first", () => {
    const dump = {
      "diag:c:a": log(1),
      "diag:c:b": log(3),
      "diag:bg:c": log(2),
      "diag:inc:x": { id: "x", createdAt: 5 },
      "diag:inc:y": { id: "y", createdAt: 9 },
      userConfig: {},
    };
    expect(listLogs(dump, "diag:c:").map((e) => e.key)).toEqual([
      "diag:c:b",
      "diag:c:a",
    ]);
    expect(listIncidents(dump).map((i) => i.id)).toEqual(["y", "x"]);
  });
});

describe("selectKeysToPrune", () => {
  it("keeps the newest logs and incidents of each kind", () => {
    const dump: Record<string, unknown> = { userConfig: {} };
    for (let i = 0; i < 45; i++) {
      dump[`diag:c:${i}`] = log(i);
    }
    for (let i = 0; i < 25; i++) {
      dump[`diag:bg:${i}`] = log(i);
    }
    for (let i = 0; i < 12; i++) {
      dump[`diag:inc:${i}`] = { createdAt: i };
    }
    const removed = selectKeysToPrune(dump);
    expect(removed.filter((k) => k.startsWith("diag:c:"))).toHaveLength(5);
    expect(removed.filter((k) => k.startsWith("diag:bg:"))).toHaveLength(5);
    expect(removed.filter((k) => k.startsWith("diag:inc:")).sort()).toEqual([
      "diag:inc:0",
      "diag:inc:1",
    ]);
    expect(removed).toContain("diag:c:0");
    expect(removed).not.toContain("userConfig");
  });
});

describe("buildExport", () => {
  it("wraps incidents with format, version and a notice", () => {
    const out = buildExport([], { version: "1.0.0", buildId: "abc" }, 42) as {
      format: string;
      notice: string;
    };
    expect(out).toMatchObject({
      format: "vimimin-diagnostics",
      exportedAt: 42,
      extension: { version: "1.0.0", buildId: "abc" },
    });
    expect(out.notice).toMatch(/untrusted/);
  });
});
