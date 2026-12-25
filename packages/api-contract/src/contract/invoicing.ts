// `invoicing`: invoices of part 15 (docs/design/part-15.md 4.6). Every procedure needs the feature
// `invoicing.core` (else NOT_FOUND). Every member asks what an invoice they may read amounts to, and
// reads the settings of an entity, bank accounts included (they are printed on each invoice);
// setting them needs the grant `customize`.
import { procedure } from '../meta.ts';
import {
  invoicingCalculateInputSchema,
  invoicingCalculationSchema,
  invoicingCreditInputSchema,
  invoicingCreditOutputSchema,
  invoicingPostInputSchema,
  invoicingSettingsGetInputSchema,
  invoicingSettingsSchema,
  invoicingSettingsSetInputSchema,
} from '../schemas/invoicing.ts';
import { recordRowSchema } from '../schemas/records.ts';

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
    /**
     * Makes the draft a posted document with the next number of its company, or changes nothing. The
     * action `post` of the invoice's type decides (else `FORBIDDEN`). `VALIDATION` with every issue
     * that stands against it, or `hidden_field` alone when something it rests on is hidden from the
     * caller; `CONFLICT` (reason `stale_version`) when it, or what it rests on, changed, and when
     * `expectedTotal` is given and is not what the document comes to now: a line changed by
     * somebody else shows only there. The same `commandId` sent again posts nothing and answers the
     * record.
     */
    post: procedure({ ...core, effect: 'change' })
      .input(invoicingPostInputSchema)
      .output(recordRowSchema),
    /**
     * Makes the draft of a credit note of a posted invoice, with all its lines, and answers its id;
     * it is posted with `documents.post`. Needs the actions `post` and `create` of the invoice's
     * type and `create` of its lines, also on the copies as written, and sight of all that is copied
     * (else `FORBIDDEN`). `VALIDATION` at `id`: `not_posted`, `not_creditable` (a credit note) or
     * `fully_credited`; at a column whose field no longer takes the value of the invoice: the code of
     * that value, or `hidden_field` at `id`. The same `commandId` sent again answers the same draft.
     */
    credit: procedure({ ...core, effect: 'change' })
      .input(invoicingCreditInputSchema)
      .output(invoicingCreditOutputSchema),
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
