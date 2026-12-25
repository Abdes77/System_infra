// `invoicing`: invoices of part 15 (docs/design/part-15.md 4.6). Every procedure needs the feature
// `invoicing.core` (else NOT_FOUND). Every member asks what an invoice they may read amounts to, and
// reads the settings of an entity, bank accounts included (they are printed on each invoice);
// setting them needs the grant `customize`.
import { procedure } from '../meta.ts';
import {
  invoicingCalculateInputSchema,
  invoicingCalculationSchema,
  invoicingSettingsGetInputSchema,
  invoicingSettingsSchema,
  invoicingSettingsSetInputSchema,
} from '../schemas/invoicing.ts';

const core = { feature: 'invoicing.core', scope: 'tenant' } as const;

export const invoicing = {
  documents: {
    /**
     * The figures of a draft with every issue a posting would raise, or those a posted document has.
     * `NOT_FOUND` for one the caller may not read, and with the reason `invoicing_not_installed`
     * where the workspace has no invoice types; `FORBIDDEN` when a figure, or a value it is made
     * of, is hidden from the caller. Writes nothing and never asks VIES.
     */
    calculate: procedure({ ...core, effect: 'read' })
      .input(invoicingCalculateInputSchema)
      .output(invoicingCalculationSchema),
  },
  settings: {
    /** The defaults at `version` 0 while the entity has none saved. */
    get: procedure({ ...core, effect: 'read' })
      .input(invoicingSettingsGetInputSchema)
      .output(invoicingSettingsSchema),
    /** `CONFLICT` (reason `stale_version`) when `expectedVersion` is not the stored version. */
    set: procedure({ ...core, grant: 'customize', effect: 'change' })
      .input(invoicingSettingsSetInputSchema)
      .output(invoicingSettingsSchema),
  },
};
