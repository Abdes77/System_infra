// The table of design D5 as data: every line with each `wins`, required or not, its base known or
// not, wherever the line allows it. Written by hand from the design, never from an implementation.
// A base is given as the canonical JSON of the value it was made of, written out by hand, so that
// the suite makes its hash without any function under test.
import type {
  FieldAnswer,
  RecordAnswer,
  Stored,
  Wins,
} from '../../../../src/intake/decide/types.ts';

/** A stored value, the same value built another way, and its canonical JSON. */
export interface Known {
  value: Stored;
  twin: Stored;
  json: string;
}
const known = (value: Stored, json: string, twin: Stored = value): Known => ({ value, twin, json });

/** The empty value has a base of its own. */
export const EMPTY = known(null, 'null');

/** What is known of one field: values, and the base as the JSON it was made of. */
export interface Facts {
  required: boolean;
  wins: Wins | null;
  /** `null`: the source's value could not be read. */
  source: Known | null;
  here: Stored;
  /** `null`: not known. */
  base: string | null;
}
/** `base`: `was` as it was given, `src` the hash of the source's value. */
export interface Answer extends Omit<FieldAnswer, 'fieldId' | 'base'> {
  base: 'was' | 'src';
}
export interface FieldCase {
  line: number;
  name: string;
  facts: Facts;
  answer: Answer;
}

/** Three different values of one type. */
type Three = readonly [a: Known, b: Known, c: Known];
const KINDS: readonly Three[] = [
  [
    known('Anna Visser', '"Anna Visser"'),
    known('Anna de Boer', '"Anna de Boer"'),
    known('A. Visser', '"A. Visser"'),
  ],
  [known(0, '0'), known(12.5, '12.5'), known(-3, '-3')],
  [
    known({ amount: 1050, currency: 'EUR' }, '{"amount":1050,"currency":"EUR"}', {
      currency: 'EUR',
      amount: 1050,
    }),
    known({ amount: 1050, currency: 'USD' }, '{"amount":1050,"currency":"USD"}', {
      currency: 'USD',
      amount: 1050,
    }),
    known({ amount: 0, currency: 'EUR' }, '{"amount":0,"currency":"EUR"}', {
      currency: 'EUR',
      amount: 0,
    }),
  ],
  [
    known(['red', 'blue'], '["red","blue"]', ['red', 'blue']),
    known(['blue', 'red'], '["blue","red"]', ['blue', 'red']),
    known(['red'], '["red"]', ['red']),
  ],
  [
    known('ليلى الحمداني', '"ليلى الحمداني"'),
    known('ليلى الحمدانى', '"ليلى الحمدانى"'),
    known('null', '"null"'),
  ],
  [known(7, '7'), known(0, '0'), known(70, '70')],
  [
    known({ currency: 'GBP', amount: 0 }, '{"amount":0,"currency":"GBP"}', {
      amount: 0,
      currency: 'GBP',
    }),
    known({ currency: 'GBP', amount: -200 }, '{"amount":-200,"currency":"GBP"}', {
      amount: -200,
      currency: 'GBP',
    }),
    known({ currency: 'GBP', amount: 5 }, '{"amount":5,"currency":"GBP"}', {
      amount: 5,
      currency: 'GBP',
    }),
  ],
  [
    known('+12125550123', '"+12125550123"'),
    known('+12125550124', '"+12125550124"'),
    known('12125550123', '"12125550123"'),
  ],
];

const WINS: readonly (Wins | null)[] = ['source', 'here', 'ask', null];
const EITHER: readonly boolean[] = [true, false];

const flags = { differs: false, cleared: false, filled: false, issue: null };
const same: Answer = { does: 'same', base: 'src', ...flags };
/** Kept, and the base stays as it was. */
const stay: Answer = { does: 'keep', base: 'was', ...flags };
/** Kept, and the source's value is the base from now on. */
const keep: Answer = { does: 'keep', base: 'src', ...flags };
const take: Answer = { does: 'take', base: 'src', ...flags };
const ask: Answer = { does: 'ask', base: 'was', ...flags };
const fill: Answer = { ...take, filled: true };
const clear: Answer = { ...take, cleared: true };

