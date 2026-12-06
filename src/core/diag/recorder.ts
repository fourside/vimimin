import { DEFAULT_RING_LIMITS, EventRing, type RingLimits } from "./ring.js";
import { sanitizeStack } from "./sanitize.js";
import {
  DIAG_SCHEMA_VERSION,
  type DiagContext,
  type DiagEvent,
  type DiagEventType,
  type FieldValue,
  type Severity,
  sanitizeFields,
} from "./schema.js";

export type LogMeta = Record<string, FieldValue>;

/** What a log key holds in storage.local. */
export type StoredLog = {
  meta: LogMeta & { updatedAt: number; dropped: number };
  events: readonly DiagEvent[];
  pinned: readonly DiagEvent[];
};

type DiagStorage = {
  set(items: Record<string, unknown>): Promise<void>;
};

export type DiagTimer = {
  set(fn: () => void, ms: number): unknown;
  clear(id: unknown): void;
};

export type RecordOptions = { sev?: Severity; corr?: string };

/** Minimal recording interface handed to instrumented code. */
export type Diag = {
  record(
    type: DiagEventType,
    fields?: Record<string, unknown>,
    opts?: RecordOptions,
  ): void;
};

type RecorderOptions = {
  ctx: DiagContext;
  /** storage.local key this recorder exclusively owns. */
  key: string;
  meta: LogMeta;
  storage: DiagStorage;
  timer?: DiagTimer;
  now?: () => number;
  limits?: RingLimits;
  /** Flush this long after the last event... */
  debounceMs?: number;
  /** ...but no later than this after the first unflushed event. */
  maxDelayMs?: number;
  /** Events per second before new events are dropped. */
  rateLimit?: number;
};

const defaultTimer: DiagTimer = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

/**
 * Records diagnostic events for one execution context (a content-script
 * document instance or a background boot) and persists them under a key that
 * only this recorder writes, so concurrent contexts never race on the same
 * key.
 *
 * Recording never throws and never awaits; persistence failures are only
 * counted (no events about the recorder itself, to avoid recursion).
 */
export class DiagRecorder implements Diag {
  private readonly ring: EventRing;
  private readonly timer: DiagTimer;
  private readonly now: () => number;
  private seq = 0;
  private meta: LogMeta;
  private enabled = true;
  private dirty = false;
  private debounceId: unknown = null;
  private firstDirtyAt = 0;
  private dropped = 0;
  private rateWindowStart = 0;
  private rateCount = 0;
  private corrSeq = 0;
  private readonly corrPrefix: string;

  constructor(private readonly opts: RecorderOptions) {
    this.ring = new EventRing(opts.limits ?? DEFAULT_RING_LIMITS);
    this.timer = opts.timer ?? defaultTimer;
    this.now = opts.now ?? Date.now;
    this.meta = { ...opts.meta };
    this.corrPrefix = opts.key.slice(-4);
  }

  get key(): string {
    return this.opts.key;
  }

  /** New correlation id, unique within this recorder. */
  nextCorr(): string {
    this.corrSeq++;
    return `${this.corrPrefix}-${this.corrSeq}`;
  }

  record(
    type: DiagEventType,
    fields: Record<string, unknown> = {},
    opts: RecordOptions = {},
  ): void {
    if (!this.enabled) return;
    try {
      const t = this.now();
      if (t - this.rateWindowStart >= 1000) {
        this.rateWindowStart = t;
        this.rateCount = 0;
      }
      if (++this.rateCount > (this.opts.rateLimit ?? 50)) {
        this.dropped++;
        return;
      }
      const ev: DiagEvent = {
        v: DIAG_SCHEMA_VERSION,
        ctx: this.opts.ctx,
        seq: ++this.seq,
        t,
        type,
        sev: opts.sev ?? defaultSeverity(type),
        f: sanitizeFields(type, fields, sanitizeStack),
      };
      if (opts.corr !== undefined) ev.corr = opts.corr;
      this.ring.push(ev);
      this.markDirty();
    } catch {
      this.dropped++;
    }
  }

  setMeta(patch: LogMeta): void {
    this.meta = { ...this.meta, ...patch };
    this.markDirty();
  }

  /** Disabling discards everything held in memory and stops writing. */
  setEnabled(value: boolean): void {
    this.enabled = value;
    if (!value) {
      this.ring.clear();
      this.dirty = false;
      this.clearDebounce();
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  snapshot(): StoredLog {
    return {
      meta: {
        ...this.meta,
        updatedAt: this.now(),
        dropped: this.dropped + this.ring.evicted,
      },
      events: this.ring.getEvents(),
      pinned: this.ring.getPinned(),
    };
  }

  /** Write now. Resolves even if storage fails. */
  async flush(): Promise<void> {
    this.clearDebounce();
    if (!this.enabled || !this.dirty) return;
    this.dirty = false;
    try {
      // Serialize first so later mutations of folded events are not lost
      // mid-write and storage gets a plain copy.
      const data = JSON.parse(JSON.stringify(this.snapshot())) as StoredLog;
      await this.opts.storage.set({ [this.opts.key]: data });
    } catch {
      this.dropped++;
    }
  }

  private markDirty(): void {
    if (!this.enabled) return;
    const t = this.now();
    if (!this.dirty) {
      this.dirty = true;
      this.firstDirtyAt = t;
    }
    this.clearDebounce();
    const debounce = this.opts.debounceMs ?? 2000;
    const remaining = (this.opts.maxDelayMs ?? 10000) - (t - this.firstDirtyAt);
    this.debounceId = this.timer.set(
      () => {
        this.debounceId = null;
        void this.flush();
      },
      Math.max(0, Math.min(debounce, remaining)),
    );
  }

  private clearDebounce(): void {
    if (this.debounceId !== null) {
      this.timer.clear(this.debounceId);
      this.debounceId = null;
    }
  }
}

function defaultSeverity(type: DiagEventType): Severity {
  if (
    type === "command.failed" ||
    type === "content.init_failed" ||
    type === "background.error" ||
    type === "state.invariant_violated"
  ) {
    return "error";
  }
  if (
    type === "message.failed" ||
    type === "message.timeout" ||
    type === "finder.fetch_failed" ||
    type === "finder.late_response"
  ) {
    return "warn";
  }
  return "info";
}
