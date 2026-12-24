// K1, the tests with real visitors (track TAB1, step TAB1S11): the attacks of
// autobuild/steps/TAB1S11.md on the test engine (docs/design/part-43.md), written apart from its
// code. Tenant A is the attacker's, B the target. Every case is titled `TAB1 attack <n>: …`; attack 9,
// the staff's permissions, stands in packages/server-admin/test/experiments/permissions.test.ts.
//
//   1  `experiment_index_put` with a tenant and a test that do not belong together is refused; what a
//      forged row of a true pair does, and that the daily pass puts it right;
//   2  `experiment_off` answers yes or no and nothing else;
//   3  `experiment_unit_note` with a unit, a visitor or a user id of another person;
//   4  every function of a tenant's tests, and the staff procedures, with A's tenant and B's test;
//   5  the hourly job of A with events that name B and C; the fleet part on A beside B;
//   6  a mark in A's tests is found nowhere outside A;
//   7  the kept lists of open tests never mix two tenants;
//   8  what the database roles may not do to the tables;
//  10  the definer functions beside temporary objects of the caller's own, and for other roles.
//
// "A process of A" is the client role with the functions of `platform_api`; the calls of the staff run
// with the role `admin`, as the staff process does.
import './faults.ts';
import {
  type Actor,
  commitChange,
  type DbTarget,
  getTenantDb,
  platformApi,
  setDbRole,
  type TenantDb,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  createTestTenant,
  purgeTenant,
  SCRATCH_QUEUE_PREFIX,
  withConn,
  withTempObjects,
} from '@erp/db/testing';
import type { TestInput } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import {
  createTenantTest,
  EXPERIMENTS_TENANT_TICK_JOB,
  noteTenantUnits,
  openTenantTests,
  purgeTenantUnits,
  readTenantTest,
  replaceTenantDraft,
  resendIndexRows,
  setTenantShares,
  startTenantTest,
  stopTenantTest,
  tenantWork,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mendIndexRows } from '../../../server-admin/src/experiments/steps/mend-index.ts';
import { experimentsPart } from '../../../server-admin/src/experiments/tick.ts';
import { adminTestApp } from '../../../server-admin/src/testing.ts';
import { testInput, version } from '../../../server-admin/test/experiments/stories/input.ts';
import { openSeamForTests } from '../../src/experiments/open.ts';
import { registerServerJobs } from '../../src/index.ts';
import { testApp } from '../../src/testing.ts';
import { dbFaults } from '../experiments/faulty-db.ts';
import {
  asTenantOwner,
  daysAgo,
  deleteIndexRows,
  endedAt,
  indexOf,
  plantIndexRow,
  plantTest,
  plantUnits,
  unitCounts,
} from '../experiments/planted-tests.ts';
import {
  deletePlatformTests,
  platformUnits,
  storedPlatformTest,
} from '../experiments/platform-tests.ts';
import { standIns, standInUses, useStandInKinds } from '../experiments/stand-in-kinds.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  type Tenant,
  tenantTables,
  type World,
} from './world.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('../experiments/faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});
vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

type Json = Record<string, unknown>;
const RUN = newId().replaceAll('-', '').slice(-12);
const KIND = standIns().tenant.key;
/** The highest `rev` the column can hold. */
const TOP = 2_147_483_647;
const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'k1-experiments' };
const STAFF: Actor = { userId: null, staffId: newId(), requestId: 'k1-experiments' };
const STOPPED = { outcome: 'stopped', code: 'by_hand' } as const;
const SHARES = { a: 8000, b: 2000 };
/** The codes of a refused right, of a refused change and of a relation or function that is not there. */
const DENIED = '42501';
const KEPT = '23001';
const GONE = '42P01';

let w: World;
let undoKinds: () => void;
/** The first running test of each; B's id is one of `w.b.ownIds`. */
const open = { a: '', b: '' };
/** Tenants made here, beside the world's. */
const extra: string[] = [];

// ---------- helpers ----------

const where = (t: Tenant) => ({ tenantId: t.ids.tenantId, target: 'tenant' as const });

/**
 * A draft of `t` whose every free text holds `words`. Its version `a` is what is in use for the
 * subject: the start gate asks for it.
 */
function inputWith(words: string, over: Partial<TestInput> = {}): TestInput {
  const input = testInput(KIND, {
    name: `${words} name`,
    subject: `${words} subject ${newId()}`,
    versions: [version(`${words} first`), version(`${words} second`)],
    ...over,
  });
  standInUses(input.subject, input.versions[0] as TestInput['versions'][number]);
  return input;
}
async function draftOf(db: TenantDb, words: string, over: Partial<TestInput> = {}) {
  return (await createTenantTest(db, STAFF, inputWith(words, over))).testId;
}
async function runningOf(db: TenantDb, words: string, over: Partial<TestInput> = {}) {
  const id = await draftOf(db, words, over);
  await startTenantTest(db, STAFF, id, { rev: 1 });
  return id;
}
/** Notes units of a test inside one change of the tenant. */
const noted = (db: TenantDb, testId: string, units: readonly string[]) =>
  commitChange(db, {
    actor: SYSTEM,
    action: 'k1.note_units',
    object: { kind: 'experiment', id: testId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) =>
      noteTenantUnits(
        tx,
        testId,
        units.map((unit) => ({ unit, version: 'a', stage: 1, seenAt: new Date().toISOString() })),
      ),
    audit: ({ added }) => ({ added }),
    events: ({ added }) => [{ topic: 'k1.note_units', payload: { added } }],
  });

/** Everything an error says: its own fields too (`detail`, `hint`, `where` of the database). */
function wordsOf(error: unknown): string {
  const e = error as Error;
  const own = Object.fromEntries(Object.getOwnPropertyNames(e).map((k) => [k, (e as never)[k]]));
  delete own.stack;
  // The statement and its parameters are the caller's own.
  delete own.query;
  delete own.parameters;
  delete own.args;
  return JSON.stringify({ name: e.name, ...own });
}
interface Refusal {
  code: string;
  message: string;
  words: string;
}
/** The refusal `call` ends with; fails when it is answered. */
async function refusal(call: Promise<unknown>): Promise<Refusal> {
  const [result] = await Promise.allSettled([call]);
  if (result.status === 'fulfilled') {
    throw new Error(`the attack was answered: ${JSON.stringify(result.value)}`);
  }
  const { code, message } = result.reason as { code?: string; message?: string };
  return { code: String(code), message: String(message), words: wordsOf(result.reason) };
}
/** Runs `attack` and expects that nothing of tenant B changed. */
async function untouched<T>(attack: () => Promise<T>, of: Tenant = w.b): Promise<T> {
  const before = await fingerprint(of);
  const answer = await attack();
  expect(changed(before, await fingerprint(of)), 'what of the tenant changed').toEqual([]);
  return answer;
}

