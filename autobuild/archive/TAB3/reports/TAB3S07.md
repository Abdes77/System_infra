STATUS: DONE

I did not build steps TAB3S02a to S06b. I read the code first, then the reports' settled details and deviations. No finding is rated high. Four medium ones are repaired, each with a case that failed before the repair; one medium one is a consequence of the rule table and stays open.

## Done when

- `node autobuild/steps/tab3-checks.mjs attacks 1 12 packages/server-admin/test/experiments/guard-attacks.test.ts`: `attacks 1 to 12 each have a passed case`
- `… told platform list,start,arm,touch …/platform-guard.test.ts`: `33 stories passed for platform`; `… told tenant start,arm,touch …/tenant-guard.test.ts`: `23 stories passed for tenant`
- `pnpm test packages/experiment-rules packages/db packages/server/test/experiments packages/server-admin/test/experiments`: 159 files, 4,552 tests passed
- `node tools/kpi/experiment-rules.mjs --only KTB6 --gate`: exit 0, `target met; 0 of 100,000 broken`
- Phases `typecheck`, `lint`, `check`: exit 0 each. After the last edits (one `git grep` line in the new test, KPI files) typecheck and lint ran again alone; `check` ran again inside the full verify.
- No finding of this track is open at high.

Verify: exit 0 in 1544 s

This was the second full run. The first ended with exit 1 after 1519 s, see `Flaky:`.

Attacks:

| Attack | What was tried | Result |
| --- | --- | --- |
| 1 | Start and save of the list, row there or not, by staff and by the AI; platform: each order held by a lock; tenant: the save falls between the read and the write of the start; 12 rounds at once | Save first: `price_floor`. Start first: paused until the recheck, which drops the version. Never given |
| 2 | Draft replaced after the amounts were shown; one draft's confirmation used for another with the same `rev`; an amount changed behind the same ref | The first was held by `rev`. **The other two got through**: finding 1, repaired |
| 3 | Shares over the limit by the AI, staff and a kind on a test of the AI; after a drop; on a test of staff by the AI; replaced drafts | `test_share_most` each time, both homes |
| 4 | Four starts at once for the last place, both homes; a fourth that waits for the third. Separate connections and transactions of one Node process, not two processes: the locks are in the database | One works, the rest `tests_at_once_most` |
| 5 | Acts nobody named (`charge`, empty, `USE`, `__proto__`, …); a caller's facts that claim a good price | `none`, nothing dropped; the kind's facts decide |
| 6 | Limit codes named like object members; nine things that are no currency; eight values of a wrong type or size written by SQL | All hold; what is in use goes on |
| 7 | A clock 9 s ahead and behind; newer test with a kept list, and the reverse | Out after 10 s of the own clock; `paused` for both mixes |
| 8 | Touches with a false owner, kind, version or test, through SQL and `reportTouch` | Nothing moves but a version back to the one in use. A false owner's row can take a day's count away from a tenant; the drop happens all the same |
| 9 | 24 draws, three drops and two stages at once, 12 rounds, both homes | Every unit had its exact share where it was drawn; stage numbers have no gap or double |
| 10 | Empty list, new currency, codes of a later deployment, no `currencies`, platform fails or hangs and comes back | What is in use is given each time |
| 11 | A page that keeps its answer for a minute, after a drop and a wanted return | `a` alone, uncounted |
| 12 | Functions, triggers, rules, views, foreign keys and grants in the catalog; file types the walk of only-writer.test.ts skips; restore; a whole life of AI tests; saves by the AI, a kind and the watch | One writer |
| 13 | Only a switch or the currencies cannot be read, the list can | **Got through**: finding 2, repaired |
| 14 | A new list stops the old version while the winner is watched, on a page | **`none` for everybody**: finding 3, repaired |
| 15 | A unit drawn elsewhere in a stage this process has not read | **Drawn again into a dropped version**: finding 4, repaired |
| 16 | Features of the company read more than 10 s ago | Held; no test saw it before |

Findings:

