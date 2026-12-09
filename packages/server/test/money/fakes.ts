// Shared fakes of the reference-rate fetch (T14RS03; T14RS05 imports them and does not change
// them): an in-memory platform with the rate store and the job cursors, a rate adapter from a
// list of days, a settable clock, a budget and a spy on the log lines. Every call to the fakes is
// counted and recorded, so a test can say what was asked and how often.
import type { FxRateItem, FxRateRow, PlatformApi } from '@erp/db';
import { PlatformApiError } from '@erp/db';
import { vi } from 'vitest';
import type { FxAdapter, FxDay } from '../../src/adapters/fx.ts';
import type { Budget } from '../../src/cron.ts';

/** One recorded call: the method and its arguments. */
export interface FakeCall {
  method: string;
  args: unknown[];
}

/** A decimal text without trailing zeros of its fraction, as `fx_rates_on` answers it. */
export const trimRate = (rate: string): string =>
  rate.includes('.') ? rate.replace(/0+$/, '').replace(/\.$/, '') : rate;

export interface FakePlatform {
  /** The fake as a `PlatformApi`; a method other than the four below throws. */
  api: PlatformApi;
  /** Every call, in order. */
  calls: FakeCall[];
  /** How many times `method` was called. */
  count(method: string): number;
  /** The calls of `method`. */
  callsOf(method: string): FakeCall[];
  /** The stored rates: day → currency → rate (as put). */
  rates: Map<string, Map<string, string>>;
  /** The job cursors. */
  cursors: Map<string, string>;
  /** The days whose put is refused with `INVALID_BATCH`. */
  refuseDays: Set<string>;
  /** When set, every call of that method throws it. */
  failOn: Map<string, Error>;
  /** Stores rates directly (no call recorded). */
  seed(day: string, rates: { currency: string; rate: string }[]): void;
  /** The stored rows, sorted by day and currency (for before/after comparisons). */
  rows(): FxRateItem[];
}

/** An in-memory platform: an empty one is an empty rate store with no cursor. */
export function fakePlatform(): FakePlatform {
  const calls: FakeCall[] = [];
  const rates = new Map<string, Map<string, string>>();
  const cursors = new Map<string, string>();
  const refuseDays = new Set<string>();
  const failOn = new Map<string, Error>();
  const record = (method: string, args: unknown[]) => {
    calls.push({ method, args: structuredClone(args) });
    const fail = failOn.get(method);
    if (fail) throw fail;
  };
  const impl = {
    async job_cursor_get(name: string): Promise<string | null> {
      record('job_cursor_get', [name]);
      return cursors.get(name) ?? null;
    },
    async job_cursor_set(name: string, cursor: string): Promise<void> {
      record('job_cursor_set', [name, cursor]);
      cursors.set(name, cursor);
    },
    async fx_rates_on(provider: 'ecb', day: string): Promise<FxRateRow[]> {
      record('fx_rates_on', [provider, day]);
      const latest = [...rates.keys()]
        .filter((d) => d <= day)
        .sort()
        .at(-1);
      if (latest === undefined) return [];
      return [...(rates.get(latest) ?? new Map<string, string>()).entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([currency, rate]) => ({ day: latest, base: 'EUR', currency, rate: trimRate(rate) }));
    },
    async fx_rates_put(provider: 'ecb', batch: FxRateItem[]): Promise<number> {
      record('fx_rates_put', [provider, batch]);
      if (batch.some((item) => refuseDays.has(item.day))) {
        throw new PlatformApiError('INVALID_BATCH');
      }
      let inserted = 0;
      for (const { day, currency, rate } of batch) {
        let stored = rates.get(day);
        if (!stored) {
          stored = new Map();
          rates.set(day, stored);
        }
        // `on conflict do nothing`: a stored day and currency is never changed.
        if (stored.has(currency)) continue;
        stored.set(currency, rate);
        inserted++;
      }
      return inserted;
    },
  };
  const api = new Proxy(impl, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && !(prop in target)) {
        return () => {
          throw new Error(`fakePlatform: ${prop} is not faked`);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  }) as unknown as PlatformApi;
  return {
    api,
    calls,
    count: (method) => calls.filter((c) => c.method === method).length,
    callsOf: (method) => calls.filter((c) => c.method === method),
    rates,
    cursors,
    refuseDays,
    failOn,
    seed(day, list) {
      const stored = rates.get(day) ?? new Map<string, string>();
      for (const { currency, rate } of list) stored.set(currency, rate);
      rates.set(day, stored);
    },
    rows() {
      const out: FxRateItem[] = [];
      for (const day of [...rates.keys()].sort()) {
        for (const [currency, rate] of [...(rates.get(day) ?? new Map()).entries()].sort()) {
          out.push({ day, currency, rate });
        }
      }
      return out;
    },
  };
}

