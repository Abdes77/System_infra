// Runs of one drawing of KTB5 (rows.mjs): units are drawn one by one with real chance, their totals are kept as a caller
// keeps them, and `verdictOf` is asked at every look. Run `i` of a drawing draws the same numbers whoever simulates it.
import { verdictOf } from '../../../packages/experiment-rules/src/index.ts';
import { halfBound } from './half-bound.mjs';
import { cutsOf, Draws, TWO_32 } from './random.mjs';
import { SEED, trueMeans } from './rows.mjs';

export const FAULTS = { 'half-bound': halfBound };

const TOLERANCE = 0.1;
const MIN_DAYS = 14;
const DAYS = 30;
/** Up to here `often` looks every 20 units, from here on every 100. */
const OFTEN_UNTIL = 20_000;

const emptyTally = () => ({ runs: 0, winners: 0, worse: 0, applied: 0, broken: 0, leadSum: 0 });
const emptyTotal = () => ({ n: 0, sum: 0, squares: 0, hits: 0 });

/** The units at the next look. */
export function nextLook({ looks, units }, now) {
  if (looks === 'end') return units;
  if (looks === 'doubling') return now === 0 ? 200 : now * 2;
  return now + (now < OFTEN_UNTIL ? 20 : 100);
}

/** The units of one stage: how many each version got, and their results. */
class Stage {
  constructor(drawing, shares, draws) {
    const { goal, lift, topPays, guards } = drawing;
    const keys = Object.keys(shares);
    const weights = keys.reduce((sum, key) => sum + shares[key], 0);
    this.draws = draws;
    this.keys = keys;
    // One number per unit says both its version and whether it is a hit: places 2v (hit) and 2v + 1 (none).
    this.ends = new Float64Array(keys.length * 2);
    this.counts = new Float64Array(keys.length * 2);
    let end = 0;
    keys.forEach((key, version) => {
      const part = (shares[key] / weights) * TWO_32;
      this.ends[2 * version] = end + part * goal.rate * (key === 'a' ? 1 : lift);
      end += part;
      this.ends[2 * version + 1] = end;
    });
    this.ends[this.ends.length - 1] = TWO_32;
    this.isAmount = goal.measure === 'amount';
    this.sigma = goal.sigma ?? 0;
    this.caps = cutsOf(this.sigma);
    this.topPays = topPays;
    // Per version: the sum and the squares of the cut amounts, then of those cut later.
    this.sums = new Float64Array(keys.length * 4);
    this.guardEnds = Float64Array.from(guards, ({ rate }) => rate * TWO_32);
    this.guardHits = new Float64Array(keys.length * guards.length);

    const totals = () => Object.fromEntries(keys.map((key) => [key, emptyTotal()]));
    this.stage = { shares, totals: totals() };
    this.uncut = { shares, totals: totals() };
    this.guards = guards.map(() => ({ shares, totals: totals() }));
  }

  /** Forgets every unit. */
  clear() {
    this.counts.fill(0);
    this.sums.fill(0);
    this.guardHits.fill(0);
  }

  draw(units) {
    if (this.isAmount) this.#drawAmounts(units);
    else if (this.guardEnds.length > 0) this.#drawWithGuards(units);
    else this.#drawShares(units);
    this.#total();
  }

  #drawShares(units) {
    const { draws, ends, counts } = this;
    const { numbers } = draws;
    for (let left = units; left > 0; ) {
      if (draws.at === numbers.length) draws.refill();
      const from = draws.at;
      const to = Math.min(numbers.length, from + left);
      for (let i = from; i < to; i += 1) {
        const number = numbers[i];
        let place = 0;
        while (number >= ends[place]) place += 1;
        counts[place] += 1;
      }
      draws.at = to;
      left -= to - from;
    }
  }

  #drawWithGuards(units) {
    const { draws, ends, counts, guardEnds, guardHits } = this;
    const guards = guardEnds.length;
    for (let i = 0; i < units; i += 1) {
      const number = draws.next();
      let place = 0;
      while (number >= ends[place]) place += 1;
      counts[place] += 1;
      const first = (place >> 1) * guards;
      for (let guard = 0; guard < guards; guard += 1) {
        if (draws.next() < guardEnds[guard]) guardHits[first + guard] += 1;
      }
    }
  }

  #drawAmounts(units) {
    const { draws, ends, counts, sums, sigma, topPays } = this;
    const { cut, uncut } = this.caps;
    for (let i = 0; i < units; i += 1) {
      const number = draws.next();
      let place = 0;
      while (number >= ends[place]) place += 1;
      counts[place] += 1;
      if (place % 2 === 1) continue;
      let value = Math.exp(sigma * draws.normal());
      if (place > 0 && value > cut) value *= topPays;
      const first = place * 2;
      const low = Math.min(value, cut);
      const high = Math.min(value, uncut);
      sums[first] += low;
      sums[first + 1] += low * low;
      sums[first + 2] += high;
      sums[first + 3] += high * high;
    }
  }

  /** Writes what was drawn into the totals `verdictOf` reads. */
  #total() {
    const { counts, sums, guardHits, isAmount } = this;
    for (let version = 0; version < this.keys.length; version += 1) {
      const key = this.keys[version];
      const hits = counts[2 * version];
      const n = hits + counts[2 * version + 1];
      const at = 4 * version;
      write(
        this.stage.totals[key],
        n,
        hits,
        isAmount ? sums[at] : hits,
        isAmount ? sums[at + 1] : hits,
      );
      if (isAmount) write(this.uncut.totals[key], n, hits, sums[at + 2], sums[at + 3]);
      for (let guard = 0; guard < this.guards.length; guard += 1) {
        const guardHit = guardHits[version * this.guards.length + guard];
        write(this.guards[guard].totals[key], n, guardHit, guardHit, guardHit);
      }
    }
  }
}

