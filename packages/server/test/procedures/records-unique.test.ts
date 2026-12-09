// `records.uniqueStatus` and `records.uniqueRecheck` (step T03S09; docs/design/part-03.md D10 and
// 4.4): both need the grant `customize`. The status lists the type's unique fields with their
// state and a sample cut to the records the caller may read; the recheck resets the state to
// `building` and queues `records.unique.build` in the same commit. The tenant is the CRM template
// with two unique fields on the deal, an admin, and a builder who reads only the deals they own.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, type Member, NAME, STAGE, type Workspace } from './support.ts';

const CODE = '0190f300-0000-7000-8000-000000007001';
const CODE_2 = '0190f300-0000-7000-8000-000000007002';
const OWN_BUILDER = '0190f300-0000-7000-8000-000000007004';

const field = (id: string, key: string, type: string, order: number, unique: boolean) =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: DEAL, type, name: { en: key }, order, unique },
  }) as ConfigObject;
const allow = { allow: true };
/** A builder (grant `customize`) who reads, creates and updates only the deals they own. */
const ownBuilder: ConfigObject = {
  id: OWN_BUILDER,
  kind: 'role',
  key: 'x_own_builder',
  rev: 1,
  body: {
    name: { en: 'Own builder' },
    grants: { customize: true },
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: {
            v: 1,
            root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
          },
        },
        create: allow,
      },
    },
  },
} as ConfigObject;

interface Row {
  id: string;
}
interface Status {
  fields: {
    fieldId: string;
    state: 'none' | 'building' | 'active' | 'failed';
    duplicates: number;
    sample: string[];
  }[];
}
interface Failure {
  code: string;
  data?: { issues?: { path: string; code: string }[] };
}

const app = testApp();
let ws: Workspace;
const as = (m: Member) => app.as(m.session, ws.host);
const call = <T>(m: Member, path: string, input: unknown) => answer<T>(as(m).call(path, input));

/** Runs `sql` in the tenant of the workspace as the owner of the tables (no row policy in the way). */
const inTenant = <T>(sql: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });
const setState = (fieldId: string, state: string, duplicates: number, sample: string[]) =>
  inTenant(
    `insert into tenant.record_unique_fields (tenant_id, field_id, type_id, state, duplicates, sample, cursor)
     values (current_setting('app.tenant_id')::uuid, $1::uuid, $2::uuid, $3, $4::int, $5::jsonb, $6::uuid)
     on conflict (tenant_id, field_id) do update
       set state = excluded.state, duplicates = excluded.duplicates, sample = excluded.sample,
           cursor = excluded.cursor`,
    [
      fieldId,
      DEAL,
      state,
      duplicates,
      JSON.stringify(sample),
      state === 'building' ? newId() : null,
    ],
  );
const stateRow = async (fieldId: string) =>
  (
    await inTenant<{ state: string; duplicates: number; sample: string[]; cursor: string | null }>(
      `select state, duplicates, sample, cursor::text as cursor from tenant.record_unique_fields
       where field_id = $1::uuid`,
      [fieldId],
    )
  )[0];
const builds = async (fieldId: string) =>
  (
    await inTenant<{ n: number }>(
      `select count(*)::int as n from tenant.outbox
       where topic = 'job.records.unique.build' and payload->>'fieldId' = $1`,
      [fieldId],
    )
  )[0]?.n;

let adminDeals: string[];
let ownDeal: string;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    field(CODE, 'x_code', 'text', 900, true),
    field(CODE_2, 'x_code_2', 'text', 910, true),
    ownBuilder,
  ]);
  // Before the mover's first request, so no cached roles stand in the way.
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'unique-test' },
    ws.mover.userId,
    [OWN_BUILDER],
  );
  const make = async (m: Member, name: string): Promise<string> => {
    const res = await call<Row>(m, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: name, [STAGE]: 'lead', [CODE]: 'same' },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data.id;
  };
  adminDeals = [await make(ws.members.admin, 'First'), await make(ws.members.admin, 'Second')];
  ownDeal = await make(ws.mover, 'Mine');
}, 60_000);

