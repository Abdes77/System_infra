// The model of KIMP51, "nothing lost": seeded histories of one record with four fields, in which a
// person works here, the source changes, runs come and go, bases are lost and questions are
// answered. It keeps what really happened in plain values and judges every answer of the decider
// by them. The decider is an argument; of the code under test only `fieldHash` is called, for the
// bases a history starts with.
import { isDeepStrictEqual } from 'node:util';
import { fieldHash } from '../../../src/intake/decide/fields.ts';
import type { FieldAnswer, FieldFacts, Stored } from '../../../src/intake/decide/types.ts';
import { int, pick, random } from './fixtures/random.ts';

export type Decide = (projectId: string, f: FieldFacts) => FieldAnswer;

export interface HistoryOptions {
  seed: number;
  histories: number;
  /** `first`: every field starts as a first match; `any`: half of them, the others as created. */
  start: 'any' | 'first';
  /** Nobody types or empties anything here, and every field starts as created by the import. */
  nobodyHere?: boolean;
}

interface Counts {
  /** Takes over a person's value that neither the plan nor a person allowed. */
  losses: number;
  /** Fields that differ at the end of a history without a reason. */
  unexplained: number;
  takes: number;
  asks: number;
  /** Asks about a field nobody touched, whose base was always known and that was never read empty
   * while it was required: a person is asked for nothing. */
  groundless: number;
  /** Asks about a field nobody touched, only because its base was lost or never known. */
  askedAfterLostBase: number;
  /** Takes by a person's decision `source`. */
  decided: number;
  /** Line 8, the one exemption: a person emptied the field, its base is not known, and the source
   * filled it again. */
  refilled: number;
  /** Of `refilled`, those where the person had just decided `here`. */
  refilledAfterHere: number;
  /** Fields equal after a run that differed before it. */
  settled: number;
}
export interface Played extends Counts {
  /** What happened to the first field of each kind, line by line; empty when there is none. */
  firstLoss: string;
  firstUnexplained: string;
  firstGroundless: string;
}

/** The values a field of one type takes: few, so that both sides often meet and come back. */
const KINDS: readonly (readonly Stored[])[] = [
  ['Anna Visser', 'Anna de Boer', 'ليلى الحمداني', 'null'],
  [0, 7, 12.5, -3],
  [true, false],
  [
    { amount: 1050, currency: 'EUR' },
    { amount: 1050, currency: 'USD' },
    { amount: 0, currency: 'EUR' },
  ],
  [['red', 'blue'], ['blue', 'red'], ['red']],
];
const PROJECT = 'project-1';
const FIELDS = 4;

/** One field: both sides, what a link keeps, and what really happened. */
interface Field {
  id: string;
  kind: readonly Stored[];
  required: boolean;
  there: Stored;
  here: Stored;
  /** What the decider answered last, handed back to it. */
  base: string | null;
  /** The source's value at the last run that read the field and did not ask. */
  seen: { value: Stored } | null;
  /** The value here is a person's. */
  touched: boolean;
  /** Whether a base is known now. */
  known: boolean;
  /** The base was lost or never known since the sides last met. */
  lost: boolean;
  /** Required and read empty since the sides last met. */
  readEmpty: boolean;
  /** The last run could not read it. */
  unread: boolean;
  /** A question waits for an answer. */
  open: boolean;
  /** The answer, for the next run that reads the field. */
  decision: 'source' | 'here' | null;
}

const equal = (a: Stored, b: Stored) => isDeepStrictEqual(a, b);

/** The same value built anew, money with its members in either order. */
function anew(next: () => number, value: Stored): Stored {
  if (value === null || typeof value !== 'object') return value;
  if (!('currency' in value)) return [...value];
  const { amount, currency } = value;
  return next() < 0.5 ? { amount, currency } : { currency, amount };
}

/** A value other than `now`, or none at all. */
function another(next: () => number, kind: readonly Stored[], now: Stored): Stored {
  if (now !== null && next() < 0.3) return null;
  const others = kind.filter((value) => !equal(value, now));
  return anew(next, pick(next, others));
}

function begin(next: () => number, i: number, { start, nobodyHere }: HistoryOptions): Field {
  const id = `field-${i + 1}`;
  const kind = pick(next, KINDS);
  const required = next() < 0.3;
  const there = next() < 0.2 ? null : anew(next, pick(next, kind));
  const plain = { id, kind, required, there, readEmpty: false, unread: false, open: false };
  if (!nobodyHere && (start === 'first' || next() < 0.5)) {
    const here = next() < 0.2 ? null : anew(next, pick(next, kind));
    const touched = here !== null;
    const unknown = { base: null, seen: null, known: false, lost: true };
    return { ...plain, ...unknown, here, touched, decision: null };
  }
  const base = fieldHash(PROJECT, id, there);
  const agreed = { base, seen: { value: there }, known: true, lost: false };
  return { ...plain, ...agreed, here: anew(next, there), touched: false, decision: null };
}

