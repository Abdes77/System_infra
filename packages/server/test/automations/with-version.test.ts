// `withVersion` with both databases (TSI1S06, docs/design/part-44.md sections 5.2, 5.6 and 5.8):
// which version a run gets, what is recorded about it, and that a kill, a rollback or a failing
// write loses no touch and stops no automation.
import type { AutomationDef } from '@erp/automations';
import {
  commitChange,
  getTenantDb,
  platformApi,
  registerPreCommitCheck,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  automationHooks,
  noted,
  type PickedVersion,
  putTotals,
  resetAutomationMemoryForTests,
  resetAutomationsForTests,
  type UnitOutcome,
  VersionFailure,
  withVersion,
} from '../../src/automations/index.ts';
import { takesPart } from '../../src/automations/with-version.ts';
import {
  ACTS,
  aChange,
  addVersion,
  auditOf,
  automation,
  goodRun,
  ownChanges,
  ownRecords,
  type Platform,
  planted,
  pointTo,
  runUnit,
  secretError,
  setState,
  setSwitch,
  totalsOf,
  unitsOf,
} from './support.ts';

// What this part logs is the only sign of a failure of its own: a case that expects none fails on
// a line.
let logged: string[] = [];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'warn').mockImplementation((...args) => {
    const line = args.join(' ');
    if (line.startsWith('automations.')) logged.push(line);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  automationHooks.platform = null;
  automationHooks.runtime = null;
  resetAutomationMemoryForTests();
  resetAutomationsForTests();
  expect(logged).toEqual([]);
});
/** The lines so far, each `event code`, and forgets them. */
const takeLog = (): string[] => {
  const lines = logged.map((l) => `${l.split(' ')[0]} ${/"code":"([^"]*)"/.exec(l)?.[1]}`);
  logged = [];
  return lines;
};

const tenant = async () => (await createTestTenant()).tenantId;
const commit = (tenantId: string, v: PickedVersion, outcome: UnitOutcome, after?: () => void) =>
  commitChange(
    getTenantDb(tenantId),
    noted(
      aChange(async () => {}, after),
      v,
      outcome,
    ),
  );
/** The real platform with one of its functions replaced. */
const platformWith = (over: Partial<Platform>): Platform => {
  const real = platformApi();
  return {
    automation_state: real.automation_state,
    automation_content: real.automation_content,
    automation_totals_put: real.automation_totals_put,
    ...over,
  };
};
const fail = () => {
  throw secretError();
};

