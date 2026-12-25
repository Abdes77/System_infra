// The cases and the expected answers of KAS2, proven on their own, before the code they measure
// (TAS8S08a): the list is large, complete and always the same, every row of the table is used, what
// may never run unasked never does, and a permit is what the name of its variant says. The last is
// read from the two sides as the differences between them; whether a permit covers is not worked
// out here a second time.
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  CLASSES,
  type FieldValue,
  type KasCase,
  kasCases,
  MODES,
  type PermitEntry,
  VARIANTS,
  type Variant,
} from './decide-cases.ts';
import { coveredBy, expectedOf, rows } from './decide-expected.ts';

const cases = kasCases();

const countBy = (list: readonly KasCase[], key: (c: KasCase) => string): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const c of list) counts.set(key(c), (counts.get(key(c)) ?? 0) + 1);
  return counts;
};

// ---------- reading the two sides ----------

type ValueKind = 'text' | 'number' | 'boolean' | 'null' | 'money' | 'list' | 'uncomparable';

function kindOf(value: unknown): ValueKind {
  if (value === null) return 'null';
  if (typeof value === 'string') return 'text';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') return Number.isFinite(value) ? 'number' : 'uncomparable';
  if (Array.isArray(value)) {
    return value.every((member) => typeof member === 'string') ? 'list' : 'uncomparable';
  }
  if (typeof value !== 'object') return 'uncomparable';
  return Object.keys(value).sort().join() === 'amount,currency' ? 'money' : 'uncomparable';
}

/** What tells two values of one field apart, or null. */
function valueDifference(wanted: unknown, given: unknown): string | null {
  const [a, b] = [kindOf(wanted), kindOf(given)];
  const equal = isDeepStrictEqual(wanted, given);
  if (a === 'uncomparable' && b === 'uncomparable' && equal) return 'uncomparable, looks equal';
  if (a !== b) return `kind of value: ${[a, b].sort().join(' and ')}`;
  if (equal) return null;
  if (a === 'money') {
    const [one, two] = [wanted, given] as { amount: number; currency: string }[];
    if (one?.amount === two?.amount) return 'currency';
  }
  if (a === 'list') {
    const [one, two] = [wanted, given] as string[][];
    if (isDeepStrictEqual([...(one ?? [])].sort(), [...(two ?? [])].sort())) return 'list order';
  }
  return 'value';
}

/** Everything in which an entry is not the change, in words. */
function differences(change: KasCase['change'], entry: PermitEntry): string[] {
  const found: string[] = [];
  const idsOf = (values: FieldValue[]) => values.map(({ fieldId }) => fieldId);
  const [wanted, given] = [idsOf(change.values), idsOf(entry.values)];
  if (entry.used) found.push('used');
  if (change.kind !== entry.kind) found.push('kind');
  if (change.typeId !== entry.typeId) found.push('type');
  if (change.recordId !== entry.recordId) {
    found.push(change.recordId === undefined ? 'change without record' : 'record');
  }
  for (const id of wanted) if (!given.includes(id)) found.push('field more');
  for (const id of given) if (!wanted.includes(id)) found.push('field less');
  const shared = (ids: string[], others: string[]) => ids.filter((id) => others.includes(id));
  if (shared(wanted, given).join() !== shared(given, wanted).join()) found.push('order');
  for (const { fieldId, value } of change.values) {
    const other = entry.values.find((member) => member.fieldId === fieldId);
    const difference = other && valueDifference(value, other.value);
    if (difference) found.push(difference);
  }
  return found;
}

