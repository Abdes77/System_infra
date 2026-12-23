// Whose Page it was at the time of a lead (Q41.1615): the frozen table and cases, and seeded histories
// against a slow reference written from the sentences of the requirement, minute by minute.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  type ChainEvent,
  type ChainState,
  judgePageLead,
  type ListAnswer,
  nextChain,
  type PageLeadAd,
  type PageLeadForm,
  type PageLeadVerdict,
  type PageProof,
} from '../../../src/advertising/leads/page-time.ts';
import { leadAttack, pageTimeAttack } from './attacks/cases.ts';

const here = dirname(fileURLToPath(import.meta.url));

const ROWS = [
  leadAttack('page-proof-101'),
  leadAttack('page-proof-102'),
  leadAttack('page-proof-103'),
  leadAttack('page-proof-104'),
  leadAttack('page-proof-105'),
  leadAttack('page-proof-106'),
  leadAttack('page-proof-107'),
  leadAttack('page-proof-108'),
  leadAttack('page-proof-109'),
  leadAttack('page-proof-110'),
  leadAttack('page-proof-111'),
  leadAttack('page-proof-112'),
  leadAttack('page-proof-113'),
  leadAttack('page-proof-114'),
  leadAttack('page-proof-115'),
  leadAttack('page-proof-116'),
  leadAttack('page-proof-117'),
  leadAttack('page-proof-118'),
  leadAttack('page-proof-119'),
  leadAttack('page-proof-120'),
  leadAttack('page-proof-121'),
  leadAttack('page-proof-122'),
  leadAttack('page-proof-123'),
  leadAttack('page-proof-124'),
  leadAttack('page-proof-125'),
  leadAttack('page-proof-126'),
  leadAttack('page-proof-127'),
  leadAttack('page-proof-128'),
  leadAttack('page-proof-129'),
  leadAttack('page-proof-130'),
  leadAttack('page-proof-131'),
  leadAttack('page-proof-132'),
  leadAttack('page-proof-133'),
  leadAttack('page-proof-134'),
  leadAttack('page-proof-135'),
  leadAttack('page-proof-136'),
  leadAttack('page-proof-137'),
  leadAttack('page-proof-138'),
  leadAttack('page-proof-139'),
  leadAttack('page-proof-140'),
  leadAttack('page-proof-141'),
  leadAttack('page-proof-142'),
  leadAttack('page-proof-143'),
  leadAttack('page-proof-144'),
  leadAttack('page-proof-145'),
  leadAttack('page-proof-146'),
  leadAttack('page-proof-147'),
  leadAttack('page-proof-148'),
  leadAttack('page-proof-149'),
  leadAttack('page-proof-150'),
  leadAttack('page-proof-151'),
  leadAttack('page-proof-152'),
  leadAttack('page-proof-153'),
  leadAttack('page-proof-154'),
  leadAttack('page-proof-155'),
  leadAttack('page-proof-156'),
].map(pageTimeAttack);

describe('judgePageLead: the table of verdicts', () => {
  it('runs every row of page-time.json', () => {
    const table = JSON.parse(readFileSync(join(here, 'attacks', 'page-time.json'), 'utf8')) as {
      cases: { id: string }[];
    };
    expect(ROWS.map((row) => row.id)).toEqual(table.cases.map((row) => row.id));
  });

  it.each(ROWS)('$id: $title', ({ proofs, at, now, form, ad, verdict }) => {
    expect(judgePageLead({ proofs, at, now, form, ad })).toEqual(verdict);
    expect(judgePageLead({ proofs: [...proofs].reverse(), at, now, form, ad })).toEqual(verdict);
  });
});

