STATUS: DONE

# TOF2S04: staff procedures for prices

`plans.prices`, `plans.priceMake`, `plans.priceAdopt`, `plans.priceUse` and `plans.priceStop` are in the staff API (`packages/server-admin/src/procedures/plan-prices.ts`). The alert `billing_price_differs` has its words, is mailed, leads to the plan's page and is closed by a person with a note. `packages/server/**` and `src/prices/**` are unchanged.

## Done when

All runs are of the final code.

| Command | Result |
| --- | --- |
| the plan's `test -s` check of the two files | exit 0 |
| `grep -qE '^- TOF2S04: ' docs/DECISIONS.md && grep -q 'billing_price_differs' docs/RUNBOOK.md` | exit 0 |
| `node tools/checks/frozen.mjs` | exit 0, 54 frozen files match the manifest |
| `node tools/verify.mjs --only typecheck` | exit 0 |
| `node tools/verify.mjs --only lint` | exit 0 |
| `node tools/verify.mjs --only check` | exit 0, `selftest ok: 350 fixtures of 51 checks` |
| `pnpm test packages/api-contract-admin/` | exit 0, 3 files, 175 passed |
| `pnpm test packages/server-admin/ --shard 1/2` | exit 0, 139 files passed and 2 skipped, 2772 tests passed and 2 skipped |
| `pnpm test packages/server-admin/ --shard 2/2` | exit 0, 141 files passed and 1 skipped, 2253 tests passed and 2 skipped |
| `pnpm test apps/admin/` | exit 0, 62 files, 1838 passed |

The first run of `check` was red (`no-crm-code`, `logical-css`), for names in the new files. They were renamed (see Deviations) and everything above ran again. The plan's check that reads this report could not be run, because nothing runs after it; the three lines it looks for are below. None of the skipped tests is of this step.

Each item, by its test in `packages/server-admin/test/plans/prices.test.ts` (54 tests) unless another file is named:

- **Each procedure, each refusal, what the stand-in was asked.** A `describe` per procedure.
- **Two with one version.** For make, take over and use: one after the other and at the same moment. For stop: one after the other. For all four: the plan is changed by somebody else while the write waits for the lock ("the plan is changed while it waits for the lock: stale").
- **The same `priceMake` twice:** one line, one price at Stripe, a second row with `repeated: true`; also by a colleague and with an old version.
- **`take_over_first`** with tax `exclusive` and `unspecified`; after the takeover it goes through. A plan without any price: at once.
- **`priceUse` of a line archived, changed (amount, tax) or gone at the stand-in, or not answered for:** refused, and the old line stays in use.
- **`support`** reads and is refused each write, without a request to Stripe. The lists in `gate`, `coverage`, `no-record-data` and `contract` pass with the new rows.
- **The log:** one row per change with amount, currency, interval, tax, mode, before and after. Every refusal is compared with the log and the lines of before. A row that cannot be written takes the change with it.
- **Companies:** noted payers, unnoted payers, a trial with a stored price, companies that left the plan, ended or closed ones, and one noted for a line of another plan.
- **The alert:** `fleet/text.test.ts` (words for each reason), `fleet/alerts-resolve.test.ts` (closed with a note for each reason; opens again while the price is wrong; the mail; the daily query of `docs/RUNBOOK.md`).

To see whether the tests notice, I took three guards out together (the lock, the check before use, `stale` after a takeover by somebody else): six tests failed. The file was then put back and compared byte for byte.

## The questions of the orchestrator

- **Where `priceMake` compares the version, and what is left of the window.** `makePrice` takes its database as an argument. The procedure gives it one whose transactions first lock the plan's row and, while the line is not there yet, compare the version. So the comparison and the writing of the line are one transaction under one lock: no window is left there. Of two with one version the second waits, finds the other's line and is `stale`, before Stripe is asked. What can still change is the time between the written line and the price being ready: another person's change then does not stop the work. That does no harm, because making a price puts nothing in use.
- **`priceAdopt`** compares in `written`, without the new line. When somebody else took the plan over first, `adoptPrice` says `taken_over`; on a version that is no longer the one of now, the procedure answers `stale`.
- **`priceUse` and `priceStop`** lock the plan `for no key update`, never `for update`, and touch no signup.
- **What nothing can hold:** between the check of a line at Stripe and the commit, somebody can change the price at Stripe. `chargedPrice` reads it again at each sale.
- **The input before `makePrice`.** The currency is checked with `f.money` of `@erp/settings-registry`. This package depends on it already, and it asks `isCurrency` of `@erp/money`; neither `@erp/server` nor `@erp/config` exports that list. Capitals and a whole number of 1 or more are checked at the same place. A currency whose amounts Stripe does not explain is `currency_not_supported`, before a line is written.
- **What is left of that.** The product's list also has codes that Stripe most likely does not take (gold, `XAU`, for example). Such a line stays in `making`, and staff get `stripe_refused`, not `not_answered`, so nobody tries for ever.