describe('the version a run gets', () => {
  it('is the one in use, with its content, its label, a row and a total', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const got = await runUnit(def.key, tenantId, async (v) => {
      await commit(tenantId, v, { ok: true, tokens: 1200 });
      return { number: v.number, content: v.content, label: v.label };
    });
    expect(got).toEqual({ number: 2, content: { prompt: 'two' }, label: `${def.key}@2` });
    expect(await unitsOf(def.key, tenantId)).toEqual([
      {
        unit: 'u1',
        number: 2,
        runs: 1,
        failures: 0,
        touches: 0,
        mosts: 0,
        tokens: 1200,
        quiet: [],
      },
    ]);
    expect(await totalsOf(def.key, tenantId)).toMatchObject([
      { number: 2, stage: 0, seq: 1, units: 1, counted: 0, runs: 1, failures: 0 },
    ]);
    expect(await ownRecords(tenantId)).toEqual([]);
  });

  it('is the own base while the platform does not know the automation: nothing is recorded', async () => {
    const def = automation();
    const tenantId = await tenant();
    expect(await goodRun(def.key, tenantId)).toBe(0);
    expect(await ownChanges(tenantId)).toBe(1);
    expect(await unitsOf(def.key, tenantId)).toEqual([]);
  });

  it('needs an automation this process has', async () => {
    await expect(goodRun('t.unknown', newId())).rejects.toThrow('not registered');
  });

  // Design 5.8, one change after the other, each from the next run on. With a row of the unit
  // whenever a version of the platform ran, without one for the own base.
  it('follows deployments, switches and returns as design 5.8 says', async () => {
    const def = automation('B');
    const { key } = def;
    const tenantId = await tenant();
    const steps: [string, () => Promise<unknown>, number][] = [
      [
        'the version in use is the text of this build',
        async () => {
          await pointTo(key, 2, 1);
          await addVersion(key, 1, { prompt: 'A' }, { origin: 'code' });
          await addVersion(key, 2, { prompt: 'B' }, { origin: 'code', state: 'in_use' });
        },
        2,
      ],
      [
        'this build is older than the pointer: a deployment was rolled back',
        async () => {
          await addVersion(key, 3, { prompt: 'C' }, { origin: 'code', state: 'in_use' });
          await pointTo(key, 3, 2);
        },
        0,
      ],
      [
        'this build is newer than the pointer: deployed before the admin app',
        () => pointTo(key, 1),
        0,
      ],
      ['the own base was returned', () => setState(key, 2, 'returned'), 1],
      ['frozen: the version in use goes on', () => setSwitch(key, { freeze: true }), 1],
      ['the switch base', () => setSwitch(key, { base: true }), 0],
      ['the switch base off again', () => setSwitch(key, {}), 1],
      ['the switch base of this tenant', () => setSwitch(key, { base: true }, tenantId), 0],
      ['the switches off', () => setSwitch(key, {}, tenantId), 1],
      [
        'staff put a text in use',
        async () => {
          await setState(key, 2, 'kept');
          await addVersion(key, 4, { prompt: 'D' }, { state: 'in_use' });
          await pointTo(key, 4, 1);
        },
        4,
      ],
      ['it was returned: the one before', () => setState(key, 4, 'returned'), 1],
    ];
    const got: [string, number, string[]][] = [];
    const expected: [string, number, string[]][] = [];
    for (const [at, [name, change, number]] of steps.entries()) {
      await change();
      const unit = `unit ${at}`;
      const ran = await goodRun(key, tenantId, unit);
      const rows = (await unitsOf(key, tenantId)).filter((u) => u.unit === unit);
      got.push([name, ran, rows.map((u) => `${u.number}: ${u.runs}`)]);
      expected.push([name, number, number === 0 ? [] : [`${number}: 1`]]);
    }
    expect(got).toEqual(expected);
  });

  it('gives another tenant what holds for it', async () => {
    const def = await planted();
    const [one, two] = [await tenant(), await tenant()];
    await setSwitch(def.key, { base: true }, one);
    expect(await goodRun(def.key, one)).toBe(0);
    expect(await goodRun(def.key, two)).toBe(2);
  });
});

describe('the check before an act', () => {
  it('answers as the kernel does, and each refusal is counted by its kind', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const counts: Record<string, unknown> = {};
    for (const [name, act] of Object.entries(ACTS)) {
      await runUnit(
        def.key,
        tenantId,
        async (v) => {
          const answer = await v.mayAct(act);
          await commit(tenantId, v, { ok: true });
          counts[name] = answer.ok ? 'ok' : answer.kind;
        },
        name,
      );
    }
    expect(counts).toEqual({
      fine: 'ok',
      touch: 'never',
      output: 'output',
      most: 'most',
      missing: 'fact_missing',
      unknown: 'unknown_act',
    });
    const rows = await unitsOf(def.key, tenantId);
    expect(rows.map((u) => [u.unit, u.runs, u.failures, u.touches, u.mosts])).toEqual([
      ['fine', 1, 0, 0, 0],
      ['missing', 1, 1, 0, 0],
      ['most', 1, 0, 0, 1],
      ['output', 1, 0, 0, 0],
      ['touch', 1, 0, 1, 0],
      ['unknown', 1, 1, 0, 0],
    ]);
    // All of it came with the automation's own changes.
    expect(await ownRecords(tenantId)).toEqual([]);
  });

  it('holds for the own base as well, which records nothing', async () => {
    const def = automation();
    const tenantId = await tenant();
    const answers = await runUnit(def.key, tenantId, async (v) => [
      await v.mayAct(ACTS.fine),
      await v.mayAct(ACTS.touch),
    ]);
    expect(answers).toEqual([{ ok: true }, { ok: false, code: 'other_page', kind: 'never' }]);
    expect(await auditOf(tenantId)).toEqual([]);
  });
});

