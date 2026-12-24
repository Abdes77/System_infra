// KSI 2, trials: how often do equal versions go back wrongly, cause by cause, and is a halved result
// found? One trial goes through the four stages of design part 44, section 5.5, unless it is a halved
// one that was found. Asked of the package: `drawOpen` and `choose` whether a group of units is drawn
// and counted, `shouldReturn` at every look and at every crossing of the split.
//
// Every cause is judged by itself, as if the others did not exist: a trial that failures would have
// sent back still shows whether a figure would have. "All causes" is a trial with at least one.
//
// Left out: the hours until a unit is finished. They move every look by the same time and change no
// count. The stages follow each other: whether a trial may go on is `nextStep`'s, and KSI 1 asks it.
import {
  dayFactor,
  highestOf,
  keepUnits,
  leastByDay,
  PATTERNS,
  partOf,
  placeUnits,
  sentBackByBurst,
  tenantsOf,
} from './days.mjs';
import { below, binomialAt, chiSquare, mulberry32, normal, runsAt, seedOf } from './random.mjs';

/** Units each of stage 3 and 4: the spec's busy traffic, and that of the design's simulation. */
export const TRAFFICS = { busy: [60_000, 60_000], quiet: [3_000, 5_000] };
/** Stages 1 and 2 have this many times the units their cap needs. */
const TIMES_THE_CAP = 20;
const GRADE = { mean: 4, spread: 0.7, day: 0.3 };
/** About one unit in four has a partner in its tenant (design 5.5); stage 1 closes at 60 pairs. */
const HAS_PARTNER = 0.25;
const PAIRS_ENOUGH = 60;
const TENANTS = 20;
/** Counted events, each at the same rate in both versions; `quiet1` and `quiet2` are quiet endings. */
export const COUNTS = [
  { key: 'failures', rate: 0.02 },
  { key: 'most', rate: 0.05 },
  { key: 'quiet1', rate: 0.05 },
  { key: 'quiet2', rate: 0.05 },
];
export const CAUSES = ['figures', ...COUNTS.map((count) => count.key), 'burst', 'all'];

const NOW = '2026-06-01T12:00:00.000Z';
const NONE = Object.freeze({ new: 0, old: 0 });
const zero = () => ({ n: 0, sum: 0, squares: 0 });

/** What the package says about a group of units: whether they are drawn, and on which side a unit of
 * each arm (`null`: not drawn) is counted. One state stands for all units of a kind: the functions are
 * pure and nothing else in it changes during a trial. */
function askDraw(kernel) {
  const def = kernel.defineAutomation({
    key: 'kernel.trial',
    format: 1,
    unit: 'case',
    parts: [{ key: 'text', purpose: 'the text', kind: 'text', maxChars: 40 }],
    base: { text: 'Be kind.' },
    acts: [],
    limits: [],
    figures: [
      { key: 'grade', type: 'grade', better: 'more', after: 24, early: true, names: 'winner' },
    ],
  });
  const row = (number, state) => ({
    number,
    origin: 'improver',
    sha256: `sha-${number}`,
    format: 1,
    content: { text: `Text ${number}.` },
    state,
    limitsRev: 1,
  });
  const ask = (stage, full) => {
    const inUse = stage === 4 ? row(2, 'in_use') : row(1, 'in_use');
    const state = {
      inUse,
      previous: stage === 4 ? row(1, 'kept') : null,
      trial: {
        id: 'trial',
        testId: 'test',
        stage,
        candidate: stage === 4 ? inUse : row(2, 'trial'),
        against: stage === 4 ? row(1, 'kept') : inUse,
        watchedUntil: '2026-06-01T12:15:00.000Z',
        full,
        place: null,
        tenants: null,
      },
      freeze: false,
      base: false,
      returnedBases: [],
      now: NOW,
    };
    const input = { takesPart: true, limitsRev: 1, baseSha256: 'sha-0', remembered: null };
    const side = (arm) => {
      const choice = kernel.choose(def, state, { ...input, arm });
      if (!choice.counted) return null;
      return choice.number === 2 ? 'new' : 'old';
    };
    const open = kernel.drawOpen(state, input);
    return { open, new: side('new'), old: side('old'), undrawn: side(null) };
  };
  return new Map(
    [1, 2, 3, 4].flatMap((stage) =>
      [false, true].map((full) => [stage * 2 + Number(full), ask(stage, full)]),
    ),
  );
}

/** The least number of new events that sends back, by the number of old ones: `splitLeast`, and beyond
 * its 200 old events `splitByChance`. Made once per share. */
export function boundary(kernel, share) {
  const least = [...kernel.splitLeast(share)];
  return (old) => {
    while (least.length <= old) {
      let units = least.at(-1);
      while (kernel.splitByChance(units, least.length, share) > 0.001) units++;
      least.push(units);
    }
    return least[old];
  };
}

