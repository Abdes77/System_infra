// The repeat-safe helper (step T03S05; docs/design/part-03.md D6, 4.3; docs/contracts/records.md
// §6.14): `claimCommand` claims a command id in the caller's write transaction, answers the
// same command seen before with its stored identifiers and refuses an id used for anything else
// without telling what; `completeCommand` stores identifiers only; `sweepCommands` deletes the
// rows older than 14 days in batches of 5,000, each one `Change`. Under `pnpm test:split` the
// sweep runs in every tenant database.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commandPrincipal } from '../src/command-log.ts';
import type { Actor, Change, Json, TenantWriteTx, TestTenant } from '../src/contract.ts';
import {
  COMMAND_SWEEP_BATCH,
  claimCommand,
  commitChange,
  completeCommand,
  getTenantDb,
  sweepCommands,
  ValidationError,
} from '../src/index.ts';
import {
  createTestTenant,
  newTenantId,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '../src/testing.ts';

const USER = newTenantId();
const OTHER_USER = newTenantId();
const STAFF = newTenantId();
const TYPE = newTenantId();

const actor = (over: Partial<Actor> = {}): Actor => ({
  userId: USER,
  staffId: null,
  requestId: 'test.command',
  ...over,
});

const KEY = newTenantId();
const OTHER_KEY = newTenantId();
/** A request of the API key `id`: neither user nor staff, the key in the request id. */
const keyActor = (id: string): Actor =>
  actor({ userId: null, requestId: `apikey:${id}:${newTenantId()}` });
/** A workflow step running as a role: neither user nor staff. */
const workflowActor = (): Actor =>
  actor({ userId: null, requestId: `wf:${newTenantId()}:${newTenantId()}` });

describe('commandPrincipal', () => {
  it('names the key of a key request, and nobody else', () => {
    expect(commandPrincipal(keyActor(KEY))).toBe(`apikey:${KEY}`);
    // A user or staff id means a person, whatever the request id says.
    expect(commandPrincipal({ ...keyActor(KEY), userId: USER })).toBeNull();
    expect(commandPrincipal({ ...keyActor(KEY), staffId: STAFF })).toBeNull();
    expect(commandPrincipal(workflowActor())).toBeNull();
    for (const requestId of [
      'command_log.sweep',
      `apikey:${KEY}`,
      `apikey:${KEY.toUpperCase()}:x`,
      'apikey:abc:x',
      `wf:apikey:${KEY}:x`,
    ]) {
      expect(commandPrincipal(actor({ userId: null, requestId }))).toBeNull();
    }
  });
});

/** A node of `explain (format json)`, the members the plan test reads. */
interface PlanNode {
  'Node Type': string;
  Alias?: string;
  'Parent Relationship'?: string;
  'Subplan Name'?: string;
  Plans?: PlanNode[];
}

const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );

/** A change whose whole effect is `body`; one audit row and one event, as every change. */
function changeOf<T>(request: string, body: (tx: TenantWriteTx) => Promise<T>): Change<T> {
  let result: T;
  return {
    actor: actor({ requestId: request }),
    action: 'test.command',
    object: { kind: 'test', id: request },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      result = await body(tx);
      return result;
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.command', payload: {} }],
  };
}