describe('a kill, by an error at each point', () => {
  it('after picking: nothing is written', async () => {
    const def = await planted();
    const tenantId = await tenant();
    await expect(runUnit(def.key, tenantId, async () => fail())).rejects.toThrow('a text');
    expect(await unitsOf(def.key, tenantId)).toEqual([]);
    expect(await auditOf(tenantId)).toEqual([]);
    expect(await totalsOf(def.key, tenantId)).toEqual([]);
  });

  it('before the commit: neither the change nor the row', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const run = runUnit(def.key, tenantId, (v) => commit(tenantId, v, { ok: true }, fail));
    await expect(run).rejects.toThrow('a text');
    expect(await unitsOf(def.key, tenantId)).toEqual([]);
    expect(await auditOf(tenantId)).toEqual([]);
  });

  it('after the commit: the row is there, and the next run of another unit repairs the totals', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const run = runUnit(def.key, tenantId, async (v) => {
      await commit(tenantId, v, { ok: true });
      fail();
    });
    await expect(run).rejects.toThrow('a text');
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ unit: 'u1', runs: 1 }]);
    expect(await totalsOf(def.key, tenantId)).toEqual([]);
    await goodRun(def.key, tenantId, 'u2');
    expect(await totalsOf(def.key, tenantId)).toMatchObject([{ units: 2, runs: 2, seq: 2 }]);
  });

  it('after the totals: nothing is there twice', async () => {
    const def = await planted();
    const tenantId = await tenant();
    automationHooks.platform = platformWith({
      automation_totals_put: async (...args) => {
        await platformApi().automation_totals_put(...args);
        return fail();
      },
    });
    expect(await goodRun(def.key, tenantId)).toBe(2);
    expect(takeLog()).toEqual(['automations.totals_failed ECONNREFUSED']);
    const totals = await totalsOf(def.key, tenantId);
    expect(totals).toMatchObject([{ units: 1, runs: 1, seq: 1 }]);
    automationHooks.platform = null;
    await putTotals(getTenantDb(tenantId), def.key, totals[0]?.day ?? '');
    expect(await totalsOf(def.key, tenantId)).toEqual(totals);
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ runs: 1 }]);
  });

  it('a unit that began on an earlier day: the totals sent are those of that day', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const day = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
    for (const unit of ['noted', 'own record']) {
      await goodRun(def.key, tenantId, unit);
      await commitChange(
        getTenantDb(tenantId),
        aChange((tx) =>
          tx.query(
            `update tenant.automation_units set began_at = ($3::text || 'T12:00:00Z')::timestamptz
              where tenant_id = $1::uuid and key = $2`,
            [tx.tenantId, def.key, day],
          ),
        ),
      );
      const ofThatDay = async () =>
        (await totalsOf(def.key, tenantId)).filter((t) => t.day === day).map((t) => t.runs);
      const before = (await ofThatDay())[0] ?? 0;
      if (unit === 'noted') await goodRun(def.key, tenantId, unit);
      else await runUnit(def.key, tenantId, (v) => v.mayAct(ACTS.touch), unit);
      expect((await ofThatDay())[0]).toBeGreaterThan(before);
    }
  });

  it('a run done twice is two runs and one unit', async () => {
    const def = await planted();
    const tenantId = await tenant();
    await goodRun(def.key, tenantId);
    await goodRun(def.key, tenantId);
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ runs: 2 }]);
    expect(await totalsOf(def.key, tenantId)).toMatchObject([{ units: 1, runs: 2, seq: 2 }]);
  });

  it('twelve runs of one unit at once are twelve runs', async () => {
    const def = await planted();
    const tenantId = await tenant();
    await Promise.all(Array.from({ length: 12 }, () => goodRun(def.key, tenantId)));
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ runs: 12 }]);
    expect(await totalsOf(def.key, tenantId)).toMatchObject([{ units: 1, runs: 12, seq: 12 }]);
  });
});