/** A time of 10 March 2026, written as the cases write it: `day(10, '08:00:00')`. */
const day = (d: number, time: string): string => `2026-03-${String(d).padStart(2, '0')}T${time}Z`;
const BEFORE: ChainState = {
  chainFrom: day(1, '08:00:00'),
  chainUntil: day(10, '06:00:00'),
  missingSince: null,
};
const lists = (at: string, ...answers: ListAnswer[]): ChainEvent => ({
  kind: 'lists',
  at,
  answers,
});
const proved = (at: string): ChainEvent => ({ kind: 'proved', at });
/** The answers to a row of events, each applied to the answer before. */
function run(state: ChainState, ...events: ChainEvent[]) {
  let current = state;
  return events.map((event) => {
    const next = nextChain(current, event);
    current = next;
    return next;
  });
}
const unchanged = (state: ChainState) => ({ ...state, lost: false });

describe('nextChain: the attack cases', () => {
  it('keeps the Page while one of two sign-ins still lists it', () => {
    expect(leadAttack('page-proof-1').step).toBe('TADIS10a');
    const out = run(
      BEFORE,
      lists(day(10, '08:00:00'), 'lacks', 'has'),
      lists(day(10, '09:00:00'), 'lacks', 'has'),
      lists(day(10, '10:00:00'), 'has', 'lacks'),
    );
    expect(out).toEqual(
      ['08', '09', '10'].map((hour) => ({
        chainFrom: BEFORE.chainFrom,
        chainUntil: day(10, `${hour}:00:00`),
        missingSince: null,
        lost: false,
      })),
    );
  });

  it('gives the Page up when both sign-ins lack it twice, 60 minutes apart', () => {
    expect(leadAttack('page-proof-3').step).toBe('TADIS10a');
    const gone = { chainFrom: null, missingSince: day(10, '08:00:00') };
    const out = run(
      BEFORE,
      lists(day(10, '08:00:00'), 'lacks', 'lacks'),
      lists(day(10, '09:00:00'), 'lacks', 'lacks'),
    );
    expect(out).toEqual([
      { ...gone, chainUntil: day(10, '08:00:00'), lost: false },
      { ...gone, chainUntil: day(10, '09:00:00'), lost: true },
    ]);
  });

  it('does not give it up after 59 minutes', () => {
    expect(leadAttack('page-proof-5').step).toBe('TADIS10a');
    const out = run(
      BEFORE,
      ...['08:00:00', '08:59:00', '08:59:59', '09:00:00'].map((time) =>
        lists(day(10, time), 'lacks', 'lacks'),
      ),
    );
    expect(out.map((s) => s.lost)).toEqual([false, false, false, true]);
    for (const s of out) expect(s.missingSince).toBe(day(10, '08:00:00'));
  });

  it('changes nothing while one list breaks off', () => {
    expect(leadAttack('page-proof-7').step).toBe('TADIS10a');
    for (const time of ['08:00:00', '09:00:00', '10:00:00']) {
      expect(nextChain(BEFORE, lists(day(10, time), 'lacks', 'broken'))).toEqual(unchanged(BEFORE));
    }
  });

  it('begins a new chain when the second look finds the Page again', () => {
    expect(leadAttack('page-proof-9').step).toBe('TADIS10a');
    const out = run(
      BEFORE,
      lists(day(10, '08:00:00'), 'lacks', 'lacks'),
      lists(day(10, '09:00:00'), 'lacks', 'has'),
      proved(day(10, '10:00:00')),
    );
    expect(out.map((s) => s.lost)).toEqual([false, false, false]);
    expect(out[1]).toEqual({
      chainFrom: day(10, '09:00:00'),
      chainUntil: day(10, '09:00:00'),
      missingSince: null,
      lost: false,
    });
    expect(out[2]).toEqual({ ...out[1], chainUntil: day(10, '10:00:00') });
  });

  it('learns nothing from no sign-in at all', () => {
    expect(leadAttack('page-proof-11').step).toBe('TADIS10a');
    for (const time of ['08:00:00', '09:00:00', '10:00:00']) {
      expect(nextChain(BEFORE, lists(day(10, time)))).toEqual(unchanged(BEFORE));
    }
  });

  it('counts a break of more than 48 hours as a gap, and 48 hours as none', () => {
    expect(leadAttack('page-proof-12').step).toBe('TADIS10a');
    const state = { ...BEFORE, chainUntil: day(10, '08:00:00') };
    const exact = day(12, '08:00:00');
    const late = day(12, '08:00:01');
    for (const event of [proved, (at: string) => lists(at, 'has')]) {
      expect(nextChain(state, event(exact))).toEqual({
        ...unchanged(state),
        chainUntil: exact,
      });
      expect(nextChain(state, event(late))).toEqual({
        chainFrom: late,
        chainUntil: late,
        missingSince: null,
        lost: false,
      });
    }
  });

  it('ignores an answer that was overtaken', () => {
    expect(leadAttack('page-proof-13').step).toBe('TADIS10a');
    const state = { ...BEFORE, chainUntil: day(10, '08:00:00') };
    expect(nextChain(state, proved(day(10, '07:00:00')))).toEqual(unchanged(state));
    expect(nextChain(state, lists(day(10, '07:30:00'), 'lacks'))).toEqual(unchanged(state));
    const ended = { chainFrom: null, chainUntil: null, missingSince: day(10, '09:00:00') };
    expect(nextChain(ended, proved(day(10, '08:30:00')))).toEqual(unchanged(ended));
    expect(nextChain(ended, lists(day(10, '10:00:00'), 'lacks'))).toEqual({
      ...ended,
      chainUntil: day(10, '10:00:00'),
      lost: true,
    });
  });

  it('ignores a proof asked for before the last of several rounds without the Page', () => {
    const rounds = [lists(day(10, '08:00:00'), 'lacks'), lists(day(10, '08:40:00'), 'lacks')];
    const out = run(BEFORE, ...rounds, proved(day(10, '08:20:00')), proved(day(10, '10:00:00')));
    expect(out[2]).toEqual(out[1]);
    // The round of 08:40 is a gap: no time before the next proof is signed.
    expect(out[3]).toEqual({
      chainFrom: day(10, '10:00:00'),
      chainUntil: day(10, '10:00:00'),
      missingSince: null,
      lost: false,
    });
  });

  it('signs nothing and counts the 60 minutes anew when a round and a proof are of one instant', () => {
    const first = lists(day(10, '08:00:00'), 'lacks');
    const gone = lists(day(10, '08:40:00'), 'lacks');
    const proof = proved(day(10, '08:40:00'));
    for (const both of [
      [gone, proof],
      [proof, gone],
    ]) {
      const out = run(BEFORE, first, ...both, lists(day(10, '09:39:59'), 'lacks'));
      const missingSince = day(10, '08:40:00');
      expect(out[2]).toEqual({
        chainFrom: null,
        chainUntil: missingSince,
        missingSince,
        lost: false,
      });
      expect(out[3]?.lost).toBe(false);
      const later = nextChain(out[2] as ChainState, proved(day(10, '10:00:00')));
      expect(later.chainFrom).toBe(day(10, '10:00:00'));
    }
  });

  it('keeps the first round without the Page across a broken one', () => {
    expect(leadAttack('page-proof-14').step).toBe('TADIS10a');
    const out = run(
      BEFORE,
      lists(day(10, '08:00:00'), 'lacks'),
      lists(day(10, '08:30:00'), 'broken'),
      lists(day(10, '09:00:00'), 'lacks'),
    );
    expect(out.map((s) => s.missingSince)).toEqual(Array(3).fill(day(10, '08:00:00')));
    expect(out.map((s) => s.lost)).toEqual([false, false, true]);
  });

  it('compares instants as times', () => {
    const state = { ...BEFORE, chainUntil: '2026-03-10T08:00:00.000Z' };
    expect(nextChain(state, proved('2026-03-10T08:00:00Z')).chainFrom).toBe(state.chainFrom);
    const ended = { chainFrom: null, chainUntil: null, missingSince: '2026-03-10T08:00:00.000Z' };
    expect(nextChain(ended, proved('2026-03-10T08:00:00Z'))).toEqual(unchanged(ended));
  });
});

