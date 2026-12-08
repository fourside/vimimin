import type { PageActionName } from "../../core/actions.js";
import type { Siteinfo } from "../../core/siteinfo.js";
import { formatMarkdownLink } from "../../core/yank.js";
import { sendToBackground } from "../../shared/messages.js";
import { createItemScroller } from "./ldrize.js";
import { goToPage } from "./page-nav.js";

const SCROLL_AMOUNT = 60;

export type PageActions = Record<PageActionName, () => void>;

function copy(text: string): void {
  navigator.clipboard.writeText(text).catch(() => {});
}

export function createPageActions(siteinfos: readonly Siteinfo[]): PageActions {
  const scrollItem = createItemScroller(siteinfos);

  return {
    "scroll-down": () => {
      if (!scrollItem?.("next")) {
        window.scrollBy(0, SCROLL_AMOUNT);
      }
    },
    "scroll-up": () => {
      if (!scrollItem?.("prev")) {
        window.scrollBy(0, -SCROLL_AMOUNT);
      }
    },
    "scroll-left": () => window.scrollBy(-SCROLL_AMOUNT, 0),
    "scroll-right": () => window.scrollBy(SCROLL_AMOUNT, 0),
    "scroll-to-top": () => window.scrollTo(0, 0),
    "scroll-to-bottom": () => window.scrollTo(0, document.body.scrollHeight),
    "scroll-half-page-down": () => window.scrollBy(0, window.innerHeight / 2),
    "scroll-half-page-up": () => window.scrollBy(0, -window.innerHeight / 2),
    "scroll-page-down": () => window.scrollBy(0, window.innerHeight),
    "scroll-page-up": () => window.scrollBy(0, -window.innerHeight),
    "yank-url": () => copy(window.location.href),
    "yank-markdown": () =>
      copy(formatMarkdownLink(document.title, window.location.href)),
    "open-clipboard-url": () => {
      navigator.clipboard
        .readText()
        .then((text) => {
          const url = text.trim();
          if (url) {
            sendToBackground({ type: "tab-open", url });
          }
        })
        .catch(() => {});
    },
    reload: () => location.reload(),
    "go-back": () => history.back(),
    "go-forward": () => history.forward(),
    "next-page": () => goToPage("next"),
    "prev-page": () => goToPage("prev"),
  };
}