describe('a run that ended with something not stored', () => {
  const record = (number: number, code: string, touches = 0, mosts = 0) => ({
    action: 'automations.unit.failed',
    detail: { number, code, touches, mosts },
  });

  it('a version that failed: a record of its own with row, event and totals, and the error goes on', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const failure = new VersionFailure(def.key, 'answer_not_readable');
    await expect(runUnit(def.key, tenantId, () => Promise.reject(failure))).rejects.toBe(failure);
    expect(await auditOf(tenantId)).toEqual([
      {
        ...record(2, 'answer_not_readable'),
        object_kind: 'automation',
        object_id: def.key,
      },
    ]);
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ runs: 1, failures: 1, touches: 0 }]);
    expect(await totalsOf(def.key, tenantId)).toMatchObject([{ units: 1, failures: 1 }]);
    const events = await withConn('migrator', 'tenant', async (c) => {
      await c.query(`select set_config('app.tenant_id', $1, false)`, [tenantId]);
      const found = [];
      for (const table of ['tenant.outbox', 'tenant.outbox_v2']) {
        found.push(
          ...(await c.query(`select topic, payload from ${table} where tenant_id = $1::uuid`, [
            tenantId,
          ])),
        );
      }
      return found;
    });
    expect(events).toEqual([
      { topic: 'automations.unit.failed', payload: { key: def.key, number: 2 } },
    ]);
  });

  it('a version that failed although the platform does not know it: only the error', async () => {
    const def = automation();
    const tenantId = await tenant();
    const run = runUnit(def.key, tenantId, () => Promise.reject(new VersionFailure(def.key, 'x')));
    await expect(run).rejects.toThrow(VersionFailure);
    expect(await auditOf(tenantId)).toEqual([]);
  });

  it.each([
    ['touch', { touches: 1 }, record(2, 'other_page', 1)],
    ['most', { mosts: 1 }, record(2, 'too_many', 0, 1)],
    ['missing', { failures: 1 }, record(2, 'too_many')],
    ['unknown', { failures: 1 }, record(2, 'unknown_act')],
  ] as const)(
    'a refused act (%s) without noteRun, returned or thrown',
    async (name, row, audit) => {
      const def = await planted();
      const tenantId = await tenant();
      const zero = { failures: 0, touches: 0, mosts: 0 };
      expect(
        await runUnit(def.key, tenantId, async (v) => (await v.mayAct(ACTS[name])).ok, 'returned'),
      ).toBe(false);
      const thrown = runUnit(
        def.key,
        tenantId,
        async (v) => {
          await v.mayAct(ACTS[name]);
          fail();
        },
        'thrown',
      );
      await expect(thrown).rejects.toThrow('a text');
      expect(await unitsOf(def.key, tenantId)).toMatchObject([
        { unit: 'returned', runs: 1, ...zero, ...row },
        { unit: 'thrown', runs: 1, ...zero, ...row },
      ]);
      expect(await ownRecords(tenantId)).toMatchObject([audit, audit]);
      expect(await totalsOf(def.key, tenantId)).toMatchObject([{ units: 2, seq: 2 }]);
    },
  );

  it('a slip of an answer is no failure by itself', async () => {
    const def = await planted();
    const tenantId = await tenant();
    await runUnit(def.key, tenantId, (v) => v.mayAct(ACTS.output));
    expect(await auditOf(tenantId)).toEqual([]);
  });

  it('a touch whose transaction was rolled back; one that was committed is not written again', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const run = (unit: string, at: 'before' | 'after') =>
      runUnit(
        def.key,
        tenantId,
        async (v) => {
          await v.mayAct(ACTS.touch);
          await commit(tenantId, v, { ok: true }, at === 'before' ? fail : undefined);
          fail();
        },
        unit,
      );
    await expect(run('rolled back', 'before')).rejects.toThrow('a text');
    await expect(run('committed', 'after')).rejects.toThrow('a text');
    expect(await unitsOf(def.key, tenantId)).toMatchObject([
      { unit: 'committed', runs: 1, touches: 1 },
      { unit: 'rolled back', runs: 1, touches: 1 },
    ]);
    expect(await ownRecords(tenantId)).toHaveLength(1);
    // Both reached the platform, also the one whose run threw after its commit.
    expect(await totalsOf(def.key, tenantId)).toMatchObject([{ units: 2, touches: 2 }]);
  });

  it('a touch of an automation that swallows the error of its commit', async () => {
    const def = await planted();
    const tenantId = await tenant();
    await runUnit(def.key, tenantId, async (v) => {
      await v.mayAct(ACTS.touch);
      await commit(tenantId, v, { ok: true }, fail).catch(() => {});
    });
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ runs: 1, touches: 1 }]);
    expect(await ownRecords(tenantId)).toHaveLength(1);
  });

  it('run A touches and is rolled back, run B of the unit commits: the touch of A is not lost', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const a = runUnit(def.key, tenantId, async (v) => {
      await v.mayAct(ACTS.touch);
      await commit(tenantId, v, { ok: true }, fail).catch(() => {});
      expect(await goodRun(def.key, tenantId)).toBe(2);
      fail();
    });
    await expect(a).rejects.toThrow('a text');
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ runs: 2, touches: 1 }]);
    expect(await totalsOf(def.key, tenantId)).toMatchObject([{ units: 1, touches: 1, seq: 2 }]);
  });

  it('A commits its touch and throws, B wrote since: in doubt it is written again', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const a = runUnit(def.key, tenantId, async (v) => {
      await v.mayAct(ACTS.touch);
      await commit(tenantId, v, { ok: true });
      await goodRun(def.key, tenantId);
      fail();
    });
    await expect(a).rejects.toThrow('a text');
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ touches: 2 }]);
    expect(await totalsOf(def.key, tenantId)).toMatchObject([{ units: 1, touches: 1 }]);
  });

  it('what is refused after noteRun is added, and only that', async () => {
    const def = await planted();
    const tenantId = await tenant();
    await runUnit(def.key, tenantId, async (v) => {
      await v.mayAct(ACTS.touch);
      await v.mayAct(ACTS.most);
      await commit(tenantId, v, { ok: true, tokens: 10 });
      await v.mayAct(ACTS.touch);
      await v.mayAct(ACTS.unknown);
    });
    expect(await unitsOf(def.key, tenantId)).toMatchObject([
      { touches: 2, mosts: 1, failures: 1, tokens: 10 },
    ]);
    expect(await ownRecords(tenantId)).toMatchObject([record(2, 'other_page', 1)]);
    // The later write has the higher number, so no reading from before it can win.
    expect(await totalsOf(def.key, tenantId)).toMatchObject([{ seq: 2, failures: 1 }]);
  });

  it('a quiet run counts as a run and keeps its touches, nothing else', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const acts = [ACTS.most, ACTS.missing, ACTS.touch];
    const quiet = (unit: string, given: typeof acts, outcome: UnitOutcome) =>
      runUnit(
        def.key,
        tenantId,
        async (v) => {
          for (const act of given) await v.mayAct(act);
          await commit(tenantId, v, outcome);
        },
        unit,
      );
    await quiet('with', acts, { quiet: true, tokens: 5 });
    await quiet('without', acts.slice(0, 2), { quiet: true });
    expect(await unitsOf(def.key, tenantId)).toMatchObject([
      { unit: 'with', runs: 1, failures: 0, touches: 1, mosts: 0, tokens: 0, quiet: [] },
      { unit: 'without', runs: 1, failures: 0, touches: 0, mosts: 0 },
    ]);
    expect(await ownRecords(tenantId)).toEqual([]);
  });

  it('a version that failed after a quiet note and a touch: the failure is recorded with its code', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const run = runUnit(def.key, tenantId, async (v) => {
      await v.mayAct(ACTS.touch);
      await commit(tenantId, v, { quiet: true });
      throw new VersionFailure(def.key, 'answer_not_readable');
    });
    await expect(run).rejects.toThrow(VersionFailure);
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ failures: 1, touches: 1 }]);
    expect(await ownRecords(tenantId)).toMatchObject([record(2, 'answer_not_readable')]);
  });

  it('a run cut off after a touch: the touch is stored', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const cut = new AbortController();
    const run = withVersion(
      { tenantId, key: def.key, unit: 'u1', signal: cut.signal },
      async (v) => {
        await v.mayAct(ACTS.touch);
        cut.abort();
        throw new Error('cut off');
      },
    );
    await expect(run).rejects.toThrow('cut off');
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ touches: 1 }]);
  });
});

