// What the user may do in the builder, from their grants (design part 4, 4.6): which sections
// show and whether the publish, discard and rollback buttons do. The server checks the same
// grants on every procedure and every operation; this only keeps the screen to what will work.
import { GRANT_KEYS, type GrantKey, type Grants } from '@erp/config';

/** Grants with every key set to `on`. */
const grantsAll = (on: boolean): Grants =>
  Object.fromEntries(GRANT_KEYS.map((key) => [key, on])) as Grants;

/** Every grant: a source whose user is checked by another permission (staff, a template). */
export function allGrants(): Grants {
  return grantsAll(true);
}

/** No grant. */
export function noGrants(): Grants {
  return grantsAll(false);
}

/** Whether the grants hold the key, or one key of a list. */
export function holdsAny(grants: Grants, grant: GrantKey | readonly GrantKey[]): boolean {
  const keys: readonly GrantKey[] = typeof grant === 'string' ? [grant] : grant;
  return keys.some((key) => grants[key] === true);
}

/** Publishing, discarding the draft and rolling back need `config.publish`. */
export function canPublish(grants: Grants): boolean {
  return grants['config.publish'] === true;
}
