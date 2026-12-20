// `records.history` (step T03S03; docs/contracts/records.md §6.13, permissions.md §3.4, §3.9):
// the procedure answers the store's history through the caller's read rule and field modes of
// now, behind the feature key `records.history`, which no plan has. The tenant is the CRM
// template with the role `limited`, which never sees the amount of a deal.
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from './support.ts';

interface Row {
  id: string;
  version: number;
}
interface Entry {
  version: number;
  at: string;
  action: string;
  actor: { userId: string | null; staff: boolean; system: boolean };
  changes: Record<string, [unknown, unknown]>;
}
interface Page {
  entries: Entry[];
  nextCursor?: string;
}
interface Failure {
  code: string;
  data?: { issues?: { path: string; code: string }[] };
}

const app = testApp();
let ws: Workspace;
const as = (m: Member, w: Workspace = ws) => app.as(m.session, w.host);
const money = (amount: number) => ({ amount, currency: 'EUR' });

/** Turns the feature on for a tenant before its first call (the tenant state is cached). */
async function grant(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'records.history',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"records.history": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"records.history": true}'::jsonb`,
      [tenantId],
    );
  });
}

const call = async <T>(m: Member, path: string, input: unknown, w: Workspace = ws) =>
  answer<T>(as(m, w).call(path, input));

beforeAll(async () => {
  ws = await crmWorkspace();
  await grant(ws.tenantId);
});

describe('records.history', () => {
  let deal: Row;

  beforeAll(async () => {
    const admin = ws.members.admin;
    const made = await call<Row>(admin, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'History deal', [STAGE]: 'lead', [AMOUNT]: money(100) },
    });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    deal = made.data;
    const updates = [{ [AMOUNT]: money(200) }, { [NAME]: 'Renamed deal' }, {}];
    for (const [i, values] of updates.entries()) {
      const res = await call<Row>(admin, 'records.update', {
        typeId: DEAL,
        id: deal.id,
        expectedVersion: i + 1,
        values,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    }
  });

  it('gives the admin every version with a visible change, newest first', async () => {
    const res = await call<Page>(ws.members.admin, 'records.history', {
      typeId: DEAL,
      id: deal.id,
    });
    expect(res.status).toBe(200);
    expect(res.data.nextCursor).toBeUndefined();
    expect(res.data.entries.map((e) => [e.version, e.action])).toEqual([
      [3, 'update'],
      [2, 'update'],
      [1, 'create'],
    ]);
    expect(res.data.entries[1]?.changes).toEqual({ [AMOUNT]: [money(100), money(200)] });
    expect(res.data.entries[0]?.actor).toEqual({
      userId: ws.members.admin.userId,
      staff: false,
      system: false,
    });
  });

  it('leaves the hidden amount out of every entry, and the entry that changed only it', async () => {
    const res = await call<Page>(ws.members.limited, 'records.history', {
      typeId: DEAL,
      id: deal.id,
    });
    expect(res.status).toBe(200);
    expect(res.data.entries.map((e) => e.version)).toEqual([3, 1]);
    expect(res.data.entries[0]?.changes).toEqual({ [NAME]: ['History deal', 'Renamed deal'] });
    for (const e of res.data.entries) expect(AMOUNT in e.changes).toBe(false);
    expect(JSON.stringify(res.data)).not.toContain('"amount"');
  });

  it('pages with limit and cursor', async () => {
    const first = await call<Page>(ws.members.limited, 'records.history', {
      typeId: DEAL,
      id: deal.id,
      limit: 1,
    });
    expect(first.data.entries.map((e) => e.version)).toEqual([3]);
    expect(first.data.nextCursor).toEqual(expect.any(String));
    const second = await call<Page>(ws.members.limited, 'records.history', {
      typeId: DEAL,
      id: deal.id,
      limit: 1,
      cursor: first.data.nextCursor,
    });
    expect(second.data).toEqual({ entries: [expect.objectContaining({ version: 1 })] });
  });

  it('refuses a limit outside 1 to 100 and a cursor that is not one', async () => {
    for (const limit of [0, 101]) {
      const res = await call<Failure>(ws.members.admin, 'records.history', {
        typeId: DEAL,
        id: deal.id,
        limit,
      });
      expect(res.status).toBe(422);
      expect(res.data.data?.issues).toEqual([{ path: 'limit', code: 'out_of_range' }]);
    }
    const bad = await call<Failure>(ws.members.admin, 'records.history', {
      typeId: DEAL,
      id: deal.id,
      cursor: 'nonsense',
    });
    expect(bad.status).toBe(422);
    expect(bad.data.data?.issues).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
  });

  it('is NOT_FOUND for an unknown, deleted or foreign record', async () => {
    const admin = ws.members.admin;
    const gone = await call<Row>(admin, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Gone deal', [STAGE]: 'lead' },
    });
    const removed = await call(admin, 'records.remove', {
      typeId: DEAL,
      id: gone.data.id,
      expectedVersion: 1,
    });
    expect(removed.status).toBe(200);
    for (const id of [gone.data.id, '0190f300-0000-7000-8000-00000000ffff', 'not-an-id']) {
      const res = await call<Failure>(admin, 'records.history', { typeId: DEAL, id });
      expect(res.status, id).toBe(404);
      expect(res.data.code).toBe('NOT_FOUND');
    }
    const other = await crmWorkspace();
    await grant(other.tenantId);
    const foreign = await call<Failure>(
      other.members.admin,
      'records.history',
      { typeId: DEAL, id: deal.id },
      other,
    );
    expect(foreign.status).toBe(404);
  });

  it('is not there for a tenant without the feature', async () => {
    const plain = await crmWorkspace();
    const res = await call<Failure>(
      plain.members.admin,
      'records.history',
      { typeId: DEAL, id: deal.id },
      plain,
    );
    expect(res.status).toBe(404);
    expect(res.data.code).toBe('NOT_FOUND');
  });
});