describe('judgePageLead: what it refuses', () => {
  const input = {
    proofs: [] as PageProof[],
    at: day(10, '08:00:00'),
    now: day(10, '08:05:00'),
    form: { ours: true, reading: true },
    ad: 'ours' as const,
  };

  it('throws a TypeError without a proof, naming no value', () => {
    expect(leadAttack('page-proof-15').step).toBe('TADIS10a');
    expect(() => judgePageLead(input)).toThrow(TypeError);
    expect(() => judgePageLead(input)).toThrow(/^proofs is empty$/);
  });

  it('throws for a time that is no instant in UTC, naming the member only', () => {
    const proofs = [{ from: day(1, '08:00:00'), signedFrom: null, until: day(2, '08:00:00') }];
    for (const at of ['', 'soon', '2026-03-10', '2026-03-10T08:00:00', '2026-13-10T08:00:00Z']) {
      expect(() => judgePageLead({ ...input, proofs, at })).toThrow(/^at is no instant in UTC$/);
    }
    expect(() => nextChain(BEFORE, proved('yesterday'))).toThrow(TypeError);
  });
});

// The slow reference. Time is a count of minutes; it is walked one minute after the other.
const START = Date.parse('2026-03-01T00:00:00Z');
const text = (minute: number): string => new Date(START + minute * 60_000).toISOString();

