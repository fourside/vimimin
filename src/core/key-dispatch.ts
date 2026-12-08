import type { Mode } from "../shared/types.js";

type GateInput = {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  enabled: boolean;
};

export type Gate = "composing" | "toggle-enabled" | "disabled" | null;

export function gateKey(input: GateInput): Gate {
  if (input.isComposing) {
    return "composing";
  }
  if (input.key === "Escape" && input.shiftKey) {
    return "toggle-enabled";
  }
  if (!input.enabled) {
    return "disabled";
  }
  return null;
}

type DecideInput = {
  key: string;
  mode: Mode;
  searchHighlighted: boolean;
};

export type KeyDecision =
  | "leave-insert"
  | "ignore-insert"
  | "cancel-hint"
  | "feed-hint"
  | "cancel-search"
  | "pass-to-search"
  | "clear-highlights"
  | "feed-keymap";

export function decideKey({
  key,
  mode,
  searchHighlighted,
}: DecideInput): KeyDecision {
  const escape = key === "Escape";
  switch (mode) {
    case "insert":
      return escape ? "leave-insert" : "ignore-insert";
    case "hint":
      return escape ? "cancel-hint" : "feed-hint";
    case "search":
      return escape ? "cancel-search" : "pass-to-search";
    case "normal":
      return escape && searchHighlighted ? "clear-highlights" : "feed-keymap";
  }
}