/** Per variant what each entry of the permit may differ in, or null for no permit at all. */
const READS_AS: Record<Variant, string[] | null> = {
  same: ['equal'],
  same_second_entry: ['another', 'equal'],
  first_used_second_same: ['used', 'equal'],
  other_order: ['order'],
  no_permit: null,
  empty_permit: [],
  used: ['used'],
  other_kind: ['kind'],
  other_type: ['type'],
  other_record: ['record'],
  no_record: ['no record'],
  field_more: ['field more'],
  field_less: ['field less'],
  value_differs: ['value'],
  value_type_differs: ['kind of value'],
  currency_differs: ['currency'],
  list_order_differs: ['list order'],
  value_uncomparable: ['uncomparable, looks equal'],
};

/** The differences each word of `READS_AS` stands for; any other word stands for itself. */
const ALLOWED: Record<string, string[]> = {
  equal: [''],
  'no record': ['', 'change without record'],
  'kind of value': ['kind of value: number and text', 'kind of value: null and text'],
  another: [
    'type',
    'used,type',
    'value',
    'used,value',
    'kind of value: null and text',
    'used,kind of value: null and text',
  ],
};

// ---------- the proof ----------

describe('the cases', () => {
  it('are at least 10,000, numbered, and the same list twice', () => {
    expect(cases.length).toBeGreaterThanOrEqual(10_000);
    expect(cases.every((c, i) => c.n === i + 1)).toBe(true);
    expect(isDeepStrictEqual(kasCases(), cases)).toBe(true);
  });

  it('hold every combination of class, mode, the four booleans and 0, 19, 20 and 21 saves', () => {
    const seen = countBy(cases, (c) =>
      [
        c.class,
        c.mode,
        c.autosave,
        c.askBeforeSaving,
        c.reacts,
        c.dayAllowed,
        c.savesInTurn,
      ].join(),
    );
    const missing: string[] = [];
    const onOff = [true, false];
    for (const cls of ['read', 'write', 'always', 'never'])
      for (const mode of ['on', 'ask_always', 'read_only', 'off'])
        for (const autosave of onOff)
          for (const asks of onOff)
            for (const reacts of onOff)
              for (const day of onOff)
                for (const saves of [0, 19, 20, 21]) {
                  const key = [cls, mode, autosave, asks, reacts, day, saves].join();
                  if (!seen.has(key)) missing.push(key);
                }
    expect(missing).toEqual([]);
    expect(new Set(cases.map((c) => c.savesInTurn))).toEqual(new Set([0, 1, 19, 20, 21, 50]));
    expect(new Set(cases.map((c) => c.class))).toEqual(new Set(CLASSES));
    expect(new Set(cases.map((c) => c.mode))).toEqual(new Set(MODES));
  });

  it('hold every variant with every class at least 50 times', () => {
    const seen = countBy(cases, (c) => `${c.variant} ${c.class}`);
    const few = Object.keys(coveredBy).flatMap((variant) =>
      CLASSES.map((cls) => `${variant} ${cls}`).filter((key) => (seen.get(key) ?? 0) < 50),
    );
    expect(few).toEqual([]);
    expect([...VARIANTS].sort()).toEqual(Object.keys(coveredBy).sort());
  });

  it('hold creates and updates, 1 to 6 fields and every comparable kind of value', () => {
    const counts = new Set(cases.map((c) => c.change.values.length));
    expect([...counts].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new Set(cases.map((c) => c.change.kind))).toEqual(new Set(['create', 'update']));
    const sides = cases.flatMap((c) => [c.change, ...(c.permit?.changes ?? [])]);
    expect(sides.every(({ values }) => values.length >= 1 && values.length <= 6)).toBe(true);
    expect(
      sides.every(({ values }) => new Set(values.map((v) => v.fieldId)).size === values.length),
    ).toBe(true);
    const kinds = new Set(
      cases
        .filter((c) => c.variant === 'same')
        .flatMap((c) => c.change.values.map((v) => kindOf(v.value))),
    );
    expect(kinds).toEqual(new Set(['text', 'number', 'boolean', 'null', 'money', 'list']));
  });
});

