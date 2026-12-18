// Reading a record as a sync rule's role (TINTS08; docs/design/part-37.md section 3; autobuild/
// SPEC.md Q37.74). `readForRule` reads through the record store of the rule's role (`principalOf`
// of the workflow engine, `buildServicePolicy`): a field the role hides is not in the row
// (permissions.md §3.4), a record its read rule excludes is null (§3.2), a type it cannot read is
// null, and the rule's conditions are evaluated on the type as the role sees it, so a condition on
// a hidden field is null too. A role that is gone throws `role_gone`. The record is found by id,
// so the large-list guard (records.md §6.13) never refuses it.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { resetGuardLimits, setGuardLimits } from '@erp/records';
import type { Expr } from '@erp/records/expr';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { readForRule, ruleStore } from '../../src/integrations/records.ts';
import { testApp } from '../../src/testing.ts';
import { RunFailure } from '../../src/workflows/errors.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

/** Reads deals whose name starts with `Sync`, never their amount. */
const SYNC_ROLE = '0190f300-0000-7000-8000-00000000f801';
/** Reads no type at all. */
const BLIND_ROLE = '0190f300-0000-7000-8000-00000000f802';

const expr = (root: Expr['root']): Expr => ({ v: 1, root });

const roles = [
  {
    id: SYNC_ROLE,
    kind: 'role',
    key: 'x_sync_reader',
    rev: 1,
    body: {
      name: { en: 'Sync reader' },
      grants: {},
      rules: {
        [DEAL]: {
          read: {
            allow: true,
            when: expr({ op: 'startsWith', left: { field: NAME }, right: { value: 'Sync' } }),
          },
          fields: { [AMOUNT]: 'hidden' },
        },
      },
    },
  },
  {
    id: BLIND_ROLE,
    kind: 'role',
    key: 'x_sync_blind',
    rev: 1,
    body: { name: { en: 'Blind' }, grants: {}, rules: {} },
  },
] as ConfigObject[];

interface Row {
  id: string;
  values: Record<string, unknown>;
}

const app = testApp();
let ws: Workspace;
let syncId: string;
let otherId: string;

const createDeal = async (name: string): Promise<string> => {
  const created = await answer<Row>(
    app.as(ws.members.admin.session, ws.host).call('records.create', {
      typeId: DEAL,
      values: { [NAME]: name, [STAGE]: 'lead', [AMOUNT]: { amount: 5000, currency: 'EUR' } },
    }),
  );
  expect(created.status, JSON.stringify(created.data)).toBe(200);
  return created.data.id;
};

/** Runs one statement in the tenant as the migrator (the table `record_counts` is the job's). */
const asMigrator = (tenantId: string, text: string, params: unknown[]) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await c.query(text, params);
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });

beforeAll(async () => {
  ws = await crmWorkspace('standard', roles);
  syncId = await createDeal('Sync deal');
  otherId = await createDeal('Other deal');
}, 120_000);

afterEach(() => resetGuardLimits());
afterAll(() => resetGuardLimits());

const rule = (over: { roleId?: string; conditions?: Expr | null } = {}) => ({
  id: newId(),
  roleId: over.roleId ?? SYNC_ROLE,
  typeId: DEAL,
  conditions: over.conditions ?? null,
});

const read = (r: ReturnType<typeof rule>, id: string) =>
  readForRule(ws.db, r, id, 'integrations-records-test');

describe('readForRule', () => {
  it('reads as the role: a field the role hides is absent from the row', async () => {
    const row = await read(rule(), syncId);
    expect(row?.id).toBe(syncId);
    expect(row?.values).toHaveProperty(NAME, 'Sync deal');
    expect(row?.values).toHaveProperty(STAGE, 'lead');
    expect(row?.values).not.toHaveProperty(AMOUNT);
    // The admin's request sees the amount: it is the role that hides it.
    const asAdmin = await answer<Row>(
      app.as(ws.members.admin.session, ws.host).call('records.get', { typeId: DEAL, id: syncId }),
    );
    expect(asAdmin.data.values).toHaveProperty(AMOUNT);
  });

  it('the store is the role principal’s: an actor with no user', async () => {
    const principal = await ruleStore(ws.db, rule(), 'integrations-records-test');
    expect(principal).toMatchObject({ kind: 'role', userId: null, roleId: SYNC_ROLE });
    expect(principal.actor).toEqual({
      userId: null,
      staffId: null,
      requestId: 'integrations-records-test',
    });
  });

  it('a record the role’s read rule excludes is null', async () => {
    expect(await read(rule(), otherId)).toBeNull();
  });

  it('a type the role cannot read, a record that is not there and a malformed id are null', async () => {
    expect(await read(rule({ roleId: BLIND_ROLE }), syncId)).toBeNull();
    expect(await read(rule(), newId())).toBeNull();
    expect(await read(rule(), 'not-an-id')).toBeNull();
    expect(await read({ ...rule(), typeId: newId() }, syncId)).toBeNull();
  });

  it('a false condition is null, a true one gives the row', async () => {
    const won = expr({ op: 'eq', left: { field: STAGE }, right: { value: 'won' } });
    const lead = expr({ op: 'eq', left: { field: STAGE }, right: { value: 'lead' } });
    expect(await read(rule({ conditions: won }), syncId)).toBeNull();
    expect((await read(rule({ conditions: lead }), syncId))?.id).toBe(syncId);
    // The scope has no user: a condition on `user.id` holds for nobody.
    const mine = expr({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } });
    expect(await read(rule({ conditions: mine }), syncId)).toBeNull();
  });

  it('a condition on a field the role hides is null, though it holds for the admin', async () => {
    const big = expr({
      op: 'gt',
      left: { field: AMOUNT },
      right: { value: { amount: 1, currency: 'EUR' } },
    });
    expect(await read(rule({ conditions: big }), syncId)).toBeNull();
    // A condition on a field no type has is null too (removed since the save).
    const gone = expr({ op: 'empty', arg: { field: newId() } });
    expect(await read(rule({ conditions: gone }), syncId)).toBeNull();
  });

  it('a role that is gone throws role_gone', async () => {
    const failure = await read(rule({ roleId: newId() }), syncId).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(RunFailure);
    expect((failure as RunFailure).code).toBe('role_gone');
  });

  it('a record of a large type is read by id: the large-list guard set very low does not refuse it', async () => {
    await asMigrator(
      ws.tenantId,
      `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
       values ($1::uuid, $2::uuid, $3::bigint, now())
       on conflict (tenant_id, type_id)
       do update set live_count = excluded.live_count, counted_at = excluded.counted_at`,
      [ws.tenantId, DEAL, '1000000'],
    );
    try {
      setGuardLimits({ slowFrom: 1, refuseFrom: 1 });
      // A filtered list of the same store is refused now: the guard is on.
      const principal = await ruleStore(ws.db, rule(), 'integrations-records-test');
      await expect(
        principal.store.list({
          typeId: DEAL,
          filter: expr({ op: 'eq', left: { field: STAGE }, right: { value: 'lead' } }),
        }),
      ).rejects.toMatchObject({ name: 'QueryLimitError' });
      const lead = expr({ op: 'eq', left: { field: STAGE }, right: { value: 'lead' } });
      expect((await read(rule({ conditions: lead }), syncId))?.id).toBe(syncId);
    } finally {
      resetGuardLimits();
      await asMigrator(ws.tenantId, 'delete from tenant.record_counts where type_id = $1::uuid', [
        DEAL,
      ]);
    }
  });
});
