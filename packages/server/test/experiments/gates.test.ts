// The two gates, and who moves a test.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { byOfActor } from '../../src/experiments/by.ts';
import {
  type GateTest,
  passGatesForTests,
  stageGate,
  startGate,
} from '../../src/experiments/gates.ts';
import { standIns, useStandInKinds } from './stand-in-kinds.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const test = (kind: string): GateTest => ({
  id: 'id',
  scope: 'platform',
  kind,
  subject: 'subject',
  origin: 'staff',
  delivery: 'drawn',
  watchedBy: 'engine',
  versions: [],
  stages: [],
  goals: [],
  minDays: 1,
  maxDays: 30,
  rev: 1,
});
const shares = { a: 5000, b: 5000 };
const by = { origin: 'watch' } as const;
const NO = { ok: false, code: 'no_guard' };

const both = async (kind: string) => [
  await startGate(test(kind)),
  await stageGate(test(kind), shares, by),
];

const undos: (() => void)[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const undo of undos.splice(0)) undo();
});

describe('the gates', () => {
  it.each(['nobody.knows', 'price', 'automation:inbox.reply'])('refuse %s', async (kind) => {
    expect(await both(kind)).toEqual([NO, NO]);
  });

  it('let the stand-ins through, but not those without a gate, until undone', async () => {
    const kinds = standIns();
    expect(await both(kinds.platform.key)).toEqual([NO, NO]);
    const undo = useStandInKinds();
    for (const kind of [
      kinds.platform,
      kinds.tenant,
      kinds.watchedByKindPlatform,
      kinds.watchedByKindTenant,
    ]) {
      expect(await both(kind.key)).toEqual([{ ok: true }, { ok: true }]);
    }
    expect(await both(kinds.noGatePlatform.key)).toEqual([NO, NO]);
    expect(await both(kinds.noGateTenant.key)).toEqual([NO, NO]);
    undo();
    expect(await both(kinds.platform.key)).toEqual([NO, NO]);
  });

  it('answer with the gate a test gave, the last one first', async () => {
    const outer = passGatesForTests('gates_test', {
      start: async () => ({ ok: false, code: 'limit' }),
    });
    const inner = passGatesForTests('gates_test', {
      stage: async (_test, given) => ({ ok: true, limitsRev: given.a }),
    });
    undos.push(outer, inner);
    expect(await both('gates_test')).toEqual([{ ok: true }, { ok: true, limitsRev: 5000 }]);
    inner();
    expect(await both('gates_test')).toEqual([{ ok: false, code: 'limit' }, { ok: true }]);
  });

  it('refuse outside a software test, even what a test opened, and open nothing there', async () => {
    undos.push(passGatesForTests('gates_test'));
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'production');
    expect(await both('gates_test')).toEqual([NO, NO]);
    expect(() => passGatesForTests('price')).toThrow(/software test/);
  });
});

describe('who moves a test', () => {
  const actor = { userId: 'u', staffId: null, requestId: 'r' };

  it('is staff with a staffId, else a kind', () => {
    expect(byOfActor({ ...actor, staffId: 's' })).toEqual({ origin: 'staff', staffId: 's' });
    expect(byOfActor(actor)).toEqual({ origin: 'kind' });
  });
});
