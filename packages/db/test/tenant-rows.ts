// Registry of the frozen isolation test (packages/db/test/contract/sql-isolation.test.ts): one
// row factory per table of schema `tenant`, keyed by table name. The test inserts the rows for
// two tenants and fails on any catalog table without an entry, so the step that adds a tenant
// table adds its factory here.
//
// A factory returns the column values of one new row of the given tenant: `tenant_id`, the
// whole primary key and every column without a default. Ids are fresh on every call. Values
// are JSON; PostgreSQL casts each by its column type (`jsonb_populate_record`), so a uuid or a
// timestamp is a string and a `bytea` is a string like '\\x0102'.
import type { JsonObject } from '../src/contract.ts';

export interface TenantRows {
  row: JsonObject;
  /** Rows the row depends on (foreign keys), inserted before it in this order. */
  parents?: { table: string; row: JsonObject }[];
}
export type TenantRowFactory = (tenantId: string) => TenantRows;

export const tenantRows: Record<string, TenantRowFactory> = {};
