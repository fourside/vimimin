import {
  type DiagEvent,
  isStreak,
  STREAK_THRESHOLD,
  shouldPin,
} from "./schema.js";

export type RingLimits = { maxEvents: number; maxPinned: number };

const DEFAULT_LIMITS: RingLimits = { maxEvents: 300, maxPinned: 20 };

function sameEvent(a: DiagEvent, b: DiagEvent): boolean {
  return a.type === b.type && JSON.stringify(a.f) === JSON.stringify(b.f);
}

export class EventRing {
  private events: DiagEvent[] = [];
  private pinned: DiagEvent[] = [];
  evicted = 0;

  constructor(private readonly limits: RingLimits = DEFAULT_LIMITS) {}

  push(ev: DiagEvent): void {
    const last = this.events.at(-1);
    if (last && sameEvent(last, ev)) {
      last.count = (last.count ?? 1) + 1;
      last.lastT = ev.t;
      if (last.count === STREAK_THRESHOLD && isStreak(last)) {
        this.pin(last);
      }
      return;
    }
    this.events.push(ev);
    if (shouldPin(ev)) {
      this.pin(ev);
    }
    if (this.events.length > this.limits.maxEvents) {
      this.events.shift();
      this.evicted++;
    }
  }

  private pin(ev: DiagEvent): void {
    this.pinned.push(ev);
    const max = this.limits.maxPinned;
    if (this.pinned.length > max) {
      this.pinned.splice(max / 2, 1);
    }
  }

  getEvents(): readonly DiagEvent[] {
    return this.events;
  }

  getPinned(): readonly DiagEvent[] {
    return this.pinned;
  }

  clear(): void {
    this.events = [];
    this.pinned = [];
  }
}
