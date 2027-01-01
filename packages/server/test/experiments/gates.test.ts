// The two gates on their own: which kinds they know, what they ask of a home and in which order, and
// who moves a test. What they decide in a transaction is in
// packages/server-admin/test/experiments/start-gate.test.ts.
import { closeConnections } from '@erp/db/testing';
import type { LimitSpec, StaffLimits } from '@erp/experiment-rules';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { type By, byOfActor } from '../../src/experiments/by.ts';
import * as gates from '../../src/experiments/gates.ts';
import {
  defineTestKind,
  removeTestKindForTests,
  type TestKind,
} from '../../src/experiments/kinds.ts';
import { standIns, useStandInKinds } from './stand-in-kinds.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const { stageGate, startGate } = gates;
const KEY = 'gates_test.kind';
const AI: By = { origin: 'ai' };
const STAFF: By = { origin: 'staff', staffId: 'staff' };

const version = (key: 'a' | 'b', ref: string) => ({
  key,
  ref,
  content: null,
  droppedAt: null,
  dropCode: null,
});
const test = (kind: string, over: Partial<gates.GateTest> = {}): gates.GateTest => ({
  id: 'id',
  scope: 'platform',
  kind,
  subject: 'subject',
  origin: 'staff',
  delivery: 'drawn',
  watchedBy: 'engine',
  versions: [version('a', 'old'), version('b', 'new')],
  stages: [{ no: 1, from: '', shares: { a: 8000, b: 2000 } }],
  goals: [],
  minDays: 1,
  maxDays: 30,
  rev: 1,
  ...over,
});

/** A home in memory; `asked` holds what the gate asked it, in order. */
function home(by: By, values: StaffLimits['values'] = {}, open = 0) {
  const asked: string[] = [];
  const say = <T>(what: string, answer: T): T => {
    asked.push(what);
    return answer;
  };
  const run: gates.GateRun = {
    by,
    read: { scope: 'tenant', tenantId: 'tenant', db: {} as never },
    off: async () => say('off', false),
    policy: async (lock) =>
      say(`policy ${lock}`, {
        mode: 'staff_first' as const,
        limits: { rev: 4, values, complete: false },
      }),
    openTestsOfAi: async () => say('open', open),
  };
  return { run, asked };
}
const limit = (act: string): LimitSpec => ({
  code: `${act}_act`,
  kind: 'never',
  act,
  fact: 'act',
  op: 'is',
  value: { fixed: act },
});
const define = (over: Partial<TestKind> = {}): string =>
  defineTestKind({
    ...standIns().platform,
    key: KEY,
    acts: ['use'],
    limits: [limit('use')],
    current: async () => ({ ref: 'old', content: null }),
    ...over,
  }).key;
const both = async (kind: string, by: By = STAFF) => {
  const { run, asked } = home(by);
  const shares = { a: 9000, b: 1000 };
  return {
    answers: [await startGate(test(kind), run), await stageGate(test(kind), shares, by, run)],
    asked,
  };
};
const no = (code: string) => ({ ok: false, code });

afterEach(() => {
  vi.unstubAllEnvs();
  removeTestKindForTests(KEY);
});

