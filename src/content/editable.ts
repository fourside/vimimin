const TEXT_INPUT_TYPES = new Set([
  "text",
  "search",
  "url",
  "tel",
  "email",
  "password",
  "number",
  "date",
  "datetime-local",
  "month",
  "week",
  "time",
]);

export function isEditable(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) {
    return false;
  }
  if (el instanceof HTMLTextAreaElement) {
    return true;
  }
  if (el instanceof HTMLInputElement) {
    return TEXT_INPUT_TYPES.has(el.type);
  }
  return el.isContentEditable;
}

function shadowRootOf(el: Element): ShadowRoot | null {
  const ext = el as Element & { openOrClosedShadowRoot?: ShadowRoot | null };
  return ext.openOrClosedShadowRoot ?? el.shadowRoot;
}

export function deepActiveElement(): Element | null {
  let el = document.activeElement;
  while (el) {
    const inner = shadowRootOf(el)?.activeElement;
    if (!inner) {
      break;
    }
    el = inner;
  }
  return el;
}