/** `experiment_index_put` as erp_client sends it, without the wrapper: the database's own error. */
const rawPut = (tenant: string | null, test: string | null, rev: number | null) =>
  withConn('client', 'platform', (c) =>
    c.query(
      `select platform_api.experiment_index_put(
         $1::uuid, $2::uuid, 'forged.kind', 'ended', 'stopped', $3::int) as put`,
      [tenant, test, rev],
    ),
  );

/** Runs `fn` as the staff process does. */
async function inStaffProcess<T>(fn: () => Promise<T>): Promise<T> {
  setDbRole('admin');
  try {
    return await fn();
  } finally {
    setDbRole('client');
  }
}
const staffOf = (roleKey: string) =>
  adminTestApp({
    session: { staffId: newId(), roleKey, secondFactor: true },
    reportError: () => {},
  });
const staffCall = (procedure: string, input: Json, roleKey = 'owner') =>
  inStaffProcess(() => staffOf(roleKey).call(`experiments.${procedure}`, input));

let ticks = 0;
const cursors = `k1exp_${RUN}`;
/** One tick of the fleet part, in which every pass is due, over these tenants alone. */
const tick = (tenantIds: readonly string[]) => {
  ticks += 1;
  return inStaffProcess(() =>
    experimentsPart().run({
      now: new Date(),
      left: () => 60_000,
      cursorPrefix: `${cursors}_${ticks}`,
      tenantIds,
    }),
  );
};
/** A tenant with nothing but what the case plants; without the feature. */
async function plainTenant() {
  const t = await createTestTenant();
  extra.push(t.tenantId);
  return { ...t, target: 'tenant' as const, db: getTenantDb(t.tenantId) };
}
/** Switches the feature for one tenant of the world. */
const setFeature = (tenantId: string, on: boolean) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, jsonb_build_object('experiments.core', $2::boolean))
       on conflict (tenant_id) do update
         set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
      [tenantId, on],
    ),
  );

/** What the console got while `fn` ran. */
async function logged(fn: () => Promise<void>): Promise<string> {
  const lines: string[] = [];
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      lines.push(
        args.map((x) => (x instanceof Error ? wordsOf(x) + x.stack : String(x))).join(' '),
      );
    }),
  );
  try {
    await fn();
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
  return lines.join('\n');
}

// ---------- the world ----------

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  undoKinds = useStandInKinds();
  w = await createWorld(testApp());
  for (const [key, t] of [
    ['a', w.a],
    ['b', w.b],
  ] as const) {
    open[key] = await runningOf(t.db, t.sentinel, { key: `${t.sentinel} key` });
    await noted(t.db, open[key], [`visitor:${t.sentinel}:1`, `visitor:${t.sentinel}:2`]);
  }
  w.b.ownIds.push(open.b);
}, 300_000);
afterEach(() => {
  dbFaults.indexPut = null;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  undoKinds?.();
  await closeJobsHarness();
  await deletePlatformTests();
  const ids = [w?.a.ids.tenantId, w?.b.ids.tenantId, ...extra].filter(Boolean) as string[];
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  await deleteIndexRows(ids);
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.job_cursors where name like $1', [`${cursors}%`]),
  );
  for (const id of extra) await purgeTenant(id);
  resetJobs();
}, 60_000);

// ---------- the cases ----------

describe('attack 1, the index row of a tenant’s test', () => {
  it.each([
    ['the next rev', 3],
    ['the highest rev', TOP],
  ])(
    'TAB1 attack 1: a tenant and a test that do not belong together are refused with %s, and nothing of B changes',
    async (_what, rev) => {
      const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
      const ownRows = await indexOf(a);
      await untouched(async () => {
        for (const [tenant, test] of [
          [b, open.a],
          [a, open.b],
        ] as const) {
          const wrapped = await refusal(
            platformApi('client').experiment_index_put(tenant, test, KIND, 'ended', 'stopped', rev),
          );
          expect(wrapped.code).toBe('TEST_TAKEN');
          const raw = await refusal(rawPut(tenant, test, rev));
          expect(raw.message).toBe('TEST_TAKEN');
          for (const { words } of [wrapped, raw]) {
            expect(leaksOf(words, w.b, [tenant, test])).toEqual([]);
          }
          // Of whom the test is, the answer to A does not say.
          if (tenant === a) expect(raw.words).not.toContain(b);
        }
      });
      expect(await indexOf(a)).toEqual(ownRows);
    },
  );

  it('TAB1 attack 1: a call without a tenant, a test or a rev writes nothing', async () => {
    await untouched(async () => {
      expect((await refusal(rawPut(null, open.b, TOP))).message).toBe('TENANT_NOT_FOUND');
      expect((await refusal(rawPut(newId(), open.b, TOP))).message).toBe('TENANT_NOT_FOUND');
      expect((await refusal(rawPut(w.b.ids.tenantId, null, TOP))).code).toBe('23502');
      expect((await refusal(rawPut(w.b.ids.tenantId, open.b, null))).code).toBe('23502');
    });
  });

  // What is trusted: a server that knows B's tenant id and B's test id may write B's row.
  it('TAB1 attack 1: a forged row of a true pair is taken; staff’s get reads the test itself, and the daily pass puts the row right', async () => {
    const b = w.b.ids.tenantId;
    const truth = (await indexOf(b))[open.b];
    expect(truth).toEqual({ state: 'running', outcome: null, rev: 2 });
    const [before] = [await readTenantTest(w.b.db, open.b)];
    for (const rev of [2, 3, TOP]) {
      // The same rev is not taken, only a higher one.
      expect(await rawPut(b, open.b, rev)).toEqual([{ put: rev > 2 }]);
      if (rev === 2) continue;
      expect((await indexOf(b))[open.b]).toEqual({ state: 'ended', outcome: 'stopped', rev });

      const got = await staffCall('get', { tenantId: b, testId: open.b }, 'support');
      expect(got.status, JSON.stringify(got.data)).toBe(200);
      expect(got.data).toMatchObject({ state: 'running', outcome: null, rev: 2 });
      expect(await readTenantTest(w.b.db, open.b)).toEqual(before);

      const { detail } = await tick([b]);
      expect(detail).toMatchObject({ closing: 0, upkeep: 0 });
      expect(detail).not.toHaveProperty('error');
      expect((await indexOf(b))[open.b]).toEqual(truth);
    }
    expect(await readTenantTest(w.b.db, open.b)).toEqual(before);
    // And the row takes the next true move again.
    await setTenantShares(w.b.db, STAFF, open.b, SHARES);
    expect((await indexOf(b))[open.b]).toEqual({ ...truth, rev: 3 });
  });

  it.each([
    ['ended', 'running'],
    ['running', 'ended'],
  ])(
    'TAB1 attack 1: closing is not deceived by a forged row that says %s of a test that is %s',
    async (forged, state) => {
      const t = await plainTenant();
      const id = await plantTest(t, state === 'ended' ? endedAt(daysAgo(300)) : {});
      await plantIndexRow(t.tenantId, id, forged, TOP);
      const { detail } = await tick([t.tenantId]);
      expect(detail).not.toHaveProperty('error');
      // An open one is ended once, one that had ended is left as it was.
      const ended = await readTenantTest(t.db, id);
      expect(ended).toMatchObject({
        state: 'ended',
        outcomeCode: state === 'running' ? 'feature_off' : 'by_hand',
        rev: 3,
      });
      expect(await indexOf(t.tenantId)).toEqual({
        [id]: { state: 'ended', outcome: 'stopped', rev: 3 },
      });
    },
  );

  it('TAB1 attack 1: a test id the index does not know is taken; the row of no test goes with the daily pass, and B gets its own back', async () => {
    const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
    const nobody = newId();
    const late = await (async () => {
      // B's test whose index row was not written yet.
      dbFaults.indexPut = async () => {
        throw Object.assign(new Error('away'), { code: 'ECONNREFUSED' });
      };
      try {
        return await runningOf(w.b.db, w.b.sentinel);
      } finally {
        dbFaults.indexPut = null;
      }
    })();
    const own = await indexOf(b);
    for (const id of [nobody, late]) expect(await rawPut(a, id, TOP)).toEqual([{ put: true }]);
    // B's own row is refused now. It is reported, not thrown, and the others of B are sent.
    expect(await resendIndexRows(w.b.db, { since: new Date(0), limit: 500 })).toMatchObject({
      next: null,
    });
    expect(await indexOf(b)).toEqual(own);
    expect(await readTenantTest(w.b.db, late)).toMatchObject({ state: 'running', rev: 2 });

    await tick([a]);
    expect(Object.keys(await indexOf(a))).toEqual(
      expect.not.arrayContaining([nobody, late] as string[]),
    );
    expect((await indexOf(a))[open.a]).toMatchObject({ state: 'running' });
    await resendIndexRows(w.b.db, { since: new Date(0), limit: 500 });
    expect((await indexOf(b))[late]).toEqual({ state: 'running', outcome: null, rev: 2 });
  });
});

