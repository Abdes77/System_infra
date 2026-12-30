// @vitest-environment node
// The names of the authors of comments, asked apart from the comments.
import { NO_ACCOUNT_FACTS, type WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json } from '../../posts/test/walk/run.ts';
import { accountOf } from '../src/account-of.ts';
import { names } from '../src/names.ts';

const ACCOUNT = { externalId: '1000001', parentExternalId: null, facts: NO_ACCOUNT_FACTS };
const ORG = 'urn:li:organization:2';
const ADA = 'urn:li:person:aB3dEf';
const BEA = 'urn:li:person:z-Z_9';
const BASE = 'https://api.linkedin.com';
const organizations = json(200, { results: { 2: { id: 2, localizedName: 'Example Company' } } });
const people = (...entries: object[]): WireResponse =>
  json(200, { results: Object.fromEntries(entries.map((e, i) => [`(id:${i})`, e])) });
const ada = { id: 'aB3dEf', localizedFirstName: 'Ada', localizedLastName: 'Example' };

describe('asking for names', () => {
  it('asks the organisations first, then the persons, in the account', () => {
    const first = names.request(ACCOUNT, [ADA, ORG, BEA], null);
    expect(first.url).toBe(`${BASE}/rest/organizationsLookup?ids=List(2)`);
    const second = names.request(ACCOUNT, [ADA, ORG, BEA], 'people');
    expect(second.url).toBe(`${BASE}/v2/people?ids=List((id:aB3dEf),(id:z-Z_9))`);
    expect(second.headers).not.toHaveProperty('linkedin-version');
    for (const r of [first, second]) expect(accountOf(r)).toBe('1000001');
  });

  it('asks the persons at once where there are no organisations', () => {
    expect(names.request(ACCOUNT, [ADA], null).url).toBe(`${BASE}/v2/people?ids=List((id:aB3dEf))`);
  });

  it('leaves out refs of another kind', () => {
    const refs = ['urn:li:organizationBrand:4', 'urn:li:company:5', 'x', ADA];
    expect(names.request(ACCOUNT, refs, null).url).toBe(`${BASE}/v2/people?ids=List((id:aB3dEf))`);
  });

  it('is a TypeError with nobody to ask, with more than 50 of a kind, and for another page', () => {
    for (const refs of [[], ['x']]) {
      expect(() => names.request(ACCOUNT, refs, null)).toThrow(TypeError);
    }
    expect(() => names.request(ACCOUNT, [ORG], 'people')).toThrow(TypeError);
    expect(() => names.request(ACCOUNT, [ADA], 'other')).toThrow(TypeError);
    const persons = Array.from({ length: 51 }, (_, i) => `urn:li:person:p${i}`);
    const orgs = Array.from({ length: 51 }, (_, i) => `urn:li:organization:${i}`);
    for (const refs of [persons, orgs]) {
      expect(() => names.request(ACCOUNT, refs, null)).toThrow(TypeError);
    }
    expect(() => names.request(ACCOUNT, persons.slice(1), null)).not.toThrow();
    expect(() =>
      names.request(ACCOUNT, [...persons.slice(1), 'urn:li:person:p1'], null),
    ).not.toThrow();
  });
});

describe('reading names', () => {
  it('gives the organisations and names the persons as next', () => {
    expect(names.read(organizations, [ADA, ORG], null)).toStrictEqual({
      ok: true,
      value: { items: [{ ref: ORG, name: 'Example Company' }], next: 'people' },
    });
  });

  it('names no next step for one kind alone', () => {
    expect(names.read(organizations, [ORG], null)).toMatchObject({ value: { next: null } });
    expect(names.read(people(ada), [ADA], null)).toMatchObject({ value: { next: null } });
  });

  it('finds persons by the id of the entry, whatever the key under results', () => {
    expect(names.read(people(ada), [BEA, ADA], 'people')).toStrictEqual({
      ok: true,
      value: { items: [{ ref: ADA, name: 'Ada Example' }], next: null },
    });
  });

  it('takes a name in one part, and leaves out who has none or is missing', () => {
    const answer = people(
      { id: 'aB3dEf', localizedFirstName: 'Ada' },
      { id: 'z-Z_9' },
      { localizedFirstName: 'Nobody' },
    );
    expect(names.read(answer, [ADA, BEA], null)).toMatchObject({
      value: { items: [{ ref: ADA, name: 'Ada' }] },
    });
    expect(names.read(people(), [ADA], null)).toStrictEqual({
      ok: true,
      value: { items: [], next: null },
    });
  });

  it('gives one name to a ref that stands twice', () => {
    expect(names.read(people(ada), [ADA, ADA], null)).toMatchObject({
      value: { items: [{ ref: ADA, name: 'Ada Example' }] },
    });
  });

  it('never gives a person the name of an organisation, or the other way round', () => {
    const mixed = people({ id: 'aB3dEf', localizedName: 'Example Company' });
    expect(names.read(mixed, [ADA], null)).toMatchObject({ value: { items: [] } });
    const person = json(200, { results: { 2: { id: 2, localizedFirstName: 'Ada' } } });
    expect(names.read(person, [ORG], null)).toMatchObject({ value: { items: [] } });
  });

  it('is unclear without results', () => {
    for (const body of [{}, { results: [] }, { results: null }]) {
      expect(names.read(json(200, body), [ADA], null)).toMatchObject({
        error: { class: 'unclear' },
      });
    }
  });

  it('a 403 for the persons after the organisations came is an error without a name in it', () => {
    expect(names.read(organizations, [ORG, ADA], null).ok).toBe(true);
    const refused = names.read(
      json(403, { status: 403, message: 'Ada Example' }),
      [ORG, ADA],
      'people',
    );
    expect(refused).toStrictEqual({
      ok: false,
      error: { class: 'refused', code: 'no_right', retryAfterMs: null },
    });
    expect(names.read(bare(403), [ADA], null)).toMatchObject({ error: { class: 'unclear' } });
  });
});
