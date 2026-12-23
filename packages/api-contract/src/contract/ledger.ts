// `ledger`: the ledger core (docs/design/part-18.md 4.2). Every procedure needs the feature
// `ledger.core` (else NOT_FOUND). Installing the chart and changing the settings need the grant
// `customize` (else FORBIDDEN); posting and reversing need the action `post` on the entry's type,
// which the server checks on the record, so their meta names no grant.
//
// The group is composed from one file per track: a later track (T18A, T18R, T18V, T18S) writes its
// procedures in its own file here and adds one import and one member to `ledger` below.
//
// Not part of `contract` yet: T18LS14 joins the group together with its handlers.

import { procedure } from '../meta.ts';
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

export const ledger = {
  chart: {
    /** Adds the accounts of the entity's country pack whose number is free; changes none. */
    install: procedure({ ...coreAdmin, effect: 'change' })
      .input(ledgerChartInstallInputSchema)
      .output(ledgerChartInstallSchema),
  },
  entries: {
    /** The sums and issues of an entry the caller may read, as posting would judge its lines. */
    check: procedure({ ...coreMember, effect: 'read' })
      .input(ledgerEntryCheckInputSchema)
      .output(ledgerEntryCheckSchema),
    /** `CONFLICT` (reason `version`) when `expectedVersion` is stale. */
    post: procedure({ ...coreMember, effect: 'change' })
      .input(ledgerEntryPostInputSchema)
      .output(ledgerEntryPostSchema),
    /** Posts a second entry with debit and credit swapped; the original keeps its lines. */
    reverse: procedure({ ...coreMember, effect: 'change' })
      .input(ledgerEntryReverseInputSchema)
      .output(ledgerEntryReverseSchema),
  },
  settings: {
    get: procedure({ ...coreMember, effect: 'read' })
      .input(ledgerSettingsGetInputSchema)
      .output(ledgerSettingsSchema),
    /** `CONFLICT` (reason `version`) when `expectedVersion` is stale. */
    set: procedure({ ...coreAdmin, effect: 'change' })
      .input(ledgerSettingsSetInputSchema)
      .output(ledgerSettingsSchema),
  },
};
