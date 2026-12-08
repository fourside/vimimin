import { fuzzyScore } from "../core/fuzzy.js";
import {
  removeFinder,
  showFinder,
  updateFinderList,
} from "../ui/finder-modal.js";

type FinderItem = { title: string; url: string; id?: number; active?: boolean };

export type FinderSource = {
  name: "tab" | "bookmark" | "history";
  placeholder: string;
  load(): Promise<FinderItem[]>;
  select(item: FinderItem): void;
  remove?(item: FinderItem): void;
};

export type FinderEvents = {
  onShown(): void;
  onFetchFailed(e: unknown): void;
  onLateResponse(): void;
};

async function list(type: string, key: string): Promise<FinderItem[]> {
  const res = (await browser.runtime.sendMessage({ type })) as
    | Record<string, unknown>
    | undefined;
  const items = res?.[key];
  return Array.isArray(items) ? items : [];
}

function navigate(item: FinderItem): void {
  location.href = item.url;
}

export const FINDER_SOURCES: Record<string, FinderSource> = {
  "tab-finder": {
    name: "tab",
    placeholder: "Search tabs...",
    load: () => list("tab-list", "tabs"),
    select: (item) =>
      browser.runtime.sendMessage({ type: "tab-switch", tabId: item.id }),
    remove: (item) =>
      browser.runtime.sendMessage({ type: "tab-close", tabId: item.id }),
  },
  "bookmark-finder": {
    name: "bookmark",
    placeholder: "Search bookmarks...",
    load: () => list("bookmark-list", "bookmarks"),
    select: navigate,
  },
  "history-finder": {
    name: "history",
    placeholder: "Search history...",
    load: () => list("history-list", "history"),
    select: navigate,
  },
};

export class FinderSession {
  private items: FinderItem[] = [];
  private filtered: FinderItem[] = [];
  private selectedIndex = 0;
  private closed = false;
  shown = false;

  constructor(
    private readonly source: FinderSource,
    private readonly onClose: () => void,
    private readonly events: FinderEvents,
  ) {}

  async start(): Promise<void> {
    let items: FinderItem[];
    try {
      items = await this.source.load();
    } catch (e) {
      this.destroy();
      this.events.onFetchFailed(e);
      return;
    }
    if (this.closed) {
      this.events.onLateResponse();
      return;
    }
    this.items = items;
    this.filtered = items;
    const remove = this.source.remove;
    showFinder(this.source.placeholder, {
      onInput: (query) => this.filter(query),
      onSelect: () => this.select(),
      onMoveUp: () => this.move(-1),
      onMoveDown: () => this.move(1),
      onDelete: remove && (() => this.removeSelected(remove)),
      onClose: () => this.destroy(),
    });
    this.shown = true;
    this.render();
    this.events.onShown();
  }

  private filter(query: string): void {
    this.filtered =
      query === ""
        ? this.items
        : this.items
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
    this.selectedIndex = 0;
    this.render();
  }

  private move(delta: number): void {
    const n = this.filtered.length;
    if (n === 0) {
      return;
    }
    this.selectedIndex = (this.selectedIndex + delta + n) % n;
    this.render();
  }

  private select(): void {
    const item = this.filtered[this.selectedIndex];
    if (item) {
      this.source.select(item);
    }
    this.destroy();
  }

  private removeSelected(remove: (item: FinderItem) => void): void {
    const item = this.filtered[this.selectedIndex];
    if (!item) {
      return;
    }
    remove(item);
    this.items = this.items.filter((i) => i !== item);
    this.filtered = this.filtered.filter((i) => i !== item);
    this.selectedIndex = Math.min(
      this.selectedIndex,
      Math.max(0, this.filtered.length - 1),
    );
    this.render();
  }

  private render(): void {
    updateFinderList(this.filtered, this.selectedIndex);
  }

  destroy(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    removeFinder();
    this.onClose();
  }
}