describe('noteRun', () => {
  /** The transaction, whose insert goes to a table that is not there yet. */
  const withoutTable = (tx: TenantWriteTx): TenantWriteTx => ({
    ...tx,
    query: (text, params) =>
      tx.query(text.replace('into tenant.automation_units', 'into tenant.not_there_yet'), params),
  });

  it('refuses the transaction of another tenant', async () => {
    const [known, unknown] = [await planted(), automation()];
    const [one, two] = [await tenant(), await tenant()];
    for (const def of [known, unknown]) {
      const run = runUnit(def.key, one, (v) => commit(two, v, { ok: true }));
      await expect(run).rejects.toThrow(TypeError);
    }
    expect(await auditOf(two)).toEqual([]);
  });

  it('takes the transaction of its tenant however the id is written', async () => {
    const def = await planted();
    const tenantId = await tenant();
    await runUnit(def.key, tenantId.toUpperCase(), (v) => commit(tenantId, v, { ok: true }));
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ runs: 1 }]);
  });

  it('whose write fails lets the change of the automation through', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const run = (unit: string, touch: boolean) =>
      runUnit(
        def.key,
        tenantId,
        async (v) => {
          if (touch) await v.mayAct(ACTS.touch);
          await commitChange(
            getTenantDb(tenantId),
            aChange((tx) => v.noteRun(withoutTable(tx), { ok: true })),
          );
        },
        unit,
      );
    await run('plain', false);
    expect(takeLog()).toEqual(['automations.note_failed 42P01']);
    expect(await ownChanges(tenantId)).toBe(1);
    expect(await unitsOf(def.key, tenantId)).toEqual([]);
    // The touch of such a run is stored afterwards.
    await run('touched', true);
    expect(takeLog()).toEqual(['automations.note_failed 42P01']);
    expect(await ownChanges(tenantId)).toBe(2);
    expect(await ownRecords(tenantId)).toHaveLength(1);
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ unit: 'touched', touches: 1 }]);
  });

  it('in the second transaction of a run whose first was rolled back counts the run once', async () => {
    const def = await planted();
    const tenantId = await tenant();
    await runUnit(def.key, tenantId, async (v) => {
      await v.mayAct(ACTS.touch);
      await commit(tenantId, v, { ok: true }, fail).catch(() => {});
      await commit(tenantId, v, { ok: true });
    });
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ runs: 1, touches: 1 }]);
    expect(await ownRecords(tenantId)).toEqual([]);
  });

  it('takes an odd number of tokens for none, and an outcome that failed for a failure', async () => {
    const def = await planted();
    const tenantId = await tenant();
    for (const tokens of [Number.NaN, -5, 1.5, 7]) {
      await runUnit(def.key, tenantId, (v) =>
        commit(tenantId, v, { ok: false, code: 'x', tokens }),
      );
    }
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ runs: 4, failures: 4, tokens: 7 }]);
  });
});

