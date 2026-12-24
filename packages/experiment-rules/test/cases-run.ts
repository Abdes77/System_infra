// Compares the frozen cases with the functions of `src`, and the cases with themselves and with `reference.ts`.
// `run-cases.mjs` prints what these functions answer; `cases.test.ts` keeps every `pnpm verify` to it.
//
// A case holds `name`, `why` (section and line of the rules file), `input` and `expect`, beside them:
//   values   lead, verdict: the single values behind the totals, `[[value, how many], …]` per stage and version
//   guards   verdict: the leads by each guard goal, so that a reader sees why a version is dropped
//   figures  split: x, degrees of freedom and chance; verdict of rates: z and difference
//   within   forecast: per member the part of its size by which a figure may differ
//   figures  move: per row of `refusals` of another version than `a` the chance, and whether it is a touch
// The functions of a guard input are data: `drawn` is what `draw` answers, `answers` what `check` answers per
// version. Its `expect` holds the `answer`, how often `draw` was called (`draws`) and, in their order, the
// versions `check` was asked for (`checked`).
// JSON has no word for them, so the texts "NaN" and "Infinity" in an `input` stand for these numbers.
// `expect: { throws: { member, value } }` wants a TypeError that names the function and one of the members
// and does not contain the value.
import { existsSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import {
  errorsOf,
  forecastFigures,
  type Goal,
  leadFigures,
  type RefusalRow,
  rateFigures,
  refusalFigures,
  type Shares,
  type StageValues,
  splitFigures,
  totalOf,
  type Version,
} from './reference.ts';

export interface Case {
  name: string;
  why: string;
  // biome-ignore lint/suspicious/noExplicitAny: an input is data for a function under test; `self` checks its shape.
  input: any;
  // biome-ignore lint/suspicious/noExplicitAny: as `input`.
  expect: any;
  // biome-ignore lint/suspicious/noExplicitAny: as `input`.
  [beside: string]: any;
}
interface Disputed {
  group: string;
  name: string;
  rulesLine: string;
  why: string;
  expect: unknown;
}
export interface Files {
  cases: readonly Case[];
  disputed: readonly Disputed[];
  /** What is wrong with the files as such: missing, unreadable or too few cases. */
  problems: readonly string[];
}
type Functions = Readonly<Record<string, unknown>>;
export interface Outcome {
  total: number;
  agreed: number;
  /** Each says the case, the member, what was expected and what came. */
  disagreements: string[];
  disputed: string[];
}

interface Call {
  name: string;
  args: unknown[];
  /** What is held against `expect` in place of the bare answer. */
  got?: (answer: unknown) => unknown;
}

interface Group {
  /** The exports of `src/index.ts` that the cases call. */
  functions: readonly string[];
  /** How many cases there must be, by kind; a case may count for one kind only. */
  least?: Readonly<Record<string, number>>;
  kindOf?: (c: Case) => string;
  /** Which function a case calls, and with what. */
  call?: (input: Case['input']) => Call;
  /** How far a figure may be from the expected one. */
  allowed?: (expected: number, c: Case) => number;
  /** What is wrong with the case itself: its shape, and its figures against the reference. */
  self?: (c: Case) => string[];
}

const KEYS = ['a', 'b', 'c', 'd'];
const STATES = ['too_early', 'winner', 'no_better', 'no_difference', 'undecided', 'broken'];
const MOST_DISPUTED = 3;

// ---------- comparing ----------

const show = (value: unknown): string =>
  typeof value === 'number' || value === undefined ? String(value) : JSON.stringify(value);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** One line per member that differs: `path: expected …, got …`. */
function differences(
  expected: unknown,
  got: unknown,
  allowed: (expected: number, path: string) => number,
  path = '',
): string[] {
  const differs = [`${path || 'answer'}: expected ${show(expected)}, got ${show(got)}`];
  if (typeof expected === 'number') {
    const agrees = typeof got === 'number' && Math.abs(got - expected) <= allowed(expected, path);
    return agrees ? [] : differs;
  }
  if (!isObject(expected)) return got === expected ? [] : differs;
  if (!isObject(got) || Array.isArray(got) !== Array.isArray(expected)) return differs;
  if (Array.isArray(expected) && (got as unknown as unknown[]).length !== expected.length) {
    return differs;
  }
  return [...new Set([...Object.keys(expected), ...Object.keys(got)])].flatMap((name) =>
    differences(expected[name], got[name], allowed, path ? `${path}.${name}` : name),
  );
}

/** The rule for lead and verdict: a lead near 0 comes from cancellation and has no digits of its own. */
const besideBaseline = (expected: number, c: Case): number =>
  1e-9 * Math.max(Math.abs(expected), c.input.goal?.baseline ?? 0, 1e-3);
const besideSize = (expected: number): number => 1e-9 * Math.max(Math.abs(expected), 1);

/** What is wrong with the error that a refused input gave. */
function refusal(wanted: { member: string[]; value?: string }, name: string, error: unknown) {
  if (!(error instanceof Error) || error.name !== 'TypeError') {
    return [`throws: expected a TypeError, got ${String(error)}`];
  }
  const named = (word: string) => new RegExp(`(^|\\W)${word}(\\W|$)`).test(error.message);
  const lines: string[] = [];
  if (!named(name)) lines.push(`throws: expected the name ${name}, got "${error.message}"`);
  if (!wanted.member.some(named)) {
    lines.push(`throws: expected the member ${wanted.member.join(' or ')}, got "${error.message}"`);
  }
  if (wanted.value !== undefined && error.message.includes(wanted.value)) {
    lines.push(`throws: expected no value in the message, got "${error.message}"`);
  }
  return lines;
}

/** Calls the function of one case and lists what differs from `expect`. */
function runCase(group: Group, functions: Functions, c: Case, expect: Case['expect']): string[] {
  if (!group.call) return ['answer: this group has no way to call its functions'];
  const before = structuredClone(c.input);
  const { name, args, got: seen = (answer: unknown) => answer } = group.call(c.input);
  const fn = functions[name];
  if (typeof fn !== 'function') return [`${name}: expected a function, got ${show(fn)}`];
  let lines: string[];
  try {
    const got = seen(fn(...args));
    lines = expect?.throws
      ? [`throws: expected a TypeError, got ${show(got)}`]
      : differences(expect, got, (figure, path) =>
          c.within?.[path] === undefined
            ? (group.allowed ?? besideSize)(figure, c)
            : c.within[path] * Math.abs(figure),
        );
  } catch (error) {
    lines = expect?.throws
      ? refusal(expect.throws, name, error)
      : [`answer: expected ${show(expect)}, got ${String(error)}`];
  }
  if (!isDeepStrictEqual(c.input, before)) {
    lines.push(`input: expected ${show(before)}, got ${show(c.input)} after the call`);
  }
  return lines;
}

// ---------- the cases themselves ----------

/** Names members of `value` that are missing or not known; a `?` at its end makes a name optional. */
function members(at: string, value: unknown, names: string): string[] {
  if (!isObject(value)) return [`${at}: expected an object, got ${show(value)}`];
  const known = names.split(' ');
  return [
    ...known
      .filter((name) => !name.endsWith('?') && !(name in value))
      .map((name) => `${at}.${name}: missing`),
    ...Object.keys(value)
      .filter((name) => !known.includes(name) && !known.includes(`${name}?`))
      .map((name) => `${at}.${name}: not known`),
  ];
}

const keyed = (at: string, value: unknown): string[] =>
  members(at, value, KEYS.map((key) => `${key}?`).join(' '));
const GOAL = 'measure better baseline tolerance uncutBaseline';
const LEAD = 'units lead low high enough uncutLead';

function throwsShape(expect: Case['expect']): string[] {
  const { member } = expect.throws;
  return [
    ...members('expect', expect, 'throws'),
    ...members('expect.throws', expect.throws, 'member value?'),
    ...(Array.isArray(member) && member.length > 0 ? [] : ['expect.throws.member: expected names']),
  ];
}

interface Stage {
  shares: Shares;
  totals: Partial<Record<Version, unknown>>;
}

/** The totals of every stage against the single values beside them. */
function stagesSelf(at: string, stages: Stage[], values: StageValues[] | undefined): string[] {
  if (values?.length !== stages.length) return [`${at}: expected values for each stage`];
  return stages.flatMap((stage, i) => {
    const list = values[i] ?? {};
    const totals = Object.fromEntries(
      Object.entries(list).map(([key, single]) => [key, totalOf(single)]),
    );
    return [
      ...members(`${at}[${i}]`, stage, 'shares totals'),
      ...keyed(`${at}[${i}].shares`, stage.shares),
      ...keyed(`${at}[${i}].totals`, stage.totals),
      ...differences(totals, stage.totals, () => 0, `${at}[${i}].totals`),
    ];
  });
}

const uncutOf = (c: Case) =>
  c.input.uncut && { stages: c.input.uncut as Stage[], values: c.values.uncut as StageValues[] };

function leadSelf(c: Case): string[] {
  const { input, expect } = c;
  const shape = [
    ...members('case', c, expect.throws ? 'name why input expect' : 'name why input values expect'),
    ...members('input', input, 'stages goal key error uncut?'),
    ...members('input.goal', input.goal, GOAL),
  ];
  if (expect.throws) return [...shape, ...throwsShape(expect)];
  shape.push(
    ...members('expect', expect, LEAD),
    ...members('values', c.values, input.uncut ? 'stages uncut' : 'stages'),
  );
  if (shape.length > 0) return shape;
  const { stages, goal, key, error } = input;
  return [
    ...stagesSelf('stages', stages, c.values.stages),
    ...(input.uncut ? stagesSelf('uncut', input.uncut, c.values.uncut) : []),
    ...differences(
      leadFigures(stages, c.values.stages, goal, key, error, uncutOf(c)),
      expect,
      (figure) => besideBaseline(figure, c),
      'expect',
    ),
  ];
}

function verdictShape(expect: Case['expect'], challengers: readonly string[]): string[] {
  const lines = members('expect', expect, 'state winner drop leads leadsDiffer');
  if (lines.length > 0) return lines;
  const { state, winner, drop, leads, leadsDiffer } = expect;
  if (!STATES.includes(state)) lines.push(`expect.state: not known: ${show(state)}`);
  if ((winner === null) === (state === 'winner') || (winner && !challengers.includes(winner))) {
    lines.push(`expect.winner: ${show(winner)} does not go with ${state}`);
  }
  if (typeof leadsDiffer !== 'boolean') lines.push('expect.leadsDiffer: expected true or false');
  lines.push(...keyed('expect.leads', leads));
  for (const { key, goal } of drop as { key: string; goal: number }[]) {
    if (!challengers.includes(key) || !Number.isInteger(goal)) {
      lines.push(`expect.drop: not possible: ${show({ key, goal })}`);
    }
  }
  return lines;
}

function ratesSelf(c: Case): string[] {
  const { a, b } = c.input.rates;
  const shape = [
    ...members('case', c, 'name why input values figures expect'),
    ...members('input.rates', c.input.rates, 'a b days maxDays'),
    ...members('values', c.values, 'a b'),
    ...verdictShape(c.expect, ['b']),
  ];
  if (shape.length > 0) return shape;
  return [
    ...differences({ a: totalOf(c.values.a), b: totalOf(c.values.b) }, { a, b }, () => 0, 'rates'),
    ...differences(rateFigures(a, b), c.figures, besideSize, 'figures'),
  ];
}

function verdictSelf(c: Case): string[] {
  const { input, expect } = c;
  if (input.rates) return ratesSelf(c);
  const shape = [
    ...members('case', c, 'name why input values guards? expect'),
    ...members(
      'input',
      input,
      'goal guards stages challengers uncut? drawnCounts days minDays complete watching',
    ),
    ...members('input.goal', input.goal, GOAL),
    ...members('values', c.values, 'stages uncut? guards?'),
    ...verdictShape(expect, input.challengers),
  ];
  if (shape.length > 0) return shape;
  const { goal, stages, watching } = input;
  const challengers = input.challengers as Version[];
  const guards = input.guards as { goal: Goal; stages: Stage[] }[];
  const errors = errorsOf(stages, challengers, guards.length, watching);
  const near = (baseline: number) => (figure: number) =>
    1e-9 * Math.max(Math.abs(figure), baseline, 1e-3);
  const leadsBy = (figures: (key: Version) => unknown) =>
    Object.fromEntries(challengers.map((key) => [key, figures(key)]));
  return [
    ...stagesSelf('stages', stages, c.values.stages),
    ...(input.uncut ? stagesSelf('uncut', input.uncut, c.values.uncut) : []),
    ...differences(
      expect.state === 'broken'
        ? {}
        : leadsBy((key) =>
            leadFigures(stages, c.values.stages, goal, key, errors.winner, uncutOf(c)),
          ),
      expect.leads,
      near(goal.baseline),
      'expect.leads',
    ),
    ...(guards.length === (c.guards?.length ?? 0) ? [] : ['guards: expected one for each goal']),
    ...guards.flatMap((guard, i) => [
      ...members(`input.guards[${i}]`, guard, 'goal stages'),
      ...members(`input.guards[${i}].goal`, guard.goal, GOAL),
      ...stagesSelf(`guards[${i}].stages`, guard.stages, c.values.guards?.[i]),
      ...differences(
        leadsBy((key) =>
          leadFigures(guard.stages, c.values.guards?.[i] ?? [], guard.goal, key, errors.guard),
        ),
        c.guards?.[i],
        near(guard.goal.baseline),
        `guards[${i}]`,
      ),
    ]),
  ];
}

function splitSelf(c: Case): string[] {
  const { input, expect } = c;
  const shape = [
    ...members(
      'case',
      c,
      expect?.throws ? 'name why input expect' : 'name why input figures expect',
    ),
    ...members('input', input, 'shares counts'),
    ...keyed('input.shares', input.shares),
    ...keyed('input.counts', input.counts),
  ];
  if (expect?.throws) return [...shape, ...throwsShape(expect)];
  if (shape.length > 0) return shape;
  const figures = splitFigures(input.shares, input.counts);
  return [
    ...differences(figures, c.figures, besideSize, 'figures'),
    ...differences(figures !== null && figures.chance < 0.0001, expect, () => 0, 'expect'),
  ];
}

function forecastSelf(c: Case): string[] {
  const { input, expect, within } = c;
  const shape = [
    ...members('case', c, 'name why input within? expect'),
    ...members('input', input, 'goal spread share unitsPerDay afterHours hitShare? challengers?'),
    ...members('input.goal', input.goal, GOAL),
    ...(within ? members('within', within, 'daysFor20? daysFor50?') : []),
  ];
  if (expect.throws) return [...shape, ...throwsShape(expect)];
  shape.push(...members('expect', expect, 'daysFor20 daysFor50'));
  if (shape.length > 0) return shape;
  return (
    [
      ['daysFor20', 0.2],
      ['daysFor50', 0.5],
    ] as const
  ).flatMap(([name, part]) => {
    const { days, steady } = forecastFigures(input, part);
    return [
      ...differences(
        expect[name],
        days,
        (figure) => (within?.[name] ?? 0) * Math.abs(figure),
        `expect.${name} by the reference`,
      ),
      ...(steady ? [] : [`expect.${name}: one unit more or less gives another day`]),
    ];
  });
}

const REFUSED_AS = ['never', 'most', 'fact_missing', 'limit_missing'];

/** The shape of a `LimitAnswer`. */
function limitAnswer(at: string, answer: unknown): string[] {
  if (!isObject(answer)) return [`${at}: expected an answer, got ${show(answer)}`];
  if (answer.ok === true) return members(at, answer, 'ok');
  return [
    ...members(at, answer, 'ok code kind'),
    ...(answer.ok === false ? [] : [`${at}.ok: expected true or false`]),
    ...(REFUSED_AS.includes(answer.kind as string) ? [] : [`${at}.kind: not known`]),
  ];
}

/** Which of the three functions a case of `limits` calls shows in the members of its input. */
const limitsFunction = (input: Case['input']): string => {
  if ('act' in input) return 'checkFacts';
  return 'confirmed' in input ? 'limitsComplete' : 'missingCodes';
};

function limitsSelf({ input, expect, ...beside }: Case): string[] {
  const name = limitsFunction(input);
  const lines = members('case', beside, 'name why');
  for (const [i, spec] of (input.specs as Case['input'][]).entries()) {
    const at = `input.specs[${i}]`;
    lines.push(
      ...members(at, spec, 'code kind act fact op value'),
      ...members(
        `${at}.value`,
        spec.value,
        'fixed' in spec.value ? 'fixed' : 'staff type min? max? per? suggested?',
      ),
    );
  }
  if (name === 'checkFacts') {
    lines.push(
      ...members('input', input, 'specs limits act facts missing'),
      ...members('input.limits', input.limits, 'rev values complete'),
      ...(input.missing === 'skip' ? [] : members('input.missing', input.missing, 'waived')),
      ...limitAnswer('expect', expect),
    );
  } else if (name === 'missingCodes') {
    lines.push(...members('input', input, 'specs values currencies'));
    if (!Array.isArray(expect)) lines.push('expect: expected a list');
  } else {
    lines.push(...members('input', input, 'specs values currencies confirmed'));
    if (typeof expect !== 'boolean') lines.push('expect: expected true or false');
  }
  return lines;
}

const GIVEN_WHY =
  'no_test off returning not_taking_part paused dropped refused drawn none_allowed'.split(' ');

/** Makes the two functions of a `GuardInput` from their data and notes their calls. */
function guardCall({ drawn, answers, ...input }: Case['input']): Call {
  let draws = 0;
  const checked: string[] = [];
  const draw = () => {
    draws += 1;
    return drawn;
  };
  const check = (key: string) => {
    checked.push(key);
    if (!Object.hasOwn(answers, key)) throw new Error(`the case has no answer for ${show(key)}`);
    return answers[key];
  };
  return {
    name: 'chooseVersion',
    // Frozen: a member changed in this copy would not show in the case.
    args: [Object.freeze({ ...input, draw, check })],
    got: (answer) => ({ answer, draws, checked }),
  };
}

/** The shapes, and that answer, calls and `answers` of one case go together. */
function guardSelf(c: Case): string[] {
  const { input, expect } = c;
  const lines = [
    ...members('case', c, 'name why input expect'),
    ...members('input', input, 'open now readAt off takesPart limitsRev drawn answers'),
    ...keyed('input.answers', input.answers),
    ...Object.entries(input.answers).flatMap(([key, answer]) =>
      limitAnswer(`input.answers.${key}`, answer),
    ),
    ...(input.open === null
      ? []
      : members(
          'input.open',
          input.open,
          'state winner returnWanted dropped watchedUntil limitsRev',
        )),
    ...members('expect', expect, 'answer draws checked'),
    ...members('expect.answer', expect.answer, 'give counts why touch'),
  ];
  if (lines.length > 0) return lines;
  const { answer, draws, checked } = expect;
  const refused = (checked as string[]).filter((key) => input.answers[key]?.ok !== true);
  const first = refused[0];
  const touch = first === undefined ? null : { key: first, code: input.answers[first]?.code };
  if (!GIVEN_WHY.includes(answer.why)) lines.push(`expect.answer.why: not known: ${answer.why}`);
  if ((answer.give === 'none') !== (answer.why === 'none_allowed')) {
    lines.push('expect.answer: none and none_allowed go together');
  }
  if (draws !== 0 && draws !== 1) lines.push('expect.draws: expected 0 or 1');
  if (answer.counts !== (draws === 1 ? input.drawn : null)) {
    lines.push('expect.answer.counts: is not what draw answered');
  }
  const { state, winner, dropped } = input.open ?? {};
  const inUse = state === 'watching' && !dropped.includes(winner) ? winner : null;
  const second = checked[0] === 'a' ? inUse : 'a';
  if (checked.length !== 1 && !(checked.length === 2 && second && checked[1] === second)) {
    lines.push('expect.checked: expected one version, one and then a, or a and then the winner');
  }
  if (answer.give === 'none' ? !checked.includes('a') : checked.at(-1) !== answer.give) {
    lines.push('expect.checked: does not end with the version given');
  }
  if (refused.length !== checked.length - (answer.give === 'none' ? 0 : 1)) {
    lines.push('expect.checked: does not go with input.answers');
  }
  return [...lines, ...differences(touch, answer.touch, () => 0, 'expect.answer.touch')];
}

const MOVES: Readonly<Record<string, string>> = {
  stay: 'do',
  drop: 'do key code',
  wait_for_staff: 'do winner',
  apply: 'do winner',
  return: 'do code',
  warn: 'do code',
  end: 'do as',
};
const ENDS = ['applied', 'no_better', 'no_difference', 'undecided', 'broken', 'declined'];

function moveSelf(c: Case): string[] {
  const { input, expect } = c;
  const { refusals, verdict } = input;
  const shape = [
    ...members('case', c, 'name why input figures? expect'),
    ...members(
      'input',
      input,
      'state verdict mode limitsComplete applied dropped returnCode refusals off now since offMs',
    ),
    ...(refusals as unknown[]).flatMap((row, i) =>
      members(`input.refusals[${i}]`, row, 'code key refused acts'),
    ),
    ...(verdict === null ? [] : verdictShape(verdict, KEYS.slice(1))),
    ...(input.applied === null ? [] : members('input.applied', input.applied, 'by winner')),
  ];
  if (expect.throws) return [...shape, ...throwsShape(expect)];
  const known = MOVES[expect.do];
  shape.push(...(known ? members('expect', expect, known) : ['expect.do: not known']));
  if (expect.do === 'end' && !ENDS.includes(expect.as)) shape.push('expect.as: not known');
  // An undo is answered before the refusals are read, so its rows may be such that they have no figures.
  if (shape.length > 0 || input.returnCode !== null) return shape;
  const figures = refusalFigures(refusals as RefusalRow[]);
  return [
    ...differences(figures, c.figures ?? [], (figure) => 1e-9 * Math.abs(figure), 'figures'),
    ...figures
      .filter(({ chance }) => Math.abs(chance - 0.001) < 1e-9)
      .map(({ code, key }) => `figures: the touch of ${key} by ${code} hangs on rounding`),
  ];
}

// ---------- the groups ----------

export const GROUPS: Readonly<Record<string, Group>> = {
  lead: {
    functions: ['leadOf'],
    least: { figures: 40, throws: 10 },
    kindOf: (c) => (c.expect?.throws ? 'throws' : 'figures'),
    call: ({ stages, goal, key, error, uncut }) => ({
      name: 'leadOf',
      args: uncut ? [stages, goal, key, error, uncut] : [stages, goal, key, error],
    }),
    allowed: besideBaseline,
    self: leadSelf,
  },
  verdict: {
    functions: ['verdictOf', 'verdictOfRates'],
    least: { units: 24, rates: 12 },
    kindOf: (c) => (c.input?.rates ? 'rates' : 'units'),
    call: (input) =>
      input.rates
        ? {
            name: 'verdictOfRates',
            args: [input.rates.a, input.rates.b, input.rates.days, input.rates.maxDays],
          }
        : { name: 'verdictOf', args: [input] },
    allowed: besideBaseline,
    self: verdictSelf,
  },
  split: {
    functions: ['splitIsBroken'],
    least: { cases: 16 },
    call: ({ shares, counts }) => ({ name: 'splitIsBroken', args: [shares, counts] }),
    self: splitSelf,
  },
  forecast: {
    functions: ['forecast'],
    least: { cases: 14 },
    call: (input) => ({ name: 'forecast', args: [input] }),
    self: forecastSelf,
  },
  limits: {
    functions: ['checkFacts', 'missingCodes', 'limitsComplete'],
    least: { acts: 44, lists: 10 },
    kindOf: (c) => ('act' in c.input ? 'acts' : 'lists'),
    call: (input) => {
      const { specs, limits, act, facts, missing, values, currencies, confirmed } = input;
      const name = limitsFunction(input);
      if (name === 'checkFacts') return { name, args: [specs, limits, act, facts, missing] };
      if (name === 'missingCodes') return { name, args: [specs, values, currencies] };
      return { name, args: [specs, values, currencies, confirmed] };
    },
    self: limitsSelf,
  },
  guard: {
    functions: ['chooseVersion'],
    least: { cases: 62 },
    call: guardCall,
    self: guardSelf,
  },
  move: {
    functions: ['nextMove'],
    least: { cases: 58 },
    call: (input) => ({ name: 'nextMove', args: [input] }),
    self: moveSelf,
  },
};

/** The entry of a group; an unknown name throws. */
function groupOf(name: string): Group {
  const group = Object.hasOwn(GROUPS, name) ? GROUPS[name] : undefined;
  if (!group)
    throw new Error(`no group "${name}"; the groups are ${Object.keys(GROUPS).join(' ')}`);
  return group;
}

const caseFile = (group: string) => new URL(`./cases/${group}.json`, import.meta.url);
export const hasFile = (group: string): boolean => existsSync(caseFile(group));
export const missingFunctions = (group: string, functions: Functions): string[] =>
  groupOf(group).functions.filter((name) => typeof functions[name] !== 'function');

/** Puts the numbers that JSON has no word for in the place of their names. */
function withNumbers(value: unknown): unknown {
  if (value === 'NaN' || value === 'Infinity') return Number(value);
  if (Array.isArray(value)) return value.map(withNumbers);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([name, m]) => [name, withNumbers(m)]));
}