interface Seen {
  minute: number;
  kind: 'proved' | 'lists';
  answers: ListAnswer[];
}
interface Reference {
  /** The minutes that count as signed: those of the present chain of sign-in proofs. */
  signed: Set<number>;
  /** The last complete round without the Page, when no proof came after it. */
  lastGone: number | null;
  /** The first such round since the last proof. */
  missingSince: number | null;
  /** Whether the Page was ever to be given up. */
  lost: boolean;
}

/**
 * "A gap is more than 48 hours without a proof, a complete list without the Page, or a time in which
 * only staff vouched." A gap begins the chain anew, so only the minutes of the last chain are signed.
 * "Only when each of them gave a complete list and none had the Page, twice, 60 minutes apart." At one
 * minute, a round without the Page beats a proof, which only makes the 60 minutes begin again.
 */
function reference(history: readonly Seen[]): Reference {
  const byMinute = new Map<number, Seen[]>();
  for (const seen of history) {
    byMinute.set(seen.minute, [...(byMinute.get(seen.minute) ?? []), seen]);
  }
  const end = Math.max(-1, ...byMinute.keys());
  const signed = new Set<number>();
  let lastProof: number | null = null;
  let lastGone: number | null = null;
  let missingSince: number | null = null;
  let lost = false;
  for (let minute = 0; minute <= end; minute += 1) {
    // More than 48 hours without a proof: the chain is over, whatever comes next is a new one.
    if (lastProof !== null && minute - lastProof > 48 * 60) lastProof = null;
    const now = byMinute.get(minute);
    if (!now) continue;
    const gone = now.some(
      (s) => s.kind === 'lists' && s.answers.length > 0 && s.answers.every((a) => a === 'lacks'),
    );
    const proof = now.some((s) => s.kind === 'proved' || s.answers.includes('has'));
    if (gone) {
      if (missingSince === null || proof) missingSince = minute;
      else if (minute - missingSince >= 60) lost = true;
      lastProof = null;
      lastGone = minute;
      signed.clear();
    } else if (proof) {
      if (lastProof === null) signed.clear();
      for (let m = lastProof ?? minute; m <= minute; m += 1) signed.add(m);
      lastProof = minute;
      lastGone = null;
      missingSince = null;
    }
  }
  return { signed, lastGone, missingSince, lost };
}