describe('a record that cannot be stored', () => {
  it('is tried three times', async () => {
    const def = await planted();
    const run = async (failures: number) => {
      const tenantId = await tenant();
      let left = failures;
      const remove = registerPreCommitCheck(async (change, tx) => {
        if (tx.tenantId !== tenantId || change.action !== 'automations.unit.failed') return;
        left -= 1;
        if (left >= 0) fail();
      });
      await runUnit(def.key, tenantId, (v) => v.mayAct(ACTS.touch));
      remove();
      return (await unitsOf(def.key, tenantId)).map((u) => [u.runs, u.touches]);
    };
    expect(await run(2)).toEqual([[1, 1]]);
    expect(takeLog()).toEqual([]);
    expect(await run(3)).toEqual([]);
    expect(takeLog()).toEqual(['automations.unit_not_stored ECONNREFUSED']);
  });

  it('is waited for four seconds and no longer, and is written all the same', async () => {
    const def = await planted();
    const tenantId = await tenant();
    let reached = () => {};
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const free = new Promise<void>((resolve) => {
      release = resolve;
    });
    const remove = registerPreCommitCheck(async (change, tx) => {
      if (tx.tenantId !== tenantId || change.action !== 'automations.unit.failed') return;
      reached();
      await free;
    });
    try {
      let ended = false;
      const running = runUnit(def.key, tenantId, async (v) => {
        await v.mayAct(ACTS.touch);
        // Only the timers from here on: that of the wait, and the database's own.
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      }).then(() => {
        ended = true;
      });
      await held;
      await vi.advanceTimersByTimeAsync(3_999);
      expect(ended).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await running;
      expect(takeLog()).toEqual(['automations.unit_late timeout']);
      expect(await unitsOf(def.key, tenantId)).toEqual([]);
    } finally {
      vi.useRealTimers();
      release();
      remove();
    }
    await vi.waitFor(
      async () =>
        expect(await totalsOf(def.key, tenantId)).toMatchObject([{ units: 1, touches: 1 }]),
      { timeout: 3_000 },
    );
  });

  it('in the window of a move is one log line with its code, and the run after it counts', async () => {
    const def = await planted();
    const tenantId = await tenant();
    const setHosting = (state: 'read_only' | null) =>
      withConn('migrator', 'tenant', (c) =>
        c.query('select hosting.set_state($1::uuid, $2::text, null)', [tenantId, state]),
      );
    // As a job does: it asks, then writes, and the refusal of its own change ends it.
    const run = () =>
      runUnit(def.key, tenantId, async (v) => {
        await v.mayAct(ACTS.touch);
        await commit(tenantId, v, { ok: true });
      });
    await setHosting('read_only');
    try {
      await expect(run()).rejects.toMatchObject({ code: 'TENANT_MOVING' });
      expect(takeLog()).toEqual(['automations.unit_not_stored TENANT_MOVING']);
      expect(await unitsOf(def.key, tenantId)).toEqual([]);
    } finally {
      await setHosting(null);
    }
    await run();
    expect(await unitsOf(def.key, tenantId)).toMatchObject([{ runs: 1, touches: 1 }]);
  });

  it('is one log line, and the result of the run stands', async () => {
    const def = await planted();
    // No such tenant: every statement for it fails.
    const tenantId = newId();
    const got = await runUnit(def.key, tenantId, async (v) => (await v.mayAct(ACTS.touch)).ok);
    expect(got).toBe(false);
    expect(takeLog()).toEqual(['automations.unit_not_stored TENANT_NOT_FOUND']);
    const failure = new VersionFailure(def.key, 'x');
    await expect(runUnit(def.key, tenantId, () => Promise.reject(failure))).rejects.toBe(failure);
    expect(takeLog()).toEqual(['automations.unit_not_stored TENANT_NOT_FOUND']);
  });
});

