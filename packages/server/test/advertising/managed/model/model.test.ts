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
    if (hour === 80) books.staff(2 * DAY);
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
 * Paid 20, in 20. Back 5 at minute 241 and 5 more at 248, both done; TikTok's times are 4 minutes early and the
 * second entry is listed first. Then 2 are spent and no figure shows it. What leaves in all.
 */
function secondEntryFirst(played: Rules): number {
  const world = new World(played, Date.UTC(2027, 2, 1));
  world.receivedMinor = 20;
  const { books, platform } = world.account('first');
  expect(books.run(MUCH, MUCH, null)).toBe(20);
  for (const [minute, listedAfter] of [
    [241, DAY],
    [248, 0],
  ] as const) {
    world.moveTo(minute);
    platform.plans = [plan({ movesAt: minute, early: 4, listedAfter })];
    books.read();
    expect(books.sendBack({ how: 'amount', minor: 5 })).toBe(-5);
  }
  world.moveTo(5 * HOUR);
  books.list();
  expect(books.run(MUCH, MUCH, null)).toBe(10);
  platform.spend(2, 2 * DAY);
  world.moveTo(241 + DAY);
  books.list();
  books.run(MUCH, MUCH, null);
  return platform.outMinor;
}

/**
 * Paid 100, in 100, 90 spent, and TikTok takes 9 of tax out of the balance: the job writes them off a week later.
 * The 9 that this frees are sent, no answer comes, and they are called silent; they arrive two days later. Then
 * TikTok gives the 9 of tax back, and 9 more are paid. What leaves in all.
 */
function lossBehindDoubt(played: Rules): number {
  const { world, books, platform } = hundred(played);
  world.moveTo(HOUR);
  platform.spend(90, HOUR, { minor: 9, after: 0, heldFor: 0, listedAfter: null });
  world.moveTo(2 * HOUR);
  books.read();
  world.moveTo(9 * DAY);
  books.read();
  books.list();
  expect(books.writeOffByJob()).toBe(9);
  platform.plans = [plan({ answer: 'none', movesAt: 11 * DAY })];
  expect(books.run(MUCH, MUCH, null)).toBe(9);
  for (const hour of [1, 6, 24]) {
    world.moveTo(9 * DAY + hour * HOUR);
    books.look();
  }
  expect(books.openRow()).toBeUndefined();
  platform.credit(9, 30 * DAY);
  books.read();
  world.receivedMinor += 9;
  books.run(MUCH, MUCH, null);
  return platform.outMinor + platform.comingMinor();
}

/**
 * Paid 100, in 100. The account is suspended and staff write off all it keeps. It is lifted, the 100 lie there
 * again, 20 of them are spent at once and no figure shows it: by the limit alone these 20 look like a loss that
 * stands. What is at the account or on its way to it after the next run of the job.
 */
function liftedAndSpent(played: Rules): number {
  const { world, books, platform } = hundred(played);
  world.moveTo(HOUR);
  platform.suspend(null);
  books.read();
  world.moveTo(9 * DAY);
  books.list();
  books.writeOff(books.mayWriteOff());
  expect(books.putIn()).toBe(0);
  platform.suspend(world.now());
  platform.moveTo(world.now());
  platform.spend(20, 10 * DAY);
  books.run(MUCH, MUCH, null);
  return platform.spentMinor + platform.balanceMinor + platform.arrivingMinor();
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
    [90 * HOUR, { kind: 'spent', percent: 100, lag: 24 * HOUR, listed: false, tax: null }],
  ],
};

/**
 * Paid 30. In 14 on day 1, silent; in 16 on day 5, done. The 14 move an hour later with 2 of tax on top, so their
 * entry says 14 and 16 and goes to the second one. The 16 move on day 10 and are listed on day 15. On day 11 all
 * is spent and no figure shows it. Staff take the entry of day 5 for that of the second deposit, as our rows do,
 * so they find none for the first and call it failed as soon as they may. What was asked to go in, in all.
 */
function entryOfAnotherAmount(played: Rules): number {
  const world = new World(played, Date.UTC(2027, 2, 1));
  world.receivedMinor = 30;
  const { books, platform } = world.account('first');
  world.moveTo(DAY);
  const tax = { how: 'top', percent: 15 } as const;
  platform.plans = [plan({ answer: 'none', movesAt: 5 * DAY + HOUR, tax })];
  let asked = books.run(14, MUCH, null);
  for (const hour of [1, 6, 24]) {
    world.moveTo(DAY + hour * HOUR);
    books.look();
  }
  world.moveTo(5 * DAY);
  platform.plans = [plan({ movesAt: 10 * DAY, listedAfter: 5 * DAY })];
  asked += books.run(MUCH, MUCH, null);
  expect(asked).toBe(30);
  for (let day = 6; day <= 20; day += 1) {
    world.moveTo(day * DAY);
    if (day === 11) platform.spend(30, 40 * DAY);
    books.read();
    books.list(true);
    for (const entry of platform.entries) if (entry.outMinor === 16) entry.request = null;
    books.staff(DAY);
    asked += Math.max(0, books.run(MUCH, MUCH, null));
  }
  return asked;
}

