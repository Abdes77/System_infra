// One-off upgrades through the rollout tick, and the staff tasks of `upgrades.plan` and `rollouts.rollback`
// (T12HS10), as the staff API answers them. Two scratch databases of the file's own (`../staff-tasks/tasks.ts`):
// `b`, where the tenants are, in state B, so that only the reach opens them. The pass is the one each request
// starts; a case that looks at a moment in between holds it back (`withoutPasses`) and runs it itself. A process
// that dies is one whose upgrade never comes back: its lease ends, and the next pass goes on.
import { type AddressInfo, createServer, type Socket } from 'node:net';
import type { DraftOp } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, withTickReach } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { on } from '../../../db/test/ops-role/support.ts';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import {
  applyUpgrade,
  BEING_MOVED,
  UNFORESEEN,
  type UpgradeOutcome,
} from '../../src/config/upgrade.ts';
import {
  leaseRollout,
  type OneOffOptions,
  ROLLOUT_PAUSED_RULE,
  runOneOffs,
  runRolloutTick,
} from '../../src/fleet/rollouts/index.ts';
import { applyOneOff } from '../../src/fleet/rollouts/one-off.ts';
import { procedures } from '../../src/procedures/index.ts';
import { upgradesBy } from '../../src/staff-tasks/asked.ts';
import { passesEnded, passHere, startPassesBy } from '../../src/staff-tasks/start.ts';
import { type Answer, gate, lines, makeTasks, type Tasks, WORLD_MS } from '../staff-tasks/tasks.ts';

const CASE_MS = 60_000;
type Apply = typeof applyUpgrade;
type Row = Record<string, unknown>;
interface Result extends Row {
  tenantId: string;
  ok: boolean;
  code?: string;
}

let t: Tasks;
/** Who asks; another person for each case. */
let staff = '';
let templateId = '';
let ask: (
  procedure: string,
  input: object,
  task?: string,
  staffId?: string,
) => Promise<Answer & { data: Row }>;

const maker = { userId: null, staffId: newId(), requestId: 'one-off-test' };
const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;

beforeAll(async () => {
  t = await makeTasks('B');
  templateId = await withConn('admin', 'platform', async (conn) => {
    const { id } = await createTemplate(conn, maker, { key: 'one_off', name: 'One-off' });
    const typeId = newId();
    const names = { name: { en: 'Thing' }, pluralName: { en: 'Things' } };
    for (const op of [
      add(typeId, 'record_type', 'thing', { ...names, storage: 'json' }),
      add(newId(), 'field', 'code', { typeId, name: { en: 'Code' }, type: 'text', order: 10 }),
    ]) {
      await saveTemplateDraft(conn, maker, id, [op]);
      await publishTemplateVersion(conn, maker, id);
    }
    return id;
  });
  const call = t.app({ router: procedures });
  ask = (procedure, input, task, staffId = staff) =>
    call(staffId, procedure, input as never, task === undefined ? {} : { 'x-staff-task': task });
}, WORLD_MS);

beforeEach(async () => {
  lines();
  await t.clear();
  await t.sql('delete from platform.rollout_targets');
  await t.sql('delete from platform.rollouts');
  await t.sql('delete from platform.alerts');
  staff = await t.staff();
  t.be(true);
});
afterEach(async () => {
  startPassesBy(passHere);
  upgradesBy(runOneOffs);
  await passesEnded();
});
afterAll(() => t?.drop(), WORLD_MS);

const input = (tenantIds: string[], more: object = {}) => ({
  tenantIds,
  target: { templateId, version: 2 },
  ...more,
});
const conflict = (reason: string) => ({
  status: 409,
  data: { code: 'CONFLICT', data: { reason } },
});

/** `n` tenants of `b`, or of `main`, on the first version of the template, by id. */
async function tenants(n: number, database: 'main' | 'b' = 'b'): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i += 1) ids.push(await t.tenant(database));
  t.world.prepare();
  for (const id of ids) {
    await commitVersion(getTenantDb(id), maker, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId, version: 1 }],
      doc: { schemaVersion: 1, objects: [] },
    });
  }
  t.be(true);
  return ids.sort();
}
/** The configuration versions of a tenant, the newest first. */
const versions = async (tenantId: string) =>
  (
    await t.world.owner(
      'b',
      'select source from tenant.config_versions where tenant_id = $1::uuid order by version desc',
      [tenantId],
      tenantId,
    )
  ).map(({ source }) => source);
const UPGRADED = ['upgrade', 'provision'];
const AS_IT_WAS = ['provision'];
/** The rows that staff came, in the tenant's own log. */
const touches = async (tenantId: string) =>
  (await t.log(tenantId)).filter(({ action }) => String(action).startsWith('staff_access.'));
const targets = (rolloutId: string) =>
  t.sql(
    `select tenant_id::text as id, state, error_code as code, error_message as message, config_version as version,
            summary, outcome from platform.rollout_targets where rollout_id = $1::uuid order by tenant_id`,
    [rolloutId],
  );
const statesOf = async (rolloutId: string) =>
  (await targets(rolloutId)).map(({ state, code }) => (code === null ? state : `${state} ${code}`));
const rollout = async (rolloutId: string) =>
  (await t.sql('select * from platform.rollouts where id = $1::uuid', [rolloutId]))[0] as Row;
const alerts = () => t.sql('select key, code from platform.alerts');
/** Moves the end of a rollout, or the time its targets were planned, into the past. */
const age = async (rolloutId: string, column: 'finished_at' | 'planned_at', minutes: number) => {
  const [of, id] = column === 'planned_at' ? ['rollout_targets', 'rollout_id'] : ['rollouts', 'id'];
  await t.sql(
    `update platform.${of} set ${column} = ${column} - make_interval(mins => $2) where ${id} = $1::uuid`,
    [rolloutId, minutes],
  );
};
/** The process that holds the rollout is never heard of again: its lease ends. */
const abandoned = (rolloutId: string) =>
  t.sql(
    `update platform.rollouts set lease_until = now() - interval '1 second' where id = $1::uuid`,
    [rolloutId],
  );

/** No request starts a pass until the end of the case. */
const withoutPasses = () => startPassesBy(() => {});
const pass = (options: Partial<OneOffOptions> = {}) => runOneOffs({ budgetMs: 20_000, ...options });
/** Every pass upgrades with `apply` in place of `applyUpgrade`. */
const applying = (apply: Apply) =>
  upgradesBy((options) => runOneOffs({ ...options, deps: { ...options.deps, apply } }));

/** Asks for the upgrade without waiting for it; the id of its rollout. */
async function asked(what: object): Promise<{ id: string; answer: Promise<Answer> }> {
  const known = (await t.sql('select id::text as id from platform.rollouts')).map(({ id }) => id);
  const answer = ask('upgrades.apply', what);
  answer.catch(() => {});
  const id = await vi.waitFor(async () => {
    const rows = await t.sql('select id::text as id from platform.rollouts where one_off');
    const made = rows.find((row) => !known.includes(row.id));
    expect(made).toBeDefined();
    return String(made?.id);
  });
  return { id, answer };
}
const resultsOf = (answer: Answer): Result[] => answer.data.results as Result[];
async function applied(what: object): Promise<{ id: string; results: Result[] }> {
  const answer = await ask('upgrades.apply', what);
  expect(answer.status, JSON.stringify(answer.data)).toBe(200);
  return { id: String(answer.data.rolloutId), results: resultsOf(answer) };
}

