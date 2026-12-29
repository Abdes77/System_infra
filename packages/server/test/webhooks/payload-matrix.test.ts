// KC3 (design part 9, section 5, T09E case 6; K2): a webhook never carries a record or a field its
// endpoint's role may not see.
//
// 1. For every role set and every record of the frozen permission matrix, on both storage
//    settings, `record.created` and `record.updated` are made into a payload by the code the job
//    runs (`webhookData`), as a run as a role (`buildServicePolicy`, no user). What it must hold
//    is the oracle's: its `get` cases for the record of the same values that somebody else owns,
//    because a role owns no record. `absent` and `forbidden` there mean no payload at all. The same
//    record read by a user who owns nothing (`buildAccessPolicy(roles, { id: UNKNOWN })`) must
//    say the same. Roles that read only their own records, which the matrix has none of, are held
//    against that user alone.
// 2. For every role of the CRM, and two of a workspace's own, the real job sends what a member
//    with that role reads through `records.get`, or nothing where the member finds nothing.
//
// Prints `KC3 cases=<n> hidden=<n>`: `hidden` counts what a payload showed and should not have.
import type { ConfigObject } from '@erp/config';
import { type Actor, getTenantDb, type Json, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { buildAccessPolicy, buildServicePolicy, type RoleDef } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import {
  type AccessPolicy,
  createRecordStore,
  ForbiddenError,
  type RecordRow,
  type RecordStore,
} from '@erp/records';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  FIELDS,
  type FieldKey,
  matrixCases,
  type Outcome,
  RECORDS,
  type RecordKey,
  roleSets,
  storedValues,
} from '../../../permissions/test/contract/matrix-oracle.ts';
import {
  fieldId,
  OWN,
  STORAGES,
  sampleType,
  UNKNOWN,
} from '../../../permissions/test/contract/support.ts';
import { testApp } from '../../src/testing.ts';
import { webhookBody, webhookData } from '../../src/webhooks/payload.ts';
import {
  AMOUNT,
  DEAL,
  LIMITED_ROLE,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
} from '../procedures/support.ts';
import { signedWith } from './receiver.ts';
import { clearEndpoints, type DeliverBench, deliverBench, deliveriesOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const TOPICS = ['record.created', 'record.updated'] as const;
/** The record of the same values that the matrix's user does not own. */
const THEIRS: Record<RecordKey, RecordKey> = {
  'own todo': 'their todo',
  'own done': 'their done',
  'their todo': 'their todo',
  'their done': 'their done',
};

let cases = 0;
/** What a payload showed and its role may not see. */
const hidden: string[] = [];

/** `data` of a call as the receiver gets it: through the text that is sent. */
const sent = (data: Json | null): { record: RecordRow } | null =>
  data === null
    ? null
    : (JSON.parse(
        webhookBody({ id: newId(), topic: 'record.created', createdAt: new Date() }, data),
      ).data as { record: RecordRow });

describe.each(STORAGES)('the frozen matrix on %s storage', (storage) => {
  const type = sampleType(storage);
  const shared = {} as Record<RecordKey, RecordRow>;
  let tenant: TestTenant;
  let db: TenantDb;

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    for (const record of Object.keys(RECORDS) as RecordKey[]) {
      const { ownerId } = RECORDS[record];
      shared[record] = await insertRawRecord(db, type.id, storedValues(type, record), { ownerId });
    }
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const storeAs = (policy: AccessPolicy, actor: Actor): RecordStore =>
    createRecordStore({ db, schema: sampleSchema(), policy, actor });
  /** What of the record a user reads who owns none; null: nothing. */
  async function readByNobody(roles: RoleDef[], id: string): Promise<RecordRow | null> {
    const actor: Actor = { userId: UNKNOWN, staffId: null, requestId: 'kc3-nobody' };
    const store = storeAs(buildAccessPolicy(roles, { id: UNKNOWN }), actor);
    return store.get(type.id, id).catch((error) => {
      if (error instanceof ForbiddenError) return null;
      throw error;
    });
  }
  /** What the job would send about the record for an endpoint of `roles`. */
  async function payloadFor(roles: RoleDef[], topic: string, id: string): Promise<Json | null> {
    const policy = buildServicePolicy(roles);
    const store = storeAs(policy, { userId: null, staffId: null, requestId: 'kc3-role' });
    const eventId = newId();
    return webhookData(
      db,
      { endpointId: newId(), eventId, topic, typeId: type.id, recordId: id },
      new Date().toISOString(),
      { id: eventId, topic, payload: { typeId: type.id, id, version: 1 } },
      { store, policy },
    );
  }
  /** Compares a payload with the record as it may be seen, and counts what is too much. */
  function check(name: string, got: Json | null, record: RecordRow, visible: RecordRow | null) {
    cases += 1;
    const seen = sent(got);
    if (seen && !visible) hidden.push(`${name}: the record`);
    for (const field of Object.keys(record.values)) {
      const allowed = visible !== null && field in visible.values;
      if (!allowed && JSON.stringify(got)?.includes(field)) hidden.push(`${name}: ${field}`);
    }
    // The sample tenant has no published configuration, so its type has no key.
    const { id, version } = record;
    expect(seen).toEqual(
      visible && { typeId: type.id, typeKey: null, id, version, record: visible },
    );
  }

  const outcomes = new Map<string, Outcome>(
    matrixCases(type)
      .filter((c) => c.action === 'get')
      .map((c) => [c.name, c.expected]),
  );
  const outcomeOf = (set: string, field: FieldKey, record: RecordKey): Outcome => {
    const found = outcomes.get(`${set}: get ${field} of ${THEIRS[record]}`);
    if (found === undefined) throw new Error(`the oracle has no case for ${set}, ${record}`);
    return found;
  };
  /** The record as the oracle says it is shown; null where it says `absent` or `forbidden`. */
  function byOracle(set: string, record: RecordKey): RecordRow | null {
    const row = shared[record];
    const values: RecordRow['values'] = {};
    let refused = 0;
    for (const field of FIELDS) {
      const outcome = outcomeOf(set, field, record);
      if (outcome === 'absent' || outcome === 'forbidden') refused += 1;
      else if (typeof outcome !== 'object' || !('shown' in outcome)) {
        throw new Error(`unexpected outcome ${JSON.stringify(outcome)}`);
      } else if (outcome.shown) {
        const id = fieldId(type, field);
        values[id] = row.values[id] as RecordRow['values'][string];
      }
    }
    if (refused === 0) return { ...row, values };
    if (refused === FIELDS.length) return null;
    throw new Error(`the oracle shows a part of a refused record: ${set}, ${record}`);
  }

  const matrix = Object.entries(roleSets(type)).flatMap(([set, roles]) =>
    (Object.keys(RECORDS) as RecordKey[]).flatMap((record) =>
      TOPICS.map((topic) => ({ name: `${set}: ${topic} of ${record}`, set, roles, record, topic })),
    ),
  );
  it.for(matrix)('$name', async ({ name, set, roles, record, topic }) => {
    const row = shared[record];
    const visible = byOracle(set, record);
    expect(await readByNobody(roles, row.id), 'the oracle and a user without records').toEqual(
      visible,
    );
    check(`${storage}, ${name}`, await payloadFor(roles, topic, row.id), row, visible);
  });

  const ownReader: RoleDef = {
    id: '0190d000-0000-7000-8000-000000000009',
    grants: {},
    rules: { [type.id]: { read: OWN } },
  };
  const { clerk = [] } = roleSets(type);
  const ownSets = {
    'own records only': [ownReader],
    'own records and clerk': [ownReader, ...clerk],
  };
  const own = Object.entries(ownSets).flatMap(([set, roles]) =>
    (Object.keys(RECORDS) as RecordKey[]).map((record) => ({
      name: `${set}: ${record}`,
      roles,
      record,
    })),
  );
  it.for(own)('$name', async ({ name, roles, record }) => {
    const row = shared[record];
    const visible = await readByNobody(roles, row.id);
    // The clerk reads what is `todo`; owning is never true of a role.
    expect(visible !== null).toBe(roles.length > 1 && record.endsWith('todo'));
    check(`${storage}, ${name}`, await payloadFor(roles, TOPICS[1], row.id), row, visible);
  });
});

const QUOTE = objectOf('record_type', 'quote').id;
const LINE = objectOf('record_type', 'quote_line').id;
const lineField = (key: string): string => objectOf('field', key, LINE).id;
const PRICE = lineField('unit_price');
/** A role of the workspace itself: it reads only the deals its holder owns. */
const OWNER_ROLE = '0190f300-0000-7000-8000-00000009e306';
const ownerRole = {
  id: OWNER_ROLE,
  kind: 'role',
  key: 'x_hook_own',
  rev: 1,
  body: { name: { en: 'own' }, grants: {}, rules: { [DEAL]: { read: OWN } } },
} as unknown as ConfigObject;

describe('the job, against records.get of a member with the role', () => {
  let b: DeliverBench;

  beforeAll(async () => {
    b = await deliverBench([ownerRole]);
    const actor = { userId: null, staffId: null, requestId: 'kc3-roles' };
    await setUserRoles(b.db, actor, b.ws.mover.userId, [OWNER_ROLE]);
  }, 60_000);
  afterAll(async () => {
    await clearEndpoints(b.db);
    await b.close();
  }, 30_000);

  // The administrator makes the records, so no other member owns one. `hides`: a field of each
  // record the role must not see; null: the record itself.
  it.for([
    { role: 'admin', roleId: ROLE_IDS.admin, deal: [], line: [] },
    { role: 'sales', roleId: ROLE_IDS.sales, deal: [], line: [] },
    { role: 'viewer', roleId: ROLE_IDS.viewer, deal: [AMOUNT], line: [PRICE] },
    { role: 'limited', roleId: LIMITED_ROLE, deal: [AMOUNT], line: null },
    { role: 'mover', roleId: OWNER_ROLE, deal: null, line: null },
  ] as const)('$role', async ({ role, roleId, deal, line }) => {
    b.receiver.reset();
    await clearEndpoints(b.db);
    await b.endpoint({ roleId, events: [...TOPICS] });
    const money = { amount: 1234567, currency: 'EUR' };
    const made = await b.deals.create(DEAL, {
      values: { [NAME]: 'Before', [STAGE]: 'lead', [AMOUNT]: money },
    });
    await b.deals.update(DEAL, made.id, { expectedVersion: 1, values: { [NAME]: 'After' } });
    const quote = await b.deals.create(QUOTE, { values: {} });
    const sold = await b.deals.create(LINE, {
      values: {
        [lineField('quote')]: quote.id,
        [lineField('product')]: 'Sold',
        [lineField('quantity')]: 1,
        [PRICE]: money,
      },
    });
    await b.run();

    const member = role === 'mover' ? b.ws.mover : b.ws.members[role];
    const client = testApp().as(member.session, b.ws.host);
    for (const { typeId, typeKey, id, hides, topics } of [
      { typeId: DEAL, typeKey: 'deal', id: made.id, hides: deal, topics: [...TOPICS] },
      { typeId: LINE, typeKey: 'quote_line', id: sold.id, hides: line, topics: [TOPICS[0]] },
    ]) {
      cases += 1;
      const read = await client.call('records.get', { typeId, id });
      const visible = read.status === 200 ? (read.data as RecordRow | null) : null;
      // What the member reads is what the case says, so an empty comparison passes nowhere.
      expect(visible === null, `${role} reads ${typeKey}`).toBe(hides === null);
      const calls = b.receiver.received.filter(
        (c) => (c.json as { data: { id: string } }).data.id === id,
      );
      for (const call of calls) {
        if (!visible) hidden.push(`${role}: ${typeKey}`);
        const { data } = call.json as { data: { record: RecordRow } };
        for (const field of Object.keys(data.record.values)) {
          if (visible && !(field in visible.values)) hidden.push(`${role}: ${typeKey} ${field}`);
        }
        for (const field of hides ?? []) expect(call.body).not.toContain(field);
        if ((hides ?? []).length > 0) expect(call.body).not.toContain('1234567');
        else expect(call.body).toContain('1234567');
        expect(signedWith(call, b.receiver.secret)).toBe(true);
        // The values are those of now, also for the event of the first version.
        const { version } = visible as RecordRow;
        expect(data).toEqual({ typeId, typeKey, id, version, record: visible });
      }
      expect(calls.map((c) => (c.json as { type: string }).type).sort()).toEqual(
        visible ? topics : [],
      );
      const ends = (await deliveriesOf(b.db, id)).map((d) => d.lastCode ?? d.status);
      expect(ends).toEqual(topics.map(() => (visible ? 'delivered' : 'not_visible')));
    }
  });
});

it('no payload showed what its role may not see', () => {
  process.stdout.write(`KC3 cases=${cases} hidden=${hidden.length}\n`);
  expect(hidden).toEqual([]);
  expect(cases).toBeGreaterThanOrEqual(150);
});