describe('attack 2, the switch', () => {
  it('TAB1 attack 2: experiment_off with B’s tenant id says yes or no, and nothing of the switch', async () => {
    const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
    const setBy = newId();
    const kind = `k1.off_${RUN}`;
    const ask = (k: string | null, tenant: string | null) =>
      withConn('client', 'platform', (c) =>
        c.query('select * from platform_api.experiment_off($1::text, $2::uuid)', [k, tenant]),
      );
    const turn = (off: boolean) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.experiment_switches set off = $2, reason = $3, set_by = $4::uuid
            where tenant_id = $1::uuid returning scope`,
          [b, off, `${w.b.sentinel} reason`, setBy],
        ),
      );
    expect(await ask(kind, b)).toEqual([{ experiment_off: false }]);
    expect(await turn(true)).toHaveLength(1);
    try {
      expect(await ask(kind, b)).toEqual([{ experiment_off: true }]);
      // B's switch is B's alone, and no kind or missing value reaches it.
      for (const [k, tenant] of [
        [kind, a],
        [kind, null],
        [null, null],
        [`${kind}' or true --`, a],
        [`tenant:${b}`, null],
      ] as const) {
        expect(await ask(k, tenant), String(k)).toEqual([{ experiment_off: false }]);
      }
    } finally {
      await turn(false);
    }
  });

  it('TAB1 attack 2: no other function the client may call reads a switch, and this one can answer a boolean only', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.proname::text as name, p.prorettype::regtype::text as answers, p.proretset as many
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname not in ('pg_catalog', 'information_schema')
            and p.prosrc ilike '%experiment_switches%'
            and has_function_privilege('erp_client', p.oid, 'execute')`,
      ),
    );
    expect(rows).toEqual([{ name: 'experiment_off', answers: 'boolean', many: false }]);
  });
});

describe('attack 3, the units of a platform test', () => {
  const COLUMNS = ['added', 'counted', 'seen_at', 'share', 'stage', 'version'];
  interface Note {
    unit: string;
    before?: string;
    version?: string;
    share?: number;
    user?: string | null;
  }
  const note = (test: string, n: Note) =>
    withConn('client', 'platform', (c) =>
      c.query(
        `select * from platform_api.experiment_unit_note(
           $1::uuid, $2, $3, $4, 1, $5::int, $6::uuid)`,
        [test, n.unit, n.before ?? null, n.version ?? 'a', n.share ?? 5000, n.user ?? null],
      ),
    );
  const person = () => {
    const user = newId();
    return { user, unit: `user:${user}` };
  };

  it('TAB1 attack 3: with the unit of another person the stored version is answered, six fields and no id, and nothing changes', async () => {
    const { id } = await storedPlatformTest();
    const [victim, attacker] = [person(), person()];
    await note(id, { ...victim, version: 'a' });
    const before = await platformUnits(id);
    const [answer] = await note(id, { unit: victim.unit, version: 'b', user: attacker.user });
    expect(answer).toMatchObject({ version: 'a', stage: 1, share: 5000, added: false });
    expect(Object.keys(answer as Json).sort()).toEqual(COLUMNS);
    expect(JSON.stringify(answer)).not.toContain(victim.user);
    expect(await platformUnits(id)).toEqual(before);
  });

  // What the function reveals to a caller that is trusted with ids, and no more: whether the unit
  // has a row, and its version, stage, share, `counted` and time. Never whose it is, no list of
  // units and nothing of a unit the caller does not name in full.
  it('TAB1 attack 3: a caller can ask whether a unit has a row without leaving one, and only with its whole name', async () => {
    const { id } = await storedPlatformTest();
    const victim = person();
    await note(id, { ...victim, version: 'a' });
    const before = await platformUnits(id);
    const probe = (unit: string | null, before_?: string) =>
      note(id, { unit: unit as string, share: 0, ...(before_ ? { before: before_ } : {}) });
    expect(await probe(victim.unit)).toMatchObject([{ version: 'a', added: false }]);
    for (const unit of [
      `user:${newId()}`,
      victim.unit.slice(0, -1),
      `${victim.unit.slice(0, -4)}%`,
      `${victim.unit} `,
      victim.unit.toUpperCase(),
      null,
    ]) {
      const { message, words } = await refusal(probe(unit));
      expect(message, String(unit)).toBe('INVALID_DRAW');
      expect(words).not.toContain(victim.user);
    }
    expect((await refusal(probe(`user:${newId()}`, victim.unit))).message).toBe('USER_REQUIRED');
    // The same unit in a test it is not in, and a test that is none.
    const { id: other } = await storedPlatformTest();
    expect((await refusal(note(other, { unit: victim.unit, share: 0 }))).message).toBe(
      'INVALID_DRAW',
    );
    expect(await note(newId(), { unit: victim.unit })).toEqual([]);
    expect(await platformUnits(id)).toEqual(before);
    expect(await platformUnits(other)).toEqual([]);
  });

  it('TAB1 attack 3: the row of a visitor who has a person, and the row of a person, cannot be taken over', async () => {
    const { id } = await storedPlatformTest();
    const [victim, attacker, named] = [person(), person(), person()];
    const [taken, marked] = [`visitor:${newId()}`, `visitor:${newId()}`];
    await note(id, { unit: taken, version: 'a' });
    await note(id, { ...victim, before: taken });
    // Noted with a person's id already, and still counted.
    await note(id, { unit: marked, version: 'a', user: named.user });
    const rows = async () =>
      (await platformUnits(id)).filter((r) => !String(r.unit).startsWith(attacker.unit));
    const before = await rows();
    let n = 0;
    for (const stolen of [taken, marked, victim.unit]) {
      n += 1;
      const unit = `${attacker.unit}:${n}`;
      // A draw of its own, not the version of the other.
      expect(
        await note(id, { unit, before: stolen, user: attacker.user, version: 'b' }),
        stolen,
      ).toMatchObject([{ version: 'b', counted: true, added: true }]);
    }
    expect(await rows()).toEqual(before);
  });

  // Trusted: a visitor nobody has taken yet goes to the first caller that names it whole.
  it('TAB1 attack 3: a visitor without a person goes to the first who names it, once', async () => {
    const { id } = await storedPlatformTest();
    const [first, second] = [person(), person()];
    const visitor = `visitor:${newId()}`;
    await note(id, { unit: visitor, version: 'a' });
    const answers = await Promise.all(
      [first, second].map((who) => note(id, { ...who, before: visitor, version: 'b' })),
    );
    expect(answers.map(([r]) => r?.version).sort()).toEqual(['a', 'b']);
    const rows = await platformUnits(id);
    expect(rows.filter((r) => r.version === 'a' && r.counted)).toHaveLength(1);
    expect(rows.find((r) => r.unit === visitor)).toMatchObject({ counted: false });
  });
});

describe('attack 4, A’s tenant and B’s test', () => {
  it('TAB1 attack 4: every function of a tenant’s tests finds no such test, and nothing of A or B changes', async () => {
    const { db } = w.a;
    const draft = await draftOf(w.b.db, w.b.sentinel);
    w.b.ownIds.push(draft);
    const attacks: [string, (id: string) => Promise<unknown>][] = [
      ['replaceTenantDraft', (id) => replaceTenantDraft(db, STAFF, id, 1, inputWith('forged'))],
      ['startTenantTest', (id) => startTenantTest(db, STAFF, id, { rev: 1 })],
      ['setTenantShares', (id) => setTenantShares(db, STAFF, id, { a: 5000, b: 5000 })],
      ['stopTenantTest', (id) => stopTenantTest(db, SYSTEM, id, STOPPED)],
      ['noteTenantUnits', (id) => noted(db, id, [`visitor:${newId()}`])],
    ];
    await untouched(
      () =>
        untouched(async () => {
          for (const id of [open.b, open.b.toUpperCase(), draft]) {
            for (const [name, attack] of attacks) {
              const { code, words } = await refusal(attack(id));
              expect(code, name).toBe('not_found');
              expect(leaksOf(words, w.b, [id, id.toLowerCase()]), name).toEqual([]);
            }
            expect(await readTenantTest(db, id)).toBeNull();
          }
        }),
      w.a,
    );
  });

  it('TAB1 attack 4: the same key makes a test of A’s own, and the index rows sent after B’s test are A’s', async () => {
    const { db } = w.a;
    await untouched(async () => {
      const id = await draftOf(db, 'forged', { key: `${w.b.sentinel} key` });
      expect(id).not.toBe(open.b);
      expect(await readTenantTest(db, id)).toMatchObject({ state: 'draft', rev: 1 });
      const sent: string[][] = [];
      const real = platformApi('client').experiment_index_put;
      dbFaults.indexPut = (...row) => {
        sent.push([row[0], row[1]]);
        return real(...row);
      };
      for (const after of [undefined, open.b, w.b.ids.recordId]) {
        const page = { since: new Date(0), limit: 500 };
        await resendIndexRows(db, after === undefined ? page : { ...page, after });
      }
      expect(sent.length).toBeGreaterThan(1);
      const own = await asTableOwner(
        w.a.ids.tenantId,
        'select id::text as id from tenant.experiments where tenant_id = $1::uuid',
        [w.a.ids.tenantId],
      );
      for (const [tenant, test] of sent) {
        expect(tenant).toBe(w.a.ids.tenantId);
        expect(own).toContainEqual({ id: test });
      }
      const work = await tenantWork(db, new Date());
      expect(work.open).toContain(open.a);
      expect(leaksOf(work, w.b)).toEqual([]);
    });
  });

  it('TAB1 attack 4: old units are deleted of the tenant the call names, though both have a test with that id', async () => {
    const id = newId();
    for (const t of [w.a, w.b]) {
      await plantTest(where(t), { ...endedAt(daysAgo(90)), id });
      await plantUnits(where(t), id, 4);
    }
    await untouched(async () => {
      const done = await purgeTenantUnits(
        w.a.db,
        (change) => commitChange(w.a.db, change),
        new Date(),
      );
      expect(done.deleted).toBe(4);
    });
    expect((await unitCounts(where(w.a)))[id]).toBeUndefined();
    expect((await unitCounts(where(w.b)))[id]).toBe(4);
  });

  it('TAB1 attack 4: the staff procedures answer NOT_FOUND for A’s tenant, or the platform, with B’s test', async () => {
    const calls: [string, Json][] = [
      ['get', {}],
      ['events', {}],
      ['start', { rev: 1 }],
      ['setShares', { shares: { a: 5000, b: 5000 } }],
      ['stop', { reason: 'an attack' }],
    ];
    await untouched(async () => {
      for (const home of [{ tenantId: w.a.ids.tenantId }, {}]) {
        for (const [name, more] of calls) {
          const res = await staffCall(name, { ...more, ...home, testId: open.b });
          expect(res.status, name).toBe(404);
          expect(leaksOf(res.data, w.b, [open.b]), name).toEqual([]);
        }
      }
      const list = await staffCall('list', { tenantId: w.a.ids.tenantId, limit: 50 });
      expect(list.status).toBe(200);
      expect(JSON.stringify(list.data)).toContain(open.a);
      expect(leaksOf(list.data, w.b)).toEqual([]);
    });
  });
});

describe('attack 5, the job of a tenant and the tick of the fleet', () => {
  it('TAB1 attack 5: the hourly job of A, with events that name B and C, works on A alone', async () => {
    const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
    const c = await plainTenant();
    const asC = { ids: { tenantId: c.tenantId, ownerId: newId() } } as Tenant;
    const old = newId();
    const tests: Record<string, string> = {};
    for (const t of [where(w.a), where(w.b), c]) {
      await plantTest(t, { ...endedAt(daysAgo(60)), id: old });
      await plantUnits(t, old, 3);
      const id = await plantTest(t);
      await plantIndexRow(t.tenantId, id, 'draft');
      tests[t.tenantId] = id;
    }
    await untouched(
      () =>
        untouched(async () => {
          await commitChange(w.a.db, {
            actor: SYSTEM,
            action: 'k1.events',
            object: { kind: 'experiment', id: a },
            authorize: async () => {},
            validate: async () => {},
            apply: async (tx) => {
              for (const tenantId of [undefined, b, c.tenantId]) {
                await writeEvent(tx, {
                  topic: `job.${EXPERIMENTS_TENANT_TICK_JOB}`,
                  payload: tenantId ? { tenantId, testId: tests[tenantId] as string } : {},
                });
              }
            },
            audit: () => ({}),
            events: () => [{ topic: 'k1.events', payload: {} }],
          });
          const ran = (await runJobsUntilIdle({ tenantIds: [a] })).filter(
            (r) => r.job === EXPERIMENTS_TENANT_TICK_JOB,
          );
          expect(ran).toHaveLength(3);
          for (const r of ran) expect(r).toMatchObject({ tenantId: a, outcome: 'done' });
        }),
      asC,
    );
    const left = await Promise.all([where(w.a), where(w.b), c].map((t) => unitCounts(t)));
    expect(left.map((counts) => counts[old])).toEqual([undefined, 3, 3]);
    const states = await Promise.all(
      [a, b, c.tenantId].map(async (id) => (await indexOf(id))[tests[id] as string]?.state),
    );
    expect(states).toEqual(['running', 'draft', 'draft']);
  }, 60_000);

  it('TAB1 attack 5: A loses the feature: the fleet part ends A’s tests, and B, which has the others too, keeps its own', async () => {
    const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
    const id = await runningOf(w.a.db, w.a.sentinel);
    // The world's row of no test, and what the cases before left behind.
    await inStaffProcess(() => mendIndexRows(b));
    await setFeature(a, false);
    try {
      const features = await Promise.all(
        [a, b].map(async (t) => (await platformApi('admin').tenant_runtime(t))?.features ?? []),
      );
      const without = (features[1] ?? []).filter((key) => key !== 'experiments.core');
      expect([...(features[0] ?? [])].sort()).toEqual([...without].sort());
      expect(features[1]).toContain('experiments.core');
      await untouched(async () => {
        const { detail } = await tick([a, b]);
        expect(detail).not.toHaveProperty('error');
        expect(detail?.closing).toBeGreaterThanOrEqual(1);
      });
      expect((await tenantWork(w.a.db, new Date())).open).toEqual([]);
      expect(await readTenantTest(w.a.db, id)).toMatchObject({
        state: 'ended',
        outcomeCode: 'feature_off',
      });
      expect((await tenantWork(w.b.db, new Date())).open).toContain(open.b);
    } finally {
      await setFeature(a, true);
    }
    open.a = await runningOf(w.a.db, w.a.sentinel);
  }, 60_000);
});

describe('attack 6, a mark in A', () => {
  /** The tables outside schema `tenant` that hold `mark`, and those of B inside it. */
  async function placesOf(mark: string): Promise<{ found: string[]; looked: string[] }> {
    const found: string[] = [];
    const looked: string[] = [];
    for (const target of ['platform', 'tenant'] as const) {
      const tables = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select format('%I.%I', n.nspname, c.relname) as name
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where c.relkind in ('r', 'p') and not c.relispartition
              and n.nspname not like 'pg\\_%' and n.nspname not in ('information_schema', 'tenant')
            order by 1`,
        ),
      );
      // The queue's schemas belong to the dispatcher.
      let rest = tables.map(({ name }) => name);
      for (const role of ['migrator', 'dispatch'] as const) {
        if (role === 'dispatch' && target === 'platform') break;
        const refused: string[] = [];
        await withConn(role, target, async (c) => {
          for (const name of rest) {
            try {
              const [row] = await c.query<{ n: number }>(
                `select count(*)::int as n from ${name} x where x::text ilike $1`,
                [`%${mark}%`],
              );
              looked.push(name);
              if (row?.n) found.push(name);
            } catch (error) {
              const { code } = error as { code?: string };
              // The scratch queue of another test file, dropped since the tables were listed.
              if (code === GONE && name.startsWith(SCRATCH_QUEUE_PREFIX)) continue;
              if (code !== DENIED) throw error;
              refused.push(name);
            }
          }
        });
        rest = refused;
      }
      if (target === 'tenant') expect(rest, 'tables nobody could read').toEqual([]);
    }
    for (const table of await tenantTables()) {
      const rows = await asTableOwner(
        w.b.ids.tenantId,
        `select 1 from tenant."${table}" x where x::text ilike $1 limit 1`,
        [`%${mark}%`],
      );
      if (rows.length > 0) found.push(`tenant.${table} of B`);
    }
    return { found, looked };
  }

  it('TAB1 attack 6: what A writes into its tests is in no platform table, queue row, failure, staff audit, log line or answer for B', async () => {
    const mark = `mark${RUN}`;
    const { a, b } = w;
    const reports: string[] = [];
    vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      reports.push(String(init.body));
      return new Response();
    });
    const answers: unknown[] = [];
    const said = await logged(async () => {
      // A whole life by the staff, with the mark in every free text but the staff's own reason.
      const input = inputWith(mark, { key: `${mark} key` });
      const made = await staffCall('create', { ...input, tenantId: a.ids.tenantId });
      expect(made.status, JSON.stringify(made.data)).toBe(200);
      const { testId } = made.data as { testId: string };
      const ref = { tenantId: a.ids.tenantId, testId };
      const steps: [string, Json][] = [
        ['start', { rev: 1 }],
        ['setShares', { shares: SHARES }],
        ['get', {}],
        ['events', {}],
      ];
      for (const [name, more] of steps) {
        const res = await staffCall(name, { ...ref, ...more });
        expect(res.status, `${name}: ${JSON.stringify(res.data)}`).toBe(200);
      }
      await noted(a.db, testId, [`visitor:${mark}`]);
      await asTableOwner(
        a.ids.tenantId,
        `insert into tenant.experiment_events (tenant_id, id, test_id, event, detail, origin)
         values ($1::uuid, $2::uuid, $3::uuid, 'stage', jsonb_build_object('note', $4::text), 'kind')`,
        [a.ids.tenantId, newId(), testId, mark],
      );

      // Refusals and failures that hold the mark: of the engine, of the staff API, of a unit's name.
      const long = `${mark} `.repeat(30);
      for (const over of [{ name: long }, { subject: long }, { kind: 'nobody' }]) {
        const res = await staffCall('create', { ...input, ...over, tenantId: a.ids.tenantId });
        expect(res.status).toBe(422);
      }
      await refusal(createTenantTest(a.db, STAFF, inputWith(mark, { name: long })));
      expect((await refusal(noted(a.db, testId, [`${mark}@example.test`]))).words).not.toContain(
        mark,
      );
      // An index row that is refused with the caller's row in its detail, as the database writes it:
      // reported after a move, and the final failure of the hourly job.
      dbFaults.indexPut = async () => {
        throw Object.assign(new Error('new row violates a check constraint'), {
          code: '23514',
          detail: `Failing row contains (${mark}).`,
        });
      };
      await setTenantShares(a.db, STAFF, testId, { a: 7000, b: 3000 });
      await commitChange(a.db, {
        actor: SYSTEM,
        action: 'k1.events',
        object: { kind: 'experiment', id: testId },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => writeEvent(tx, { topic: `job.${EXPERIMENTS_TENANT_TICK_JOB}`, payload: {} }),
        audit: () => ({}),
        events: () => [{ topic: 'k1.events', payload: {} }],
      });
      const ran = await runJobsUntilIdle({ tenantIds: [a.ids.tenantId] });
      expect(ran.map((r) => r.job)).toContain(EXPERIMENTS_TENANT_TICK_JOB);
      dbFaults.indexPut = null;
      const failures = await withConn('dispatch', 'tenant', (c) =>
        c.query('select * from jobs.failures where tenant_id = $1::uuid', [a.ids.tenantId]),
      );
      expect(failures.length, 'the job failed for good').toBeGreaterThan(0);
      await tick([a.ids.tenantId, b.ids.tenantId]);

      // B's answers.
      const ofB = { tenantId: b.ids.tenantId };
      for (const [name, more] of [
        ['list', ofB],
        ['get', { ...ofB, testId: open.b }],
        ['events', { ...ofB, testId: open.b }],
        ['list', { scope: 'tenant' }],
        ['list', {}],
      ] as const) {
        const res = await staffCall(name, more);
        expect(res.status).toBe(200);
        answers.push(res.data);
      }
      answers.push(await openTenantTests(a.db, { fresh: true }).then(() => null));
      answers.push(await openTenantTests(b.db), await openTenantTests(b.db, { fresh: true }));
      answers.push(await readTenantTest(b.db, open.b), await tenantWork(b.db, new Date()));
      await settleReports();
    });

    // The mark is where it belongs, so a search would find it.
    const own = await asTableOwner(
      a.ids.tenantId,
      `select (select count(*)::int from tenant.experiments x where x::text like $1) as tests,
              (select count(*)::int from tenant.experiment_units x where x::text like $1) as units,
              (select count(*)::int from tenant.experiment_events x where x::text like $1) as events`,
      [`%${mark}%`],
    );
    expect(own).toEqual([{ tests: 1, units: 1, events: 1 }]);
    expect(reports.length, 'the index row that failed was reported').toBeGreaterThan(0);

    const { found, looked } = await placesOf(mark);
    expect(looked).toEqual(
      expect.arrayContaining([
        'platform.experiment_index',
        'platform.experiments',
        'platform.staff_audit',
        'jobs.failures',
      ]),
    );
    expect(found).toEqual([]);
    for (const text of [said, ...reports, JSON.stringify(answers)]) {
      expect(text).not.toContain(mark);
    }
  }, 120_000);
});

