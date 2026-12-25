STATUS: DONE

Verify: exit 0 in 3446 s (2553 test files, 112080 tests)

**This is attempt 2.** The gate of attempt 1 failed on plan files committed by the orchestrator after the step was issued, not on this work. No code and no test changed since the full run: the work stands in commit 8e98b7c15, `git diff 8e98b7c15 -- packages tools package.json pnpm-lock.yaml` is empty, and `autobuild/reports/TADSS25a.verify.json` is the record of that run. The tool had deleted this report; it is written again. The full run was not repeated. The results below are of attempt 1 unless a line says otherwise.

The recorded run was the second full run. The first (3617 s) had one red test in 112,080: `packages/records/test/rollup/store-answer.test.ts`, "memory-separate: …", over its 5 s limit by 6 ms. This track does not touch the file; it passes alone (47 of 47). Written down as TADS-F9 in `autobuild/FINDINGS.md`. The local databases were made anew before each run.

## For the reviewer to judge first

**Our fee shown as 0 when nobody knows it.** Contract section 14: "Unknown is a member, never 0". In `results`, `rows[].feeMinor` and `total.feeMinor` are plain numbers, and `adsReport` works out the fee with `feeBpOf` (`packages/server/src/advertising/report/report.ts`), which answers 0 without a money port. A managed account with spending and no port is then shown with a fee of 0, and neither `known` (was a figure read) nor `notKnown` (not in `results`) says that the fee is unknown. The brief names no member for it, and `packages/server` was not to be changed, so I added none. The form as it stands does not keep the rule here. The repair would be a nullable `feeMinor` in the row and the total, or a `feeKnown` beside `customersKnown`, with TADSS07d filling it.

After that: Deviations 1, 2, 4 and 6.

## Done when

