import { fuzzyScore } from "../core/fuzzy.js";
import type { BookmarkListResponse, FinderEntry } from "../shared/messages.js";
import {
  removeFinder,
  showFinder,
  updateFinderList,
} from "../ui/finder-modal.js";
import type { FinderEvents } from "./diag.js";

export class BookmarkFinderSession {
  private allItems: FinderEntry[] = [];
  private filtered: FinderEntry[] = [];
  private selectedIndex = 0;
  private onClose: (() => void) | null = null;
  private closed = false;

  async start(onClose: () => void, events?: FinderEvents): Promise<void> {
    this.onClose = onClose;

    let response: unknown;
    try {
      response = await browser.runtime.sendMessage({ type: "bookmark-list" });
    } catch (e) {
      this.destroy();
      events?.onFetchFailed(e);
      return;
    }
    // Cancelled (e.g. Shift+Escape) while the request was pending.
    if (this.closed) {
      events?.onLateResponse();
      return;
    }
    if (
      typeof response === "object" &&
      response !== null &&
      Array.isArray((response as Record<string, unknown>).bookmarks)
    ) {
      this.allItems = (response as BookmarkListResponse).bookmarks;
    }
    this.filtered = this.allItems;

    showFinder("Search bookmarks...", {
      onInput: (query) => this.filter(query),
      onSelect: () => this.select(),
      onMoveUp: () => this.moveUp(),
      onMoveDown: () => this.moveDown(),
      onClose: () => this.destroy(),
    });

    this.updateList();
    events?.onShown();
  }

  private filter(query: string): void {
    if (query === "") {
      this.filtered = this.allItems;
    } else {
      this.filtered = this.allItems
        .map((item) => ({
          item,
          score: Math.max(
            fuzzyScore(query, item.title),
            fuzzyScore(query, item.url),
          ),
        }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((entry) => entry.item);
    }
    this.selectedIndex = 0;
    this.updateList();
  }

  private moveUp(): void {
    if (this.filtered.length === 0) return;
    this.selectedIndex =
      (this.selectedIndex - 1 + this.filtered.length) % this.filtered.length;
    this.updateList();
  }

  private moveDown(): void {
    if (this.filtered.length === 0) return;
    this.selectedIndex = (this.selectedIndex + 1) % this.filtered.length;
    this.updateList();
  }

  private select(): void {
    const item = this.filtered[this.selectedIndex];
    if (item) {
      location.href = item.url;
    }
    this.destroy();
  }

  private updateList(): void {
    updateFinderList(this.filtered, this.selectedIndex);
  }

  destroy(): void {
    if (this.closed) return;
    this.closed = true;
    removeFinder();
    this.onClose?.();
  }
}
