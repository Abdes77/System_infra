// The credit note of a posted invoice (design part 15, 4.6; Q15.66): a posted document is corrected by
// another one, never by a change. This makes its draft with every line of the invoice; the person
// then lowers quantities or removes lines and posts it like any draft (`post.ts`). Server only.
import {
  COMMAND_ID,
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  ValidationError,
} from '@erp/db';
import { type InvoicingContext, requireInvoicingTypes } from './context.ts';
import { InvoicingNotFound } from './errors.ts';
import { type CreditDraft, createCreditDraft, seesCopied } from './post.ts';

export const CREDIT_ACTION = 'invoicing.document.credit';

export interface CreditInput {
  /** The invoice to credit. */
  id: string;
  /** A lower-case UUID per action of a person: sent again, it answers the same draft. */
  commandId: string;
}

/** Ends the change of a command that was carried out before; never leaves this file. */
class Replay extends Error {
  constructor(readonly made: string) {
    super('the command was carried out before');
  }
}

/**
 * Makes the draft of a credit note of the invoice `id` and answers its id. `InvoicingNotFound` for a
 * record the caller may not read; `ForbiddenError` without the right to post it, to create the
 * draft or one of its lines, or to see all a credit note takes over; `ValidationError` at `id` for
 * a document that is `not_posted`, `not_creditable` or `fully_credited`.
 */
export async function creditInvoice(
  ctx: InvoicingContext,
  { id, commandId }: CreditInput,
  now: Date = new Date(),
): Promise<{ id: string }> {
  const types = requireInvoicingTypes(ctx.schema);
  const { invoice, line } = types;
  // As stored: the claim and the audit name the row as it is kept.
  const [row] = await ctx.store.getMany(invoice.id, [id]);
  if (row === undefined) throw new InvoicingNotFound();
  const may =
    seesCopied(ctx, types) &&
    (await ctx.store.allows(invoice.id, 'post')) &&
    (await ctx.store.allows(invoice.id, 'create')) &&
    (await ctx.store.allows(line.id, 'create'));
  if (!may) throw new ForbiddenError();
  if (!COMMAND_ID.test(commandId)) {
    throw new ValidationError([{ path: 'commandId', code: 'invalid_format' }]);
  }
  const object = { kind: 'record', id: row.id };
  try {
    const made = await commitChange<CreditDraft>(ctx.db, {
      actor: ctx.actor,
      action: CREDIT_ACTION,
      object,
      authorize: async (tx) => {
        const claim = { commandId, actor: ctx.actor, action: CREDIT_ACTION, object };
        const { replay, result } = { result: null, ...(await claimCommand(tx, claim)) };
        if (replay) throw new Replay((result as { id: string }).id);
      },
      validate: async () => {},
      apply: async (tx) => {
        const draft = await createCreditDraft(tx, ctx, row.id, now);
        await completeCommand(tx, commandId, { typeId: invoice.id, id: draft.id, version: 1 });
        return draft;
      },
      // Nothing of the invoice changed; the draft's values are in its own history.
      audit: (draft) => ({
        typeId: invoice.id,
        version: draft.source.version,
        changes: {},
        creditNoteId: draft.id,
      }),
      events: ({ events }) => events,
    });
    return { id: made.id };
  } catch (error) {
    if (error instanceof Replay) return { id: error.made };
    throw error;
  }
}