/** A rollout in waves of these tenants, planned and started by `staffId`. */
async function waves(tenantIds: string[], staffId = staff): Promise<string> {
  const made = await ask(
    'rollouts.create',
    { templateId, version: 2, selector: { tenantIds }, observeMinutes: 0 },
    undefined,
    staffId,
  );
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const id = String(made.data.id);
  await tick(id);
  expect((await ask('rollouts.start', { rolloutId: id }, undefined, staffId)).status).toBe(200);
  return id;
}
const tick = (id: string, apply?: Apply) =>
  runRolloutTick({
    budgetMs: 20_000,
    rolloutIds: [id],
    cursorPrefix: `oneoff_${id}`,
    deps: { alert: { env: {} }, queueOf: null, ...(apply ? { apply } : {}) },
  });

describe('upgrades.apply', () => {
  it(
    'upgrades each tenant once, after one row in its log, and reports its version; the rollout is in no list',
    async () => {
      const [a = '', b = ''] = await tenants(2);
      const gone = newId();
      const { id, results } = await applied(input([b, gone, a, 'no-uuid', b.toUpperCase()]));
      // In the order given; a tenant named twice is one.
      expect(results.map(({ tenantId, ok, code }) => [tenantId, ok, code])).toEqual([
        [b, true, undefined],
        [gone, false, 'TENANT_NOT_FOUND'],
        [a, true, undefined],
        ['no-uuid', false, 'ERROR'],
      ]);
      expect(results[0]).toEqual({
        ...{ tenantId: b, ok: true, version: 2 },
        ...{ from: { templateId, version: 1 }, to: { templateId, version: 2 } },
        items: [expect.objectContaining({ key: 'code', change: 'added' })],
      });
      expect(await statesOf(id)).toEqual(['applied', 'applied']);
      for (const tenantId of [a, b]) {
        expect(await versions(tenantId)).toEqual(UPGRADED);
        const log = (await t.log(tenantId)).filter(({ staff: who }) => who === staff);
        expect(log.map(({ action }) => action)).toEqual(['staff_access.upgrade', 'config.upgrade']);
        expect(log[0]?.detail).toEqual({ procedure: 'upgrades.apply', staffName: 'owner' });
        const [reported] = await t.sql(
          'select published_version as version from platform.tenant_config_state where tenant_id = $1::uuid',
          [tenantId],
        );
        expect(reported).toEqual({ version: 2 });
      }
      const [row] = (
        await t.audits(`tenants:${[b, gone, a, 'no-uuid', b.toUpperCase()].join(',')}`)
      ).filter(({ action }) => action === 'upgrades.apply');
      expect(row).toMatchObject({ staff, detail: { rolloutId: id } });

      const got = await ask('rollouts.get', { rolloutId: id });
      expect(got.data).toMatchObject({
        ...{ id, oneOff: true, state: 'done', observeMinutes: 0, createdBy: staff },
        counts: { applied: 2, failed: 0 },
        waves: [{ wave: 1, size: 2, applied: 2, doneAt: expect.any(String) }],
      });
      const listed = await ask('rollouts.targets', { rolloutId: id });
      for (const shown of [got.data, listed.data]) {
        expect(JSON.stringify(shown)).not.toMatch(/outcome|choices|"asked"/);
      }
      expect((await ask('rollouts.list', {})).data).toMatchObject({ items: [], nextCursor: null });
      // It ends by itself.
      withoutPasses();
      const { id: open } = await asked(input([a]));
      const named = { rolloutId: open };
      expect(await ask('rollouts.pause', named)).toMatchObject(conflict('not_running'));
      expect(await ask('rollouts.cancel', named)).toMatchObject(conflict('not_open'));
      expect(await ask('rollouts.rollback', named)).toMatchObject(conflict('rollout_running'));
    },
    CASE_MS,
  );

  it('a call whose tenants nobody knows makes no rollout', async () => {
    const answer = await ask('upgrades.apply', input([newId(), 'x']));
    expect(answer.status).toBe(200);
    expect(answer.data.rolloutId).toBeUndefined();
    expect(resultsOf(answer).map(({ code }) => code)).toEqual(['TENANT_NOT_FOUND', 'ERROR']);
    expect(await t.sql('select 1 from platform.rollouts')).toEqual([]);
  });

  it(
    'beside an open rollout in waves of the template, which stays the only one of its kind, also in the pages of the list',
    async () => {
      const [waved = '', one = '', two = ''] = await tenants(3);
      const first = await waves([waved]);
      // A pass takes the one-offs, and nothing of a rollout in waves.
      const a = await applied(input([one]));
      const b = await applied(input([two]));
      expect([a.results[0]?.ok, b.results[0]?.ok]).toEqual([true, true]);
      expect(await statesOf(first)).toEqual(['planned']);
      expect(await versions(waved)).toEqual(AS_IT_WAS);
      const more = { templateId, version: 2, selector: { tenantIds: [waved] } };
      expect(await ask('rollouts.create', more)).toMatchObject(conflict('rollout_open'));

      expect((await ask('rollouts.pause', { rolloutId: first })).status).toBe(200);
      expect((await ask('rollouts.cancel', { rolloutId: first })).status).toBe(200);
      const second = await ask('rollouts.create', more);
      expect(second.status).toBe(200);
      // One by one: the two one-offs between them take no page.
      const seen: unknown[] = [];
      let cursor: unknown;
      do {
        const page = await ask('rollouts.list', { limit: 1, ...(cursor ? { cursor } : {}) });
        seen.push(...(page.data.items as Row[]).map(({ id }) => id));
        cursor = page.data.nextCursor;
      } while (cursor);
      expect(seen).toEqual([second.data.id, first]);
      expect((await ask('rollouts.get', { rolloutId: first })).data).not.toHaveProperty('oneOff');
    },
    CASE_MS,
  );

  it(
    'two failures stop nobody, pause nothing and raise no alert; the words of an unforeseen one stand nowhere',
    async () => {
      const ids = await tenants(4);
      const [bad = '', odd = ''] = ids;
      const WORD = 'somebodys-own-words';
      applying(async (tenantIds, ...rest) => {
        const [tenantId] = tenantIds;
        const failure = { tenantId: tenantId as string, ok: false as const };
        const issues = [{ path: 'objects.x', code: 'missing_ref' }] as never;
        if (tenantId === bad)
          return [{ ...failure, code: 'VALIDATION', message: 'issues', issues }];
        if (tenantId === odd) return [{ ...failure, code: 'ERROR', message: WORD }];
        return applyUpgrade(tenantIds, ...rest);
      });
      const { id, results } = await applied(input(ids));
      expect(results.slice(0, 2)).toEqual([
        {
          ...{ tenantId: bad, ok: false, code: 'VALIDATION', message: 'issues' },
          issues: [{ path: 'objects.x', code: 'missing_ref' }],
        },
        { tenantId: odd, ok: false, code: 'ERROR', message: UNFORESEEN },
      ]);
      expect(results.slice(2).map(({ ok }) => ok)).toEqual([true, true]);
      expect(await statesOf(id)).toEqual([
        'failed VALIDATION',
        'failed ERROR',
        'applied',
        'applied',
      ]);
      expect(await rollout(id)).toMatchObject({ state: 'done', pause_reason: null });
      expect(await ROLLOUT_PAUSED_RULE.evaluate({ now: new Date() })).toEqual([]);
      expect(await alerts()).toEqual([]);
      expect(JSON.stringify(await targets(id))).not.toContain(WORD);
    },
    CASE_MS,
  );

  it(
    'a tenant that had the version before it was asked for is refused, as before',
    async () => {
      const [a = ''] = await tenants(1);
      expect((await applied(input([a]))).results[0]?.ok).toBe(true);
      const again = await applied(input([a]));
      expect(again.results[0]).toMatchObject({ ok: false, code: 'CONFIG_FORMAT' });
      expect(await versions(a)).toEqual(UPGRADED);
      expect(await statesOf(again.id)).toEqual(['failed CONFIG_FORMAT']);
    },
    CASE_MS,
  );

  it(
    'a workspace that is being moved or deleted is refused for itself, unopened; the other goes on',
    async () => {
      const [moved = '', deleted = '', c = ''] = await tenants(3);
      const setHosting = (to: string) =>
        t.world.owner('b', 'select hosting.set_state($1::uuid, $2, null)', [moved, to]);
      await setHosting('read_only');
      await t.sql(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, lease_until)
         values ($1::uuid, $2::uuid, 'delete', 'running', now() + interval '1 day')`,
        [newId(), deleted],
      );
      const expected = [['ERROR', BEING_MOVED], ['CONFLICT', expect.any(String)], true];
      // The plan first: once `c` is upgraded there is none any more.
      for (const procedure of ['upgrades.plan', 'upgrades.apply']) {
        const said = resultsOf(await ask(procedure, input([moved, deleted, c])));
        expect(
          said.map(({ ok, code, message }) => (ok ? true : [code, message])),
          procedure,
        ).toEqual(expected);
      }
      expect(resultsOf(await ask('upgrades.plan', input([c])))).toMatchObject([
        { ok: false, code: 'CONFIG_FORMAT', issues: [{ path: 'target', code: 'not_newer' }] },
      ]);
      await setHosting('active');
      for (const tenantId of [moved, deleted]) {
        expect(await touches(tenantId)).toEqual([]);
        expect(await versions(tenantId)).toEqual(AS_IT_WAS);
      }
      expect(await versions(c)).toEqual(UPGRADED);
      await t.sql('delete from platform.tenant_operations');
    },
    CASE_MS,
  );

  it(
    'the choices of each tenant reach its upgrade alone; a key that is no tenant of the call refuses it',
    async () => {
      const [a = '', b = ''] = await tenants(2);
      const seen = new Map<string, unknown>();
      applying((tenantIds, to, actor, choices, ...rest) => {
        seen.set(tenantIds[0] as string, choices);
        return applyUpgrade(tenantIds, to, actor, choices, ...rest);
      });
      const object = newId();
      const mine = { [object]: { '/title': 'template' } };
      const { id, results } = await applied(input([a, b], { choices: { [a]: mine } }));
      expect(seen).toEqual(
        new Map<string, unknown>([
          [a, { [a]: mine }],
          [b, undefined],
        ]),
      );
      // It names nothing merged, so that tenant alone is refused, by `planUpgrade`.
      expect(results.map(({ ok, code }) => [ok, code])).toEqual([
        [false, 'CONFIG_FORMAT'],
        [true, undefined],
      ]);
      expect((await rollout(id)).choices).toEqual({ [a]: mine });
      const other = input([b], { choices: { [a]: mine } });
      expect(await ask('upgrades.apply', other)).toMatchObject({
        status: 422,
        data: { data: { issues: [{ path: 'choices', code: 'invalid_shape' }] } },
      });
    },
    CASE_MS,
  );

  it(
    'not done in 8 seconds: task_pending with the rollout; only the same person’s same call goes on with it',
    async () => {
      const [a = '', b = ''] = await tenants(2);
      withoutPasses();
      const { id, answer } = await asked(input([a]));
      expect(await answer).toMatchObject({
        status: 409,
        data: { data: { reason: 'task_pending', fields: [id] } },
      });
      startPassesBy(passHere);
      const other = await t.staff();
      t.be(true);
      for (const [what, task, who] of [
        [input([b]), id, staff],
        [input([a], { choices: {} }), id, staff],
        [input([a]), id, other],
        [input([a]), newId(), staff],
        [input([a]), 'x', staff],
      ] as const) {
        expect(await ask('upgrades.apply', what, task, who)).toMatchObject({ status: 404 });
      }
      expect(await versions(a)).toEqual(AS_IT_WAS);
      const done = await ask('upgrades.apply', input([a]), id);
      expect(done.data).toMatchObject({ rolloutId: id, results: [{ tenantId: a, ok: true }] });
      // And once more, as after a lost answer.
      expect((await ask('upgrades.apply', input([a]), id)).data).toEqual(done.data);
      expect(await versions(a)).toEqual(UPGRADED);
      expect(await t.sql('select 1 from platform.rollouts')).toHaveLength(1);
      const rows = (await t.audits(`tenants:${a}`)).map(({ detail }) => (detail as Row).rolloutId);
      expect(rows).toEqual([id, id, id]);
    },
    CASE_MS,
  );

  it('no host reaches the database of one of them: background_off, and nothing is made', async () => {
    const [a = ''] = await tenants(1);
    const main = await t.tenant('main');
    t.be(false);
    expect(await ask('upgrades.apply', input([main, a]))).toMatchObject(conflict('background_off'));
    expect(await ask('upgrades.plan', input([main, a]))).toMatchObject(conflict('background_off'));
    expect(await t.sql('select 1 from platform.rollouts')).toEqual([]);
    expect(await t.taskIds()).toEqual([]);
    // An id of no tenant is that entry's failure, never this.
    expect((await ask('upgrades.apply', input([newId()]))).status).toBe(200);
  });
});

describe('the same tenant in a wave and in a one-off at once', () => {
  /** Until `n` sessions wait for a lock in `b`. */
  const waiting = async (n: number) =>
    vi.waitFor(
      async () =>
        expect(
          await t.world.owner(
            'b',
            // A wait for a row names no database: that of the other locks of its session does.
            `select distinct w.pid from pg_locks w join pg_locks g on g.pid = w.pid
              where not w.granted and w.locktype <> 'virtualxid' and g.database =
                    (select oid from pg_database where datname = current_database())`,
          ),
        ).toHaveLength(n),
      { timeout: 10_000, interval: 20 },
    );

  it.each(['wave', 'one-off'] as const)(
    'the %s is first: the other is refused stale_base, finds the upgrade written, and both count it',
    async (first) => {
      const [tenantId = ''] = await tenants(1);
      const waved = await waves([tenantId]);
      withoutPasses();
      const { id } = await asked(input([tenantId]));
      const outcomes: Record<string, UpgradeOutcome | undefined> = {};
      const noting =
        (who: string): Apply =>
        async (...args) => {
          const made = await applyUpgrade(...args);
          outcomes[who] = made[0];
          return made;
        };
      const runs = {
        wave: () => tick(waved, noting('wave')),
        'one-off': () => pass({ deps: { apply: noting('one-off') } }),
      };
      const second = first === 'wave' ? 'one-off' : 'wave';
      // Both have read and planned the same version when the first of them may write.
      const held = gate();
      const locked = gate();
      const holder = holding(tenantId, locked.open, held.passed);
      await locked.passed;
      const one = runs[first]();
      await waiting(1);
      const two = runs[second]();
      await waiting(2);
      held.open();
      await Promise.all([holder, one, two]);

      expect(outcomes[first]).toMatchObject({ ok: true, version: 2 });
      expect(outcomes[second]).toMatchObject({
        ...{ ok: false, code: 'CONFLICT' },
        message: expect.stringContaining('stale_base'),
      });
      expect(await versions(tenantId)).toEqual(UPGRADED);
      for (const both of [waved, id]) {
        expect(await targets(both)).toMatchObject([{ state: 'applied', code: null, version: 2 }]);
      }
      const [mine] = (await targets(id)) as { outcome: { items: unknown[] } }[];
      expect(mine?.outcome.items).toHaveLength(first === 'wave' ? 0 : 1);
      expect((await targets(waved))[0]?.outcome).toBeNull();
    },
    CASE_MS,
  );

  it(
    'the wave began to write before the one-off was asked for: the loser still counts it, whatever the times say',
    async () => {
      const [tenantId = ''] = await tenants(1);
      const waved = await waves([tenantId]);
      withoutPasses();
      const held = gate();
      const locked = gate();
      const holder = holding(tenantId, locked.open, held.passed);
      await locked.passed;
      const wave = tick(waved);
      await waiting(1);
      const { id, answer } = await asked(input([tenantId]));
      let lost: UpgradeOutcome | undefined;
      const oneOff = pass({
        deps: {
          apply: async (...args) => {
            const made = await applyUpgrade(...args);
            [lost] = made;
            return made;
          },
        },
      });
      await waiting(2);
      held.open();
      await Promise.all([holder, wave, oneOff]);

      expect(lost).toMatchObject({ ok: false, code: 'CONFLICT' });
      // The version is older than the request by its own time, which is that of the wave's transaction.
      const [{ before } = { before: null }] = await t.world.owner(
        'b',
        `select created_at < $2::timestamptz as before from tenant.config_versions
          where tenant_id = $1::uuid and version = 2`,
        [tenantId, new Date((await rollout(id)).planned_at as string).toISOString()],
        tenantId,
      );
      expect(before).toBe(true);
      expect(resultsOf(await answer)).toMatchObject([
        { ok: true, version: 2, from: { version: 1 }, to: { version: 2 }, items: [] },
      ]);
      expect(await versions(tenantId)).toEqual(UPGRADED);
      for (const both of [waved, id]) expect(await statesOf(both)).toEqual(['applied']);
    },
    CASE_MS,
  );
});

/** Holds the state row of the tenant's configuration, which every write of it locks first, until `until`. */
const holding = (tenantId: string, locked: () => void, until: Promise<void>): Promise<void> =>
  on(t.world.address('MIGRATOR', 'b'), async (sql) => {
    await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
      const rows =
        await tx`select 1 from tenant.config_state where tenant_id = ${tenantId} for update`;
      expect(rows).toHaveLength(1);
      locked();
      await until;
    });
  });

describe('a process that dies', () => {
  /** An upgrade that never comes back for `stuck`, before or after it is written. */
  const dying =
    (stuck: string, when: 'before' | 'after', died: () => void): Apply =>
    async (tenantIds, ...rest) => {
      if (tenantIds[0] !== stuck) return applyUpgrade(tenantIds, ...rest);
      if (when === 'after') await applyUpgrade(tenantIds, ...rest);
      died();
      return new Promise<never>(() => {});
    };

  it.each(['before', 'after'] as const)(
    '%s the upgrade of a target is written: the next pass ends the rest, each tenant once, with one row in its log',
    async (when) => {
      const ids = await tenants(6);
      const [stuck = ''] = ids;
      withoutPasses();
      const { id, answer } = await asked(input(ids));
      const died = gate();
      void pass({ deps: { apply: dying(stuck, when, died.open) } });
      await died.passed;
      // While its lease runs nobody else begins.
      const between = await pass();
      expect(between.rollouts).toEqual({});
      expect((await targets(id))[0]).toMatchObject({ id: stuck, state: 'applying' });
      await vi.waitFor(
        async () =>
          expect((await statesOf(id)).filter((state) => state === 'applied')).toHaveLength(5),
        { timeout: 7_000 },
      );
      await abandoned(id);
      expect((await pass()).rollouts[id]).toMatchObject({ state: 'done', applied: 1, failed: 0 });
      const results = resultsOf(await answer);
      expect(results.map(({ ok }) => ok)).toEqual(ids.map(() => true));
      expect(results[0]).toMatchObject({ version: 2, from: { version: 1 }, to: { version: 2 } });
      expect(results[0]?.items).toHaveLength(when === 'after' ? 0 : 1);
      for (const tenantId of ids) {
        expect(await versions(tenantId)).toEqual(UPGRADED);
        expect(await touches(tenantId)).toHaveLength(1);
      }
    },
    CASE_MS,
  );

  it(
    'between two targets: those not begun stay planned and unopened until its lease ends, and the next pass does them',
    async () => {
      const ids = await tenants(6);
      withoutPasses();
      const { id } = await asked(input(ids));
      // With less than 5 s left no target is begun: the four that were begun together end, and two are left.
      let spent = 0;
      await pass({
        clock: () => spent,
        deps: {
          apply: async (...args) => {
            const made = await applyUpgrade(...args);
            spent = 16_000;
            return made;
          },
        },
      });
      expect((await statesOf(id)).slice(4)).toEqual(['planned', 'planned']);
      for (const tenantId of ids.slice(4)) expect(await touches(tenantId)).toEqual([]);
      expect(await rollout(id)).toMatchObject({ state: 'running', lease_until: null });
      // As a process leaves it that had no time to let go.
      await t.sql(
        `update platform.rollouts set lease_until = now() + interval '1 minute',
                cursor = cursor || '{"holder": "gone"}' where id = $1::uuid`,
        [id],
      );
      expect((await pass()).rollouts).toEqual({});
      await abandoned(id);
      expect((await pass()).rollouts[id]).toMatchObject({ state: 'done', applied: 2 });
      expect(await statesOf(id)).toEqual(ids.map(() => 'applied'));
      for (const tenantId of ids) expect(await versions(tenantId)).toEqual(UPGRADED);
    },
    CASE_MS,
  );
});

describe('a target that was begun and left', () => {
  /** A one-off of these tenants whose process died when it had begun `left`, and wrote nothing there. */
  async function begun(ids: string[], left: string[], more: object = {}) {
    withoutPasses();
    const { id, answer } = await asked(input(ids, more));
    await t.sql(
      `update platform.rollout_targets set state = 'applying'
        where rollout_id = $1::uuid and tenant_id = any($2::uuid[])`,
      [id, left],
    );
    return { id, answer };
  }
  const ended = async (id: string) => expect((await rollout(id)).state).toBe('done');
  /** The database `b` takes a connection and never says a word, until the answer is called. */
  async function silent(): Promise<() => Promise<void>> {
    const sockets = new Set<Socket>();
    const server = createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => {});
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    const url = new URL(t.world.address('OPS', 'b'));
    url.hostname = '127.0.0.1';
    url.port = String(port);
    url.searchParams.delete('host');
    t.be(true);
    t.world.lead('OPS', 'b', url.toString());
    return async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise((done) => server.close(done));
      t.be(true);
    };
  }

  it(
    'its database gone silent: a younger one-off of another database is done all the same; after 30 minutes it is interrupted',
    async () => {
      const [stuck = ''] = await tenants(1);
      const [beside = '', younger = ''] = await tenants(2, 'main');
      const mine = { [newId()]: { '/title': 'template' } };
      const { id, answer } = await begun([beside, stuck], [stuck], { choices: { [stuck]: mine } });
      // Two more that wait for the same database, older than the one of the other.
      const { id: waits } = await asked(input([stuck]));
      const { id: next } = await asked(input([younger]));
      const back = await silent();
      try {
        const from = performance.now();
        const { errors } = await pass();
        expect(performance.now() - from).toBeLessThan(12_000);
        expect(errors.length).toBeGreaterThan(0);
        expect(await statesOf(next)).toEqual(['applied']);
        expect((await statesOf(id)).sort()).toEqual(['applied', 'applying']);
        expect(await statesOf(waits)).toEqual(['planned']);
        expect(await ask('rollouts.rollback', { rolloutId: id })).toMatchObject(
          conflict('rollout_running'),
        );

        await age(id, 'planned_at', 31);
        await age(waits, 'planned_at', 11);
        await pass();
      } finally {
        await back();
      }
      await ended(id);
      await ended(waits);
      expect((await statesOf(id)).sort()).toEqual(['applied', 'failed interrupted']);
      await answer;
      const said = await ask(
        'upgrades.apply',
        input([beside, stuck], { choices: { [stuck]: mine } }),
        id,
      );
      expect(resultsOf(said)).toMatchObject([
        { tenantId: beside, ok: true },
        { tenantId: stuck, ok: false, code: 'interrupted', message: expect.any(String) },
      ]);
      // The others can be taken back, and nothing of the customers stays.
      startPassesBy(passHere);
      expect((await ask('rollouts.rollback', { rolloutId: id })).data).toMatchObject({
        ...{ rolledBack: 1, refused: [], left: 0 },
      });
      await age(id, 'finished_at', 11);
      await pass();
      expect((await targets(id)).map(({ outcome }) => outcome)).toEqual([null, null]);
      expect((await rollout(id)).choices).toBeNull();
    },
    CASE_MS,
  );

  it(
    'the database goes away after the target was begun: it stays, and the next pass that reaches it does it',
    async () => {
      const [tenantId = ''] = await tenants(1);
      withoutPasses();
      const { id, answer } = await asked(input([tenantId]));
      await pass({
        deps: {
          apply: async () => {
            const url = new URL(t.world.address('OPS', 'b'));
            url.port = '1';
            url.searchParams.delete('host');
            t.world.lead('OPS', 'b', url.toString());
            return [{ tenantId, ok: false, code: 'ERROR', message: 'connection lost' }];
          },
        },
      });
      expect(await statesOf(id)).toEqual(['applying']);
      t.be(true);
      await pass();
      await ended(id);
      expect(resultsOf(await answer)).toMatchObject([{ ok: true, version: 2 }]);
      expect(await touches(tenantId)).toHaveLength(1);
    },
    CASE_MS,
  );

  it(
    'no host reaches its database any more: it waits, and after 30 minutes it is interrupted, unopened',
    async () => {
      const [stuck = ''] = await tenants(1);
      const { id } = await begun([stuck], [stuck]);
      t.be(false);
      await age(id, 'planned_at', 29);
      await pass();
      expect(await statesOf(id)).toEqual(['applying']);
      await age(id, 'planned_at', 2);
      await pass();
      expect(await statesOf(id)).toEqual(['failed interrupted']);
      await ended(id);
      expect(await touches(stuck)).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'its workspace is gone: it ends at once, begun or not, and the others go on',
    async () => {
      const ids = await tenants(3);
      const [left = '', planned = '', stays = ''] = ids;
      const { id, answer } = await begun(ids, [left]);
      for (const [table, column] of [
        ['tenant_domains', 'tenant_id'],
        ['tenants', 'id'],
      ]) {
        await t.sql(`delete from platform.${table} where ${column} = any($1::uuid[])`, [
          [left, planned],
        ]);
      }
      await pass();
      await ended(id);
      expect(resultsOf(await answer)).toEqual([
        {
          tenantId: left,
          ok: false,
          code: 'TENANT_NOT_FOUND',
          message: `tenant ${left} not found`,
        },
        {
          ...{ tenantId: planned, ok: false, code: 'TENANT_NOT_FOUND' },
          message: `tenant ${planned} not found`,
        },
        expect.objectContaining({ tenantId: stays, ok: true }),
      ]);
    },
    CASE_MS,
  );

  it(
    'nothing was written and 10 minutes are over: interrupted, for somebody did begin it',
    async () => {
      const [stuck = ''] = await tenants(1);
      const { id } = await begun([stuck], [stuck]);
      await age(id, 'planned_at', 11);
      await pass();
      expect(await statesOf(id)).toEqual(['failed interrupted']);
      expect(await versions(stuck)).toEqual(AS_IT_WAS);
    },
    CASE_MS,
  );

  it(
    'who asked lost the right meanwhile: interrupted, for the workspace was opened and may be upgraded',
    async () => {
      const [left = '', planned = ''] = await tenants(2);
      const { id, answer } = await begun([left, planned], [left]);
      await t.sql(`update staff."user" set banned = true where id = $1::uuid`, [staff]);
      await pass();
      const codes = resultsOf(await answer).map(({ ok, code }) => [ok, code]);
      expect(codes).toEqual([
        [false, 'interrupted'],
        [false, 'forbidden'],
      ]);
      expect(await statesOf(id)).toEqual(['failed interrupted', 'failed forbidden']);
      for (const tenantId of [left, planned]) {
        expect(await versions(tenantId)).toEqual(AS_IT_WAS);
      }
    },
    CASE_MS,
  );

  it(
    'its workspace is being moved when it is taken up again: interrupted, and reported to nobody; one being deleted keeps its code',
    async () => {
      const [moved = '', deleted = ''] = await tenants(2);
      const { id, answer } = await begun([moved, deleted], [moved, deleted]);
      const setHosting = (to: string) =>
        t.world.owner('b', 'select hosting.set_state($1::uuid, $2, null)', [moved, to]);
      await setHosting('read_only');
      await t.sql(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, lease_until)
         values ($1::uuid, $2::uuid, 'delete', 'running', now() + interval '1 day')`,
        [newId(), deleted],
      );
      const said = lines();
      await pass();
      await setHosting('active');
      await t.sql('delete from platform.tenant_operations');
      expect(await statesOf(id)).toEqual(['failed interrupted', 'failed CONFLICT']);
      expect(resultsOf(await answer).map(({ code }) => code)).toEqual(['interrupted', 'CONFLICT']);
      expect(said()).not.toContain('one-off upgrade failed');
    },
    CASE_MS,
  );

  it(
    'no pass came for more than 30 minutes, and the database is there: it is looked at first, and its upgrade counts',
    async () => {
      const [tenantId = ''] = await tenants(1);
      withoutPasses();
      const { id, answer } = await asked(input([tenantId]));
      const died = gate();
      void pass({
        deps: {
          apply: async (...args) => {
            await applyUpgrade(...args);
            died.open();
            return new Promise<never>(() => {});
          },
        },
      });
      await died.passed;
      await abandoned(id);
      await age(id, 'planned_at', 45);
      await pass();
      expect(resultsOf(await answer)).toMatchObject([{ ok: true, version: 2, items: [] }]);
      startPassesBy(passHere);
      expect((await ask('rollouts.rollback', { rolloutId: id })).data).toMatchObject({
        ...{ rolledBack: 1, refused: [], left: 0 },
      });
    },
    CASE_MS,
  );

  it(
    'its tenant had the version before the request: refused, and a rollback leaves the older upgrade alone',
    async () => {
      const [tenantId = ''] = await tenants(1);
      expect((await applied(input([tenantId]))).results[0]?.ok).toBe(true);
      const { id, answer } = await begun([tenantId], [tenantId]);
      await pass();
      expect(resultsOf(await answer)).toMatchObject([{ ok: false, code: 'CONFIG_FORMAT' }]);
      expect(await statesOf(id)).toEqual(['failed CONFIG_FORMAT']);
      startPassesBy(passHere);
      expect((await ask('rollouts.rollback', { rolloutId: id })).data).toMatchObject({
        ...{ rolledBack: 0, refused: [], left: 0 },
      });
      expect(await versions(tenantId)).toEqual(UPGRADED);
    },
    CASE_MS,
  );

  it(
    'its upgrade is known by the tenant’s log, whatever the clocks of the two databases say',
    async () => {
      const [tenantId = ''] = await tenants(1);
      withoutPasses();
      const { id, answer } = await asked(input([tenantId]));
      // The platform's clock is five minutes ahead.
      await age(id, 'planned_at', -5);
      const died = gate();
      void pass({
        deps: {
          apply: async (...args) => {
            await applyUpgrade(...args);
            died.open();
            return new Promise<never>(() => {});
          },
        },
      });
      await died.passed;
      await abandoned(id);
      await pass();
      expect(resultsOf(await answer)).toMatchObject([{ ok: true, version: 2, items: [] }]);
      expect(await versions(tenantId)).toEqual(UPGRADED);
    },
    CASE_MS,
  );

  it(
    'the lease goes with the end, so that a process that dies right after it keeps no rollback waiting',
    async () => {
      const [tenantId = ''] = await tenants(1);
      withoutPasses();
      const { id } = await asked(input([tenantId]));
      const holder = newId();
      const now = new Date();
      await leaseRollout(id, holder, { now, leaseMs: 80_000, states: ['running'] });
      const report = { applied: 0, failed: 0, stoppedForBudget: false };
      const ctx = { now, holder, left: () => 20_000, minLeftMs: 5_000, deps: {} };
      await withTickReach(() => applyOneOff(id, ctx, report));
      expect(await rollout(id)).toMatchObject({ state: 'done', lease_until: null });
      expect((await rollout(id)).cursor).not.toHaveProperty('holder');
    },
    CASE_MS,
  );
});

