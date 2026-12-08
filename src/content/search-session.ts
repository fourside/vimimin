import {
  removeSearchBar,
  showSearchBar,
  updateSearchCount,
} from "../ui/search-bar.js";
import { SearchHighlighter } from "./actions/search-dom.js";

export class SearchSession {
  private highlighter = new SearchHighlighter();
  private currentIndex = 0;
  private query = "";
  private onClose: (() => void) | null = null;

  start(onClose: () => void): void {
    this.onClose = onClose;
    showSearchBar({
      onInput: (query) => this.search(query),
      onNext: () => this.next(),
      onPrev: () => this.prev(),
      onClose: () => this.close(),
    });
  }

  private search(query: string): void {
    this.query = query;
    const total = this.highlighter.highlight(query);
    this.currentIndex = 0;
    if (total > 0) {
      this.highlighter.setCurrent(0);
    }
    updateSearchCount(total > 0 ? 1 : 0, total);
  }

  next(): void {
    this.step(1);
  }

  prev(): void {
    this.step(-1);
  }

  private step(delta: 1 | -1): void {
    let count = this.highlighter.count;
    if (count === 0) {
      count = this.highlighter.highlight(this.query);
      if (count === 0) {
        return;
      }
      this.currentIndex = delta === 1 ? 0 : count - 1;
    } else {
      this.currentIndex = (this.currentIndex + delta + count) % count;
    }
    this.highlighter.setCurrent(this.currentIndex);
    updateSearchCount(this.currentIndex + 1, count);
  }

  get highlighted(): boolean {
    return this.highlighter.count > 0;
  }

  clearHighlights(): void {
    this.highlighter.clear();
  }

  close(): void {
    this.highlighter.clear();
    removeSearchBar();
    this.onClose?.();
    this.onClose = null;
  }
}
