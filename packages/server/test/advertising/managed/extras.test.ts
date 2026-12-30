// The port for what a platform can do beside the common wire (Q41.1206).
import { readFileSync } from 'node:fs';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type ManagedExtras,
  type ManagedName,
  managedExtrasOf,
  mayUse,
  registerManagedExtras,
  resetManagedExtrasForTests,
} from '../../../src/advertising/managed/extras.ts';
import type { WireOperation } from '../../../src/advertising/transport/wire-types.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const operation = {
  effect: 'read',
  build: () => {
    throw new TypeError('not built here');
  },
  parse: () => {
    throw new TypeError('not parsed here');
  },
} as WireOperation<never, never>;

const EXTRA_NAMES = [
  'listTransfers',
  'transferRoom',
  'listTrades',
  'listLinkedIdentities',
] as const;
const OF_THE_WIRE: ManagedName[] = [
  'createAccount',
  'findAccounts',
  'requestIdentity',
  'identityState',
  'readBalance',
];
const full = {
  platform: 'tiktok',
  targetOf: () => null,
  listTransfers: operation,
  transferRoom: operation,
  closeAccount: operation,
  listTrades: operation,
  listLinkedIdentities: operation,
} satisfies Required<ManagedExtras>;

beforeEach(() => resetManagedExtrasForTests());
afterEach(() => vi.unstubAllEnvs());

describe('the registration', () => {
  it('is one per platform', () => {
    registerManagedExtras(full);
    expect(() => registerManagedExtras({ platform: 'tiktok' })).toThrow(/registered already/);
    expect(() => registerManagedExtras(full)).toThrow(/registered already/);
    expect(managedExtrasOf('tiktok')).toBe(full);
    expect(managedExtrasOf('meta')).toBeNull();
    registerManagedExtras({ platform: 'meta' });
    expect(managedExtrasOf('meta')).toEqual({ platform: 'meta' });
  });

  it('is reset in tests only', () => {
    registerManagedExtras(full);
    for (const env of ['production', 'preview', '']) {
      vi.stubEnv('APP_ENV', env);
      expect(() => resetManagedExtrasForTests()).toThrow(/APP_ENV=test/);
    }
    expect(managedExtrasOf('tiktok')).toBe(full);
    vi.unstubAllEnvs();
    resetManagedExtrasForTests();
    expect(managedExtrasOf('tiktok')).toBeNull();
  });
});

describe('what may be used', () => {
  it('all of a full registration, for that platform only', () => {
    registerManagedExtras(full);
    for (const name of [...EXTRA_NAMES, ...OF_THE_WIRE, 'moveBalance', 'closeAccount'] as const) {
      expect(mayUse('tiktok', name), name).toBe(true);
    }
    for (const name of [...EXTRA_NAMES, 'moveBalance', 'closeAccount'] as const) {
      expect(mayUse('meta', name), name).toBe(false);
    }
  });

  it('no transfer and no closing without targetOf, whatever else is there', () => {
    const { targetOf, ...rest } = full;
    registerManagedExtras(rest);
    expect(mayUse('tiktok', 'moveBalance')).toBe(false);
    expect(mayUse('tiktok', 'closeAccount')).toBe(false);
    for (const name of [...EXTRA_NAMES, ...OF_THE_WIRE]) {
      expect(mayUse('tiktok', name), name).toBe(true);
    }
  });

  it('a platform without extras has the wire alone, and no transfer and no closing', () => {
    expect(mayUse('linkedin', 'moveBalance')).toBe(false);
    expect(mayUse('linkedin', 'closeAccount')).toBe(false);
    for (const name of EXTRA_NAMES) expect(mayUse('linkedin', name), name).toBe(false);
    for (const name of OF_THE_WIRE) expect(mayUse('linkedin', name), name).toBe(true);
  });

  it.each(EXTRA_NAMES)('%s absent: it alone is refused', (absent) => {
    registerManagedExtras({ ...full, [absent]: undefined });
    for (const name of EXTRA_NAMES) expect(mayUse('tiktok', name), name).toBe(name !== absent);
    expect(mayUse('tiktok', 'moveBalance')).toBe(true);
  });

  it('closeAccount of the extras absent: targetOf still decides, the wire may have one', () => {
    registerManagedExtras({ ...full, closeAccount: undefined });
    expect(mayUse('tiktok', 'closeAccount')).toBe(true);
  });

  it.each(['targetOf', 'platform', 'toString', 'setStatus'])('%s is no name of ours', (name) => {
    registerManagedExtras(full);
    expect(mayUse('tiktok', name as ManagedName)).toBe(false);
  });
});

/** The names of the members of `ManagedExtras` as a file writes it. */
function members(path: string): string[] {
  const text = readFileSync(new URL(path, import.meta.url), 'utf8');
  const body = /export interface ManagedExtras \{\n([\s\S]*?)\n\}/.exec(text)?.[1] ?? '';
  return [...body.matchAll(/^ {2}(\w+)\??[:(]/gm)].map((m) => m[1] ?? '').sort();
}

it("has the members of the type TikTok's wire writes out", () => {
  const ours = members('../../../src/advertising/managed/extras.ts');
  // `full` names every member of the type, so the reading of the text cannot miss one unnoticed.
  expect(ours).toEqual(Object.keys(full).sort());
  expect(members('../../../../ads-wire-tiktok/src/transactions.ts')).toEqual(ours);
});
