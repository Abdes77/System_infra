STATUS: DONE

Four faults were found and repaired, each with a case that fails without its repair. None let a version pass a hard limit. The heaviest: when somebody had put the old version back by hand while a winner was watched, the end of the 14 days closed that old version, although it was in use.

Verify: runs

Done when:

- `node autobuild/steps/tab3-checks.mjs attacks 51 58 packages/server-admin/test/experiments/given-out.test.ts`: "attacks 51 to 58 each have a passed case" (29 cases). `… tab2-files TAB3S14b` needs this report in place, so I did not run it; no file of TAB2 was changed.
- `told platform list,start,arm,touch,apply,watch …`: "46 stories passed for platform". `told tenant start,arm,touch,apply,watch …`: "37 stories passed for tenant".
- `KTB_STEP=TAB3S14b node tools/kpi/experiments.mjs --only KTB7,KTB8,KTB9 --gate`: exit 0, 641 s, on the final product code. An earlier run of this step missed KTB 7; see "Found:". `… --only KTB7 --fault all`: exit 0, "12 of 12 found".
- The test list of the brief with the isolation files, and packages/experiment-rules, server-admin's tenant-access and lifecycle alert rules and tools/kpi: 173 files, 5,115 passed and 1 failed. The one was my own new case (attack 56), which did not list `apply` among the things a look of the watch may answer. I corrected the case; the file then passed five times in a row (29 each). I did not run the whole list again after that, because only this test file changed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final files. The full `pnpm verify` is not started here (TAB3-common.md, order 1031).
- `node tools/kpi/experiment-rules.mjs --only KTB6 --gate`: exit 0; `--plant all --gate`: 27 of 27 found. The package was not changed.
- No finding of this track is open at high.

