// Who may be served from `tenant.ledger_balances`, a copy of record data (docs/design/part-18.md
// D9): only a reader who could add up every posted line themselves. Pure, and closed: whatever it
// does not recognise answers `false`, and that caller's figures come from the records engine.
import type { AccessPolicy } from '@erp/records';
import type { LedgerTypes } from './context.ts';

/** The fields of a journal line that the sums add up, filter or group by. */
export const LINE_SUM_FIELDS = [
  'account',
  'legal_entity',
  'entry_date',
  'posted',
  'debit',
  'credit',
  'balance',
] as const satisfies readonly (keyof LedgerTypes['line']['f'])[];

/** The fields of an account that the reports show or arrange by. */
export const ACCOUNT_SUM_FIELDS = [
  'number',
  'name',
  'kind',
  'report_line',
  'pack',
] as const satisfies readonly (keyof LedgerTypes['account']['f'])[];

// The members this file has judged. One that is added to the contract later stays out until
// someone has decided here what it means for a reader.
const POLICY_MEMBERS = ['types', 'all'];
const TYPE_MEMBERS = ['read', 'create', 'update', 'delete', 'actions', 'hidden', 'readonly'];
/** An unconditional rule holds `allow` alone: `when`, `via` or anything else is a condition. */
const OPEN_RULE_MEMBERS = ['allow'];

/** A plain object with no member besides `members`, whatever the value of such a member. */
function holdsOnly(x: unknown, members: readonly string[]): x is Record<string, unknown> {
  if (typeof x !== 'object' || x === null) return false;
  const proto: unknown = Object.getPrototypeOf(x);
  if (proto !== null && proto !== Object.prototype) return false;
  return Reflect.ownKeys(x).every((key) => typeof key === 'string' && members.includes(key));
}

/** Whether `policy` shows every record of `type` with each of the fields `needed` (ids). */
function readsAll(
  policy: AccessPolicy,
  type: LedgerTypes['line' | 'account']['type'],
  needed: readonly string[],
): boolean {
  // As the store resolves it (permissions.md §3): the type's own entry, else `all`.
  const own = Object.hasOwn(policy.types, type.id) ? policy.types[type.id] : undefined;
  const entry: unknown = own ?? policy.all;
  if (!holdsOnly(entry, TYPE_MEMBERS)) return false;
  if (!holdsOnly(entry.read, OPEN_RULE_MEMBERS) || entry.read.allow !== true) return false;
  const hidden: unknown = entry.hidden;
  if (!Array.isArray(hidden) || !hidden.every((id) => typeof id === 'string')) return false;
  return needed.every((id) => {
    if (hidden.includes(id)) return false;
    const field = type.fields.find((f) => f.id === id);
    // A field computed or numbered from others is hidden with them (permissions.md §3.10), which
    // only the effective policy shows. The ledger's own are stored values.
    return field !== undefined && field.computed === undefined && field.autoNumber === undefined;
  });
}

/**
 * Whether the holder of `policy` is a full ledger reader (D9): `read` of the journal line type and
 * of the account type is allowed without any condition, a condition that is always true included,
 * and none of `LINE_SUM_FIELDS` and `ACCOUNT_SUM_FIELDS` is hidden. Named actions and read-only
 * fields do not matter. Ask it on every request, with that request's policy; never keep the answer.
 */
export function fullLedgerReader(policy: AccessPolicy, types: LedgerTypes): boolean {
  if (!holdsOnly(policy, POLICY_MEMBERS)) return false;
  if (typeof policy.types !== 'object' || policy.types === null) return false;
  const { line, account } = types;
  return (
    readsAll(
      policy,
      line.type,
      LINE_SUM_FIELDS.map((key) => line.f[key]),
    ) &&
    readsAll(
      policy,
      account.type,
      ACCOUNT_SUM_FIELDS.map((key) => account.f[key]),
    )
  );
}
