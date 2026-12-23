// What a key can learn about the schema (docs/design/part-09.md 2.13).
import { type EffectiveConfig, type ResolvedRecordType, resolveRecordTypes } from '@erp/config';
import { buildServicePolicy, type RoleDef } from '@erp/permissions';

/**
 * The record types and fields `roles` may see as a service, in the shape of configuration.md
 * §5.8: nothing of a hidden field, of a computed field that reads one, or of a default, condition
 * or rule that reads something hidden is in it. Pure.
 */
export function serviceRecordTypes(
  effective: EffectiveConfig,
  roles: readonly RoleDef[],
): ResolvedRecordType[] {
  return resolveRecordTypes(effective, roles, buildServicePolicy(roles));
}
