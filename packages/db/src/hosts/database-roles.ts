// The login roles of a tenant database, as data (docs/design/part-30.md 2.10, stage 3): what
// `ensureDatabaseRoles` (roles.ts) makes, what the gate of the registry compares a stored
// credential's login with, and what the isolation check (isolation-probe.ts) expects of a role that
// is no app role. A file of its own without an import: the isolation check runs in the staff server,
// whose bundle does not hold the migrator.

export interface DatabaseRole {
  /** The login role, as `erp_client`. */
  name: string;
  /** `role` of its row in `platform.database_credentials`: the name without `erp_`. */
  credential: string;
  /** Which host its URL names, where the host has a pooler. */
  connection: 'direct' | 'pooled';
  /** The role that owns the database and everything in it (`erp_migrator` only). */
  ownsDatabase: boolean;
  /** Sees past row security (`erp_backup` only). */
  bypassRls: boolean;
  /** Every role it is a member of. */
  memberOf: readonly string[];
  /** False when a database may do without it. */
  required: boolean;
  /**
   * What a login may have beside its line once its database has a standby (a row in
   * `platform.database_standbys`); nothing makes or asks for it.
   */
  withStandby?: { replication?: boolean; memberOf?: readonly string[] };
}

const APP_ROLE = { ownsDatabase: false, bypassRls: false, memberOf: [], required: true } as const;

/**
 * Every login role a tenant database needs; a later role is one more line here. Not
 * `erp_finder_import`, which has nothing on a tenant database (docs/contracts/tenancy.md §1.10).
 */
export const DATABASE_ROLES: readonly DatabaseRole[] = [
  {
    ...APP_ROLE,
    name: 'erp_migrator',
    credential: 'migrator',
    connection: 'direct',
    ownsDatabase: true,
    // The fence of a switch-over ends the sessions of the other roles (tools/standby/fence.mjs).
    withStandby: { memberOf: ['pg_signal_backend'] },
  },
  { ...APP_ROLE, name: 'erp_client', credential: 'client', connection: 'pooled' },
  { ...APP_ROLE, name: 'erp_admin', credential: 'admin', connection: 'pooled' },
  // Direct, not pooled: the job workers get their direct address (docs/RUNBOOK.md, "Run the job
  // workers"). Every client and staff process can read its sealed row
  // (`platform_api.dispatch_endpoint`, 3023), so it is sealed under a key ring that only the workers
  // and the operator hold (seal.ts, `ringVariable`).
  { ...APP_ROLE, name: 'erp_dispatch', credential: 'dispatch', connection: 'direct' },
  // The nightly copy (docs/RUNBOOK.md, "Restore a backup or a point in time").
  {
    name: 'erp_backup',
    credential: 'backup',
    connection: 'direct',
    ownsDatabase: false,
    bypassRls: true,
    memberOf: ['pg_read_all_data'],
    required: false,
  },
];

/**
 * `erp_replicator`, which copies a database to its standby (docs/design/part-31.md 2.3) and sees past
 * row security. Apart from `DATABASE_ROLES`, so that no database gets it without a standby: nothing
 * here makes it. Its credential stands in the registry only for a database that has a standby: without a
 * row in `platform.database_standbys` the gate refuses it, with one it compares its login with this line. The rights are those both sides of a pair need
 * (`ROLE_REQUIREMENTS` of tools/standby/roles.mjs), because the sides change places at a switch.
 */
export const REPLICATOR_ROLE: DatabaseRole = {
  name: 'erp_replicator',
  credential: 'replicator',
  connection: 'direct',
  ownsDatabase: false,
  bypassRls: true,
  memberOf: ['pg_create_subscription', 'pg_monitor', 'pg_read_all_data', 'pg_write_all_data'],
  required: false,
  withStandby: { replication: true },
};