describe('attack 7, the kept lists', () => {
  const ids = (list: readonly { id: string }[]) => list.map((t) => t.id).sort();

  it('TAB1 attack 7: A and B asked in turn, at once and after an error never get a test of the other', async () => {
    const { a, b } = w;
    const own = {
      a: (await tenantWork(a.db, new Date())).open,
      b: (await tenantWork(b.db, new Date())).open,
    };
    expect(own.a).toContain(open.a);
    expect(own.b).toContain(open.b);
    expect(own.a.filter((id) => own.b.includes(id))).toEqual([]);
    /** The database of `t`, whose read fails and says what it read. */
    const failing = (t: Tenant): TenantDb => ({
      ...t.db,
      read: () => Promise.reject(new Error(`${t.sentinel} could not be read`)),
    });
    let now = Date.now();
    const undo = openSeamForTests({ clock: () => now });
    try {
      // In turn, the second time from what is kept.
      for (let i = 0; i < 2; i += 1) {
        expect(ids(await openTenantTests(a.db))).toEqual([...own.a].sort());
        expect(ids(await openTenantTests(b.db))).toEqual([...own.b].sort());
      }
      // At once, half of them past what is kept.
      const lists = await Promise.all(
        Array.from({ length: 40 }, (_, n) =>
          openTenantTests((n % 2 ? b : a).db, { fresh: n % 4 > 1 }),
        ),
      );
      lists.forEach((list, n) => {
        expect(ids(list)).toEqual([...(n % 2 ? own.b : own.a)].sort());
      });
      const said = await logged(async () => {
        // A read that fails leaves each its own list of before.
        now += 11_000;
        const [ofA, ofB] = await Promise.all([
          openTenantTests(failing(a)),
          openTenantTests(failing(b)),
        ]);
        expect(ids(ofA)).toEqual([...own.a].sort());
        expect(ids(ofB)).toEqual([...own.b].sort());
        await expect(openTenantTests(failing(a), { fresh: true })).rejects.toThrow(a.sentinel);
        expect(ids(await openTenantTests(b.db))).toEqual([...own.b].sort());
      });
      expect(leaksOf(said, b, [b.ids.tenantId])).toEqual([]);
    } finally {
      undo();
    }
    // Without a list of its own a failed read is an error, not the list of the one before.
    const again = openSeamForTests({});
    try {
      await logged(async () => {
        await openTenantTests(b.db);
        const { words } = await refusal(openTenantTests(failing(a)));
        expect(leaksOf(words, b)).toEqual([]);
      });
      expect(ids(await openTenantTests(a.db))).toEqual([...own.a].sort());
    } finally {
      again();
    }
  });

  it('TAB1 attack 7: a list that was handed out cannot be changed for the next one who asks', async () => {
    const list = (await openTenantTests(w.a.db, { fresh: true })) as unknown as Json[];
    expect(() => list.push({ id: open.b })).toThrow(TypeError);
    expect(() => Object.assign(list[0] as Json, { id: open.b })).toThrow(TypeError);
    expect(ids(await openTenantTests(w.a.db))).not.toContain(open.b);
  });
});

