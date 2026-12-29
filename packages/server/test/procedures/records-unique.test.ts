// `records.uniqueStatus` and `records.uniqueRecheck` (step T03S09; docs/design/part-03.md D10 and
// 4.4): both need the grant `customize`. The status lists the type's unique fields with their
// state and a sample cut to the records the caller may read; the recheck resets the state to
// `building` and queues `records.unique.build` in the same commit. The tenant is the CRM template
// with two unique fields on the deal, an admin, and a builder who reads only the deals they own.
import type { ConfigDoc, ConfigObject } from '@erp/config';
import { applyDraftOps, discardDraft, getDraft, getPublished } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from './support.ts';

const CODE = '0190f300-0000-7000-8000-000000007001';
const CODE_2 = '0190f300-0000-7000-8000-000000007002';
/** A record type of the tenant's own with a unique field; a draft removes both. */
const OWN_TYPE = '0190f300-0000-7000-8000-000000007005';
const OWN_CODE = '0190f300-0000-7000-8000-000000007006';
/** A unique field only the second tenant has. */
const CODE_3 = '0190f300-0000-7000-8000-000000007003';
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
/** A builder from whom the first unique field of a deal is hidden, and who has no right on `x_own`. */
const HIDING_BUILDER = '0190f300-0000-7000-8000-000000007007';
const hidingBuilder = {
  id: HIDING_BUILDER,
  kind: 'role',
  key: 'x_hiding_builder',
  rev: 1,
  body: {
    name: { en: 'Hiding builder' },
    grants: { customize: true },
    rules: { [DEAL]: { read: allow, create: allow, fields: { [CODE]: 'hidden' } } },
  },
} as ConfigObject;
/** Reads the tenant's own record type; the administrator holds it as well. */
const OWN_READER = '0190f300-0000-7000-8000-000000007008';
const ownReader = {
  id: OWN_READER,
  kind: 'role',
  key: 'x_own_reader',
  rev: 1,
  body: { name: { en: 'Own reader' }, grants: {}, rules: { [OWN_TYPE]: { read: allow } } },
} as ConfigObject;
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

afterAll(removeSupportStaff);

const app = testApp();
const seedActor = { userId: null, staffId: null, requestId: 'unique-test' };
let ws: Workspace;
const as = (m: Member) => app.as(m.session, ws.host);
const call = <T>(m: Member, path: string, input: unknown) => answer<T>(as(m).call(path, input));
/** The call with the preview header, which the test client cannot send: answered from the draft. */
async function preview<T>(m: Member, path: string, input: unknown) {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${path.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
        'x-config-preview': '1',
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: (text ? JSON.parse(text) : {}).json as T };
}

/** Runs `sql` in the tenant of the workspace as the owner of the tables (no row policy in the way). */
const inTenantOf = <T>(tenantId: string, sql: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });
const inTenant = <T>(sql: string, params: unknown[] = []) =>
  inTenantOf<T>(ws.tenantId, sql, params);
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
    {
      id: OWN_TYPE,
      kind: 'record_type',
      key: 'x_own',
      rev: 1,
      body: { name: { en: 'Own' }, pluralName: { en: 'Owns' }, storage: 'json' },
    } as ConfigObject,
    {
      id: OWN_CODE,
      kind: 'field',
      key: 'x_own_code',
      rev: 1,
      body: { typeId: OWN_TYPE, type: 'text', name: { en: 'Code' }, order: 10, unique: true },
    } as ConfigObject,
    ownBuilder,
    hidingBuilder,
    ownReader,
  ]);
  // Before the mover's first request, so no cached roles stand in the way.
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [OWN_BUILDER]);
  await setUserRoles(ws.db, seedActor, ws.members.admin.userId, [ROLE_IDS.admin, OWN_READER]);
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