Deviations:
- **The field `companies` of a line is called `tenantCount`.** The check `no-crm-code` refuses the word in platform code and is protected. `planSchema` already says `tenantCount` for the same thing.
- **`todayProblem` is added** (`not_answered`, `not_readable` or null). Without it, `today: null` would say "no price" when Stripe only did not answer.
- **More refusals than the brief names:** `stripe_refused`; `not_ready` for the use of a line in `making`; `other_mode` also for `priceStop`.
- **A use of a line in use, and a stop of one that is not, end well** and have a row with `changed: false`.
- **`unnoted` also counts** a payer whose noted price is a line of another plan. Closed workspaces are in no number.
- **An answer waits at most 5 seconds for Stripe;** what was not said by then is `not_answered`.
- **Mail.** No alert that the server of the clients writes was mailed until now, and the brief wants this one mailed. `mailWrittenAlerts` in `fleet/alerts.ts` does it, called from the `rules` part in `fleet/alert-rules.ts`; the label of the button is in `fleet/text.ts`. The last two files are outside "Owns". A rule of the engine was not possible: it would resolve an alert that is written while it looks.
- **New file outside "Owns":** `packages/server-admin/src/auth/plan-tenants.ts`. SQL that reads `auth.subscription` is allowed only in that folder. Also `packages/api-contract-admin/src/index.ts`, for the exports.
- **Edit and Write.** The brief wants source files changed by them only. I changed four test files partly with short scripts (`gate.test.ts`, `no-record-data.test.ts`, `contract.test.ts`, `alerts-resolve.test.ts`), and let biome format the new files. Every other change of code went through Edit and Write.

Existing code: nothing was searched for outside; the step is the platform's own code. Reused: `makePrice`, `adoptPrice`, `checkLine`, `priceObjectOf`, `priceView`, `billingMode`, `tenant_held_price`, `hashValue`, `f.money`, the audit scope and the sending of alerts. No dependency was added.

Refused commands: none.

Skipped: none. No live check belongs to this step.

Deploy: nothing to run. No migration, variable or online step. `ALERT_EMAILS` is used as it is: where it is set, `billing_price_differs` is mailed from now on.

Not verified: Stripe itself was not asked. That covers which currencies and amounts it refuses, and that it does so with an invalid-request error, on which `stripe_refused` rests. What `docs/RUNBOOK.md` says can be done at Stripe (activating an archived price, taking away a second currency) is from knowledge of Stripe, not tried. `pnpm verify` as a whole, `packages/server/` and the browser suites were not run.

To know: a plan whose price by lookup key is 0 cannot be taken over (`no_price`), and no other price of it can be used before (`take_over_first`); that price has to be archived at Stripe first.

Plan changes needed:
- TOF2S05: read `tenantCount` where its brief says companies; show `todayProblem` in words; have words for `stripe_refused`, `not_ready`, `other_mode`, `price_exists`, `seen_differs`, `taken_over`, `no_price`, `tax_unspecified`, `currency_not_supported`. "Finish" sends the line's own id and values, with any version.

## Closing block

Verify: not run whole; frozen, typecheck, lint and check exit 0; `packages/api-contract-admin/`, both server-admin shards and `apps/admin/` green
Browser time added: none
States: no screen in this step
Keyboard: no screen in this step
Deviations: `companies` is `tenantCount`; `todayProblem` added; the alert is mailed by the fleet tick; four test files partly changed by script
Plan changes needed: TOF2S05, as above
For the chain session: start one GitHub run on the draft pull request now. Nobody uses `plans.priceUse` for a second price before S07 is in. The independent review is still owed
