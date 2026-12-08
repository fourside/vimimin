type GateInput = {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  enabled: boolean;
};

type Gate = "composing" | "toggle-enabled" | "disabled" | "pass";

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
  return "pass";
}
