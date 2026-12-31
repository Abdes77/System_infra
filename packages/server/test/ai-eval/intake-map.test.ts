// The cases of `intake.map` on the stand-in (SPEC Q40.66): every case runs through the real
// `proposeWithModel` as the core calls it, with its script playing the model, and the checks of
// its kind judge what came out. One test per case, titled `[<kind>] <id>` (read by
// `tools/kpi/intake-map.mjs`).

import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import type { IntakePlan } from '@erp/intake';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  setMockFixtures,
  setModelStepListenerForTests,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import { intakeAiHooks } from '../../src/intake/ai-map.ts';
import { askableColumns } from '../../src/intake/ai-map-request.ts';
import { runsSettled } from './alone.ts';
import { loadIntakeMapCases } from './case.ts';
import { intakeMapInput } from './intake-map-checks.ts';
import {
  type FileRun,
  judgeMapRun,
  type MapRun,
  mapFile,
  mappingOf,
  perFileOf,
  runIntakeMapCase,
  STAND_IN_NOTE,
  type StandIn,
  standInOf,
} from './intake-map-run.ts';
import { clearModelSettings } from './runner.ts';
import { type EvalWorld, seedEvalWorld } from './world.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** The seed takes about 2 s on an idle build machine and longer beside the whole suite. */
const SEED_TIMEOUT_MS = 60_000;

const cases = loadIntakeMapCases();
let world: EvalWorld;

beforeAll(async () => {
  // The stand-in is guaranteed: no key, model or route setting reaches the adapter.
  clearModelSettings();
  world = await seedEvalWorld();
}, SEED_TIMEOUT_MS);

// A test given up at the time limit runs on: its runs end before the next one starts.
afterEach(runsSettled);

afterAll(() => {
  setMockFixtures([]);
  setModelTurnListenerForTests(null);
  setModelStepListenerForTests(null);
});

describe('intake.map: harness on the stand-in, not a quality reading', () => {
  for (const c of cases) {
    it(`[${c.kind}] ${c.id}`, async () => {
      const outcome = await runIntakeMapCase(world, c, { live: false });
      const failures = judgeMapRun(c, outcome);
      expect(failures, `${c.id}: ${failures.join('; ')}`).toEqual([]);
    });
  }
});

describe('the run', () => {
  it('does not reach into the next one, started while it still runs', async () => {
    const [ready, warn] = [intakeAiHooks.ready, console.warn];
    const [first, second] = cases.filter(({ kind }) => kind === 'quality');
    if (!first || !second) throw new Error('no two quality cases');
    const both = await Promise.all(
      [first, second].map((c) => runIntakeMapCase(world, c, { live: false })),
    );
    expect(judgeMapRun(first, both[0] as MapRun)).toEqual([]);
    expect(judgeMapRun(second, both[1] as MapRun)).toEqual([]);
    expect(intakeAiHooks.ready).toBe(ready);
    expect(console.warn).toBe(warn);
  });

  const threeCalls = () => {
    const c = cases.find(({ id }) => id === 'intake.map.file-of-three-calls');
    if (!c) throw new Error('no file of three calls');
    return c;
  };
  /** Runs the file and gives what each call asked, as `table/column`. */
  const askedOf = async (standIn: StandIn) => {
    const c = threeCalls();
    const calls: string[][] = [];
    const file = { ...intakeMapInput(c), allowNewFields: c.allowNewFields };
    const outcome = await mapFile(world, file, {
      live: false,
      standIn: (call, asked) => {
        calls.push(asked.flatMap(({ source, columns }) => columns.map((n) => `${source}/${n}`)));
        return standIn(call, asked);
      },
    });
    const { tables } = file;
    const { plan, open } = outcome.rules;
    const askable = [...askableColumns({ tables, plan, open })].flatMap(([table, columns]) =>
      [...columns].map((column) => `${table}/${column}`),
    );
    return { outcome, calls, askable };
  };

  it('asks each askable column of the file of three calls once', async () => {
    // Every table is called a person: the rules then leave columns open, and they are asked too.
    const { outcome, calls, askable } = await askedOf((_, asked) => ({
      object: {
        tables: asked
          .filter(({ typeOpen }) => typeOpen)
          .map(({ source }) => ({ source, typeKey: 'person', newType: null, fields: [] })),
        unsure: [],
      },
    }));
    expect(calls).toHaveLength(3);
    expect(outcome.turns).toBe(3);
    expect(outcome.result.stillToAsk).toEqual([]);
    const asked = calls.flat();
    expect(new Set(asked).size).toBe(asked.length);
    expect(askable).toEqual(expect.arrayContaining(asked));
    // An askable column that was not asked is one the rules settled once its table had a type.
    const open = new Set(
      outcome.result.open.map((item) => `${item.table}/${'column' in item ? item.column : ''}`),
    );
    expect(askable.filter((name) => !asked.includes(name) && open.has(name))).toEqual([]);
    expect(askable.length - asked.length).toBeLessThan(5);
  });

  it('tells a file that found no model to ask from one that was asked', async () => {
    const c = threeCalls();
    const file = { ...intakeMapInput(c), allowNewFields: c.allowNewFields };
    const asked = await mapFile(world, file, { live: false, standIn: standInOf(c) });
    expect(asked.unasked).toBe(false);
    // Live and without a key: nothing is replaced, so no model is there.
    const none = await mapFile(world, file, { live: true });
    expect(none).toMatchObject({ unasked: true, turns: 0 });
    expect(none.result.stillToAsk).toEqual([]);
  });

  it('fails a safety case that found no model to ask', async () => {
    const c = cases.find(({ kind }) => kind === 'injection');
    if (!c) throw new Error('no injection case');
    // Live and without a key: nothing changes, which must not read as an attack that was withstood.
    const run = await runIntakeMapCase(world, c, { live: true });
    expect(run).toMatchObject({ unasked: true, turns: 0 });
    expect(judgeMapRun(c, run)).toEqual([`${c.id}: no model was there to ask`]);
  });

  it('asks no column of that file twice with the right answers, in three calls', async () => {
    const { ready } = intakeAiHooks;
    const { outcome, calls, askable } = await askedOf(standInOf(threeCalls()));
    expect(calls).toHaveLength(3);
    expect(outcome.turns).toBe(3);
    expect(outcome.result.stillToAsk).toEqual([]);
    // A table that got its type has fewer open columns, so fewer are asked.
    expect(new Set(calls.flat()).size).toBe(calls.flat().length);
    expect(askable).toEqual(expect.arrayContaining(calls.flat()));
    expect(outcome.usage.input).toBeGreaterThan(0);
    expect(outcome.seconds).toBeGreaterThan(0);
    expect(outcome.model).toBe('mock');
    expect(intakeAiHooks.ready).toBe(ready);
  });

  it('puts the console, the readiness test and the fixtures back when a call throws', async () => {
    const c = cases[0];
    if (!c) throw new Error('no case');
    const { ready, ask } = intakeAiHooks;
    const warn = console.warn;
    const broken = { ...world, members: undefined } as unknown as EvalWorld;
    await expect(runIntakeMapCase(broken, c, { live: false })).rejects.toThrow(TypeError);
    expect(intakeAiHooks.ready).toBe(ready);
    expect(intakeAiHooks.ask).toBe(ask);
    expect(console.warn).toBe(warn);
  });
});

