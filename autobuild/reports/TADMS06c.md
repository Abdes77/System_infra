STATUS: DONE

TADMS06c "The second free half together", built in lane 3, left uncommitted. No `save`, no full `pnpm verify`. Changed: `autobuild/kpi.json` (written by K1), `packages/server/test/advertising/managed/second-half.test.ts` (new), `packages/server/test/isolation/world.ts` (the K1 point), this track's section of `docs/ARCHITECTURE.md`. No source file of the product had to be mended.

Done when (all on the final files):

- `second-half.test.ts`, 11 tests, passes: two tenants (Pacific/Auckland and America/Tijuana) at once through money in that is lost and found, tax inside, on top and out of the balance, a write-off by the job (and one too large for the job, which waits), money back, the month's turn, an invoice with a fee and one with a difference on the stand-in ledger, a Page named, proven, sold and lost, and a leaving held up in each step. The slowest test took 1.9 s in the last run by itself; no limit was raised.
- At every point (`point`) the schemas of the staff answers accept what the tables hold, no word of the other tenant is in an answer, and both bounds of contract section 6, point 36 hold.
- The last test counts the money over both tenants to the unit.
- Gate shut: `topUp` gives nothing, nothing left our center, and `spendingRefused` is `no_invoice_comparison`. One view of one account does not say so by itself: seam 1 below.
- `pnpm test packages/server/test/advertising/managed`: exit 0, 37 files, 1807 tests passed.
- `node autobuild/steps/tadm-checks.mjs needs tadh tadk tadt`, `apart` (78 files read), `contract` (5 copies), `tests packages/server/test/advertising/managed`: each exit 0.
- `node tools/verify.mjs --only typecheck` and `--only check`: exit 0, by `phases.sh`. `--only lint`: exit 0 (no error; none of its warnings is in a file of this step), run by itself under the same lock. In `phases.sh` lint was killed with 137 in both of its last two runs, and typecheck in the first of them; I take that for the memory of the machine, no error was printed.
- `pnpm kpi:k1 --gate`: exit 0 in the last run (run 7), 4942 cases, 0 failed. Of the six runs on the final `world.ts` three were red: see the next part.
- `node autobuild/steps/tadm-checks.mjs scope TADMS06c`: exit 0, run after this report was written.

How K1 behaves with my part only (the lane does not have commit 435c45225d):
- Seven runs, one after the other, on the lane's one database. Run 1 had an earlier form of the change and does not count. Runs 2, 3 and 7: exit 0, 0 leaks. **Runs 4, 5 and 6: exit 1.** So there are three green runs, but not three in a row.
- `ads_watch_next` was green in all of them. After run 7 it took 228 ms (`platform-api.test.ts` by itself, 983 tests passed), under its 5 s.
- What was red: 18 cases and 2 files that did not start (run 4), 12 cases (run 5), 2 cases (run 6), in 16 files. All are the 5 s limit of a test or the 10 s limit of a hook, but for three cases that failed on an assertion or on `operation_open`; each of these stands right after a case of the same file that had run out of time, and I take it for its consequence without having proven that.
- Cause, as far as it is known: the load of the machine (4 cores, several lanes). For it speaks that those 16 files passed by themselves on the same database after run 7 (1080 tests, the longest 3.6 s), so it is not what the runs pile up. During run 4 a test run of mine went beside it; beside runs 5 and 6 I ran nothing. Findings TADM-F71 has the same picture from an earlier step. I changed nothing for it and raised no limit.
- Places left behind: 0 after runs 1, 2 and 3; 2 after run 4, and the same 2 (made at 10:38, in run 4) after runs 5, 6 and 7. In run 4 the hooks of two files ran out of time; most likely their worlds were still being built when the file cleaned up. So a run that is cut off can still leave places, which the prune of commit 435c45225d is for.

Faults planted (each in one place, the new test run, the file put back):
- 26 planted against the final test, 25 caught. 22 in `managed/` and the staff views: tax inside taken as the customer's; money back with the wrong sign; money freed by silence; the base of the month copied at each reading; the month's limit without what lies there; a need of eight days; 12 per ten for 12 per cent; a gap proven by a list read at once; a gap without what still lies there; a reading dated by its answer; a closing's list taken as a usual one; stuck money of any account letting a leaving go on; closing after two days for three; a deposit under way not holding; a proof that outlives a list without the Page; an answer about another Page; the gate open; a loss shown with the wrong sign; the fee as no cost; "at most" without the loss; the ledger not compared; money back in doubt as returned. 3 in how the test itself reads: the tenant swapped for tasks and for money, the zone swapped.
- Two of them (12 per ten, the ledger) were not caught at first; the test was made sharper (a write-off of 40.00 that the job may not do yet, a day that is not booked) and now catches both.
- Not caught: the check for another open deposit taken out of `claimRow`. The claim is refused all the same, by the unique index `ads_deposits_open_key`; the test asks for the refusal, and cannot tell which of the two gave it.
- None is left: the checksums of `managed/*.ts`, `server-admin/src/advertising/*.ts`, the test, `world.ts` and `docs/ARCHITECTURE.md` are the same after the faults as before, and `git status` has only the files of this step and `autobuild/kpi.json`.