/** The list a file holds; without the file `none`. */
function readList(file: URL, none: { list: unknown[]; problems: string[] }) {
  if (!existsSync(file)) return none;
  try {
    const list: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (Array.isArray(list)) return { list, problems: [] };
    return { list: [], problems: [`${file.pathname} holds no list`] };
  } catch (error) {
    return { list: [], problems: [`${file.pathname}: ${String(error)}`] };
  }
}

/** The kinds of which `cases` holds fewer than the group needs. */
export function tooFew(group: string, cases: readonly Case[]): string[] {
  const { least, kindOf } = groupOf(group);
  if (!least) return ['the group has no number of cases in GROUPS'];
  return Object.entries(least).flatMap(([kind, number]) => {
    const there = cases.filter((c) => !kindOf || kindOf(c) === kind).length;
    return there < number ? [`${there} cases (${kind}), at least ${number} are needed`] : [];
  });
}

/** The cases of `group` and the disputed entries from their files. */
export function readFiles(group: string): Files {
  const read = readList(caseFile(group), {
    list: [],
    problems: [`test/cases/${group}.json is missing`],
  });
  const disputed = readList(new URL('./disputed.json', import.meta.url), {
    list: [],
    problems: [],
  });
  const cases = (read.list as Case[]).map((c) => ({ ...c, input: withNumbers(c.input) }));
  return {
    cases,
    disputed: disputed.list as Disputed[],
    problems: [...read.problems, ...disputed.problems, ...tooFew(group, cases)],
  };
}