/** Runs a query inside the tenant as the admin role (rows of other tenants are not visible). */
const asTenant = <T>(tenant: TestTenant, sql: string, params: unknown[] = []) =>
  withConn('admin', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

const logRows = (tenant: TestTenant, commandId: string) =>
  asTenant<Record<string, unknown>>(
    tenant,
    `select actor_user_id::text, actor_staff_id::text, action, object_kind, object_id, result
       from tenant.command_log where command_id = $1::uuid`,
    [commandId],
  );

describe('claimCommand and completeCommand', () => {
  let tenant: TestTenant;
  beforeAll(async () => {
    tenant = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const db = () => getTenantDb(tenant.tenantId);
  const claim = (commandId: string, over: Partial<Parameters<typeof claimCommand>[1]> = {}) =>
    commitChange(
      db(),
      changeOf(newTenantId(), (tx) =>
        claimCommand(tx, {
          commandId,
          actor: actor(),
          action: 'record.update',
          object: { kind: 'record', id: TYPE },
          ...over,
        }),
      ),
    );

  it('claims a new id, answers the same command with the identifiers stored by completeCommand', async () => {
    const commandId = newTenantId();
    const recordId = newTenantId();
    const first = await commitChange(
      db(),
      changeOf(newTenantId(), async (tx) => {
        const claimed = await claimCommand(tx, {
          commandId,
          actor: actor(),
          action: 'record.update',
          object: { kind: 'record', id: TYPE },
        });
        // Extra members are not stored: the log holds identifiers only.
        await completeCommand(tx, commandId, {
          typeId: TYPE,
          id: recordId,
          version: 3,
          values: { secret: 'Value' },
        } as never);
        return claimed;
      }),
    );
    expect(first).toEqual({ replay: false });
    expect(await claim(commandId)).toEqual({
      replay: true,
      result: { typeId: TYPE, id: recordId, version: 3 },
    });
    expect(await logRows(tenant, commandId)).toEqual([
      {
        actor_user_id: USER,
        actor_staff_id: null,
        action: 'record.update',
        object_kind: 'record',
        object_id: TYPE,
        result: { typeId: TYPE, id: recordId, version: 3 },
      },
    ]);
  });

  it('refuses an id used by another user or staff id, for another action, object kind or object id, with nothing of the first', async () => {
    const commandId = newTenantId();
    const recordId = newTenantId();
    await commitChange(
      db(),
      changeOf(newTenantId(), async (tx) => {
        await claimCommand(tx, {
          commandId,
          actor: actor(),
          action: 'record.update',
          object: { kind: 'record', id: recordId },
        });
        await completeCommand(tx, commandId, { typeId: TYPE, id: recordId, version: 2 });
      }),
    );
    const others: Partial<Parameters<typeof claimCommand>[1]>[] = [
      { actor: actor({ userId: OTHER_USER }) },
      { actor: actor({ staffId: STAFF }) },
      { actor: actor({ userId: null }) },
      { action: 'record.delete' },
      { object: { kind: 'type', id: recordId } },
      { object: { kind: 'record', id: newTenantId() } },
    ];
    for (const over of others) {
      const error = await errorOf(() =>
        claim(commandId, { object: { kind: 'record', id: recordId }, ...over }),
      );
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).issues).toEqual([
        { path: 'commandId', code: 'key_reused' },
      ]);
      const text = JSON.stringify({ ...(error as object), message: (error as Error).message });
      for (const id of [recordId, TYPE, USER]) expect(text).not.toContain(id);
    }
    // The first command is still answered as before.
    expect(await claim(commandId, { object: { kind: 'record', id: recordId } })).toEqual({
      replay: true,
      result: { typeId: TYPE, id: recordId, version: 2 },
    });
  });

  /** A claim by `by` with its result stored, as a write does it. */
  const claimAndComplete = (commandId: string, by: Actor, recordId: string) =>
    commitChange(
      db(),
      changeOf(newTenantId(), async (tx) => {
        const claimed = await claimCommand(tx, {
          commandId,
          actor: by,
          action: 'record.create',
          object: { kind: 'type', id: TYPE },
        });
        await completeCommand(tx, commandId, { typeId: TYPE, id: recordId, version: 1 });
        return claimed;
      }),
    );
  const createClaim = (commandId: string, by: Actor) =>
    claim(commandId, { actor: by, action: 'record.create', object: { kind: 'type', id: TYPE } });
  const principalOf = (commandId: string) =>
    asTenant<{ actor_principal: string | null }>(
      tenant,
      'select actor_principal from tenant.command_log where command_id = $1::uuid',
      [commandId],
    );
  const expectReused = async (commandId: string, by: Actor, hidden: string[]) => {
    const error = await errorOf(() => createClaim(commandId, by));
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).issues).toEqual([{ path: 'commandId', code: 'key_reused' }]);
    const text = JSON.stringify({ ...(error as object), message: (error as Error).message });
    for (const id of hidden) expect(text).not.toContain(id);
  };

  it('an id belongs to one API key: another key, a member, staff or a workflow get key_reused', async () => {
    const commandId = newTenantId();
    const recordId = newTenantId();
    expect(await claimAndComplete(commandId, keyActor(KEY), recordId)).toEqual({ replay: false });
    expect(await principalOf(commandId)).toEqual([{ actor_principal: `apikey:${KEY}` }]);
    const replayed = { replay: true, result: { typeId: TYPE, id: recordId, version: 1 } };
    // The same key in another request.
    expect(await createClaim(commandId, keyActor(KEY))).toEqual(replayed);
    for (const by of [
      keyActor(OTHER_KEY),
      actor(),
      actor({ userId: null, staffId: STAFF }),
      workflowActor(),
    ]) {
      await expectReused(commandId, by, [recordId, TYPE, KEY]);
    }
    expect(await createClaim(commandId, keyActor(KEY))).toEqual(replayed);
  });

  it('an API key gets key_reused for an id of a member or of a workflow', async () => {
    for (const by of [actor(), workflowActor()]) {
      const commandId = newTenantId();
      const recordId = newTenantId();
      await claimAndComplete(commandId, by, recordId);
      expect(await principalOf(commandId)).toEqual([{ actor_principal: null }]);
      await expectReused(commandId, keyActor(KEY), [recordId, TYPE, USER]);
    }
  });

  it('a row from before the principal column still replays for its member and its workflow', async () => {
    for (const userId of [USER, null]) {
      const commandId = newTenantId();
      const result = { typeId: TYPE, id: newTenantId(), version: 1 };
      // The columns of migration 0304 only, as the earlier build wrote a row.
      await asTenant(
        tenant,
        `insert into tenant.command_log
           (tenant_id, command_id, actor_user_id, action, object_kind, object_id, result)
         values ($1::uuid, $2::uuid, $3::uuid, 'record.create', 'type', $4, $5::jsonb)`,
        [tenant.tenantId, commandId, userId, TYPE, JSON.stringify(result)],
      );
      const by = userId === null ? workflowActor() : actor();
      expect(await createClaim(commandId, by)).toEqual({ replay: true, result });
      await expectReused(commandId, keyActor(KEY), [result.id, TYPE]);
    }
  });

  it('a claim rolled back with its transaction leaves no row, so the id can be claimed again', async () => {
    const commandId = newTenantId();
    const refusal = new Error('refused later in the change');
    const error = await errorOf(() =>
      commitChange(
        db(),
        changeOf(newTenantId(), async (tx) => {
          await claimCommand(tx, {
            commandId,
            actor: actor(),
            action: 'record.update',
            object: { kind: 'record', id: TYPE },
          });
          throw refusal;
        }),
      ),
    );
    expect(error).toBe(refusal);
    expect(await logRows(tenant, commandId)).toEqual([]);
    expect(await claim(commandId)).toEqual({ replay: false });
  });

  it('two claims of one id at the same moment: the second waits for the first and replays', async () => {
    const commandId = newTenantId();
    const recordId = newTenantId();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let claimedFirst: () => void = () => {};
    const firstClaimed = new Promise<void>((resolve) => {
      claimedFirst = resolve;
    });
    const first = commitChange(
      db(),
      changeOf(newTenantId(), async (tx) => {
        const claimed = await claimCommand(tx, {
          commandId,
          actor: actor(),
          action: 'record.update',
          object: { kind: 'record', id: TYPE },
        });
        claimedFirst();
        await gate;
        await completeCommand(tx, commandId, { typeId: TYPE, id: recordId, version: 1 });
        return claimed;
      }),
    );
    await firstClaimed;
    let secondDone = false;
    const second = claim(commandId).then((r) => {
      secondDone = true;
      return r;
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    // The second insert waits on the first's key while the first is open.
    expect(secondDone).toBe(false);
    release();
    expect(await first).toEqual({ replay: false });
    expect(await second).toEqual({
      replay: true,
      result: { typeId: TYPE, id: recordId, version: 1 },
    });
    expect(await logRows(tenant, commandId)).toHaveLength(1);
  });

  it('refuses a command id that is not a lower-case UUID, and a result that is not identifiers', async () => {
    for (const bad of ['', 'abc', newTenantId().toUpperCase(), 42 as unknown as string]) {
      const error = await errorOf(() => claim(bad));
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).issues).toEqual([
        { path: 'commandId', code: 'invalid_format' },
      ]);
    }
    const commandId = newTenantId();
    const error = await errorOf(() =>
      commitChange(
        db(),
        changeOf(newTenantId(), async (tx) => {
          await claimCommand(tx, {
            commandId,
            actor: actor(),
            action: 'record.update',
            object: { kind: 'record', id: TYPE },
          });
          await completeCommand(tx, commandId, { typeId: TYPE, id: 'x', version: 1 });
        }),
      ),
    );
    expect(error).toBeInstanceOf(TypeError);
    expect(await logRows(tenant, commandId)).toEqual([]);
  });

  it('adds fixed statements for the tenant of the given transaction only', async () => {
    const tenantId = '00000000-0000-4000-8000-000000000002';
    const sent: { text: string; params: readonly unknown[] }[] = [];
    const tx = {
      tenantId,
      query: async (text: string, params: readonly unknown[] = []) => {
        sent.push({ text, params });
        return [{ claimed: 1 }] as never[];
      },
    };
    const commandId = newTenantId();
    await claimCommand(tx, {
      commandId,
      actor: actor(),
      action: 'record.create',
      object: { kind: 'type', id: TYPE },
    });
    await completeCommand(tx, commandId, { typeId: TYPE, id: TYPE, version: 1 });
    expect(sent.map((s) => s.text.split(/\s+/).slice(0, 3).join(' '))).toEqual([
      'insert into tenant.command_log',
      'update tenant.command_log set',
    ]);
    for (const { text, params } of sent) {
      expect(text).not.toMatch(/begin|commit|;/i);
      expect(params[0]).toBe(tenantId);
    }
  });
});