Seams found and not mended:
1. **With the gate shut an account's own `mayAct` can be true** (`packages/server-admin/src/advertising/money-views.ts`, `depositAccountOf`; TADMS26c's file). The schema says of it "Whether money may be moved here now", and `AccountMoneyFacts` has no fact for the gate. That no money may go in is said only once, by `spendingRefused` at the top of `accounts.get` and `deposits.list`. The test holds the whole answer to that, so it passes without a change; a screen that reads one account alone would be told the wrong thing. Remedy: say in the schema that `mayAct` is about the account and not about the gate, or give the facts `spendingRefused` and answer with its code.
2. `depositRowOf` (same file): a deposit that is `failed` by `silence` has `waitsFor` null, although its task `deposit_unclear` is open and `settle` is what ends it. Remedy: `staff` while the row has no entry.
3. `invoiceRowOf` (`invoice-views.ts`): `accept` is offered on a line whose tax is not in question, also one without tax; accepting that sets a rate of 0 for the account. Remedy: only while `why` has `tax_unusual`.
4. Rules or names that stand twice, harmless today: `isOwn` and `isOpen` in `deposit-store.ts` and `deposit-settle.ts`; 35 days for LinkedIn in `leave-rules.ts` (`LATER_MS`) and `watch-rules.ts` (`CLOSE_AFTER_DAYS`), each pinned by its own test; `RequestPlatform` is `ManagedPlatform`; `day` and `month` of `ReadingInput` repeat `askedAt` with the zone, and are checked against it.
5. `deposit_stuck` names the account only in its params (TADM-F67). The rule of leaving reads it rightly: B's stuck money does not let A go on, planted and caught.

Rule 14: nothing searched. The step is a test on our own rules and a few lines of a test helper; no generic part was written. The scratch database, the stand-in ledger and the guard's `worstCase` are the repository's own.

Deviations:
- The new test is 1,270 lines, more than the usual size of a step: eleven cases are one history of 80 days, and half of the file makes the views' facts from the tables, which nothing in the source does yet (TADMS26 and TADMS27 will).
- `closed_at` of a balance and `close_sent_at`, `close_tried_since` of a request have no function that writes them yet, so the test writes the first by SQL and the two others by `write` of `request.ts`.
- What TADS will say (spending by day, the campaigns, the last pause, usable or not) is invented in the test, as in `free-half.test.ts`. The two accounts are both in EUR, so that one count of money goes over both.

Also changed: none

Provides: no new name. `second-half.test.ts` has, for TADMS26 and TADMS27 to copy, how the staff views' facts are made from the tables (`detail`), and for TADMS19b, 20c, 21 and 23a the order in which the rules are asked (`topUp`, `back`, `writeOffBy`, `leaveFacts`). `packages/server/test/isolation/world.ts`: a world takes its places at Google away when its file ends.

Skipped: none

For TADMS01: seven points.
- The clock of a handler is read in three places: `packages/server/src/procedures/advertising/managed.ts` (`advertising.details.set`), `packages/server-admin/src/procedures/advertising/managed.ts` twice (`tasks.add`, `managedSettings.get`). Each becomes the clock of TADS when it is there; nothing under `managed/` reads one.
- The router `advertising` is spread from this track alone: `packages/api-contract/src/contract/index.ts` and `packages/server/src/procedures/index.ts` (`{ ...advertisingManaged }`), `packages/api-contract-admin/src/contract.ts` (`{ ...managedAdvertising }`). TADS has the same key: both are spread into one, or one replaces the other without a conflict in a type.
- `packages/permissions/test/matrix/part-41.test.ts`: its head and its rows are of this track; TADS writes the same file. The merge keeps the rows of both and one head.
- The guard's input that `needOf` and `costOf` get is made by hand in `deposit-need.test.ts` and in `second-half.test.ts` (`costsOf`): compare `from`, `days`, `figuresReadAt` and `inFlight` with TADS's builder.
- The spending that `putIn`, `writeOff` and the views get is one number for the account and one through a day, days of the account's zone that are over: TADS must be able to say both, and say when a day is settled.
- `StopFact` (`money-views.ts`) names a cause, since when and what ends it: compare with TADS's stop and its `system_…` causes.
- `LinkedIdentity` (`managed/extras.ts`) must still fit `WireIdentity` of the merged contract file.

