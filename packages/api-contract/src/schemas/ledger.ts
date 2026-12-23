// The Zod forms of the ledger core (docs/design/part-18.md 4.2): the settings of a legal entity's
// ledger, and the inputs and answers of `ledger.*`. The keys of roles, account kinds and issues are
// plain strings here: this package may not import `@erp/ledger` (`.dependency-cruiser.cjs`), so
// whether a role exists and an account fits it is checked in the server.
import { z } from 'zod';
import { recordRowSchema } from './records.ts';

/** The most roles one `ledger.settings.set` may map. */
export const LEDGER_ACCOUNTS_MAX = 100;
/** The longest description of a reversal. */
export const LEDGER_DESCRIPTION_MAX = 500;
/** The largest version the columns hold (`integer`). */
const VERSION_MAX = 2_147_483_647;

/** A lower-case UUID, as `newId()` makes them. */
const ledgerId = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
/** A day that exists in the calendar, `YYYY-MM-DD`; there is no year 0, and the database refuses it. */
const calendarDay = z.iso.date().refine((day) => !day.startsWith('0000'));
/** The shape of a role key of `ACCOUNT_ROLES`; whether the role exists is the server's check. */
const roleKey = z.string().regex(/^[a-z][a-z_]{0,39}$/);

/** `commandId`: a UUID the client makes per user action; a repeat writes nothing twice. */
export const ledgerChartInstallInputSchema = z.strictObject({
  legalEntityId: ledgerId,
  commandId: ledgerId,
});
/** Account numbers created and left alone (the number was taken), and the role keys filled. */
export const ledgerChartInstallSchema = z.object({
  added: z.array(z.string()),
  skipped: z.array(z.string()),
  rolesSet: z.array(z.string()),
});

export const ledgerEntryCheckInputSchema = z.strictObject({ id: ledgerId });
/**
 * What an entry sums to, in minor units of `currency`; `difference` is debit minus credit. The sums
 * are plain numbers, not safe integers: a draft whose lines add up past that range is answered with
 * the issue `out_of_range`, not with an error.
 */
export const ledgerEntryCheckSchema = z.object({
  debit: z.number(),
  credit: z.number(),
  difference: z.number(),
  currency: z.string(),
  issues: z.array(z.object({ path: z.string(), code: z.string() })),
});

export const ledgerEntryPostInputSchema = z.strictObject({
  id: ledgerId,
  expectedVersion: z.number().int().min(1).max(VERSION_MAX),
  commandId: ledgerId,
});
export const ledgerEntryPostSchema = recordRowSchema;

/** Without `date`: the day of the original. Without `description`: the server's own text. */
export const ledgerEntryReverseInputSchema = z.strictObject({
  id: ledgerId,
  date: calendarDay.optional(),
  description: z.string().max(LEDGER_DESCRIPTION_MAX).optional(),
  commandId: ledgerId,
});
/** The id and the number of the new entry. */
export const ledgerEntryReverseSchema = z.object({ id: z.string(), number: z.string() });

export const ledgerSettingsGetInputSchema = z.strictObject({ legalEntityId: ledgerId });
export const ledgerSettingsSetInputSchema = z.strictObject({
  legalEntityId: ledgerId,
  /** The `version` of the settings read before; 0 while nothing is stored. */
  expectedVersion: z.number().int().min(0).max(VERSION_MAX).optional(),
  patch: z.strictObject({
    /** Role key to account id; `null` clears the role, a role left out keeps its account. */
    accounts: z
      .record(roleKey, ledgerId.nullable())
      .refine((accounts) => Object.keys(accounts).length <= LEDGER_ACCOUNTS_MAX)
      .optional(),
    autoPost: z.boolean().optional(),
    autopostFrom: calendarDay.nullable().optional(),
  }),
});

/** The ledger settings of one legal entity; without a stored row the defaults at version 0. */
export const ledgerSettingsSchema = z.object({
  legalEntityId: z.string(),
  /** The chart installed; empty before the first install. */
  chart: z.string(),
  /** Role key to account id; `null`: not mapped. */
  accounts: z.record(z.string(), z.string().nullable()),
  autoPost: z.boolean(),
  /** `YYYY-MM-DD`; `null`: no start day. */
  autopostFrom: z.string().nullable(),
  /** Every role there is, the account kinds it takes and the part of the product that uses it. */
  roles: z.array(z.object({ key: z.string(), kinds: z.array(z.string()), usedBy: z.string() })),
  version: z.number().int(),
});

export type LedgerSettings = z.infer<typeof ledgerSettingsSchema>;