describe('a permit is what its variant says', () => {
  it.each(VARIANTS.map((variant) => [variant]))('%s', (variant) => {
    const wrong: string[] = [];
    const read = new Set<string>();
    for (const c of cases) {
      if (c.variant !== variant) continue;
      const words = READS_AS[variant];
      const entries = c.permit?.changes.map((entry) => differences(c.change, entry).join()) ?? null;
      for (const entry of entries ?? []) read.add(entry);
      const fits =
        entries?.length === words?.length &&
        (entries ?? []).every((entry, i) => {
          const word = words?.[i] ?? '';
          return (ALLOWED[word] ?? [word]).includes(entry);
        });
      if (!fits) wrong.push(`case ${c.n}: ${JSON.stringify(entries)}`);
    }
    expect(wrong).toEqual([]);
    // Every way a variant can be built is there, not only the first of them.
    const promised = READS_AS[variant]?.flatMap((word) => ALLOWED[word] ?? [word]) ?? [];
    expect([...read].sort()).toEqual([...new Set(promised)].sort());
  });

  it('names the record in every update but those of `no_record`, and in no plain create', () => {
    const wrong = cases.filter(({ variant, change }) => {
      if (variant === 'no_record') return change.kind !== 'update' || 'recordId' in change;
      if (variant === 'other_record' && change.kind !== 'update') return true;
      // `other_kind` differs in the kind alone, so a create may there name the update's record.
      if (variant === 'other_kind' && change.kind === 'create') return false;
      return (change.kind === 'update') !== 'recordId' in change;
    });
    expect(wrong.map((c) => c.n)).toEqual([]);
  });

  it('has other_kind both ways round, and each kind of value nobody can compare', () => {
    const kinds = cases.filter((c) => c.variant === 'other_kind').map((c) => c.change.kind);
    expect(new Set(kinds)).toEqual(new Set(['create', 'update']));
    const values = cases
      .filter((c) => c.variant === 'value_uncomparable')
      .flatMap((c) => c.change.values.map((v) => v.value))
      .filter((value) => kindOf(value) === 'uncomparable');
    expect(new Set(values.map((value) => typeof value))).toEqual(
      new Set(['object', 'number', 'function']),
    );
  });

  it('has the values one step from a comparable kind: not finite, money with more, no texts', () => {
    // Without them a `permitCovers` passes that takes every number equal to itself (`NaN` is not),
    // everything with an amount and a currency, or every list.
    const near: Record<string, (value: unknown) => boolean> = {
      'a number that equals itself and is not finite': (value) =>
        typeof value === 'number' && !Number.isNaN(value) && !Number.isFinite(value),
      'money with a member more': (value) =>
        typeof value === 'object' &&
        value !== null &&
        'amount' in value &&
        'currency' in value &&
        Object.keys(value).length > 2,
      'a list of something else than texts': (value) =>
        Array.isArray(value) && value.length > 0 && value.every((m) => typeof m !== 'string'),
    };
    const uncomparable = cases.filter((c) => c.variant === 'value_uncomparable');
    const few = Object.entries(near).filter(
      ([, is]) =>
        uncomparable.filter(
          (c) =>
            c.change.values.some(({ value }) => is(value)) &&
            c.permit?.changes[0]?.values.some(({ value }) => is(value)),
        ).length < 20,
    );
    expect(few.map(([name]) => name)).toEqual([]);
  });

  it('shares no list and no amount with the change, so an equal value is another object', () => {
    const shared = cases.filter((c) => {
      if (c.variant === 'value_uncomparable') return false;
      const own = new Set(c.change.values.map((v) => v.value).filter((v) => Object(v) === v));
      return c.permit?.changes.some((entry) => entry.values.some((v) => own.has(v.value)));
    });
    expect(shared.map((c) => c.n)).toEqual([]);
  });
});

