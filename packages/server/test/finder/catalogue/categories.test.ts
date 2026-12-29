import { describe, expect, it } from 'vitest';
import {
  CATALOGUE_CATEGORIES,
  categoryNames,
  isCatalogueCategory,
  withChildren,
} from '../../../src/finder/catalogue/categories';

const LANGUAGES = ['en', 'sv', 'fi', 'nb', 'fr'] as const;
const parentOf = new Map(CATALOGUE_CATEGORIES.map((c) => [c.key, c.parent]));

/** The keys above `key`, nearest first. Stops at a circle, so that a test fails and does not hang. */
function above(key: string): string[] {
  const chain: string[] = [];
  let next = parentOf.get(key);
  while (next && !chain.includes(next) && next !== key) {
    chain.push(next);
    next = parentOf.get(next);
  }
  if (next) throw new Error(`circle at ${key}`);
  return chain;
}

describe('the list of categories', () => {
  it('has 1 to 400 entries of the agreed shape', () => {
    expect(CATALOGUE_CATEGORIES.length).toBeGreaterThanOrEqual(1);
    expect(CATALOGUE_CATEGORIES.length).toBeLessThanOrEqual(400);
    for (const c of CATALOGUE_CATEGORIES) {
      expect(Object.keys(c).sort()).toEqual(['key', 'names', 'parent']);
      expect(c.key).toMatch(/^[a-z][a-z0-9_]{1,39}$/);
      expect(Object.keys(c.names).sort()).toEqual([...LANGUAGES].sort());
      for (const language of LANGUAGES) {
        expect(c.names[language].trim(), `${c.key} ${language}`).not.toBe('');
        expect(c.names[language]).toBe(c.names[language].trim());
      }
    }
    expect(parentOf.size).toBe(CATALOGUE_CATEGORIES.length);
    expect(isCatalogueCategory('other')).toBe(true);
  });

  it('has no name twice in one language', () => {
    for (const language of LANGUAGES) {
      const names = CATALOGUE_CATEGORIES.map((c) => c.names[language].toLocaleLowerCase(language));
      expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    }
  });

  it('has parents that exist, no circle and at most two levels above an entry', () => {
    for (const { key, parent } of CATALOGUE_CATEGORIES) {
      if (parent !== null) expect(parentOf.has(parent), `${key} under ${parent}`).toBe(true);
      expect(above(key).length, key).toBeLessThanOrEqual(2);
    }
  });

  it('cannot be changed by a reader', () => {
    expect(Object.isFrozen(CATALOGUE_CATEGORIES)).toBe(true);
    expect(CATALOGUE_CATEGORIES.every((c) => Object.isFrozen(c) && Object.isFrozen(c.names))).toBe(
      true,
    );
  });

  it('knows its keys and no others', () => {
    expect(isCatalogueCategory('restaurant')).toBe(true);
    for (const key of ['', 'nothing_like_this', 'constructor', '__proto__']) {
      expect(isCatalogueCategory(key)).toBe(false);
    }
  });
});

describe('withChildren', () => {
  it('gives a leaf alone', () => {
    expect([...withChildren(['pizzeria'])]).toEqual(['pizzeria']);
  });

  it('gives a parent with everything beneath it, over two levels', () => {
    const found = withChildren(['food_and_drink']);
    const expected = CATALOGUE_CATEGORIES.map((c) => c.key).filter(
      (key) => key === 'food_and_drink' || above(key).includes('food_and_drink'),
    );
    expect([...found].sort()).toEqual(expected.sort());
    expect(found.has('restaurant')).toBe(true);
    expect(found.has('pizzeria')).toBe(true);
    expect(found.has('hairdresser')).toBe(false);
  });

  it('gives care homes with care, not with property', () => {
    expect(withChildren(['care_social']).has('senior_living')).toBe(true);
    expect(withChildren(['property']).has('senior_living')).toBe(false);
  });

  it('leaves unknown keys out and takes each key once', () => {
    expect([...withChildren(['nothing_like_this'])]).toEqual([]);
    expect([...withChildren(['nothing_like_this', 'pizzeria', 'pizzeria'])]).toEqual(['pizzeria']);
    expect(withChildren(['restaurant', 'food_and_drink']).size).toBe(
      withChildren(['food_and_drink']).size,
    );
  });

  it('gives nothing for an empty list', () => {
    expect(withChildren([]).size).toBe(0);
  });
});

describe('categoryNames', () => {
  const nameOf = (language: string, key: string) =>
    categoryNames(language).find((c) => c.key === key);

  it('gives the names of each language with the parent', () => {
    expect(nameOf('sv', 'hairdresser')).toEqual({
      key: 'hairdresser',
      name: 'Frisör',
      parent: 'beauty_wellness',
    });
    expect(nameOf('fi', 'hairdresser')?.name).toBe('Kampaamo');
    expect(nameOf('nb', 'hairdresser')?.name).toBe('Frisør');
    expect(nameOf('fr', 'hairdresser')?.name).toBe('Coiffeur');
    expect(categoryNames('en')).toHaveLength(CATALOGUE_CATEGORIES.length);
  });

  it('gives English for a language it does not have', () => {
    for (const language of ['de', '', 'constructor']) {
      expect(categoryNames(language)).toEqual(categoryNames('en'));
    }
  });
});
