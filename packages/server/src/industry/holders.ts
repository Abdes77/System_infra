// Who holds a role (docs/design/part-48.md D5, Q48.807). A version of the configuration can give a
// role more rights, or bring one back that was gone; whoever has it then gets what nobody gave them.
// `assignedRolesOf` is the one list of the places where a role is in somebody's hands, and nobody
// else asks the tables for that. A new column with role ids gets a line here:
// `packages/server/test/industry/held.test.ts` reads the catalog of the database and names one that
// has none.
import {
  type ConfigStack,
  type EffectiveConfig,
  effectiveConfig,
  installRoleIssues,
} from '@erp/config';
import type { SqlRunner, ValidationIssue } from '@erp/db';
import { USABLE as WORKING_KEY } from '../api-keys/store.ts';

export type RolePlace =
  | 'member'
  | 'api_key'
  | 'webhook'
  | 'portal'
  | 'directory'
  | 'sign_on'
  | 'workflow'
  | 'run';

export interface AssignedRole {
  roleId: string;
  place: RolePlace;
}

/** The columns of schema `tenant` that `assignedRolesOf` reads, as `<table>.<column>`. */
export const HOLDING_COLUMNS: Readonly<Record<string, Exclude<RolePlace, 'workflow'>>> = {
  'user_roles.role_id': 'member',
  'api_keys.role_id': 'api_key',
  'webhook_endpoints.role_id': 'webhook',
  'portal_users.role_ids': 'portal',
  'portal_links.role_id': 'portal',
  'directory_group_map.target_id': 'directory',
  'sso_connections.default_role_ids': 'sign_on',
  'workflow_runs.principal_role_id': 'run',
};

/**
 * The columns of schema `tenant` with role ids that give nobody a right, each with its reason. Two
 * more places stand in the platform's database and are no holders either:
 * - an open invitation (`auth.invitation.role`): whoever made it is judged again when it is accepted,
 *   by the configuration of that moment (`../auth/instance.ts`, `inviterCovers`);
 * - `platform.script_versions.role_id`: no script runs as a role today. Whoever builds that adds it.
 */
export const HOLDS_NOTHING: Readonly<Record<string, string>> = {
  'offline_settings.role_ids': 'says who may work offline and gives no record',
};

/**
 * One row per role and place. Of the keys those that still work count, and of the public links those
 * that still open. A webhook counts in every state, since a paused one goes on with that role when it
 * is started again, and so do a connection that is a draft and a portal user who is disabled. A run
 * that waits goes on with the role it started with.
 */
const ASSIGNED = `
  select 'member' as place, role_id from tenant.user_roles where tenant_id = $1::uuid
  union
  select 'api_key', role_id from tenant.api_keys where tenant_id = $1::uuid and ${WORKING_KEY}
  union
  select 'webhook', role_id from tenant.webhook_endpoints where tenant_id = $1::uuid
  union
  select 'portal', unnest(role_ids) from tenant.portal_users where tenant_id = $1::uuid
  union
  select 'portal', role_id from tenant.portal_links
   where tenant_id = $1::uuid and revoked_at is null and expires_at > now()
  union
  select 'directory', target_id from tenant.directory_group_map
   where tenant_id = $1::uuid and target_kind = 'role'
  union
  select 'sign_on', unnest(default_role_ids) from tenant.sso_connections where tenant_id = $1::uuid
  union
  select 'run', principal_role_id from tenant.workflow_runs
   where tenant_id = $1::uuid and principal_role_id is not null
     and status in ('running', 'waiting', 'paused')`;

/**
 * Every role that is in somebody's hands, with the place; also a role that is not live. `published` is
 * the published stack: its live workflows that run as a role hold that role.
 */