KTB7: 0 broken in 1,000 histories of 41,797 steps, seed 920166224; totals handed in in 717, units measured in 126, a given verdict in 71; 297 kills inside a call; target met
KTB8: 0.9421, the largest part of a target (an answer with a stopped version 9.42 s after a touch without `fresh`, 0.03 s with it; worse figure to the undo 55.98 s on the platform, 2.11 s within a tenant's run, for which it may wait up to an hour); 208 of 208 undos left in use what they must; target met
KTB9: 0 challengers too late, 1,400 asks a second, 0 tests beside a switch stopped, slowest answer without the database 190 ms; target met

Found: KTB7-1003983372-38, KTB7-1003983372-44, KTB7-1003983372-85, KTB7-1003983372-92, KTB7-1003983372-106, KTB7-1003983372-211, KTB7-1003983372-334, KTB7-1003983372-383, KTB7-1003983372-578, KTB7-1003983372-604, KTB7-1003983372-675, KTB7-1003983372-915, KTB7-1003983372-955, KTB7-1003983372-974. All are one thing and closed. My first form of repair G1 ended such a test with the code `changed_since` while its apply stood; the judge allows a standing apply for `undo_blocked` alone, and it was right. I changed the product, not that rule. The row of the missed run stays in docs/KPI_LOG.md.

Repaired:

| | What was wrong | What it could do | Repair, and its case |
| --- | --- | --- | --- |
| G1 (part of TAB3-V2) | The end of a watch never asked whether the winner was still in use | Somebody had put another version there by hand: the test ended as `applied`, and `finish` closed the old version, which may be the very one the hand put back | `endOverHand` in apply-fns.ts, both homes: the test ends as `stopped`, code `undo_blocked`; what is there stays, `finish` is not called, staff are told. Attack 52 "a hand …", both homes |
| G2 | The answer for a page lived 10 seconds, also when the confirmation of the watch ended before | A page gave a challenger for up to 10 seconds in which the server already gave the old version | guard-run.ts: `validUntil` ends with the confirmation. Attack 51 "a page drawn just before …" |
| G3 (TAB3-V3) | A count that failed right after a closing was tried again by nobody | Staff never heard that a winner could not be taken back | `tellBlockedEnds`, asked by every closing and by the daily `upkeep` for the ends of two days, told once. Attack 58, last case |
| G4 | `experiment_worse` of a tenant's test stayed open up to a day after the test had ended | Staff looked for a winner that was gone | alerts.ts: closed once the index row says `ended`. Attack 58 "the whole way", tenant |

For each I took the repair out by hand and saw its case fail. The judge of KTB 7 is stricter by one rule: a watch that ends as `applied` while something else is in use breaks rule 8. Before, it let G1 pass. A case in tools/kpi/test/experiments-guard.test.ts proves the rule; I did not play KTB 7 itself with G1 taken out again.

Attacks: on real rows and stored totals, in both homes unless said otherwise.

| No | What was tried | Result |
| --- | --- | --- |
| 51 | a list that stops the old version alone, before and after the recheck; a winner wanted back, unchecked by time or by list, out, switched off, refused or unknown for that very act; a page beside the server for a unit of `a`, of `b` and nobody | held; **the page succeeded** at the end of the confirmation (G2) |
| 52 | an apply, a return and an end that commit in the middle of an ask; asks after `finish`; a change by hand before the end | **the last succeeded** (G1) |
| 53 | a return wanted while switched off, unreadable or with an unknown kind; a page drawn before | held; with an unknown kind nothing is given, because nobody can say what its versions may do |
| 54 | a tenant without the feature, before the closing | held; see "Judged:" |
| 55 | 6 callers of `fresh` beside a touch, an apply and a save, 8 rounds; a read that fails or hangs (platform; a tenant has no `fresh`) | held |
| 56 | a slice or handed-in totals, a kept verdict, a touch, new shares and a whole tick at once, 50 rounds in changing orders; one tick with a kind that never answers its `measure` | held: no deadlock, no hang; return, drop, verdict and the confirmation of every test were all done within the 12 s of the route and the 20 s of the job |
| 57 | amounts changed between the two calls; two confirmations at once; `decide` beside the watch, 8 rounds; `limits.save` beside an apply, 10 rounds; the words of a test in every refusal; ten procedures without the row of the request | held |
| 58 | the seven alerts and `experiment_figures_missing` along the way of a test | **two succeeded** (G3, G4) |

Judged:

- **TAB3-V1**: open, low, a line in FINDINGS.md for part 44 and TAB4. Existing cases of both homes state today's answer, and existing cases are closed to this step.
- **TAB3-V2**: its harm is repaired (G1). That staff hear of such a change only at a return or at the end stays, as a line. **TAB3-V3**: repaired (G3).
- **10 seconds twice**: a line, TAB3-F7. Reading earlier would change what KTB 9 measures, and what it costs is single uncounted acts with the old version.
- **A late note**: a line, TAB3-F8. No limit is passed and the stored row holds from the next ask on.
- **The feature is off**: a line, TAB3-F9. Server and page give two different versions in use, both within their limits, for the 5 minutes to the closing at most while the ticks run. A wanted return gives `a` in both. Told stories state the server's answer.
- **The stand-in rule**: right. The reason in docs/DECISIONS.md holds, and the winner is asked for the act itself. The one text of `experiment_none_allowed` tells both cases. When `a` and then the winner are refused, the server counts `a` alone and a page both; the next act due to the winner counts it, as S09b settled.
- **The text of `experiment_undo_blocked`** (from S14a) was right for a winner that never came into use; it now names the case of G1 too.
- **TAB3-F3** (alerts per tenant) stays: a threshold per tenant belongs to the fleet's rules. **For up to 10 s after a decide** processes give the version before: that is the cache, by design.
- **After `finish`** another process or a page may still come with version `a` for 10 seconds. An act with `fresh` does not. It stands in the comment of `ApplyFns.finish`, for the kinds to come.

Merges: nothing had to be repaired. What I read, and what only tests vouch for:

- kept.ts (TAB1S12b): right. A caller of `fresh` gets a read that begins after he asked; an older answer never replaces a newer one, by the number of the read.
- The order of both ticks: right, returns first, figures before recheck and watch, `mend-index` last. guard-run.ts, open.ts and policy.ts: no line of a side lost.
- store.ts and tenant-store.ts: right; the forecast is read before the transaction, the subject is locked first.
- tenant-watch.ts and the account that is not open: right. close.ts: G3, a fault of this track and not of a merge.
- packages/db/src/platform-api.ts: right; `platformApiIn` refuses a call with a time limit instead of dropping the limit.
- fleet/alert-rules.ts: 24 rules, 35 with the data lifecycle, ours after `experiment_figures_missing`, `ads_wrong_account` last. export-columns.ts names `experiment_applies`; delete.ts still deletes the three tables of the engine.
- The schema files, manifests, isolation lists, world.ts, contract.ts, audit.ts and the test files I did not read line by line: `check` and the tests that hold them pass, but K1 was not run again.

Findings: TAB3-V1, TAB3-V2 (in part), TAB3-F7, TAB3-F8 and TAB3-F9, all low and open, in autobuild/FINDINGS.md.

Planted: two faults of my own, taken out again.

- In a merged place, kept.ts: a caller of `fresh` joins a read that already runs. Nine cases of kept.test.ts and attack 55 found it.
- In guard.ts: the winner stands in while its return is wanted. Attack 51 found it in both homes.

Rule 14: nothing generic; no package or file from outside was needed.

Settled details:

- G1 does not ask the kind's `undo`, only its `current`. A kind whose `current` words its version differently would else lose a good winner; now staff hear of it instead.
- The daily `upkeep` still costs two queries for a tenant with nothing left; the third is asked only when a test is open or was moved in the last 31 days.
- No new transaction, so the table of locks stays. No migration; 4381 is still free.
- `endTenantApplied` now answers whether the winner stayed. New names: `endOverHand`, `tellBlockedEnds`, `EndOfUse.noteReplaced`; `isInUse` takes a version. kinds.test.ts names the two exports.
- Six lines `TAB3S14b` in docs/DECISIONS.md, in this track's section.

Deviations:

- Changed beside the listed files, for the repairs: gates.ts, apply-fns.ts, the apply files of both homes, en.json of the alerts, tools/kpi/experiments/guard-judge.mjs with its test, docs/ARCHITECTURE.md and docs/RUNBOOK.md.
- Attack 56 uses a kind that is measured and one that hands in in turn, because one test cannot have both.

Skipped: nothing; no live check belongs to this step.

Plan changes needed:

- S15: none.
- S16: docs/ARCHITECTURE.md (the guard, "if refused, `a` is checked …") still does not say that a watched winner stands in. The hand-over to TAB5, TAB6 and part 44 should name the 10 seconds after `finish`, and that `current` must answer a version as it was applied.
