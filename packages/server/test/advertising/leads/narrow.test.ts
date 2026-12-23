import { describe, expect, it } from 'vitest';
import {
  addSkipped,
  cutAtSkipped,
  MAX_SKIPPED,
  type NarrowStep,
  narrow,
  retrySkipped,
  type Skipped,
  startNarrow,
} from '../../../src/advertising/leads/narrow.ts';
import { readFrom } from '../../../src/advertising/leads/read-rules.ts';
import { LEAD_RULES } from '../../../src/advertising/leads/rules.ts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const T0 = Date.parse('2026-01-01T00:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

interface Lead {
  at: number;
  bad: boolean;
}
type Kind = 'submission' | 'day' | 'instant';
/** How a simulated platform counts: what `from` includes, and whether `to` does. */
interface Sim {
  kind: Kind;
  endCounts: boolean;
  /** The account's zone for days, as minutes ahead of UTC. */
  zone: number;
}
const SIMS: Sim[] = [
  { kind: 'submission', endCounts: true, zone: 0 },
  { kind: 'submission', endCounts: false, zone: 0 },
  { kind: 'instant', endCounts: true, zone: 0 },
  { kind: 'day', endCounts: true, zone: 0 },
  { kind: 'day', endCounts: true, zone: 14 * 60 },
  { kind: 'day', endCounts: true, zone: -12 * 60 },
  // Midnight that is no whole hour in UTC.
  { kind: 'day', endCounts: true, zone: 5 * 60 + 45 },
  { kind: 'day', endCounts: true, zone: -3 * 60 - 30 },
];

/** What the platform would answer to one request. */
function listed(sim: Sim, leads: Lead[], from: number, to: number | null): Lead[] {
  const day = (ms: number) => Math.floor((ms + sim.zone * MINUTE) / DAY);
  return leads.filter((lead) => {
    if (sim.kind === 'day') return day(lead.at) >= day(from);
    const at = sim.kind === 'instant' ? Math.floor(lead.at / 1000) * 1000 : lead.at;
    if (at < from) return false;
    return to === null || (sim.endCounts ? at <= to : at < to);
  });
}

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Run {
  read: Set<Lead>;
  skipped: Skipped[];
  /** Every request, in order. */
  asked: string[];
  /** The requests of each narrowing that ended in a skipped place. */
  perPlace: number[];
  places: { from: number; to: number }[];
}

/** A whole read over the simulated list, with narrowing wherever a request fails. */
function readAll(sim: Sim, leads: Lead[], from: number, end: number, roundTrip: boolean): Run {
  const run: Run = { read: new Set(), skipped: [], asked: [], perPlace: [], places: [] };
  let at = from;
  let now = end;
  const request = (a: number, b: number | null): 'ok' | 'failed' => {
    run.asked.push(`${a}-${b}`);
    const got = listed(sim, leads, a, b);
    if (got.some((lead) => lead.bad)) return 'failed';
    for (const lead of got) run.read.add(lead);
    return 'ok';
  };
  for (let turn = 0; turn < 50; turn++) {
    const to = sim.kind === 'submission' ? now : null;
    if (request(at, to) === 'ok') return run;
    const before = run.asked.length;
    let step: NarrowStep = startNarrow({ fromIs: sim.kind, from: iso(at), to: iso(now) });
    while (step.kind === 'ask') {
      if (run.asked.length - before > 60) throw new Error('narrowing does not end');
      const outcome = request(Date.parse(step.from), step.to === null ? null : Date.parse(step.to));
      const state = roundTrip ? JSON.parse(JSON.stringify(step.state)) : step.state;
      expect(JSON.stringify(step.state).length).toBeLessThanOrEqual(4096);
      step = narrow(state, outcome);
    }
    // Nothing works up to now: the read waits, here a day.
    if (step.kind === 'wait') {
      now += DAY;
      continue;
    }
    if (step.skipped) {
      const place = { from: Date.parse(step.skipped.from), to: Date.parse(step.skipped.to) };
      run.places.push(place);
      run.perPlace.push(run.asked.length - before);
      run.skipped = addSkipped(run.skipped, step.skipped).skipped;
    }
    if (step.done) return run;
    at = Date.parse(step.goOnAt);
  }
  throw new Error('the read does not end');
}

function inPlace(sim: Sim, lead: Lead, place: { from: number; to: number }): boolean {
  if (sim.kind === 'submission') return lead.at >= place.from && lead.at <= place.to;
  if (sim.kind === 'instant') return lead.at >= place.from && lead.at < place.to;
  const day = (ms: number) => Math.floor((ms + sim.zone * MINUTE) / DAY);
  return lead.at >= place.from && day(lead.at) < day(place.to) + (lead.bad ? 1 : 0);
}

