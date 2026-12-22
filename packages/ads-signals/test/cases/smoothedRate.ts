// The expected answers of `smoothedRate` (spec Q41.202 to Q41.204), checked against `../reference.ts`.
// Its arguments are hits, tries, priorRate and weight.
import type { Case } from './types.ts';

const gives = (name: string, args: unknown[], result: number): Case => ({
  name: `smoothedRate: ${name}`,
  args,
  result,
});
const refuses = (name: string, args: unknown[], path: string): Case => ({
  name: `smoothedRate: ${name}`,
  args,
  throws: `smoothedRate: ${path}`,
});

const ARGUMENTS = ['hits', 'tries', 'priorRate', 'weight'];
const BAD: [name: string, value: unknown][] = [
  ['the last number below 0', -5e-324],
  ['the next number above 10^12', 1000000000000.0001],
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['null', null],
  ['undefined', undefined],
  ['a text', '1'],
];

export const CASES: Case[] = [
  gives('spec row 1', [3, 40, 0.05, 50], 0.061111),
  gives('spec row 2', [0, 0, 0.05, 50], 0.05),
  gives('spec row 3', [0, 0, 0.05, 0], 0.05),
  gives('spec row 4', [7.5, 210, 0.031, 50], 0.034808),
  refuses('spec row 5', [1, Number.NaN, 0, 0], 'tries'),
  refuses('spec row 6', [1, 1, 1, 1e13], 'weight'),

  gives('without a weight the plain share', [3, 40, 0.9, 0], 0.075),
  gives('a small weight', [3, 40, 0.05, 10], 0.07),
  gives('a large weight', [3, 40, 0.05, 1000], 0.050962),
  gives('another prior rate', [3, 40, 0.5, 50], 0.311111),
  gives('no hits', [0, 40, 0.05, 50], 0.027778),
  gives('more hits than tries', [5, 2, 0, 0], 2.5),
  gives('hits and tries in parts', [0.5, 1.5, 0.25, 0.5], 0.3125),
  gives('hits without tries or weight: the prior rate', [5, 0, 0.05, 0], 0.05),
  gives('hits without tries, with a weight', [5, 0, 0.05, 50], 0.15),
  gives('the prior rate alone is rounded too', [0, 0, 2 / 3, 0], 0.666667),
  gives('a prior rate above 1', [0, 0, 3.5, 0], 3.5),
  gives('rounded down to 0', [0, 3, 0.0000004, 0], 0),
  gives('rounded up to the first unit', [2, 3000000, 0, 0], 0.000001),

  // the last accepted values
  gives('hits of 10^12', [1e12, 4, 0, 0], 250000000000),
  gives('tries of 10^12', [5e11, 1e12, 0, 0], 0.5),
  gives('a prior rate of 10^12', [0, 0, 1e12, 0], 1e12),
  gives('a weight of 10^12', [0, 0, 0.25, 1e12], 0.25),
  gives('10^12 everywhere', [1e12, 1e12, 1e12, 1e12], 500000000000.5),

  // a quotient that is not finite (section 2 of the contract, point 1)
  gives('the largest power of 2 that is finite: 1 / 2^-1023', [1, 2 ** -1023, 0, 0], 2 ** 1023),
  refuses('just past the finite numbers: 1 / 2^-1025', [1, 2 ** -1025, 0, 0], 'tries'),
  refuses('the smallest number of tries', [1, 5e-324, 0, 0], 'tries'),
  refuses('the smallest weight without tries', [1, 0, 0, 5e-324], 'tries'),
  gives('the smallest number of tries with a weight', [1, 5e-324, 0, 1], 1),
  gives('the smallest number of hits', [5e-324, 1, 0, 0], 0),

  // 5e-324 × 0.05 is 0 as a double; the weight cancels out all the same.
  gives('the smallest weight alone: the prior rate', [0, 0, 0.05, 5e-324], 0.05),
  gives('the smallest tries and weight: half the prior rate', [0, 5e-324, 0.25, 5e-324], 0.125),

  gives('-0 everywhere', [-0, -0, -0, -0], 0),
  gives('-0 hits', [-0, 5, -0, -0], 0),
  gives('-0 tries and weight', [1, -0, 0.5, -0], 0.5),
  gives('-0 tries, prior rate and hits with a weight', [-0, -0, -0, 5], 0),
  gives('a further argument is ignored', [3, 40, 0.05, 50, 'x'], 0.061111),

  // refusals
  refuses('no argument', [], 'hits'),
  ...ARGUMENTS.flatMap((argument, at) =>
    BAD.map(([name, value]) =>
      refuses(
        `${argument} is ${name}`,
        [3, 40, 0.05, 50].map((good, i) => (i === at ? value : good)),
        argument,
      ),
    ),
  ),
  refuses('hits before tries', [-1, -1, 0, 0], 'hits'),
  refuses('tries before the prior rate', [0, -1, -1, 0], 'tries'),
  refuses('the prior rate before the weight', [0, 0, -1, -1], 'priorRate'),
  refuses('a bad weight before the overflow', [1, 5e-324, 0, -1], 'weight'),
];
