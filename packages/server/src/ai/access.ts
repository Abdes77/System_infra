// The access digest of a stored conversation (docs/design/part-13.md §2.23; track T13D): what the
// user could read when the conversation was answered. A conversation stores it when it is created;
// a later read or question computes it again and closes the conversation when it differs (T13DS04).
//
// The digest is SHA-256 (hex) of the canonical JSON (keys sorted, `canonicalJson` of
// `@erp/workflow`, as `../device/digest.ts`) of `{ v: 1, roles: <sorted role ids>, policy }`. The
// policy is the request's effective policy (`ctx.policy`): read rules with their conditions,
// hidden and read-only fields, by type. Its role variables (part 12's org units, groups and
// colleagues) are already replaced by the user's values when it is built (`expandRoleVarsChecked`
// of `@erp/permissions`), so a move to another org unit changes the policy and the digest; the
// attributes need no hash of their own. Pure: no I/O.
import { createHash } from 'node:crypto';
import type { AccessPolicy } from '@erp/records';
import { canonicalJson } from '@erp/workflow';

/** The version of the digest's input; a new form of the input gives a new number. */
export const ACCESS_DIGEST_VERSION = 1;

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** SHA-256 hex (64 characters) of the user's held roles, sorted, and their effective policy. */
export function accessDigest(roleIds: readonly string[], policy: AccessPolicy): string {
  const text = canonicalJson({
    v: ACCESS_DIGEST_VERSION,
    roles: [...new Set(roleIds)].sort(byText),
    policy,
  });
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
