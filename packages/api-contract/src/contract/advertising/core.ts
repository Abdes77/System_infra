// `advertising.*` of the tenant (Q41.1185; docs/design/part-41.md 8.1): the budget, starting and stopping,
// what it costs and brings, and the accounts. Every procedure needs the grant `config.edit.workflows`, and
// none can be called with an API key. "Admin" below: the caller must also be in `tenantAdmins` at the
// moment of the call, else `FORBIDDEN`. An id of another tenant is `NOT_FOUND`.
//
// A refusal is `VALIDATION` with one issue whose `code` is of the procedure's list in `advertisingErrors`.
//
// `running`, `stop` and `accounts.disconnect` name the feature `core` and are lock-exempt: a customer can
// always see that ads run and stop them, at every billing stage and in a plan without advertising.
import { procedure } from '../../meta.ts';
import {
  advertisingAccountsConnectErrorSchema,
  advertisingAccountsConnectInputSchema,
  advertisingAccountsConnectOutputSchema,
  advertisingAccountsDisconnectInputSchema,
  advertisingAccountsDisconnectOutputSchema,
  advertisingAccountsDiscoverInputSchema,
  advertisingAccountsDiscoverOutputSchema,
  advertisingAccountsIdentityErrorSchema,
  advertisingAccountsIdentityInputSchema,
  advertisingAccountsIdentityOutputSchema,
  advertisingBudgetGetInputSchema,
  advertisingBudgetGetOutputSchema,
  advertisingBudgetQuoteInputSchema,
  advertisingBudgetQuoteOutputSchema,
  advertisingBudgetSetErrorSchema,
  advertisingBudgetSetInputSchema,
  advertisingBudgetSetOutputSchema,
  advertisingResultsAnswerSchema,
  advertisingResultsErrorSchema,
  advertisingResultsInputSchema,
  advertisingRunningInputSchema,
  advertisingRunningOutputSchema,
  advertisingStartErrorSchema,
  advertisingStartInputSchema,
  advertisingStartOutputSchema,
  advertisingStatusInputSchema,
  advertisingStatusOutputSchema,
  advertisingStopInputSchema,
  advertisingStopOutputSchema,
} from '../../schemas/advertising.ts';

const member = {
  feature: 'advertising.core',
  scope: 'tenant',
  grant: 'config.edit.workflows',
} as const;
const always = { ...member, feature: 'core', lockExempt: true } as const;

export const advertising = {
  budget: {
    /** What an amount costs, a month and at once. It charges and stores nothing. */
    quote: procedure({ ...member, effect: 'read' })
      .input(advertisingBudgetQuoteInputSchema)
      .output(advertisingBudgetQuoteOutputSchema),
    get: procedure({ ...member, effect: 'read' })
      .input(advertisingBudgetGetInputSchema)
      .output(advertisingBudgetGetOutputSchema),
    /**
     * Admin. In `starting` and `on` it charges at most `maxTotalMinor`; in `off` and `stopping` it only
     * stores the amount (`heldBy` `not_started`), and `start` charges it.
     */
    set: procedure({ ...member, effect: 'spend' })
      .input(advertisingBudgetSetInputSchema)
      .output(advertisingBudgetSetOutputSchema),
  },
  /** Admin. A second call with the same amount charges nothing twice and goes on where the first stopped. */
  start: procedure({ ...member, effect: 'spend' })
    .input(advertisingStartInputSchema)
    .output(advertisingStartOutputSchema),
  /** Answers at once; `refundNow` is for an admin. */
  stop: procedure({ ...always, effect: 'change' })
    .input(advertisingStopInputSchema)
    .output(advertisingStopOutputSchema),
  /** What somebody needs to know to stop, when `status` and `budget.get` are gone with stage or plan. */
  running: procedure({ ...always, effect: 'read' })
    .input(advertisingRunningInputSchema)
    .output(advertisingRunningOutputSchema),
  status: procedure({ ...member, effect: 'read' })
    .input(advertisingStatusInputSchema)
    .output(advertisingStatusOutputSchema),
  results: procedure({ ...member, effect: 'read' })
    .input(advertisingResultsInputSchema)
    .output(advertisingResultsAnswerSchema),
  accounts: {
    /** Admin. The connection was made with `connections.*`. */
    connect: procedure({ ...member, effect: 'change' })
      .input(advertisingAccountsConnectInputSchema)
      .output(advertisingAccountsConnectOutputSchema),
    discover: procedure({ ...member, effect: 'read' })
      .input(advertisingAccountsDiscoverInputSchema)
      .output(advertisingAccountsDiscoverOutputSchema),
    /** Admin. The tenant's Page for a managed account. */
    identity: procedure({ ...member, effect: 'change' })
      .input(advertisingAccountsIdentityInputSchema)
      .output(advertisingAccountsIdentityOutputSchema),
    disconnect: procedure({ ...always, effect: 'change' })
      .input(advertisingAccountsDisconnectInputSchema)
      .output(advertisingAccountsDisconnectOutputSchema),
  },
};

/** The codes of each procedure that has some of its own. `quote` has the list of `set`, the same object. */
export const advertisingErrors = {
  budget: { quote: advertisingBudgetSetErrorSchema, set: advertisingBudgetSetErrorSchema },
  start: advertisingStartErrorSchema,
  results: advertisingResultsErrorSchema,
  accounts: {
    connect: advertisingAccountsConnectErrorSchema,
    identity: advertisingAccountsIdentityErrorSchema,
  },
};