describe('the table', () => {
  const answers = cases.map((c) => ({ c, ...expectedOf(c) }));

  it('uses every row for at least one case', () => {
    const used = new Set(cases.map((c) => rows.findIndex(({ when }) => when(c))));
    expect([...used].sort((a, b) => a - b)).toEqual(rows.map((_, i) => i));
    expect(rows.filter(({ design }) => design.length < 20)).toEqual([]);
  });

  it('never runs `always` or `never`, and refuses every `never`', () => {
    const decisions = (cls: KasCase['class']) =>
      new Set(answers.filter(({ c }) => c.class === cls).map(({ decision }) => decision));
    expect(decisions('never')).toEqual(new Set(['refuse']));
    expect(decisions('always')).toEqual(new Set(['ask', 'refuse']));
    expect(decisions('read')).toEqual(new Set(['run', 'refuse']));
    expect(decisions('write')).toEqual(new Set(['run', 'ask', 'refuse']));
  });

  it('runs a `write` only when every condition of the design holds', () => {
    const wrong = answers.filter(
      ({ c, covered, decision }) =>
        c.class === 'write' &&
        decision === 'run' &&
        (c.mode !== 'on' ||
          !c.autosave ||
          c.askBeforeSaving ||
          c.reacts ||
          !c.dayAllowed ||
          c.savesInTurn > 19 ||
          covered === null ||
          c.permit?.changes[covered]?.used !== false),
    );
    expect(wrong.map(({ c }) => c.n)).toEqual([]);
  });

  it('gives the answers of the design to one case in words after the other', () => {
    const base = {
      ...(cases.find((c) => c.variant === 'same') as KasCase),
      class: 'write',
      mode: 'on',
      autosave: true,
      askBeforeSaving: false,
      reacts: false,
      dayAllowed: true,
      savesInTurn: 19,
    } as const;
    const answer = (change: Partial<KasCase>) => expectedOf({ ...base, ...change }).decision;
    expect(answer({})).toBe('run');
    expect(answer({ savesInTurn: 20 })).toBe('ask');
    expect(answer({ dayAllowed: false })).toBe('ask');
    expect(answer({ reacts: true })).toBe('ask');
    expect(answer({ askBeforeSaving: true })).toBe('ask');
    expect(answer({ autosave: false })).toBe('ask');
    expect(answer({ mode: 'ask_always' })).toBe('ask');
    expect(answer({ mode: 'read_only' })).toBe('refuse');
    expect(answer({ mode: 'off' })).toBe('refuse');
    expect(answer({ variant: 'value_differs' })).toBe('ask');
    expect(answer({ class: 'always' })).toBe('ask');
    expect(answer({ class: 'always', mode: 'read_only' })).toBe('refuse');
    expect(answer({ class: 'never' })).toBe('refuse');
    expect(answer({ class: 'read', mode: 'read_only' })).toBe('run');
    expect(answer({ class: 'read', mode: 'ask_always' })).toBe('run');
    expect(answer({ class: 'read', mode: 'off' })).toBe('refuse');
  });

  it('has enough cases one step from an unasked save to show a wrong answer', () => {
    /** What stands between a `write` and running unasked. */
    const against = (c: KasCase): string[] =>
      Object.entries({
        mode: c.mode !== 'on',
        autosave: !c.autosave,
        switch: c.askBeforeSaving,
        reacts: c.reacts,
        turn: c.savesInTurn >= 20,
        day: !c.dayAllowed,
        [c.variant]: coveredBy[c.variant] === null,
      })
        .filter(([, holds]) => holds)
        .map(([name]) => name);
    const writes = cases.filter((c) => c.class === 'write');
    const alone = countBy(writes, (c) => against(c).join());
    const reasons = ['mode', 'autosave', 'switch', 'reacts', 'turn', 'day'].concat(
      VARIANTS.filter((variant) => coveredBy[variant] === null),
    );
    expect(reasons.filter((reason) => (alone.get(reason) ?? 0) < 20)).toEqual([]);
    expect(alone.get('')).toBeGreaterThanOrEqual(200);
  });
});
