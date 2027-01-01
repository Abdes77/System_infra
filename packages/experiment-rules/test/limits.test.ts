// @vitest-environment node
// What holds for every list of limits, beside the frozen cases (`cases.test.ts`), with `fast-check` and a fixed
// seed, and the doubts the cases do not name.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Facts, FactValue, LimitSpec, StaffLimits } from '../src/index.ts';
import { checkFacts, limitsComplete, missingCodes } from '../src/index.ts';

type Missing = Parameters<typeof checkFacts>[4];

const SEED = { seed: 704, numRuns: 1000 };

// Few names and few values, so that specs, values, facts and waived keys often meet.
const code = fc.constantFrom('floor', 'cap', 'channels', 'constructor');
const act = fc.constantFrom('price.set', 'message.send');
const factName = fc.constantFrom('amount', 'channel', 'constructor');
const currency = fc.constantFrom('EUR', 'SEK');
const text = fc.constantFrom('email', 'sms', 'phone');
const texts = fc.array(text, { maxLength: 3 });
const whole = fc.integer({ min: 0, max: 3 });
const value: fc.Arbitrary<FactValue> = fc.oneof(whole, fc.boolean(), text, texts, fc.constant(1.5));

const spec: fc.Arbitrary<LimitSpec> = fc.record({
  code,
  kind: fc.constantFrom('never' as const, 'most' as const),
  act,
  fact: factName,
  op: fc.constantFrom(
    'is' as const,
    'in' as const,
    'none_of' as const,
    'all_of' as const,
    'below' as const,
    'at_least' as const,
    'at_most' as const,
  ),
  value: fc.oneof(
    fc.record({ fixed: value }),
    fc.record(
      {
        staff: fc.constant(true as const),
        type: fc.constantFrom('number' as const, 'switch' as const, 'list' as const),
        per: fc.constant('currency' as const),
      },
      { requiredKeys: ['staff', 'type'] },
    ),
  ),
});
const specs = fc.array(spec, { maxLength: 4 });

const keys = code.chain((c) => fc.constantFrom(c, `${c}:EUR`, `${c}:SEK`));
const values = fc.dictionary(keys, value, { maxKeys: 8 });
const facts: fc.Arbitrary<Facts> = fc
  .tuple(fc.dictionary(factName, value), fc.option(currency, { nil: undefined }))
  .map(([named, money]) => (money === undefined ? named : { ...named, currency: money }));
const waived = fc.array(keys, { maxLength: 5 });
const missing: fc.Arbitrary<Missing> = fc.oneof(
  fc.constant('skip' as const),
  fc.record({ waived }),
);

const limits = (of: Record<string, FactValue>): StaffLimits => ({
  rev: 1,
  values: of,
  complete: false,
});

