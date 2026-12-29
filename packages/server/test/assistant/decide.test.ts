// The rule that lets the assistant save without asking (docs/design/part-46.md D4, D6 and 4.1):
// KAS2, every generated case against the table written before the code; then what the table does not
// hold: inputs outside the types, objects that are not what they look like, and `covers` of the two
// rows of the records with inputs of their procedures. `pnpm kpi:assistant --gate` judges KAS2 too.
import { contract } from '@erp/api-contract';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  type DecideInput,
  decide,
  type PlannedChange,
  permitCovers,
  SAVES_PER_DAY,
  SAVES_PER_TURN,
  savesKey,
  takeCovered,
} from '../../src/assistant/index.ts';
import { allRules, type Permit, ruleOf } from '../../src/assistant/rules/index.ts';
import { kasCases } from './decide-cases.ts';
import { expectedOf } from './decide-expected.ts';

describe('KAS2', () => {
  it('answers every generated case as the table does', () => {
    const cases = kasCases();
    const wrong: string[] = [];
    for (const c of cases) {
      const covered = permitCovers(c.permit, c.change);
      const decision = decide({ ...c, covered: covered !== null });
      const expected = expectedOf(c);
      if (covered !== expected.covered || decision !== expected.decision) {
        const got = JSON.stringify({ covered, decision });
        wrong.push(`case ${c.n} (${c.variant}): ${got}, not ${JSON.stringify(expected)}`);
      }
    }
    console.log(`KAS2_RESULT ${JSON.stringify({ cases: cases.length, wrong: wrong.length })}`);
    expect(wrong.slice(0, 20)).toEqual([]);
    expect(cases.length).toBeGreaterThanOrEqual(10_000);
  });
});

// ---------- decide ----------

const RUNS: DecideInput = {
  class: 'write',
  mode: 'on',
  autosave: true,
  askBeforeSaving: false,
  covered: true,
  reacts: false,
  savesInTurn: 0,
  dayAllowed: true,
};
const decided = (change: Record<string, unknown>) =>
  decide({ ...RUNS, ...change } as unknown as DecideInput);

describe('decide', () => {
  it('counts 20 saves in a turn and 200 a day, per tenant and user', () => {
    expect([SAVES_PER_TURN, SAVES_PER_DAY]).toEqual([20, 200]);
    expect(savesKey('t1', 'u1')).toBe('assistant-saves:t1:u1');
    expect(decided({ savesInTurn: 19 })).toBe('run');
    expect(decided({ savesInTurn: 20 })).toBe('ask');
  });

  it('asks for a write as soon as one value is not the one that lets it pass', () => {
    const odd = [undefined, null, 'true', 'false', 1, 0, '', {}, []];
    for (const key of ['autosave', 'askBeforeSaving', 'covered', 'reacts', 'dayAllowed']) {
      for (const value of odd) expect(decided({ [key]: value }), `${key} ${value}`).toBe('ask');
    }
    for (const savesInTurn of [
      -1,
      0.5,
      19.5,
      Number.NaN,
      -Infinity,
      Infinity,
      '0',
      null,
      undefined,
    ]) {
      expect(decided({ savesInTurn }), String(savesInTurn)).toBe('ask');
    }
  });

  it('refuses an unknown mode for every class, and an unknown class in every mode', () => {
    for (const mode of [undefined, null, '', 'ON', 'constructor', true]) {
      for (const cls of ['read', 'write', 'always', 'never']) {
        expect(decided({ class: cls, mode }), `${cls} ${mode}`).toBe('refuse');
      }
    }
    for (const cls of [undefined, null, '', 'Write', 'constructor', ['write']]) {
      for (const mode of ['on', 'ask_always', 'read_only', 'off']) {
        expect(decided({ class: cls, mode }), `${cls} ${mode}`).toBe('refuse');
      }
    }
  });
});

// ---------- permitCovers ----------

type Entry = Permit['changes'][number];
/** Without an argument the value is a text; `undefined` given stays `undefined`. */
const change = (...value: [unknown?]): PlannedChange => ({
  kind: 'update',
  typeId: 'deal',
  recordId: 'acme',
  values: [{ fieldId: 'stage', value: value.length === 0 ? 'Lost' : value[0] }],
});
const entry = (...value: [unknown?]): Entry => ({ ...change(...value), used: false });
const permit = (...changes: unknown[]) => ({ source: 'words', changes }) as Permit;

