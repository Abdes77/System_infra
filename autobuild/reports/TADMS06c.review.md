# TADMS06c review · The second free half together

Reviewed and mended in lane 3, on the base with TADMS25b and TADMS26c as reviewed. Nothing committed, no `save`, no full `pnpm verify`.
The step holds. The builder's test did not run on this base (10 of 11 red, for one missing fact) and runs again; both seams of the order are mended.

Changed after the full run: nothing. The review was made in the lane before it.

Also changed: `packages/server-admin/src/advertising/money-views.ts` and `packages/server-admin/test/advertising/money-views.test.ts` (the two seams), `packages/server-admin/test/advertising/view-facts.ts` (one line: the facts of the tests have the new member), `autobuild/kpi.json` (written by K1).

Found and changed:

1. **Medium, a wrong word to staff (seam a).** With the gate shut, `mayAct` of an account of money could be true, though the schema says of it "whether money may be moved
   here now". The frozen shape does not make it the account's own, and `no_invoice_comparison` is among its refusals already. So `AccountMoneyFacts` has one more member,
   `spendingRefused` (what `managedSpendingRefusal()` answers; required, so no caller can forget it), and `depositAccountOf` answers with its code: after `no_account`,
   `in_doubt`, `under_way` and `closed`, before `no_right`. `back` never asks it: money comes back with the gate shut (point 37). The schema is unchanged. Test:
   `while the gate of managed spending is shut no money goes in, and it still comes back`; also the first test of `second-half.test.ts`.
2. **Low (seam b).** `depositRowOf`: a deposit that failed by silence and has no entry has `waitsFor` `staff`, with the text of a deposit in doubt, which is right for it word for
   word. Settled by staff, found, or with an entry: null. Test: `one that failed by silence waits for staff until it is settled or found`; also `second-half.test.ts`.
3. **Base.** `second-half.test.ts` gives each deposit its `currency`, read from the table. The builder's seam 3 (`accept` without `tax_unusual`) is closed by the review of TADMS26c.
4. **Medium, tests.** The new test let faults through that it is there for. Added: the balance and the spending of the view against the last reading and the figures at every point;
   whose account and tenant each account and each row names; the sums of the second deposits, worked out by hand for each zone; the balance read before a transfer; the counted and the
   booked amount of the invoice that differs; that a Page nobody asked for or proved is `asked` and not `granted`; when the leaving began.
5. **Low, `docs/ARCHITECTURE.md`.** It said that the gate "is asked" before any claim. `claimRow` does not ask it, the caller has to: said so. The two bounds hold at every claim (point 36), not "at every moment".

Faults planted (each in one place of a function that another step calls, the file put back after it):

- 50 planted, none of them among those the builder names. 20 of the first 43 passed `second-half.test.ts` as it was; **each of the 20 is caught by the tests of the step that built the
  function**, and 7 of them now by `second-half.test.ts` too. Of 7 more (tenants, ids and signs swapped), 5 were caught there at once, one after a further line (item 4: whose
  account), one by `deposit-settle` and `deposit-store`.
- Units: the balance in major units, 1 % as 10 %, a net one cent off, ten days as ten hours, an hour as a minute, 48 hours as 48 days, the balance before a transfer times 100. Signs: money
  back, the base after a loss, the cost of money back, the entry's own direction. Zones: the need, the figures of the pause and the blind day in UTC. Tenants and ids: the balance row and
  the request of another tenant, an account named by its tenant's id, another line's tax, counted for ledger, another month.
- None is left: the checksums of `managed/*.ts` and `server-admin/src/advertising/*.ts` after the last fault are those taken before the first.

K1 (`world.ts`):

- It removes by the ids that this file's worlds made, and a file of the isolation folder has modules of its own, so no other file's row can go: a place `k1-slot-of-another-file` put in by hand
  was still there after `platform-api.test.ts` (987 passed); removed again.
- It cannot hide a leak: the hook is registered when `world.ts` is loaded, before any hook of the file, so it runs after the last test and after the file's own hooks.
- `pnpm kpi:k1 --gate`: exit 0 at the first run, 4989 cases, 0 failed, 0 leaks, 5 min 30 s; no place `k1-slot-…` left after it.

The part "Plan changes needed" of the builder's report: the five are right, four of them not whole. In place of its sentences:

- **TADMS23a**: as the builder has it for `request.ts`, `money.depositEnded` and LinkedIn; "neither is moved once it stands" means within one leaving, because a cancelled one clears
  `close_tried_since`. **Missing:** "Owns" also gets `packages/server/src/advertising/managed/deposit-store.ts`, "for one function that notes `closed_at` of the balance row; closing a TikTok account
  calls it". This step closes the first account, not TADMS23b; without it `blindSince` counts no word of staff and no failed look, and what TikTok keeps is never written off.
- **TADMS23b**: "uses the function of TADMS23a for `closed_at` of the balance row in `force`, in the closing transaction and for a tenant that billing closed"; it need not own the file then.
- **TADMS26**: right for `closed_by_hand_at`. **Missing:** `packages/server/src/advertising/managed/request.ts`, "for one function that notes `extra_ready_at` (`smart_plus` is ended while the
  request stays where it is, and only a move may set that column today)".