/** The split over `events` counted events, each new with the chance of the share: how many fall on each
 * side, and the first event at which the split sends back. It is asked at every event, but the next
 * events that would all have to be new to cross are drawn at once: none of them but the last can. */
export function walkSplit(next, events, least, ofShare) {
  const walked = { new: 0, old: 0, crossed: null };
  for (let left = events; left > 0; ) {
    const toCross = walked.crossed ? left : Math.max(1, least(walked.old) - walked.new);
    const block = Math.min(left, toCross);
    const news = ofShare(next, block);
    walked.new += news;
    walked.old += block - news;
    left -= block;
    if (walked.crossed === null && news > 0 && walked.new >= least(walked.old)) {
      walked.crossed = { new: walked.new, old: walked.old };
    }
  }
  return walked;
}

const contexts = new WeakMap();
/** What does not change from trial to trial, made once per kernel and worker. */
function contextOf(kernel) {
  let context = contexts.get(kernel);
  if (!context) {
    const shares = kernel.STAGES.map((rule) => rule.share);
    context = {
      draw: askDraw(kernel),
      shares,
      days: kernel.STAGES.map((rule) => rule.hours / 24),
      least: shares.map((share) => boundary(kernel, share)),
      ofShare: shares.map(binomialAt),
      oldRuns: shares.map((share) => runsAt(1 - share)),
      ofCount: COUNTS.map((count) => binomialAt(count.rate)),
      countRuns: COUNTS.map((count) => runsAt(1 - count.rate)),
      ofPairs: binomialAt(HAS_PARTNER),
      tenants: tenantsOf(TENANTS),
      hours: Object.values(PATTERNS).map((pattern) =>
        Array.from({ length: 24 }, (_, hour) => partOf(pattern, hour * 60)).flatMap((part, hour) =>
          part > 0 ? [{ hour, part }] : [],
        ),
      ),
    };
    contexts.set(kernel, context);
  }
  return context;
}

const share3 = ['share1', 'share2', 'share3'];

/** The figures of a trial with empty totals, and the question about them alone. */
function figuresOf(mean, gradeIsEarly, halved) {
  const make = (key, type, m, more) => ({
    key,
    type,
    better: 'more',
    after: 24,
    ...more,
    mean: m,
    stages: [],
  });
  const shares = share3.slice(0, halved ? 1 : 3).map((key, i) =>
    make(key, 'share', mean, {
      ...(i === 0 && { names: 'winner' }),
      ...(i === 0 && !gradeIsEarly && { early: true }),
    }),
  );
  const grade = make('grade', 'grade', GRADE.mean, { ...(gradeIsEarly && { early: true }) });
  return { shares, grade, all: halved ? shares : [...shares, grade] };
}

const factsOf = (stage, share, figures) => ({
  stage,
  now: NOW,
  isBase: false,
  touches: null,
  share,
  failures: NONE,
  most: NONE,
  quietEnds: [
    { code: 'quiet1', new: 0, old: 0 },
    { code: 'quiet2', new: 0, old: 0 },
  ],
  figures,
  tenantFigures: [],
  burst: null,
  burstPutInUse: null,
  switched: null,
});

/** The same question with the counts of the split. */
const withCounts = (facts, counts) => ({
  ...facts,
  failures: counts[0],
  most: counts[1],
  quietEnds: [
    { code: 'quiet1', ...counts[2] },
    { code: 'quiet2', ...counts[3] },
  ],
});

/** Adds the results of `units` equal grades with this mean: their sum and their squares are drawn. */
function addGrades(next, total, units, mean) {
  const z = normal(next);
  const sum = units * mean + GRADE.spread * Math.sqrt(units) * z;
  total.n += units;
  total.sum += sum;
  total.squares += (sum * sum) / units + GRADE.spread ** 2 * chiSquare(next, units - 1);
}

