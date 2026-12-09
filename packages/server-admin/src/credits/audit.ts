// The audit row of a credit computation or application started by the monthly run (`auto`) or by
// `pnpm credits:run` (`cli`). A staff procedure (`staff`) is audited by the admin app instead.
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { staffAudit } from '../audit.ts';
import type { CreditsAudit } from './types.ts';

/** Who asks when the caller says nothing: the monthly run. */
export const AUTO_AUDIT: CreditsAudit = { source: 'auto', staffId: null };

/** Writes one `platform.staff_audit` row on `tx` unless the caller is a staff procedure. */
export async function auditCredits(
  tx: SqlRunner,
  audit: CreditsAudit,
  action: 'credits.compute' | 'credits.apply',
  month: string,
  counts: Record<string, number>,
): Promise<void> {
  if (audit.source === 'staff') return;
  const id = newId();
  await staffAudit(
    {
      id,
      staffId: audit.staffId,
      procedure: action,
      target: month,
      input: { month },
      requestId: id,
      detail: { source: audit.source, month, counts },
    },
    tx,
  );
}

/** The code of an error thrown by a Stripe call: Stripe's own code, else `stripe_error`. */
export function stripeCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[a-z0-9_]{1,64}$/i.test(code) ? code : 'stripe_error';
}

/** Spends the budget: true once `budgetMs` have passed since `started`. */
export const spent = (started: number, budgetMs: number): boolean =>
  Date.now() - started >= budgetMs;

/** The time one call may take when the caller names none, in milliseconds. */
export const DEFAULT_BUDGET_MS = 20_000;

/** How many tenants are sent to Stripe at once. */
export const STRIPE_PARALLEL = 4;