describe('before each target', () => {
  it(
    'who lost upgrades.run between two targets: the rest ends forbidden, unopened and without an alert; their wave pauses with one',
    async () => {
      const [waved = '', ...ids] = await tenants(7);
      const inWaves = await waves([waved]);
      withoutPasses();
      const { id, answer } = await asked(input(ids));
      let taken: Promise<unknown> | undefined;
      await pass({
        deps: {
          apply: async (...args) => {
            // The first four are begun together; each waits until the right is gone.
            taken ??= t.sql(`update staff."user" set banned = true where id = $1::uuid`, [staff]);
            await taken;
            return applyUpgrade(...args);
          },
        },
      });
      const states = await statesOf(id);
      expect(states.slice(4)).toEqual(['failed forbidden', 'failed forbidden']);
      expect(states.slice(0, 4)).toEqual(['applied', 'applied', 'applied', 'applied']);
      const results = resultsOf(await answer);
      expect(results.slice(4).map(({ ok, code }) => [ok, code])).toEqual([
        [false, 'forbidden'],
        [false, 'forbidden'],
      ]);
      for (const tenantId of ids.slice(4)) {
        expect(await touches(tenantId)).toEqual([]);
        expect(await versions(tenantId)).toEqual(AS_IT_WAS);
      }
      expect(await rollout(id)).toMatchObject({ state: 'done', pause_reason: null });
      expect(await alerts()).toEqual([]);

      await tick(inWaves);
      expect(await rollout(inWaves)).toMatchObject({
        state: 'paused',
        pause_reason: 'starter_gone',
      });
      expect(await alerts()).toEqual([
        { key: `rollout_paused:${inWaves}`, code: 'rollout_starter_gone' },
      ]);
      expect(await versions(waved)).toEqual(AS_IT_WAS);
    },
    CASE_MS,
  );

  it(
    'the change that takes the right pauses the rollout in waves at once, and leaves the one-off to its end',
    async () => {
      const [waved = '', one = ''] = await tenants(2);
      const keeper = staff;
      const other = await t.staff();
      t.be(true);
      const inWaves = await waves([waved], other);
      withoutPasses();
      staff = other;
      const { id, answer } = await asked(input([one]));
      const set = { staffId: other, roleKey: 'support' };
      const changed = await ask('staffUsers.setRole', set, undefined, keeper);
      expect(changed.status, JSON.stringify(changed.data)).toBe(200);
      expect((await rollout(inWaves)).state).toBe('paused');
      expect((await rollout(id)).state).toBe('running');
      await pass();
      expect(resultsOf(await answer)).toMatchObject([{ ok: false, code: 'forbidden' }]);
    },
    CASE_MS,
  );

  it(
    'older than 10 minutes: expired and unopened, also where no host reaches the database',
    async () => {
      const ids = await tenants(2);
      withoutPasses();
      for (const reaches of [true, false]) {
        t.be(true);
        const { id, answer } = await asked(input(ids));
        await age(id, 'planned_at', 11);
        t.be(reaches);
        expect((await pass()).rollouts[id]).toMatchObject({ state: 'done', failed: 2 });
        expect(await statesOf(id)).toEqual(['failed expired', 'failed expired']);
        expect(resultsOf(await answer).map(({ code }) => code)).toEqual(['expired', 'expired']);
      }
      for (const tenantId of ids) {
        expect(await touches(tenantId)).toEqual([]);
        expect(await versions(tenantId)).toEqual(AS_IT_WAS);
      }
    },
    CASE_MS,
  );
});

