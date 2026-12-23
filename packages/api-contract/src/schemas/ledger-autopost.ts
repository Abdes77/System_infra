// The Zod forms of automatic ledger posting (docs/design/part-18.md 4.3 and L4): the inputs and
// answers of `ledger.postings.*`, `ledger.reconcile`, `ledger.postNow` and `ledger.taxAccounts.*`.
// This package may not import the ledger or money packages, so these are shape checks only; the rule
// checks (the account exists, the source is registered, the rate is usable) stay in the server.
import { z } from 'zod';
import { jsonObjectSchema } from './config.ts';

/**
 * A calendar day `YYYY-MM-DD` that exists: parsed as UTC and written back it is the same text. The
 * year 0000 passes that test but is no date in PostgreSQL, so it is refused by name.
 */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((text) => {
    const at = new Date(`${text}T00:00:00Z`);
    return (
      !text.startsWith('0000') && !Number.isNaN(at.getTime()) && at.toISOString().startsWith(text)
    );
  }, 'not a calendar day');

/** An id a caller sends; answered ids are plain strings. */
const sentId = z.uuid();
const decimalText = z.string().regex(/^\d{1,12}(\.\d{1,12})?$/);
const sourceKey = z.string().regex(/^[a-z][a-z_]{0,29}$/);
const taxCodeText = z.string().regex(/^[A-Z0-9_]{1,12}$/);
const cursorText = z.string().max(500);

// ---------- postings ----------

export const ledgerPostingStateSchema = z.enum(['posted', 'failed', 'skipped']);

/**
 * What became of one source. No `receivable_base`: it is an amount the caller may not be allowed to
 * see (a plain object drops it from an answer).
 */
export const ledgerPostingSchema = z.object({
  id: z.string(),
  source: z.string(),
  sourceId: z.string(),
  state: ledgerPostingStateSchema,
  /** The refusal code; empty when there is none. */
  issue: z.string(),
  detail: jsonObjectSchema,
  attempts: z.number().int().nonnegative(),
  legalEntityId: z.string().nullable(),
  date: day.nullable(),
  document: z.object({ typeId: z.string(), id: z.string(), ref: z.string() }).nullable(),
  entry: z.object({ typeId: z.string(), id: z.string(), number: z.string() }).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** Without `state` the server lists the `failed` rows. */
export const ledgerPostingsListInputSchema = z.strictObject({
  state: ledgerPostingStateSchema.optional(),
  legalEntityId: sentId.optional(),
  cursor: cursorText.optional(),
});

export const ledgerPostingsListSchema = z.object({
  rows: z.array(ledgerPostingSchema).max(50),
  nextCursor: z.string().nullable(),
});

export const ledgerPostingRetryInputSchema = z.strictObject({
  id: sentId,
  rate: decimalText.optional(),
  date: day.optional(),
});

export const ledgerPostingSkipInputSchema = z.strictObject({
  id: sentId,
  /** Kept in `jsonb`, which stores neither a NUL character nor half of a surrogate pair. */
  reason: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((text) => !text.includes('\u0000') && !/\p{Cs}/u.test(text), 'not storable text'),
});

export const ledgerReconcileInputSchema = z.strictObject({
  legalEntityId: sentId,
  from: day,
  to: day,
});

export const ledgerReconcileSchema = z.object({
  missing: z
    .array(
      z.object({
        source: z.string(),
        id: z.string(),
        ref: z.string(),
        date: day,
      }),
    )
    .max(500),
  /** More sources are missing than are listed. */
  more: z.boolean(),
  failed: z.number().int().nonnegative(),
});

export const ledgerPostNowInputSchema = z.strictObject({
  source: sourceKey,
  sourceId: sentId,
});

// ---------- tax accounts ----------

/** The accounts of one tax code of a country pack; `null` is unmapped. */
export const ledgerTaxAccountSchema = z.object({
  packId: z.string(),
  taxCode: z.string(),
  category: z.string().nullable(),
  outputAccountId: z.string().nullable(),
  inputAccountId: z.string().nullable(),
  reverseOutputAccountId: z.string().nullable(),
  reverseInputAccountId: z.string().nullable(),
  salesAccountId: z.string().nullable(),
  version: z.number().int().nonnegative(),
});

/** Asked for by legal entity: the entity's country pack decides which codes there are. */
export const ledgerTaxAccountsListInputSchema = z.strictObject({
  legalEntityId: sentId,
});

export const ledgerTaxAccountsListSchema = z.object({
  rows: z.array(ledgerTaxAccountSchema),
});

/** An account not sent is unchanged; `null` unmaps it. */
export const ledgerTaxAccountsSetInputSchema = z.strictObject({
  legalEntityId: sentId,
  taxCode: taxCodeText,
  expectedVersion: z.number().int().nonnegative().optional(),
  outputAccountId: sentId.nullable().optional(),
  inputAccountId: sentId.nullable().optional(),
  reverseOutputAccountId: sentId.nullable().optional(),
  reverseInputAccountId: sentId.nullable().optional(),
  salesAccountId: sentId.nullable().optional(),
});

export const ledgerTaxAccountsFromPackInputSchema = z.strictObject({
  legalEntityId: sentId,
});

export const ledgerTaxAccountsFromPackSchema = z.object({
  mapped: z.array(z.string()),
  unmapped: z.array(z.string()),
});
