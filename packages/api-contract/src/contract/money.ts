// `money`: the money context every member reads, and the legal entities admins manage
// (docs/design/part-14.md 4.3, D13 and D14). `money.context` is `core` and open to every member: it
// answers entity names and currencies only. `money.entities.*` need the feature `money.entities`
// (else NOT_FOUND) and the grant `customize` (else FORBIDDEN), and answer the full entity. Later
// steps of part 14 add `money.currencies.*` and `money.rates.*` here.

import { procedure } from '../meta.ts';
import {
  entityCreateInputSchema,
  entityListSchema,
  entitySetArchivedInputSchema,
  entitySetDefaultInputSchema,
  entityUpdateInputSchema,
  legalEntitySchema,
  moneyContextSchema,
} from '../schemas/money.ts';

const entitiesAdmin = {
  feature: 'money.entities',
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
};