describe('narrow (Q41.1624)', () => {
  it.each(SIMS)(
    'reads every readable lead, 500 lists: $kind, end counts $endCounts, zone $zone',
    (sim) => {
      for (let seed = 0; seed < 500; seed++) {
        const next = random(seed);
        const span = [DAY / 24, 3 * DAY, 90 * DAY][seed % 3] as number;
        const leads: Lead[] = [];
        const count = 1 + Math.floor(next() * 60);
        // Whole seconds for half of the lists, so that leads fall on the borders.
        const grain = seed % 2 === 0 ? 1000 : 1;
        for (let i = 0; i < count; i++) {
          leads.push({ at: T0 + Math.floor((next() * span) / grain) * grain, bad: false });
        }
        // Clusters: leads a few seconds apart, and at the very beginning and end of the range.
        const near = (leads[0] as Lead).at;
        for (const later of [1000, 61_000]) {
          leads.push({ at: Math.min(near + later, T0 + span), bad: false });
        }
        leads.push({ at: T0, bad: false }, { at: T0 + span, bad: false });
        const bad = 1 + Math.floor(next() * 3);
        for (let i = 0; i < bad; i++) (leads[Math.floor(next() * leads.length)] as Lead).bad = true;

        const run = readAll(sim, leads, T0, T0 + span, false);
        const again = readAll(sim, leads, T0, T0 + span, true);
        expect(again.asked).toEqual(run.asked);

        for (const lead of leads) {
          if (lead.bad || run.read.has(lead)) continue;
          // Where the end does not count, a lead at the very end belongs to the next read.
          if (!sim.endCounts && lead.at === T0 + span) continue;
          expect(
            run.places.some((place) => inPlace(sim, lead, place)),
            `seed ${seed}: ${iso(lead.at)} is lost outside every place`,
          ).toBe(true);
        }
        const met = leads.some((l) => l.bad && (sim.endCounts || l.at < T0 + span));
        expect(run.places.length > 0).toBe(met);
        for (const used of run.perPlace) expect(used).toBeLessThanOrEqual(40);
        if (sim.kind === 'submission') {
          for (const place of run.places) expect(place.to - place.from).toBeLessThanOrEqual(MINUTE);
        }
      }
    },
  );

  it('keeps the bad end after a half that worked', () => {
    let step = startNarrow({ fromIs: 'submission', from: iso(T0), to: iso(T0 + 16 * MINUTE) });
    expect(step).toMatchObject({ from: iso(T0), to: iso(T0 + 8 * MINUTE) });
    if (step.kind !== 'ask') throw new Error('no ask');
    step = narrow(step.state, 'ok');
    expect(step).toMatchObject({
      from: iso(T0 + 8 * MINUTE),
      to: iso(T0 + 12 * MINUTE),
      state: { high: T0 + 16 * MINUTE },
    });
  });

  it('gives up nothing when the whole range answers after all', () => {
    for (const fromIs of ['submission', 'day', 'instant'] as const) {
      let step = startNarrow({ fromIs, from: iso(T0), to: iso(T0 + 3 * DAY) });
      while (step.kind === 'ask') step = narrow(step.state, 'ok');
      expect(step).toMatchObject({ kind: 'end', skipped: null });
    }
  });

  it('waits where a platform fails for every request and only takes a beginning', () => {
    for (const fromIs of ['day', 'instant'] as const) {
      let step = startNarrow({ fromIs, from: iso(T0), to: iso(T0 + 90 * DAY) });
      let asked = 0;
      while (step.kind === 'ask') {
        asked++;
        step = narrow(step.state, 'failed');
      }
      expect(step).toEqual({ kind: 'wait' });
      expect(asked).toBeLessThanOrEqual(40);
    }
  });

  it('is complete when the bad lead is at the very end of a read with an end', () => {
    let step = startNarrow({ fromIs: 'submission', from: iso(T0), to: iso(T0 + 4 * MINUTE) });
    const bad = T0 + 4 * MINUTE;
    while (step.kind === 'ask') {
      step = narrow(step.state, Date.parse(step.to as string) >= bad ? 'failed' : 'ok');
    }
    expect(step).toMatchObject({ kind: 'end', goOnAt: iso(bad), done: true });
  });

  it('lets a form of one file wait', () => {
    expect(startNarrow({ fromIs: 'filter', from: iso(T0), to: iso(T0 + DAY) })).toEqual({
      kind: 'wait',
    });
  });
});

const place = (from: number, to: number, tries = 0): Skipped => ({
  from: iso(T0 + from),
  to: iso(T0 + to),
  tries,
});

