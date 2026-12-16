import { isObject } from "../../shared/guards.js";
import { EventRing, type RingLimits } from "./ring.js";
import { sanitizeStack } from "./sanitize.js";
import {
  type DiagEvent,
  type DiagEventType,
  type FieldValue,
  sanitizeFields,
} from "./schema.js";

export type LogMeta = Record<string, FieldValue>;

export type StoredLog = {
  meta: LogMeta & { updatedAt: number; dropped: number };
  events: readonly DiagEvent[];
  pinned: readonly DiagEvent[];
};

export function isStoredLog(value: unknown): value is StoredLog {
  return (
    isObject(value) &&
    isObject(value.meta) &&
    typeof value.meta.updatedAt === "number" &&
    typeof value.meta.dropped === "number" &&
    Array.isArray(value.events) &&
    Array.isArray(value.pinned)
  );
}

export type Diag = {
  record(type: DiagEventType, fields?: Record<string, unknown>): void;
};

type RecorderOptions = {
  ctx: DiagEvent["ctx"];
  key: string;
  meta: LogMeta;
  storage: {
    set(items: Record<string, unknown>): Promise<void>;
    remove(key: string): Promise<void>;
  };
  now?: () => number;
  limits?: RingLimits;
  debounceMs?: number;
  maxDelayMs?: number;
};

export class DiagRecorder implements Diag {
  private readonly ring: EventRing;
  private readonly now: () => number;
  private seq = 0;
  private meta: LogMeta;
  private enabled = true;
  private dirtySince: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private writes: Promise<void> | null = null;

  constructor(private readonly opts: RecorderOptions) {
    this.ring = new EventRing(opts.limits);
    this.now = opts.now ?? Date.now;
    this.meta = { ...opts.meta };
  }

  get key(): string {
    return this.opts.key;
  }

  record(type: DiagEventType, fields: Record<string, unknown> = {}): void {
    if (!this.enabled) {
      return;
    }
    this.ring.push({
      ctx: this.opts.ctx,
      seq: ++this.seq,
      t: this.now(),
      type,
      f: sanitizeFields(type, fields, sanitizeStack),
    });
    this.markDirty();
  }

  setMeta(patch: LogMeta): void {
    this.meta = { ...this.meta, ...patch };
    this.markDirty();
  }

  setEnabled(value: boolean): void {
    this.enabled = value;
    if (!value) {
      this.ring.clear();
      this.dirtySince = null;
      clearTimeout(this.timer);
      const writes = this.writes;
      this.writes = null;
      void writes
        ?.then(() => this.opts.storage.remove(this.opts.key))
        .catch(() => {});
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  snapshot(): StoredLog {
    return {
      meta: { ...this.meta, updatedAt: this.now(), dropped: this.ring.evicted },
      events: this.ring.getEvents(),
      pinned: this.ring.getPinned(),
    };
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (!this.enabled || this.dirtySince === null) {
      return;
    }
    this.dirtySince = null;
    const write = this.opts.storage
      .set({ [this.opts.key]: this.snapshot() })
      .catch(() => {});
    const earlier = this.writes;
    this.writes = earlier
      ? Promise.all([earlier, write]).then(() => {})
      : write;
    await write;
  }

  private markDirty(): void {
    if (!this.enabled) {
      return;
    }
    const t = this.now();
    this.dirtySince ??= t;
    clearTimeout(this.timer);
    const remaining = (this.opts.maxDelayMs ?? 10000) - (t - this.dirtySince);
    this.timer = setTimeout(
      () => void this.flush(),
      Math.max(0, Math.min(this.opts.debounceMs ?? 2000, remaining)),
    );
  }
}
