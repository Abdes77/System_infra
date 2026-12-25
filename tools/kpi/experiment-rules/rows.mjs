// The rows of KTB5: what is drawn, how often, how it is judged, and the limit of every figure. Fixed before the first
// reading (autobuild/archive/TAB7/steps/TAB7S06a.md): no row, number of runs, limit or seed is changed to get a pass.
import { cutMeans } from './random.mjs';

export const SEED = 4307;

/**
 * The figures of each kind of row. `count` names the counter of the simulation; `max` and `min` are in hundredths of a
 * per cent of the runs, `off` in hundredths of a per cent of the true lead. A kind without any of them has no limit.
 * `short` names the kind in autobuild/kpi.json and the log.
 */
export const KINDS = {
  equal: {
    title: 'Equal versions',
    short: 'equal',
    figures: [
      { what: 'wrong winner', count: 'winners', max: 350 },
      { what: 'wrongly worse', count: 'worse', max: 350 },
    ],
  },
  baseline: {
    title: 'Equal versions, baseline half or double the truth',
    short: 'baseline half or double',
    figures: [
      { what: 'wrong winner', count: 'winners', max: 350 },
      { what: 'wrongly worse', count: 'worse', max: 350 },
    ],
  },
  guards: {
    title: 'Equal versions with three guard goals',
    short: 'with guard goals',
    figures: [{ what: 'dropped by any goal', count: 'worse', max: 375 }],
  },
  guardsMore: {
    title: 'Equal versions with three guard goals of which more is better (no limit, shown only)',
    short: 'guard goals all "more is better" (no limit)',
    figures: [{ what: 'dropped by any goal', count: 'worse' }],
  },
  better: {
    title: 'Half again as good',
    short: 'half again as good',
    figures: [{ what: 'found', count: 'winners', min: 9500 }],
  },
  split: {
    title: 'A sound split',
    short: 'sound split',
    figures: [{ what: 'called broken', count: 'broken', max: 50 }],
  },
  lead: {
    title: 'The lead shown, true lead +50 %',
    short: 'lead shown',
    figures: [{ what: 'lead shown', count: 'leadSum', off: 200 }],
  },
  tenth: {
    title: 'Largest tenth pays 40 % less, 10 % more payers: limit of the method, not a pass of it',
    short: 'largest tenth pays less (limit of the method, not a pass of it)',
    // `max` by sigma.
    figures: [
      { what: 'winner', count: 'winners', max: { 1: 1600, 1.5: 830, 2: 620 } },
      { what: 'apply', count: 'applied', max: { 1: 890, 1.5: 280, 2: 260 } },
    ],
  },
};

const even = (name, shares) => ({ name, stages: [{ from: 0, shares }] });
const HALF = even('50/50', { a: 50, b: 50 });
const FIFTH = even('80/20', { a: 80, b: 20 });
const TWENTIETH = even('95/5', { a: 95, b: 5 });
const FOUR = even('four versions', { a: 25, b: 25, c: 25, d: 25 });
const GROWING = {
  name: 'growing',
  stages: [
    { from: 0, shares: { a: 95, b: 5 } },
    { from: 1000, shares: { a: 85, b: 15 } },
    { from: 4000, shares: { a: 50, b: 50 } },
  ],
};
const WATCHING = { ...even('watching 10/90', { a: 10, b: 90 }), watching: true };

const percent = (rate) => `${Math.round(rate * 100)} %`;
/** `rate`: the part of the units of `a` with a hit (measure `share`) or that pay (measure `amount`). */
const share = (rate) => ({ measure: 'share', rate, name: `share of ${percent(rate)}` });
const amount = (sigma, rate) => ({
  measure: 'amount',
  rate,
  sigma,
  name: `amounts sigma ${sigma}, ${percent(rate)} not zero`,
});
const SHARES = [0.02, 0.05, 0.2, 0.5, 0.8].map(share);
const AMOUNTS = [amount(1, 0.1), amount(1, 0.3), amount(2, 0.1), amount(2, 0.3)];

const guards = (better) => [
  { rate: 0.02, better },
  { rate: 0.05, better },
  { rate: 0.2, better: 'more' },
];

/**
 * One drawing: units given out by `split`, with results of `goal`; the challengers get `lift` times as many hits, and
 * with `topPays` that part of what a payer above the 90th percentile pays. `looks`: `often` (every 20 units, after 20,000 every
 * 100), `doubling` (200, 400, 800 …) or `end`. `judges`: who judges these same totals, each its own row, with
 * `factor` times the true baseline, in the first `runs` runs.
 */