/** One field in one run: asks the decider, judges its answer and does what it says. */
function runField(
  decide: Decide,
  next: () => number,
  f: Field,
  count: Counts,
  say: Say | null,
): void {
  f.unread = next() < 0.1;
  const wins = f.unread ? null : f.decision;
  const answer = decide(PROJECT, {
    fieldId: f.id,
    required: f.required,
    wins,
    source: f.unread ? { read: false } : { read: true, value: f.there },
    here: f.here,
    base: f.base,
  });
  const { does } = answer;
  say?.(f, `run${f.unread ? ', not read' : ''}${wins ? `, decided ${wins}` : ''}: ${does}`);
  f.base = answer.base;
  if (f.unread) return;
  f.decision = null;

  const differed = !equal(f.here, f.there);
  if (does === 'take') {
    count.takes++;
    if (differed) judgeTake(f, wins, count, say);
    f.here = anew(next, f.there);
  }
  if (does === 'ask') {
    count.asks++;
    if (!f.touched && !f.readEmpty) {
      if (f.lost) count.askedAfterLostBase++;
      else {
        count.groundless++;
        say?.(f, GROUNDLESS);
      }
    }
  } else {
    f.seen = { value: f.there };
    f.known = true;
  }
  f.open = does === 'ask';
  if (does === 'take' || !differed) {
    f.touched = false;
    f.lost = false;
    f.readEmpty = false;
  } else if (f.required && f.there === null) f.readEmpty = true;
  if (differed && equal(f.here, f.there)) count.settled++;
}

/** Whether a take over another value lost something. */
function judgeTake(f: Field, wins: Field['decision'], count: Counts, say: Say | null): void {
  if (wins === 'source') {
    count.decided++;
    return;
  }
  const personal = f.touched && !(f.seen !== null && equal(f.here, f.seen.value));
  if (!personal && wins !== 'here') return;
  if (f.touched && f.here === null && !f.known) {
    count.refilled++;
    if (wins === 'here') count.refilledAfterHere++;
    return;
  }
  count.losses++;
  say?.(f, LOSS);
}

type Say = (f: Field, what: string) => void;
const LOSS = 'LOSS: a value typed or emptied here was overwritten';
const UNEXPLAINED = 'UNEXPLAINED: the sides differ at the end and nothing says why';
const GROUNDLESS = 'GROUNDLESS: a person is asked although nothing happened here';

/** One history; the same seed plays the same one. */
function play(
  decide: Decide,
  seed: number,
  options: HistoryOptions,
  count: Counts,
  say: Say | null,
): void {
  const next = random(seed);
  const fields = Array.from({ length: FIELDS }, (_, i) => begin(next, i, options));
  for (const f of fields) {
    say?.(f, `${f.known ? 'created' : 'first match'}${f.required ? ', required' : ''}`);
  }
  const run = () => {
    for (const f of fields) runField(decide, next, f, count, say);
  };
  for (let steps = int(next, 8, 32); steps > 0; steps--) {
    const what = next();
    const f = pick(next, fields);
    if (what < 0.25) run();
    else if (what < 0.5) {
      f.there = another(next, f.kind, f.there);
      say?.(f, 'the source changes it');
    } else if (what < 0.7) {
      if (options.nobodyHere) continue;
      f.here = another(next, f.kind, f.here);
      f.touched = true;
      // The question the decision answered is gone.
      f.open = false;
      f.decision = null;
      say?.(f, f.here === null ? 'a person empties it' : 'a person types');
    } else if (what < 0.8) {
      f.base = null;
      f.known = false;
      f.lost = true;
      say?.(f, 'the base is lost');
    } else {
      const asked = fields.filter((x) => x.open);
      if (asked.length === 0) continue;
      const answered = pick(next, asked);
      answered.decision = pick(next, ['source', 'here'] as const);
      say?.(answered, `a person decides ${answered.decision}`);
    }
  }
  run();
  for (const f of fields) {
    if (equal(f.here, f.there) || f.touched || f.lost || f.unread || f.readEmpty) continue;
    count.unexplained++;
    say?.(f, UNEXPLAINED);
  }
}

const none = (): Counts => ({
  ...{ losses: 0, unexplained: 0, takes: 0, asks: 0, groundless: 0, askedAfterLostBase: 0 },
  ...{ decided: 0, refilled: 0, refilledAfterHere: 0, settled: 0 },
});

/** Plays one history again and tells what happened to the field that has the problem. */
function tell(decide: Decide, seed: number, options: HistoryOptions, problem: string): string {
  const lines: { id: string; what: string; text: string }[] = [];
  play(decide, seed, options, none(), ({ id, here, there }, what) => {
    const text = `${what} (here ${JSON.stringify(here)}, source ${JSON.stringify(there)})`;
    lines.push({ id, what, text });
  });
  const at = lines.findIndex((l) => l.what === problem);
  const story = lines.slice(0, at + 1).filter((l) => l.id === lines[at]?.id);
  return [`history ${seed}, ${lines[at]?.id}`, ...story.map((l) => l.text)].join('\n  ');
}

export function playHistories(decide: Decide, options: HistoryOptions): Played {
  const count = none();
  const seeds = random(options.seed);
  const first = { losses: '', unexplained: '', groundless: '' };
  const problems = { losses: LOSS, unexplained: UNEXPLAINED, groundless: GROUNDLESS };
  for (let i = 0; i < options.histories; i++) {
    const seed = int(seeds, 0, 2 ** 32 - 1);
    play(decide, seed, options, count, null);
    for (const kind of ['losses', 'unexplained', 'groundless'] as const) {
      if (count[kind] > 0 && first[kind] === '') {
        first[kind] = tell(decide, seed, options, problems[kind]);
      }
    }
  }
  return {
    ...count,
    firstLoss: first.losses,
    firstUnexplained: first.unexplained,
    firstGroundless: first.groundless,
  };
}