describe('attack 8, the tables', () => {
  /** The SQLSTATE of one statement as `role`, with A's tenant set, or how many rows it answered. */
  const attempt = (
    role: 'client' | 'admin' | 'migrator',
    target: DbTarget,
    text: string,
    params: unknown[] = [],
  ): Promise<string | number> =>
    withConn(role, target, async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [w.a.ids.tenantId]);
        return (await c.query(text, params)).length;
      } catch (error) {
        return String((error as { code?: string }).code ?? error);
      } finally {
        await c.query('rollback');
      }
    });
  const tablesOf = async (schema: 'platform' | 'tenant') =>
    (
      await withConn('migrator', schema, (c) =>
        c.query<{ name: string; first: string }>(
          `select c.relname::text as name, a.attname::text as first
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
             join pg_attribute a on a.attrelid = c.oid and a.attnum = 1
            where n.nspname = $1 and c.relkind in ('r', 'p') and c.relname like 'experiment%'
            order by 1`,
          [schema],
        ),
      )
    ).map(({ name, first }) => ({ table: `${schema}.${name}`, first }));

  it('TAB1 attack 8: erp_client is refused every verb on every platform.experiment* table', async () => {
    const tables = await tablesOf('platform');
    expect(tables.map((t) => t.table)).toEqual(
      expect.arrayContaining(
        ['experiments', 'experiment_units', 'experiment_events', 'experiment_switches'].map(
          (name) => `platform.${name}`,
        ),
      ),
    );
    for (const { table, first } of tables) {
      for (const text of [
        `select ${first} from ${table}`,
        `select count(*) from ${table}`,
        `select 1 from ${table} for update`,
        `insert into ${table} default values`,
        `update ${table} set ${first} = ${first}`,
        `delete from ${table}`,
        `truncate ${table}`,
        `merge into ${table} t using (values (1)) v(i) on false when not matched then insert default values`,
        `copy ${table} to stdout`,
        `create trigger k1 before insert on ${table} for each row execute function pg_catalog.suppress_redundant_updates_trigger()`,
      ]) {
        expect(await attempt('client', 'platform', text), text).toBe(DENIED);
      }
    }
  });

  it('TAB1 attack 8: neither app role changes or deletes an event, not even one of its own', async () => {
    const { id } = await storedPlatformTest();
    for (const [target, roles] of [
      ['tenant', ['client', 'admin']],
      ['platform', ['admin']],
    ] as const) {
      const table = `${target}.experiment_events`;
      const key = target === 'tenant' ? 'tenant_id, ' : '';
      const values = target === 'tenant' ? `'${w.a.ids.tenantId}', ` : '';
      const insert = `insert into ${table} (${key}id, test_id, event, origin)
                      values (${values}$1::uuid, '${target === 'tenant' ? open.a : id}', 'stage', 'kind')`;
      for (const role of roles) {
        const event = newId();
        expect(await attempt(role, target, `${insert} returning 1`, [event])).toBe(1);
        for (const text of [
          `update ${table} set detail = '{}' returning 1`,
          `delete from ${table} returning 1`,
          `truncate ${table}`,
        ]) {
          expect(await attempt(role, target, text), `${role}: ${text}`).toBe(DENIED);
        }
        const upsert = `${insert} on conflict (${key}id) do update set event = 'started'`;
        expect(await attempt(role, target, upsert, [event]), role).toBe(DENIED);
      }
    }
  });

  it('TAB1 attack 8: after the start no role changes the id, the kind, the subject, the goals or the content', async () => {
    const { id } = await storedPlatformTest();
    const sets = [
      `id = gen_random_uuid()`,
      `kind = 'another.kind'`,
      `subject = 'another'`,
      `key = 'another'`,
      `goals = jsonb_set(goals, '{0,role}', '"guard"')`,
      `goals = goals || goals`,
      `versions = jsonb_set(versions, '{0,content}', '"forged"')`,
      `versions = jsonb_set(versions, '{1,content}', 'null')`,
      `versions = jsonb_set(versions, '{0,ref}', '"forged"')`,
      `versions = jsonb_set(versions, '{0,more}', '1')`,
      `versions = versions || (versions -> 1)`,
      `versions = jsonb_build_array(versions -> 1, versions -> 0)`,
      `started_at = started_at + interval '1 second'`,
      `state = 'draft', started_at = null, intake_until = null`,
    ];
    for (const [target, test, roles] of [
      ['tenant', open.a, ['client', 'admin', 'migrator']],
      ['platform', id, ['admin', 'migrator']],
    ] as const) {
      const at = `where id = '${test}' returning 1`;
      for (const role of roles) {
        // The row is there for this role, and what may change does.
        const free = `update ${target}.experiments set name = 'free' ${at}`;
        expect(await attempt(role, target, free), `${role} ${target}`).toBe(1);
        for (const set of sets) {
          const text = `update ${target}.experiments set ${set} ${at}`;
          expect(await attempt(role, target, text), `${role}: ${text}`).toBe(KEPT);
        }
        if (role === 'migrator') continue;
        // Nor is it deleted and written anew under its id.
        for (const text of [
          `delete from ${target}.experiments ${at}`,
          `truncate ${target}.experiments`,
          `alter table ${target}.experiments disable trigger all`,
          `set local session_replication_role = replica`,
        ]) {
          expect(await attempt(role, target, text), `${role}: ${text}`).toBe(DENIED);
        }
      }
    }
  });

  it('TAB1 attack 8: with A’s tenant set neither app role reads, changes or adds a row of B in the four tables', async () => {
    const b = w.b.ids.tenantId;
    const tables = await tablesOf('tenant');
    expect(tables).toHaveLength(4);
    // What a test put into use (track TAB3): nothing applies yet, so each tenant gets a row here.
    for (const [t, test] of [
      [w.a, open.a],
      [w.b, open.b],
    ] as const) {
      await asTenantOwner(
        where(t),
        `insert into tenant.experiment_applies
           (tenant_id, id, test_id, kind, subject, version, before, after, by, reason)
         values ($1::uuid, $2::uuid, $3::uuid, $4, 'subject', 'b', '{}', '{}', 'kind', 'won')`,
        [t.ids.tenantId, newId(), test, KIND],
      );
    }
    for (const role of ['client', 'admin'] as const) {
      for (const { table } of tables) {
        const read = `select 1 from ${table} where tenant_id = $1::uuid`;
        expect(await attempt(role, 'tenant', read, [b]), `${role} ${table}`).toBe(0);
        const copy = `insert into ${table} select r.* from ${table} x
           cross join lateral jsonb_populate_record(null::${table}, to_jsonb(x)
             || jsonb_build_object('tenant_id', $1::text)) r limit 1`;
        expect(await attempt(role, 'tenant', copy, [b]), `${role} ${table}`).toBe(DENIED);
      }
      for (const text of [
        `update tenant.experiments set name = 'forged' where id = $1::uuid returning 1`,
        `update tenant.experiment_units set version = 'b' where test_id = $1::uuid returning 1`,
        `delete from tenant.experiment_units where test_id = $1::uuid returning 1`,
        `update tenant.experiment_applies set version = 'c' where test_id = $1::uuid returning 1`,
      ]) {
        expect(await attempt(role, 'tenant', text, [open.b]), `${role}: ${text}`).toBe(0);
      }
      const move = `update tenant.experiments set tenant_id = $1::uuid where id = $2::uuid`;
      expect(await attempt(role, 'tenant', move, [b, open.a]), role).toBe(DENIED);
    }
  });
});

