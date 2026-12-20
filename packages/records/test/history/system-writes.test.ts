// The history of the system writes of the delete rules (step T03S07; design part 03, D3, D9 and
// section 4.2, "System writes"): each write `applyDeleteRules` makes for a pointing record has
// exactly one history row whose `cause` names the deleted record, one audit row and one event,
// all with the system actor, on both storage settings. `store.history` shows the entry as a
// system write with its cause.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRecordStore, type RecordStore } from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import {
  asOwner,
  byId,
  drainRules,
  fieldOf,
  ruleSchema,
  STORAGES,
  typeIn,
} from '../links/delete-rules-fixture.ts';

const USER = newId();
const REQUEST = 'records.links.apply:history-test';

interface Version {
  version: number;
  action: string;
  changes: Record<string, unknown>;
  cause: unknown;
  actor_user_id: string | null;
  actor_staff_id: string | null;
}
interface Audit {
  action: string;
  actor_user_id: string | null;
  actor_staff_id: string | null;
  request_id: string;
  detail: Record<string, unknown>;
}
interface Event {
  topic: string;
  payload: Record<string, unknown>;
}

describe.each(STORAGES)('history of the system writes on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  const schema = ruleSchema();
  const type = typeIn(schema, storage);
  const target = typeIn(schema, 'json');

  const store = (): RecordStore =>
    createRecordStore({
      db,
      schema,
      policy: systemPolicy(),
      actor: { userId: USER, staffId: null, requestId: 'test.system-writes' },
    });
  const versionsOf = (id: string) =>
    asOwner<Version>(
      tenant,
      `select version, action, changes, cause, actor_user_id::text, actor_staff_id::text
       from tenant.record_versions where record_id = $1::uuid order by version`,
      [id],
    );
  const auditsOf = (id: string) =>
    asOwner<Audit>(
      tenant,
      `select action, actor_user_id::text, actor_staff_id::text, request_id, detail
       from tenant.audit_log where object_id = $1 order by at, (detail->>'version')::int`,
      [id],
    );
  const eventsOf = (id: string) =>
    asOwner<Event>(
      tenant,
      `select topic, payload from tenant.outbox where payload->>'id' = $1 order by created_at`,
      [id],
    );

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('a clear writes one history row with cause link, one audit row and one event', async () => {
    const s = store();
    const t = (await s.create(target.id, { values: byId(target, { text: 't' }) })).id;
    const kept = newId();
    const pointer = (
      await s.create(type.id, { values: byId(type, { reference: t, many: [kept, t] }) })
    ).id;
    await s.remove(target.id, t, { expectedVersion: 1 });
    await drainRules(db, schema, { typeId: target.id, id: t }, { requestId: REQUEST });

    const cause = { kind: 'link', typeId: target.id, recordId: t };
    const changes = {
      [fieldOf(type, 'reference')]: [t, null],
      [fieldOf(type, 'many')]: [[kept, t], [kept]],
    };
    const versions = await versionsOf(pointer);
    expect(versions.map((v) => [v.version, v.action])).toEqual([
      [1, 'create'],
      [2, 'update'],
    ]);
    expect(versions[1]).toEqual({
      version: 2,
      action: 'update',
      changes,
      cause,
      actor_user_id: null,
      actor_staff_id: null,
    });
    const audits = (await auditsOf(pointer)).filter((a) => a.request_id === REQUEST);
    expect(audits).toEqual([
      {
        action: 'record.update',
        actor_user_id: null,
        actor_staff_id: null,
        request_id: REQUEST,
        detail: { typeId: type.id, version: 2, changes },
      },
    ]);
    const events = (await eventsOf(pointer)).filter((e) => e.topic !== 'record.created');
    expect(events).toEqual([
      { topic: 'record.updated', payload: { typeId: type.id, id: pointer, version: 2 } },
    ]);
    // Read back through the store: a system entry with its cause.
    const page = await s.history(type.id, pointer);
    expect(page.entries[0]).toMatchObject({
      version: 2,
      action: 'update',
      actor: { userId: null, staff: false, system: true },
      cause,
      changes,
    });
  });

  it('a cascade writes one history row with cause link, one audit row and one event', async () => {
    const s = store();
    const t = (await s.create(target.id, { values: byId(target, { text: 't' }) })).id;
    const pointer = (await s.create(type.id, { values: byId(type, { owner: t }) })).id;
    await s.remove(target.id, t, { expectedVersion: 1 });
    await drainRules(db, schema, { typeId: target.id, id: t }, { requestId: REQUEST });

    const versions = await versionsOf(pointer);
    expect(versions).toEqual([
      expect.objectContaining({ version: 1, action: 'create' }),
      {
        version: 2,
        action: 'delete',
        changes: {},
        cause: { kind: 'link', typeId: target.id, recordId: t },
        actor_user_id: null,
        actor_staff_id: null,
      },
    ]);
    const audits = (await auditsOf(pointer)).filter((a) => a.request_id === REQUEST);
    expect(audits).toEqual([
      {
        action: 'record.delete',
        actor_user_id: null,
        actor_staff_id: null,
        request_id: REQUEST,
        detail: { typeId: type.id, version: 2, changes: {} },
      },
    ]);
    const events = (await eventsOf(pointer)).filter((e) => e.topic !== 'record.created');
    expect(events).toEqual([
      { topic: 'record.deleted', payload: { typeId: type.id, id: pointer, version: 2 } },
    ]);
  });

  it('a second run writes no history, audit or event', async () => {
    const s = store();
    const t = (await s.create(target.id, { values: byId(target, { text: 't' }) })).id;
    const pointer = (await s.create(type.id, { values: byId(type, { reference: t }) })).id;
    await s.remove(target.id, t, { expectedVersion: 1 });
    await drainRules(db, schema, { typeId: target.id, id: t }, { requestId: REQUEST });
    const counts = async () => ({
      versions: (await versionsOf(pointer)).length,
      audits: (await auditsOf(pointer)).length,
      events: (await eventsOf(pointer)).length,
    });
    const before = await counts();
    expect(before).toEqual({ versions: 2, audits: 2, events: 2 });
    await drainRules(db, schema, { typeId: target.id, id: t }, { requestId: REQUEST });
    expect(await counts()).toEqual(before);
  });
});
