// The ledger's rights of the CRM template's roles (step T18LS17; docs/design/part-18.md D12, 4.2),
// asked through real sessions: `admin` and `finance` list, create and change drafts and hold the
// named action `post` on entries; a posted entry and its lines are theirs to read and not to change
// or remove; `sales` and `viewer` reach no ledger record, count, label, search hit or export; and
// `finance` reaches nothing else.

import { loadAccess, resetLoaderCaches } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { createRecordStore, type RecordStore } from '@erp/records';
import { ensureDefaultEntity } from '@erp/records/entities';
import { insertRawRecord } from '@erp/records/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  objectOf,
  ROLE_IDS,
  type Workspace,
} from '../procedures/support.ts';

const KEYS = ['ledger.core', 'records.search', 'records.csv', 'records.history'] as const;
const LEDGER = [
  'ledger_account',
  'ledger_entry',
  'ledger_line',
  'ledger_cost_center',
  'ledger_project',
] as const;
type LedgerKey = (typeof LEDGER)[number];
const typeId = (key: string) => objectOf('record_type', key).id;
const fieldId = (type: string, key: string) => objectOf('field', key, typeId(type)).id;
const FINANCE = objectOf('role', 'finance').id;
const seedActor = { userId: null, staffId: null, requestId: 'test.ledger-roles' };
const app = testApp();

/** A word no other record of this tenant holds, so a search for it finds only the ledger's. */
const MARK = 'quillwort';
const sek = (amount: number) => ({ amount, currency: 'SEK' });

let ws: Workspace;
let finance: Member;
let entity = '';
let bank = '';
let sales = '';
/** A draft and a posted entry, each with its two lines. */
let draft: { entry: string; lines: string[] };
let posted: { entry: string; lines: string[] };

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}

/** Values by field key as the procedures take them. */
const byId = (type: LedgerKey, values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldId(type, k), v]));

const call = (who: Member, path: string, input?: unknown) =>
  answer<Record<string, unknown>>(app.as(who.session, ws.host).call(path, input));
const ok = async <T>(who: Member, path: string, input?: unknown): Promise<T> => {
  const res = await call(who, path, input);
  expect([res.status, path, res.data.code]).toEqual([200, path, undefined]);
  return res.data as T;
};
const refusal = async (who: Member, path: string, input?: unknown) => {
  const res = await call(who, path, input);
  return [res.status, res.data.code];
};

const create = (who: Member, type: LedgerKey, values: Record<string, unknown>) =>
  ok<Row>(who, 'records.create', { typeId: typeId(type), values: byId(type, values) });

async function entryWithLines(who: Member, description: string) {
  const entry = await create(who, 'ledger_entry', { legal_entity: entity, description });
  const debit = await create(who, 'ledger_line', {
    entry: entry.id,
    position: 1,
    account: bank,
    description,
    debit: sek(500),
  });
  const credit = await create(who, 'ledger_line', {
    entry: entry.id,
    position: 2,
    account: sales,
    description,
    credit: sek(500),
  });
  return { entry: entry.id, lines: [debit.id, credit.id] };
}

/**
 * Posts a balanced draft of SEK as the database takes it: the system columns of the lines and the
 * entry's currency, then the change of status. The posting procedure is a later step.
 */
const post = (entryId: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    await c.query(`select set_config('erp.document_write', 'on', true)`);
    // The entity posts in the accounts' pack.
    await c.query(
      `insert into tenant.country_pack_entities
         (tenant_id, legal_entity_id, pack_id, pack_version)
       values ($1::uuid, $2::uuid, 'se', '2026-01-01')`,
      [ws.tenantId, entity],
    );
    await c.query(
      `update tenant.rt_ledger_entry set currency = 'SEK', total = 500, total_currency = 'SEK'
        where id = $1::uuid`,
      [entryId],
    );
    await c.query(
      `update tenant.rt_ledger_line l
          set posted = true, legal_entity_id = e.legal_entity_id, entry_date = e.entry_date,
              entry_kind = e.kind, entry_number = 'JE-2026-000001',
              balance = coalesce(l.debit, 0) - coalesce(l.credit, 0), balance_currency = 'SEK'
         from tenant.rt_ledger_entry e
        where e.id = $1::uuid and l.entry_id = e.id`,
      [entryId],
    );
    await c.query(
      `update tenant.rt_ledger_entry
          set status = 'posted', number = 'JE-2026-000001', posted_at = now()
        where id = $1::uuid`,
      [entryId],
    );
    await c.query('commit');
  });

/** What a member's own session is given: published schema and the policy of its roles. */
const accessOf = (who: Member) =>
  loadAccess({
    tenantId: ws.tenantId,
    user: { id: who.userId },
    features: ['core', ...KEYS],
    roles: createRoleCache({ ttlMs: 0 }),
  });

/** The record store of that session. */
async function storeOf(who: Member): Promise<RecordStore> {
  const access = await accessOf(who);
  return createRecordStore({
    db: getTenantDb(ws.tenantId),
    schema: access.schema,
    policy: access.policy,
    actor: { userId: who.userId, staffId: null, requestId: 'test.ledger-roles' },
  });
}

