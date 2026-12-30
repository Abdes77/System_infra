STATUS: DONE

# TADSS07d: The small parts other tracks wait for

Verify: exit 0 in 2938 s (2563 test files, 112460 tests)

That is `tads-checks.mjs save TADSS07d` on databases made anew (the ten of `tools/db/lib.mjs` dropped, `db:setup`, both `db:migrate`, `tools/seed/platform.test.ts` 10 of 10). No code changed after it. It was the second start: the container restarted about four minutes into the first, which left no result and is not counted. No sign of a lack of memory was found, and the cause of the restart is not known. The databases were made anew again before the second.

## Done when

- **`adsReport` alone, as TADV asks it.** `report.test.ts`, "what nobody knows": no port and managed spending: `feeMinor` null in the row and in the total, in all three views; connected accounts alone: 0; both: the total's fee null, its spending known. A lead on a day without a figure: that row is `known` false. Each answer is parsed with `advertisingResultsAnswerSchema`.
- **`funds-view-port.test.ts`**: not registered, registered twice, taken away; a fake port whose quoted total is handed back: one unit less is `total_changed`, null is the payment page, and nothing is taken by either. Type cases in `ports.type-cases.ts`, held by typecheck: `maxTotalMinor` left out or `undefined`, a null tax without its reason, a total beside an unknown tax. Test files are not typechecked here, so I ran `tsc` once over the six test files of this step with a temporary config: no error.
- **`checks.test.ts`**: a table of all 11 action kinds (13 lines, `set_status` three times) with each effect, for the basis `runner` and `safety`; the list of kinds is typed against `ChangeAction`. Two checks that both hold: the first. A check that throws, and one whose SQL fails: a real row of the journal ends `waiting`, `check_failed`, with `attempt` 0. Both plants show: a raised cap that is not held, a lowered one that is.
- **`cap-units.test.ts`, `balance.test.ts`**: no filler, two, one that throws, `false`, `undefined`; true, false, true in one run, and known, null, known.
- **`needs.test.ts`**: a need of a request; a link of a code nobody registered; a code registered by another owner; states with, without and with a closed account; the wrong links and names of the brief and ten more, each shown without name and link; a provider that throws; two needs without a platform.
- **The report**: `known` false with null costs; `customersKnown` false for a foreign id and without a provider of customers; the total over two currencies equal in every view, null with a rate missing.
- `node autobuild/steps/tads-checks.mjs tests <the five files> packages/server/test/advertising/report`: 7 files, 171 tests passed, `tads-checks tests: ok`. All of `packages/server/test/advertising`: 51 files, 2,112 tests, exit 0.
- `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0. `scope`: ok. `attacks --step TADSS07d`: ok (no case names this step). `funds-port.ts` is unchanged.
- **Do the tests bite?** 20 faults planted one at a time: 19 turned a test red at once. One survived (the total by day counted rows without a figure); its test now covers all three views and turns red too. The scratch script lies outside the repository.

## Lines for the gate

Rule 14: nothing generic here (ports, registries and the report of the platform), so nothing was searched, copied or added; used what exists: the published forms of `@erp/api-contract`, `effect` and actions of `@erp/ads`, `convertAmount`, `readAccounts`, the journal.
Provides: the names below; every `register…` answers a function that takes its own entry away again.
- `funds-view-port.ts`: `registerFundsView(port: FundsViewPort): () => void`, `fundsView(): FundsViewPort | null`; types `FundsBudget`, `FundsRefusal`, `FundsTax`, `FundsQuote`, `FundsCharge`, `OpenCharge`
- `limits/cap-units.ts`: `registerCapUnits(platform, { confirmed(): Promise<boolean> })`, `capUnitsConfirmed(platform): Promise<boolean>`
- `limits/balance.ts`: `registerBalance(platform, { read, refresh })`, `readBalance(db, { id, platform }): Promise<BalanceReading | null>`, `refreshBalance(tx, { id, platform }): Promise<void>`
- `changes/checks.ts`: `ClaimCheck`, `ClaimCheckInput`, `ClaimHold`, `CLAIM_CHECKS`, `isAsked(asks, { change, effect }): boolean`, `askChecks(input, checks?): Promise<ClaimHold | null>`, `ClaimCheckError { hold }`; the wait reason `check_failed`
- `core/needs.ts`: `AdsNeed`, `registerNeeds(provider)`, `needsOf(db): Promise<AdsNeed[]>`, `registerNeedLinks(owner, { [code]: { host, path, parts? } })`, `needLink(code, parts?): string | null`
- `core/platform-states.ts`: `PlatformState`, `registerPlatformStates(provider)`, `platformStatesOf(db): Promise<PlatformState[]>`
- `core/mistake.ts`: `noteMistake(where, ids, error?): void`
- `report/report.ts`: `ReportRow` is `AdvertisingResultsRow`, `AdsReport` is `AdvertisingResultsAnswer`; `ReportTotal.feeMinor: number | null`; `convertedTotal(db, byDay)`

Size: 751 + 970 lines (100 of the 751 are type cases).

Deviations:
1. **A failed check cannot be written as a hold in the claim's own transaction.** The database driver commits no transaction in which a statement failed, also after a rollback to a savepoint (tried). So `askChecks` throws `ClaimCheckError`, and the claim must catch it and write `error.hold` in a second transaction. Uncaught, the change is still not sent, but it does not wait either.
2. `total_changed` always has `totalMinor`, and a null tax its reason, by type; the brief writes both looser.
3. `core/mistake.ts` is a file the brief does not name: `adsAlarm` (TADSS05d) does not exist yet, so the alarm `our_mistake` is one log line `ads.our_mistake` with ids and codes. It is **not counted** and reaches no listener until TADSS05d.
4. `needLink` answers null, with that log line, for a code or part that is wrong, instead of throwing: a throw would take all needs of its provider away.
5. A need without a valid code, platform or id is left out alone: it would fail the whole strict answer of `status`.
6. The type cases stand in `ports.type-cases.ts`, beside `binding.type-cases.ts` and for its reason.

For the reviewer to judge: a day has a row only when it has a figure, a lead or a customer. A day nobody read and nothing happened on has **no row**, not one with `known` false; `figuresThrough` is what says it. I read "a day not read: `known` false" so because the published form speaks of rows, and rows for every missing day would change the views TADSS25b settled.

Skipped: none (no live check in this step).

## For later steps

- TADSS15c: catch `ClaimCheckError` (deviation 1). An effect of null counts as raising in `isAsked`.
- TADSS05d: put `adsAlarm` in the place of `noteMistake`; its callers are the five files above that import it. `claim_check` is noted inside the claim's transaction, where `adsAlarm` may not be called: raise that one from the claim's catch.
- TADSS25c: `total` of `results` is in the answer of `adsReport` already; do not work it out again. `platformStatesOf` names only the platforms somebody spoke of.
- TADSS13c: `readBalance` judges no age and has no time limit; both are that step's.
- The comment of `advertisingResultsOutputSchema` ("until its rows are `AdvertisingResultsRow`") is out of date now. It is a file of the published form, so I left it.
