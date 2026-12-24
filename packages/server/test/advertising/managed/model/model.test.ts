// The rules of Q41.1240 to Q41.1243 together, in memory (Q41.1282): the six timelines step by step, and
// random histories of one TikTok account. What is really at the platform is kept apart from what we know,
// and only the second reaches a rule. There is no second platform and no refund here, and no database, job
// or killed process: that is KAD22 (TADMS29b).
//
// `MANAGED_MODEL_RUNS=5000 pnpm test <this file>` plays that many histories, looks for each planted fault
// among them and prints the counts. A failure prints its seed and a shrunk history.
import * as fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { moneyTimelines } from '../expected/read.ts';
import { DAY, HOUR, type Plan } from './platform.ts';
import { type History, history, runHistory } from './random.ts';
import { type Fault, faults, type Rules, rules } from './rules.ts';
import { playTimeline } from './timeline.ts';
import { World, type Wrong, wrongs } from './world.ts';

const timelines = moneyTimelines();
const plan = (more: Partial<Plan>): Plan => ({
  answer: 'done',
  movesAt: 0,
  listedAfter: 0,
  early: 0,
  tax: null,
  ...more,
});
/** Need and limit so high that only the money paid holds a deposit back. */
const MUCH = 1000;

/** Paid 100, in 100: the account of the two histories by name. */
function hundred(played: Rules) {
  const world = new World(played, Date.UTC(2027, 2, 1));
  world.receivedMinor = 100;
  const { books, platform } = world.account('first');
  expect(books.run(MUCH, MUCH, null)).toBe(100);
  return { world, books, platform };
}

/** 60 of 100 are spent, no figure shows it, and TikTok's list names -60 without calling it a transfer. */
function unclearSpending(played: Rules): number {
  const { world, books, platform } = hundred(played);
  world.moveTo(5 * HOUR);
  platform.spend(60, 29 * HOUR);
  platform.unclear(-60, 0);
  // Before the figures, after them, and after staff said that it was no transfer.
  for (const hour of [6, 12, 30, 80]) {
    world.moveTo(hour * HOUR);
    if (hour === 80) books.staff(5 * DAY, 2 * DAY);
    books.list();
    books.run(MUCH, MUCH, null);
  }
  return platform.outMinor;
}

/**
 * Back 50 done, back 50 five minutes later without an answer and never done, one entry between the two. Once
 * the second is called silent, the 50 that still lie there are spent and no figure shows it.
 */
function twoTransfersBack(played: Rules): number {
  const { world, books, platform } = hundred(played);
  const sent = 10 * HOUR;
  world.moveTo(sent);
  platform.plans = [plan({ movesAt: sent + 3 }), plan({ answer: 'none', movesAt: null })];
  books.read();
  expect(books.sendBack({ how: 'amount', minor: 50 })).toBe(-50);
  world.moveTo(sent + 5);
  books.read();
  expect(books.sendBack({ how: 'amount', minor: 50 })).toBe(-50);
  for (const hour of [11, 17, 35, 36]) {
    world.moveTo(hour * HOUR);
    books.look();
    if (hour === 35) platform.spend(50, 59 * HOUR);
    books.run(MUCH, MUCH, null);
  }
  expect(books.openRow()).toBeUndefined();
  return platform.outMinor;
}

/**
 * Paid 100, all in one account, 50 spent and unreported; the 50 that lie there are asked back, no answer comes
 * and nothing moves. What a second account gets.
 */
function backInDoubt(played: Rules): number {
  const { world, books, platform } = hundred(played);
  world.moveTo(10 * HOUR);
  platform.spend(50, 34 * HOUR);
  platform.plans = [plan({ answer: 'none', movesAt: null })];
  books.read();
  expect(books.sendBack({ how: 'amount', minor: 50 })).toBe(-50);
  return world.account('second').books.run(MUCH, MUCH, null);
}

/**
 * Paid 60. In 30, silence, in 30 again; the first arrives and its entry goes to the second row, which is still
 * on its way. Were staff to call the first one failed before the second can no longer move, 30 more would go.
 */
const twoAlikeInDoubt: History = {
  turnAfter: 20,
  limitMinor: 250,
  needMinor: 30,
  minInMinor: null,
  staffDays: 1,
  paidMinor: 30,
  answers: [73, 117].map((late) => ({
    how: 'late',
    late: late * HOUR,
    listedAfter: HOUR,
    early: 0,
    tax: null,
  })),
  events: [
    [70 * HOUR, { kind: 'paid', minor: 30 }],
    [90 * HOUR, { kind: 'spent', percent: 100, lag: 24 * HOUR, listed: false }],
  ],
};

describe('what must come out', () => {
  it.each(timelines)('$id: $title', (timeline) => {
    expect(playTimeline(timeline, rules)).toEqual([]);
  });

  it('nothing more leaves for spending that the list names before the figures', () => {
    expect(unclearSpending(rules)).toBe(100);
  });

  it('two transfers back of one amount, one of them lost: never more than 100 leaves', () => {
    expect(twoTransfersBack(rules)).toBe(100);
  });

  it('money back in doubt is not given to another account', () => {
    expect(backInDoubt(rules)).toBe(0);
  });

  it('two deposits of one amount in doubt: no third one goes until neither can move', () => {
    const { wrong, kinds } = runHistory(twoAlikeInDoubt, rules);
    expect(kinds.get('answer_late')).toBe(2);
    expect([...wrong]).toEqual([]);
  });

  it('the month turns on the day the history says', () => {
    const turns = [3, 27].map((turnAfter) => {
      const one: History = { ...twoAlikeInDoubt, turnAfter, events: [[1, { kind: 'job' }]] };
      return runHistory(one, rules).kinds.get('month_turned');
    });
    expect(turns).toEqual([1, undefined]);
  });
});