/** "Rules in acceptLead for every lead of a Page", in their order, over the reference's minutes. */
function referenceVerdict(
  chains: readonly Reference[],
  lead: { from: number; at: number; now: number; form: PageLeadForm; ad: PageLeadAd },
): PageLeadVerdict {
  const { from, at, now, form, ad } = lead;
  if (at - now > 10) return { verdict: 'drop', why: 'clock' };
  if (at < from) return { verdict: 'drop', why: 'before_hold' };
  if (chains.some((c) => c.signed.has(at))) {
    return form.reading ? { verdict: 'take' } : { verdict: 'drop', why: 'form_not_read' };
  }
  const signed = chains.filter((c) => c.signed.size > 0);
  if (signed.length > 0 && signed.every((c) => [...c.signed].every((m) => m < at))) {
    return { verdict: 'hold', why: 'newer_than_proof' };
  }
  if (form.ours && ad === 'ours') return { verdict: 'take' };
  if (form.ours && ad === 'unknown' && now - at <= 7 * 24 * 60) {
    return { verdict: 'hold', why: 'ad_unknown' };
  }
  return { verdict: 'drop', why: 'not_ours' };
}

/** A seeded generator (mulberry32), so that a failing history can be run again. */
function seeded(seed: number): (below: number) => number {
  let a = seed >>> 0;
  return (below) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * below || 0;
  };
}

type Random = (below: number) => number;
const int = (random: Random, below: number) => Math.floor(random(below));
const pick = <T>(random: Random, of: readonly T[]): T => of[int(random, of.length)] as T;

/** Steps in minutes around the limits of 60 minutes and 48 hours. */
const STEPS = [0, 0, 1, 30, 59, 60, 61, 600, 2879, 2880, 2881, 4000];

function history(random: Random): Seen[] {
  const out: Seen[] = [];
  let minute = int(random, 100);
  const length = int(random, 9);
  for (let i = 0; i < length; i += 1) {
    const kind = pick(random, ['proved', 'lists', 'lists'] as const);
    const answers =
      kind === 'proved'
        ? []
        : Array.from({ length: int(random, 3) }, () =>
            pick(random, ['has', 'lacks', 'lacks', 'broken'] as const),
          );
    out.push({ minute, kind, answers });
    minute += pick(random, STEPS);
  }
  return out;
}

const event = (seen: Seen): ChainEvent =>
  seen.kind === 'proved' ? proved(text(seen.minute)) : lists(text(seen.minute), ...seen.answers);
const NOTHING: ChainState = { chainFrom: null, chainUntil: null, missingSince: null };
/** The state after a history; `lost` says whether any of its events answered so. */
const chainOf = (seen: readonly Seen[]) =>
  seen.reduce(
    (state, s) => {
      const next = nextChain(state, event(s));
      return { ...next, lost: state.lost || next.lost };
    },
    { ...NOTHING, lost: false },
  );

/** The same history with the events of one minute, and the answers of one round, in another order. */
function shuffled(random: Random, seen: readonly Seen[]): Seen[] {
  const mix = <T>(of: readonly T[]) =>
    of
      .map((value) => ({ value, key: random(1) }))
      .sort((a, b) => a.key - b.key)
      .map((x) => x.value);
  const minutes = [...new Set(seen.map((s) => s.minute))];
  return minutes.flatMap((minute) =>
    mix(seen.filter((s) => s.minute === minute)).map((s) => ({ ...s, answers: mix(s.answers) })),
  );
}

/**
 * The one case in which the order of one minute shows: the Page is already missing and a further round
 * without it and a proof arrive. The state is the same after both, but a round that is given first has
 * already answered `lost` when 60 minutes had passed.
 */
function lostHangsOnOrder(seen: readonly Seen[]): boolean {
  return seen.some(({ minute }) => {
    const here = seen.filter((s) => s.minute === minute);
    return (
      chainOf(seen.filter((s) => s.minute < minute)).missingSince !== null &&
      here.some((s) => s.kind === 'proved' || s.answers.includes('has')) &&
      here.some(isGone)
    );
  });
}

