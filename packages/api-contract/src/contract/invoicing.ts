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
     * The figures of a draft with every issue a posting would raise, or those a posted document has.
     * `NOT_FOUND` for one the caller may not read, and with the reason `invoicing_not_installed`
     * where the workspace has no invoice types; `FORBIDDEN` when a figure, or a value it is made
     * of, is hidden from the caller. Writes nothing and never asks VIES, nor a tax provider: a draft
     * whose tax comes from one has its net and `taxPending`.
     */
    calculate: procedure({ ...core, effect: 'read' })
      .input(invoicingCalculateInputSchema)
      .output(invoicingCalculationSchema),
    /**
     * The same figures with the tax of the company's tax provider, asked once per call for a draft;
     * nothing is stored but who asked, in the audit log. Each question costs money, so this is no read: it needs the action `update`
     * or `post` on the invoice and the sight of all its lines (else `FORBIDDEN`), and `VALIDATION`
     * `too_many` at `quote` says that the workspace's questions of the UTC day are used up
     * (`finance.taxQuotesPerDay`), `too_many_person` that the caller's own are
     * (`finance.taxQuotesPerPersonPerDay`). When the provider does not answer, the draft stays `taxPending`
     * with the issue `provider_unavailable`, and nothing waits. For every other document it answers
     * what `calculate` does.
     */
    quote: procedure({ ...core, effect: 'spend' })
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
     *
     * The answer is the record, posted, or `{ status: 'waiting_tax_provider' }`: the company's tax
     * comes from a tax provider that does not answer now. Then nothing is posted: the document is a
     * draft without a number, `version` is its version now, and the posting is tried again from
     * `nextAttemptAt` on with the caller's rights, as long as nobody changes the draft and at no
     * other total than `expectedTotal`. The same request may be sent again meanwhile. A caller nobody
     * can post for later (a staff member, an API key) is refused with `provider_unavailable`.
     *
     * A posting that the tax provider answered and that posted nothing counts for its caller; after
     * as many of a UTC day as one person may ask quotes (`finance.taxQuotesPerPersonPerDay`, at least 20) the
     * next one is `VALIDATION` `too_many_person` at `quote`, and the provider is not asked.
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
     * alone when that rests on something hidden from the caller. The same `commandId` sent again
     * records nothing and answers the first payment.
     */
    record: procedure({ ...core, effect: 'change' })
      .input(invoicingPaymentRecordInputSchema)
      .output(invoicingPaymentSchema),
    /**
     * Voids a payment, once and with a reason: the row stays and no longer counts. The action `pay`
     * decides, and the paid amount must be visible (else `FORBIDDEN`). `VALIDATION`:
     * `already_voided`, `period_locked`, or `refund_exceeds` when money was paid back because of it.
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