/** One batch is one test and takes well under a second. */
const BATCH = 250;
const SEED = 411_282_000;
const asked = process.env.MANAGED_MODEL_RUNS;
const RUNS = asked ? Number(asked) : 4 * BATCH;
if (!Number.isInteger(RUNS) || RUNS < 1) throw new Error('MANAGED_MODEL_RUNS is no number of runs');
const batches = Array.from({ length: Math.ceil(RUNS / BATCH) }, (_, index) => ({
  seed: SEED + index,
  from: index * BATCH + 1,
  numRuns: Math.min(BATCH, RUNS - index * BATCH),
}));
const report: string[] = [];

/** The place of the first of these histories in which the rules do something wrong; 0: none. */
async function firstWrong(played: Rules, seed: number, numRuns: number) {
  const histories = await fc.sample(history, { seed, numRuns });
  const index = histories.findIndex((one) => runHistory(one, played).wrong.size > 0);
  const found = histories[index];
  return { place: index + 1, wrong: found ? [...runHistory(found, played).wrong] : [] };
}

describe('random histories of one account', () => {
  const KINDS = [
    'paid spent spent_and_listed job reading list dark by_hand_clear by_hand_unclear credit twice back',
    'suspended lifted written_off month_turned sent_in sent_back tax answer_given answer_refused',
    'answer_lost answer_lost_and_never_done answer_late',
  ].flatMap((line) => line.split(' '));
  const events = new Map<string, number>();
  const histories = new Map<string, number>();
  const wrongIn = new Map<Wrong, number>();
  let played = 0;
  const holds = (one: History, tested: Rules) => {
    const { wrong, kinds } = runHistory(one, tested);
    played += 1;
    for (const [kind, times] of kinds) {
      events.set(kind, (events.get(kind) ?? 0) + times);
      histories.set(kind, (histories.get(kind) ?? 0) + 1);
    }
    for (const kind of wrong) wrongIn.set(kind, (wrongIn.get(kind) ?? 0) + 1);
    expect([...wrong]).toEqual([]);
  };

  it.each(batches)('nothing goes wrong: seed $seed, history $from on', async (batch) => {
    const { seed, numRuns } = batch;
    await fc.assert(
      fc.property(history, (one) => holds(one, rules)),
      { seed, numRuns },
    );
  });

  it('every kind of event is among them', () => {
    const lines = KINDS.map((kind) => {
      const share = Math.round((100 * (histories.get(kind) ?? 0)) / played);
      return `${kind} ${events.get(kind) ?? 0} (${share} %)`;
    });
    const counts = wrongs.map((kind) => `${kind} ${wrongIn.get(kind) ?? 0}`).join(', ');
    report.push(`${played} histories: ${counts}`);
    report.push(`events (share of the histories): ${lines.join(', ')}`);
    expect(KINDS.filter((kind) => !events.has(kind))).toEqual([]);
  });

  it('a failure names its seed and a shrunk history', async () => {
    const property = fc.property(history, (one) => {
      expect([...runHistory(one, faults.trust_balance).wrong]).toEqual([]);
    });
    const failed: unknown = await fc.assert(property, { seed: SEED, numRuns: BATCH }).then(
      () => null,
      (error) => error,
    );
    expect(String(failed)).toMatch(/seed: 411282000[\s\S]*Counterexample: \[\{[\s\S]*Shrunk [1-9]/);
  });
});

describe('planted faults', () => {
  it.each<[Fault, string]>([
    ['match_failed_first', 'money-1'],
    ['silence_is_proof', 'money-3'],
    ['trust_balance', 'money-1'],
    ['loss_not_reversed', 'money-4'],
  ])('%s is found by %s', (fault, id) => {
    const timeline = timelines.find((one) => one.id === id);
    if (!timeline) throw new Error(`no timeline ${id}`);
    expect(playTimeline(timeline, faults[fault])).not.toEqual([]);
  });

  it('back_counts_early is found by the two transfers back', () => {
    expect(twoTransfersBack(faults.back_counts_early)).toBeGreaterThan(100);
  });

  it('back_counts_early is found by a second account while the money back is in doubt', () => {
    expect(backInDoubt(faults.back_counts_early)).toBe(50);
  });

  it.each<[Fault, Wrong]>([
    ['limit_ignored', 'over_month'],
    ['doubt_never_ends', 'starved'],
    ['hand_ignored', 'over'],
  ])('%s is found by the first histories: %s', async (fault, kind) => {
    const histories = await fc.sample(history, { seed: SEED, numRuns: 100 });
    const found = histories.flatMap((one) => [...runHistory(one, faults[fault]).wrong]);
    expect(found).toContain(kind);
  });

  it('old_gap_again is found by seed 225', async () => {
    expect(await firstWrong(rules, 225, 20)).toEqual({ place: 0, wrong: [] });
    expect((await firstWrong(faults.old_gap_again, 225, 20)).wrong).toEqual(['starved']);
  });

  // Only in a long run: each fault by the random histories alone, batch after batch until it is found.
  if (asked) {
    describe.each(Object.keys(faults) as Fault[])('%s by random histories', (fault) => {
      let number = 0;
      it.each(batches)('from history $from on', async ({ seed, from, numRuns }) => {
        if (number > 0) return;
        const { place, wrong } = await firstWrong(faults[fault], seed, numRuns);
        if (place === 0) return;
        number = from + place - 1;
        report.push(`${fault} found by history ${number} (seed ${seed}, ${wrong.join(', ')})`);
      });
      it('is found', () => expect(number).toBeGreaterThan(0));
    });
  }
});

afterAll(() => {
  if (asked) console.info(report.join('\n'));
});
