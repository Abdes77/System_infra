// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { findTargets } from '../src/targets.ts';
import type { WireResponse } from '../src/wire.ts';
import { jsonBody, readQuery, unknownNames } from './fields.ts';
import { CONTEXT, expectRequest, fixturesOf, responseOf } from './fixtures.ts';

type Input = Parameters<typeof findTargets.build>[1];
const PLACE: Input = { query: 'Lyon', kind: 'place', country: null };
const INTEREST: Input = { query: 'Home', kind: 'interest', country: null };
const HARMLESS = 'SELECT customer.id FROM customer LIMIT 1';

const answered = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const queryOf = (input: Input): string => {
  const request = findTargets.build(CONTEXT, input);
  expect(unknownNames(request)).toEqual([]);
  expect(accountOf(request)).toBe(CONTEXT.accountId);
  return (jsonBody(request) as { query: string }).query;
};
const parse = (input: Input, body: unknown) => findTargets.parse(CONTEXT, input, answered(body));
const unreadable = (why: string) => ({
  ok: false,
  error: {
    class: 'unknown',
    code: 'unreadable_answer',
    message: `The answer of Google cannot be read${why}.`,
    retryAfterMs: null,
    field: null,
    outcome: 'unknown',
  },
});

describe('findTargets, the fixtures', () => {
  const fixtures = fixturesOf('findTargets');

  it('only reads', () => {
    expect(findTargets.effect).toBe('read');
    expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
  });

  it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
    const input = f.input as Input;
    const request = findTargets.build(f.context, input);
    expect(unknownNames(request)).toEqual([]);
    expect(accountOf(request)).toBe(f.context.accountId);
    if (f.kind === 'build') expectRequest(request, f);
    else expect(findTargets.parse(f.context, input, responseOf(f))).toEqual(f.answer);
  });
});

describe('findTargets, the text', () => {
  it('is trimmed', () => {
    expect(queryOf({ ...PLACE, query: '  Lyon\n' })).toBe(queryOf(PLACE));
    expect(queryOf({ ...INTEREST, query: ' Home ' })).toBe(queryOf(INTEREST));
  });

  it.each(['', ' ', ' \n\t '])(
    'that is blank (%j) finds nothing and never asks for all',
    (query) => {
      for (const input of [PLACE, INTEREST]) {
        expect(queryOf({ ...input, query })).toBe(HARMLESS);
        const found = { results: [{ customer: { id: CONTEXT.accountId } }] };
        expect(parse({ ...input, query }, found)).toEqual({ ok: true, value: [] });
      }
    },
  );

  it('has at most 80 characters after trimming', () => {
    const long = 'é'.repeat(80);
    expect(queryOf({ ...PLACE, query: ` ${long} ` })).toContain(`'%${long}%'`);
    expect(queryOf({ ...PLACE, query: '🏠'.repeat(80) })).toContain('🏠');
    for (const query of [`${long}a`, 5 as unknown as string, null as unknown as string]) {
      expect(() => findTargets.build(CONTEXT, { ...PLACE, query })).toThrow(TypeError);
      expect(parse({ ...PLACE, query }, {})).toEqual(unreadable(''));
    }
  });

  it('with a control character inside is a TypeError', () => {
    expect(() => findTargets.build(CONTEXT, { ...PLACE, query: 'Ly\non' })).toThrow(TypeError);
  });

  it('cannot leave its quotes', () => {
    const query = queryOf({ ...INTEREST, query: "x' OR user_interest.name LIKE '%" });
    expect(readQuery(query).where).toHaveLength(2);
    expect(query).toContain("LIKE '%x\\' OR user[_]interest.name LIKE \\'[%]%'");
  });
});

describe('findTargets, the kind and the country', () => {
  it.each(['industry', 'job_function', 'seniority', 'firm_size', 'audience'] as const)(
    '%s is refused whatever comes back',
    (kind) => {
      const input: Input = { query: 'Home', kind, country: null };
      expect(queryOf(input)).toBe(HARMLESS);
      for (const response of [answered({}), answered({}, 500)]) {
        expect(findTargets.parse(CONTEXT, input, response)).toMatchObject({
          ok: false,
          error: { class: 'invalid', code: 'not_supported', field: 'kind', outcome: 'not_applied' },
        });
      }
    },
  );

  it.each(['', 'fr', 'FRA', 'F', 'F1', "F'", 'FR\n', undefined as unknown as string])(
    'the country %j is a TypeError',
    (country) => {
      for (const input of [PLACE, INTEREST]) {
        expect(() => findTargets.build(CONTEXT, { ...input, country })).toThrow(TypeError);
      }
    },
  );
});

describe('findTargets, the answer', () => {
  const interest = (n: number, more: object = { launchedToAll: true }) => ({
    userInterest: { userInterestId: String(2_000 + n), name: `Home ${n}`, ...more },
  });
  const channel = (advertisingChannelType: string) => ({
    availabilities: [{ channel: { availabilityMode: 'CHANNEL_TYPE', advertisingChannelType } }],
  });

  it('holds at most 25 interests, the first that can be used', () => {
    // Every third one is for another kind of campaign.
    const results = Array.from({ length: 100 }, (_, n) =>
      n % 3 === 0 ? interest(n, channel('DISPLAY')) : interest(n),
    );
    const wanted = Array.from({ length: 100 }, (_, n) => n)
      .filter((n) => n % 3 !== 0)
      .slice(0, 25)
      .map((n) => ({ id: String(2_000 + n), label: `Home ${n}` }));
    expect(parse(INTEREST, { fieldMask: 'customer.id', results })).toEqual({
      ok: true,
      value: wanted,
    });
  });

  it('looks at every availability of an interest', () => {
    const { availabilities } = channel('DISPLAY');
    const both = { availabilities: [...availabilities, ...channel('DEMAND_GEN').availabilities] };
    const none = { availabilities: [...availabilities, {}] };
    expect(
      parse(INTEREST, {
        fieldMask: 'customer.id',
        results: [interest(1, both), interest(2, none)],
      }),
    ).toEqual({
      ok: true,
      value: [{ id: '2001', label: 'Home 1' }],
    });
  });

  it.each([
    [PLACE, { results: {} }, ': results is not a list'],
    [PLACE, { results: [{}] }, ': geoTargetConstant is missing'],
    [PLACE, { results: [{ geoTargetConstant: { id: 'x' } }] }, ': id is not an id'],
    [PLACE, { results: [{ geoTargetConstant: { id: '5' } }] }, ': canonicalName is missing'],
    [INTEREST, { results: [null] }, ': userInterest is missing'],
    [
      INTEREST,
      { results: [interest(1, { name: 5, launchedToAll: true })] },
      ': name is not a text',
    ],
  ])('is unknown when it cannot be read, %#', (input, body, why) => {
    expect(parse(input, { fieldMask: 'customer.id', ...body })).toEqual(unreadable(why));
  });
});