beforeAll(async () => {
  resetLoaderCaches();
  ws = await crmWorkspace();
  const on = JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, true])));
  await withConn('migrator', 'platform', async (c) => {
    for (const key of KEYS) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [ws.tenantId, on],
    );
  });
  // The mover has made no call yet, so no role of it is kept anywhere.
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [FINANCE]);
  finance = ws.mover;
  entity = (await ensureDefaultEntity(ws.db, seedActor, { name: 'Books' })).id;

  // Accounts are written without the store: nothing fills the pack yet.
  const { schema } = await accessOf(ws.members.admin);
  const account = async (number: string, kind: string, reportLine: string) =>
    (
      await insertRawRecord(
        ws.db,
        typeId('ledger_account'),
        byId('ledger_account', {
          number,
          name: `${MARK} ${number}`,
          kind,
          report_line: reportLine,
          pack: 'se',
        }) as never,
        { schema, id: newId() },
      )
    ).id;
  bank = await account('1930', 'asset', 'bs.assets.cash');
  sales = await account('3001', 'income', 'pl.revenue');
  draft = await entryWithLines(ws.members.admin, `${MARK} draft`);
  posted = await entryWithLines(ws.members.admin, `${MARK} posted`);
  await post(posted.entry);
}, 180_000);

const holders = () =>
  [
    ['admin', ws.members.admin],
    ['finance', finance],
  ] as const;
const others = () =>
  [
    ['sales', ws.members.sales],
    ['viewer', ws.members.viewer],
  ] as const;
const recordOf = (key: LedgerKey): string =>
  ({
    ledger_account: bank,
    ledger_entry: draft.entry,
    ledger_line: draft.lines[0] as string,
    ledger_cost_center: newId(),
    ledger_project: newId(),
  })[key];

describe('admin and finance', () => {
  it('list the five types, with no field hidden or read-only', async () => {
    for (const [role, who] of holders()) {
      const { policy } = await accessOf(who);
      for (const key of LEDGER) {
        await ok(who, 'records.list', { typeId: typeId(key) });
        expect(policy.types[typeId(key)], `${role} ${key}`).toMatchObject({
          hidden: [],
          readonly: [],
        });
      }
      const listed = await ok<{ rows: Row[] }>(who, 'records.list', {
        typeId: typeId('ledger_entry'),
      });
      expect(
        listed.rows.map((r) => r.id),
        role,
      ).toEqual(expect.arrayContaining([draft.entry, posted.entry]));
    }
  });

  it.each(['admin', 'finance'] as const)(
    'create, change and remove a draft, its lines, a cost centre and a project: %s',
    async (role) => {
      const who = role === 'admin' ? ws.members.admin : finance;
      const made = await entryWithLines(who, `Made by ${role}`);
      const removals: [LedgerKey, string][] = [
        ['ledger_line', made.lines[1] as string],
        ['ledger_entry', made.entry],
      ];
      const changes: [LedgerKey, string, Record<string, unknown>][] = [
        ['ledger_entry', made.entry, { reference: 'R-1' }],
        ['ledger_line', made.lines[0] as string, { description: 'Changed' }],
      ];
      for (const [type, name] of [
        ['ledger_cost_center', 'Centre'],
        ['ledger_project', 'Project'],
      ] as const) {
        const one = await create(who, type, { name: `${name} of ${role}`, code: `C-${role}` });
        changes.push([type, one.id, { name: 'Renamed' }]);
        removals.push([type, one.id]);
      }
      changes.push(['ledger_account', bank, { note: `Seen by ${role}` }]);
      for (const [type, id, values] of changes) {
        const was = await ok<Row>(who, 'records.get', { typeId: typeId(type), id });
        const now = await ok<Row>(who, 'records.update', {
          typeId: typeId(type),
          id,
          expectedVersion: was.version,
          values: byId(type, values),
        });
        expect(now.values, `${role} ${type}`).toMatchObject(byId(type, values));
      }
      for (const [type, id] of removals) {
        const was = await ok<Row>(who, 'records.get', { typeId: typeId(type), id });
        await ok(who, 'records.remove', {
          typeId: typeId(type),
          id,
          expectedVersion: was.version,
        });
      }
      // The account is in use, so only the right to remove one is asked for.
      const store = await storeOf(who);
      expect(await store.allows(typeId('ledger_account'), 'delete', bank), role).toBe(true);
    },
  );

  it('may post an entry, and change or remove only what is not posted', async () => {
    for (const [role, who] of holders()) {
      const store = await storeOf(who);
      const entry = typeId('ledger_entry');
      const line = typeId('ledger_line');
      expect(await store.allows(entry, 'post'), role).toBe(true);
      expect(await store.allows(entry, 'post', draft.entry), role).toBe(true);
      // The action is for entries only.
      expect(await store.allows(line, 'post', draft.lines[0]), role).toBe(false);
      for (const action of ['update', 'delete']) {
        expect(await store.allows(entry, action, draft.entry), `${role} ${action}`).toBe(true);
        expect(await store.allows(line, action, draft.lines[0]), `${role} ${action}`).toBe(true);
        expect(await store.allows(entry, action, posted.entry), `${role} ${action}`).toBe(false);
        expect(await store.allows(line, action, posted.lines[0]), `${role} ${action}`).toBe(false);
      }
      for (const [type, id] of [
        ['ledger_entry', posted.entry],
        ['ledger_line', posted.lines[0] as string],
      ] as const) {
        const was = await ok<Row>(who, 'records.get', { typeId: typeId(type), id });
        const target = { typeId: typeId(type), id, expectedVersion: was.version };
        const values = byId(type, { description: 'Rewritten' });
        expect(await refusal(who, 'records.update', { ...target, values }), role).toEqual([
          403,
          'FORBIDDEN',
        ]);
        expect(await refusal(who, 'records.remove', target), role).toEqual([403, 'FORBIDDEN']);
      }
    }
  });
});

