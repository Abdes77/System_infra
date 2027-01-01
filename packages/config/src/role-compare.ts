// A role's definition as a policy takes it, and whether it changed between two stacks (design part
// 12, 2.12; configuration.md §3.6): the `RoleDef` of a live role with its tag rules expanded with
// the schema of the stack it is live in, and the comparison of two such definitions. The publish
// and upgrade checks of workflows (`roleDiffers` of `@erp/server`) and later readers use this one
// helper, so a tag rule, or a tag added to or removed from a field, that widens or narrows a role
// counts as a change of that role. Pure and browser-safe.
import type { RoleDef } from '@erp/permissions';
import type { SchemaView } from '@erp/records/model';
import { canonicalJson } from '@erp/workflow/canonical';
import type { ConfigStack, EffectiveConfig, LiveObject } from './contract.ts';
import {
  effectiveConfig,
  expandRoles,
  rolesOf,
  storedRoleDef,
  toSchemaView,
} from './format/stack.ts';
import { isMemberRole, isPortalRole } from './portal.ts';

/** A stack, or its effective configuration (`effectiveConfig` of it). */
export type RoleSource = ConfigStack | EffectiveConfig;

/**
 * The schemas of the two sides of `roleDefChanged`, for a caller that has them already: each must
 * give `toSchemaView` of its own side. Asked only when a role carries a tag rule.
 */
export interface RoleSchemas {
  before?: (() => SchemaView) | undefined;
  after?: (() => SchemaView) | undefined;
}

const effectiveOf = (source: RoleSource): EffectiveConfig =>
  'objects' in source ? source : effectiveConfig(source);

/**
 * The `RoleDef` of a live role object, its tag rules expanded with `schemaOf`, which must give the
 * schema (`toSchemaView`) of the stack the role is live in.
 */
export function liveRoleDef(role: LiveObject<'role'>, schemaOf: () => SchemaView): RoleDef {
  return expandRoles([storedRoleDef(role.id, role.body)], schemaOf)[0] as RoleDef;
}

/**
 * The `RoleDef` of the live role `roleId` of a stack, its tag rules expanded with the schema of
 * that stack (`rolesOf`); undefined when no live role has that id. A role of either audience: this
 * compares and judges roles (the delegation rule) and builds no policy for a holder.
 */
export function expandedRoleDef(
  source: RoleSource,
  roleId: string,
  schemaOf?: () => SchemaView,
): RoleDef | undefined {
  const effective = effectiveOf(source);
  return rolesOf(effective, [roleId], schemaOf ?? (() => toSchemaView(effective)), 'any')[0];
}

/** Who may hold the live role `roleId` of a side; undefined when it is not live there. */
export function roleAudienceIn(
  side: EffectiveConfig,
  roleId: string,
): 'members' | 'portal' | 'nobody' | undefined {
  const role = side.objects.find((o) => o.kind === 'role' && o.id === roleId);
  if (role?.kind !== 'role') return undefined;
  if (isPortalRole(role.body)) return 'portal';
  return isMemberRole(role.body) ? 'members' : 'nobody';
}

/**
 * Whether the role `roleId` gives something else in `after` than in `before`: its expanded
 * `RoleDef`s (each side expanded with its own schema) differ as canonical JSON, or other people may
 * hold it (its audience): the same rules mean something else for a portal user than for a member.
 * A role live on one side only has changed; a role live on neither has not. `null` stands for a
 * side without a stack.
 */
export function roleDefChanged(
  before: RoleSource | null,
  after: RoleSource | null,
  roleId: string,
  schemas: RoleSchemas = {},
): boolean {
  const prev = before === null ? null : effectiveOf(before);
  const next = after === null ? null : effectiveOf(after);
  const was = prev === null ? undefined : expandedRoleDef(prev, roleId, schemas.before);
  const now = next === null ? undefined : expandedRoleDef(next, roleId, schemas.after);
  if (prev === null || next === null || was === undefined || now === undefined) return was !== now;
  if (roleAudienceIn(prev, roleId) !== roleAudienceIn(next, roleId)) return true;
  return canonicalJson(was) !== canonicalJson(now);
}
