// K2, part 14 (docs/design/part-14.md section 5, "K2 cases"). Case 1: each admin procedure of
// `money.*` called by a member without `customize` is FORBIDDEN; each `money.*` procedure with its
// feature off is NOT_FOUND, for an admin too; the member procedures answer a plain member
// (`money.context`, and `money.currencies.list` where its feature is on).
//
// The set-up is shared by the steps of part 14 that add procedures (T14ES06, T14ES08, T14ES10):
// they add a row to `ADMIN_ROWS` or `MEMBER_ROWS` (and the feature key to `PART_14_KEYS` when
// it is new), and their own cases below. Two workspaces on the CRM template: `granted`, with every
// key of `PART_14_KEYS` on through an override, and `bare`, with none of them (they are in no
// plan). Each has a default legal entity. The server's test helpers are imported by relative path.
import { withConn } from '@erp/db/testing';
import { ensureDefaultEntity } from '@erp/records/entities';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../../server/src/testing.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  ROLE_NAMES,
  type Workspace,
} from '../../../server/test/procedures/support.ts';

/** The feature keys of part 14 (all start off). */
const PART_14_KEYS = ['money.entities', 'money.currencies'] as const;

/** A workspace of this file and the ids a valid call needs. */
interface K2Workspace extends Workspace {
  entityId: string;
}
interface Row {
  path: string;
  /** The feature key of the procedure (`core` cannot be off). */
  feature: 'core' | (typeof PART_14_KEYS)[number];
  /** A call the admin of the workspace may make (valid in `granted`). */
  input?: (ws: K2Workspace) => unknown;
}

let codes = 0;
/** An entity code no entity of the workspace has yet. */
const freshCode = () => {
  codes += 1;
  return `K2${Date.now().toString(36).toUpperCase().slice(-4)}${codes}`.slice(0, 8);
};

/** The procedures behind `customize` (design 4.3, "admin"). */
const ADMIN_ROWS: Row[] = [
  { path: 'money.entities.list', feature: 'money.entities' },
  {
    path: 'money.entities.create',
    feature: 'money.entities',
    input: () => ({ code: freshCode(), name: 'K2 entity', baseCurrency: 'EUR' }),
  },
  {
    path: 'money.entities.update',
    feature: 'money.entities',
    // The version is read again before each call (`versionOf`).
    input: (ws) => ({ id: ws.entityId, expectedVersion: -1, patch: { legalName: 'K2' } }),
  },
  {
    path: 'money.entities.setArchived',
    feature: 'money.entities',
    input: (ws) => ({ id: ws.entityId, archived: false }),
  },
  {
    path: 'money.entities.setDefault',
    feature: 'money.entities',
    input: (ws) => ({ id: ws.entityId }),
  },
  {
    path: 'money.currencies.set',
    feature: 'money.currencies',
    input: () => ({ codes: ['EUR', 'SEK'] }),
  },
  { path: 'money.rates.list', feature: 'money.currencies' },
  {
    path: 'money.rates.set',
    feature: 'money.currencies',
    input: () => ({ base: 'USD', quote: 'SEK', day: '2026-01-05', rate: '10.5' }),
  },
  {
    path: 'money.rates.remove',
    feature: 'money.currencies',
    // The rate is set again before each call (`inputOf`), so the admin's control call finds it.
    input: () => ({ base: 'EUR', quote: 'NOK', day: '2026-01-05' }),
  },
];

/** The procedures every member may call (design 4.3, "member"). */
const MEMBER_ROWS: Row[] = [
  { path: 'money.context', feature: 'core' },
  { path: 'money.currencies.list', feature: 'money.currencies' },
  { path: 'money.rates.table', feature: 'money.currencies' },
];

const app = testApp();
let granted: K2Workspace;
let bare: K2Workspace;
const seedActor = { userId: null, staffId: null, requestId: 'k2-part-14-seed' };

/** Turns every key of `PART_14_KEYS` on for a tenant, before its first call. */
async function grantAll(tenantId: string): Promise<void> {
  const on = JSON.stringify(Object.fromEntries(PART_14_KEYS.map((k) => [k, true])));
  await withConn('migrator', 'platform', async (c) => {
    for (const key of PART_14_KEYS) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId, on],
    );
  });
}

