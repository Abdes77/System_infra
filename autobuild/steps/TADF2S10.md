# TADF2S10 · [after TADR] The account's limit, and the checks before a start

Brief to be corrected from TADF2S05a.

## Outcome

`set_account_cap` is sent, read back and corrected once if Meta counts anew, and no campaign starts unless its end days and its account's limit are as we think. Money path. Where `P/cap.ts` is stricter than Q41.1548, it wins (`autobuild/PLAN_NOTES.md` holds the reasons).

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1546.4 Q41.1548 Q41.1519.4 Q41.1519.5 Q41.1519.8`
- `packages/server/src/advertising/platforms/meta/{steps,cap,end-days,index}.ts`; `packages/server/src/advertising/core/steps.ts`
- `packages/server/test/advertising/platforms/meta/cases/{order.ts,order.json,cap.json}`

## Owns

- `P/steps.ts`, `P/index.ts`, `P/cap-steps.ts`, `P/before-start.ts`
- `PT/run/cap-world.ts` (only when S05a, point 6 says that TADS's simulated Meta lacks the traits)
- `PT/order.test.ts`, `PT/cap-steps.test.ts`, `PT/before-start.test.ts`

## Do not change

- `PT/cases/**`; `P/cap.ts` and the other pure pieces of the free half. All judgments come from `P/cap.ts`; none is written again.

## Settled

- `cap_before:<n>`, `cap`, `cap_after`, `cap_again`, `cap_check`; every step says `raises: false` (Q41.1519.4), while `raising.ts` lists the operation as `raises`.
- **What is asked** comes from `capRequest` when `cap` is built: the last `cap_before` that is still fresh (`isFresh`; older: `cap_before:<n+1>`), `action.moreMinor` and `facts.account.shareLeftMinor` of **now**. With less than `leastShareMinor` left (one whole unit, in PKR two rupees; read so wherever this brief says one whole unit) it is `refuse('share_used_up')`, for `cap` and for `cap_again`: no request that sets a limit leaves, whatever stands there. The pause that belongs to it is S07's; a binding cannot pause. `keep` of `cap` and `cap_again` holds the amount asked and the spent amount used: the share may be another in the next run, and the looks
  must be judged by what was sent. Nothing but amounts is kept.
- **The looks** `cap_after` and `cap_check` have no `expect`; their `waitWhen` is `judgeCap`'s `lookAgainMs`, reckoned from `StepDone.at` of `cap` or `cap_again`. When it says no more waiting they are recorded, and `nextStep` judges the kept amounts: null, `cap_again`, or `refuse(code)`. `cap_again` has `atMost`, what `cap` asked for.
- `readBack` of `cap` and `cap_again` is `getAccount`, by the same measure. A step in doubt has kept nothing: its amount is reckoned again from its `cap_before` and the share of now, and when Meta shows another one the answer is no and the limit is sent again.
  That is safe, because the request only sets a value. How the core finds the step again when `cap_before` is no longer fresh: S05a, point 3.
- **17/1885172 is class `quota`:** the core tries the change again every hour and never asks `onError`. The binding says nothing about it; S07 cancels it after 24 hours with its alarm. Prepaid funds and a limit below what is spent answer `invalid`: `failed` with the code, alarm `cap_failed`; the start waits (S07), nothing else is held.
- **A limit that behaves like Meta's** stands behind the tests: spending stops at it; an amount below what is spent is refused; the count starts anew at the first limit, up to 14 minutes late, or on the 1st; a read after a change shows the old limit for a while; the eleventh change of a day is refused; a prepaid account takes none.
- `checksBeforeStart`: `check_end_days` for every start of a campaign, `check_cap` for managed accounts; read in the same run (the core's rule).

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S10.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S10 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `Rule 14:`, `Provides:`
- every case of `order.json` runs; `OPEN` is empty and removed
- each answer lost, before and after, at each step; `paced` between any two; the share falls and rises between two runs; a wait of three minutes, of 16, and over the 1st of a month
- over 2,000 generated histories against that limit: never more than two requests that set it in one change, repeats after a lost answer apart; never more asked than the spent amount just read plus the smaller of `moreMinor` and the share ; no such request with less than one whole unit left; after `applied` the account can spend at most its share
- 0.40 left and 0 left behave alike: with an old limit of 500.00 no limit is sent, and a start is refused also when the limit leaves no more than the share; with 1.00 left the limit is sent and the start goes out
- PKR with a hidden rest in what Meta counts: never more than the share; 1 rupee left: no request and no start. A start is refused without a cap, with an unknown share, with a cap 5 % above the share, with an ad set without an end, with a second page
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the three test files
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S10` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- Who proposes a limit and what waits for it (S07).

## Review

By an agent that did not see the work. Try to end `applied` with a limit that lets the account spend more than it may.
