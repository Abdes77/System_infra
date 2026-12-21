// The currencies of a workspace (design part 14, 4.2 "Currencies"). `usableCurrencies` answers
// the codes a money value may be entered in: the tenant's own list by `position`, then `code`,
// with the base currency of every entity not archived put in front when the list lacks it (the
// default entity's first, then by entity code); `['USD']` when both are empty. `setCurrencies`
// replaces the tenant's list in one `commitChange` (T14ES06); `enabledCurrencies` reads it.
import { commitChange, type TenantDb, ValidationError, type ValidationIssue } from '@erp/db';
import { isCurrency } from '@erp/money';
import type { MoneyCallContext } from './entities.ts';

/** The currency of a workspace that has neither a list nor an entity (D5, `DEFAULT_CURRENCY`). */
const FALLBACK = 'USD';

export async function usableCurrencies(db: TenantDb): Promise<string[]> {
  const { enabled, bases } = await db.read(async (tx) => ({
    enabled: await tx.query<{ code: string }>(
      `select code from tenant.currencies where tenant_id = $1::uuid order by position, code`,
      [tx.tenantId],
    ),
    bases: await tx.query<{ code: string }>(
      `select base_currency as code from tenant.legal_entities
        where tenant_id = $1::uuid and archived_at is null
        order by is_default desc, legal_entities.code`,
      [tx.tenantId],
    ),
  }));
  const listed = enabled.map((row) => row.code);
  const front: string[] = [];
  for (const { code } of bases) {
    if (!listed.includes(code) && !front.includes(code)) front.push(code);
  }
  const usable = [...front, ...listed];
  return usable.length > 0 ? usable : [FALLBACK];
}

/** The most codes a tenant's list holds (design 4.2, "Currencies"). */
export const MAX_CURRENCIES = 50;

/** The tenant's own list, by `position`, then `code` (no entity base currency added). */
export async function enabledCurrencies(db: TenantDb): Promise<string[]> {
  const rows = await db.read((tx) =>
    tx.query<{ code: string }>(
      `select code from tenant.currencies where tenant_id = $1::uuid order by position, code`,
      [tx.tenantId],
    ),
  );
  return rows.map((row) => row.code);
}

/** The issues of a list: too long, an unknown code, a code twice. */
function issuesOf(codes: unknown): ValidationIssue[] {
  if (!Array.isArray(codes)) return [{ path: 'codes', code: 'invalid_value' }];
  // A list over the limit is refused as a whole: its members are not judged one by one, so a long
  // list costs one issue, never one per member (an answer many times the size of the request).
  if (codes.length > MAX_CURRENCIES) return [{ path: 'codes', code: 'too_many' }];
  const issues: ValidationIssue[] = [];
  const seen = new Set<string>();
  codes.forEach((code: unknown, i) => {
    if (typeof code !== 'string' || !isCurrency(code)) {
      issues.push({ path: `codes.${i}`, code: 'unknown_currency' });
    } else if (seen.has(code)) {
      issues.push({ path: `codes.${i}`, code: 'duplicate' });
    } else seen.add(code);
  });
  return issues;
}

/**
 * `money.currencies.set`: the tenant's list becomes `codes`, in that order (`position` is the
 * index). One `commitChange` with object `{ kind: 'currencies', id: <tenant id> }`, audit detail
 * `{ changes: { codes: [old, new] } }` and the event `money.currencies.changed`. A list equal to
 * the stored one writes nothing. An empty list is allowed. Answers the stored list.
 */
export async function setCurrencies(
  ctx: MoneyCallContext,
  codes: readonly string[],
): Promise<string[]> {
  const issues = issuesOf(codes);
  if (issues.length > 0) throw new ValidationError(issues);
  const next = [...codes];
  let old: string[] = [];
  try {
    await commitChange<{ old: string[] }>(ctx.db, {
      actor: ctx.actor,
      action: 'money.currencies.set',
      object: { kind: 'currencies', id: ctx.tenant.id },
      authorize: async () => {},
      validate: async (tx) => {
        await tx.query(
          `select pg_advisory_xact_lock(hashtextextended('tenant.currencies:' || $1, 0))`,
          [tx.tenantId],
        );
        const rows = await tx.query<{ code: string }>(
          `select code from tenant.currencies where tenant_id = $1::uuid order by position, code`,
          [tx.tenantId],
        );
        old = rows.map((row) => row.code);
        if (old.length === next.length && old.every((code, i) => code === next[i])) {
          throw new Unchanged();
        }
      },
      apply: async (tx) => {
        await tx.query(`delete from tenant.currencies where tenant_id = $1::uuid`, [tx.tenantId]);
        if (next.length > 0) {
          await tx.query(
            `insert into tenant.currencies (tenant_id, code, position)
             select $1::uuid, c.code, (c.n - 1)::int
               from unnest($2::text[]) with ordinality as c(code, n)`,
            [tx.tenantId, next],
          );
        }
        return { old };
      },
      audit: (r) => ({ changes: { codes: [r.old, next] } }),
      events: () => [{ topic: 'money.currencies.changed', payload: {} }],
    });
  } catch (error) {
    if (!(error instanceof Unchanged)) throw error;
  }
  return next;
}

/** Thrown from `validate` when the stored list already is the asked one: nothing is written. */
class Unchanged extends Error {
  constructor() {
    super('the currency list is unchanged');
  }
}