const drawing = (kind, goal, split, units, runs, more = {}) => ({
  goal,
  split,
  units,
  looks: 'often',
  lift: 1,
  topPays: 1,
  guards: [],
  judges: [{ kind, name: `${goal.name}, ${split.name}`, factor: 1, runs }],
  ...more,
});

function equalRows() {
  const drawings = [];
  for (const goal of [...SHARES, ...AMOUNTS]) {
    for (const split of [HALF, FIFTH, GROWING, FOUR, WATCHING]) {
      const one = drawing('equal', goal, split, 20_000, 3000);
      if (split === HALF || split === FIFTH) {
        const row = { kind: 'baseline', runs: 3000 };
        one.judges.push({ ...row, name: `${one.judges[0].name}, baseline half`, factor: 0.5 });
        // The double of 50 and 80 % is no share.
        if (goal.measure === 'amount' || goal.rate < 0.5) {
          const isRare = goal.measure === 'share' && goal.rate < 0.2 && split === FIFTH;
          const runs = isRare ? 12_000 : 3000;
          one.judges.push({
            kind: 'baseline',
            runs,
            name: `${one.judges[0].name}, baseline double`,
            factor: 2,
          });
        }
      }
      drawings.push(one);
    }
  }
  return drawings;
}

function guardRows() {
  const goals = [share(0.05), share(0.2)];
  const limited = goals.flatMap((goal) => [
    drawing('guards', goal, HALF, 20_000, 3000, { guards: guards('less') }),
    drawing('guards', goal, FIFTH, 20_000, 12_000, { guards: guards('less') }),
  ]);
  const shown = goals.map((goal) =>
    drawing('guardsMore', goal, FIFTH, 20_000, 3000, { guards: guards('more') }),
  );
  return [...limited, ...shown];
}

const betterRows = () =>
  [share(0.05), share(0.2), ...AMOUNTS].flatMap((goal) =>
    [HALF, FIFTH].map((split) => drawing('better', goal, split, 80_000, 1000, { lift: 1.5 })),
  );

// The results do not matter here: only the counts of the units are judged.
const splitRows = () =>
  [HALF, FIFTH, TWENTIETH, FOUR].map((split) =>
    drawing('split', { ...share(0.2), name: 'units' }, split, 102_400, 3000, { looks: 'doubling' }),
  );

const leadRows = () =>
  [share(0.05), share(0.2), amount(1, 0.1), amount(2, 0.1)].flatMap((goal) =>
    [HALF, FIFTH, TWENTIETH].map((split) =>
      drawing('lead', goal, split, 40_000, 4000, { lift: 1.5, looks: 'end' }),
    ),
  );

const tenthRows = () =>
  [1, 1.5, 2].map((sigma) =>
    drawing('tenth', amount(sigma, 0.1), HALF, 120_000, 12_000, { lift: 1.1, topPays: 0.6 }),
  );

/** Every drawing of the reading. `stream` tells its random numbers from those of the others. */
export const DRAWINGS = [
  ...equalRows(),
  ...guardRows(),
  ...betterRows(),
  ...splitRows(),
  ...leadRows(),
  ...tenthRows(),
].map((one, index) => ({ ...one, stream: index + 1 }));

/** The one row of `--fault half-bound`: equal versions, a share of 20 %, 50/50, judged with the true baseline. */
export const FAULT_DRAWINGS = DRAWINGS.filter(
  ({ goal, split, judges }) =>
    judges[0].kind === 'equal' && goal.measure === 'share' && goal.rate === 0.2 && split === HALF,
).map((one) => ({ ...one, judges: one.judges.slice(0, 1) }));

/** A tenth of the runs, for `--quick`. */
export const quick = (drawings) =>
  drawings.map((one) => ({
    ...one,
    judges: one.judges.map((judge) => ({ ...judge, runs: judge.runs / 10 })),
  }));

/** The true means of version `a`: what the baselines are set to, before `factor`. */
export function trueMeans({ measure, rate, sigma }) {
  if (measure === 'share') return { baseline: rate, uncutBaseline: null };
  const { cut, uncut } = cutMeans(sigma);
  return { baseline: rate * cut, uncutBaseline: rate * uncut };
}

/** How far the challenger of a drawing is really ahead, in the goal's own unit (of the cut amounts). */
export const trueLead = ({ goal, lift }) => (lift - 1) * trueMeans(goal).baseline;
