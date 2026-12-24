// @vitest-environment node
// The constants and the member list of Q41.902, and how many members are still stand-ins.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as index from '../src/index.ts';
import words from '../src/vendor/words.json' with { type: 'json' };
import { OPEN } from './open.ts';

const { wire } = index;
const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

const PRESENT = [
  'listAccounts',
  'getAccount',
  'listIdentities',
  'listObjects',
  'getObject',
  'findByMarker',
  'findTargets',
  'readFigures',
  'createCampaign',
  'createAdGroup',
  'createAd',
  'setStatus',
  'setBudget',
  'setEndDay',
  'setBid',
  'uploadImage',
  'uploadVideo',
  'videoState',
  'listLeadForms',
  'listLeads',
  'listConversions',
  'createConversion',
  'sendResults',
];
const MANAGER_PRESENT = ['createAccount', 'findAccounts', 'readBalance', 'moveBalance'];
const ABSENT = [
  'submitReport',
  'pollReport',
  'downloadReport',
  'readSearchTerms',
  'createKeywords',
  'addNegativeKeywords',
  'setAccountCap',
  'startImageUpload',
  'createLeadForm',
  'subscribeLeads',
  'getLead',
];
const MANAGER_ABSENT = ['requestIdentity', 'identityState', 'closeAccount'];

/** The member names an interface of `wire.ts` declares. */
function declared(name: string): string[] {
  const text = readFileSync(join(src, 'wire.ts'), 'utf8');
  const body = new RegExp(`^export interface ${name} \\{\\n([\\s\\S]*?)^\\}`, 'm').exec(text)?.[1];
  expect(body).toBeDefined();
  return [...(body as string).matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1] as string);
}

/** Whether the operation `name` of `wire` refuses as a stand-in did. */
function isStandIn(name: string): boolean {
  const [group, member] = name.startsWith('manager.')
    ? [wire.manager, name.slice('manager.'.length)]
    : [wire.operations, name];
  const operation = (group as unknown as Record<string, { build(c: unknown, i: unknown): void }>)[
    member
  ];
  try {
    operation?.build({}, {});
  } catch (error) {
    return (error as Error).message === `ads-wire-tiktok: not_built: ${name}`;
  }
  return false;
}

describe('the constants of the wire', () => {
  it('are those of Q41.902', () => {
    expect(wire.platform).toBe('tiktok');
    expect(wire.apiVersion).toBe('v1.3');
    expect(wire.apiVersionSunset).toBeNull();
    expect(wire.hosts).toEqual(['business-api.tiktok.com']);
    expect(wire.mediaBy).toBe('url');
    // The number itself is measured by the step that builds `sendResults`.
    expect(Number.isInteger(wire.maxResults) && wire.maxResults > 0).toBe(true);
  });
});

describe('the members of the wire', () => {
  it('has the 23 operations and no other key', () => {
    expect(Object.keys(wire.operations).sort()).toEqual([...PRESENT].sort());
    expect(PRESENT).toHaveLength(23);
  });

  it('has the 4 manager operations and no other key', () => {
    expect(Object.keys(wire.manager ?? {}).sort()).toEqual([...MANAGER_PRESENT].sort());
  });

  it('has a lead hook', () => {
    expect(wire.leadHook).not.toBeNull();
  });

  it('has none of the 14 absent members, not even as a key', () => {
    expect(ABSENT.length + MANAGER_ABSENT.length).toBe(14);
    for (const name of ABSENT) expect(name in wire.operations).toBe(false);
    for (const name of MANAGER_ABSENT) expect(name in (wire.manager ?? {})).toBe(false);
  });

  it('names every member of the contract as present or absent', () => {
    expect([...PRESENT, ...ABSENT].sort()).toEqual(declared('WireOperations').sort());
    expect([...MANAGER_PRESENT, ...MANAGER_ABSENT].sort()).toEqual(declared('WireManager').sort());
  });
});

describe('the exports of the package', () => {
  it('are wire, WIRE_NOTES and managedExtras, and the types of wire.ts and transactions.ts', () => {
    expect(Object.keys(index).sort()).toEqual(['WIRE_NOTES', 'managedExtras', 'wire']);
    const code = readFileSync(join(src, 'index.ts'), 'utf8');
    expect(code.match(/^export .*$/gm)?.sort()).toEqual([
      'export const wire: AdsWire = {',
      "export type * from './wire.ts';",
      "export type { ManagedExtras, TransferEntry } from './transactions.ts';",
      "export { WIRE_NOTES } from './notes.ts';",
      "export { managedExtras } from './transactions.ts';",
    ]);
  });

  it('keys every note by a member of the wire', () => {
    const names = [...PRESENT, ...MANAGER_PRESENT.map((n) => `manager.${n}`), 'leadHook'];
    for (const key of Object.keys(index.WIRE_NOTES)) expect(names).toContain(key);
  });
});

describe('the stand-ins', () => {
  it('are gone: OPEN is empty, no operation is one, and no file makes one', () => {
    expect(OPEN).toEqual([]);
    const all = [...PRESENT, ...MANAGER_PRESENT.map((n) => `manager.${n}`)];
    expect(all.filter(isStandIn)).toEqual([]);
    // The lead hook is no operation: what it accepts and reads is proven by its fixtures.
    for (const file of readdirSync(src).filter((name) => name.endsWith('.ts'))) {
      expect(file).not.toBe('not-built.ts');
      expect(readFileSync(join(src, file), 'utf8'), file).not.toMatch(/not_built|notBuilt/i);
    }
  });
});

describe('src/vendor/words.json', () => {
  it("holds TikTok's words that the code may not spell", () => {
    expect(words.keys.companyName).toBe(['comp', 'any'].join(''));
  });
});
