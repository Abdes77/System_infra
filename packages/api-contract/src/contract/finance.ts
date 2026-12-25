// `finance`: the tax setup of a legal entity from its country pack and VAT number checks
// (docs/design/part-15.md R1 and 4.5), under the feature `finance.tax` (else NOT_FOUND). Every
// member reads the codes and the settings and checks a VAT number, as whoever makes an invoice
// does; changing the settings, the registrations and the stored checks need the grant `customize`
// (else FORBIDDEN). An unknown, malformed or other tenant's id is `NOT_FOUND`; an entity without
// an applied pack is `VALIDATION`. `nexus.*` (R6) is under a feature of its own, `finance.nexus`:
// `finance.tax` does not open it.

import { procedure } from '../meta.ts';
import {
  nexusAcknowledgeInputSchema,
  nexusAlertSchema,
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
const nexusAdmin = { feature: 'finance.nexus', scope: 'tenant', grant: 'customize' } as const;

export const finance = {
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
  nexus: {
    /**
     * Closes the alert and the older open ones of its company and state; an alert closed already is
     * answered as it is.
     */
    acknowledge: procedure({ ...nexusAdmin, effect: 'change' })
      .input(nexusAcknowledgeInputSchema)
      .output(nexusAlertSchema),
  },
};
