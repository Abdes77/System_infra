// Inputs of the `SECURITY DEFINER` functions that `erp_client` may not execute, keyed
// `<schema>.<function>`, for the attack case of packages/server/test/isolation/
// definer-temp-types.test.ts (finding F-17). That case calls every definer function each app role
// may execute, from the catalog; the client's functions of `platform_api` take their arguments
// from `functions` (platform-api.ts), every other one from here. A definer function without an
// entry fails the case by name.
import { newId } from '@erp/db/id';
import { newTenantId } from '@erp/db/testing';
import { functions } from './platform-api.ts';
import type { DefinerInputs } from './types.ts';

/** The tenant and run of the restore functions' calls: no row of either exists anywhere. */
const NOBODY = newTenantId();
const RUN = newId();
/** The tenant of the deletion functions, without a row in any table; closed first, as they ask for that. */
const CLOSED = newTenantId();
const first = {
  sql: 'select tenant_fn.close_tenant_writes($1::pg_catalog.uuid)',
  params: [CLOSED],
};

const signupCreate = functions.signup_create;
if (!signupCreate) throw new Error('platform-api.ts has no entry for signup_create');

export const definers: DefinerInputs = {
  // erp_admin only: the same arguments as `signup_create`, which it shares `signup_insert` with.
  'platform_api.signup_create_staff': { args: signupCreate.args },
  // erp_admin only since 0102 (finding F-02). The valid call is the one `platform-api.ts` gave it
  // while erp_client could run it: tenant A and a branding that is stored, so the case runs the
  // body to its end (the update finds the row). Every session of the case is rolled back.
  'platform_api.branding_set': {
    args: [
      { type: 'uuid', value: (t) => t.tenantId },
      { type: 'jsonb', value: () => ({ colors: { primary: '#123456' } }) },
    ],
  },
  // erp_admin only (migration 4312): the entries and workspaces of the given persons and companies;
  // both only read.
  'platform_api.revenue_of': {
    args: [
      { type: 'uuid[]', value: (t) => [t.ownerId] },
      { type: 'uuid[]', value: (t) => [t.tenantId] },
    ],
  },
  'platform_api.revenue_workspaces_of': { args: [{ type: 'uuid[]', value: (t) => [t.ownerId] }] },
  // The staff's functions of price lines, erp_admin only (migration 4220): a new line of the world's
  // plan; the others name no line and are refused (PRICE_NOT_FOUND). Every session is rolled back.
  'platform_api.plan_price_add': {
    args: [
      { type: 'uuid', value: () => newId() },
      { type: 'text', value: () => 'isolation' },
      { type: 'text', value: () => 'us' },
      { type: 'boolean', value: () => false },
      { type: 'text', value: () => 'EUR' },
      { type: 'bigint', value: () => 900 },
      { type: 'text', value: () => 'month' },
      { type: 'text', value: () => 'exclusive' },
      { type: 'uuid', value: () => newId() },
    ],
  },
  'platform_api.plan_price_ready': {
    args: [
      { type: 'uuid', value: () => newId() },
      { type: 'text', value: () => 'price_k1' },
    ],
  },
  'platform_api.plan_price_use': { args: [{ type: 'uuid', value: () => newId() }] },
  'platform_api.plan_price_stop': { args: [{ type: 'uuid', value: () => newId() }] },
  'platform_api.plan_price_hold_started': { args: [{ type: 'uuid', value: () => newId() }] },
  // erp_admin only (migration 4567): takes a name no website has from a site nobody has.
  'platform_api.site_domain_give_main': {
    args: [
      { type: 'uuid', value: (t) => t.tenantId },
      { type: 'uuid', value: () => newId() },
      { type: 'text', value: () => 'main.example.test' },
      { type: 'boolean', value: () => false },
    ],
  },
  // erp_admin only, in every tenant database: a tenant with no row anywhere, so nothing is deleted.
  'tenant_fn.purge_tenant': { first, args: [{ type: 'uuid', value: () => CLOSED }] },
  // The batch deletion of part 11 (T11FS01, design 2.10), erp_admin only, in every tenant
  // database: the order reads only the catalog; the batch names a tenant with no row anywhere, a
  // real table and a limit of 1, so nothing is deleted.
  'tenant_fn.purge_order': { args: [] },
  'tenant_fn.purge_tenant_batch': {
    first,
    args: [
      { type: 'uuid', value: () => CLOSED },
      { type: 'text', value: () => 'records' },
      { type: 'int', value: () => 1 },
    ],
  },
  // The record of which role holds the staff rights (T12HS01b, tenant migration 0000), erp_admin only,
  // in every tenant database: no argument, it reads one row.
  'staff_reach.state': { args: [] },
  // Which role worked on which database (T12HS01b, migration 1202), erp_admin only: it writes the
  // caller's own row in the case's rolled-back transaction.
  'platform_api.staff_reach_seen': { args: [{ type: 'text', value: () => 'isolation' }] },
  // The clean-up of the staff tasks (T12HS07a, migration 1207), erp_admin only: no argument; what it
  // ends and deletes comes back with the case's rolled-back transaction.
  'platform_api.staff_tasks_clean': { args: [] },
  // The restore functions of part 38, erp_admin only, in every tenant database: a tenant with no
  // row anywhere and a run of nothing. The page is of that tenant, so the put stores it; the swap
  // names no table, so it changes nothing; every session of the case is rolled back.
  'tenant_fn.restore_stage_put': {
    args: [
      { type: 'uuid', value: () => NOBODY },
      { type: 'uuid', value: () => RUN },
      { type: 'text', value: () => 'records' },
      { type: 'int', value: () => 0 },
      { type: 'text[]', value: () => ['tenant_id', 'id', 'type_id'] },
      { type: 'jsonb', value: () => [{ tenant_id: NOBODY, id: newId(), type_id: newId() }] },
    ],
  },
  'tenant_fn.restore_stage_clear': {
    args: [
      { type: 'uuid', value: () => NOBODY },
      { type: 'uuid', value: () => RUN },
    ],
  },
  // The status of the dated parts of part 11 (T11AS02a), erp_admin only, in every tenant database:
  // no argument; it only reads the registry and the catalog. The parts themselves are made by the
  // owner from TypeScript, with no function in the database.
  'tenant_fn.dated_parts_status': { args: [] },
  // The change feed's expiry (T06A, migration 0600), erp_client and erp_admin: no arguments. It
  // empties only the parts of the two days and hours ahead; every session of the case is rolled
  // back.
  'feed.expire': { args: [] },
  // The writers of the place catalogue (track TLFC, migration 3900), executable by erp_admin alone.
  // `put` and `clean` refuse everybody but the owner (`NOT_ALLOWED`). The release exists nowhere,
  // and `activate` looks for it first, so each call is refused the same way whatever catalogue
  // another test file has in use at that moment.
  'platform_api.finder_catalogue_put': {
    args: [
      { type: 'text', value: () => '2000-01-01.0' },
      { type: 'text', value: () => 'overture' },
      { type: 'text', value: () => 'importing' },
      { type: 'bigint', value: () => 1 },
      { type: 'jsonb', value: () => ({}) },
      { type: 'jsonb', value: () => ({}) },
    ],
  },
  'platform_api.finder_catalogue_activate': {
    args: [
      { type: 'text', value: () => '2000-01-01.0' },
      { type: 'text', value: () => '2000-01-01.0' },
    ],
  },
  'platform_api.finder_catalogue_clean': {
    args: [{ type: 'text', value: () => '2000-01-01.0' }],
  },
  // The identity of this database (migration 3902): erp_admin hears `NOT_ALLOWED`.
  'platform_api.finder_database_id': { args: [] },
  // The writers of the list of businesses taken out of the catalogue (migration 3902), executable by
  // erp_admin alone. The first writes a row in the case's rolled-back transaction; the second finds
  // none.
  'platform_api.finder_removal_add': {
    args: [
      { type: 'uuid', value: () => newId() },
      { type: 'text', value: () => `isolation-${newId()}` },
      { type: 'text', value: () => null },
      { type: 'text', value: () => null },
      { type: 'text', value: () => 'a case of the isolation suite' },
      { type: 'uuid', value: () => NOBODY },
    ],
  },
  'platform_api.finder_removal_take_back': {
    args: [
      { type: 'uuid', value: () => NOBODY },
      { type: 'jsonb', value: () => ({ placeId: 'x', source: null, recordId: null }) },
      { type: 'jsonb', value: () => null },
    ],
  },
  'tenant_fn.restore_swap': {
    args: [
      { type: 'uuid', value: () => NOBODY },
      { type: 'uuid', value: () => RUN },
      { type: 'text[]', value: () => [] },
      { type: 'jsonb', value: () => ({}) },
    ],
  },
  // hosting.enter of migration 3001 (TS6AS05), erp_client and erp_admin, in every tenant database:
  // a fresh tenant with no row, the database id 'main', a read, so nothing is written (the bad
  // values of the case include a write, which inserts a row only where the own id is 'main', and
  // every session of the case is rolled back). Where the own id is not 'main' (database `b` under
  // `pnpm test:split`, once the migration runner writes the own id, TS6AS05a) the valid call ends
  // with DATABASE_MISMATCH in the baseline and in the shadow sessions alike: the case compares
  // outcomes, so that is accepted.
  'hosting.enter': {
    args: [
      { type: 'uuid', value: () => newTenantId() },
      { type: 'text', value: () => 'main' },
      { type: 'boolean', value: () => false },
    ],
  },
  // tenant_fn.close_tenant_writes of migration 1136 (chain F, repairs 22), erp_admin only, in every tenant
  // database: a tenant with no row anywhere; every session of the case is rolled back.
  'tenant_fn.close_tenant_writes': { args: [{ type: 'uuid', value: () => newTenantId() }] },
  // The figures of the job queue (track TS6B, migration 3011), in every tenant database: the first
  // erp_client only, the others erp_admin only. They read; the one write names a failure that
  // exists nowhere.
  'jobs.readiness_figures': { args: [] },
  'jobs.staff_queue_figures': { args: [] },
  'jobs.staff_workers': {
    args: [
      { type: 'float8', value: () => 60 },
      { type: 'timestamptz', value: () => null },
    ],
  },
  'jobs.staff_open_failures': {
    args: [
      { type: 'uuid[]', value: () => [NOBODY] },
      { type: 'timestamptz[]', value: () => ['2026-01-01T00:00:00Z'] },
    ],
  },
  'jobs.staff_failures': {
    args: [
      { type: 'text', value: () => 'open' },
      { type: 'uuid', value: () => NOBODY },
      { type: 'timestamptz', value: () => null },
      { type: 'uuid', value: () => null },
      { type: 'int', value: () => 1 },
    ],
  },
  'jobs.staff_failure': { args: [{ type: 'uuid', value: () => newId() }] },
  'jobs.staff_failure_resolve': {
    args: [
      { type: 'uuid', value: () => newId() },
      { type: 'text', value: () => 'discarded' },
      { type: 'uuid', value: () => NOBODY },
    ],
  },
};