async function workspace(on: boolean): Promise<K2Workspace> {
  const ws = await crmWorkspace();
  if (on) await grantAll(ws.tenantId);
  const entity = await ensureDefaultEntity(ws.db, seedActor, { name: 'K2 company' });
  return { ...ws, entityId: entity.id };
}

beforeAll(async () => {
  [granted, bare] = await Promise.all([workspace(true), workspace(false)]);
}, 180_000);

/** The input of a row for a workspace, with the entity's current version where one is asked. */
async function inputOf(row: Row, ws: K2Workspace): Promise<unknown> {
  const input = row.input?.(ws);
  if (row.path === 'money.rates.remove' && ws === granted) await rateFor(input);
  if (input && typeof input === 'object' && 'expectedVersion' in input) {
    return { ...input, expectedVersion: await versionOf(ws) };
  }
  return input;
}
/** Stores the manual rate of `key` in `granted` (as its admin), so a remove of it is answered. */
async function rateFor(key: unknown): Promise<void> {
  const res = await answer(
    app
      .as(granted.members.admin.session, granted.host)
      .call('money.rates.set', { ...(key as object), rate: '11' }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
}
/** The stored version of the workspace's entity, read as the migrator in its tenant. */
async function versionOf(ws: K2Workspace): Promise<number> {
  const [row] = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query('select version from tenant.legal_entities where id = $1::uuid', [
      ws.entityId,
    ]);
    await c.query('commit');
    return rows;
  });
  return Number(row?.version ?? 1);
}

const call = async (ws: K2Workspace, m: Member, row: Row) =>
  answer<{ code?: string }>(app.as(m.session, ws.host).call(row.path, await inputOf(row, ws)));

/** The members of a workspace whose roles do not hold `customize`. */
const plainMembers = (ws: K2Workspace): Member[] =>
  ROLE_NAMES.filter((r) => r !== 'admin').map((r) => ws.members[r]);

describe('part 14 K2 case 1: who may call the money procedures', () => {
  it.each(ADMIN_ROWS.map((r) => [r.path, r] as const))(
    'part 14 K2 case 1: %s by a member without customize is FORBIDDEN',
    async (_path, row) => {
      for (const m of plainMembers(granted)) {
        const res = await call(granted, m, row);
        expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(403);
        expect(res.data.code, m.role).toBe('FORBIDDEN');
      }
      // The control: the admin of the same workspace is answered.
      const own = await call(granted, granted.members.admin, row);
      expect(own.status, JSON.stringify(own.data)).toBe(200);
    },
  );

  it.each(
    [...ADMIN_ROWS, ...MEMBER_ROWS]
      .filter((r) => r.feature !== 'core')
      .map((r) => [r.path, r] as const),
  )(
    'part 14 K2 case 1: %s with its feature off is NOT_FOUND, for an admin too',
    async (_path, row) => {
      for (const m of [bare.members.admin, ...plainMembers(bare)]) {
        const res = await call(bare, m, row);
        expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(404);
        expect(res.data.code, m.role).toBe('NOT_FOUND');
      }
    },
  );

  it.each(MEMBER_ROWS.map((r) => [r.path, r] as const))(
    'part 14 K2 case 1: %s answers a plain member where its feature is on (core: on or off)',
    async (_path, row) => {
      // A `core` row is answered in both workspaces; another row in `granted` only (its feature
      // off in `bare` is the NOT_FOUND case above).
      for (const ws of row.feature === 'core' ? [granted, bare] : [granted]) {
        for (const m of plainMembers(ws)) {
          const res = await call(ws, m, row);
          expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(200);
        }
      }
    },
  );

  it('part 14 K2 case 1: money.context answers a plain member names, never a tax number or address', async () => {
    const res = await call(granted, granted.members.viewer, MEMBER_ROWS[0] as Row);
    expect(res.status).toBe(200);
    const entities = (res.data as unknown as { entities: Record<string, unknown>[] }).entities;
    expect(entities.length).toBeGreaterThan(0);
    for (const e of entities) {
      expect(Object.keys(e).sort()).toEqual(
        [
          'archived',
          'baseCurrency',
          'code',
          'fiscalYearStartMonth',
          'id',
          'isDefault',
          'name',
          'timeZone',
        ].sort(),
      );
    }
  });
});