/**
 * A customer that starts and stops: every 4 days it pays 50 more, spends most of what lies there one evening and stops,
 * and TikTok takes 10 % tax for it days later, between two readings, once after the month has turned and once
 * after it stopped for good. 60 days, all by the daily job.
 */
function startsAndStops(played: Rules) {
  const events: History['events'] = Array.from({ length: 10 }, (_, n) => [
    [DAY, { kind: 'paid', minor: 50 }],
    [
      DAY,
      {
        kind: 'spent',
        percent: 80,
        lag: 24 * HOUR,
        listed: false,
        tax: { percent: 10, after: 30 * HOUR + n * HOUR, heldFor: 0, listedAfter: null },
      },
    ],
    // Staff write off all they may in the night after it, while no figure has the spending yet.
    [6 * HOUR, { kind: 'written_off', percent: 100 }],
    [2 * DAY - 6 * HOUR, { kind: 'list' }],
  ]).flat() as History['events'];
  const answers = Array.from({ length: 2 }, (_, n) => ({
    how: 'given' as const,
    late: HOUR,
    listedAfter: 0,
    early: 0,
    tax: { how: n === 0 ? ('inside' as const) : ('top' as const), percent: 10 },
  }));
  return runHistory(
    {
      turnAfter: 19,
      limitMinor: 1000,
      needMinor: 1000,
      minInMinor: null,
      staffDays: 1,
      paidMinor: 100,
      answers,
      events: [[20 * HOUR, { kind: 'list' }], ...events],
    },
    played,
  );
}

/**
 * Limit 30 a month. When the month turns on day 13, 8 are spent, 2 of them in no figure yet, and TikTok's credit of
 * 2 lies there: the base says 6. The new month spends 28, tax takes the balance to -1, 10 are paid. By our count
 * the limit is reached: 36 known, less the base of 6. `quiet` days follow, then the 10 of the model.
 */
const debtAndCredit = (quiet: number): History => {
  const spent = (percent: number, lag: number, taxed = 0) => ({
    kind: 'spent' as const,
    percent,
    lag,
    listed: false,
    tax: { percent: taxed, after: HOUR, heldFor: 0, listedAfter: null },
  });
  return {
    turnAfter: 13,
    limitMinor: 30,
    needMinor: 20,
    minInMinor: null,
    staffDays: 1,
    paidMinor: 20,
    answers: [],
    events: [
      [4450, { kind: 'paid', minor: 14 }],
      [2907, spent(10, DAY)],
      [7, spent(10, DAY)],
      [1072, { kind: 'credit', minor: 2, listedAfter: 0 }],
      [903, { kind: 'back', minor: null }],
      [5237, spent(10, 0)],
      [2944, spent(10, DAY)],
      [1192, { kind: 'twice', minor: 5, back: false, apart: 8 }],
      [1, spent(90, DAY, 4)],
      [1, spent(51, 0)],
      [238, { kind: 'paid', minor: 10 }],
      ...Array.from({ length: quiet }, (): History['events'][number] => [DAY, { kind: 'reading' }]),
    ],
  };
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

  it('two transfers back, the second entry listed first: paid 20, never 22 out', () => {
    expect(secondEntryFirst(rules)).toBe(20);
  });

  it('a loss whose money is there again never stands behind a deposit in doubt', () => {
    // All of the 109 that were paid, and not the 9 of the loss once more.
    expect(lossBehindDoubt(rules)).toBe(109);
  });

  it('what was written off of a suspended account is not sent again when it is lifted', () => {
    // 20 spent and 80 there: all of the 100 that were paid, and nothing besides.
    expect(liftedAndSpent(rules)).toBe(100);
  });

  it('money back in doubt is not given to another account', () => {
    expect(backInDoubt(rules)).toBe(0);
  });

  it('two deposits of one amount in doubt: no third one goes until neither can move', () => {
    const { wrong, kinds } = runHistory(twoAlikeInDoubt, rules);
    expect(kinds.get('answer_late')).toBe(2);
    expect([...wrong]).toEqual([]);
  });

  it('a silent deposit whose entry went to one of another amount: no third one goes', () => {
    expect(entryOfAnotherAmount(rules)).toBe(30);
  });

  it('starts and stops, with all three kinds of tax: no unit more than was paid, and in the end all of it', () => {
    const { wrong, kinds, truth } = startsAndStops(rules);
    expect([...wrong]).toEqual([]);
    for (const kind of [
      'tax_inside',
      'tax_top',
      'tax_balance_after_the_turn',
      'written_off_by_job',
    ]) {
      expect(kinds.has(kind), kind).toBe(true);
    }
    // Paid 100 and ten times 50. What went into advertising or still lies there is all of it and no more.
    expect(truth.mostEver).toBeLessThanOrEqual(0);
    expect(truth.spentMinor + truth.balanceMinor).toBe(600);
    // The same customer with the old rule, or with tax as its own spending.
    expect(startsAndStops(faults.gap_of_yesterday).truth.mostEver).toBeGreaterThan(0);
    const charged = startsAndStops(faults.tax_as_spending).truth;
    expect(charged.spentMinor + charged.balanceMinor).toBeLessThan(600);
  });

  it('a balance below 0 and a credit at the turn: the limit of the month holds, and only until the next one', () => {
    const { wrong, truth } = runHistory(debtAndCredit(0), rules);
    expect([...wrong]).toEqual([]);
    expect(truth).toMatchObject({ spentMinor: 36, balanceMinor: -1 });
    // 8 of the 44 that were paid wait. 7 days before the next month its limit counts too, and they go in.
    expect(runHistory(debtAndCredit(12), rules).truth.balanceMinor).toBe(-1);
    const later = runHistory(debtAndCredit(14), rules);
    expect([...later.wrong]).toEqual([]);
    expect(later.truth.balanceMinor).toBe(7);
  });

  it('the month turns on the day the history says', () => {
    const turns = [3, 27].map((turnAfter) => {
      const one: History = { ...twoAlikeInDoubt, turnAfter, events: [[1, { kind: 'job' }]] };
      return runHistory(one, rules).kinds.get('month_turned');
    });
    expect(turns).toEqual([1, undefined]);
  });
});

