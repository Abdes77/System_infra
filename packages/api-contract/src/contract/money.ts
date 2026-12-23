// `money`: the money context every member reads, and the legal entities admins manage
// (docs/design/part-14.md 4.3, D13 and D14). `money.context` is `core` and open to every member: it
// answers entity names and currencies only. `money.entities.*` need the feature `money.entities`
// (else NOT_FOUND) and the grant `customize` (else FORBIDDEN), and answer the full entity.
// `money.currencies.*` and `money.rates.*` need the feature `money.currencies`: every member reads
// the currencies; choosing them and the manual rates need `customize`. `money.numbering.*` need the
// feature `money.numbering` and `customize` (4.6).

import { procedure } from '../meta.ts';
import {
  currenciesSetInputSchema,
  currencyListSchema,
  entityCreateInputSchema,
  entityListSchema,
  entitySetArchivedInputSchema,
  entitySetDefaultInputSchema,
  entityUpdateInputSchema,
  legalEntitySchema,
  manualRateSchema,
  moneyContextSchema,
  numberCounterSetInputSchema,
  numberCounterSetSchema,
  numberCountersInputSchema,
  numberCountersSchema,
  rateKeySchema,
  rateRemoveInputSchema,
  rateSetInputSchema,
  ratesListInputSchema,
  ratesListSchema,
  ratesTableInputSchema,
  ratesTableSchema,
} from '../schemas/money.ts';

const entitiesAdmin = {
  feature: 'money.entities',
  scope: 'tenant',
  grant: 'customize',
} as const;

const currenciesAdmin = {
  feature: 'money.currencies',
  scope: 'tenant',
  grant: 'customize',
} as const;

const numberingAdmin = {
  feature: 'money.numbering',
  scope: 'tenant',
  grant: 'customize',
} as const;

export const money = {
  context: procedure({ feature: 'core', scope: 'tenant', effect: 'read' }).output(
    moneyContextSchema,
  ),
  entities: {
    list: procedure({ ...entitiesAdmin, effect: 'read' }).output(entityListSchema),
    create: procedure({ ...entitiesAdmin, effect: 'change' })
      .input(entityCreateInputSchema)
      .output(legalEntitySchema),
    /** `CONFLICT` (reason `version`) when `expectedVersion` is stale. */
    update: procedure({ ...entitiesAdmin, effect: 'change' })
      .input(entityUpdateInputSchema)
      .output(legalEntitySchema),
    setArchived: procedure({ ...entitiesAdmin, effect: 'change' })
      .input(entitySetArchivedInputSchema)
      .output(legalEntitySchema),
    setDefault: procedure({ ...entitiesAdmin, effect: 'change' })
      .input(entitySetDefaultInputSchema)
      .output(legalEntitySchema),
  },
  currencies: {
    list: procedure({ feature: 'money.currencies', scope: 'tenant', effect: 'read' }).output(
      currencyListSchema,
    ),
    set: procedure({ ...currenciesAdmin, effect: 'change' })
      .input(currenciesSetInputSchema)
      .output(currencyListSchema),
  },
  rates: {
    /** Newest day first; `nextCursor` is null on the last page. */
    list: procedure({ ...currenciesAdmin, effect: 'read' })
      .input(ratesListInputSchema)
      .output(ratesListSchema),
    /** Every member: a day's rates of the usable currencies against one base. */
    table: procedure({ feature: 'money.currencies', scope: 'tenant', effect: 'read' })
      .input(ratesTableInputSchema)
      .output(ratesTableSchema),
    set: procedure({ ...currenciesAdmin, effect: 'change' })
      .input(rateSetInputSchema)
      .output(manualRateSchema),
    /** `NOT_FOUND` when the tenant has no row of the key. */
    remove: procedure({ ...currenciesAdmin, effect: 'change' })
      .input(rateRemoveInputSchema)
      .output(rateKeySchema),
  },
  numbering: {
    /** The counters of the numbered fields the caller may see, each with its next number. */
    list: procedure({ ...numberingAdmin, effect: 'read' })
      .input(numberCountersInputSchema)
      .output(numberCountersSchema),
    /** Forward only; `NOT_FOUND` for a field that is not numbered or that the caller may not see. */
    setNext: procedure({ ...numberingAdmin, effect: 'change' })
      .input(numberCounterSetInputSchema)
      .output(numberCounterSetSchema),
  },
};