/** What is wrong with the entries of `disputed.json` for this group, or for no group at all. */
function disputedProblems(group: string, { cases, disputed }: Files): string[] {
  const own = disputed.filter((entry) => entry.group === group);
  const lines = disputed
    .filter((entry) => !Object.hasOwn(GROUPS, entry.group))
    .map((entry) => `disputed.json: no group ${show(entry.group)}`);
  if (own.length > MOST_DISPUTED) {
    lines.push(`disputed.json: ${own.length} entries, at most ${MOST_DISPUTED} are allowed`);
  }
  for (const [i, entry] of own.entries()) {
    const at = `disputed.json, ${show(entry.name)}`;
    lines.push(...members(at, entry, 'group name rulesLine why expect'));
    if (!entry.rulesLine || !entry.why)
      lines.push(`${at}: names no line of the rules or no reason`);
    if (!cases.some((c) => c.name === entry.name)) lines.push(`${at}: no case has this name`);
    if (own.findIndex((other) => other.name === entry.name) !== i) lines.push(`${at}: twice`);
  }
  return lines;
}

/** Counts what `linesOf` finds per case, behind what is wrong with the files. */
function outcome(group: string, files: Files, linesOf: (c: Case) => string[]): Outcome {
  const own = files.disputed.filter((entry) => entry.group === group);
  const disagreements = [...files.problems, ...disputedProblems(group, files)].map(
    (line) => `${group}: ${line}`,
  );
  let agreed = 0;
  for (const c of files.cases) {
    const lines = linesOf(c);
    if (lines.length === 0) agreed += 1;
    disagreements.push(...lines.map((line) => `${group}, "${c.name}": ${line}`));
  }
  return {
    total: files.cases.length,
    agreed,
    disagreements,
    disputed: own.map(({ name, rulesLine, why }) => `${group}, "${name}": ${rulesLine}: ${why}`),
  };
}