describe('checkFacts', () => {
  it('refuses with skip and no values only for limits of the code and missing facts', async () => {
    await fc.assert(
      fc.property(specs, act, facts, (list, done, known) => {
        const answer = checkFacts(list, limits({}), done, known, 'skip');
        if (answer.ok || answer.kind === 'fact_missing') return;
        expect(answer.kind).not.toBe('limit_missing');
        expect(list.some((s) => s.code === answer.code && 'fixed' in s.value)).toBe(true);
      }),
      SEED,
    );
  });

  it('keeps refusing a challenger when a value is removed, unless its key is waived', async () => {
    const removed = values.chain((all) =>
      fc.record({
        all: fc.constant(all),
        key: Object.keys(all).length > 0 ? fc.constantFrom(...Object.keys(all)) : keys,
      }),
    );
    await fc.assert(
      fc.property(specs, act, facts, waived, removed, (list, done, known, free, { all, key }) => {
        fc.pre(!free.includes(key));
        const rest = Object.fromEntries(Object.entries(all).filter(([name]) => name !== key));
        const before = checkFacts(list, limits(all), done, known, { waived: free });
        const after = checkFacts(list, limits(rest), done, known, { waived: free });
        if (!before.ok) expect(after.ok).toBe(false);
      }),
      SEED,
    );
  });

  it('keeps refusing when a spec is added to an act that is already named', async () => {
    await fc.assert(
      fc.property(
        specs,
        spec,
        fc.nat(4),
        values,
        facts,
        missing,
        (list, added, at, all, known, mode) => {
          const done = list[0]?.act;
          fc.pre(done !== undefined);
          const longer = [...list.slice(0, at), added, ...list.slice(at)];
          const before = checkFacts(list, limits(all), done as string, known, mode);
          const after = checkFacts(longer, limits(all), done as string, known, mode);
          if (!before.ok) expect(after.ok).toBe(false);
        },
      ),
      SEED,
    );
  });

  it('does not depend on the order or the repeats of any list of texts', async () => {
    const other = (list: unknown): unknown =>
      Array.isArray(list) ? [...list, ...list].reverse() : list;
    const turned = <T>(record: Readonly<Record<string, T>>) =>
      Object.fromEntries(Object.entries(record).map(([name, m]) => [name, other(m) as T]));
    await fc.assert(
      fc.property(specs, act, values, facts, missing, (list, done, all, known, mode) => {
        const turnedSpecs = list.map((s) =>
          'fixed' in s.value ? { ...s, value: { fixed: other(s.value.fixed) as FactValue } } : s,
        );
        const turnedMode = mode === 'skip' ? mode : { waived: other(mode.waived) as string[] };
        expect(
          checkFacts(turnedSpecs, limits(turned(all)), done, turned(known), turnedMode),
        ).toEqual(checkFacts(list, limits(all), done, known, mode));
      }),
      SEED,
    );
  });

  it('takes a fact for a staff limit only when it is of the type of the limit and fits the op', async () => {
    const isWhole = (fact: unknown) => Number.isSafeInteger(fact);
    const isSwitch = (fact: unknown) => typeof fact === 'boolean';
    const isList = (fact: unknown) => Array.isArray(fact);
    const isTextOrList = (fact: unknown) => typeof fact === 'string' || isList(fact);
    // A pair of type and op that is not here takes no fact at all.
    const TAKES: Record<string, (fact: unknown) => boolean> = {
      'number is': isWhole,
      'number below': isWhole,
      'number at_least': isWhole,
      'number at_most': isWhole,
      'switch is': isSwitch,
      'list in': isTextOrList,
      'list none_of': isTextOrList,
      'list all_of': isList,
    };
    const VALUES = { number: 2, switch: true, list: ['email'] };
    const staffSpec = spec.filter((s) => 'staff' in s.value);
    await fc.assert(
      fc.property(staffSpec, value, currency, (one, fact, money) => {
        if (!('staff' in one.value)) return;
        const { type, per } = one.value;
        const key = per ? `${one.code}:${money}` : one.code;
        const known = { [one.fact]: fact, currency: money };
        const isFact = TAKES[`${type} ${one.op}`]?.(fact) ?? false;
        for (const all of [{}, { [key]: VALUES[type] }]) {
          for (const mode of ['skip', { waived: [key] }, { waived: [] }] as const) {
            const answer = checkFacts([one], limits(all), one.act, known, mode);
            if (isFact) expect(answer).not.toMatchObject({ kind: 'fact_missing' });
            else expect(answer).toEqual({ ok: false, code: one.code, kind: 'fact_missing' });
          }
        }
      }),
      SEED,
    );
  });

  it('refuses what it cannot read', () => {
    const one = (op: LimitSpec['op'], fixed: FactValue): LimitSpec[] => [
      { code: 'x', kind: 'never', act: 'a.b', fact: 'f', op, value: { fixed } },
    ];
    const ask = (list: LimitSpec[], fact: unknown) =>
      checkFacts(list, limits({}), 'a.b', { f: fact as FactValue }, 'skip').ok;
    // A hole in a list is a member that is no text.
    expect(ask(one('none_of', ['free']), new Array(2))).toBe(false);
    // A limit value that does not fit the op holds for nothing.
    expect(ask(one('below', '10'), 5)).toBe(false);
    expect(ask(one('at_least', 1.5), 5)).toBe(false);
    expect(ask(one('in', 'email'), 'email')).toBe(false);
    expect(ask(one('none_of', 'email'), 'sms')).toBe(false);
    expect(ask(one('other' as LimitSpec['op'], 1), 1)).toBe(false);
  });

  it('takes an empty currency for a missing one, and a text of waived keys for none', () => {
    const list: LimitSpec[] = [
      {
        code: 'floor',
        kind: 'never',
        act: 'price.set',
        fact: 'amount',
        op: 'at_least',
        value: { staff: true, type: 'number', per: 'currency' },
      },
    ];
    const ask = (money: string, mode: Missing) =>
      checkFacts(list, limits({}), 'price.set', { amount: 1, currency: money }, mode);
    expect(ask('', 'skip')).toEqual({ ok: false, code: 'floor', kind: 'fact_missing' });
    expect(ask('EUR', { waived: 'floor:EUR' as unknown as string[] })).toEqual({
      ok: false,
      code: 'floor:EUR',
      kind: 'limit_missing',
    });
  });
});

describe('missingCodes and limitsComplete', () => {
  const currencies = fc.array(currency, { maxLength: 3 });

  it('names exactly the keys for which a challenger is refused as limit_missing', async () => {
    await fc.assert(
      fc.property(spec, values, currency, (one, all, money) => {
        fc.pre('staff' in one.value);
        const { type } = one.value as { type: 'number' | 'switch' | 'list' };
        // A fact of the type of the limit, or its value is never asked for.
        const staff = { ...one, op: type === 'list' ? ('all_of' as const) : ('is' as const) };
        const fact = { number: 1, switch: true, list: ['email'] }[type];
        const answer = checkFacts(
          [staff],
          limits(all),
          staff.act,
          { [staff.fact]: fact, currency: money },
          { waived: [] },
        );
        const refused = !answer.ok && answer.kind === 'limit_missing' ? [answer.code] : [];
        expect(missingCodes([staff], all, [money])).toEqual(refused);
      }),
      SEED,
    );
  });

  it('is never complete with a limit per currency and no currency', async () => {
    const price = spec.filter((s) => 'staff' in s.value && s.value.per === 'currency');
    await fc.assert(
      fc.property(specs, price, values, fc.boolean(), (list, one, all, confirmed) => {
        expect(limitsComplete([...list, one], all, [], confirmed)).toBe(false);
      }),
      SEED,
    );
  });

  it('lists the same keys in any order of the currencies', async () => {
    await fc.assert(
      fc.property(specs, values, currencies, (list, all, money) => {
        const turned = [...money, ...money].reverse();
        expect(missingCodes(list, all, turned).sort()).toEqual(
          missingCodes(list, all, money).sort(),
        );
      }),
      SEED,
    );
  });

  it('leave their inputs unchanged', async () => {
    await fc.assert(
      fc.property(
        specs,
        act,
        values,
        facts,
        missing,
        currencies,
        (list, done, all, known, mode, money) => {
          const inputs = { list, staff: limits(all), known, mode, money };
          const before = structuredClone(inputs);
          checkFacts(list, inputs.staff, done, known, mode);
          missingCodes(list, all, money);
          limitsComplete(list, all, money, true);
          expect(inputs).toEqual(before);
        },
      ),
      SEED,
    );
  });
});
