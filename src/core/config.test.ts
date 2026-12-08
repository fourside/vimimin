import { describe, expect, it } from "vitest";
import { mergeKeymap, mergeSiteinfos, parseConfig } from "./config.js";
import type { Keymap } from "./keymap.js";
import type { Siteinfo } from "./siteinfo.js";

const baseKeymap: Keymap = {
  normal: { j: "scroll-down", k: "scroll-up", "g t": "tab-next" },
};

describe("mergeKeymap", () => {
  it("returns base when overrides is undefined", () => {
    expect(mergeKeymap(baseKeymap, undefined)).toEqual(baseKeymap);
  });

  it("overrides existing binding", () => {
    const result = mergeKeymap(baseKeymap, { normal: { j: "reload" } });
    expect(result.normal.j).toBe("reload");
    expect(result.normal.k).toBe("scroll-up");
  });

  it("adds new binding", () => {
    const result = mergeKeymap(baseKeymap, { normal: { x: "go-back" } });
    expect(result.normal.x).toBe("go-back");
    expect(result.normal.j).toBe("scroll-down");
  });

  it("removes binding with empty string", () => {
    const result = mergeKeymap(baseKeymap, { normal: { "g t": "" } });
    expect(result.normal["g t"]).toBeUndefined();
    expect("g t" in result.normal).toBe(false);
  });

  it("does not mutate base keymap", () => {
    mergeKeymap(baseKeymap, { normal: { j: "reload" } });
    expect(baseKeymap.normal.j).toBe("scroll-down");
  });
});

describe("mergeSiteinfos", () => {
  const builtins: readonly Siteinfo[] = [
    { pattern: "x.com", selector: "article" },
    { pattern: "twitter.com", selector: "article" },
  ];

  it("returns builtins when user is undefined", () => {
    expect(mergeSiteinfos(builtins, undefined)).toEqual(builtins);
  });

  it("returns builtins when user is empty", () => {
    expect(mergeSiteinfos(builtins, [])).toEqual(builtins);
  });

  it("adds user siteinfo", () => {
    const user: Siteinfo[] = [{ pattern: "example.com", selector: ".item" }];
    const result = mergeSiteinfos(builtins, user);
    expect(result).toHaveLength(3);
    expect(result).toContainEqual({
      pattern: "example.com",
      selector: ".item",
    });
  });

  it("user overrides builtin with same pattern", () => {
    const user: Siteinfo[] = [{ pattern: "x.com", selector: ".custom" }];
    const result = mergeSiteinfos(builtins, user);
    expect(result).toHaveLength(2);
    expect(result.find((s) => s.pattern === "x.com")?.selector).toBe(".custom");
  });
});

describe("parseConfig", () => {
  it("accepts a valid config without issues", () => {
    const value = {
      keymap: { normal: { j: "scroll-down", k: "" } },
      siteinfo: [{ pattern: "x.com", selector: "article" }],
    };
    expect(parseConfig(value)).toEqual({ config: value, issues: [] });
  });

  it("reports a non-object config", () => {
    for (const value of ["string", null, []]) {
      expect(parseConfig(value)).toEqual({
        config: {},
        issues: ["Config must be a JSON object"],
      });
    }
  });

  it("drops invalid keymap entries and keeps valid ones", () => {
    const { config, issues } = parseConfig({
      keymap: {
        normal: { j: "scroll-to-bottom", x: "scrol-down", y: 123 },
        insert: {},
      },
    });
    expect(config.keymap).toEqual({ normal: { j: "scroll-to-bottom" } });
    expect(issues).toEqual([
      "Invalid mode in keymap: insert",
      "Unknown action in keymap: scrol-down",
      'keymap value for "y" must be a string',
    ]);
  });

  it("reports a keymap that is not an object", () => {
    expect(parseConfig({ keymap: [] })).toEqual({
      config: { keymap: undefined },
      issues: ["keymap must be an object"],
    });
  });

  it("drops invalid siteinfo entries and keeps valid ones", () => {
    const { config, issues } = parseConfig({
      siteinfo: [
        { pattern: "x.com", selector: "article" },
        { pattern: "y.com" },
        { pattern: "z.com", selector: " " },
      ],
    });
    expect(config.siteinfo).toEqual([
      { pattern: "x.com", selector: "article" },
    ]);
    expect(issues).toEqual([
      "Each siteinfo entry must have pattern and selector strings",
      "siteinfo selector must not be empty",
    ]);
  });

  it("reports siteinfo that is not an array", () => {
    expect(parseConfig({ siteinfo: "bad" }).issues).toEqual([
      "siteinfo must be an array",
    ]);
  });
});
