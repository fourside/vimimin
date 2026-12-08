import { type ActionName, isActionName } from "./actions.js";
import type { KeyBindings, Keymap } from "./keymap.js";
import type { Siteinfo } from "./siteinfo.js";

type UserConfig = {
  keymap?: { normal?: Record<string, ActionName | ""> };
  siteinfo?: Siteinfo[];
};

export function mergeKeymap(
  base: Keymap,
  overrides: UserConfig["keymap"],
): Keymap {
  if (!overrides) {
    return base;
  }

  const merged: KeyBindings = { ...base.normal };
  for (const [key, action] of Object.entries(overrides.normal ?? {})) {
    if (action === "") {
      delete merged[key];
    } else {
      merged[key] = action;
    }
  }
  return { normal: merged };
}

export function mergeSiteinfos(
  builtins: readonly Siteinfo[],
  user: Siteinfo[] | undefined,
): readonly Siteinfo[] {
  if (!user || user.length === 0) {
    return builtins;
  }

  const userPatterns = new Set(user.map((s) => s.pattern));
  const filtered = builtins.filter((s) => !userPatterns.has(s.pattern));
  return [...filtered, ...user];
}

type Fields = Record<string, unknown>;

function isObject(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseBindings(
  value: unknown,
  issues: string[],
): Record<string, ActionName | ""> {
  const bindings: Record<string, ActionName | ""> = {};
  if (!isObject(value)) {
    issues.push("keymap.normal must be an object");
    return bindings;
  }
  for (const [key, action] of Object.entries(value)) {
    if (typeof action !== "string") {
      issues.push(`keymap value for "${key}" must be a string`);
    } else if (action !== "" && !isActionName(action)) {
      issues.push(`Unknown action in keymap: ${action}`);
    } else {
      bindings[key] = action;
    }
  }
  return bindings;
}

function parseKeymap(value: unknown, issues: string[]): UserConfig["keymap"] {
  if (!isObject(value)) {
    issues.push("keymap must be an object");
    return undefined;
  }
  for (const mode of Object.keys(value)) {
    if (mode !== "normal") {
      issues.push(`Invalid mode in keymap: ${mode}`);
    }
  }
  return "normal" in value
    ? { normal: parseBindings(value.normal, issues) }
    : {};
}

function parseSiteinfo(value: unknown, issues: string[]): Siteinfo[] {
  if (!Array.isArray(value)) {
    issues.push("siteinfo must be an array");
    return [];
  }
  return value.filter((item: unknown): item is Siteinfo => {
    if (
      !isObject(item) ||
      typeof item.pattern !== "string" ||
      typeof item.selector !== "string"
    ) {
      issues.push("Each siteinfo entry must have pattern and selector strings");
      return false;
    }
    if (item.selector.trim() === "") {
      issues.push("siteinfo selector must not be empty");
      return false;
    }
    return true;
  });
}

export function parseConfig(value: unknown): {
  config: UserConfig;
  issues: string[];
} {
  const issues: string[] = [];
  const config: UserConfig = {};
  if (!isObject(value)) {
    issues.push("Config must be a JSON object");
    return { config, issues };
  }
  if ("keymap" in value) {
    config.keymap = parseKeymap(value.keymap, issues);
  }
  if ("siteinfo" in value) {
    config.siteinfo = parseSiteinfo(value.siteinfo, issues);
  }
  return { config, issues };
}
