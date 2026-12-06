import {
  COALESCE_IDENTITY,
  type DiagEvent,
  PIN_TYPES,
  STREAK_THRESHOLD,
  STREAK_TYPES,
} from "./schema.js";

export type RingLimits = {
  maxEvents: number;
  maxBytes: number;
  /** Pinned area keeps the first half and the latest half of this many. */
  maxPinned: number;
};

export const DEFAULT_RING_LIMITS: RingLimits = {
  maxEvents: 300,
  maxBytes: 64 * 1024,
  maxPinned: 20,
};

function sizeOf(ev: DiagEvent): number {
  return JSON.stringify(ev).length;
}

function sameIdentity(a: DiagEvent, b: DiagEvent): boolean {
  if (a.type !== b.type) return false;
  const identity = COALESCE_IDENTITY[a.type];
  if (!identity) return false;
  return identity.every((k) => a.f[k] === b.f[k]);
}

/**
 * Bounded event log with folding of consecutive identical events and a pinned
 * area that is never overwritten by ordinary events.
 */
export class EventRing {
  private events: DiagEvent[] = [];
  private sizes: number[] = [];
  private bytes = 0;
  private pinned: DiagEvent[] = [];
  /** Events evicted to respect the limits. */
  evicted = 0;

  constructor(private readonly limits: RingLimits = DEFAULT_RING_LIMITS) {}

  push(ev: DiagEvent): void {
    const last = this.events[this.events.length - 1];
    if (last && sameIdentity(last, ev)) {
      last.count = (last.count ?? 1) + 1;
      last.lastT = ev.t;
      if (ev.corr !== undefined) last.corr = ev.corr;
      if (STREAK_TYPES.has(ev.type) && last.count === STREAK_THRESHOLD) {
        this.pin({ ...last, f: { ...last.f } });
      }
      // A folded PIN_TYPES event is already pinned by reference, so its
      // count updates there too; do not pin it again.
      const lastIndex = this.events.length - 1;
      const newSize = sizeOf(last);
      this.bytes += newSize - (this.sizes[lastIndex] ?? 0);
      this.sizes[lastIndex] = newSize;
      return;
    }

    const size = sizeOf(ev);
    this.events.push(ev);
    this.sizes.push(size);
    this.bytes += size;
    if (PIN_TYPES.has(ev.type)) this.pin(ev);

    while (
      this.events.length > this.limits.maxEvents ||
      (this.bytes > this.limits.maxBytes && this.events.length > 1)
    ) {
      this.events.shift();
      this.bytes -= this.sizes.shift() ?? 0;
      this.evicted++;
    }
  }

  private pin(ev: DiagEvent): void {
    this.pinned.push(ev);
    const max = this.limits.maxPinned;
    if (this.pinned.length > max) {
      const head = Math.ceil(max / 2);
      // Keep the first `head` (how it started) and the latest ones.
      this.pinned.splice(head, this.pinned.length - max);
    }
  }

  getEvents(): readonly DiagEvent[] {
    return this.events;
  }

  getPinned(): readonly DiagEvent[] {
    return this.pinned;
  }

  get byteSize(): number {
    return this.bytes;
  }

  clear(): void {
    this.events = [];
    this.sizes = [];
    this.bytes = 0;
    this.pinned = [];
  }
}