- **TADMS27**: right, and the row also wants `currency`. **Missing:** "one function in `deposit-store.ts` that notes `back_asked_at` and `back_asked_minor`, unless TADMS21 built it"; and "`spendingRefused` of each
  account's facts is what `managedSpendingRefusal()` answered for the top of the same answer". This holds for `accounts.get` (TADMS26) too.
- **TADMS20c**: right; `judgeDoubt` wants `balance_minor` (before the transfer) as well, which `readAccount` also leaves out, and nothing writes `reads`, `last_complete_at`, `looked_at` and `paused_seconds`
  but the claim that sets them back. The sentence becomes: "one read in `deposit-store.ts` gives the doubt of an open row, `balance_minor` included, and one write notes a look; no other file names these columns".

Seen and left, with a line below: `invoice-compare.test.ts` is red now and then; `fees.test.ts` is red on a lane's database.

Checks on the final files (after K1 only `docs/ARCHITECTURE.md` changed, and the three phases ran after that):

- `tadm-checks.mjs needs tadh tadk tadt`, `apart` (81 files), `contract` (5 copies), `tests packages/server/test/advertising/managed`: each exit 0.
- `second-half.test.ts`: 11 passed. `money-views.test.ts`, with its folder: green but for the two lines below.
- `phases.sh`: typecheck, lint and check exit 0. `pnpm kpi:k1 --gate`: exit 0. `tadm-checks.mjs scope TADMS06c`: exit 0 with this report in place.
- Nothing was copied from elsewhere; no contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed.

Lines for docs/DECISIONS.md:
- TADMS06c review: `mayAct` of an account of money (`depositAccountOf`) is false with `no_invoice_comparison` while the gate of managed spending is shut, because the schema says "whether money may be moved here now"; the facts of the view have the member `spendingRefused` for it. Money back (`back`) and the single rows do not ask the gate.
- TADMS06c review: a deposit that failed by silence waits for `staff` as long as its row has no entry, with the text of a deposit in doubt; no new code.

Lines for autobuild/FINDINGS.md:
- TADMS06c review (closed here): the two findings of TADMS06c on `mayAct` with the gate shut and on `waitsFor` after silence are mended in `money-views.ts`, each with a test.
- TADMS06c review (open, tests, of TADMS25b): `packages/server-admin/test/advertising/invoice-compare.test.ts`, "is one that the list has, for staff, and holds the month and nothing else", asks that the whole task row as text does not match `/20000|777/`. The row holds two random ids, so about 1 run in 50 is red by chance (reckoned on 200,000 pairs of ids; seen twice here, green alone in the 10 runs after). Remedy: leave `id` and `tenant_id` out of the text that is searched.
- TADMS06c review (open, low, tests, of TADY): `packages/server-admin/test/advertising/fees.test.ts` wants the plan `standard`, which only the seed or another test makes. On a database made anew (`lane.sh reset`) 1 test and its clean-up are red, alone too, and each run leaves its plans behind.
- TADMS06c review (open; for TADMS20c, 23a, 23b, 26, 27): the corrected sentences for the five briefs stand in `autobuild/reports/TADMS06c.review.md`; they replace those of the builder's report. The one that costs money when it is missed: TADMS23a has to write `closed_at` of the balance row.
- TADMS06c review (note; for TADMS19b): `claimRow` does not ask `managedSpendingRefusal()`; the claim of a deposit in has to, under the locks.

Ran:

All by `lane.sh run 3`.

- `second-half.test.ts`: on the base as it came (10 red), then after each change; the last: 11 passed.
- The runner of the faults (`.tmp/r/mut.mjs`): 43 against the new test, the 20 that passed against 12 files of their owners, 14 against the sharpened test, 2 against three files.
- `packages/server/test/advertising/managed` whole; `packages/server-admin/test/advertising` with `packages/api-contract-admin` (822 of 824; the two red ones above); `invoice-compare.test.ts` twice whole and 8 times its one test; `fees.test.ts` alone.
- `platform-api.test.ts` with a foreign place; K1 once; `phases.sh` twice under the lock; the commands of "Done when" but `save`.

Read:

- The brief, the builder's report, `git diff HEAD`, `second-half.test.ts` in full; contract section 6 (points 10, 23 to 25, 28 to 31, 33, 36, 37, 39); Q41.1234, 1240, 1242, 1250, 1262, 1266.
- In full or nearly: `deposit-{amount,need,gap,loss,match,settle,store}.ts`, `leave-rules.ts`, `page-proof-rules.ts`, `identity-store.ts`, `look-times.ts`, `invoice-rules.ts`, `spending-gate.ts`; `money-views.ts`, `invoice-views.ts`, `invoices.ts`; in part `request.ts`, `account-views.ts`, the shapes of `api-contract-admin/src/advertising/managed.ts`, the migrations 4120 and 4126.
- `money-views.test.ts`, `view-facts.ts`; of the isolation folder `world.ts` in part and the cases on `ads_slots` of `platform-api.test.ts`; `vitest.config.ts` (which files share modules).
- The briefs TADMS20c, 21, 23a, 23b, 26, 27, and which of these waits for which in `autobuild/plan.json`.
