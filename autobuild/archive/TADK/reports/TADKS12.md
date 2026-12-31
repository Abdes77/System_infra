STATUS: DONE

Done when:
- every guard case passes, whole verdicts compared: `node autobuild/steps/tadk-checks.mjs run guard`: 187 cases answered as expected (179 from before, unchanged, and 8 new in `test/fixtures/guard/limits.json`); `... spot guard spend`: ok; `... signatures guardChanges`: 1 signature; `... exports TADKS12`: 12 values and every type
- same bytes in any order, frozen input left alone: `test/guard-order.test.ts`: 2,000 generated inputs, all four verdicts among them: pass. Nothing throws with a broken value: `test/guard-broken.test.ts`: 2,000 more, one number or text replaced in each, also the same bytes in any order: pass
- every subset of the allowed changes, each applied with `itemAfter` or not, is within the account limits, the total and the funds, and so are the figures of the allowed raises: `test/guard-limits.test.ts`: 2,000 generated lists, a raise allowed in more than 150 of each 500, several raises in more than 40: pass. Tried once and not kept: 30,000 such lists, and 30,000 pairs of lists of which part had changes in flight, those also applied or not (measured against the limits only, not against the verdict's figures): no limit passed
- with every account malformed, every `paused` of an item of ours is `allowed`, and every start refused: `test/guard-broken.test.ts`, ten kinds of broken data, 300 inputs: pass
- the median time is under `Speed:`; `... kept spend item guard watch`: 457 cases kept, 0 corrected
- `pnpm test packages/ads/`: 3,080 tests pass; `... time 16`: 11.1 s of 16; `... mended TADKS12`: ok; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok

Verify: exit 0
Verify time: 1307 s
Rule 14: no search; the step is platform-specific arithmetic and rules. Used what is there: `convertUp`, the calendar, `itemAfter` and the figures of TADKS08 to TADKS11, and `fast-check` in the tests.
Settled details: the lines `- TADKS12:` at the end of docs/DECISIONS.md. The ones that decide about money: broken limits, unreadable approvals and a total too large refuse every raise with `unknown_budget`; a second budget change of an item counts as in flight and as applied; a start in flight counts as worked and as not worked before a judged change; a second create of a campaign that may be running is judged like a raise; more than 256 looks of one item count as not computable; only campaigns are found by plan key.
Provides: in `packages/ads/src/guard.ts` (internal but for `guardChanges`): `tooOld(input, account)` with `now` from the input (Q41.118; true for an account that cannot be read); `openLedger(input)`: the state with everything in flight; `weigh(ledger, change)`: `{ change, target, isRaising, costs, step }`, where `isRaising` is Q41.120 and `costs` the figures of every account with the change counted, applied and not applied; `count(ledger, weighed)` adds an allowed change (it changes the ledger); `sumsOf(input, costs)`: both month totals and the funds needed; `moneyReasons(input, account, costs, sums)`: the four caps and the funds for that state; `raisingReasons(input, accounts, weighed, sums)`: all of rule 6.
For TADKS14: `moneyReasons` gives nothing for an amount that is not known, so ask `raisingReasons` when an account may lack figures or a limit may be broken. For TADKS13: `tooOld` says nothing about `total.limitMinor` and `funds.receivedMinor`; the watchdog checks those itself.
Speed: `guardChanges` for 6 accounts of 20 items, 35 days and 10 changes: median 4.1 to 4.6 ms over several runs of 300 calls (target 5 ms); `worstCase` on the same input 2.5 ms. Before the mend of the calendar 7.4 to 7.9 ms and 4.8 ms.
Mended: packages/ads/src/calendar.ts: every reading of a day text ran a regular expression again, the greater part of the guard's time; the number of a day is now kept per text, at most 4,000 of them. Speed only, no result changes, so there is no test that failed before; the calendar's own tests pass as they were.
Deviations:
1. Three test files beyond "Owns": `test/guard-inputs.ts` (the generator), `test/guard-broken.test.ts` and `test/guard-limits.test.ts`, because TADK-common.md asks for a file of its own when one takes over 3 s.
2. `src/calendar.ts` was changed for speed although the brief only asks for the time to be reported: without it the target of 5 ms was missed.
3. The guard is stricter than the text of the spec in the places named under "Settled details"; no fixed case changed for it.
4. A verdict can be `allowed` for a raise in a connected account with `worstCase` null, when a managed account's need cannot be known (no funds, or another currency): the funds are no reason there (Q41.118), as TADKS09B decided.
Skipped: none
