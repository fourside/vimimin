import type { FinderName } from "../core/actions.js";
import { fuzzyScore } from "../core/fuzzy.js";
import { isObject } from "../shared/guards.js";
import {
  type FinderEntry,
  isFinderEntry,
  isTabInfo,
  sendToBackground,
  type TabInfo,
} from "../shared/messages.js";
import {
  removeFinder,
  showFinder,
  updateFinderList,
} from "../ui/finder-modal.js";

export type FinderSource<T extends FinderEntry = FinderEntry> = {
  name: FinderName;
  placeholder: string;
  load(): Promise<T[]>;
  select(item: T): void;
  remove?(item: T): void;
};

export type FinderEvents = {
  onShown(): void;
  onFetchFailed(e: unknown): void;
  onLateResponse(): void;
};

async function list<T>(
  type: "tab-list" | "bookmark-list" | "history-list",
  key: string,
  isItem: (value: unknown) => value is T,
): Promise<T[]> {
  const res = await sendToBackground({ type });
  const items = isObject(res) ? res[key] : undefined;
  return Array.isArray(items) ? items.filter(isItem) : [];
}

function navigate(item: FinderEntry): void {
  location.href = item.url;
}

const tabSource: FinderSource<TabInfo> = {
  name: "tab",
  placeholder: "Search tabs...",
  load: () => list("tab-list", "tabs", isTabInfo),
  select: (item) => sendToBackground({ type: "tab-switch", tabId: item.id }),
  remove: (item) => sendToBackground({ type: "tab-close", tabId: item.id }),
};

export const FINDER_SOURCES: Record<FinderName, FinderSource> = {
  tab: tabSource,
  bookmark: {
    name: "bookmark",
    placeholder: "Search bookmarks...",
    load: () => list("bookmark-list", "bookmarks", isFinderEntry),
    select: navigate,
  },
  history: {
    name: "history",
    placeholder: "Search history...",
    load: () => list("history-list", "history", isFinderEntry),
    select: navigate,
  },
};

export class FinderSession {
  private items: FinderEntry[] = [];
  private filtered: FinderEntry[] = [];
  private selectedIndex = 0;
  private closed = false;
  shown = false;

  constructor(
    private readonly source: FinderSource,
    private readonly onClose: () => void,
    private readonly events: FinderEvents,
  ) {}

  async start(): Promise<void> {
    let items: FinderEntry[];
    try {
      items = await this.source.load();
    } catch (e) {
      this.close();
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
      onClose: () => this.close(),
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
            .toSorted((a, b) => b.score - a.score)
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
    this.close();
  }

  private removeSelected(remove: (item: FinderEntry) => void): void {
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

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    removeFinder();
    this.onClose();
  }
}
