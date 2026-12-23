// @vitest-environment node
// Searching for places and interests (Q41.914) beyond the fixtures.
import { describe, expect, it } from 'vitest';
import { findTargets } from '../src/find-targets.ts';
import type { Refusal } from '../src/refuse.ts';
import type { WireContext } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf } from './support.ts';

const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2027-01-05T15:00:00.000Z',
};
type Input = Parameters<typeof findTargets.build>[1];
const place: Input = { query: 'Springfield', kind: 'place', country: 'US' };
const interest: Input = { query: 'garden', kind: 'interest', country: null };
const parse = (input: Input, data: unknown) =>
  findTargets.parse(ctx, input, {
    status: 200,
    headers: {},
    body: bytesOf(JSON.stringify({ code: 0, data })),
  });
const lacks = (field: string) => ({
  ok: false,
  error: { class: 'unknown', code: 'answer_incomplete', field, outcome: 'unknown' },
});

describe('the search', () => {
  it('only reads, for places too', () => {
    expect(findTargets.effect).toBe('read');
    expect(findTargets.build(ctx, place).method).toBe('POST');
    expect(findTargets.build(ctx, interest).method).toBe('GET');
  });

  it('sends the text as it is, as the only keyword', () => {
    const query = 'home & "garden", 50 %';
    const { url } = findTargets.build(ctx, { ...interest, query });
    expect(JSON.parse(new URL(url).searchParams.get('search_keywords') as string)).toEqual([query]);
    const body = JSON.parse(findTargets.build(ctx, { ...place, query }).body as string);
    expect(body.keywords).toEqual([query]);
    expect(body.geo_types).not.toContain('ZIP_CODE');
  });

  it.each<[object, Refusal, string]>([
    [{ kind: 'audience' }, 'not_supported', 'kind'],
    [{ kind: 'industry' }, 'not_supported', 'kind'],
    [{ kind: 'job_function' }, 'not_supported', 'kind'],
    [{ kind: 'seniority' }, 'not_supported', 'kind'],
    [{ kind: 'firm_size' }, 'not_supported', 'kind'],
    [{ query: '' }, 'text_not_supported', 'query'],
    [{ query: '  ' }, 'text_not_supported', 'query'],
    [{ query: 'x'.repeat(101) }, 'too_long', 'query'],
    [{ kind: 'place', country: 'USA' }, 'not_supported', 'country'],
    [{ kind: 'place', country: '' }, 'not_supported', 'country'],
  ])('%j is refused: %s', (changes, code, field) => {
    expectRefusal(() => findTargets.build(ctx, { ...interest, ...changes } as Input), code, field);
  });

  it('takes an interest of 100 characters', () => {
    expect(() => findTargets.build(ctx, { ...interest, query: 'x'.repeat(100) })).not.toThrow();
  });
});

describe('the places', () => {
  const row = (name: string, geo_id: string, parent_id: string, geo_type: string, more = {}) => ({
    name,
    status_info: { status: 'ENABLED', reason: null },
    geo: { geo_id, geo_type, parent_id, region_code: 'US' },
    ...more,
  });
  const parents = [
    row('Illinois', '11', '1', 'PROVINCE'),
    row('Missouri', '12', '1', 'PROVINCE'),
    row('United States', '1', '0', 'COUNTRY'),
  ];

  it('of one name are told apart by where they lie', () => {
    const rows = [
      row('Springfield', '21', '11', 'CITY'),
      row('Springfield', '22', '12', 'CITY'),
      row('Springfield', '23', '99', 'DMA'),
    ];
    expect(parse(place, { targeting_tag_list: rows, parent_tags: parents })).toEqual({
      ok: true,
      value: [
        { id: '21', label: 'Springfield, Illinois (city or county, US)' },
        { id: '22', label: 'Springfield, Missouri (city or county, US)' },
        { id: '23', label: 'Springfield (DMA, US)' },
      ],
    });
  });

  it('are only those that can be used, and no zip codes', () => {
    const off = (status_info: unknown) => row('Springfield', '21', '11', 'CITY', { status_info });
    const rows = [
      off({ status: 'DISABLED', reason: 'OFFLINE' }),
      off({}),
      off(null),
      row('62701', '8840000462701', '21', 'ZIP_CODE'),
      row('Odd', '5', '1', 'constructor'),
    ];
    expect(parse(place, { targeting_tag_list: rows })).toEqual({ ok: true, value: [] });
    expect(parse(place, { targeting_tag_list: null })).toEqual({ ok: true, value: [] });
  });

  it('whose parents run in a circle are read all the same', () => {
    const circle = [row('A', '31', '32', 'CITY'), row('B', '32', '31', 'PROVINCE')];
    const answer = parse(place, { targeting_tag_list: [circle[0]], parent_tags: circle });
    expect(answer).toMatchObject({ ok: true, value: [{ id: '31' }] });
  });

  it('are an error when a part is missing', () => {
    expect(parse(place, {})).toMatchObject(lacks('targeting_tag_list'));
    const list = (changes: object) => ({
      targeting_tag_list: [{ ...row('Springfield', '21', '11', 'CITY'), ...changes }],
    });
    expect(parse(place, list({ name: null }))).toMatchObject(lacks('name'));
    const geo = { geo_type: 'CITY', region_code: 'US' };
    expect(parse(place, list({ geo }))).toMatchObject(lacks('geo_id'));
    const nowhere = { geo_type: 'CITY', geo_id: '21' };
    expect(parse(place, list({ geo: nowhere }))).toMatchObject(lacks('region_code'));
  });
});

describe('the interests', () => {
  const answer = (search_result: unknown) => ({ general_interest: { search_result } });

  it('are found whatever TikTok made of the keyword', () => {
    const rows = [{ id: '26100', name: 'Garden' }];
    for (const keyword of ['garden', 'Garden', '__proto__']) {
      const data = JSON.parse(`{"${keyword}":${JSON.stringify(rows)}}`);
      expect(parse(interest, answer(data))).toEqual({
        ok: true,
        value: [{ id: '26100', label: 'Garden' }],
      });
    }
  });

  it('are none for an empty answer, and an error for another form', () => {
    for (const none of [null, {}, { garden: [] }, { garden: null }]) {
      expect(parse(interest, answer(none))).toEqual({ ok: true, value: [] });
    }
    for (const wrong of [undefined, [], 'x', { garden: {} }]) {
      expect(parse(interest, answer(wrong))).toMatchObject(lacks('search_result'));
    }
    expect(parse(interest, answer({ garden: [{ name: 'Garden' }] }))).toMatchObject(lacks('id'));
    expect(parse(interest, answer({ garden: [{ id: '1' }] }))).toMatchObject(lacks('name'));
  });
});