export async function assignedRolesOf(
  tx: SqlRunner & { readonly tenantId: string },
  published: ConfigStack | EffectiveConfig,
): Promise<AssignedRole[]> {
  const rows = await tx.query<{ place: RolePlace; role_id: string }>(
    `select a.place, a.role_id::text as role_id from (${ASSIGNED}) a order by a.role_id, a.place`,
    [tx.tenantId],
  );
  const { objects } = 'objects' in published ? published : effectiveConfig(published);
  const services = objects.flatMap((o) =>
    o.kind === 'workflow' && o.body.runAs?.kind === 'role' ? [o.body.runAs.roleId] : [],
  );
  return [
    ...rows.map((row): AssignedRole => ({ roleId: row.role_id, place: row.place })),
    ...[...new Set(services)].map((roleId): AssignedRole => ({ roleId, place: 'workflow' })),
  ];
}

/** The roles that a version makes live and that are not live before it. */
export function broughtRoles(before: EffectiveConfig, after: EffectiveConfig): Set<string> {
  const live = ({ objects }: EffectiveConfig) =>
    objects.flatMap((o) => (o.kind === 'role' ? [o.id] : []));
  const was = new Set(live(before));
  return new Set(live(after).filter((id) => !was.has(id)));
}

/** A role that comes back while something other than a member still names it, with the places. */
export interface StillAssigned {
  roleId: string;
  places: RolePlace[];
}

export interface HeldRolesInput {
  before: EffectiveConfig;
  after: EffectiveConfig;
  /** `assignedRolesOf`, by `before`. */
  assigned: readonly AssignedRole[];
  /** `broughtRoles(before, after)`. */
  brought: ReadonlySet<string>;
  /** The roles the acting person holds; null: nobody's change is refused for what it widens. */
  heldRoleIds: readonly string[] | null;
  /**
   * Whether whoever asks covers this role as `after` has it (`Delegation.uncovered`); null: the change
   * is told where a role comes back, and not refused.
   */
  covers: ((roleId: string) => boolean) | null;
}

export interface HeldRoles {
  /** The roles in somebody's hands that the change alters, but for what it says of its own new types. */
  widened: string[];
  stillAssigned: StillAssigned[];
  /** Why the change of an acting person is refused. */
  issues: ValidationIssue[];
}

/**
 * What a change does to roles that are in somebody's hands. An acting person's change is refused for a
 * role it makes give more than that person may give (`exceeds_own_rights`, by `installRoleIssues`) and
 * for one that comes back while a key, an address or the like still names it and that the person does
 * not cover (`role_still_assigned`, with the places). What members still hold of a role that comes back
 * is not judged: it is taken off before (`retireDeadAssignments`).
 */
export function heldRoles({
  before,
  after,
  assigned,
  brought,
  heldRoleIds,
  covers,
}: HeldRolesInput): HeldRoles {
  const placesOf = new Map<string, RolePlace[]>();
  for (const { roleId, place } of assigned) {
    placesOf.set(roleId, [...(placesOf.get(roleId) ?? []), place]);
  }
  const assignedRoleIds = [...placesOf.keys()];
  const changedFor = (held: readonly string[] | null) =>
    installRoleIssues(before, after, { heldRoleIds: held, assignedRoleIds });
  const stillAssigned = assignedRoleIds
    .filter((id) => brought.has(id))
    .sort()
    .map((roleId) => ({
      roleId,
      places: (placesOf.get(roleId) ?? []).filter((place) => place !== 'member'),
    }))
    .filter(({ places }) => places.length > 0);
  const issues: ValidationIssue[] = [];
  for (const { roleId, places } of stillAssigned) {
    if (covers === null || covers(roleId)) continue;
    issues.push({
      ...{ path: `objects.${roleId}`, code: 'role_still_assigned' },
      message: places.join(', '),
    });
  }
  if (heldRoleIds !== null) issues.push(...changedFor(heldRoleIds));
  const widened = changedFor(null).map(({ path }) => path.slice('objects.'.length));
  return { widened, stillAssigned, issues };
}