/** `rest` with a member that is read by running code. */
const getter = (key: string, value: unknown, rest: object) =>
  Object.defineProperty({ ...rest }, key, {
    enumerable: true,
    configurable: true,
    get: () => value,
  });

describe('permitCovers', () => {
  it('takes the first unused of two equal entries, then the second, then none', () => {
    const given = permit(entry(), entry());
    for (const index of [0, 1]) {
      expect(permitCovers(given, change())).toBe(index);
      (given.changes[index] as Entry).used = true;
    }
    expect(permitCovers(given, change())).toBeNull();
  });

  it('does not change the permit, and covers through frozen and stored objects', () => {
    const given = permit(entry({ amount: 5, currency: 'EUR' }));
    const stored = JSON.parse(JSON.stringify(given));
    expect(permitCovers(Object.freeze(stored), change({ currency: 'EUR', amount: 5 }))).toBe(0);
    expect(stored).toEqual(given);
  });

  it.each([
    ['a number and its text', 5, '5'],
    ['one and true', 1, true],
    ['zero and false', 0, false],
    ['zero and an empty text', 0, ''],
    ['null and an empty text', null, ''],
    ['null and the text null', null, 'null'],
    ['null and nothing', null, undefined],
    ['a list and its only text', ['a'], 'a'],
    ['an empty list and an empty text', [], ''],
    ['a list and the text of it', ['a'], '["a"]'],
    ['one text with a comma and two texts', ['a,b'], ['a', 'b']],
    ['money and the text of it', { amount: 5, currency: 'EUR' }, '{"amount":5,"currency":"EUR"}'],
    ['an amount as a text', { amount: 5, currency: 'EUR' }, { amount: '5', currency: 'EUR' }],
    ['two ways to write one letter', 'G\u00f6teborg', 'Go\u0308teborg'],
  ])('tells %s apart, both ways', (_name, one, other) => {
    expect(permitCovers(permit(entry(one)), change(one))).toBe(0);
    expect(permitCovers(permit(entry(other)), change(one))).toBeNull();
    expect(permitCovers(permit(entry(one)), change(other))).toBeNull();
  });

  class Amount {
    amount = 5;
    currency = 'EUR';
  }
  class Texts extends Array<string> {}
  const hidden = (key: string, value: unknown, rest: object) =>
    Object.defineProperty({ ...rest }, key, { value, enumerable: false });
  const listWithGetter = ['a'];
  Object.defineProperty(listWithGetter, 0, { enumerable: true, get: () => 'a' });
  const gap: string[] = [];
  gap.length = 1;

  it.each<[string, unknown]>([
    ['nothing', undefined],
    ['NaN', Number.NaN],
    ['an infinite number', -Infinity],
    ['a bigint', 5n],
    ['a date', new Date(0)],
    ['an amount that is NaN', { amount: Number.NaN, currency: 'EUR' }],
    ['an amount without a currency', { amount: 5 }],
    ['an amount of a class', new Amount()],
    ['an amount from the prototype', Object.create({ amount: 5, currency: 'EUR' })],
    ['an amount with a getter', getter('amount', 5, { currency: 'EUR' })],
    ['an amount with a hidden member more', hidden('note', 'net', { amount: 5, currency: 'EUR' })],
    ['an amount that is hidden', hidden('amount', 5, { currency: 'EUR' })],
    ['an amount with a symbol', { amount: 5, currency: 'EUR', [Symbol('note')]: 1 }],
    ['an amount with __proto__', JSON.parse('{"amount":5,"currency":"EUR","__proto__":{}}')],
    ['an empty object', {}],
    ['a list of a class', Texts.from(['a'])],
    ['a list with a gap', gap],
    ['a list with a getter', listWithGetter],
    ['a list with a member more', Object.assign(['a'], { note: 1 })],
    ['a list with null', ['a', null]],
  ])('never covers %s, though both sides hold the same object', (_name, value) => {
    expect(permitCovers(permit(entry(value)), change(value))).toBeNull();
  });

  it.each<[string, unknown]>([
    ['no list of changes', { source: 'words' }],
    ['changes that are no list', { source: 'words', changes: { 0: entry(), length: 1 } }],
    ['changes from the prototype', { __proto__: permit(entry()) }],
    ['changes under an own __proto__', JSON.parse('{"__proto__":{"changes":[]}}')],
    ['changes from a getter', getter('changes', [entry()], { source: 'words' })],
    ['an entry from the prototype', permit({ __proto__: entry() })],
    [
      'an entry with an own __proto__',
      permit(Object.assign(JSON.parse('{"__proto__":1}'), entry())),
    ],
    ['an entry with a getter', permit(getter('used', false, change()))],
    ['an entry that does not say it is unused', permit(change())],
    ['an entry used in a way nobody knows', permit({ ...entry(), used: 0 })],
    ['an entry with a member more', permit({ ...entry(), all: true })],
    [
      'a value from a getter',
      permit({ ...entry(), values: [getter('value', 'Lost', { fieldId: 'stage' })] }),
    ],
    ['a field twice', permit({ ...entry(), values: [...entry().values, ...entry().values] })],
    ['null in the place of an entry', permit(null)],
    ['a text', 'words'],
    ['nothing', undefined],
  ])('a permit with %s covers nothing', (_name, given) => {
    expect(permitCovers(given as Permit, change())).toBeNull();
  });

  it('never covers a change that is none: a field twice, no type, an unknown kind', () => {
    const odd: Record<string, unknown>[] = [
      { values: [...change().values, ...change().values] },
      { typeId: undefined },
      { typeId: '' },
      { recordId: '' },
      { recordId: null },
      { kind: 'remove' },
      { kind: undefined },
      { values: undefined },
      { all: true },
    ];
    for (const part of odd) {
      const wanted = { ...change(), ...part } as PlannedChange;
      const same = permit({ ...wanted, used: false });
      expect(permitCovers(same, wanted), JSON.stringify(part)).toBeNull();
    }
  });

  it('never covers a value with a member more, in the entry, in the change or in both', () => {
    const more = { ...change(), values: [{ fieldId: 'stage', value: 'Lost', mode: 'append' }] };
    expect(permitCovers(permit({ ...more, used: false }), change())).toBeNull();
    expect(permitCovers(permit(entry()), more)).toBeNull();
    expect(permitCovers(permit({ ...more, used: false }), more)).toBeNull();
  });

  it('never covers a create that names a record, also when the entry names it', () => {
    const wanted: PlannedChange = { ...change(), kind: 'create' };
    expect(permitCovers(permit({ ...wanted, used: false }), wanted)).toBeNull();
  });
});

