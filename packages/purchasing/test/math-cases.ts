// Fixed cases of `math.ts` (design part 17, section 4.1). Each expected value is derived by hand.
// `basics-run.ts` runs every case in happy-dom and in node.

/** One fixed case: `fn` is a function exported by `../src/index.ts`, called with `args`. */
export type BasicsCase = {
  why: string;
  fn: string;
  args: readonly unknown[];
  expected: { value: unknown } | { throws: 'too_precise' | 'out_of_range' | 'not_a_number' };
};

export const MATH_CASES: readonly BasicsCase[] = [
  // roundDiv: half away from zero for every sign.
  {
    why: 'roundDiv 5/2 is an exact half, rounded up to 3',
    fn: 'roundDiv',
    args: [5n, 2n],
    expected: { value: 3n },
  },
  {
    why: 'roundDiv -5/2 is an exact half, rounded away from zero to -3',
    fn: 'roundDiv',
    args: [-5n, 2n],
    expected: { value: -3n },
  },
  {
    why: 'roundDiv 5/-2 with a negative divisor is -3',
    fn: 'roundDiv',
    args: [5n, -2n],
    expected: { value: -3n },
  },
  {
    why: 'roundDiv -5/-2 with both negative is 3',
    fn: 'roundDiv',
    args: [-5n, -2n],
    expected: { value: 3n },
  },
  {
    why: 'roundDiv 7/3 (2.33) rounds down to 2',
    fn: 'roundDiv',
    args: [7n, 3n],
    expected: { value: 2n },
  },
  {
    why: 'roundDiv 8/3 (2.67) rounds up to 3',
    fn: 'roundDiv',
    args: [8n, 3n],
    expected: { value: 3n },
  },
  {
    why: 'roundDiv -8/3 (-2.67) rounds to -3',
    fn: 'roundDiv',
    args: [-8n, 3n],
    expected: { value: -3n },
  },
  {
    why: 'roundDiv -1/3 (-0.33) rounds to 0',
    fn: 'roundDiv',
    args: [-1n, 3n],
    expected: { value: 0n },
  },
  { why: 'roundDiv 0/7 is 0', fn: 'roundDiv', args: [0n, 7n], expected: { value: 0n } },
  {
    why: 'roundDiv -3/2 (-1.5) rounds to -2',
    fn: 'roundDiv',
    args: [-3n, 2n],
    expected: { value: -2n },
  },
  {
    why: 'roundDiv (10^24 + 1)/2 stays exact beyond Number',
    fn: 'roundDiv',
    args: [1_000_000_000_000_000_000_000_001n, 2n],
    expected: { value: 500_000_000_000_000_000_000_001n },
  },
  {
    why: 'roundDiv by 0 is out_of_range',
    fn: 'roundDiv',
    args: [1n, 0n],
    expected: { throws: 'out_of_range' },
  },
  // parsePercent: value × 10^4, range before precision.
  {
    why: "parsePercent '12.5' is 125000n",
    fn: 'parsePercent',
    args: ['12.5'],
    expected: { value: 125_000n },
  },
  { why: "parsePercent '0' is 0n", fn: 'parsePercent', args: ['0'], expected: { value: 0n } },
  {
    why: "parsePercent '100' is 1000000n",
    fn: 'parsePercent',
    args: ['100'],
    expected: { value: 1_000_000n },
  },
  {
    why: "parsePercent '12.50000' ignores trailing zeros",
    fn: 'parsePercent',
    args: ['12.50000'],
    expected: { value: 125_000n },
  },
  {
    why: "parsePercent '0.0001' is the smallest step, 1n",
    fn: 'parsePercent',
    args: ['0.0001'],
    expected: { value: 1n },
  },
  {
    why: "parsePercent '007' allows leading zeros",
    fn: 'parsePercent',
    args: ['007'],
    expected: { value: 70_000n },
  },
  { why: "parsePercent '-0' is 0", fn: 'parsePercent', args: ['-0'], expected: { value: 0n } },
  {
    why: "parsePercent '100.0000' is 100",
    fn: 'parsePercent',
    args: ['100.0000'],
    expected: { value: 1_000_000n },
  },
  {
    why: "parsePercent '12.34567' has five decimals: too_precise",
    fn: 'parsePercent',
    args: ['12.34567'],
    expected: { throws: 'too_precise' },
  },
  {
    why: "parsePercent '99.99995' is too_precise",
    fn: 'parsePercent',
    args: ['99.99995'],
    expected: { throws: 'too_precise' },
  },
  {
    why: "parsePercent '100.00001' is out_of_range before too_precise",
    fn: 'parsePercent',
    args: ['100.00001'],
    expected: { throws: 'out_of_range' },
  },
  {
    why: "parsePercent '101' is out_of_range",
    fn: 'parsePercent',
    args: ['101'],
    expected: { throws: 'out_of_range' },
  },
  {
    why: "parsePercent '-1' is out_of_range",
    fn: 'parsePercent',
    args: ['-1'],
    expected: { throws: 'out_of_range' },
  },
  {
    why: "parsePercent '-0.00001' is below 0: out_of_range",
    fn: 'parsePercent',
    args: ['-0.00001'],
    expected: { throws: 'out_of_range' },
  },
  {
    why: "parsePercent '1e2' (an exponent) is not_a_number",
    fn: 'parsePercent',
    args: ['1e2'],
    expected: { throws: 'not_a_number' },
  },
  {
    why: "parsePercent '.5' (no integer part) is not_a_number",
    fn: 'parsePercent',
    args: ['.5'],
    expected: { throws: 'not_a_number' },
  },
  {
    why: "parsePercent '5.' (a lone point) is not_a_number",
    fn: 'parsePercent',
    args: ['5.'],
    expected: { throws: 'not_a_number' },
  },
  {
    why: "parsePercent '+5' is not_a_number",
    fn: 'parsePercent',
    args: ['+5'],
    expected: { throws: 'not_a_number' },
  },
  {
    why: "parsePercent ' 5' with a space is not_a_number",
    fn: 'parsePercent',
    args: [' 5'],
    expected: { throws: 'not_a_number' },
  },
  {
    why: 'parsePercent of an empty text is not_a_number',
    fn: 'parsePercent',
    args: [''],
    expected: { throws: 'not_a_number' },
  },
  {
    why: 'parsePercent of the number 5 is not_a_number',
    fn: 'parsePercent',
    args: [5],
    expected: { throws: 'not_a_number' },
  },
  // applyPercent: roundDiv(amount × p, 10^6).
  {
    why: "applyPercent 1000 at '25' is 250",
    fn: 'applyPercent',
    args: [1000n, '25'],
    expected: { value: 250n },
  },
  {
    why: "applyPercent 333 at '12.5' (41.625) is 42",
    fn: 'applyPercent',
    args: [333n, '12.5'],
    expected: { value: 42n },
  },
  {
    why: "applyPercent -333 at '12.5' (-41.625) is -42",
    fn: 'applyPercent',
    args: [-333n, '12.5'],
    expected: { value: -42n },
  },
  {
    why: "applyPercent 2 at '25' (an exact half 0.5) is 1",
    fn: 'applyPercent',
    args: [2n, '25'],
    expected: { value: 1n },
  },
  {
    why: "applyPercent -2 at '25' (-0.5) is -1",
    fn: 'applyPercent',
    args: [-2n, '25'],
    expected: { value: -1n },
  },
  {
    why: "applyPercent 10 at '0.0001' (0.00001) is 0",
    fn: 'applyPercent',
    args: [10n, '0.0001'],
    expected: { value: 0n },
  },
  {
    why: "applyPercent 12345 at '100' is 12345",
    fn: 'applyPercent',
    args: [12_345n, '100'],
    expected: { value: 12_345n },
  },
  {
    why: "applyPercent of 'x' is not_a_number",
    fn: 'applyPercent',
    args: [1n, 'x'],
    expected: { throws: 'not_a_number' },
  },
  {
    why: "applyPercent at '12.34567' is too_precise",
    fn: 'applyPercent',
    args: [1n, '12.34567'],
    expected: { throws: 'too_precise' },
  },
  {
    why: "applyPercent at '150' is out_of_range",
    fn: 'applyPercent',
    args: [1n, '150'],
    expected: { throws: 'out_of_range' },
  },
];