describe('records.uniqueStatus', () => {
  it('is none for a unique field that no check has started for, and lists only unique fields', async () => {
    const res = await call<Status>(ws.members.admin, 'records.uniqueStatus', { typeId: DEAL });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.fields.map((f) => f.fieldId).sort()).toEqual([CODE, CODE_2].sort());
    for (const f of res.data.fields) {
      expect(f).toMatchObject({ state: 'none', duplicates: 0, sample: [] });
    }
  });

  it('shows each state of the state rows', async () => {
    await setState(CODE, 'failed', 3, [adminDeals[0] as string, adminDeals[1] as string, ownDeal]);
    await setState(CODE_2, 'building', 0, []);
    const res = await call<Status>(ws.members.admin, 'records.uniqueStatus', { typeId: DEAL });
    expect(res.status).toBe(200);
    const byId = new Map(res.data.fields.map((f) => [f.fieldId, f]));
    expect(byId.get(CODE)).toEqual({
      fieldId: CODE,
      state: 'failed',
      duplicates: 3,
      sample: [adminDeals[0], adminDeals[1], ownDeal],
    });
    expect(byId.get(CODE_2)).toEqual({
      fieldId: CODE_2,
      state: 'building',
      duplicates: 0,
      sample: [],
    });
    await setState(CODE_2, 'active', 0, []);
    const again = await call<Status>(ws.members.admin, 'records.uniqueStatus', { typeId: DEAL });
    expect(again.data.fields.find((f) => f.fieldId === CODE_2)?.state).toBe('active');
  });

  it('cuts the sample to the records the caller may read, and to records that exist', async () => {
    await setState(CODE, 'failed', 4, [
      adminDeals[0] as string,
      newId(),
      ownDeal,
      adminDeals[1] as string,
    ]);
    const res = await call<Status>(ws.mover, 'records.uniqueStatus', { typeId: DEAL });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const code = res.data.fields.find((f) => f.fieldId === CODE);
    // The builder reads only the deal they own; the count stays the field's count.
    expect(code).toEqual({ fieldId: CODE, state: 'failed', duplicates: 4, sample: [ownDeal] });
    expect(JSON.stringify(res.data)).not.toContain(adminDeals[0] as string);
    expect(JSON.stringify(res.data)).not.toContain('same');
  });

  it('is NOT_FOUND for a type that is not one of the tenant, and FORBIDDEN without customize', async () => {
    const unknown = await call<Failure>(ws.members.admin, 'records.uniqueStatus', {
      typeId: newId(),
    });
    expect(unknown.status).toBe(404);
    expect(unknown.data.code).toBe('NOT_FOUND');
    for (const role of ['sales', 'viewer', 'limited'] as const) {
      const res = await call<Failure>(ws.members[role], 'records.uniqueStatus', { typeId: DEAL });
      expect(res.status, role).toBe(403);
      expect(res.data.code).toBe('FORBIDDEN');
    }
  });
});

describe('records.uniqueRecheck', () => {
  it('resets a failed field to building, clears cursor, count and sample, and queues the build', async () => {
    await setState(CODE, 'failed', 3, [adminDeals[0] as string]);
    const before = await builds(CODE);
    const res = await call<{ state: string }>(ws.members.admin, 'records.uniqueRecheck', {
      fieldId: CODE,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ state: 'building' });
    expect(await stateRow(CODE)).toEqual({
      state: 'building',
      duplicates: 0,
      sample: [],
      cursor: null,
    });
    expect(await builds(CODE)).toBe((before ?? 0) + 1);
    const audit = await inTenant<{ n: number }>(
      `select count(*)::int as n from tenant.audit_log where action = 'records.unique.recheck'
         and object_id = $1`,
      [CODE],
    );
    expect(audit[0]?.n).toBe(1);
    const events = await inTenant<{ n: number }>(
      `select count(*)::int as n from tenant.outbox where topic = 'records.unique.recheck'
         and payload->>'fieldId' = $1`,
      [CODE],
    );
    expect(events[0]?.n).toBe(1);
  });

  it('deletes no key itself, and works for an active field and for one without a state row', async () => {
    await inTenant(`delete from tenant.record_unique_fields where field_id = $1::uuid`, [CODE_2]);
    await inTenant(
      `insert into tenant.record_unique_keys (tenant_id, field_id, value_hash, type_id, record_id)
       values (current_setting('app.tenant_id')::uuid, $1::uuid, 'h', $2::uuid, $3::uuid)`,
      [CODE_2, DEAL, adminDeals[0]],
    );
    const fresh = await call<{ state: string }>(ws.members.admin, 'records.uniqueRecheck', {
      fieldId: CODE_2,
    });
    expect(fresh.data).toEqual({ state: 'building' });
    expect(await stateRow(CODE_2)).toMatchObject({ state: 'building', duplicates: 0 });
    const keys = await inTenant<{ n: number }>(
      `select count(*)::int as n from tenant.record_unique_keys where field_id = $1::uuid`,
      [CODE_2],
    );
    expect(keys[0]?.n).toBe(1);
    await setState(CODE_2, 'active', 0, []);
    const again = await call<{ state: string }>(ws.mover, 'records.uniqueRecheck', {
      fieldId: CODE_2,
    });
    expect(again.data).toEqual({ state: 'building' });
    expect(await stateRow(CODE_2)).toMatchObject({ state: 'building' });
  });

  it('is VALIDATION at fieldId for a field that is not unique, or does not exist', async () => {
    for (const fieldId of [NAME, newId(), 'nonsense']) {
      const res = await call<Failure>(ws.members.admin, 'records.uniqueRecheck', { fieldId });
      expect(res.status, fieldId).toBe(422);
      expect(res.data.code).toBe('VALIDATION');
      expect(res.data.data?.issues?.map((i) => i.path)).toEqual(['fieldId']);
      expect(await stateRow(fieldId.length === 36 ? fieldId : newId())).toBeUndefined();
    }
  });

  it('is FORBIDDEN without customize and changes nothing', async () => {
    await setState(CODE, 'failed', 3, []);
    const before = await builds(CODE);
    for (const role of ['sales', 'viewer', 'limited'] as const) {
      const res = await call<Failure>(ws.members[role], 'records.uniqueRecheck', { fieldId: CODE });
      expect(res.status, role).toBe(403);
      expect(res.data.code).toBe('FORBIDDEN');
    }
    expect(await stateRow(CODE)).toMatchObject({ state: 'failed', duplicates: 3 });
    expect(await builds(CODE)).toBe(before);
  });
});
