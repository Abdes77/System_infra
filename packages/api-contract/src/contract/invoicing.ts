// `invoicing`: invoices of part 15 (docs/design/part-15.md 4.6). Every procedure needs the feature
// `invoicing.core` (else NOT_FOUND). Every member reads the settings of an entity, bank accounts
// included (they are printed on each invoice); setting them needs the grant `customize`.
import { procedure } from '../meta.ts';
import {
  invoicingSettingsGetInputSchema,
  invoicingSettingsSchema,
  invoicingSettingsSetInputSchema,
} from '../schemas/invoicing.ts';

const core = { feature: 'invoicing.core', scope: 'tenant' } as const;

export const invoicing = {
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