describe('the gates', () => {
  it.each(['nobody.knows', 'price', 'automation:inbox.reply'])('refuse %s', async (kind) => {
    const { answers, asked } = await both(kind);
    expect(answers).toEqual([no('unknown_kind'), no('unknown_kind')]);
    expect(asked).toEqual([]);
  });

  it.each([
    ['has no limit', { limits: [] }],
    ['has an act without one', { acts: ['use', 'charge'] }],
    ['names no limit for the act use', { acts: ['charge'], limits: [limit('charge')] }],
  ])('refuse a kind that %s, and ask the home nothing', async (_what, over) => {
    const { answers, asked } = await both(define(over));
    expect(answers).toEqual([no('no_guard'), no('no_guard')]);
    expect(asked).toEqual([]);
  });

  it('let the stand-ins through, but not those without a gate, until undone', async () => {
    const kinds = standIns();
    const undo = useStandInKinds();
    const a = { ...version('a', ''), ...(await kinds.platform.current({} as never, 'subject')) };
    const versions = [a, version('b', 'new')];
    const answersOf = async (kind: string) => {
      const { run } = home(STAFF);
      return [
        (await startGate(test(kind, { versions }), run)).ok,
        (await stageGate(test(kind), { a: 9000, b: 1000 }, STAFF, run)).ok,
      ];
    };
    for (const kind of Object.values(kinds)) {
      const isOpen = !kind.key.endsWith('no_gate');
      expect(await answersOf(kind.key), kind.key).toEqual([isOpen, isOpen]);
    }
    undo();
    expect(await answersOf(kinds.platform.key)).toEqual([false, false]);
  });

  it('answer the same outside a software test, and have no other way in', async () => {
    const kind = define();
    const inTest = await both(kind);
    expect(inTest.answers).toEqual([{ ok: true, limitsRev: 4, waived: [] }, { ok: true }]);
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'production');
    expect(await both(kind)).toEqual(inTest);
    // `isInUse` and `useRefusal` let nothing pass: an apply asks them too. Nor do `whatToConfirm` and the
    // two comparisons: a start of a proposal's test asks them after this gate.
    expect(Object.keys(gates).sort()).toEqual([
      ...['areConfirmed', 'isAsShown', 'isInUse', 'stageGate', 'startGate', 'useRefusal'],
      ...['whatToConfirm', 'withConfirmation'],
    ]);
  });

  it('ask the switch before the kind, then the list, then the open tests', async () => {
    const order: string[] = [];
    const kind = define({
      current: async () => {
        order.push(...asked, 'current');
        return { ref: 'old', content: null };
      },
    });
    const { run, asked } = home(AI);
    expect(await startGate(test(kind), run)).toMatchObject({ ok: true });
    expect(order).toEqual(['off', 'current']);
    expect(asked).toEqual(['off', 'policy update', 'open']);
  });

  it('read the list for a stage of the AI alone, and never the switch', async () => {
    const kind = define();
    expect((await both(kind)).asked).toEqual(['off', 'policy share']);
    const stage = async (origin: 'ai' | 'staff', by: By, b: number) => {
      const { run, asked } = home(by, { test_share_most: 3_000 });
      const shares = { a: 10_000 - b, b };
      return [await stageGate(test(kind, { origin }), shares, by, run), asked];
    };
    expect(await stage('staff', STAFF, 5_000)).toEqual([{ ok: true }, []]);
    for (const [origin, by] of [
      ['ai', STAFF],
      ['staff', AI],
    ] as const) {
      expect(await stage(origin, by, 3_000)).toEqual([{ ok: true }, ['policy share']]);
      expect(await stage(origin, by, 3_001)).toEqual([no('test_share_most'), ['policy share']]);
    }
  });
});

describe('what there is to confirm', () => {
  const EUR = { lowMinor: 900, highMinor: 900, currency: 'EUR' };
  const floor: LimitSpec = {
    ...{ code: 'floor', kind: 'never', act: 'use', fact: 'price', op: 'at_least' },
    value: { staff: true, type: 'number', min: 0, max: 1_000 },
  };

  it('is told of a draft also when no code is missing, over the list of now', async () => {
    const kind = define({ confirmsMissing: true, limits: [floor], amounts: async () => EUR });
    const amounts = { a: EUR, b: EUR };
    const missing = home(STAFF);
    expect(await gates.whatToConfirm(test(kind, { rev: 7 }), missing.run)).toEqual({
      ...{ codes: ['floor'], rev: 7, amounts },
    });
    expect(missing.asked).toEqual(['policy share']);
    const { run } = home(STAFF, { floor: 1 });
    expect(await gates.whatToConfirm(test(kind), run)).toEqual({ codes: [], rev: 1, amounts });
    await expect(gates.whatToConfirm(test(kind))).rejects.toThrow('read with a run');
  });

  it('is nothing for a kind that confirms nothing, and that one is asked nothing', async () => {
    const kind = define({ limits: [floor], amounts: undefined as never });
    const { run, asked } = home(STAFF);
    const nothing = { codes: [], rev: 3, amounts: {} };
    expect(await gates.whatToConfirm(test(kind, { rev: 3 }), run)).toEqual(nothing);
    expect(await gates.whatToConfirm(test(kind, { rev: 3 }))).toEqual(nothing);
    expect(asked).toEqual([]);
  });
});

describe('who moves a test', () => {
  const actor = { userId: null, staffId: null, requestId: 'r' };

  it('is staff with a staffId, else a kind', () => {
    expect(byOfActor({ ...actor, staffId: 's' })).toEqual({ origin: 'staff', staffId: 's' });
    expect(byOfActor(actor)).toEqual({ origin: 'kind' });
  });

  it('is what the system says it is, and nobody else is asked', () => {
    for (const by of ['ai', 'kind', 'watch'] as const) {
      expect(byOfActor(actor, by)).toEqual({ origin: by });
      expect(byOfActor({ ...actor, staffId: 's' }, by)).toEqual({ origin: 'staff', staffId: 's' });
      expect(byOfActor({ ...actor, userId: 'u' }, by)).toEqual({ origin: 'kind' });
    }
    expect(byOfActor(actor, 'staff' as never)).toEqual({ origin: 'kind' });
  });
});