/** One trial. `figures` and the counts say whether that cause would have sent the version back. */
function trial(kernel, context, job, next, index) {
  const { rate, offset, traffic, halved } = job;
  const mean = rate / 100;
  const real = Math.min(0.999, Math.max(0.001, mean + offset / 100));
  const ofOld = binomialOf(real);
  const ofNew = halved ? binomialOf(real / 2) : ofOld;
  // One hour pattern for every other trial, one early figure for every other pair of trials.
  const working = index % 2 === 0;
  const hours = context.hours[working ? 0 : 1];
  const pattern = working ? PATTERNS.working : PATTERNS.peak;
  const early = { key: 'share1', type: 'share', better: 'more', after: 24, early: true };
  const shareMost = kernel.stageMost(early, { mean, notZero: mean });
  const gradeIsEarly = shareMost === null || index % 4 < 2;
  const most1 = gradeIsEarly
    ? kernel.stageMost({ ...early, type: 'grade' }, { mean: GRADE.mean, notZero: 1 })
    : shareMost;
  const caps = [most1, kernel.STAGES[1].most];
  const units = [
    ...caps.map((cap, i) => Math.ceil((TIMES_THE_CAP * cap) / context.shares[i])),
    ...TRAFFICS[traffic],
  ];
  const figures = figuresOf(mean, gradeIsEarly, halved);
  const answer = { figures: false, burst: false, asked: 0 };
  const counted = COUNTS.map(() => false);
  /** Failing units of both versions in stage 3, of each in stage 4: what the burst looks at. */
  const failing = [NONE, NONE];
  let day = below(next, 7);
  const oldBefore = [];

  /** The split: `events` new and old ones; a crossing is confirmed by the package. */
  const crossed = (which, stage, newEvents, oldEvents) => {
    if (counted[which]) return;
    const counts = COUNTS.map((_, i) => (i === which ? { new: newEvents, old: oldEvents } : NONE));
    const share = context.shares[stage - 1];
    const said = kernel.shouldReturn(withCounts(factsOf(stage, share, []), counts));
    if (said?.cause !== 'failures' || said.code !== COUNTS[which].key) {
      throw new Error(
        `the split of ${newEvents} new and ${oldEvents} old at ${share}: ${JSON.stringify(said)}`,
      );
    }
    counted[which] = true;
  };

  let sevenDays = null;
  for (let stage = 1; stage <= 4; stage++) {
    const s = stage - 1;
    const share = context.shares[s];
    const open = context.draw.get(stage * 2);
    const closed = context.draw.get(stage * 2 + 1);
    const cap = stage <= 2 ? caps[s] : Number.POSITIVE_INFINITY;
    const shareTotals = figures.shares.map((figure) => {
      const total = { stage, share, new: zero(), old: zero() };
      figure.stages.push(total);
      return total;
    });
    const gradeTotals = { stage, share: 0.5, new: zero(), old: zero() };
    figures.grade.stages.push(gradeTotals);
    const facts = factsOf(stage, share, figures.all);

    const factors = Array.from({ length: context.days[s] }, (_, i) =>
      dayFactor(next, (day + i) % 7),
    );
    day += factors.length;
    if (stage === 3) sevenDays = { factors };
    const weight = factors.reduce((sum, factor) => sum + factor, 0);
    const perPart = units[s] / (weight * hours.reduce((sum, hour) => sum + hour.part, 0));
    oldBefore.length = 0;
    let newUnits = 0;
    let oldUnits = 0;
    let pairs = 0;
    let full = false;
    let passed = 0;
    let whole = 0;

    for (const factor of factors) {
      const gradeOfDay = GRADE.mean + GRADE.day * (2 * next() - 1);
      for (const { part } of hours) {
        passed += perPart * factor * part;
        let left = Math.round(passed) - whole;
        whole += left;
        let newNow = 0;
        let oldNow = 0;
        let pairsNow = 0;
        let undrawn = 0;
        if (stage > 2) {
          if (!open.open) undrawn = left;
          else {
            newNow = context.ofShare[s](next, left);
            oldNow = left - newNow;
            pairsNow = context.ofPairs(next, Math.min(newNow, oldNow));
          }
        } else {
          // Unit by unit of the new version until the cap closes the draw, in the middle of an hour.
          while (left > 0 && !full && open.open) {
            const before = context.oldRuns[s](next);
            if (before >= left) {
              oldNow += left;
              left = 0;
              break;
            }
            oldNow += before;
            left -= before + 1;
            newNow++;
            oldBefore.push(oldUnits + oldNow);
            if (next() < HAS_PARTNER) pairsNow++;
            full =
              newUnits + newNow >= cap ||
              (stage === 1 && gradeIsEarly && pairs + pairsNow >= PAIRS_ENOUGH);
          }
          if (full && closed.open) throw new Error('the draw is open although its most is reached');
          undrawn = left;
        }
        newUnits += newNow;
        oldUnits += oldNow;
        pairs += pairsNow;
        const ask = full ? closed : open;
        // Which side each group is counted on is the package's answer.
        const countedNew = open.new === 'new' ? newNow : 0;
        const countedOld =
          (open.old === 'old' ? oldNow : 0) + (ask.undrawn === 'old' ? undrawn : 0);
        if (answer.figures || countedNew + countedOld === 0) continue;
        for (const total of shareTotals) {
          const good = ofNew(next, countedNew);
          total.new.n += countedNew;
          total.new.sum += good;
          total.new.squares += good;
          const goodOld = ofOld(next, countedOld);
          total.old.n += countedOld;
          total.old.sum += goodOld;
          total.old.squares += goodOld;
        }
        if (pairsNow > 0 && !halved) {
          addGrades(next, gradeTotals.new, pairsNow, gradeOfDay);
          addGrades(next, gradeTotals.old, pairsNow, gradeOfDay);
        }
        answer.asked++;
        const said = kernel.shouldReturn(facts);
        if (said !== null) {
          if (said.cause !== 'figure') throw new Error(`a figure sent back by ${said.cause}`);
          answer.figures = true;
          if (halved) return answer;
        }
      }
    }
    if (halved) continue;

    // The split, judged at every counted event. The events of a count are independent of the figures.
    const totals = COUNTS.map((_, which) => {
      const events = { new: 0, old: 0 };
      if (stage <= 2) {
        // Few new units: from one new event to the next, with the old ones between them.
        let at = context.countRuns[which](next);
        let seenOld = 0;
        while (at < oldBefore.length) {
          events.old += context.ofCount[which](next, oldBefore[at] - seenOld);
          seenOld = oldBefore[at];
          events.new++;
          if (events.new >= context.least[s](events.old)) {
            crossed(which, stage, events.new, events.old);
          }
          at += 1 + context.countRuns[which](next);
        }
        events.old += context.ofCount[which](next, oldUnits - seenOld);
        return events;
      }
      const all = context.ofCount[which](next, newUnits + oldUnits);
      const walked = walkSplit(next, all, context.least[s], context.ofShare[s]);
      if (walked.crossed) crossed(which, stage, walked.crossed.new, walked.crossed.old);
      events.new = walked.new;
      events.old = walked.old;
      return events;
    });
    if (stage > 2) failing[stage - 3] = totals[0];

    // The whole facts at the end of the stage: the package must not see what the harness did not.
    if (!answer.figures && !counted.includes(true)) {
      const said = kernel.shouldReturn(withCounts(facts, totals));
      if (said !== null) throw new Error(`stage ${stage} ends with ${JSON.stringify(said)}`);
    }
    if (stage === 4) {
      answer.burst = burstOf(kernel, context, next, pattern, failing, [sevenDays.factors, factors]);
    }
  }
  for (const [i, { key }] of COUNTS.entries()) answer[key] = counted[i];
  return answer;
}

