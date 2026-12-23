// The mapping of the release's taxonomy to the categories of the catalogue, and the share of
// places it maps, computed from the measured figures (tools/finder/measured/taxonomy.json).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../../checks/lib.mjs';
import { categoryOf } from '../categories.mjs';

const json = (path: string) => JSON.parse(readFileSync(join(repoRoot, path), 'utf8'));

const mapping: Record<string, string> = json('tools/finder/categories.json');
const list: { key: string; parent: string | null }[] = json(
  'packages/server/src/finder/catalogue/categories.json',
);
const taxonomy: {
  source: string;
  release: string;
  withoutValue: number;
  values: { value: string; hierarchy: string[]; places: number }[];
} = json('tools/finder/measured/taxonomy.json');

describe('the mapping', () => {
  const keys = new Set(list.map((c) => c.key));

  it('names only keys of the list, and only values of the taxonomy', () => {
    const values = new Set(taxonomy.values.flatMap((v) => v.hierarchy));
    for (const [value, key] of Object.entries(mapping)) {
      expect(keys.has(key), `${value} to ${key}`).toBe(true);
      expect(values.has(value), value).toBe(true);
    }
  });

  it('reaches every key but `other` and pure parents', () => {
    const targets = new Set(Object.values(mapping));
    const parents = new Set(list.map((c) => c.parent));
    const unreached = [...keys].filter((key) => !targets.has(key) && !parents.has(key));
    expect(unreached).toEqual(['other']);
    expect(targets.has('other')).toBe(false);
  });

  const keyOfValue = (value: string) => {
    const entry = taxonomy.values.find((v) => v.value === value);
    return categoryOf({ primary: value, hierarchy: entry?.hierarchy }).key;
  };

  it('gives a value that has the name of a key that key', () => {
    const named = taxonomy.values.map((v) => v.value).filter((value) => keys.has(value));
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((value) => keyOfValue(value) !== value)).toEqual([]);
  });

  // The hierarchy of the release puts these under a member with another category.
  it.each([
    ['home_service', 'home_services'],
    ['structural_engineer', 'engineering'],
    ['packing_service', 'mover'],
    ['television_station', 'broadcaster'],
    ['translating_and_interpreting_service', 'translator'],
    ['logging_contractor', 'forestry'],
    ['roadside_assistance', 'towing'],
    ['jail_or_prison', 'public_sector'],
    ['homeowner_association', 'housing_provider'],
    ['fertility_clinic', 'womens_health'],
    ['cancer_treatment_center', 'specialist_doctor'],
    ['filipino_restaurant', 'asian_restaurant'],
    ['thai_restaurant', 'thai_vietnamese_restaurant'],
    ['custom_cakes_shop', 'bakery'],
    ['airport_shuttle', 'taxi'],
    ['nature_reserve', 'park_trail'],
    ['lake', 'other'],
  ])('gives %s the category %s', (value, key) => {
    expect(keyOfValue(value)).toBe(key);
  });
});

describe('categoryOf', () => {
  it('takes a mapped value itself, before anything above it', () => {
    expect(
      categoryOf({
        primary: 'pizza_restaurant',
        hierarchy: ['food_and_drink', 'restaurant', 'pizza_restaurant'],
        basic: 'bakery',
      }),
    ).toEqual({ key: 'pizzeria', mapped: true });
  });

  it('takes the nearest mapped ancestor', () => {
    expect(
      categoryOf({
        primary: 'not_listed',
        hierarchy: ['food_and_drink', 'restaurant', 'not_listed'],
        basic: 'bakery',
      }),
    ).toEqual({ key: 'restaurant', mapped: true });
  });

  it('takes `basic_category` when nothing else is mapped', () => {
    expect(
      categoryOf({ primary: 'not_listed', hierarchy: ['nor_this', 'not_listed'], basic: 'bakery' }),
    ).toEqual({ key: 'bakery', mapped: true });
  });

  it('gives `other` when nothing is mapped', () => {
    const other = { key: 'other', mapped: false };
    expect(categoryOf({ primary: 'lake', hierarchy: ['lake'], basic: 'river' })).toEqual(other);
    expect(categoryOf({ primary: 'constructor', hierarchy: ['__proto__'] })).toEqual(other);
  });

  it('gives `other` when everything is null or missing', () => {
    const other = { key: 'other', mapped: false };
    expect(categoryOf({ primary: null, hierarchy: null, basic: null })).toEqual(other);
    expect(categoryOf({})).toEqual(other);
  });
});

describe('the share of places mapped', () => {
  let mapped = 0;
  let valued = 0;
  for (const { value, hierarchy, places } of taxonomy.values) {
    valued += places;
    if (categoryOf({ primary: value, hierarchy }).mapped) mapped += places;
  }
  // No place without a value has a basic_category (taxonomy.json), so all of them are `other`.
  const all = valued + taxonomy.withoutValue;
  const percent = (n: number, of: number) => `${((100 * n) / of).toFixed(1)}%`;
  const count = (n: number) => n.toLocaleString('en-US');

  it('is printed and stands on the research page with its source', () => {
    const line = `${percent(mapped, all)} of all places (${count(mapped)} of ${count(all)}) are mapped`;
    const ofValued = `${percent(mapped, valued)} of the places that have a value`;
    console.log(`${taxonomy.source} ${taxonomy.release}: ${line}; ${ofValued}`);
    const page = readFileSync(join(repoRoot, 'docs/research/finder-places.md'), 'utf8');
    const section = page.split(/^## /m).find((part) => part.startsWith('Mapped\n'));
    expect(section).toContain(`- Kind: ${taxonomy.source}`);
    expect(section).toContain(line);
    expect(section).toContain(ofValued);
  });
});