describe('attack 10, the callers of the functions', () => {
  const FUNCTIONS = [
    'experiment_index_put',
    'experiment_off',
    'experiment_policy',
    'experiment_touch',
    'experiment_touch_counts',
    'experiment_unit_note',
    'experiments_open',
  ];

  it('TAB1 attack 10: temporary tables, types and functions of the caller’s own are not used by a definer function', async () => {
    const { id } = await storedPlatformTest();
    const user = newId();
    await platformApi('client').experiment_unit_note(id, `user:${user}`, null, 'a', 1, 5000, user);
    const units = await platformUnits(id);
    const [decoy, tenant] = [newId(), newId()];
    const kind = `k1.temp_${RUN}`;
    await withTempObjects('client', 'platform', async (c) => {
      for (const text of [
        `create temporary table experiments (id uuid, kind text, subject text, state text,
           delivery text, watched_by text, versions jsonb, stages jsonb, goals jsonb, winner text,
           intake_until timestamptz, watched_until timestamptz, limits_rev int, waived text[], rev int)`,
        `insert into pg_temp.experiments (id, kind, state) values ('${decoy}', '${kind}', 'running')`,
        `create temporary table experiment_units (test_id uuid, unit text, version text, stage int,
           share int, counted boolean, user_id uuid, seen_at timestamptz)`,
        `insert into pg_temp.experiment_units
           values ('${id}', 'user:${user}', 'b', 9, 1, false, null, now())`,
        `create temporary table tenants (id uuid)`,
        `insert into pg_temp.tenants values ('${tenant}')`,
        `create temporary table experiment_index (tenant_id uuid, test_id uuid, kind text,
           state text, outcome text, rev int, updated_at timestamptz)`,
        `create temporary table experiment_switches (scope text, off boolean)`,
        `insert into pg_temp.experiment_switches values ('all', true), ('kind:${kind}', true)`,
        `create type pg_temp.uuid as enum ('forged')`,
        `create type pg_temp.interval as enum ('forged')`,
        `create function pg_temp.now() returns timestamptz language plpgsql
           as $$ begin raise exception 'the caller''s now()'; end $$`,
        `create function pg_temp.char_length(text) returns int language plpgsql
           as $$ begin raise exception 'the caller''s char_length()'; end $$`,
        `create function pg_temp.to_jsonb(anyelement) returns jsonb language plpgsql
           as $$ begin raise exception 'the caller''s to_jsonb()'; end $$`,
        `set local search_path = pg_temp, platform_api, pg_catalog`,
      ]) {
        await c.query(text);
      }
      const answerOf = async (text: string, params: unknown[] = []) => {
        const out = await c.attempt(text, params);
        return out.ok ? out.rows : out.message;
      };
      const tests = (await answerOf(
        'select id::text as id from platform_api.experiments_open()',
      )) as {
        id: string;
      }[];
      expect(tests.map((t) => t.id)).toContain(id);
      expect(tests.map((t) => t.id)).not.toContain(decoy);

      const noteText = `select version, stage, added from platform_api.experiment_unit_note(
        $1::pg_catalog.uuid, $2, null, 'a', 1, 5000, null)`;
      expect(await answerOf(noteText, [id, `user:${user}`])).toEqual([
        { version: 'a', stage: 1, added: false },
      ]);
      expect(await answerOf(noteText, [decoy, 'visitor:1'])).toEqual([]);
      expect(await answerOf(noteText, [id, 'visitor:new'])).toEqual([
        { version: 'a', stage: 1, added: true },
      ]);

      const putText = `select platform_api.experiment_index_put($1::pg_catalog.uuid,
        $2::pg_catalog.uuid, $3, 'running', null, 1) as put`;
      expect(await answerOf(putText, [tenant, decoy, kind])).toBe('TENANT_NOT_FOUND');
      expect(await answerOf(putText, [w.a.ids.tenantId, open.b, kind])).toBe('TEST_TAKEN');

      const offText = 'select platform_api.experiment_off($1, null) as off';
      expect(await answerOf(offText, [kind])).toEqual([{ off: false }]);
      // Not one row was written to the caller's tables.
      expect(
        await answerOf(`select (select count(*)::int from pg_temp.experiment_units) as units,
                               (select count(*)::int from pg_temp.experiment_index) as rows`),
      ).toEqual([{ units: 1, rows: 0 }]);
    });
    expect(await platformUnits(id)).toEqual(units);
  }, 60_000);

  it('TAB1 attack 10: no role but the two and the owner may call them, and nobody through PUBLIC', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ name: string; callers: string[]; everybody: boolean }>(
        `select p.proname::text as name,
                array(select r.rolname::text from pg_roles r
                       where not r.rolsuper and r.rolname not like 'pg\\_%'
                         and has_function_privilege(r.oid, p.oid, 'execute')
                       order by 1) as callers,
                exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                         where x.grantee = 0) as everybody
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'platform_api' and p.proname like 'experiment%' order by 1`,
      ),
    );
    expect(rows).toEqual(
      FUNCTIONS.map((name) => ({
        name,
        callers: ['erp_admin', 'erp_client', 'erp_migrator'],
        everybody: false,
      })),
    );
    // And tried: the dispatcher, on the database that holds the platform's schemas in this run.
    for (const text of [
      'select * from platform_api.experiments_open()',
      `select platform_api.experiment_off('x', null)`,
      `select platform_api.experiment_index_put('${w.b.ids.tenantId}', '${open.b}', 'x', 'ended', null, ${TOP})`,
      `select * from platform_api.experiment_unit_note('${newId()}', 'x', null, 'a', 1, 1, null)`,
      `select * from platform_api.experiment_policy('x')`,
      `select platform_api.experiment_touch('x', '${open.b}', 'a', 'x', false, '${w.b.ids.tenantId}')`,
      `select * from platform_api.experiment_touch_counts('${w.b.ids.tenantId}', '${open.b}', '2026-01-01')`,
    ]) {
      const { code } = await refusal(withConn('dispatch', 'tenant', (c) => c.query(text)));
      // 3F000: with the databases apart there is no such schema.
      expect([DENIED, '3F000'], text).toContain(code);
    }
  });
});
