// `money` (docs/design/part-14.md 4.3): the money context every member reads, and the legal
// entities admins manage. The request path has already checked each procedure's feature (`core`
// for `money.context`, `money.entities` for the rest; else NOT_FOUND) and, for `money.entities.*`,
// the grant `customize` (else FORBIDDEN) from its `meta`. The handlers only map: the rules live in
// `../money/entities.ts` and `../money/currencies.ts`, and what those refuse becomes the
// contract's code (`VALIDATION` with issues, `CONFLICT` with `reason`, `NOT_FOUND`), as `org.*` does.
// `money.context` answers the fields of `MoneyContext` only: never a tax number or an address.
import type { schemas } from '@erp/api-contract';
import { ValidationError } from '@erp/db';
import type { LegalEntity } from '@erp/records/entities';
import type { RequestContext } from '../middleware/context.ts';
import { tenantContext } from '../middleware/context.ts';
import { usableCurrencies } from '../money/currencies.ts';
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

/** Runs a handler and raises the contract error for what the entity functions refused. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof MoneyEntityNotFound) throw raise.NOT_FOUND?.();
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
};
