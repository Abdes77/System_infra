# Review of TADSS07d

No fault in behaviour found. Two gaps in the tests are closed, and the open point of the report is judged and held by a test. Three things are missing in the money's view as the brief settled it; they are named below for TADSS12b and TADY, not changed here.

Review model: Fable
Changed after the full run: packages/server/src/advertising/ports.type-cases.ts, packages/server/src/advertising/report/report.ts, packages/server/test/advertising/funds-view-port.test.ts, packages/server/test/advertising/report/report.test.ts

**Product code changed: yes, two files under `src`, neither in what runs.** `ports.type-cases.ts` got one function that the product does not call (finding 1). `report.ts` got four lines of comment (the open point). No statement that runs in the server changed, so I see no need for a new full run; the builder's stands.

## The open point: a day nobody read has no row

**Judged: right as built.** A day that nobody read and on which nothing came has no row, and `figuresThrough` says that days are missing. A row with `known` false stands only for what has a lead or a customer and no figure.

- A row needs a platform and a currency. A row for every unread day would be one for each account, day and currency: up to 400 days, and for days still to come when `to` lies ahead.
- It would change the views TADSS25b settled, and the test that adds every row of every view.
- `known` true never meant "complete". Today's row is known and still grows. A day on which one of two accounts of a platform was read is known and too low. So completeness has one place, `figuresThrough`, and rows of `known` false for empty days would not make `known` say it.
- The published form agrees: `known` false is "no figure was read for it", and `figuresThrough` is "the last day the figures of every account are complete for".
- Nothing false is shown: no unread day gets a row of 0 that looks read.

Held now by a test (`report.test.ts`, "a day nobody read and on which nothing came has no row"), said in the comment of `adsReport` for its callers, and one line "TADSS07d (review)" in `docs/DECISIONS.md`.

## Found and changed

1. **Low: "a fake port that satisfies the type" was held by nothing.** The fake stood in `funds-view-port.test.ts`, and no test file of this package is typechecked (`tsconfig.json` includes `src` alone). A changed member of `FundsViewPort` would have left the test green. The fake now stands in `ports.type-cases.ts` as `caseFundsView`, where `pnpm typecheck` holds it; the test registers that one. Its paid answer now names the tax that is in the charge (it said 0 before).
2. **Low: "the total with a rate missing" was tested on `convertedTotal` alone.** The views by platform and by ad take another way to the total (`dayRows`). Added: with a rate missing, `adsReport` answers `total` null in all three views.

## The money's view, on paper

I wrote TADY's `setBudgetUpTo` against the types, from `funds/set-budget.ts` of `claude/final-build-tady-c`. It fits: the kept charge, the comparison before paying, `total_changed` with the new total, the page for null.

**An answer that lets more be charged than the screen said: none that a type can stop.** The comparison is made on the finished invoice at the moment of paying, so an old or wrong quote cannot raise a charge. A quote with a total and no tax does not compile. What is left is a filler that does not keep the rule: `paid: true` with a charge for a call whose `maxTotalMinor` was null or lower. Only the kit of TADSS12b can find that (`funds-view-kit.ts`, contract section 14). I did not tie `paid: true` to a known tax: TADY's `answerOf` can honestly say "paid, tax not read yet" when Stripe is silent, and a tighter type would make it guess 0.

**Missing, for TADSS12b and TADY to settle** (the brief fixes these shapes, so nothing is changed here):

- **The tax of a whole month.** The published `budget.quote` has `monthly.taxMinor` and `monthly.totalMinor`. `quote` of the port answers only what is charged now. After a raise or a start with money left over the two differ, and nobody can say the month's tax: it will be null with `tax` in `notKnown`, though the tax of `now` is known.
- **What a renewal is compared with.** Contract section 14 says a renewal above "what was agreed" is not charged. The port keeps `maxTotalMinor` with one charge and its later tries. When that charge was for part of a month, every renewal is higher. Because of the point above, the person never saw a month's total with tax. This errs on the safe side (`confirm_total`, nothing charged), but it will ask often.
- **Why the tax of a charge is null.** `FundsCharge` and `OpenCharge` have `taxMinor: null` without a reason, as the brief writes them. The published `notKnown` needs `because`. The server has to take it from the quote of the same call, or say `provider_silent`.

## The claim's checks, on paper

A check of TADR against `ClaimCheck`: it has the transaction, the change, the account with its platform, the effect and the time. Nothing is missing. A cap on a platform that is not confirmed never reaches a check: the claim holds it itself (contract section 13).

**What a check can never hold back.** `isAsked` refuses by three things, each alone enough: the effect `lowers`, the basis `safety`, and the action itself (`set_status` `paused` or `removed`), whatever effect was worked out. `endPlan` only pauses (Q41.1163), so the action covers it. A broken check is not asked about any of these either, so it cannot stop a pause. A check that fails ends the claim and never passes the change. TADSS15c's brief already says it must catch `ClaimCheckError`.

## Checked, nothing to change

- **The report.** `feeMinor` null where a managed account spent and nobody knows the fee, 0 where only connected ones did; the total's fee null as soon as one row's is; the same total in every view; `total` null when no shown row has a figure, as the published form demands. I looked for an answer that the form refuses (a total's fee beside a row's null fee, a total over unread rows) and found none. A throwing `summary` of the money's port still fails the whole report, as before this step.
- **Needs and links.** A link is shown only when it matches the registered line of its own code; the line itself is checked against the published form at registration with its longest parts. Tried: user part, port, host that goes on, another code's link, a line break behind it, parts of another script. None gets through. Nothing but codes and ids reaches the log.
- **Registries.** Cap units and balance are asked anew each time and keep nothing; a throw, no filler or any answer but the right one is "not confirmed" and "nobody can say". A second filler throws.
- **The new wait reason** `check_failed`: no other list of wait reasons exists that would need it (searched the packages).
- **Scope and rules.** `funds-port.ts` unchanged. `core/mistake.ts` and `ports.type-cases.ts` are outside "Owns" and named under the builder's deviations; both are needed. No secret, no query on another tenant, no route. Nothing copied: no row in `THIRD_PARTY.md` needed.

## Commands, after the changes

- `node autobuild/steps/tads-checks.mjs tests` with the five files and `report`: 7 files, 172 tests passed (171 before, one added).
- `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0.
- `node autobuild/steps/tads-checks.mjs scope`: ok. `attacks --step TADSS07d`: ok.
- `node autobuild/steps/tads-checks.mjs verified TADSS07d`: names the four files above as changed after the full run and asks only for this report.
- Not run: the full `pnpm verify`.

## For the session

- **This checkout was a shallow clone.** `scope` and `verified` failed with "no commit autobuild: plan for erp-final-TADS found" before any change of mine. I ran `git fetch --deepen=3000 origin claude/final-build-tads-e-c`, as the message of the check advises. It changed no file and no branch; `HEAD` is the same commit. Both checks find the plan commit now.
- `autobuild/state.json` was already modified when I began; I did not touch it.
- The comment of `advertisingResultsOutputSchema` in `packages/api-contract/src/schemas/advertising.ts` ("until its rows are `AdvertisingResultsRow`") is out of date, as the builder says. Left for the step that next opens that file.

Frozen contract files changed: none. Protected paths changed: none (`autobuild/steps/tads-checks.mjs`, `autobuild/steps/phases.mjs`, `autobuild/specs`).