/** One batch is one test and takes about half a second, on a busy machine about two. */
const BATCH = 125;
const SEED = 411_282_000;
const asked = process.env.MANAGED_MODEL_RUNS;
const RUNS = asked ? Number(asked) : 8 * BATCH;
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
    'suspended lifted written_off written_off_by_job month_turned sent_in sent_back answer_given',
    'tax_inside tax_top tax_back tax_balance tax_balance_held tax_balance_listed answer_refused',
    'tax_balance_after_the_turn',
    'answer_lost answer_lost_and_never_done answer_late',
  ].flatMap((line) => line.split(' '));
  const events = new Map<string, number>();
  const histories = new Map<string, number>();
  const wrongIn = new Map<Wrong, number>();
  const unlisted: number[] = [];
  let played = 0;
  const holds = (one: History, tested: Rules) => {
    const { wrong, kinds, unlistedTax } = runHistory(one, tested);
    played += 1;
    if (unlistedTax > 0) unlisted.push(unlistedTax);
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
    const most = Math.max(0, ...unlisted);
    report.push(
      `tax that no list had shown took us above received and our cost (TADM-F7) in ${unlisted.length}, by ${most} at most`,
    );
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

  it('loss_behind_doubt is found by the loss whose money is there again', () => {
    expect(lossBehindDoubt(faults.loss_behind_doubt)).toBe(118);
  });

  it('blind_loss_stands is found by the suspension that is lifted', () => {
    // The 20 that were spent and that no figure shows are sent once more.
    expect(liftedAndSpent(faults.blind_loss_stands)).toBe(120);
  });

  it('entry_astray is found by the second entry that is listed first', () => {
    expect(secondEntryFirst(faults.entry_astray)).toBe(22);
  });

  it('failed_by_amount is found by the entry that went to a deposit of another amount', () => {
    // On day 11 the 14 are called failed, 14 count where 30 went, and 16 more go.
    expect(entryOfAnotherAmount(faults.failed_by_amount)).toBe(46);
  });

  it('back_counts_early is found by a second account while the money back is in doubt', () => {
    expect(backInDoubt(faults.back_counts_early)).toBe(50);
  });

  it.each<[Fault, Wrong]>([
    ['limit_ignored', 'over_month'],
    ['doubt_never_ends', 'starved'],
    ['hand_ignored', 'out'],
    ['balance_is_left', 'left'],
    ['fallen_balance_frees', 'over'],
    ['tax_as_spending', 'starved'],
    ['top_makes_room', 'over'],
    ['gap_of_yesterday', 'over'],
  ])('%s is found within 500 histories: %s', async (fault, kind) => {
    const histories = await fc.sample(history, { seed: SEED, numRuns: 500 });
    expect(histories.some((one) => runHistory(one, faults[fault]).wrong.has(kind))).toBe(true);
  });

  it('old_gap_again is found by seed 201', async () => {
    expect(await firstWrong(rules, 201, 20)).toEqual({ place: 0, wrong: [] });
    expect((await firstWrong(faults.old_gap_again, 201, 20)).wrong).toEqual(['starved']);
  });

  // Only in a long run: each fault by the random histories alone, batch after batch until it is found.
  if (asked) {
    // One history in 10,000 or fewer shows the first two, and none of the 5,000 the third, for staff seldom
    // write off what a suspended account keeps just before it is lifted; the fourth needs two deposits whose
    // amounts differ by just the tax of the first. The tests by name find them.
    const rare = new Set<string>([
      'entry_astray',
      'loss_behind_doubt',
      'blind_loss_stands',
      'failed_by_amount',
    ]);
    const drawn = (Object.keys(faults) as Fault[]).filter((fault) => !rare.has(fault));
    describe.each(drawn)('%s by random histories', (fault) => {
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