describe('10 minutes after the end', () => {
  /** The tables of the platform that hold `word`. */
  async function tablesWith(word: string): Promise<string[]> {
    const tables = await t.sql(
      `select format('%I.%I', n.nspname, c.relname) as name
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind in ('r', 'p') and not c.relispartition
          and n.nspname not like 'pg\\_%' and n.nspname not in ('information_schema', 'tenant', 'jobs')
          and has_table_privilege(c.oid, 'select') order by 1`,
    );
    const names = tables.map(({ name }) => String(name));
    expect(names).toContain('platform.rollout_targets');
    const found = await t.sql(
      names
        .map(
          (name) =>
            `select '${name}' as name where exists (select 1 from ${name} x where x::text like $1)`,
        )
        .join(' union all '),
      [`%${word}%`],
    );
    return found.map(({ name }) => String(name));
  }

  it(
    'outcome and choices are gone, and with them the name in a notice, which no target ever had',
    async () => {
      const [a = '', b = ''] = await tenants(2);
      const NAME = `key-${newId()}`;
      const notice = {
        ...{ code: 'role_condition_hidden', roleId: newId(), typeId: newId(), action: 'read' },
        ...{ fieldId: newId(), reaches: [] },
        acting: { kind: 'api_key', id: newId(), name: NAME },
      };
      applying(
        async (...args) =>
          (await applyUpgrade(...args)).map((of) =>
            of.ok ? { ...of, notices: [notice] } : of,
          ) as never,
      );
      const mine = { [newId()]: { '/title': 'template' } };
      const what = input([a, b], { choices: { [b]: mine } });
      const { id, results } = await applied(what);
      expect(results[0]?.notices).toEqual([notice]);
      const [row] = (await targets(id)) as { summary: Row }[];
      const { name: _name, ...acting } = notice.acting;
      expect(row?.summary.notices).toEqual([{ ...notice, acting }]);
      const listed = await ask('rollouts.targets', { rolloutId: id });
      expect(JSON.stringify(listed.data)).not.toContain(NAME);
      expect(await tablesWith(NAME)).toEqual(['platform.rollout_targets']);

      await age(id, 'finished_at', 9);
      await pass();
      expect((await ask('upgrades.apply', what, id)).status).toBe(200);
      await age(id, 'finished_at', 2);
      // Not kept any more, whether a pass has cleared it or not.
      expect((await ask('upgrades.apply', what, id)).status).toBe(404);
      await pass();
      expect((await targets(id)).map(({ outcome }) => outcome)).toEqual([null, null]);
      expect((await rollout(id)).choices).toBeNull();
      expect(await tablesWith(NAME)).toEqual([]);
      expect(await statesOf(id)).toEqual(['applied', 'failed CONFIG_FORMAT']);
      expect((await ask('upgrades.apply', what, id)).status).toBe(404);
    },
    CASE_MS,
  );
});

