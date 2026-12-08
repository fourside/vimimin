import type { ActionRegistry } from "../../core/action-registry.js";

type Direction = "next" | "prev";

const nextPatterns = /^(next|次|›|»|→|>>|>)$/i;
const prevPatterns = /^(prev|previous|前|‹|«|←|<<|<)$/i;

function findPageLink(direction: Direction): string | undefined {
  const textPattern = direction === "next" ? nextPatterns : prevPatterns;

  const link = document.querySelector<HTMLLinkElement>(
    `link[rel="${direction}"]`,
  );
  if (link?.href) {
    return link.href;
  }

  const anchor = document.querySelector<HTMLAnchorElement>(
    `a[rel="${direction}"]`,
  );
  if (anchor?.href) {
    return anchor.href;
  }

  const anchors = document.querySelectorAll<HTMLAnchorElement>("a[href]");
  for (const a of anchors) {
    const text = a.textContent?.trim() ?? "";
    if (textPattern.test(text)) {
      return a.href;
    }
  }

  return undefined;
}

export function registerPageNavActions(registry: ActionRegistry): void {
  registry.register("next-page", () => {
    const url = findPageLink("next");
    if (url) {
      location.href = url;
    }
  });
  registry.register("prev-page", () => {
    const url = findPageLink("prev");
    if (url) {
      location.href = url;
    }
  });
}