- **A null without a line in `notKnown`, or named and not null, fails; a need with a bad link fails; no staff id without a name**: tables of `advertisingBudgetQuoteOutputSchema`, `…BudgetGet…`, `…BudgetSet…`, `…StartOutputSchema`; `advertisingNeedSchema` refuses 19 links (`http`, other host, user part, port, look-alike letter, Stripe's page); "never answer a staff id without its name beside it" walks all 16 staff answers and finds 12 members. Pass, with the exceptions in Deviations 1 and 8.
- **Quote, set and the amount of `start`: one form, one list of errors, the same objects**: "takes one amount and one list of errors for quote, set and start" (`toBe`). `budget.get` with `mayOrder: false` and an open charge fails. Pass.
- **Table test over the five screens**: `SCREENS` in both test files, 61 rows for the customer's three and 54 for the staff's two; each member is looked up in the contract, and every procedure is used by at least one row. Pass.
- **Every object strict; null and 0 told apart in each nullable amount; an unnamed member fails; no staff word reaches a tenant**: a walk over each input and answer, `withStranger` over each accepted value, and a list of the 15 places of a tenant's answer that take a sentence (names, texts of the terms, ids of a platform, time zone). Pass.
- **Type test of a client; `check:contract`; root contracts unchanged**: `calls` in both test files compiles only with every procedure (12 and 16). `pnpm check:contract`: `contract ok: … 1010 procedures compared`, exit 0. Neither root contract and nothing in `packages/server` is among the files of the commit.
- `node autobuild/steps/tads-checks.mjs tests packages/api-contract/test/advertising-schemas.test.ts packages/api-contract-admin/test/advertising-schemas.test.ts`: 2 files, 245 tests passed, `tads-checks tests: ok`.
- `node autobuild/steps/phases.mjs`: `typecheck: exit 0`, `lint: exit 0`, `check: exit 0`.
- `node autobuild/steps/tads-checks.mjs only TADSS25a`: attempt 1, before the commit: `10 files, all its own`, exit 0. Run again now: `0 files, all its own`, exit 0. It sees none because the work is committed already, under a message that does not begin with the step's id. I compared the ten code files of 8e98b7c15 with its pattern by hand: all ten fit.
- `tads-checks.mjs scope` and `needs tadk tadh`: run again now, exit 0.
- 13 faults planted one at a time in the forms and the contract (each rule of `notKnown`, the admin rule, the sum, the host, the feature of `stop`, a bare staff id, …): each turned a test red, each was put back.

Landing alone: proven on `origin/main` 3709b473e in a worktree, typecheck, check and tests exit 0, but `packages/api-contract/src/schemas/index.ts` must be merged, not copied.
- Files copied whole: `packages/api-contract/src/{index,schemas/advertising,contract/advertising/core}.ts`, `packages/api-contract/test/advertising-schemas.test.ts`, `packages/api-contract-admin/src/{index,advertising/schemas,advertising/tenant,advertising/plans,advertising/changes}.ts`, `packages/api-contract-admin/test/advertising-schemas.test.ts`.
- `packages/api-contract/src/schemas/index.ts`: `main` has a line for `finance.ts` that this branch lacks, so a whole copy would take it away. Only the line `export * from './advertising.ts';` was added there (it is TADSS25b's; this step did not change the file).
- `pnpm install --offline --frozen-lockfile`: exit 1, `main` has a package that is not in the local store (`officeparser`). `pnpm install --prefer-offline --frozen-lockfile`: exit 0.
- `node tools/verify.mjs --only typecheck`: exit 0. `--only check`: exit 0. `npx biome check` of both packages: exit 0. `pnpm test packages/api-contract packages/api-contract-admin`: 11 files, 386 tests, exit 0. The worktree is removed.

Decision line: `- TADSS25a: the forms of the advertising procedures are whole and their contracts written, not mounted. Null means "nobody can say" and is named in notKnown, never 0; in budget.get "now" names the fee; budget.set may answer chargeMinor null; a page to pay at is asked for only while something is left to pay. results has a form of its own (advertisingResultsAnswerSchema), the older one stays what adsReport answers until TADSS07d. A staff id is always { id, name | null }.`

Deviations:
1. `paymentUrl` of `budget.set` and `start` may be null without a line when nothing is left to pay (charged, held back, or 0). No word of `because` fits "not needed", and TADY's port says null there too. While something is owed, null must be named.
2. `chargeMinor` of `budget.set`, and `feePercent` and `monthly.feeMinor` of `budget.quote`, may be null, named by `now`. Without a money port nobody knows the fee, and the forms of the brief left only 0.
3. `budget.get` has `notKnown` (contract section 14 asks for it, the brief's list does not name it). There `now` stands for the fee, because the list of words is closed.
4. The whole answer of `results` is `advertisingResultsAnswerSchema`, an extension of `advertisingResultsOutputSchema`. The old name is what a server test checks `adsReport` against today; new required members there would have turned it red before TADSS07d, and optional ones would leave the screens guessing.
5. `platformFeeUnknownMinor` is null exactly when `platformFeeMinor` is; the brief has it never null, which would show unknown as 0.
6. The list of `start` holds, beside its own, the codes of `chargeRefusal` that can meet it (`platform_stop`, `stage`, `above_wanted`, `no_money_port`) and `stopping`, a word of mine for a start during `stopping`; I found no document that names one.
7. More members than the brief names, found by drawing the screens: `currency`, `campaignKey` and `guardReasons` of a change; `currency` of a change in the preview; `problemsLeftOut` of `plans.get` and `.save` too; and the staff names `modeSetBy`, `setBy`, `stoppedBy`, `stopped.by`, `savedBy`, `launchedBy`, `decidedBy`, `undoneBy`.
8. `minimum` of `budget.get` may be null and is not in `notKnown`: it is a limit, no charge, and there is no word for it.

Plan changes needed: TADSS07d, 12b, 19d, 25c, 26a and 26b, each below.
- TADSS07d: `ReportRow` becomes `schemas.AdvertisingResultsRow`, and `report.test.ts` checks against `advertisingResultsAnswerSchema`. `needLink` takes its hosts from `ADVERTISING_LINK_HOSTS`. `amountMinor` of `openCharge` and `chargeMinor` hold the tax as soon as it is known, as TADY's `chargeMinor` does.
- TADSS07d, open: the fee nobody knows in `results` (above, "For the reviewer to judge first"). Its brief needs the member once it is decided.
- TADSS12b, 19d: `notKnown` as in Deviations 1 to 3. `start` that takes newer terms alone in `starting`, with nothing paid, needs the address or a line for `payment_page`. 19d uses the code `stopping`, or has the form changed.
- TADSS25c: `results` answers `advertisingResultsAnswerSchema`. Refusals are of `advertisingErrors`; `total_changed` and `DAYS_NOT_KEPT` carry their figure in `message`.
- TADSS26a: the forms and contracts are exported already (`advertisingTenant`, `advertisingLimits`, `advertisingForms`). The table holds only the kind of who set a limit (`ads_limits.set_by`) and nobody for a mode; `setBy` and `modeSetBy` have to come from the audit rows, else null.
- TADSS26b: the same for `launchedBy`; `savedBy` is `ads_plan_versions.by`.

Provides: from `@erp/api-contract`: `advertising` (router: `budget.{quote,get,set}`, `start`, `stop`, `running`, `status`, `results`, `accounts.{connect,discover,identity,disconnect}`), `advertisingErrors`, and in `schemas`: `advertising<Procedure>{Input,Output}Schema`, `advertisingResultsAnswerSchema`, `advertisingResultsRowSchema`, `advertisingNotKnownSchema`, `advertisingChargeSchema`, `advertisingChargeRefusalSchema`, `advertisingBudgetSetErrorSchema`, `advertisingTotalChangedSchema`, `advertisingStartErrorSchema`, `advertisingResultsErrorSchema`, `advertisingNeedSchema`, `advertisingTermsSchema`, `advertisingOpenChargeSchema`, `advertisingFundsSchema`, `advertisingProtectionSchema`, `advertisingProtectionFits(account): boolean`, `ADVERTISING_LINK_HOSTS`, `ADVERTISING_LINKEDIN_PARAGRAPHS`.
- From `@erp/api-contract-admin`: `advertisingTenant` (`get`, `setMode`, `stop`, `start`), `advertisingLimits` (`set`, `setCeiling`), `advertisingPlans` (`list`, `get`, `preview`, `save`, `launch`, `end`), `advertisingChanges` (`list`, `get`, `decide`, `undo`), `advertisingLimitsErrors`, `advertisingChangesErrors`, `advertisingForms` (all staff schemas, `advertisingStaffSchema` and `advertisingChangeSchema` among them).
- To mount: `admin.advertising = { tenant, limits, plans, changes, managers, funds: { ...advertisingFunds.funds, fees: advertisingFunds.fees } }`.

Rule 14: no search, nothing generic here. Used: zod, `@orpc/contract` (`ContractRouterClient`), `procedure`, `adminProcedure`, `eachProcedure`, `contractToJson`, `localizedTextSchema`. No new package, no copied file.

Skipped: nothing.

Size: about 890 changed lines of code + 1,290 of tests; most of the tests are the tables.
