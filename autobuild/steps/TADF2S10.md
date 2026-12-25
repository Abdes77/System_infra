# TADF2S10 · [after TADR] The account's limit, and the checks before a start

Brief to be corrected from TADF2S05a.

## Outcome

`set_account_cap` is sent, read back and corrected once if Meta counts anew, and no campaign starts unless its end days and its account's limit are as we think. Money path. **How much is the core's** (`facts.cap`, `moreMinor`); ours are the text Meta takes, the looks, the second request and the check before a start. Where `P/cap.ts` differs from Q41.1548, it wins (`autobuild/PLAN_NOTES.md` holds the reasons).

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1546.4 Q41.1548 Q41.1519.4 Q41.1519.5 Q41.1519.8`
- `packages/server/src/advertising/platforms/meta/{steps,cap,end-days,index}.ts`; `packages/server/src/advertising/core/steps.ts`
- `packages/server/test/advertising/platforms/meta/cases/{order.ts,order.json,cap.json}`

## Owns

- `P/steps.ts`, `P/index.ts`, `P/cap-steps.ts`, `P/before-start.ts`
- `PT/run/cap-world.ts` (only when S05a, point 6 says that TADS's simulated Meta lacks a trait)
- `PT/order.test.ts`, `PT/cap-steps.test.ts`, `PT/before-start.test.ts`

## Do not change

- `PT/cases/**`; `P/cap.ts` and the other pure pieces of the free half. All judgments come from `P/cap.ts`; none is written again.

## Settled

- `cap_before:<n>`, `cap`, `cap_after`, `cap_again`, `cap_check`; every step says `raises: false` (Q41.1519.4), while `raising.ts` lists the operation as `raises`. All reads are `metaAds.readAccountCounter`. `capCounter` of the binding (there since TADF2S08) is the same read, for the core's own readings.
- **What is asked** comes from `limitFor`: `facts.cap.counterMinor + action.moreMinor`, **never a live count plus the rest**. The core refuses any other step; `limitMinor` of `cap` and `cap_again` says what leaves, rounded as the wire writes it. **A look belongs to a reading:** `cap_before:<n>` is asked again only when `facts.cap` is of a newer reading than the one kept with the last look (`counterAt`), as after an hour in which Meta took no change; it keeps the count and time of its reading. It only tells two things: whether the count is lower than at the reading (`counter_fell`: no limit leaves, and the change waits for a new reading in the core's own way, `again` with `figures` due as planned; S05a, point 3, names it), and whether nothing would be left (`share_used_up`).
  With less than one whole unit in `moreMinor` nothing leaves. No share is reckoned here: `capMayLeave` judged the change when it was claimed.
- `keep` of `cap` and `cap_again` holds the limit set and the count it rests on, **and all that follows reads it there, never `facts.cap`**: once `cap` has left, a new reading may be complete (950.00 at the reading, 1,150.00 set, then a reading of 1,100.00: measured by that, the limit would have to be 1,300.00). For a step in doubt the core gives `facts.cap` as it was when the step left (ask 30; S05a, point 3); of the reads the count and the limit seen. Nothing but amounts is kept.
- **The looks** `cap_after` and `cap_check` have no `expect`; their `waitWhen` is `judgeCap`'s `lookAgainMs`, reckoned from `StepDone.at` of `cap` or `cap_again`. When it says no more waiting they are recorded, and `nextStep` judges the kept amounts: null, `cap_again`, or `refuse(code)`.
- **`cap_again`** is `limitAgain`: lower than the limit that stands, with `facts.account.shareLeftMinor` of now as a second bound. It leaves although the count is lower than at the reading, because it is lower than the limit that stands (TADS's rule). It is sent once; what is still wrong after it ends the change `cap_unclear`, never in a loop.
- `readBack` of `cap` and `cap_again` is `readAccountCounter`, by the same measure. The limit no longer depends on the time or the share, so a step in doubt is found again as it was sent.
- **17/1885172 is class `quota`:** the core tries the change again every hour and never asks `onError`. The binding says nothing about it. Prepaid funds and a limit below what is spent answer `invalid`: `failed` with the code; what then pauses or tries again is the core's.
- **A limit that behaves like Meta's** stands behind the tests: spending stops at it; an amount below what is spent is refused; the count starts anew at the first limit, up to 14 minutes late, or on the 1st; a read after a change shows the old limit for a while; the eleventh change of a day is refused; a prepaid account takes none.
- `checksBeforeStart`: `check_end_days` for every start of a campaign, `check_cap` for managed accounts; read in the same run (the core's rule). A `check_cap` that says no makes the start **wait** (the core's rule); one of `check_end_days` ends it.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S10.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S10 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Provides:`
- every case of `order.json` runs; `OPEN` is empty and removed
- each answer lost, before and after, at each step; `paced` between any two; a wait of three minutes, of 16, and over the 1st of a month
- over 2,000 generated histories against that limit: never more than two requests that set it in one change, repeats after a lost answer apart; **never more let out, counted from the reading, than `moreMinor`**, with spending between the reading and the request; no such request with less than one whole unit in `moreMinor`; after `applied` the account can spend at most its share; a planted `live count + moreMinor` is refused by the core and found by our test; every second limit is lower than the first; a new complete reading between any two steps, and before a step in doubt is read back, changes nothing of what was sent
- 0.40 and 0 as `moreMinor` behave alike: with an old limit of 500.00 no limit is sent, and a start is refused also when the limit leaves no more than the share; with 1.00 the limit is sent and the start goes out
- PKR with a hidden rest in what Meta counts: never more than the share; with 100.40 spent and 20 more, 19.60 are left. A start is refused without a cap, with an unknown share, with a cap 5 % above the share, with an ad set without an end, with a second page
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the three test files
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S10` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- How much, when and with which key (TADS); what waits for a limit (TADS; proven in S07). The cases (S09c).

## Review

By an agent that did not see the work. Try to end `applied` with a limit that lets the account spend more than it may.