/** Holds every case of `group` against `functions`. A disputed case is held against the answer of its entry. */
export function runCases(name: string, functions: Functions, files = readFiles(name)): Outcome {
  const group = groupOf(name);
  const missing = missingFunctions(name, functions);
  if (missing.length > 0) {
    const problems = missing.map((fn) => `the function ${fn} is missing`);
    const all = { ...files, problems: [...files.problems, ...problems] };
    return { ...outcome(name, all, () => []), agreed: 0 };
  }
  return outcome(name, files, (c) => {
    const entry = files.disputed.find((other) => other.group === name && other.name === c.name);
    return runCase(group, functions, c, entry ? entry.expect : c.expect);
  });
}

/** The disagreements of `functions` with the cases of `group`; empty when all agree. */
export function runGroup(group: string, functions: Functions, files = readFiles(group)): string[] {
  return runCases(group, functions, files).disagreements;
}

/** Checks the cases of `group` without any function of `src`: shapes, names, numbers of cases and figures. */
export function selfCheck(name: string, files = readFiles(name)): Outcome {
  const { self } = groupOf(name);
  const names = files.cases.map((c) => c.name);
  return outcome(name, files, (c) => {
    if (!self) return ['this group has no check of its own'];
    const lines: string[] = [];
    if (typeof c.name !== 'string' || c.name === '') lines.push('name: missing');
    if (names.indexOf(c.name) !== names.lastIndexOf(c.name)) lines.push('name: used twice');
    if (!/^section \d+, \S/.test(c.why)) lines.push('why: names no section and line of the rules');
    if (!isObject(c.input) || c.expect === undefined) return [...lines, 'input or expect: missing'];
    try {
      return [...lines, ...self(c)];
    } catch (error) {
      return [...lines, `cannot be read: ${String(error)}`];
    }
  });
}