type Sides = Pick<Facts, 'source' | 'here' | 'base'>;
type ByWins = Record<Wins | 'unsaid', Answer>;

/** One case per `wins` and `required`; each has values of another type, by turns. */
function each(
  line: number,
  name: string,
  required: readonly boolean[],
  sides: (three: Three) => Sides,
  answer: Answer | ByWins,
): FieldCase[] {
  return WINS.flatMap((wins, w) =>
    required.map((must, r) => ({
      line,
      name: `${name}; wins ${wins ?? 'unsaid'}, ${must ? 'required' : 'not required'}`,
      facts: { required: must, wins, ...sides(KINDS[w * required.length + r] as Three) },
      answer: 'does' in answer ? answer : answer[wins ?? 'unsaid'],
    })),
  );
}

export const FIELD_CASES: readonly FieldCase[] = [
  // 1. The source's value could not be read, or its option is unknown.
  ...each(
    1,
    'not read, base known',
    EITHER,
    ([a, b]) => ({ source: null, here: a.value, base: b.json }),
    stay,
  ),
  ...each(
    1,
    'not read, base not known',
    EITHER,
    ([a]) => ({ source: null, here: a.value, base: null }),
    stay,
  ),

  // 2. Both sides are equal.
  ...each(
    2,
    'equal, base known',
    EITHER,
    ([a, b]) => ({ source: a, here: a.twin, base: b.json }),
    same,
  ),
  ...each(
    2,
    'equal, base not known',
    EITHER,
    ([a]) => ({ source: a, here: a.twin, base: null }),
    same,
  ),
  // Nothing changed at all: line 4 would fit too, but the table is judged from the top.
  ...each(
    2,
    'equal, and the base is that value',
    EITHER,
    ([a]) => ({ source: a, here: a.twin, base: a.json }),
    same,
  ),
  ...each(
    2,
    'both empty, and the base is the empty value',
    EITHER,
    () => ({ source: EMPTY, here: null, base: EMPTY.json }),
    same,
  ),
  ...each(
    2,
    'both empty, base known',
    EITHER,
    ([a]) => ({ source: EMPTY, here: null, base: a.json }),
    same,
  ),
  ...each(
    2,
    'both empty, base not known',
    EITHER,
    () => ({ source: EMPTY, here: null, base: null }),
    same,
  ),

  // 3. The source is empty and the field is required.
  ...each(
    3,
    'emptied there, not changed here',
    [true],
    ([a]) => ({ source: EMPTY, here: a.twin, base: a.json }),
    { ...keep, issue: 'required_empty' },
  ),
  ...each(
    3,
    'empty there, the base is the empty value',
    [true],
    ([a]) => ({ source: EMPTY, here: a.value, base: EMPTY.json }),
    { ...keep, issue: 'required_empty' },
  ),
  ...each(
    3,
    'empty there, base not known',
    [true],
    ([a]) => ({ source: EMPTY, here: a.value, base: null }),
    { ...keep, issue: 'required_empty' },
  ),

  // 4. Not changed there.
  ...each(
    4,
    'not changed there, changed here',
    EITHER,
    ([a, b]) => ({ source: { ...a, value: a.twin }, here: b.value, base: a.json }),
    stay,
  ),
  ...each(
    4,
    'not changed there, emptied here',
    EITHER,
    ([a]) => ({ source: a, here: null, base: a.json }),
    stay,
  ),
  ...each(
    4,
    'still empty there, filled here',
    [false],
    ([a]) => ({ source: EMPTY, here: a.value, base: EMPTY.json }),
    stay,
  ),

  // 5. Changed there, not here.
  ...each(
    5,
    'changed there, not here',
    EITHER,
    ([a, b]) => ({ source: a, here: b.twin, base: b.json }),
    take,
  ),
  ...each(
    5,
    'filled there, still empty here',
    EITHER,
    ([a]) => ({ source: a, here: null, base: EMPTY.json }),
    fill,
  ),
  ...each(
    5,
    'emptied there, not changed here',
    [false],
    ([a]) => ({ source: EMPTY, here: a.twin, base: a.json }),
    clear,
  ),

  // 6. Changed on both sides.
  ...each(
    6,
    'changed on both sides',
    EITHER,
    ([a, b, c]) => ({ source: a, here: b.value, base: c.json }),
    { source: take, here: keep, ask, unsaid: ask },
  ),
  ...each(
    6,
    'changed there, emptied here',
    EITHER,
    ([a, b]) => ({ source: a, here: null, base: b.json }),
    { source: fill, here: keep, ask, unsaid: ask },
  ),
  ...each(
    6,
    'emptied there, changed here',
    [false],
    ([a, b]) => ({ source: EMPTY, here: a.value, base: b.json }),
    { source: clear, here: keep, ask, unsaid: ask },
  ),

  // 7 to 9. A first match, or a link without a base.
  ...each(
    7,
    'empty there, filled here, base not known',
    [false],
    ([a]) => ({ source: EMPTY, here: a.value, base: null }),
    keep,
  ),
  ...each(
    8,
    'filled there, empty here, base not known',
    EITHER,
    ([a]) => ({ source: a, here: null, base: null }),
    fill,
  ),
  ...each(
    9,
    'both filled and different, base not known',
    EITHER,
    ([a, b]) => ({ source: a, here: b.value, base: null }),
    {
      source: take,
      ask,
      here: { ...keep, differs: true },
      unsaid: { ...keep, differs: true },
    },
  ),
];

