// @vitest-environment node
// Q41.1004 and Q41.1005: what the package exports, its constants, and which operations may exist.
import { describe, expect, it } from 'vitest';
import * as surface from '../src/index.ts';
import {
  EFFECTS,
  EXCLUDED,
  EXTRA_EFFECTS,
  EXTRAS,
  MANAGER_OPERATIONS,
  OPERATIONS,
} from './operations.ts';

const { LINKEDIN_NOTES, linkedinAds, WIRE_NOTES, wire } = surface;

const MEMBERS = [
  'platform',
  'apiVersion',
  'apiVersionSunset',
  'hosts',
  'mediaBy',
  'maxResults',
  'operations',
  'manager',
  'leadHook',
  'accountOf',
];

type Holder = Readonly<Record<string, { effect?: string } | undefined>>;
interface Shape {
  operations: object;
  manager: object | null;
}

/** One line per thing a wire must not hold. */
function violations(candidate: Shape): string[] {
  const errors: string[] = [];
  const check = (holder: object, names: readonly string[], prefix: string) => {
    for (const [key, operation] of Object.entries(holder as Holder)) {
      const name = `${prefix}${key}`;
      if ((EXCLUDED as readonly string[]).includes(key)) errors.push(`${name} is excluded`);
      else if (!names.includes(key)) errors.push(`${name} is not a name of the list`);
      else if (operation?.effect !== (EFFECTS as Record<string, string>)[name]) {
        errors.push(`${name} has the effect ${operation?.effect}`);
      }
    }
  };
  for (const key of Object.keys(candidate)) {
    if (!MEMBERS.includes(key)) errors.push(`${key} is not a member of the contract`);
  }
  check(candidate.operations, OPERATIONS, '');
  check(candidate.manager ?? {}, MANAGER_OPERATIONS, 'manager.');
  return errors;
}

describe('the public surface', () => {
  it('exports the values wire and WIRE_NOTES and no other', () => {
    // And, since Q41.1586, the two of LinkedIn's own operations beside the contract.
    expect(Object.keys(surface).sort()).toEqual([
      'LINKEDIN_NOTES',
      'WIRE_NOTES',
      'linkedinAds',
      'wire',
    ]);
  });

  it('holds the constants', () => {
    expect(wire.platform).toBe('linkedin');
    expect(wire.apiVersion).toBe('202611');
    expect(wire.apiVersionSunset).toBe('2027-11-16');
    expect(wire.hosts).toEqual(['api.linkedin.com', 'www.linkedin.com']);
    expect(wire.mediaBy).toBe('uploadUrl');
    expect(wire.maxResults).toBe(300);
  });

  it('holds exactly the 23 and the 5 operations, each with its effect, and the hook', () => {
    expect(violations(wire)).toEqual([]);
    expect(Object.keys(wire).sort()).toEqual([...MEMBERS].sort());
    expect(Object.keys(wire.operations).sort()).toEqual([...OPERATIONS].sort());
    expect(Object.keys(wire.manager ?? {}).sort()).toEqual([...MANAGER_OPERATIONS].sort());
    expect(Object.keys(wire.leadHook ?? {}).sort()).toEqual(['read', 'verify']);
  });

  it('has 29 notes: one for each of the 28 operations, and one for the hook', () => {
    expect(Object.keys(WIRE_NOTES)).toHaveLength(29);
    expect(Object.keys(WIRE_NOTES).sort()).toEqual([...Object.keys(EFFECTS), 'leadHook'].sort());
  });

  it('would refuse an unknown name, an excluded one, a wrong effect and a new member', () => {
    const bad = (part: Partial<Shape> & Record<string, unknown>) =>
      violations({ operations: {}, manager: null, ...part });
    expect(bad({ operations: { getEverything: { effect: 'read' } } })).toHaveLength(1);
    expect(bad({ operations: { submitReport: { effect: 'change' } } })).toHaveLength(1);
    expect(bad({ manager: { moveBalance: { effect: 'change' } } })).toHaveLength(1);
    expect(bad({ manager: { listAccounts: { effect: 'read' } } })).toHaveLength(1);
    expect(bad({ operations: { createAd: { effect: 'read' } } })).toHaveLength(1);
    expect(bad({ manager: { findAccounts: { effect: 'change' } } })).toHaveLength(1);
    expect(bad({ extra: 1 })).toHaveLength(1);
    expect(bad({ operations: { createAd: { effect: 'change' } } })).toEqual([]);
  });
});

describe('the operations beside the contract', () => {
  it('are frozen, and exactly the extras, each with its effect and its note', () => {
    expect(Object.isFrozen(linkedinAds)).toBe(true);
    expect(Object.keys(linkedinAds).sort()).toEqual([...EXTRAS].sort());
    const effects = Object.entries(linkedinAds).map(([name, { effect }]) => [name, effect]);
    expect(Object.fromEntries(effects)).toEqual(EXTRA_EFFECTS);
    expect(Object.keys(LINKEDIN_NOTES).sort()).toEqual([...EXTRAS].sort());
    expect(Object.values(LINKEDIN_NOTES).filter(({ confirmed }) => confirmed)).toEqual([]);
  });

  it('have names the contract does not have', () => {
    const names: string[] = [...OPERATIONS, ...MANAGER_OPERATIONS, ...EXCLUDED];
    expect(EXTRAS.filter((name) => names.includes(name))).toEqual([]);
    expect(new Set(EXTRAS).size).toBe(EXTRAS.length);
  });
});

describe('the seven of Q41.1586', () => {
  it('are named', () => {
    expect(Object.keys(linkedinAds)).toEqual([
      'readState',
      'setRun',
      'setGroupTotal',
      'deleteDraft',
      'imageState',
      'tieConversion',
      'pageNames',
    ]);
  });
});

describe('the list of operations', () => {
  it('has 23, 5 and 13 names, none twice', () => {
    expect(OPERATIONS).toHaveLength(23);
    expect(MANAGER_OPERATIONS).toHaveLength(5);
    expect(EXCLUDED).toHaveLength(13);
    expect(new Set([...OPERATIONS, ...MANAGER_OPERATIONS, ...EXCLUDED]).size).toBe(41);
  });

  it('gives an effect to each of the 28, 13 of them reads', () => {
    const names = [...OPERATIONS, ...MANAGER_OPERATIONS.map((m) => `manager.${m}`)];
    expect(Object.keys(EFFECTS).sort()).toEqual(names.sort());
    const effects = Object.values(EFFECTS);
    expect(effects.filter((e) => e === 'read')).toHaveLength(13);
    expect(effects.filter((e) => e === 'change')).toHaveLength(15);
  });
});