// ---------- covers of the rows ----------

const [typeId, id, name, amount, tags, note] = Array.from({ length: 6 }, () => newId()) as [
  string,
  string,
  string,
  string,
  string,
  string,
];
const values = {
  [name]: 'Acme',
  [amount]: { amount: 50_000, currency: 'EUR' },
  [tags]: ['new', 'warm'],
  [note]: null,
};
const listed = Object.entries(values).map(([fieldId, value]) => ({ fieldId, value }));
const created = () => permit({ kind: 'create', typeId, values: listed, used: false });
const updated = () => permit({ kind: 'update', typeId, recordId: id, values: listed, used: false });

/** What `covers` of the row says of an input the procedure takes as it is. */
function covers(path: 'create' | 'update', given: Permit | null, input: unknown): number | null {
  const schema = contract.records[path]['~orpc'].inputSchema as z.ZodType;
  expect(schema.safeParse(input).success).toBe(true);
  return coversRaw(path, given, input);
}
function coversRaw(path: 'create' | 'update', given: Permit | null, input: unknown): number | null {
  const rule = ruleOf(`records.${path}`);
  if (rule?.class !== 'write' || !rule.covers) throw new Error(`records.${path} has no covers`);
  return rule.covers(given, input);
}

describe('covers of records.create and records.update', () => {
  it('are the only ones there are', () => {
    const paths = [...allRules()].filter(([, rule]) => 'covers' in rule).map(([path]) => path);
    expect(paths.sort()).toEqual(['records.create', 'records.update']);
  });

  it('cover the same type, record and values, null among them, and ignore command id and version', () => {
    const commandId = crypto.randomUUID();
    expect(covers('create', created(), { typeId, values })).toBe(0);
    expect(covers('create', created(), { typeId, values, commandId })).toBe(0);
    expect(covers('update', updated(), { typeId, id, values, expectedVersion: 3, commandId })).toBe(
      0,
    );
    expect(covers('create', null, { typeId, values })).toBeNull();
    const { [note]: _, ...less } = values;
    expect(covers('create', created(), { typeId, values: less })).toBeNull();
    expect(covers('create', created(), { typeId, values: { ...less, [note]: '' } })).toBeNull();
    expect(
      covers('create', created(), { typeId, values: { ...values, [newId()]: null } }),
    ).toBeNull();
  });

  it('do not mix a create with an update, nor one record with another', () => {
    const update = { typeId, id, values, expectedVersion: 3 };
    expect(covers('update', created(), update)).toBeNull();
    expect(covers('create', updated(), { typeId, values })).toBeNull();
    expect(covers('update', updated(), { ...update, id: newId() })).toBeNull();
    expect(covers('update', updated(), { ...update, typeId: newId() })).toBeNull();
  });

  it('never cover a create that names an id, whatever the permit says of it', () => {
    expect(covers('create', created(), { typeId, id, values })).toBeNull();
    const named = permit({ ...created().changes[0], recordId: id });
    expect(covers('create', named, { typeId, id, values })).toBeNull();
    expect(covers('create', updated(), { typeId, id, values })).toBeNull();
  });

  it('never cover an input with a member nobody knows', () => {
    expect(covers('create', created(), { typeId, values, force: true })).toBeNull();
    const update = { typeId, id, values, expectedVersion: 3 };
    expect(covers('update', updated(), { ...update, recordId: id })).toBeNull();
    expect(covers('update', updated(), { ...update, force: undefined })).toBeNull();
  });

  it('cover the same change a second time only through a second entry', () => {
    const given = created();
    const input = { typeId, values };
    expect(covers('create', given, input)).toBe(0);
    (given.changes[0] as Entry).used = true;
    expect(covers('create', given, input)).toBeNull();
    given.changes.push(...created().changes);
    expect(covers('create', given, input)).toBe(1);
  });

  it('never cover an input that is not what it looks like', () => {
    const input = { typeId, values };
    const odd: unknown[] = [
      undefined,
      null,
      [],
      'text',
      { __proto__: input },
      getter('values', values, { typeId }),
      { typeId },
      { typeId, values: listed },
      { typeId, values: { __proto__: values } },
      { typeId, values: getter(name, 'Acme', { ...values }) },
      { typeId, values: Object.assign(JSON.parse('{"__proto__":"x"}'), values) },
    ];
    // The contract drops a field of that name, so what is saved would not be what the permit holds.
    const proto = { fieldId: '__proto__', value: 'x' };
    const named = permit({ kind: 'create', typeId, values: [...listed, proto], used: false });
    expect(coversRaw('create', named, odd.at(-1))).toBeNull();
    odd.forEach((each, i) => {
      expect(coversRaw('create', created(), each), String(i)).toBeNull();
    });
  });
});

