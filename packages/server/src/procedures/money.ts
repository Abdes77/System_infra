// `money` (docs/design/part-14.md 4.3): the money context every member reads, the legal entities
// admins manage, the tenant's currencies and its manual rates. The request path has already
// checked each procedure's feature (`core` for `money.context`, `money.entities` for
// `money.entities.*`, `money.currencies` for `money.currencies.*` and `money.rates.*`,
// `money.numbering` for `money.numbering.*`; else NOT_FOUND) and, for the admin procedures, the
// grant `customize` (else FORBIDDEN) from its `meta`. The handlers only map: the rules live in
// `../money/entities.ts`, `../money/currencies.ts`, `../money/manual-rates.ts` and
// `../money/numbering.ts`, and what those refuse becomes the contract's code (`VALIDATION` with
// issues, `CONFLICT` with `reason`, `NOT_FOUND`), as `org.*` does.
// `money.context` answers the fields of `MoneyContext` only: never a tax number or an address.
import type { schemas } from '@erp/api-contract';
import { ValidationError } from '@erp/db';
import type { LegalEntity } from '@erp/records/entities';
import type { RequestContext } from '../middleware/context.ts';
import { tenantContext } from '../middleware/context.ts';
import { enabledCurrencies, setCurrencies, usableCurrencies } from '../money/currencies.ts';
import {
  createEntity,
  listEntitiesFor,
  MONEY_ENTITIES_LIMIT_DEFAULT,
  MONEY_ENTITIES_LIMIT_KEY,
  type MoneyCallContext,
  MoneyEntityConflict,
  MoneyEntityNotFound,
  setDefaultEntity,
  setEntityArchived,
  updateEntity,
} from '../money/entities.ts';
import {
  listRates,
  type ManualRate,
  MoneyRateNotFound,
  removeRate,
  setRate,
} from '../money/manual-rates.ts';
import {
  listCounters,
  MoneyNumberFieldNotFound,
  type NumberingContext,
  raiseCounter,
} from '../money/numbering.ts';
import { ratesTable } from '../money/rates-table.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The currency of a workspace without a default entity (design 4.3). */
const FALLBACK_CURRENCY = 'USD';

/**
 * The entity of the record package as the API answers it. Typed, so `tsc` proves that
 * `LegalEntity` of `@erp/records/entities` fits `legalEntitySchema` (a member added to one and
 * not the other fails the type check).
 */
const entityJson = (entity: LegalEntity): schemas.LegalEntityJson => entity;
/** The same proof for the manual rate of `manual-rates.ts` and `manualRateSchema`. */
const rateJson = (rate: ManualRate): schemas.ManualRate => rate;

/** `{ enabled, usable }` of the tenant, read after any change. */
async function currencyList(ctx: MoneyCallContext): Promise<schemas.CurrencyList> {
  const [enabled, usable] = await Promise.all([
    enabledCurrencies(ctx.db),
    usableCurrencies(ctx.db),
  ]);
  return { enabled, usable };
}

/** What the entity functions need, from the procedure context. */
function callContext(context: RequestContext): MoneyCallContext {
  const t = tenantContext(context);
  return {
    db: t.db,
    actor: t.actor,
    tenant: { id: t.tenant.id, name: t.tenant.name },
    limits: t.limits,
  };
}

/** `callContext` with what the caller may see, which the counters are judged by. */
function numberingContext(context: RequestContext): NumberingContext {
  const { schema, policy, store } = tenantContext(context);
  return { ...callContext(context), schema, policy, store };
}

/** Runs a handler and raises the contract error for what the entity functions refused. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (
      error instanceof MoneyEntityNotFound ||
      error instanceof MoneyRateNotFound ||
      error instanceof MoneyNumberFieldNotFound
    ) {
      throw raise.NOT_FOUND?.();
    }
    if (error instanceof MoneyEntityConflict) {
      throw raise.CONFLICT?.({ data: { reason: error.reason } });
    }
    if (error instanceof ValidationError) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    }
    throw error;
  }
}

export const money = {
  context: impl.money.context.handler(async ({ context }) => {
    const ctx = callContext(context);
    const [entities, currencies] = await Promise.all([
      listEntitiesFor(ctx),
      usableCurrencies(ctx.db),
    ]);
    const fallback = entities.find((e) => e.isDefault) ?? null;
    return {
      entities: entities.map((e) => ({
        id: e.id,
        code: e.code,
        name: e.name,
        baseCurrency: e.baseCurrency,
        timeZone: e.timeZone,
        fiscalYearStartMonth: e.fiscalYearStartMonth,
        isDefault: e.isDefault,
        archived: e.archivedAt !== null,
      })),
      defaultEntityId: fallback?.id ?? null,
      baseCurrency: fallback?.baseCurrency ?? FALLBACK_CURRENCY,
      currencies,
    };
  }),

  entities: {
    list: impl.money.entities.list.handler(({ context, errors }) =>
      mapped(errors, async () => {
        const ctx = callContext(context);
        return {
          entities: (await listEntitiesFor(ctx)).map(entityJson),
          limit: ctx.limits[MONEY_ENTITIES_LIMIT_KEY] ?? MONEY_ENTITIES_LIMIT_DEFAULT,
        };
      }),
    ),

    create: impl.money.entities.create.handler(({ input, context, errors }) =>
      mapped(errors, async () => entityJson(await createEntity(callContext(context), input))),
    ),

    update: impl.money.entities.update.handler(({ input, context, errors }) =>
      mapped(errors, async () => entityJson(await updateEntity(callContext(context), input))),
    ),

    setArchived: impl.money.entities.setArchived.handler(({ input, context, errors }) =>
      mapped(errors, async () => entityJson(await setEntityArchived(callContext(context), input))),
    ),

    setDefault: impl.money.entities.setDefault.handler(({ input, context, errors }) =>
      mapped(errors, async () => entityJson(await setDefaultEntity(callContext(context), input))),
    ),
  },

  currencies: {
    list: impl.money.currencies.list.handler(({ context, errors }) =>
      mapped(errors, () => currencyList(callContext(context))),
    ),

    set: impl.money.currencies.set.handler(({ input, context, errors }) =>
      mapped(errors, async () => {
        const ctx = callContext(context);
        await setCurrencies(ctx, input.codes);
        return currencyList(ctx);
      }),
    ),
  },

  rates: {
    list: impl.money.rates.list.handler(({ input, context, errors }) =>
      mapped(errors, async () => {
        const page = await listRates(callContext(context), input ?? {});
        return { rates: page.rates.map(rateJson), nextCursor: page.nextCursor };
      }),
    ),

    table: impl.money.rates.table.handler(({ input, context, errors }) =>
      mapped(errors, () => ratesTable(callContext(context), input ?? {})),
    ),

    set: impl.money.rates.set.handler(({ input, context, errors }) =>
      mapped(errors, async () => rateJson(await setRate(callContext(context), input))),
    ),

    remove: impl.money.rates.remove.handler(({ input, context, errors }) =>
      mapped(errors, () => removeRate(callContext(context), input)),
    ),
  },

  numbering: {
    list: impl.money.numbering.list.handler(({ input, context, errors }) =>
      mapped(errors, () => listCounters(numberingContext(context), input ?? {})),
    ),

    setNext: impl.money.numbering.setNext.handler(({ input, context, errors }) =>
      mapped(errors, () => raiseCounter(numberingContext(context), input)),
    ),
  },
};