describe.each(tenantDatabases().map((d) => [d.id] as const))(
  'sweepCommands in tenant database %s',
  (databaseId) => {
    let tenant: TestTenant;
    let other: TestTenant;
    beforeAll(async () => {
      tenant = await createTestTenant({ database: databaseId });
      other = await createTestTenant({ database: databaseId });
    });
    afterAll(async () => {
      await purgeTenant(tenant.tenantId);
      await purgeTenant(other.tenantId);
    });

    /** `count` rows of `t` created `days` days (and a second per row more) ago. */
    const insertRows = (t: TestTenant, count: number, days: number) =>
      asTenant(
        t,
        `insert into tenant.command_log
           (tenant_id, command_id, actor_user_id, action, object_kind, object_id, created_at)
         select $1::uuid, gen_random_uuid(), $2::uuid, 'record.update', 'record',
                gen_random_uuid()::text,
                now() - make_interval(days => $3::int) - make_interval(secs => g)
           from generate_series(1, $4::int) g`,
        [t.tenantId, USER, days, count],
      );
    const counts = async (t: TestTenant) =>
      (
        await asTenant<{ old: number; fresh: number; sweeps: number; events: number }>(
          t,
          `select
             (select count(*) from tenant.command_log
               where created_at < now() - interval '14 days')::int as old,
             (select count(*) from tenant.command_log
               where created_at >= now() - interval '14 days')::int as fresh,
             (select count(*) from tenant.audit_log where action = 'command_log.sweep')::int
               as sweeps,
             (select count(*) from tenant.outbox where topic = 'command_log.swept')::int
               as events`,
        )
      )[0];

    it('deletes only rows older than 14 days, of its own tenant, in batches of 5,000 changes', async () => {
      const old = 2 * COMMAND_SWEEP_BATCH + 7;
      await insertRows(tenant, old, 15);
      await insertRows(tenant, 5, 13);
      await insertRows(tenant, 3, 0);
      await insertRows(other, 4, 30);
      const commits: number[] = [];
      const db = getTenantDb(tenant.tenantId);
      const deleted = await sweepCommands(db, undefined, async (change) => {
        const result = await commitChange(db, change);
        commits.push(result as number);
        return result;
      });
      expect(deleted).toBe(old);
      expect(commits).toEqual([COMMAND_SWEEP_BATCH, COMMAND_SWEEP_BATCH, 7]);
      expect(await counts(tenant)).toEqual({ old: 0, fresh: 8, sweeps: 3, events: 3 });
      expect(await counts(other)).toEqual({ old: 4, fresh: 0, sweeps: 0, events: 0 });
      // The audit rows hold numbers only.
      const details = await asTenant<{ detail: Json; object_kind: string }>(
        tenant,
        `select detail, object_kind from tenant.audit_log where action = 'command_log.sweep'
          order by at`,
      );
      expect(details.map((d) => d.detail)).toEqual([
        { deleted: COMMAND_SWEEP_BATCH, olderThanDays: 14 },
        { deleted: COMMAND_SWEEP_BATCH, olderThanDays: 14 },
        { deleted: 7, olderThanDays: 14 },
      ]);
      expect(details.every((d) => d.object_kind === 'command_log')).toBe(true);
    }, 60_000);

    it('a second run, with nothing old, reads once and writes nothing; a shorter age sweeps younger rows', async () => {
      const db = getTenantDb(tenant.tenantId);
      let commits = 0;
      const deleted = await sweepCommands(db, 14, async (change) => {
        commits++;
        return commitChange(db, change);
      });
      expect([deleted, commits]).toEqual([0, 0]);
      expect(await counts(tenant)).toMatchObject({ old: 0, fresh: 8, sweeps: 3 });
      expect(await sweepCommands(db, 10)).toBe(5);
      expect(await counts(tenant)).toMatchObject({ fresh: 3, sweeps: 4 });
      await expect(sweepCommands(db, -1)).rejects.toBeInstanceOf(RangeError);
      expect(await counts(other)).toEqual({ old: 4, fresh: 0, sweeps: 0, events: 0 });
    }, 60_000);

    it('reads the ids of a batch once, whatever the statistics, so a batch stays linear', async () => {
      // With `in (select …)` and statistics older than the rows, the planner re-ran the limited
      // select for every row of the tenant (seen as the 10 s transaction limit on 10,007 rows).
      // The batch's ids are an InitPlan: evaluated once, never the rescanned side of a join.
      const third = await createTestTenant({ database: databaseId });
      try {
        await insertRows(third, 3, 20);
        const db = getTenantDb(third.tenantId);
        const sent: { text: string; params: readonly unknown[] }[] = [];
        const deleted = await sweepCommands(db, undefined, async (change) => {
          const fake = {
            tenantId: third.tenantId,
            query: async (text: string, params: readonly unknown[] = []) => {
              sent.push({ text, params });
              return [{ n: 0 }] as never[];
            },
          };
          return change.apply(fake as unknown as TenantWriteTx);
        });
        expect([deleted, sent.length]).toEqual([0, 1]);
        const [{ text, params }] = sent as [(typeof sent)[number]];
        const [row] = await asTenant<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
          third,
          `explain (format json) ${text}`,
          [...params],
        );
        const chains: PlanNode[][] = [];
        const walk = (node: PlanNode, under: PlanNode[]) => {
          if (node.Alias === 'o') chains.push([...under, node]);
          for (const child of node.Plans ?? []) walk(child, [...under, node]);
        };
        const plan = row?.['QUERY PLAN'][0]?.Plan;
        if (!plan) throw new Error('explain returned no plan');
        walk(plan, []);
        expect(chains.length).toBe(1);
        const chain = chains[0] ?? [];
        expect(
          chain.some(
            (n) =>
              n['Parent Relationship'] === 'InitPlan' && /^InitPlan/.test(n['Subplan Name'] ?? ''),
          ),
        ).toBe(true);
        expect(chain.some((n) => /Join|Nested Loop/.test(n['Node Type']))).toBe(false);
        expect(await counts(third)).toEqual({ old: 3, fresh: 0, sweeps: 0, events: 0 });
      } finally {
        await purgeTenant(third.tenantId);
      }
    }, 60_000);
  },
);