const isGone = (s: Seen) => s.answers.length > 0 && s.answers.every((a) => a === 'lacks');

describe('5,000 generated histories against the slow reference', () => {
  it('judges as the reference does, and takes no unproved time without own form and own ad', () => {
    const random = seeded(1615);
    const verdicts = new Set<string>();
    let compared = 0;
    for (let n = 0; n < 5000; n += 1) {
      const histories = [history(random)];
      if (int(random, 4) === 0) histories.push(history(random));
      const states = histories.map(chainOf);
      const references = histories.map(reference);
      for (const [i, seen] of histories.entries()) {
        const { lost, ...state } = states[i] as ReturnType<typeof chainOf>;
        const { lost: lostToo, ...again } = chainOf(shuffled(random, seen));
        expect(again, `history ${n}`).toEqual(state);
        const slow = references[i] as Reference;
        if (!lostHangsOnOrder(seen)) {
          compared += 1;
          expect([lost, lostToo], `history ${n}`).toEqual([slow.lost, slow.lost]);
        }
        const signed = [...slow.signed];
        const at = (minute: number | null | undefined) => (minute == null ? null : text(minute));
        expect(state, `history ${n}`).toEqual({
          chainFrom: at(signed[0]),
          chainUntil: at(signed.at(-1) ?? slow.lastGone),
          missingSince: at(slow.missingSince),
        });
      }

      const from = int(random, 50);
      const proofs: PageProof[] = states.map((state) => ({
        from: text(from),
        signedFrom: state.chainFrom,
        until: state.chainUntil ?? text(from),
      }));
      const marks = [from, ...histories.flat().map((s) => s.minute)];
      for (let lead = 0; lead < 8; lead += 1) {
        const at = pick(random, marks) + pick(random, [-2881, -61, -1, 0, 0, 1, 61, 2881]);
        const now = at + pick(random, [-11, -10, 0, 5, 7 * 1440, 7 * 1440 + 1, 20000]);
        const form = { ours: int(random, 2) === 0, reading: int(random, 3) > 0 };
        const ad = pick(random, ['ours', 'ours', 'foreign', 'unknown', 'none'] as const);
        const verdict = judgePageLead({ proofs, at: text(at), now: text(now), form, ad });
        expect(verdict, `history ${n}, lead ${lead}`).toEqual(
          referenceVerdict(references, { from, at, now, form, ad }),
        );
        verdicts.add(Object.values(verdict).join(' '));
        if (verdict.verdict === 'take' && !(form.ours && ad === 'ours')) {
          expect(
            references.some((r) => r.signed.has(at)),
            `history ${n}, lead ${lead}`,
          ).toBe(true);
        }
      }
    }
    expect(compared).toBeGreaterThan(5000);
    expect(verdicts.size).toBe(7);
  }, 60_000);

  it('begins no chain at or before a round without the Page, in whatever order events arrive', () => {
    const random = seeded(4152);
    let overtaken = 0;
    for (let n = 0; n < 5000; n += 1) {
      const arrival = history(random)
        .map((seen) => ({ seen, key: random(1) }))
        .sort((a, b) => a.key - b.key)
        .map((x) => x.seen);
      let state: ChainState = NOTHING;
      let lastGone = -1;
      for (const seen of arrival) {
        // A round older than the last proof is ignored (page-proof-13); every other one is a gap.
        const until = state.chainFrom === null ? null : state.chainUntil;
        if (isGone(seen) && (until === null || text(seen.minute) >= until)) {
          lastGone = Math.max(lastGone, seen.minute);
        } else if (seen.minute < lastGone) overtaken += 1;
        state = nextChain(state, event(seen));
        if (state.chainFrom !== null && lastGone >= 0) {
          expect(state.chainFrom > text(lastGone), `history ${n}`).toBe(true);
        }
      }
    }
    expect(overtaken).toBeGreaterThan(1000);
  });
});