describe('upgrades.plan', () => {
  it(
    'three tenants, one with an unknown id, and one that is none: an entry each, and the repeat reads the same tasks',
    async () => {
      const [a = '', b = ''] = await tenants(2);
      const gone = newId();
      const what = input([b, gone, 'no-uuid', a]);
      const answer = await ask('upgrades.plan', what);
      expect(answer.status, JSON.stringify(answer.data)).toBe(200);
      expect(resultsOf(answer)).toMatchObject([
        { tenantId: b, ok: true, items: [{ key: 'code' }], issues: [], hasDraft: false },
        { tenantId: gone, ok: false, code: 'TENANT_NOT_FOUND' },
        { tenantId: 'no-uuid', ok: false, code: 'ERROR' },
        { tenantId: a, ok: true },
      ]);
      const made = await t.sql(
        `select id::text as id, tenant_id::text as tenant, request_id as request
           from platform.staff_tenant_tasks order by id`,
      );
      expect(made.map(({ tenant }) => tenant)).toEqual([b, gone, a]);
      expect(new Set(made.map(({ request }) => request)).size).toBe(1);
      for (const tenantId of [a, b]) {
        expect(await touches(tenantId)).toHaveLength(1);
        expect(await versions(tenantId)).toEqual(AS_IT_WAS);
      }
      const first = String(made[0]?.id);
      expect((await ask('upgrades.plan', what, first)).data).toEqual(answer.data);
      // Another list is another question.
      for (const other of [[b], [b, gone, a, await t.tenant()], [a, gone, b]]) {
        t.be(true);
        expect((await ask('upgrades.plan', input(other), first)).status).toBe(404);
      }
      expect(await t.taskIds()).toHaveLength(3);
    },
    CASE_MS,
  );

  it(
    'who lost the right before the runner came: forbidden, as for the upgrade itself',
    async () => {
      const [a = ''] = await tenants(1);
      withoutPasses();
      const answer = ask('upgrades.plan', input([a]));
      await vi.waitFor(async () => expect(await t.taskIds()).toHaveLength(1));
      await t.sql(`update staff."user" set banned = true where id = $1::uuid`, [staff]);
      await t.pass();
      const [result] = resultsOf(await answer);
      expect(result).toMatchObject({ ok: false, code: 'forbidden' });
      expect(result?.message).not.toBe(UNFORESEEN);
      expect(await touches(a)).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'one that expired is that tenant’s ERROR, and so is one nobody foresaw, without its words',
    async () => {
      const [a = '', b = ''] = await tenants(2);
      withoutPasses();
      const answer = ask('upgrades.plan', input([a, b]));
      const [late = ''] = await vi.waitFor(async () => {
        const ids = await t.taskIds();
        expect(ids).toHaveLength(2);
        return ids;
      });
      await t.age(late, 11);
      // A pin of a version that is not there: an error without a known code, whose words name it.
      const missing = newId();
      await t.world.owner(
        'b',
        `update tenant.config_versions set pins = $2::text::jsonb where tenant_id = $1::uuid`,
        [b, JSON.stringify([{ templateId: missing, version: 7 }])],
        b,
      );
      const told: { error: unknown }[] = [];
      expect((await t.pass({}, told as never)).tasks).toEqual({ expired: 1, failed: 1 });
      expect(told).toHaveLength(1);
      const said = await answer;
      expect(resultsOf(said)).toEqual([
        { ...{ tenantId: a, ok: false, code: 'ERROR' }, message: expect.any(String) },
        { tenantId: b, ok: false, code: 'ERROR', message: UNFORESEEN },
      ]);
      const rows = await t.sql('select x::text as row from platform.staff_tenant_tasks x');
      expect(JSON.stringify([said.data, rows])).not.toContain(missing);
    },
    CASE_MS,
  );
});

describe('rollouts.rollback', () => {
  const back = (rolloutId: string, more: object = {}, task?: string, who = staff) =>
    ask('rollouts.rollback', { rolloutId, ...more }, task, who);
  const open = () =>
    vi.waitFor(async () => {
      const ids = await t.taskIds();
      expect(ids.length).toBeGreaterThan(0);
      return ids;
    });

  it(
    'of three tenants, of which one expires: two rolled back, and the third refused with its code',
    async () => {
      const ids = await tenants(3);
      const { id } = await applied(input(ids));
      withoutPasses();
      const answer = back(id);
      const made = await open();
      expect(made).toHaveLength(3);
      await t.age(made[1] as string, 11);
      await t.pass();
      expect(await answer).toMatchObject({
        status: 200,
        data: { rolledBack: 2, refused: [{ tenantId: ids[1], code: 'task_expired' }], left: 0 },
      });
      expect(await statesOf(id)).toEqual(['rolled_back', 'applied', 'rolled_back']);
      expect(await versions(ids[0] as string)).toEqual(['rollback', ...UPGRADED]);
      expect(await versions(ids[1] as string)).toEqual(UPGRADED);
      // One row for the upgrade, one for the way back; nothing for the one nobody began.
      const rows = await Promise.all(ids.map(touches));
      expect(rows.map((of) => of.length)).toEqual([2, 1, 2]);

      // The next call takes it, and only it.
      startPassesBy(passHere);
      expect((await back(id)).data).toMatchObject({ rolledBack: 1, refused: [], left: 0 });
      expect(await statesOf(id)).toEqual(['rolled_back', 'rolled_back', 'rolled_back']);
    },
    CASE_MS,
  );

  it(
    'while one task of a call is open another gets rollout_busy and makes none; the repeat answers from all of the first',
    async () => {
      const ids = await tenants(3);
      const { id } = await applied(input(ids));
      withoutPasses();
      const named = { tenantIds: ids.slice(0, 2) };
      const first = back(id, named);
      const made = await open();
      expect(made).toHaveLength(2);
      // One of the two is done, the other is at work elsewhere.
      await t.sql(
        `update platform.staff_tenant_tasks set state = 'running', lease_owner = $2::uuid,
                lease_until = now() + interval '1 minute' where id = $1::uuid`,
        [made[1], newId()],
      );
      await t.pass();
      const other = await t.staff();
      t.be(true);
      for (const [more, who] of [
        [{}, staff],
        [named, staff],
        [{ tenantIds: [ids[2]] }, other],
      ] as const) {
        expect(await back(id, more, undefined, who)).toMatchObject(conflict('rollout_busy'));
      }
      expect(await t.taskIds()).toHaveLength(2);
      expect(await first).toMatchObject({
        status: 409,
        data: { data: { reason: 'task_pending', fields: [made[0]] } },
      });
      await t.sql(
        `update platform.staff_tenant_tasks set state = 'queued', lease_owner = null, lease_until = null
          where id = $1::uuid`,
        [made[1]],
      );
      startPassesBy(passHere);
      // It asks about the same two in the same order, though one is not applied any more.
      const answer = await back(id, named, made[0]);
      expect(answer.data).toMatchObject({ rolledBack: 2, refused: [], left: 0 });
      expect((await back(id, named, made[0])).data).toEqual(answer.data);
      for (const [more, who] of [
        [{}, staff],
        [{ tenantIds: ids }, staff],
        [named, other],
      ] as const) {
        expect((await back(id, more, made[0], who)).status).toBe(404);
      }
      expect(await t.taskIds()).toHaveLength(2);
      expect(await statesOf(id)).toEqual(['rolled_back', 'rolled_back', 'applied']);
    },
    CASE_MS,
  );

  it(
    'two calls at the same moment make one set of tasks: one rolls back, the other is rollout_busy',
    async () => {
      const ids = await tenants(3);
      const { id } = await applied(input(ids));
      withoutPasses();
      const other = await t.staff();
      t.be(true);
      const calls = [back(id), back(id, {}, undefined, other), back(id), back(id)];
      await vi.waitFor(async () => expect(await t.taskIds()).toHaveLength(3));
      // The three that lost answer at once.
      const settled: number[] = [];
      for (const [i, call] of calls.entries()) void call.then(() => settled.push(i));
      await vi.waitFor(() => expect(settled).toHaveLength(3), { timeout: 5_000 });
      await t.pass();
      const answers = await Promise.all(calls);
      const won = answers.filter(({ status }) => status === 200);
      expect(won.map(({ data }) => data)).toMatchObject([{ rolledBack: 3, refused: [], left: 0 }]);
      for (const lost of answers.filter((answer) => answer !== won[0])) {
        expect(lost).toMatchObject(conflict('rollout_busy'));
      }
      expect(await t.taskIds()).toHaveLength(3);
      for (const tenantId of ids)
        expect(await versions(tenantId)).toEqual(['rollback', ...UPGRADED]);
    },
    CASE_MS,
  );

  it(
    'a task whose runner died holds up no later call; a tenant that is gone and one that published since are refused with their codes',
    async () => {
      const ids = await tenants(3);
      const { id } = await applied(input(ids));
      const [stuck = '', gone = '', later = ''] = ids;
      withoutPasses();
      const first = back(id, { tenantIds: [stuck] });
      const [task] = await open();
      await t.sql(
        `update platform.staff_tenant_tasks set state = 'running', lease_owner = $2::uuid,
                lease_until = now() - interval '1 second' where id = $1::uuid`,
        [task, newId()],
      );
      for (const [table, column] of [
        ['tenant_domains', 'tenant_id'],
        ['tenants', 'id'],
      ]) {
        await t.sql(`delete from platform.${table} where ${column} = $1::uuid`, [gone]);
      }
      t.world.prepare();
      await commitVersion(getTenantDb(later), maker, {
        source: 'upgrade',
        expectedVersion: 2,
        pins: [{ templateId, version: 2 }],
        doc: { schemaVersion: 1, objects: [] },
      });
      t.be(true);
      startPassesBy(passHere);
      const second = await back(id);
      expect(second.data).toMatchObject({
        ...{ rolledBack: 1, left: 0 },
        refused: [
          { tenantId: gone, code: 'TENANT_NOT_FOUND' },
          { tenantId: later, code: 'not_upgraded' },
        ],
      });
      expect((await first).data).toMatchObject({
        ...{ rolledBack: 0, left: 0 },
        refused: [{ tenantId: stuck, code: 'task_interrupted' }],
      });
    },
    CASE_MS,
  );
});
