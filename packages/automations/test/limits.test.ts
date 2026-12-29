// @vitest-environment node
// `mayAct` against a second, plain evaluation: it answers `ok` exactly when no limit refuses.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { AutomationDef, LimitDef, PartValue } from '../src/index.ts';
import { mayAct } from '../src/index.ts';
import { load } from './cases/load.ts';

const { definitions } = load('starts.json');

const list = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** The plain reading of Q44.104: does this limit let the act through? */
function lets(
  limit: LimitDef,
  facts: Record<string, unknown>,
  values: Record<string, unknown>,
): boolean {
  if ('staff' in limit.value && !(limit.code in values)) return true;
  const value = 'fixed' in limit.value ? limit.value.fixed : values[limit.code];
  if (!(limit.fact in facts)) return false;
  const fact = facts[limit.fact];
  if (limit.op === 'below') return num(fact) && num(value) && Number(fact) < Number(value);
  if (limit.op === 'at_most') return num(fact) && num(value) && Number(fact) <= Number(value);
  if (limit.op === 'in') {
    if (!list(value) || !(typeof fact === 'string' || list(fact))) return false;
    return [fact].flat().every((x) => (value as string[]).includes(x as string));
  }
  return (
    (num(value) || typeof value !== 'number') &&
    typeof fact === typeof value &&
    JSON.stringify(fact) === JSON.stringify(value)
  );
}

describe('mayAct', () => {
  for (const name of ['reply', 'ads']) {
    const def = definitions[name] as AutomationDef;
    const odd = fc.constantFrom<unknown>('10', null, 1, Number.NaN, -Infinity, [1], {}, 'x');
    const pool = fc.constantFrom<PartValue>(
      true,
      false,
      0,
      2,
      3,
      10,
      11,
      30,
      31,
      200000,
      5000000,
      'email',
      'sms',
      'SEK',
      '499.00 SEK',
      ['email', 'chat'],
      ['search', 'display'],
      ['499.00 SEK'],
      [],
    );
    const any = fc.oneof({ weight: 8, arbitrary: pool }, { weight: 1, arbitrary: odd });
    const some = (keys: string[]) =>
      fc.record(Object.fromEntries(keys.map((key) => [key, any])), { requiredKeys: [] });

    it(`answers ok exactly when no limit of the act refuses (${name})`, async () => {
      await fc.assert(
        fc.property(
          fc.constantFrom(...def.acts),
          some(def.limits.map((l) => l.fact)),
          some(def.limits.filter((l) => 'staff' in l.value).map((l) => l.code)),
          (act, facts, values) => {
            const answer = mayAct(
              def,
              { rev: 1, complete: true, values: values as Record<string, PartValue> },
              { name: act, facts: facts as Record<string, PartValue> },
            );
            const open = def.limits
              .filter((l) => l.act === act)
              .every((l) => lets(l, facts, values));
            expect(answer.ok).toBe(open);
          },
        ),
        { seed: 44104, numRuns: 1000 },
      );
    });
  }

  it('refuses when a fact throws, and when the staff values are not there at all', () => {
    const def = definitions.ads as AutomationDef;
    const facts = {
      get raise_minor(): number {
        throw new Error('no');
      },
    };
    const limits = { rev: 1, complete: false, values: {} };
    expect(mayAct(def, limits, { name: 'raise_budget', facts })).toMatchObject({ ok: false });
    const reply = definitions.reply as AutomationDef;
    const unread = { rev: 1, complete: false } as unknown as typeof limits;
    expect(mayAct(reply, unread, { name: 'send_message', facts: {} })).toMatchObject({
      ok: false,
      kind: 'fact_missing',
    });
  });

  it('does not skip a hole in a list of texts', () => {
    const def = definitions.reply as AutomationDef;
    const channels: string[] = [];
    channels[1] = 'email';
    const facts = {
      own_record: true,
      channels,
      discount_percent: 0,
      prices: [],
      messages_today: 0,
    };
    const limits = { rev: 1, complete: true, values: {} };
    expect(mayAct(def, limits, { name: 'send_message', facts })).toEqual({
      ok: false,
      code: 'other_channel',
      kind: 'fact_missing',
    });
  });
});