export interface FakeAdapter {
  adapter: FxAdapter;
  /** How many times each method was called. */
  calls: { latest: number; recent: number; history: number };
  /** When set, every method throws it (a failing download). */
  fail: Error | null;
}

/**
 * An adapter answering from `days` (any order): `latest()` the newest day, `recent()` and
 * `history()` every day, newest first, as the real adapter does.
 */
export function fakeAdapter(days: FxDay[]): FakeAdapter {
  const calls = { latest: 0, recent: 0, history: 0 };
  const sorted = () =>
    structuredClone(days).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  const fake: FakeAdapter = {
    calls,
    fail: null,
    adapter: {
      provider: 'ecb',
      async latest() {
        calls.latest++;
        if (fake.fail) throw fake.fail;
        return sorted().slice(0, 1);
      },
      async recent() {
        calls.recent++;
        if (fake.fail) throw fake.fail;
        return sorted();
      },
      async history() {
        calls.history++;
        if (fake.fail) throw fake.fail;
        return sorted();
      },
    },
  };
  return fake;
}

export interface FakeClock {
  now: () => Date;
  set(at: Date | string): void;
  advance(ms: number): void;
}

/** A clock that stands still until it is set or moved. */
export function fakeClock(start: Date | string): FakeClock {
  let t = new Date(start).getTime();
  return {
    now: () => new Date(t),
    set(at) {
      t = new Date(at).getTime();
    },
    advance(ms) {
      t += ms;
    },
  };
}

/** A budget with `ms` left that never runs out. */
export function fakeBudget(ms: number): Budget {
  return { remainingMs: () => ms, expired: () => ms <= 0 };
}

export interface LogLine {
  level: 'info' | 'error';
  /** The first argument: the event name. */
  event: string;
  /** Every argument. */
  args: unknown[];
}

export interface LogSpy {
  lines: LogLine[];
  /** The lines of `event`. */
  of(event: string): LogLine[];
  /** Every line as text, for searching. */
  text(): string;
  restore(): void;
}

/** Captures `console.info` and `console.error` (silenced) until `restore()`. */
export function spyLogs(): LogSpy {
  const lines: LogLine[] = [];
  const info = vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => {
    lines.push({ level: 'info', event: String(args[0]), args });
  });
  const error = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    lines.push({ level: 'error', event: String(args[0]), args });
  });
  return {
    lines,
    of: (event) => lines.filter((l) => l.event === event),
    text: () => JSON.stringify(lines.map((l) => l.args)),
    restore() {
      info.mockRestore();
      error.mockRestore();
    },
  };
}

/** `day` moved by `days` (UTC dates, `YYYY-MM-DD`). */
export const shiftDay = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** A feed day of `n` currencies (`QZA`, `QZB`, ...) at `rate`. */
export function feedDay(day: string, rate = '1.5', n = 30): FxDay {
  const rates = Array.from({ length: n }, (_, i) => ({
    currency: `Q${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`,
    rate,
  }));
  return { day, rates };
}