describe('a builder from whom a unique field is hidden', () => {
  const fresh = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  const asHiding = <T>(path: string, input: unknown) =>
    answer<T>(fresh.as(ws.mover.session, ws.host).call(path, input));
  beforeAll(async () => {
    await setUserRoles(ws.db, seedActor, ws.mover.userId, [HIDING_BUILDER]);
    await setState(CODE, 'failed', 3, [ownDeal]);
    await setState(CODE_2, 'failed', 2, [ownDeal]);
  });
  afterAll(() => setUserRoles(ws.db, seedActor, ws.mover.userId, [OWN_BUILDER]).then(() => {}));

  it('gets the status of the fields they see, and of no other', async () => {
    const res = await asHiding<Status>('records.uniqueStatus', { typeId: DEAL });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.fields).toEqual([
      { fieldId: CODE_2, state: 'failed', duplicates: 2, sample: [ownDeal] },
    ]);
    const own = await asHiding<Status>('records.uniqueStatus', { typeId: OWN_TYPE });
    expect(own.data).toEqual({ fields: [] });
  });
  it('is judged as the member in a support session as well', async () => {
    const support = await supportSession(fresh, ws.mover.userId, ws);
    const res = await answer<Status>(
      fresh.as(support, ws.host).call('records.uniqueStatus', { typeId: DEAL }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.fields.map((f) => f.fieldId)).toEqual([CODE_2]);
  });
  it('is answered for a hidden one as for a field that is not unique, and starts nothing', async () => {
    const [state, queued] = [await stateRow(CODE), await builds(CODE)];
    const recheck = (fieldId: string) => asHiding<Failure>('records.uniqueRecheck', { fieldId });
    const plain = await recheck(NAME);
    expect(plain.status).toBe(422);
    for (const fieldId of [CODE, OWN_CODE]) expect(await recheck(fieldId)).toEqual(plain);
    expect([await stateRow(CODE), await builds(CODE)]).toEqual([state, queued]);
    expect((await recheck(CODE_2)).status).toBe(200);
  });
});

