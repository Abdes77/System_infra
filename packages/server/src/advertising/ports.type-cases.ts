// Type cases of the parts other tracks write against (TADSS07d): the money's view, a check of the claim and
// a need. As `binding.type-cases.ts`: the product calls nothing here, `pnpm typecheck` holds it, and each
// `@ts-expect-error` line must stay an error. The tests of the three files count or use what stands here.
import type { ChangeAction } from '@erp/ads';
import type { schemas } from '@erp/api-contract';
import type { Actor, TenantDb } from '@erp/db';
import type { ClaimHold } from './changes/checks.ts';
import type { AdsNeed } from './core/needs.ts';
import type { PlatformState } from './core/platform-states.ts';
import type { FundsCharge, FundsQuote, FundsViewPort, OpenCharge } from './funds-view-port.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Status = (typeof schemas.advertisingStatusOutputSchema)['_output'];
type Budget = (typeof schemas.advertisingBudgetGetOutputSchema)['_output'];

/** What is answered as it is fits the published form, member for member. */
export const AS_PUBLISHED: {
  need: Same<AdsNeed, Status['needs'][number]>;
  openCharge: Same<OpenCharge, NonNullable<Budget['openCharge']>>;
  because: Same<
    Exclude<Extract<FundsQuote, { ok: true }>['taxUnknown'], null>,
    Extract<Budget['notKnown'][number]['because'], 'no_address' | 'provider_silent'>
  >;
} = { need: true, openCharge: true, because: true };
export const platformStateFits = (state: PlatformState): Status['platforms'][number] => state;

/** Every kind of change: one more in the kernel is an error here, and then a missing row in the table of
 *  `checks.test.ts`. */
export const ACTION_KINDS: Record<ChangeAction['kind'], true> = {
  create_campaign: true,
  create_ad_group: true,
  create_ad: true,
  create_lead_form: true,
  create_keywords: true,
  add_negative_keywords: true,
  set_status: true,
  set_budget: true,
  set_end_day: true,
  set_bid: true,
  set_account_cap: true,
};

/** Nobody can forget to say how much may be charged; null says that no total was shown. */
export function caseMaxTotal(port: FundsViewPort, db: TenantDb, actor: Actor): unknown[] {
  const budget = { budgetMinor: 50_000, currency: 'USD' };
  return [
    port.setBudgetUpTo(db, actor, { ...budget, maxTotalMinor: 57_500 }),
    port.setBudgetUpTo(db, actor, { ...budget, maxTotalMinor: null }),
    // @ts-expect-error the total the person was shown is missing
    port.setBudgetUpTo(db, actor, budget),
    // @ts-expect-error the same, said with undefined
    port.setBudgetUpTo(db, actor, { ...budget, maxTotalMinor: undefined }),
  ];
}

/**
 * A port that fits the type, member for member: 15 % fee, a tax, one card. It stands here and not in
 * `funds-view-port.test.ts`, which registers it, because no test file is typechecked: a member that
 * changes is an error here. It asks nobody and holds what it took in memory alone.
 */
export function caseFundsView({ tax = 0.1, card = true }: { tax?: number; card?: boolean } = {}): {
  port: FundsViewPort;
  taken(): number;
} {
  const withFee = (budgetMinor: number) => Math.round(budgetMinor * 1.15);
  const totalOf = (budgetMinor: number) => Math.round(withFee(budgetMinor) * (1 + tax));
  let taken = 0;
  const port: FundsViewPort = {
    quote: async (_, { budgetMinor, currency }): Promise<FundsQuote> => ({
      ok: true,
      kind: 'first',
      mediaMinor: budgetMinor,
      feeMinor: withFee(budgetMinor) - budgetMinor,
      feeBp: 1_500,
      taxMinor: totalOf(budgetMinor) - withFee(budgetMinor),
      taxUnknown: null,
      totalMinor: totalOf(budgetMinor),
      currency,
    }),
    setBudgetUpTo: async (_, __, { budgetMinor, maxTotalMinor }): Promise<FundsCharge> => {
      const totalMinor = totalOf(budgetMinor);
      const page = { chargeMinor: totalMinor, taxMinor: null, paymentUrl: 'https://pay.test/1' };
      if (maxTotalMinor === null || !card) return { ok: true, paid: false, ...page };
      if (totalMinor > maxTotalMinor) return { ok: false, reason: 'total_changed', totalMinor };
      taken += totalMinor;
      const taxMinor = totalMinor - withFee(budgetMinor);
      return { ok: true, paid: true, chargeMinor: totalMinor, taxMinor, paymentUrl: null };
    },
    openCharge: async (): Promise<OpenCharge | null> => null,
  };
  return { port, taken: () => taken };
}

/** A tax that is null has its reason and no total; one that is known has a total and no reason. */
export function caseTax(): FundsQuote[] {
  const quote = {
    ok: true,
    kind: 'first',
    mediaMinor: 50_000,
    feeMinor: 7_500,
    feeBp: 1_500,
    currency: 'USD',
  } as const;
  return [
    { ...quote, taxMinor: 0, taxUnknown: null, totalMinor: 57_500 },
    { ...quote, taxMinor: null, taxUnknown: 'no_address', totalMinor: null },
    // @ts-expect-error no reason
    { ...quote, taxMinor: null, taxUnknown: null, totalMinor: null },
    // @ts-expect-error a total without the tax would be too low
    { ...quote, taxMinor: null, taxUnknown: 'provider_silent', totalMinor: 57_500 },
    // @ts-expect-error a known tax has no reason
    { ...quote, taxMinor: 1, taxUnknown: 'provider_silent', totalMinor: 57_501 },
  ];
}

/** Whoever says that the total is another one says which. */
export function caseTotalChanged(): FundsCharge[] {
  return [
    { ok: false, reason: 'total_changed', totalMinor: 60_000 },
    { ok: false, reason: 'no_customer' },
    // @ts-expect-error the new total is missing
    { ok: false, reason: 'total_changed' },
  ];
}

/** A check may hold or refuse. There is no answer that lets a change through past the others. */
export function caseHolds(): ClaimHold[] {
  return [
    { state: 'waiting', reason: 'funds', nextAt: '2027-02-10T12:00:00.000Z' },
    { state: 'refused', code: 'too_many_places' },
    // @ts-expect-error no such answer
    { state: 'ready' },
    // @ts-expect-error a reason the journal does not know
    { state: 'waiting', reason: 'because', nextAt: '2027-02-10T12:00:00.000Z' },
    // @ts-expect-error it would wait for ever
    { state: 'waiting', reason: 'funds' },
  ];
}
