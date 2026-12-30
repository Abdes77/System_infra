// @vitest-environment node
// Q41.1111 and Q41.1122: the rows of the accounts are read whole, in one form, and by their tenant only.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import {
  type AdsAccountRow,
  lockAccounts,
  readAccount,
  readAccounts,
} from '../../../src/advertising/accounts/rows.ts';
import { lockSettings } from '../../../src/advertising/core/settings.ts';
import { inTx, purgeAll, putAccount, tenant } from '../support.ts';

afterAll(purgeAll);

const ids = (rows: readonly AdsAccountRow[]) => rows.map(({ id }) => id);

describe('readAccount', () => {
  it('answers every column in one form', async () => {
    const db = await tenant();
    const { id } = await putAccount(db, { identityId: 'x1', routes: false });
    await inTx(db, (tx) =>
      tx.query(
        `update tenant.ads_accounts
            set cap_minor = 9007199254740991, spent_archived_minor = 12, payable = false,
                figures_through = '2027-02-09', booked_through = '2027-01-31',
                resume_plan = '{"a":[1]}', cap_reading = '{"baseMinor":-5}', access_error_at = '2027-02-10T12:00:00.5+01:00',
                needs = 'sign_in', needs_who = 'tenant', needs_from = 'getAccount'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      ),
    );
    const row = await readAccount(db, id);
    expect(row).toMatchObject({
      tenantId: db.tenantId,
      id,
      origin: 'connected',
      identityId: 'x1',
      capMinor: Number.MAX_SAFE_INTEGER,
      spentArchivedMinor: 12,
      usable: true,
      payable: false,
      figuresThrough: '2027-02-09',
      bookedThrough: '2027-01-31',
      resumePlan: { a: [1] },
      capReading: { baseMinor: -5 },
      accessErrorAt: '2027-02-10T11:00:00.500Z',
      closedAt: null,
      stoppedAt: null,
      parentExternalId: null,
      needsFrom: 'getAccount',
    });
    expect(row?.createdAt).toMatch(/^\d{4}-\d\d-\d\dT.*Z$/);
    const columns = await withConn('migrator', 'tenant', (c) =>
      c.query<{ name: string }>(
        `select column_name as name from information_schema.columns
          where table_schema = 'tenant' and table_name = 'ads_accounts'`,
      ),
    );
    const camel = (name: string) => name.replace(/_(.)/g, (_, c: string) => c.toUpperCase());
    expect(Object.keys(row as object).sort()).toEqual(columns.map((c) => camel(c.name)).sort());
  });

  it('refuses an amount that is no safe integer', async () => {
    const db = await tenant();
    const { id } = await putAccount(db, { routes: false });
    await inTx(db, (tx) =>
      tx.query(
        `update tenant.ads_accounts set spent_archived_minor = 9007199254740993
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      ),
    );
    await expect(readAccount(db, id)).rejects.toThrow(RangeError);
  });

  it('gives tenant B nothing of tenant A, in no function', async () => {
    const [a, b] = [await tenant(), await tenant()];
    const { id } = await putAccount(a, { routes: false });
    expect(await readAccount(a, id)).not.toBeNull();
    expect(await readAccount(b, id)).toBeNull();
    expect(await readAccounts(b, { closed: true })).toEqual([]);
    expect(await inTx(b, (tx) => lockAccounts(tx, [id]))).toEqual([]);
  });

  it.each(['', 'x', `${newId()}'`, newId()])('answers null for %j', async (id) => {
    expect(await readAccount(await tenant(), id)).toBeNull();
  });
});

describe('readAccounts and lockAccounts', () => {
  it('read in order of id, closed ones only when asked', async () => {
    const db = await tenant();
    const made: string[] = [];
    for (const status of ['active', 'closed', 'lost_access', 'requested'] as const) {
      made.push((await putAccount(db, { status, routes: false })).id);
    }
    const [active, closed, lost, requested] = made as [string, string, string, string];
    expect(ids(await readAccounts(db))).toEqual([active, lost, requested]);
    expect(ids(await readAccounts(db, { closed: false }))).toEqual([active, lost, requested]);
    expect(ids(await readAccounts(db, { closed: true }))).toEqual(made);
    // Whatever the order asked, and an id that is none is left out.
    const asked = [requested, 'x', closed, newId(), active];
    const locked = await inTx(db, async (tx) => {
      await lockSettings(tx);
      return lockAccounts(tx, asked);
    });
    expect(ids(locked)).toEqual([active, closed, requested]);
  });

  it('two that lock the same accounts in opposite orders both end', async () => {
    const db = await tenant();
    const a = await putAccount(db, { routes: false });
    const b = await putAccount(db, { routes: false });
    const both = await Promise.all(
      Array.from({ length: 10 }, (_, n) =>
        inTx(db, (tx) => lockAccounts(tx, n % 2 ? [a.id, b.id] : [b.id, a.id])),
      ),
    );
    for (const rows of both) expect(ids(rows)).toEqual([a.id, b.id]);
  });
});