Plan changes needed: five briefs (TADMS23a, 23b, 26, 27, 20c).
- TADMS23a: "Owns" lacks `packages/server/src/advertising/managed/request.ts`. Nothing writes `close_sent_at` and `close_tried_since` (they are not in what a move may set, and `write` is for the Page's columns alone). Add: "`request.ts` (one function each that notes, under the lock of the request, that step (4) began and when a closing was first sent; neither is moved once it stands)". Add to "What the facts must say": "`money.depositEnded` is the last `endedAt` of the rows whose cause is not `loss`, as `leftAtMostOf` has it; else a write-off would ask for one more reading". Add: "after `end` the job of leaving sends nothing: LinkedIn's `do: 'close'` on day 35 is sent by TADMS24b alone".
- TADMS23b: "Owns" lacks `packages/server/src/advertising/managed/deposit-store.ts`. The note of TADMS18d in the brief asks for a function there that writes `closed_at` of the balance row: add the file to "Owns".
- TADMS26: "Owns" lacks `packages/server/src/advertising/managed/deposit-store.ts`, and `tasks.done` on `close_by_hand` sets `closed_by_hand_at` of the balance: no other file may write that table. Add the file, "for one function that notes `closed_by_hand_at`".
- TADMS27: "Owns" lacks `packages/server/src/advertising/managed/deposit-store.ts` and `packages/server-admin/src/advertising/{money-views,views}.ts`. A view's row wants `tenantId`, `balanceBeforeMinor`, `createdAt`, `nextLookAt`, `note` and `error`, which `readAccount` does not give: add "`deposit-store.ts` (one read of the rows with these members, under the same order as `readAccount`)". `mayTake` and the texts of `twin_open` and `no_entry` are made in the two view files: add them. Add to `deposits.list`: "ask `writeOffReading` (by `staff`) first, then the spending through its day; the free amount is null while one figure is unknown, not the 0 of `freeMinor`".
- TADMS20c: `readAccount` leaves out `balance_since_minor`, `reads`, `last_complete_at` and `paused_seconds`, which `judgeDoubt` wants. The brief owns `deposit-store.ts`; add the sentence "one read there gives the doubt of an open row; no other file selects these columns".

Lines for docs/DECISIONS.md:
- TADMS06c: the isolation world takes its own places at Google away when its file ends (`afterAll` in `packages/server/test/isolation/world.ts`), so a run of K1 that ends as it should leaves no account that is watched later; what a run that is cut off leaves is ended by the prune of the test database.
- TADMS06c: `second-half.test.ts` holds both bounds of contract section 6, point 36, against what TikTok really has (invented in the test) and not against a second count of our own rows, so that a fault in the counting cannot hide itself.

Lines for autobuild/FINDINGS.md:
- TADMS06c (closes TADM-F70): the worlds of the isolation tests remove their own places at Google; `ads_watch_next` took 228 ms after seven K1 runs on one database. A run whose hooks run out of time can still leave places (2 after one such run); the prune ends those.
- TADMS06c (open, tests, not of this step; adds to TADM-F71): `pnpm kpi:k1 --gate` was red in 3 of 6 runs beside other lanes, by the 5 s and 10 s limits, in 16 files (`regions`, `webhooks`, `lifecycle`, `part-14` and others); all 16 were green by themselves on the same database.
- TADMS06c (open, low; for TADMS27, view of TADMS26c): with the gate of managed spending shut, `depositAccountOf` can still say `mayAct` true for one account; only the top of the answer says that no money may go in.
- TADMS06c (open, low; for TADMS27, view of TADMS26c): a deposit that failed by silence has `waitsFor` null although staff have an open task about it.
- TADMS06c (open; for TADMS23a, 23b, 26, 27): four briefs need a file that they do not own (`request.ts`, `deposit-store.ts`, the money views); see "Plan changes needed" of the report.

Joined (order 159: reviewed steps share one full run): the code of this step (`second-half.test.ts`, `world.ts`, the two mends of its review in `money-views.ts`) was committed with TADMS25b, whose full run held it: exit 0 in 5502 s, 3858 test files, 175547 tests. This commit brings `docs/ARCHITECTURE.md`, the reports and the lines of the two lists.