describe('skipped places (Q41.1624)', () => {
  it('joins places that touch and keeps at most 100, saying which one goes', () => {
    let list = addSkipped([], place(0, MINUTE)).skipped;
    list = addSkipped(list, place(MINUTE, 2 * MINUTE)).skipped;
    expect(list).toEqual([place(0, 2 * MINUTE)]);
    let out: unknown[] = [];
    for (let i = 1; i <= MAX_SKIPPED; i++) {
      const got = addSkipped(list, place(i * DAY, i * DAY + MINUTE));
      list = got.skipped;
      out = got.maybeLost;
    }
    expect(list).toHaveLength(MAX_SKIPPED);
    expect(out).toEqual([{ from: iso(T0), to: iso(T0 + 2 * MINUTE) }]);
  });

  it('cuts a read with an end around each place', () => {
    const skipped = [place(10, 20), place(40, 50)];
    const cut = (from: number, to: number | null) =>
      cutAtSkipped(
        { from: iso(T0 + from), to: to === null ? null : iso(T0 + to) },
        skipped,
        'submission',
      ).ranges;
    const range = (from: number, to: number | null) => ({
      from: iso(T0 + from),
      to: to === null ? null : iso(T0 + to),
    });
    expect(cut(0, 100)).toEqual([range(0, 10), range(20, 40), range(50, 100)]);
    expect(cut(0, null)).toEqual([range(0, 10), range(20, 40), range(50, null)]);
    expect(cut(10, 45)).toEqual([range(20, 40)]);
    expect(cut(12, 18)).toEqual([]);
    expect(cut(50, 60)).toEqual([range(50, 60)]);
  });

  it('begins a read without an end after the last place, and widens that place', () => {
    const got = cutAtSkipped(
      { from: iso(T0), to: null },
      [place(10, 20), place(40, 50)],
      'instant',
    );
    expect(got.ranges).toEqual([{ from: iso(T0 + 50), to: null }]);
    expect(got.skipped).toEqual([place(0, 50)]);
    const later = cutAtSkipped({ from: iso(T0 + 60), to: null }, [place(10, 20)], 'day');
    expect(later).toEqual({
      ranges: [{ from: iso(T0 + 60), to: null }],
      skipped: [place(10, 20)],
    });
  });

  it('tries a place again once a day until the platform no longer keeps it', () => {
    const rule = LEAD_RULES.linkedin;
    const skipped = [place(0, MINUTE)];
    const try_ = (now: number, triedAt: string | null, list = skipped) =>
      retrySkipped({ skipped: list, triedAt, rule, now: iso(T0 + now) });
    const first = try_(DAY, null);
    expect(first.retry).toEqual([
      { from: iso(T0), to: iso(T0 + MINUTE), place: place(0, MINUTE, 1) },
    ]);
    expect(first.triedAt).toBe(iso(T0 + DAY));
    expect(try_(2 * DAY - 1, first.triedAt, first.skipped).retry).toEqual([]);
    expect(try_(2 * DAY, first.triedAt, first.skipped).skipped).toEqual([place(0, MINUTE, 2)]);

    const last = try_(90 * DAY, null);
    expect(last.retry).toHaveLength(1);
    expect(last.retry[0]?.from).toBe(iso(T0));
    const gone = try_(90 * DAY + MINUTE, null);
    expect(gone).toMatchObject({
      skipped: [],
      retry: [],
      maybeLost: [{ from: iso(T0), to: iso(T0 + MINUTE) }],
    });
    // A beginning only: asked from the place on, not before what is kept.
    const meta = retrySkipped({
      skipped: [place(0, 10 * DAY)],
      triedAt: null,
      rule: LEAD_RULES.meta,
      now: iso(T0 + 95 * DAY),
    });
    expect(meta.retry[0]).toMatchObject({ from: iso(T0 + 5 * DAY), to: null });
  });
});

/** Days as the zone's own calendar has them, with its days of 23 and 25 hours. */
function dayIn(zone: string): (ms: number) => string {
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return (ms) => day.format(ms);
}

interface Listed extends Lead {
  /** From when on the platform lists it: some come late. */
  listedAt: number;
}

