type KeyLike = {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  getModifierState?(key: string): boolean;
};

const MODIFIER_KEYS = new Set([
  "Shift",
  "Control",
  "Alt",
  "AltGraph",
  "Meta",
  "OS",
  "Super",
  "Hyper",
  "CapsLock",
  "NumLock",
  "ScrollLock",
  "Fn",
  "FnLock",
  "Symbol",
  "SymbolLock",
]);

export function toKeyNotation(e: KeyLike): string | null {
  if (MODIFIER_KEYS.has(e.key)) {
    return null;
  }
  const altGraph = e.getModifierState?.("AltGraph") ?? false;
  if (altGraph) {
    return e.key;
  }
  if (e.altKey || e.metaKey) {
    return null;
  }
  if (e.ctrlKey && e.key.length === 1) {
    return `<C-${e.key}>`;
  }
  return e.key;
}
