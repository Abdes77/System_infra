// What the tests of the stored figures and of their cleaning share: rows written as a test needs
// them, and what an account and its figures look like afterwards.
import type { Json, TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { insertSql } from '../../../db/test/contract/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import type { WireFigure } from '../../src/advertising/wire.ts';
import { inTx } from './limits/setup.ts';

/** Inserts a row of the factory of `table` with `over`, and answers the whole row. */
export async function put(
  db: TenantDb,
  table: string,
  over: Record<string, Json> = {},
): Promise<Record<string, Json>> {
  const row = { ...tenantRows[table]?.(db.tenantId).row, ...over } as Record<string, Json>;
  const { text, params } = insertSql(table, row);
  await inTx(db, (tx) => tx.query(text, params));
  return row;
}

/** Opened by us; a tenant has one of these per platform. */
export const MANAGED = { origin: 'managed', connection_id: null };

/** A connected account at Google in USD and UTC, unless `over` says else. */
export async function putAccount(
  db: TenantDb,
  over: Record<string, Json> = {},
): Promise<{ id: string; externalId: string }> {
  const row = await put(db, 'ads_accounts', {
    external_id: newId().slice(-12),
    currency: 'USD',
    time_zone: 'UTC',
    ...over,
  });
  return { id: row.id as string, externalId: row.external_id as string };
}

export const figure = (over: Partial<WireFigure> = {}): WireFigure => ({
  day: '2027-02-09',
  level: 'campaign',
  id: 'c1',
  spendMinor: 700,
  impressions: 900,
  clicks: 14,
  leads: 1.5,
  valueMinor: 0,
  ...over,
});

/** `day level id: spend @start` of every figure of the account, in that order. */
export async function rowsOf(db: TenantDb, accountId: string): Promise<string[]> {
  const rows = await db.read((tx) =>
    tx.query<{ line: string }>(
      `select day::text || ' ' || level || ' ' || external_id || ': ' || spend_minor || ' @'
              || to_char(read_at at time zone 'UTC', 'DD HH24:MI') as line
         from tenant.ads_figures where tenant_id = $1::uuid and account_id = $2::uuid
        order by day, level, external_id`,
      [tx.tenantId, accountId],
    ),
  );
  return rows.map(({ line }) => line);
}

/** `figures_read_at` and `figures_through`. */
export async function readTo(
  db: TenantDb,
  accountId: string,
): Promise<{ readAt: string | null; through: string | null }> {
  const [row] = await db.read((tx) =>
    tx.query<{ at: Date | null; through: string | null }>(
      `select figures_read_at as at, figures_through::text as through
         from tenant.ads_accounts where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, accountId],
    ),
  );
  return { readAt: row?.at?.toISOString() ?? null, through: row?.through ?? null };
}