describe('the part of a tenant in a trial', () => {
  const version = {
    number: 1,
    origin: 'code' as const,
    sha256: '',
    format: 1,
    content: {},
    state: 'trial' as const,
    limitsRev: 0,
  };
  const state = {
    inUse: version,
    previous: null,
    trial: {
      id: '',
      testId: '',
      stage: 1 as const,
      candidate: version,
      against: version,
      watchedUntil: '',
      full: false,
      place: null,
      tenants: null,
    },
    freeze: false,
    base: false,
    returnedBases: [],
    now: '',
  };
  const runtimeWith = (features: string[]) => {
    const get = vi.fn(async () => ({ features }) as never);
    automationHooks.runtime = { get };
    return get;
  };

  it('is its feature, asked only when there is a trial', async () => {
    const get = runtimeWith(['automations.trials']);
    expect(await takesPart(null, 'x')).toBe(false);
    expect(await takesPart({ ...state, trial: null }, 'x')).toBe(false);
    expect(get).not.toHaveBeenCalled();
    expect(await takesPart(state, 'x')).toBe(true);
    expect(get).toHaveBeenCalledWith('x');
    runtimeWith(['knowledge.website']);
    expect(await takesPart(state, 'x')).toBe(false);
  });

  it('is none when it cannot be read or the tenant is unknown', async () => {
    automationHooks.runtime = { get: async () => null };
    expect(await takesPart(state, 'x')).toBe(false);
    automationHooks.runtime = { get: () => Promise.reject(secretError()) };
    expect(await takesPart(state, 'x')).toBe(false);
  });

  it('is not asked in a run of this track', async () => {
    const def: AutomationDef = await planted();
    const get = runtimeWith(['automations.trials']);
    await goodRun(def.key, await tenant());
    expect(get).not.toHaveBeenCalled();
  });
});
