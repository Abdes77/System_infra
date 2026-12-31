// @vitest-environment node
// The pack for a cleaning or installation company: an industry without units, and the one case over
// all packs of the repository.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkPack,
  createPackRegistry,
  type IndustryPack,
  type ModuleRef,
  packObjects,
  publicUnitFields,
  shippedPacks,
  WORD_FORMS,
  WORD_KEYS,
  wordsFor,
} from '../../src/index.ts';

const PACKS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'packs');
const raw = (key: string): IndustryPack =>
  JSON.parse(readFileSync(join(PACKS_DIR, `${key}.json`), 'utf8'));

function services(): IndustryPack {
  const pack = shippedPacks().get('services');
  if (pack === null) throw new Error('the pack services is not shipped');
  return pack;
}
const moduleRefs = (): ModuleRef[] =>
  services().modules.map((key): ModuleRef => ({ key, types: {}, extensible: {}, roles: [] }));

describe('the pack services', () => {
  it('services: the check passes, also with the modules it names', () => {
    expect(checkPack(services())).toEqual([]);
    expect(checkPack(services(), undefined, { modules: moduleRefs() })).toEqual([]);
    expect([services().prefix, services().playbook]).toEqual(['srv', null]);
    expect(services().name).toEqual({ en: 'Services', sv: 'Tjänster' });
    expect([...services().modules]).toEqual(['work', 'billing', 'figures']);
    expect([services().roleSets, services().sections]).toEqual([[], {}]);
  });

  it('services: nothing about units appears anywhere', () => {
    const pack = services();
    expect(pack.unit).toBeNull();
    expect(pack.fields).toEqual([]);
    expect(packObjects(pack, moduleRefs())).toEqual([]);
    for (const classKey of ['', 'srv_unit', 'constructor', '__proto__']) {
      expect(publicUnitFields(pack, classKey), classKey).toEqual([]);
    }
    expect(pack.modules).not.toContain('unit');
  });

  it('services: it gives exactly four words', () => {
    expect(Object.keys(services().words)).toEqual(['seller', 'buyer', 'branch', 'price']);
  });

  it('services: every word answers in English and Swedish', () => {
    for (const language of ['en', 'sv']) {
      const words = wordsFor(services(), language);
      for (const word of WORD_KEYS) {
        for (const form of WORD_FORMS) {
          expect(words[word]?.[form], `${language} ${word}.${form}`).toMatch(/\S/);
        }
      }
    }
  });

  it('services: its words in Swedish, and the neutral ones for the rest', () => {
    const words = wordsFor(services(), 'sv');
    expect(['seller', 'buyer', 'branch', 'price'].map((key) => words[key]?.the)).toEqual([
      'kontaktpersonen',
      'kunden',
      'kontoret',
      'priset',
    ]);
    expect(words.unit?.the).toBe('enheten');
    expect(wordsFor(services(), 'en').unit?.a).toBe('a unit');
  });

  it('services: says what such companies do in both languages', () => {
    const { about, avoid } = services().ai;
    for (const language of ['en', 'sv']) {
      expect(about[language]?.length).toBeGreaterThan(0);
      expect(about[language]?.length).toBeLessThanOrEqual(600);
      expect(avoid[language]?.length ?? 0).toBeLessThanOrEqual(5);
    }
  });
});

describe('the three packs together', () => {
  it('three: they make one registry, no key, prefix or id twice', () => {
    const files = ['vehicles', 'boats', 'services'].map(raw);
    const registry = createPackRegistry(files);
    expect(registry.keys()).toEqual(['vehicles', 'boats', 'services']);
    for (const list of [
      files.map((p) => p.key),
      files.map((p) => p.prefix),
      files.flatMap((p) => p.fields.map((f) => f.id)),
    ]) {
      expect(new Set(list).size).toBe(list.length);
    }
    expect(shippedPacks().all()).toHaveLength(3);
  });
});