describe('sales and viewer', () => {
  it.each(['sales', 'viewer'] as const)(
    'are refused on each of the five types, for every read and write: %s, post on entries',
    async (role) => {
      const store = await storeOf(ws.members[role]);
      expect(await store.allows(typeId('ledger_entry'), 'post', draft.entry), role).toBe(false);
      expect(await store.allows(typeId('ledger_entry'), 'post', posted.entry), role).toBe(false);
    },
  );

  it.each(
    (['sales', 'viewer'] as const).flatMap((role) => LEDGER.map((key) => [role, key] as const)),
  )(
    'are refused on each of the five types, for every read and write: %s, %s',
    async (role, key) => {
      const who = ws.members[role];
      const store = await storeOf(who);
      const t = typeId(key);
      const id = recordOf(key);
      for (const action of ['read', 'create', 'update', 'delete', 'export', 'post']) {
        expect(await store.allows(t, action), `${role} ${key} ${action}`).toBe(false);
      }
      const attempts: [string, unknown][] = [
        ['records.list', { typeId: t }],
        ['records.get', { typeId: t, id }],
        ['records.totals', { typeId: t, measures: [] }],
        ['records.create', { typeId: t, values: {} }],
        ['records.exportCsv', { typeId: t }],
      ];
      for (const [path, input] of attempts) {
        expect(await refusal(who, path, input), `${role} ${key} ${path}`).toEqual([
          403,
          'FORBIDDEN',
        ]);
      }
      // A record the caller may not read is not there to change or remove.
      for (const path of ['records.update', 'records.remove']) {
        const input = { typeId: t, id, expectedVersion: 1, values: {} };
        expect(await refusal(who, path, input), `${role} ${key} ${path}`).toEqual([
          404,
          'NOT_FOUND',
        ]);
      }
      // Labels answer for the ids the caller may read, so here for none.
      const labels = await ok(who, 'records.labels', { typeId: t, ids: [id] });
      expect(labels, `${role} ${key} labels`).toEqual({});
      const history = await call(who, 'records.history', { typeId: t, id });
      expect([403, 404], `${role} ${key} history`).toContain(history.status);
    },
  );

  it('see the types in no list of readable types and find nothing of the ledger', async () => {
    const ids = LEDGER.map(typeId);
    type Resolved = { config: { recordTypes: { id: string }[] } };
    const listed = async (who: Member) =>
      (await ok<Resolved>(who, 'config.resolved')).config.recordTypes.map((t) => t.id);
    for (const [role, who] of others()) {
      expect(
        (await listed(who)).filter((id) => ids.includes(id)),
        role,
      ).toEqual([]);
      const found = await ok<{ rows: unknown[] }>(who, 'records.search', { query: MARK });
      expect(found.rows, role).toEqual([]);
    }
    // The same questions do answer for a holder, so the emptiness above says something.
    const named = await ok(finance, 'records.labels', {
      typeId: typeId('ledger_account'),
      ids: [bank],
    });
    expect(named).toEqual({ [bank]: `${MARK} 1930` });
    for (const [role, who] of holders()) {
      expect(await listed(who), role).toEqual(expect.arrayContaining(ids));
      const found = await ok<{ rows: unknown[] }>(who, 'records.search', { query: MARK });
      expect(found.rows.length, role).toBeGreaterThan(0);
    }
  });
});

describe('finance beside the ledger', () => {
  it('holds no grant and no type besides the five', async () => {
    const access = await accessOf(finance);
    expect(access.config.heldRoleIds).toEqual([FINANCE]);
    expect(access.config.heldRoleIds).not.toContain(ROLE_IDS.admin);
    expect(Object.values(access.config.grants).filter(Boolean)).toEqual([]);
    expect(access.config.recordTypes.map((t) => t.id).sort()).toEqual(LEDGER.map(typeId).sort());
    expect(await refusal(finance, 'records.list', { typeId: DEAL })).toEqual([403, 'FORBIDDEN']);
    expect(await refusal(finance, 'records.create', { typeId: DEAL, values: {} })).toEqual([
      403,
      'FORBIDDEN',
    ]);
  });
});
