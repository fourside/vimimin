import { findItemScroll } from "../../core/ldrize.js";
import type { Siteinfo } from "../../core/siteinfo.js";
import { findSiteinfo } from "../../core/siteinfo.js";

const THRESHOLD = 5;
const CACHE_TTL_MS = 2000;

export type ItemScroller = (direction: "next" | "prev") => boolean;

export function createItemScroller(
  siteinfos: readonly Siteinfo[],
): ItemScroller | undefined {
  const siteinfo = findSiteinfo(window.location.href, siteinfos);
  if (!siteinfo) {
    return undefined;
  }

  const { selector } = siteinfo;
  let cachedElements: NodeListOf<Element> | undefined;
  let cacheTime = 0;

  function getElements(): NodeListOf<Element> | undefined {
    const now = performance.now();
    if (!cachedElements || now - cacheTime > CACHE_TTL_MS) {
      try {
        cachedElements = document.querySelectorAll(selector);
      } catch {
        return undefined;
      }
      cacheTime = now;
    }
    return cachedElements;
  }

  return (direction) => {
    const elements = getElements();
    if (!elements) {
      return false;
    }
    const rects = Array.from(elements, (el) => el.getBoundingClientRect());
    const delta = findItemScroll(
      rects,
      window.innerHeight,
      THRESHOLD,
      direction,
    );
    if (delta === undefined) {
      return false;
    }
    window.scrollBy(0, delta);
    return true;
  };
}
