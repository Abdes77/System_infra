STATUS: BLOCKED

# TOF2S02: prices as lines in the platform database

The step is built and its own tests pass. One test of `packages/server-admin` is red, and only a file this step may not change can make it green.

## What blocks it

The brief asks for `tenant_billing.price_id`. The export of a company names every column of that table in one of two lists in `packages/server-admin/src/lifecycle/export.ts`, and `packages/server-admin/test/export-delete/export-delete.test.ts` ("names every platform column it archives: a new column is left out until somebody decides") is red until the new column is in one. The brief freezes all of `packages/server-admin`, and the plan protects its `src`. The gate runs this test (`pnpm test packages/server-admin/`, one of the two shards). It says:

```
AssertionError: tenant_billing: expected [ 'billing_user_id', …(12) ] to deeply equal [ 'billing_user_id', …(11) ]
+   "price_id",
```

The test is right and nothing is wrong with it: somebody has to decide whether a company's export holds the column. Needed: leave to change `export.ts` in this step, and this entry at the end of `PLATFORM_COLUMNS_LEFT_OUT`:

```ts
  {
    table: 'tenant_billing',
    column: 'price_id',
    reason: "a copy for staff's lists; it never decides a charge",
  },
```

That is my proposal, not tried, because the file is frozen. The other possibility is `'price_id'` in `columns` of `tenant_billing`, which puts the id in the customer's archive. I did not edit the file, and did not leave the column out or put it elsewhere to get round the test.

## Done when

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node tools/checks/frozen.mjs` | exit 0 |
| `ERP_SLOW_TESTS=1 pnpm test packages/db/test/platform/plan-prices` | exit 0, 35 passed |
| `pnpm test packages/db/ packages/api-contract/ packages/api-contract-admin/` | exit 0, 248 files, 5796 passed |
| `pnpm test packages/server/test/isolation/` | exit 0, 91 files, 4997 passed |
| `pnpm test packages/server/test/billing/ packages/server/test/signup/ packages/server-admin/` | **exit 1**: 1 failed (above), 4728 passed, 8 skipped |

All in `packages/db/test/platform/plan-prices.test.ts` unless named:

- **Holds: a line is a record.** Three tests named O1. As the owner every named column, the id and a set `used_from` refuse a change (23001); DELETE and TRUNCATE, also by cascade, are refused. `erp_admin` reads both tables and writes neither (42501).
- **Holds: one in use.** Two tests named O2. Twenty `plan_price_use` on twenty connections, with a reader beside them, leave one in use, and the reader only ever saw one. A rolled-back one leaves the old line as it was.
- **Holds: the staff functions**, each case as `erp_migrator` and as `erp_admin`: `add`, `ready`, `use`, `stop`, `everInUse`, the sale currency in both modes, and `plan_price_hold_started` for each kind of signup the brief lists.
- **Holds: the client functions as `erp_client`**, with their refusals, `tenant_held_price` before and after each state of a subscription and after a change of plan. Staff functions and both tables are refused.
- **Holds: at the same moment.** A change of price holds up no new signup; `signup_set_price` waits and then answers by the outcome; taking over does not deadlock with it; `plan_price_hold_started` waits for a signup being provisioned and passes over it once it subscribed.
- **Holds: both orders of migration.** `plan-prices-migrate.slow.test.ts` migrates one database from nothing, and gives another 4220 after 59xx. Both end with the same tables, rights and functions. It is a slow test, as `test/dated/scratch.ts` asks, so the gate does not run it; I did.
- **Holds: isolation inputs, `client-functions.test.ts`, `platform-api.test.ts`, CF-7, the DECISIONS line.**
- **Does not hold: every short command of this step in the plan exits 0.** The server-admin shard with the test above fails.

Deviations:
- `Signup.priceId` is `priceId?: string`, absent while there is no price, not `string | null`. The frozen `packages/db/test/contract/platform-api.test.ts` compares whole signups from `signup_create`, `signup_mark_paid`, `signup_set_offer` and `signup_get`; a `priceId: null` made it red in each form I tried.
- `packages/server/test/isolation-inputs/definer-functions.ts` is not under "Owns". It got the inputs of the five staff functions, without which the isolation suite fails.
- The list of functions the client may not run, in `client-functions.test.ts`, grew by the five staff functions.
- Beyond the brief the trigger also refuses a change of the id and the clearing of `used_from`.
- Left open by the brief and chosen (also in `docs/DECISIONS.md`): who made a line is not part of its content for `plan_price_add`; `signup_set_price` answers true for the price a signup already has, whatever became of the signup or the line; a second Stripe id gives `PRICE_EXISTS`; the alert is `critical`.
- Formatting of the edited files was done by `biome check --write`.

Existing code: no search made; the step is platform-specific.

Refused commands: none.

Skipped: none.

Deploy: one additive migration, `platform/4220_plan_prices.sql`, before the code (`pnpm db:migrate`). No variable and no online step.

Not verified: the proposed entry in `export.ts`; the shards of `packages/server/` outside isolation, billing and signup, and a whole `pnpm verify`, which the gate runs; how the staff page shows the alert, which has no text of its own yet and gets the general one.

Plan changes needed:
- This step: leave to change `packages/server-admin/src/lifecycle/export.ts`, as above.
- S06: test `signup.priceId` for absent, not for `null`.
- S03 or S04: a text for the alert `billing_price_differs` in `packages/server-admin/src/fleet/locales/en.json`, and whether a person closes it by hand (`CLOSED_BY_PERSON`).

## Closing block

Verify: not run whole; typecheck, lint, check and frozen exit 0; db, contracts and isolation green; one server-admin test red
Browser time added: none
States: no screen in this step
Keyboard: no screen in this step
Deviations: `priceId` absent instead of null; inputs added in `definer-functions.ts`
Plan changes needed: leave to change `export.ts` for the new column; two notes for S03, S04 and S06
For the chain session: decide whether a company's export holds `tenant_billing.price_id`; the independent review is still owed