describe('reads one after the other (Q41.1621, Q41.1624)', () => {
  // The clock changes on 29 March and 25 October 2026 in Stockholm, on 8 March and 1 November in
  // St. John's.
  it.each([
    ['linkedin', 'UTC', '2026-03-10'],
    ['meta', 'UTC', '2026-03-10'],
    ['google', 'Europe/Stockholm', '2026-03-20'],
    ['google', 'Europe/Stockholm', '2026-10-15'],
    ['google', 'America/St_Johns', '2026-02-28'],
    ['google', 'America/St_Johns', '2026-10-22'],
  ] as const)('leave no lead between them: %s, %s from %s', (platform, zone, firstDay) => {
    const rule = LEAD_RULES[platform];
    const dayOf = dayIn(zone);
    const held = Date.parse(`${firstDay}T09:07:03.021Z`);
    const span = 18 * DAY;
    for (let seed = 0; seed < 60; seed++) {
      const next = random(seed);
      const endCounts = seed % 2 === 0;
      const leads: Listed[] = [];
      for (let i = 0; i < 40; i++) {
        const near = leads[Math.floor(next() * leads.length)];
        const at =
          near && next() < 0.3
            ? near.at + Math.floor(next() * 3) * 1000
            : held + Math.floor(next() * span);
        // Later than its own time by less than the overlap.
        leads.push({
          at,
          bad: false,
          listedAt: at + (i % 3 ? 0 : Math.floor(next() * 50) * MINUTE),
        });
      }
      for (let i = 0; i <= seed % 3; i++) (leads[Math.floor(next() * 40)] as Listed).bad = true;

      const read = new Set<Lead>();
      let now = held;
      const request = (from: number, to: number | null): 'ok' | 'failed' => {
        const got = leads.filter((l) => {
          if (l.listedAt > now) return false;
          if (rule.fromIs === 'day') return dayOf(l.at) >= dayOf(from);
          if (rule.fromIs === 'instant') return l.at >= Math.floor(from / 1000) * 1000;
          return l.at >= from && (endCounts ? l.at <= (to as number) : l.at < (to as number));
        });
        // Now and then a request fails for no lead at all.
        if (got.some((l) => l.bad) || next() < 0.03) return 'failed';
        for (const lead of got) read.add(lead);
        return 'ok';
      };

      let skipped: Skipped[] = [];
      let lastCompleteAt: string | null = null;
      let deepAt: string | null = null;
      let triedAt: string | null = null;
      const lost: unknown[] = [];
      /** One read with its cuts and narrowings; false: it has to wait. */
      const readOnce = (from: string): boolean => {
        const cut = cutAtSkipped({ from, to: null }, skipped, rule.fromIs);
        skipped = cut.skipped;
        for (const range of cut.ranges) {
          const to = range.to ?? iso(now);
          let at = range.from;
          for (;;) {
            const end = rule.fromIs === 'submission' ? Date.parse(to) : null;
            if (request(Date.parse(at), end) === 'ok') break;
            let step: NarrowStep = startNarrow({ fromIs: rule.fromIs, from: at, to });
            while (step.kind === 'ask') {
              const until = step.to === null ? null : Date.parse(step.to);
              step = narrow(step.state, request(Date.parse(step.from), until));
            }
            if (step.kind === 'wait') return false;
            if (step.skipped) {
              const added = addSkipped(skipped, step.skipped);
              skipped = added.skipped;
              lost.push(...added.maybeLost);
            }
            if (step.done) break;
            at = step.goOnAt;
          }
        }
        return true;
      };

      const repairedAt = held + span + DAY;
      while (now < repairedAt + 5 * DAY) {
        now += 5 * MINUTE + Math.floor(next() * (next() < 0.05 ? 3 * DAY : DAY / 4));
        if (now > repairedAt) for (const lead of leads) lead.bad = false;
        const begin = readFrom({
          heldFrom: iso(held),
          lastCompleteAt,
          deepAt,
          rule,
          now: iso(now),
        });
        if (begin.maybeLost) lost.push(begin.maybeLost);
        if (readOnce(begin.from)) {
          lastCompleteAt = iso(now);
          if (begin.deep) deepAt = iso(now);
          for (const lead of leads) {
            if (read.has(lead) || lead.listedAt > now || lead.at === now) continue;
            expect(
              skipped.some((p) => lead.at >= Date.parse(p.from) && lead.at <= Date.parse(p.to)),
              `seed ${seed}: ${iso(lead.at)} is in no read and in no place at ${iso(now)}`,
            ).toBe(true);
          }
        }
        const again = retrySkipped({ skipped, triedAt, rule, now: iso(now) });
        ({ skipped, triedAt } = again);
        lost.push(...again.maybeLost);
        for (const { from, to, place: tried } of again.retry) {
          const until = to === null ? null : Date.parse(to);
          if (request(Date.parse(from), until) === 'ok') {
            skipped = skipped.filter((p) => p !== tried);
          }
        }
      }
      // The wire was repaired: every lead came, and nobody was told of a loss.
      expect(leads.filter((lead) => !read.has(lead)).map((lead) => iso(lead.at))).toEqual([]);
      expect(lost).toEqual([]);
    }
  });
});
