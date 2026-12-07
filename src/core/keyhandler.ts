import type { Mode } from "../shared/types.js";
import type { Keymap } from "./keymap.js";

export type Timer = {
  set(fn: () => void, ms: number): number;
  clear(id: number): void;
};

const defaultTimer: Timer = {
  set: (fn, ms) => setTimeout(fn, ms) as unknown as number,
  clear: (id) => clearTimeout(id),
};

export class KeyHandler {
  private buffer: string[] = [];
  private timerId: number | null = null;

  constructor(
    private readonly keymap: Keymap,
    private readonly onTimeout: (action: string) => void,
    private readonly timer: Timer = defaultTimer,
    private readonly sequenceTimeout = 300,
  ) {}

  feed(key: string, mode: Mode): string | null {
    this.clearTimer();
    this.buffer.push(key);
    const seq = this.buffer.join(" ");
    const bindings = this.keymap[mode];

    if (Object.keys(bindings).some((k) => k.startsWith(`${seq} `))) {
      this.startTimer(mode);
      return null;
    }
    this.buffer = [];
    return bindings[seq] ?? null;
  }

  get pendingLength(): number {
    return this.buffer.length;
  }

  reset(): void {
    this.clearTimer();
    this.buffer = [];
  }

  private startTimer(mode: Mode): void {
    this.timerId = this.timer.set(() => {
      const action = this.keymap[mode][this.buffer.join(" ")];
      this.buffer = [];
      if (action) this.onTimeout(action);
    }, this.sequenceTimeout);
  }

  private clearTimer(): void {
    if (this.timerId !== null) {
      this.timer.clear(this.timerId);
      this.timerId = null;
    }
  }
}