function write(total, n, hits, sum, squares) {
  total.n = n;
  total.hits = hits;
  total.sum = sum;
  total.squares = squares;
}

const shareGoal = (rate, better) => ({
  measure: 'share',
  better,
  baseline: rate,
  tolerance: TOLERANCE,
  uncutBaseline: null,
});

/** One who judges a run: its question, asked again at every look, and what it said so far. */
function judgeOf(drawing, { factor }, begun) {
  const { goal, guards, split } = drawing;
  const { baseline, uncutBaseline } = trueMeans(goal);
  const isAmount = goal.measure === 'amount';
  const input = {
    goal: {
      measure: goal.measure,
      better: 'more',
      baseline: baseline * factor,
      tolerance: TOLERANCE,
      uncutBaseline: isAmount ? uncutBaseline * factor : null,
    },
    guards: guards.map(({ rate, better }, guard) => ({
      goal: shareGoal(rate, better),
      stages: begun.guards[guard],
    })),
    stages: begun.stages,
    challengers: [],
    uncut: isAmount ? begun.uncut : undefined,
    drawnCounts: begun.drawnCounts,
    days: DAYS,
    minDays: MIN_DAYS,
    complete: false,
    watching: split.watching === true,
  };
  return { input, isOpen: false, isWorse: false };
}

/** Takes one verdict into the tally. A run ends when a winner is named or nobody is left. */
function take(judge, verdict, tally, isLead) {
  if (isLead) {
    tally.leadSum += verdict.leads.b.lead;
    return;
  }
  if (verdict.state === 'broken') {
    tally.broken += 1;
    judge.isOpen = false;
    return;
  }
  if (verdict.drop.length > 0) {
    if (!judge.isWorse) tally.worse += 1;
    judge.isWorse = true;
    const { input } = judge;
    input.challengers = input.challengers.filter(
      (key) => !verdict.drop.some((dropped) => dropped.key === key),
    );
    if (input.challengers.length === 0) judge.isOpen = false;
  }
  if (verdict.state === 'winner') {
    tally.winners += 1;
    if (!verdict.leadsDiffer) tally.applied += 1;
    judge.isOpen = false;
  }
}

/** The runs `from` to `to` − 1 of a drawing; one tally for each of its judges. */
export function simulate(drawing, from, to, fault = null) {
  const judgeRun = fault === null ? verdictOf : FAULTS[fault](verdictOf);
  const draws = new Draws();
  const stages = drawing.split.stages.map(({ shares }) => new Stage(drawing, shares, draws));
  // What is there of the stages begun so far; the judges read these lists.
  const begun = {
    stages: [],
    uncut: [],
    guards: drawing.guards.map(() => []),
    drawnCounts: [],
  };
  const judges = drawing.judges.map((judge) => judgeOf(drawing, judge, begun));
  const tallies = judges.map(emptyTally);
  const challengers = stages[0].keys.filter((key) => key !== 'a');
  const isLead = drawing.looks === 'end';
  const asksSplit = drawing.looks === 'doubling';

  for (let run = from; run < to; run += 1) {
    draws.restart(SEED, drawing.stream, run);
    for (const list of [begun.stages, begun.uncut, begun.drawnCounts, ...begun.guards]) {
      list.length = 0;
    }
    let open = 0;
    judges.forEach((judge, i) => {
      judge.isOpen = run < drawing.judges[i].runs;
      judge.isWorse = false;
      judge.input.challengers = challengers;
      if (judge.isOpen) {
        open += 1;
        tallies[i].runs += 1;
      }
    });

    let current = null;
    for (let units = 0; units < drawing.units && open > 0; ) {
      if (drawing.split.stages[begun.stages.length]?.from === units) {
        current = stages[begun.stages.length];
        current.clear();
        begun.stages.push(current.stage);
        begun.uncut.push(current.uncut);
        begun.guards.forEach((list, guard) => {
          list.push(current.guards[guard]);
        });
      }
      const look = nextLook(drawing, units);
      current.draw(look - units);
      units = look;
      if (asksSplit) {
        const { shares, totals } = current.stage;
        const counts = Object.fromEntries(current.keys.map((key) => [key, totals[key].n]));
        begun.drawnCounts.push({ shares, counts });
      }
      for (let i = 0; i < judges.length; i += 1) {
        const judge = judges[i];
        if (!judge.isOpen) continue;
        take(judge, judgeRun(judge.input), tallies[i], isLead);
        if (!judge.isOpen) open -= 1;
      }
    }
  }
  return tallies;
}
