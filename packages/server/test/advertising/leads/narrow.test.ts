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