/** A whole record: its fields in order, each with its facts and its answer. */
export interface RecordCase {
  name: string;
  outcome: RecordAnswer['outcome'];
  fields: readonly { fieldId: string; facts: Facts; answer: Answer }[];
}

const red = known('red', '"red"');
const blue = known('blue', '"blue"');
const yes = known(true, 'true');
const no = known(false, 'false');

const plain = { required: false, wins: null };
/** One field per kind of answer, for the records below. */
const EQUAL = {
  fieldId: 'colour',
  facts: { ...plain, source: red, here: 'red', base: null },
  answer: same,
};
const TAKES = {
  fieldId: 'size',
  facts: { ...plain, source: red, here: 'blue', base: blue.json },
  answer: take,
};
const EMPTIED = {
  fieldId: 'note',
  facts: { ...plain, source: EMPTY, here: 'red', base: red.json },
  answer: clear,
};
const ASKS = {
  fieldId: 'grade',
  facts: { ...plain, source: red, here: null, base: blue.json },
  answer: ask,
};
const MUST = {
  fieldId: 'name',
  facts: { required: true, wins: 'source' as const, source: EMPTY, here: 'red', base: null },
  answer: { ...keep, issue: 'required_empty' as const },
};
/** `false` is a value, not an empty field: a first match keeps it. */
const KEPT = {
  fieldId: 'active',
  facts: { ...plain, source: yes, here: false, base: null },
  answer: { ...keep, differs: true },
};
const UNREAD = {
  fieldId: 'kind',
  facts: { ...plain, source: null, here: true, base: no.json },
  answer: stay,
};

export const RECORD_CASES: readonly RecordCase[] = [
  { name: 'no field at all', outcome: 'same', fields: [] },
  { name: 'every field is equal', outcome: 'same', fields: [EQUAL, { ...EQUAL, fieldId: 'b' }] },
  {
    name: 'fields that are kept, an issue among them, change nothing',
    outcome: 'same',
    fields: [KEPT, MUST, UNREAD, EQUAL],
  },
  { name: 'one field takes', outcome: 'update', fields: [EQUAL, KEPT, TAKES] },
  { name: 'one field takes by emptying', outcome: 'update', fields: [EMPTIED, EQUAL] },
  { name: 'one field asks', outcome: 'conflict', fields: [EQUAL, ASKS, KEPT, MUST] },
  {
    name: 'one field takes and another asks',
    outcome: 'update',
    fields: [ASKS, TAKES, EQUAL],
  },
  {
    name: 'one field asks after another took, in the order of the fields',
    outcome: 'update',
    fields: [TAKES, UNREAD, EMPTIED, KEPT, EQUAL, MUST, ASKS],
  },
];
