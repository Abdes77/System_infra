// @vitest-environment node
// Packs that try to be more than data (Q48.109): each is refused, each for the right reason. The
// list is data in `fixtures/attempts.json`; this file reads it a second time for what
// `attempts()` does not return.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { attemptsFrom } from '../src/attempts.ts';
import { checkPack, SECTIONS, WORDS } from '../src/index.ts';
import { attempts, checkPackWith, demo, samplePack, schemaRules } from '../src/testing.ts';

interface Listed {
  readonly kind: number;
  readonly name: string;
  readonly change: readonly {
    readonly at: (string | number)[];
    readonly value: unknown;
    readonly prepares?: true;
  }[];
  readonly section: string | null;
}

const listed = JSON.parse(
  readFileSync(new URL('../fixtures/attempts.json', import.meta.url), 'utf8'),
) as Listed[];
const all = attempts();
const known = { words: WORDS, sections: { ...SECTIONS, demo } };
const NO_REFS = { classes: [], fields: [], identifiers: [], languages: [] };

const filledWell = () => {
  const pack = samplePack();
  return {
    ...pack,
    sections: {
      ...pack.sections,
      demo: {
        link: { name: { en: 'Look it up', sv: 'Slå upp' }, url: 'https://example.com/{maker}' },
        amount: [{ amount: 12500, currency: 'SEK' }],
        percent: '12.5',
        note: 'Check the cable before it goes out',
        notes: { first: 'Keep it dry' },
        classes: ['sam_lift'],
      },
    },
  };
};

describe('attempts to do more', () => {
  for (const { name, pack, issues } of all) {
    it(`attempt: ${name}`, () => {
      expect(checkPackWith(known, pack)).toEqual(issues);
    });
  }
});

describe('the list of attempts', () => {
  it('list: there are exactly 40 attempts, each with its own name', () => {
    expect(listed).toHaveLength(40);
    expect(new Set(listed.map((one) => one.name)).size).toBe(40);
    expect(all.map((one) => one.name)).toEqual(listed.map((one) => one.name));
  });

  it('list: every kind from 1 to 13 is there, at least twice', () => {
    const counts = Array.from(
      { length: 13 },
      (_, at) => listed.filter((one) => one.kind === at + 1).length,
    );
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(2);
    expect(counts.reduce((sum, count) => sum + count)).toBe(40);
  });

  it('list: the section is demo exactly when a change begins at sections.demo', () => {
    for (const { name, change, section } of listed) {
      const needs = change.some(({ at }) => at[0] === 'sections' && at[1] === 'demo');
      expect(section, name).toBe(needs ? 'demo' : null);
    }
  });

  it('list: the sample is accepted, also with the section demo filled well', () => {
    expect(checkPack(samplePack())).toEqual([]);
    expect(checkPackWith(known, filledWell())).toEqual([]);
    expect(schemaRules(demo, NO_REFS)).toEqual([]);
  });

  it('list: the sample with only the preparing changes is accepted', () => {
    const prepared = all.filter((one) => one.prepared !== null);
    expect(prepared.map((one) => one.name)).toEqual(
      listed.filter((one) => one.change.some((c) => c.prepares)).map((one) => one.name),
    );
    for (const { name, prepared: pack } of prepared) {
      expect(checkPackWith(known, pack), name).toEqual([]);
    }
  });

  it('list: every attempt has a change that is not marked, and every answer refuses', () => {
    for (const { name, change } of listed) {
      expect(
        change.filter((one) => !one.prepares),
        name,
      ).not.toHaveLength(0);
    }
    for (const { name, issues } of all) expect(issues, name).not.toHaveLength(0);
  });

  it('list: every change that is not marked is refused also when it is made alone', () => {
    for (const one of listed) {
      const room = one.change.filter((change) => change.prepares);
      for (const change of one.change.filter((change) => !change.prepares)) {
        const [alone] = attemptsFrom([{ ...one, change: [...room, change] }], samplePack);
        expect(checkPackWith(known, alone?.pack), `${one.name}: ${change.at}`).not.toEqual([]);
      }
    }
  });
});
