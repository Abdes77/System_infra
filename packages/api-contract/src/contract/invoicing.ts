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
  invoicingPaymentRecordInputSchema,
  invoicingPaymentSchema,
  invoicingPaymentsListInputSchema,
  invoicingPaymentsListOutputSchema,
  invoicingPaymentVoidInputSchema,
  invoicingPostInputSchema,
  invoicingPostOutputSchema,
  invoicingSettingsGetInputSchema,
  invoicingSettingsSchema,
  invoicingSettingsSetInputSchema,
} from '../schemas/invoicing.ts';

const core = { feature: 'invoicing.core', scope: 'tenant' } as const;

export const invoicing = {
  documents: {
    /**
     * The figures of a draft with every issue that stands against them or against posting it as it
     * is, or those a posted document has. A missing buyer's name is left out when the caller may not
     * see it. Only the posting says what it has to ask for: a VAT check, a rate, a closed period.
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
     * record. `warnings` name what of a line's tax a person should confirm; they stop nothing.
     * Who may not see the status gets `hidden_field` at `id` for every refusal of the document.
     */
    post: procedure({ ...core, effect: 'change' })
      .input(invoicingPostInputSchema)
      .output(invoicingPostOutputSchema),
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
  payments: {
    /**
     * The payments of an invoice, the newest day first, voided ones too. `FORBIDDEN` when the
     * invoice's paid amount is hidden from the caller.
     */
    list: procedure({ ...core, effect: 'read' })
      .input(invoicingPaymentsListInputSchema)
      .output(invoicingPaymentsListOutputSchema),
    /**
     * Records money paid, or with a negative amount paid back, on a posted invoice. The action `pay`
     * of the invoice's type decides (else `FORBIDDEN`). `VALIDATION` when it is more than is open or
     * owed back, in another currency, on a day in the future or in a closed period; `hidden_field`
     * alone when that rests on something hidden from the caller, and to who may not see the status
     * also when `pay` does not hold on this invoice. The same `commandId` sent again records
     * nothing and answers the first payment.
     */
    record: procedure({ ...core, effect: 'change' })
      .input(invoicingPaymentRecordInputSchema)
      .output(invoicingPaymentSchema),
    /**
     * Voids a payment, once and with a reason: the row stays and no longer counts. The action `pay`
     * decides, and the paid amount must be visible (else `FORBIDDEN`). `VALIDATION`:
     * `already_voided`, `period_locked`, or `refund_exceeds` when money was paid back because of it.
     * Who may not see the status gets `hidden_field` at `id` instead, also when `pay` does not hold
     * on this invoice; `already_voided` they are told unless their `pay` goes by a hidden field.
     */
    void: procedure({ ...core, effect: 'change' })
      .input(invoicingPaymentVoidInputSchema)
      .output(invoicingPaymentSchema),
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
