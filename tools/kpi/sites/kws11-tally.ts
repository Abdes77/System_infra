// KWS11 (./kws11.mjs): the counts of a run, each of which has to be 0, and how much there was to
// count: a zero of nothing is none.

/** What is counted, in the words of the target. */
export const COUNTS = {
  cookies: 'cookies beyond the two that are named, or other than they are named',
  unallowed: 'rows or messages without a yes where one is wanted, or of more than was allowed',
  notAsked: 'visitors "not asked" from where the law asks',
  left: 'rows of a visitor left after the withdrawal, but for the proof',
  traces: 'outcomes or steps that say granted without a yes, or name who took it back',
  logs: 'visitors, addresses or answers in the audit log, the events or the log of commands',
  early: 'questions asked again too early, or where nobody has to be asked',
  before: 'requests before anybody touched the question',
  last: 'ends that are not the last answer of the person',
  other: 'rows at another site or company',
  deadlocks: 'deadlocks',
  lost: 'a yes that stands and was not kept, or its page views',
  missing: 'questions that were not asked where the law asks',
  broken: 'answers 5xx and errors',
} as const;
export type Count = keyof typeof COUNTS;

/** What was there to be counted. */
export const FACTS = [
  'visits',
  'pages',
  'messages',
  'stored',
  'visitors',
  'unasked',
  'questions',
  'answers',
  'pressedAgain',
  'withdrawals',
  'searches',
  'outcomes',
  'steps',
  'folds',
  'forgeries',
  'orders',
  'orphans',
  'strays',
  'lateRefusals',
  'races',
  'held',
  'logRows',
] as const;
export type Fact = (typeof FACTS)[number];

/** How many misses are told in words. */
const TOLD = 12;

export class Tally {
  readonly counts = Object.fromEntries(Object.keys(COUNTS).map((key) => [key, 0])) as Record<
    Count,
    number
  >;
  readonly facts = Object.fromEntries(FACTS.map((key) => [key, 0])) as Record<Fact, number>;
  readonly told: string[] = [];

  miss(count: Count, what: string, times = 1): void {
    this.counts[count] += times;
    if (this.told.length < TOLD) this.told.push(`${count}: ${what}`);
  }
  saw(fact: Fact, times = 1): void {
    this.facts[fact] += times;
  }
}
