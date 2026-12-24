// `finance`: the tax setup of a legal entity from its country pack and VAT number checks
// (docs/design/part-15.md R1 and 4.5), all under the feature `finance.tax` (else NOT_FOUND). Every
// member reads the codes and the settings and checks a VAT number, as whoever makes an invoice
// does; changing the settings, the registrations and the stored checks need the grant `customize`
// (else FORBIDDEN). An unknown, malformed or other tenant's id is `NOT_FOUND`; an entity without
// an applied pack is `VALIDATION`.
//
// `finance`: the period locks of the legal entities (docs/design/part-15.md D9 and 4.4), feature
// `finance.periods` (else NOT_FOUND). Every member reads which months are closed; locking and
// reopening need the grant `customize` (else FORBIDDEN).

import { procedure } from '../meta.ts';
import {
  periodLockInputSchema,
  periodLockSchema,
  periodReopenInputSchema,
  periodsListInputSchema,
  periodsListSchema,
  taxCodesListInputSchema,
  taxCodesListSchema,
  taxRegistrationCreateInputSchema,
  taxRegistrationRemovedSchema,
  taxRegistrationRemoveInputSchema,
  taxRegistrationSchema,
  taxRegistrationsListInputSchema,
  taxRegistrationsListSchema,
  taxRegistrationUpdateInputSchema,
  taxSettingsGetInputSchema,
  taxSettingsSchema,
  taxSettingsSetInputSchema,
  vatCheckInputSchema,
  vatCheckSchema,
  vatHistoryInputSchema,
  vatHistorySchema,
} from '../schemas/finance.ts';

const member = { feature: 'finance.tax', scope: 'tenant' } as const;
const admin = { ...member, grant: 'customize' } as const;
const periodsAdmin = {
  feature: 'finance.periods',
  scope: 'tenant',
  grant: 'customize',
} as const;

export const finance = {
  periods: {
    list: procedure({ feature: 'finance.periods', scope: 'tenant', effect: 'read' })
      .input(periodsListInputSchema)
      .output(periodsListSchema),
    /** `CONFLICT` (reason `version`) when `expectedVersion` is stale. */
    lock: procedure({ ...periodsAdmin, effect: 'change' })
      .input(periodLockInputSchema)
      .output(periodLockSchema),
    /** `NOT_FOUND` when the area of the company has no lock. */
    reopen: procedure({ ...periodsAdmin, effect: 'change' })
      .input(periodReopenInputSchema)
      .output(periodLockSchema),
  },
  tax: {
    codes: {
      /** Every code of the pack on `day` (default: today where the entity is), offered or not. */
      list: procedure({ ...member, effect: 'read' })
        .input(taxCodesListInputSchema)
        .output(taxCodesListSchema),
    },
    settings: {
      get: procedure({ ...member, effect: 'read' })
        .input(taxSettingsGetInputSchema)
        .output(taxSettingsSchema),
      /** `CONFLICT` (reason `stale_version`) when `expectedVersion` is not the settings' version. */
      set: procedure({ ...admin, effect: 'change' })
        .input(taxSettingsSetInputSchema)
        .output(taxSettingsSchema),
    },
    registrations: {
      list: procedure({ ...admin, effect: 'read' })
        .input(taxRegistrationsListInputSchema)
        .output(taxRegistrationsListSchema),
      /** `CONFLICT` (reason `registration_exists`): one per country, region and scheme. */
      create: procedure({ ...admin, effect: 'change' })
        .input(taxRegistrationCreateInputSchema)
        .output(taxRegistrationSchema),
      /** `CONFLICT` (reason `stale_version`) when `expectedVersion` is stale. */
      update: procedure({ ...admin, effect: 'change' })
        .input(taxRegistrationUpdateInputSchema)
        .output(taxRegistrationSchema),
      remove: procedure({ ...admin, effect: 'change' })
        .input(taxRegistrationRemoveInputSchema)
        .output(taxRegistrationRemovedSchema),
    },
  },
  vat: {
    /** A change: it may ask VIES, which counts against the day's cap, and stores the answer. */
    check: procedure({ ...member, effect: 'change' })
      .input(vatCheckInputSchema)
      .output(vatCheckSchema),
    /** The newest 50 stored checks of the number. */
    history: procedure({ ...admin, effect: 'read' })
      .input(vatHistoryInputSchema)
      .output(vatHistorySchema),
  },
};