1. Medium, repaired (`gates.ts`): staff could start a draft whose amounts they had not seen. `Confirm` takes the `amounts` that were shown; other amounts now are `limits_missing`. They are optional, because the frozen stories send codes and `rev` only, so **the hole is closed for callers that send them**: TAB3S10a has to demand them.
2. Medium, repaired (`guard-run.ts`, `policy.ts`): in a process with no earlier reading, a failed read of a switch or of the currencies threw away a list that had been read, so the version in use passed the staff's floor without `fresh`. With `fresh` it was always `none`.
3. Medium, repaired (`guard-run.ts`, comment in `page.ts`): pages gave nothing while `a` was stopped, although the watched winner was allowed. It could last the 14 days of the watch, since a tenant's tests are not checked when a list is saved.
4. Medium, repaired (`tenant-arm.ts`): a process with an older list drew a known unit anew, for up to 10 s. It reads the list now when it is handed a newer stage. A made-up high stage costs one small query per ask.
5. Medium, open: a list that stops the old version `a` in a tenant leaves nothing to give while the test is paused (up to the next hourly job), although the watched winner is allowed. The same holds for a tenant's version in use without a test. Lines 4 and 8 of design 5.1 say so; the design calls line 8 rare, which holds for the platform only. Read from `chooseVersion`, not run. Changing it is a decision about the rules, so I left it.
6. Low, open: a page cannot read the list, so finding 4 stays there until its answer ends; `page-run.ts` pins that. A page server whose clock is behind keeps an answer longer by that much (TAB3S06b says so too).
7. Low, comment added (`kinds.ts`): a kind of the platform without `subjects` lets staff save a list that stops what is in use without a test.
8. Low, comment corrected (`tenant-arm.ts`): "goes on with `stored`" could be read as leave to show a stored version that is out.
9. Low, open: `setPlatformShares` and `setTenantShares` accept 0 for the watched winner, which marks it as dropped while it stays in use. The guard gives `a`. Read, not run.

Planted: each alone, seen by the tests of both `experiments` folders, and taken back:

1. `takesPart` left out of the oldest read in `guard-run.ts`: **no test failed**. Added `TAB3 attack 16`, which fails with the fault.
2. The start in a tenant reads the kept list instead of the one now (`tenant-store.ts`): start-gate.test.ts, GS11, GS12.
3. A start of the AI takes the shared lock (`gates.ts`): attack 4, gates.test.ts, start-gate.test.ts, GS11.

Seven more were seen too: a stage of an AI test asked by others not checked; an older read replacing a newer; a failed read that does not pause; a page's time counted from now; the recheck with a kept list; a touch judged by the caller's copy; no second look at the time after a report. One more change failed no test and is no fault: without the early `rev` check in `recheckTest` the move itself still refuses.

Flaky:

- tools/db/prune-test-tenants.test.ts, "touches no tenant inside a cutoff …": timed out at 120 s in the first full verify. Alone it passed twice (40 of 40). `erp_test` held 2,848 closed test tenants; I compacted it and ran the full verify again.
- content-inert.test.ts failed in 2 of 20 repeated runs on unplanted code: `written` in gate-sides.ts selected rows without an order. I added `order by id`; no case or assertion changed.
- recheck.test.ts, "leaves one audit row for each move …": failed once during a planted run whose fault does not touch it. I did not keep that output and do not know the cause. It passed in all 20 repeats without a fault and in both full runs.

Rule 14: nothing generic; no search, no new package, no copied file.

Settled details:

- No new transaction, so no new row for the lock table, and no migration: no SQL needed a repair.
- `limitsKept` in policy.ts is for the folder only; it shares the read `policyOf` makes.
- Decisions are four lines `TAB3S07:` in docs/DECISIONS.md.
- KTB 6 added its reading to autobuild/kpi.json and docs/KPI_LOG.md, under the step name the tool uses (TAB7S06b).

Deviations:

- gate-sides.ts, `page.ts` (comments) and `kinds.ts` (comment) changed beside the files under "Owns".
- `allowed` of a page no longer always begins with `a`, as design 7.3 says (finding 3).

Skipped: none

Plan changes needed:

- TAB3S10a: `confirm` has to be `{ codes, rev, amounts }`, all three required, `amounts` handed on as the refusal showed them; with codes and `rev` alone finding 1 is open through the procedure. A case with two drafts of one `rev`.
- TAB3S08a: it owns the watched state, so it should refuse shares that take the watched winner to 0 (finding 9), or say that a stop is the way.
- TAB3S10b: its alert that nothing could be given out is the only sign of finding 5.
- TAB3S11: "start with confirmation" sends the `amounts`; the judge may count a page or a tenant that gets nothing in the situation of finding 5.
- TAB3S16: ARCHITECTURE and HOWTO name `Confirm.amounts`, `allowed` without `a`, and that a kind of the platform needs `subjects`.
- I read TAB3S08a to S10a, S11, S12 and S13 in their interfaces, and S10b, S14, S15 and S16 only in part; I found no other mismatch.
