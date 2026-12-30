// The choices of the upgrade review (design part 4, 3.4): defaults give none, each status offers
// only what the server accepts, and only the picks that differ from the default are sent.
import type { ChangeItem, MergeUnit } from '@erp/api-contract-admin';
import { describe, expect, it } from 'vitest';
import {
  allowedTakes,
  applyChoices,
  buildChoices,
  type Picks,
  setBackUnits,
  takeOf,
} from '../src/routes/upgrades/choices';
import { planQuery } from '../src/routes/upgrades/queries';
import { describeUnit, foldedHead, isFolded, valueText } from '../src/routes/upgrades/unit-label';

const unit = (name: string, status: MergeUnit['status']): MergeUnit => ({
  unit: name,
  status,
  take: 'tenant',
  base: 'a',
  template: 'b',
  tenant: 'c',
});
const merged = (id: string, units: MergeUnit[]): ChangeItem => ({
  id,
  kind: 'page',
  key: id,
  change: 'merged',
  units,
});

it('names the choices an applied upgrade set back to the tenant`s', () => {
  const rule = { ...unit('/rules/t1/actions', 'both'), setBack: true as const };
  expect(setBackUnits([merged('r1', [rule, unit('/rules/t1/read', 'both')])])).toEqual([
    { objectId: 'r1', unit: '/rules/t1/actions' },
  ]);
  expect(setBackUnits(ITEMS)).toEqual([]);
});

const ITEMS: ChangeItem[] = [
  merged('p1', [
    unit('node:n1/settings/title', 'both'),
    unit('node:n2', 'gone'),
    unit('node:n3/place', 'tenant'),
  ]),
  merged('p2', [unit('/title/en', 'both'), unit('option:o1', 'gone')]),
  { id: 'f1', kind: 'field', key: 'f1', change: 'changed' },
];

describe('what each status offers', () => {
  it('tenant and both: keep or take the template; gone: keep or drop', () => {
    expect(allowedTakes('tenant')).toEqual(['tenant', 'template']);
    expect(allowedTakes('both')).toEqual(['tenant', 'template']);
    expect(allowedTakes('gone')).toEqual(['tenant', 'drop']);
  });

  it('a pick the status does not allow is the default', () => {
    const picks: Picks = { p1: { 'node:n2': 'template', 'node:n1/settings/title': 'drop' } };
    const [p1] = ITEMS as [ChangeItem];
    const [first, second] = p1.units as [MergeUnit, MergeUnit];
    expect(takeOf(picks, 'p1', second)).toBe('tenant');
    expect(takeOf(picks, 'p1', first)).toBe('tenant');
    expect(buildChoices(ITEMS, picks)).toEqual({});
  });
});

describe('buildChoices', () => {
  it('an untouched screen gives no choices and no `choices` for the call', () => {
    expect(buildChoices(ITEMS, {})).toEqual({});
    expect(applyChoices('t1', ITEMS, {})).toBeUndefined();
  });

  it('keeping the tenant explicitly is the default and is not sent', () => {
    expect(
      applyChoices('t1', ITEMS, { p1: { 'node:n1/settings/title': 'tenant' } }),
    ).toBeUndefined();
  });

  it('two objects, several units: only the differing picks, by object and unit, for this tenant', () => {
    const picks: Picks = {
      p1: { 'node:n1/settings/title': 'template', 'node:n2': 'drop', 'node:n3/place': 'tenant' },
      p2: { '/title/en': 'template' },
    };
    expect(buildChoices(ITEMS, picks)).toEqual({
      p1: { 'node:n1/settings/title': 'template', 'node:n2': 'drop' },
      p2: { '/title/en': 'template' },
    });
    expect(applyChoices('t1', ITEMS, picks)).toEqual({
      t1: {
        p1: { 'node:n1/settings/title': 'template', 'node:n2': 'drop' },
        p2: { '/title/en': 'template' },
      },
    });
  });

  it('an object whose picks all equal the default is left out', () => {
    const choices = buildChoices(ITEMS, {
      p1: { 'node:n3/place': 'tenant' },
      p2: { 'option:o1': 'drop' },
    });
    expect(choices).toEqual({ p2: { 'option:o1': 'drop' } });
  });

  it('ignores picks for objects or units the plan does not have, and items that are not merged', () => {
    const picks: Picks = {
      f1: { x: 'template' },
      nope: { y: 'drop' },
      p1: { 'node:zzz': 'template' },
    };
    expect(buildChoices(ITEMS, picks)).toEqual({});
  });
});

describe('unit names in words', () => {
  it('names blocks, options, rules and members', () => {
    const id = '0123456789abcdef';
    expect(describeUnit(`node:${id}`)).toEqual({ key: 'node', values: { id: '89abcdef' } });
    expect(describeUnit(`node:${id}/settings/title`)).toEqual({
      key: 'nodeSetting',
      values: { id: '89abcdef', name: 'title' },
    });
    expect(describeUnit(`node:${id}/settings`).key).toBe('nodeSettings');
    expect(describeUnit(`node:${id}/on/click`).key).toBe('nodeOn');
    expect(describeUnit(`node:${id}/place`).key).toBe('nodePlace');
    expect(describeUnit(`node:${id}/visibleWhen`).key).toBe('nodeVisibleWhen');
    expect(describeUnit(`option:${id}/label/en`)).toEqual({
      key: 'optionLabel',
      values: { id: '89abcdef', name: 'en' },
    });
    expect(describeUnit(`option:${id}/place`).key).toBe('optionPlace');
    expect(describeUnit('/root').key).toBe('root');
    expect(describeUnit('/title/en')).toEqual({
      key: 'text',
      values: { member: 'title', name: 'en' },
    });
    expect(describeUnit('/grants/config.publish').key).toBe('grant');
    expect(describeUnit(`/rules/${id}/read`).key).toBe('ruleAction');
    expect(describeUnit(`/rules/${id}`).key).toBe('rule');
    expect(describeUnit('/params')).toEqual({ key: 'member', values: { path: '/params' } });
  });
});

describe('values', () => {
  it('a missing value is not text; short values stay on one line; long ones fold', () => {
    expect(valueText(undefined)).toBeUndefined();
    expect(valueText({ a: 1 })).toBe('{"a":1}');
    const long = valueText({ text: 'x'.repeat(200) }) as string;
    expect(isFolded(long)).toBe(true);
    expect(foldedHead(long).length).toBeLessThanOrEqual(81);
    expect(isFolded('{"a":1}')).toBe(false);
  });
});

describe('the plan the review shows', () => {
  it('is not replaced while the screen is open, and is asked again on a later visit', () => {
    const options = planQuery('t1', 'tpl', 3);
    expect(options.queryKey).toEqual(['upgrades', 'plan', 't1', 'tpl', 3]);
    expect(options.staleTime).toBe(Number.POSITIVE_INFINITY);
    expect(options.refetchOnWindowFocus).toBe(false);
    // Kept in no cache once the screen is left: a stale plan is never shown again.
    expect(options.gcTime).toBe(0);
  });
});