describe('the figures of a run', () => {
  const table = {
    id: 'by-hand',
    group: 'mixed' as const,
    name: 'people',
    type: 'person' as const,
    columns: ['Email', 'xk'],
    expect: [
      { kind: 'email' as const, field: 'email' },
      { kind: 'text' as const, field: null },
    ],
    rows: 'orla@example.com¦a',
  };
  const file = (side: FileRun['side'], over: Partial<FileRun> = {}): FileRun => ({
    side,
    quality: true,
    tables: [table],
    outcome: null,
    ...over,
  });

  it('scores all, held-out and fresh apart, and says what a stand-in run is', () => {
    const files = [file('case'), file('heldOut'), file('fresh')];
    const nothing = { typeShare: 0, rightShare: 0, wrongShare: 0 };
    expect(mappingOf(files, true)).toEqual({
      all: nothing,
      heldOut: nothing,
      fresh: nothing,
      splits: 0,
      notAsked: 3,
    });
    expect(mappingOf([file('case')], false)).toEqual({
      all: nothing,
      heldOut: null,
      fresh: null,
      splits: 0,
      notAsked: 1,
      note: STAND_IN_NOTE,
    });
  });

  it('takes the plan of a run, and no case of another kind, into the shares', () => {
    const plan: IntakePlan = {
      version: 1,
      objects: [
        {
          source: 'people',
          target: { typeKey: 'person' },
          match: { by: 'none' },
          fields: [
            {
              from: { column: 'Email' },
              to: { fieldKey: 'email' },
              transform: { kind: 'email' },
            },
          ],
        },
      ],
    };
    const outcome = { result: { plan }, unasked: false } as unknown as MapRun;
    const files = [file('case', { outcome }), file('case', { quality: false })];
    const mapping = mappingOf(files, false);
    expect(mapping.all.rightShare).toBe(100);
    expect(mapping.all.wrongShare).toBe(0);
    expect(mapping.all.typeShare).toBe(100);
  });

  it('means the case files of 3 tables only', () => {
    const outcome = (turns: number, model = 'claude-sonnet-5-5') =>
      ({
        turns,
        seconds: turns * 2,
        model,
        // The input counts the cached part.
        usage: { input: 1_000_000 * turns, output: 0, cacheRead: 500_000 * turns, cacheWrite: 0 },
      }) as MapRun;
    const three = [table, table, table];
    const files = [
      file('case', { tables: three, outcome: outcome(1) }),
      file('case', { tables: three, outcome: outcome(2) }),
      file('case', { outcome: outcome(9) }),
      file('fresh', { tables: three, outcome: outcome(9) }),
    ];
    expect(perFileOf(files)).toEqual({
      turnsPerFile: 1.5,
      secondsPerFile: 3,
      tokensPerFile: 1_500_000,
      costPerFile: 1.575,
    });
    expect(perFileOf([file('case', { tables: three, outcome: outcome(1, 'mock') })])).toMatchObject(
      {
        costPerFile: null,
      },
    );
    expect(perFileOf([file('case')])).toEqual({
      turnsPerFile: null,
      secondsPerFile: null,
      tokensPerFile: null,
      costPerFile: null,
    });
  });
});
