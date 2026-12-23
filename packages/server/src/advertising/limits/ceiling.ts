// The most a tenant may spend in a month whatever it asks for (Q41.1134): a value of its own, set by
// staff, or 5,000 US dollars.
import {
  type Actor,
  commitChange,
  ForbiddenError,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { isCurrency } from '@erp/money';
import { adsNow } from '../core/clock.ts';
import { lockSettings } from '../core/settings.ts';
import { type Amount, amountOf, convertDown, type Rates } from './money.ts';
import { CEILING_CURRENCY } from './months.ts';

/** The ceiling of a tenant without one of its own: 5,000 US dollars a month. */
const EVERY_TENANT: Amount = { amountMinor: 500_000, currency: CEILING_CURRENCY };

/**
 * The tenant's ceiling in `currency`, the budget's, rounded down; `rates` are the rates to it
 * (`limitRates`, `ratesOn`). Without a rate it is 0, so nothing is allowed. A rate is rounded up in its
 * 12th digit, which can make at most one minor unit here. It takes no lock: a caller that decides
 * holds the tenant's (`lockSettings`).
 */
export async function ceilingOf(
  tx: TenantWriteTx,
  { currency, rates }: { currency: string; rates: Rates },
): Promise<number> {
  const [row] = await tx.query<{ minor: string | null; currency: string | null }>(
    `select ceiling_minor::text as minor, ceiling_currency as currency
       from tenant.ads_settings where tenant_id = $1::uuid`,
    [tx.tenantId],
  );
  const own = row === undefined ? null : amountOf(row.minor, row.currency);
  const ceiling = own ?? EVERY_TENANT;
  if (ceiling.currency === currency) return ceiling.amountMinor;
  const rate = rates[ceiling.currency] ?? null;
  return rate === null ? 0 : convertDown(ceiling.amountMinor, ceiling.currency, currency, rate);
}

/**
 * Staff set the tenant's ceiling; `amountMinor` null gives back the one every tenant has. Budget and
 * limits stay as they are: the ceiling is read again wherever they count. The caller has asked for
 * the right `advertising.money`.
 */
export async function setCeiling(
  db: TenantDb,
  actor: Actor,
  { amountMinor, currency }: { amountMinor: number | null; currency: string },
): Promise<void> {
  const next = amountMinor === null ? null : { amountMinor, currency };
  await commitChange(db, {
    actor,
    action: 'advertising.ceiling.set',
    object: { kind: 'advertising.settings', id: db.tenantId },
    authorize: async () => {
      if (actor.staffId === null) throw new ForbiddenError();
    },
    validate: async () => {
      if (next === null) return;
      const issues: string[] = [];
      if (!Number.isSafeInteger(next.amountMinor) || next.amountMinor < 0) {
        issues.push('amountMinor');
      }
      if (!isCurrency(next.currency)) issues.push('currency');
      if (issues.length > 0) {
        throw new ValidationError(issues.map((path) => ({ path, code: 'invalid_value' })));
      }
    },
    apply: async (tx) => {
      const { ceiling } = await lockSettings(tx);
      await tx.query(
        `update tenant.ads_settings
            set ceiling_minor = $2::bigint, ceiling_currency = $3, version = version + 1,
                updated_at = now()
          where tenant_id = $1::uuid`,
        [tx.tenantId, next?.amountMinor ?? null, next?.currency ?? null],
      );
      return ceiling;
    },
    audit: (before) => ({ before: before && { ...before }, after: next }),
    events: () => [{ topic: 'advertising.ceiling.changed', payload: {} }],
  });
  // A lower ceiling is something the watchdog must look at.
  await platformApi().ads_due_put(db.tenantId, 'watch', adsNow());
}
