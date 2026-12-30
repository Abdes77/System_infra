// `ledger`: the ledger core (docs/design/part-18.md 4.2). Every procedure needs the feature
// `ledger.core` (else NOT_FOUND). A workspace whose configuration has no ledger types answers
// NOT_FOUND with the reason `ledger_not_installed`; every other NOT_FOUND has no data. Installing the chart and changing the settings need the grant
// `customize` (else FORBIDDEN); posting and reversing need the action `post` on the entry's type,
// which the server checks on the record, so their meta names no grant.
//
// The group is composed from one file per track: a later track (T18A, T18R, T18V, T18S) writes its
// procedures in its own file here and adds one import and one member to `ledger` below.

import { z } from 'zod';
import { ERRORS } from '../errors.ts';
import { type ProcedureMeta, procedure } from '../meta.ts';
import {
  ledgerChartInstallInputSchema,
  ledgerChartInstallSchema,
  ledgerEntryCheckInputSchema,
  ledgerEntryCheckSchema,
  ledgerEntryPostInputSchema,
  ledgerEntryPostSchema,
  ledgerEntryReverseInputSchema,
  ledgerEntryReverseSchema,
  ledgerSettingsGetInputSchema,
  ledgerSettingsSchema,
  ledgerSettingsSetInputSchema,
} from '../schemas/ledger.ts';

const coreMember = { feature: 'ledger.core', scope: 'tenant' } as const;
const coreAdmin = { ...coreMember, grant: 'customize' } as const;

/** `procedure` whose NOT_FOUND may say why. */
const ledgerProcedure = (meta: ProcedureMeta) =>
  procedure(meta).errors({
    NOT_FOUND: { ...ERRORS.NOT_FOUND, data: z.object({ reason: z.string() }).optional() },
  });

export const ledger = {
  chart: {
    /** Adds the accounts of the entity's country pack whose number is free; changes none. */
    install: ledgerProcedure({ ...coreAdmin, effect: 'change' })
      .input(ledgerChartInstallInputSchema)
      .output(ledgerChartInstallSchema),
  },
  entries: {
    /**
     * The sums and issues of an entry the caller may read, as posting would judge its lines.
     * `FORBIDDEN` (reason `ledger_fields_hidden`) when the caller lacks what the sums are made of.
     */
    check: ledgerProcedure({ ...coreMember, effect: 'read' })
      .input(ledgerEntryCheckInputSchema)
      .output(ledgerEntryCheckSchema),
    /** `CONFLICT` (reason `version`, with the entry as `current`) when `expectedVersion` is stale. */
    post: ledgerProcedure({ ...coreMember, effect: 'change' })
      .input(ledgerEntryPostInputSchema)
      .output(ledgerEntryPostSchema),
    /** Posts a second entry with debit and credit swapped; the original keeps its lines. */
    reverse: ledgerProcedure({ ...coreMember, effect: 'change' })
      .input(ledgerEntryReverseInputSchema)
      .output(ledgerEntryReverseSchema),
  },
  settings: {
    /** `FORBIDDEN` to a caller who may not read accounts: the answer names them. `set` too. */
    get: ledgerProcedure({ ...coreMember, effect: 'read' })
      .input(ledgerSettingsGetInputSchema)
      .output(ledgerSettingsSchema),
    /** `CONFLICT` (reason `version`) when `expectedVersion` is stale. */
    set: ledgerProcedure({ ...coreAdmin, effect: 'change' })
      .input(ledgerSettingsSetInputSchema)
      .output(ledgerSettingsSchema),
  },
};