describe('takeCovered', () => {
  it('gives an entry to one of two equal calls that run side by side', async () => {
    const [typeId, fieldId] = [newId(), newId()];
    const rule = ruleOf('records.create');
    const covers = rule?.class === 'write' ? rule.covers : undefined;
    const entry = () => ({
      kind: 'create' as const,
      typeId,
      values: [{ fieldId, value: 'Norr' }],
      used: false,
    });
    const permit: Permit = { source: 'words', changes: [entry()] };
    const input = { typeId, values: { [fieldId]: 'Norr' } };
    const call = async () => {
      const covered = takeCovered(covers, permit, { ...input, commandId: newId() });
      await Promise.resolve();
      return decide({ ...RUNS, covered });
    };
    expect(await Promise.all([call(), call()])).toEqual(['run', 'ask']);
    expect(permit.changes[0]?.used).toBe(true);
    permit.changes.push(entry());
    expect(takeCovered(covers, permit, { typeId, values: { [fieldId]: 'Nord' } })).toBe(false);
    expect(permit.changes[1]?.used).toBe(false);
    // Without a permit, and for a row no permit can name.
    expect(takeCovered(covers, null, input)).toBe(false);
    expect(takeCovered(undefined, permit, input)).toBe(false);
    expect(takeCovered(() => 7, permit, input)).toBe(false);
  });
});