describe('a request that previews an open draft', () => {
  const DRAFT_CODE = newId();
  const actor = { userId: null, staffId: null, requestId: 'unique-test' };

  beforeAll(async () => {
    const draft = await getDraft(ws.db);
    await applyDraftOps(ws.db, actor, {
      expectedRev: draft?.rev ?? 0,
      ops: [
        {
          op: 'add',
          object: {
            id: DRAFT_CODE,
            kind: 'field',
            key: 'x_draft_code',
            body: {
              typeId: DEAL,
              type: 'text',
              name: { en: 'Draft code' },
              order: 920,
              unique: true,
            },
          },
        },
        { op: 'remove', id: OWN_CODE },
        { op: 'remove', id: OWN_TYPE },
      ],
    });
  });
  afterAll(async () => {
    const draft = await getDraft(ws.db);
    if (draft?.open) await discardDraft(ws.db, actor, { expectedRev: draft.rev });
  });

  it('uniqueStatus lists the unique fields of the published configuration, not of the draft', async () => {
    const res = await preview<Status>(ws.members.admin, 'records.uniqueStatus', { typeId: DEAL });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.fields.map((f) => f.fieldId).sort()).toEqual([CODE, CODE_2].sort());
  });

  it('uniqueStatus of a type the draft removed still answers, with a sample that names no record', async () => {
    await inTenant(
      `insert into tenant.record_unique_fields (tenant_id, field_id, type_id, state, duplicates, sample)
       values (current_setting('app.tenant_id')::uuid, $1::uuid, $2::uuid, 'failed', 1, $3::jsonb)`,
      [OWN_CODE, OWN_TYPE, JSON.stringify([newId(), newId()])],
    );
    const res = await preview<Status>(ws.members.admin, 'records.uniqueStatus', {
      typeId: OWN_TYPE,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.fields).toEqual([
      { fieldId: OWN_CODE, state: 'failed', duplicates: 1, sample: [] },
    ]);
  });

  it('uniqueRecheck refuses a field only the draft marks unique: no state row, nothing queued', async () => {
    const res = await preview<Failure>(ws.members.admin, 'records.uniqueRecheck', {
      fieldId: DRAFT_CODE,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(res.data.code).toBe('VALIDATION');
    expect(res.data.data?.issues?.map((i) => i.path)).toEqual(['fieldId']);
    // A row here would keep the reconcile of the publish from ever starting the build.
    expect(await stateRow(DRAFT_CODE)).toBeUndefined();
    expect(await builds(DRAFT_CODE)).toBe(0);
  });

  it('uniqueRecheck still takes a field the published configuration marks unique', async () => {
    await setState(CODE, 'failed', 2, []);
    const res = await preview<{ state: string }>(ws.members.admin, 'records.uniqueRecheck', {
      fieldId: CODE,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await stateRow(CODE)).toMatchObject({ state: 'building', duplicates: 0 });
  });
});

describe('another tenant on the same template', () => {
  let other: Workspace;
  let otherDeal: string;
  const stateIn = async (tenantId: string, fieldId: string) =>
    (
      await inTenantOf<{ state: string; duplicates: number; sample: string[] }>(
        tenantId,
        `select state, duplicates, sample from tenant.record_unique_fields
         where field_id = $1::uuid`,
        [fieldId],
      )
    )[0];
  const buildsIn = async (tenantId: string) =>
    (
      await inTenantOf<{ n: number }>(
        tenantId,
        `select count(*)::int as n from tenant.outbox where topic = 'job.records.unique.build'`,
      )
    )[0]?.n;

  beforeAll(async () => {
    other = await crmWorkspace('standard', [
      field(CODE, 'x_code', 'text', 900, true),
      field(CODE_3, 'x_code_3', 'text', 930, true),
    ]);
    const made = await answer<Row>(
      app.as(other.members.admin.session, other.host).call('records.create', {
        typeId: DEAL,
        values: { [NAME]: 'Theirs', [STAGE]: 'lead', [CODE]: 'theirs' },
      }),
    );
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    otherDeal = made.data.id;
    // The same field id as in the first tenant, failed there with that tenant's record.
    await inTenantOf(
      other.tenantId,
      `insert into tenant.record_unique_fields (tenant_id, field_id, type_id, state, duplicates, sample)
       values (current_setting('app.tenant_id')::uuid, $1::uuid, $2::uuid, 'failed', 7, $3::jsonb)`,
      [CODE, DEAL, JSON.stringify([otherDeal])],
    );
  }, 60_000);

  it('uniqueStatus shows nothing of the other tenant’s state of the same field', async () => {
    await setState(CODE, 'active', 0, []);
    const res = await call<Status>(ws.members.admin, 'records.uniqueStatus', { typeId: DEAL });
    expect(res.status).toBe(200);
    expect(res.data.fields.find((f) => f.fieldId === CODE)).toEqual({
      fieldId: CODE,
      state: 'active',
      duplicates: 0,
      sample: [],
    });
    expect(JSON.stringify(res.data)).not.toContain(otherDeal);
    expect(res.data.fields.map((f) => f.fieldId)).not.toContain(CODE_3);
  });

  it('uniqueRecheck changes only the caller’s tenant, and finds no field of the other tenant', async () => {
    const queued = await buildsIn(other.tenantId);
    const same = await call<{ state: string }>(ws.members.admin, 'records.uniqueRecheck', {
      fieldId: CODE,
    });
    expect(same.status, JSON.stringify(same.data)).toBe(200);
    expect(await stateIn(other.tenantId, CODE)).toEqual({
      state: 'failed',
      duplicates: 7,
      sample: [otherDeal],
    });
    const theirs = await call<Failure>(ws.members.admin, 'records.uniqueRecheck', {
      fieldId: CODE_3,
    });
    expect(theirs.status).toBe(422);
    expect(theirs.data.data?.issues).toEqual([{ path: 'fieldId', code: 'not_unique_field' }]);
    expect(await stateIn(ws.tenantId, CODE_3)).toBeUndefined();
    expect(await stateIn(other.tenantId, CODE_3)).toBeUndefined();
    expect(await buildsIn(other.tenantId)).toBe(queued);
  });
});

// Last: it publishes a version in which `CODE_2` is no longer unique.
describe('a publish that lands while a recheck is on its way', () => {
  it('the recheck judges the field by the configuration published when it commits', async () => {
    await inTenant(`delete from tenant.record_unique_fields where field_id = $1::uuid`, [CODE_2]);
    const before = await builds(CODE_2);
    const found = await getPublished(ws.db);
    if (!found) throw new Error('the workspace has no published configuration');
    const doc: ConfigDoc = {
      ...found.doc,
      objects: found.doc.objects.map((o) =>
        o.id === CODE_2 ? ({ ...o, body: { ...o.body, unique: false } } as ConfigObject) : o,
      ),
    };
    const res = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      // What a publish holds from its start to its commit.
      await c.query(`select 1 from tenant.config_state for update`);
      // The request reads the published version (still the old one) and waits for the publish.
      const pending = call<Failure>(ws.members.admin, 'records.uniqueRecheck', { fieldId: CODE_2 });
      await new Promise((resolve) => setTimeout(resolve, 500));
      await c.query(
        `insert into tenant.config_versions (tenant_id, version, doc, pins, source, note, created_by)
         select tenant_id, version + 1, $1::jsonb, pins, 'publish', null, null
         from tenant.config_versions
         where version = (select published_version from tenant.config_state)`,
        [JSON.stringify(doc)],
      );
      await c.query(`update tenant.config_state set published_version = published_version + 1`);
      await c.query('commit');
      return pending;
    });
    // The reconcile of that publish finds no row to delete, so a row written now would stay
    // `building` with no job behind it.
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(res.data.data?.issues).toEqual([{ path: 'fieldId', code: 'not_unique_field' }]);
    expect(await stateRow(CODE_2)).toBeUndefined();
    expect(await builds(CODE_2)).toBe(before);
  }, 30_000);
});