const binomials = new Map();
function binomialOf(chance) {
  let made = binomials.get(chance);
  if (!made) {
    made = binomialAt(chance);
    binomials.set(chance, made);
  }
  return made;
}

/** Whether a burst of stage 4 sends the new version back. `failing`: the failing units of stage 3, which
 * are the 7 days before, and of stage 4; the days have the traffic of the units. */
function burstOf(kernel, context, next, pattern, failing, factors) {
  const { tenants } = context;
  const chain = leastByDay(kernel);
  let sent = false;
  for (const [i, days] of factors.entries()) {
    let leftNew = failing[i].new;
    let leftOld = failing[i].old;
    let weight = days.reduce((sum, factor) => sum + factor, 0);
    for (const [d, factor] of days.entries()) {
      const least = chain.next();
      const part = d === days.length - 1 ? 1 : factor / weight;
      weight -= factor;
      const ofDay = binomialAt(part);
      const newToday = ofDay(next, leftNew);
      const oldToday = ofDay(next, leftOld);
      leftNew -= newToday;
      leftOld -= oldToday;
      const all = placeUnits(next, newToday + oldToday, pattern, tenants);
      const highest = highestOf(all, tenants);
      let burst = false;
      // The worst 10 minutes of the version in use are at most those of all versions together.
      if (i === 1 && highest >= least) {
        let left = all;
        let news = newToday;
        const kept = keepUnits(all, () => {
          const isNew = next() * left < news;
          left--;
          if (isNew) news--;
          return isNew;
        });
        burst = sentBackByBurst(kernel, 4, highestOf(kept, tenants), least);
      }
      sent ||= burst;
      chain.add({ highest, mean: 0, burst });
    }
  }
  return sent;
}

/** The trials `from` to `to` of one cell. */
export function runTrials(kernel, job) {
  const context = contextOf(kernel);
  const sum = { n: 0, asked: 0 };
  for (const cause of CAUSES) sum[cause] = 0;
  for (let index = job.from; index < job.to; index++) {
    const next = mulberry32(seedOf(job.seed, 1, job.cell, index));
    const answer = trial(kernel, context, job, next, index);
    sum.n++;
    sum.asked += answer.asked;
    let any = false;
    for (const cause of CAUSES) {
      if (cause !== 'all' && answer[cause]) {
        sum[cause]++;
        any = true;
      }
    }
    if (any) sum.all++;
  }
  return sum;
}
