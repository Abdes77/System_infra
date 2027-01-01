// Which modules the menu shows locked: names and features only, never a record or a count.
import { describe, expect, it } from 'vitest';
import { lockedModules, type ModuleLock } from '../src/index.ts';

const lock = (key: string, ...features: string[]): ModuleLock => ({
  key,
  name: { en: `Module ${key}`, de: `Modul ${key}` },
  features,
});

describe('lockedModules', () => {
  const pages = lock('pages', 'builder', 'editor.visual');

  it('locks a module when none of its features is on', () => {
    expect(lockedModules([pages], [])).toStrictEqual([pages]);
    expect(lockedModules([pages], ['core', 'records.pdf'])).toStrictEqual([pages]);
  });

  it('leaves it open when one of two is on, and when all are', () => {
    expect(lockedModules([pages], ['core', 'editor.visual'])).toStrictEqual([]);
    expect(lockedModules([pages], ['builder', 'editor.visual'])).toStrictEqual([]);
  });

  it('never locks a module without feature keys', () => {
    expect(lockedModules([lock('start')], [])).toStrictEqual([]);
  });

  it('counts a key that is not in FEATURES as not on, without throwing', () => {
    const later = lock('later', 'x_later.core');
    const mixed = lock('mixed', 'x_later.core', 'builder');
    expect(lockedModules([later, mixed], ['builder', 'x_later.core'])).toStrictEqual([later]);
    expect(lockedModules([mixed], ['x_later.core'])).toStrictEqual([mixed]);
  });

  it('answers an empty list for an empty list', () => {
    expect(lockedModules([], ['core'])).toStrictEqual([]);
  });

  it('keeps the order given', () => {
    const given = [lock('z', 'builder'), lock('open', 'core'), lock('a', 'records.pdf'), pages];
    expect(lockedModules(given, ['core']).map((m) => m.key)).toEqual(['z', 'a', 'pages']);
  });

  it('answers key, name and features only, whatever else the caller passes', () => {
    const wide = { ...pages, count: 12, records: ['one'], manifest: { version: 3 } };
    expect(lockedModules([wide], [])).toStrictEqual([
      { key: 'pages', name: { en: 'Module pages', de: 'Modul pages' }, features: pages.features },
    ]);
  });

  it('does not change what it is given', () => {
    const frozen = Object.freeze([
      Object.freeze({
        key: 'pages',
        name: Object.freeze({ en: 'Pages' }),
        features: Object.freeze(['builder']),
      }),
      Object.freeze({ key: 'start', name: Object.freeze({ en: 'Start' }), features: [] }),
    ]);
    const before = structuredClone(frozen);
    expect(lockedModules(frozen, Object.freeze(['core']))).toStrictEqual([
      { key: 'pages', name: { en: 'Pages' }, features: ['builder'] },
    ]);
    expect(frozen).toStrictEqual(before);
  });
});
