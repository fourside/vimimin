import type { Mode } from "../shared/types.js";
import type { Keymap } from "./keymap.js";

export class KeyHandler {
  private buffer: string[] = [];
  private timerId: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly keymap: Keymap,
    private readonly onTimeout: (action: string) => void,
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
    this.timerId = setTimeout(() => {
      const action = this.keymap[mode][this.buffer.join(" ")];
      this.buffer = [];
      if (action) {
        this.onTimeout(action);
      }
    }, this.sequenceTimeout);
  }

  private clearTimer(): void {
    clearTimeout(this.timerId);
  }
}
