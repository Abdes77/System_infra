STATUS: DONE

New: `tools/kpi/revenue.mjs`, `tools/kpi/revenue-run.ts`, `tools/kpi/test/revenue.test.ts`. The first run of the whole path found two seams: one in the product (repaired), one in the generator (corrected). No amount and no value was ever wrong.

## Done when

1. `node tools/kpi/revenue.mjs --gate`: exit 0, `KTB10: 0; 0 of 1000 histories (seeds 1 to 1000) differ; … passed`. `docs/KPI_LOG.md` has the row and `autobuild/kpi.json` the entry `KTB10`. Two more runs by hand of 999 histories each (from seed 5000 and from seed 20000000, not recorded): 0 differ, exit 0.
2. `node tools/kpi/revenue.mjs --fault all --histories 200`: exit 0 in 22 s, 15 of 15 faults found.
3. `pnpm test tools/kpi/test/revenue.test.ts packages/server/test/billing packages/server-admin/test/revenue tools/stripe-mock tools/billing`: 28 files, 542 tests passed. Database `erp_revenue_kpi` is gone after a normal run, after SIGINT (exit 130), after SIGTERM (exit 143) and after a failure (exit 1): each is a test of `revenue.test.ts`. An interrupt sent by hand to the whole process group of a full run, as Ctrl-C does, left no database, no child and no row in the log.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full verify through `tab2-verify.sh`: `VERIFY-END exit 0 in 1124 s`. It was the second full run; the first ended with exit 1, see `Flaky:`.

Verify: exit 0 in 1124 s

KTB10: 0 of 1000 histories with a difference, target met. 75,667 rows (webhook 62,651, daily reading 12,441, before a deletion 575) and 3,779 values compared; 200 deliveries cut off; one history p50 536 ms, p95 1,177 ms (3 side by side in each of 4 processes); whole run 62 s.

Faults: 15 of 15 found in 200 histories, and without a fault 0 of the same 200 differ. Histories in which each was found: tax not taken off 193, balance ignored 115, floor for every line 158, the last line gets the rest 150, a refund with tax 171, the refund's own day for the rate 168, a won dispute forgotten 50, a failed refund forgotten 99, 30.4 days for a month 179, money paid outside Stripe counted 100, only the ten lines the invoice carries 74, a pending refund counted 37, the day the period begins for the rate 199, a company older than the unit counted 82, every row rounded by itself 119.

Repaired: `refund.created` was not among `REVENUE_EVENTS` (packages/server/src/billing/revenue.ts). A refund that succeeds at once has no `refund.updated`, and the histories tell of it by `refund.created` alone, so its rows were missing (43 of the first 60 histories). The event is now read like `refund.updated`, by the webhook and the daily reading. How bad it was with the real Stripe: by the SDK's own description Stripe also sends `charge.refunded`, which the code knew, so there it was probably no loss; I could not check that against Stripe. Test: `a refund that succeeded at once is stored by refund.created alone`. The test that counted six events of revenue now counts seven.

Generator changed: seed 604, the last daily reading of a history now stands at least one day after the one before it. The working: the product reads once per UTC day (TAB2S05d, "One pass a day"). Event `evt_h604e28` (`invoice.paid` of `in_h604c4i6`) happened on 2026-05-09 at 18:48:23 and is never delivered. The last two readings stood on 2026-05-09 at 00:07:35 and at 18:55:02, the same UTC day, so the second had nothing to do and no later one came. The right rows did not change: total 626608, tax 95939 + 1683 = 97622, net 528986, all of it paid, so N = 528986; the lines weigh 504942 and 24044, together 528986, so they get 504942 and 24044. The last reading is now 2026-05-10 00:07:35 and stores exactly these. No other random choice moved. The last reading moved in 67 of the seeds 1 to 1000; only 604 had lost anything. `revenue-histories.test.ts` now refuses two readings less than a day apart.

Plan changes needed: none

Rule 14: nothing generic. Used from this repository: `limitsEnv`, `percentile`, `brokenReading` and `exitCodeOf` of `tools/kpi/limits.mjs`, `logRow` of `k3.mjs`, `record` of `lib.mjs`, the seeded random source of `packages/ads-signals/test/random.ts`, the stand-in of Stripe; arguments are read with `parseArgs` of Node.

Settled details:
- All histories are played first, then all rows are compared at once, so a later history that spoils an earlier one is found, and so is a row of no history.
- An error nobody planted (a webhook that reports a failure, a reading that fails or leaves an event open for another reason than `unknown_company` or `not_final`, any call to Stripe that is no GET) counts as a difference of its history. Otherwise the daily reading would hide a webhook that always fails. A failed last reading before a deletion shows only when a row is missing for it.
- A reading of 1,000 histories counts only when the webhook, the daily reading and the reading before a deletion each stored rows, and all 200 cuts were made.
- The cut: one of the next three writes from a random event of the first half on (`revenue_put`, `billing_event_once` or `billing_set_past_due`), thrown before the write or after it (the answer is lost). In half of the cases the event comes again; else only the daily reading can find it. Cuts are made in webhook deliveries only, not in a daily reading or a deletion.
- One daily reading in three has a clock that runs fast, so that its pass takes several ticks.
- With `--fault`, `value` is the number of histories that differ from the wrong answer, and `pass` means every asked fault was found and nothing differs from the right answer. Such a run exits 1 when it does not pass, also without `--gate`.
- A run of more than 1,000 histories is recorded too, one of fewer never.

For later steps:
- `measureKtb10({ histories, seed, fault? })` records nothing; only the command does. It never throws for a run that broke (`value: null`), and it takes SIGINT and SIGTERM for itself while it runs: it stops its children, drops its database and ends the process.
- One line for `tools/kpi/experiments.mjs`: `measureKtb10({ histories: HISTORIES, seed: 1 })`, both exported by `tools/kpi/revenue.mjs`, with `TARGET`.
- For the review: a refund that was canceled leaves its events open as `not_final` until they are 30 days old, and they are then reported as given up although nothing is missing. That was so before this step, but now its `refund.created` is counted beside its `refund.updated`. No row is affected.
- `docs/HUMAN_TODO.md` item 43-2 lists the events for the webhook endpoint without `refund.created`. I left it, because a step only adds a line there that its brief names. Without it nothing is lost: the daily reading asks Stripe for that type itself.

Flaky: `packages/db/test/revenue-entries.test.ts` (TAB2S02a), `take 500 ids of each and refuse 501`. The first full verify had all 62,624 tests passed and ended with exit 1 for one unhandled rejection there. The file passed alone in 3 of 3 runs. The cause is in the test: it started three calls that are refused and then awaited them one by one, so a later one could be refused before anything listened. It now starts each when it is awaited; what it asserts is the same.

Open check: which events the real Stripe sends for a refund that succeeds at once (`refund.created` and `charge.refunded` are expected). Point 3 of item 43-2 in `docs/HUMAN_TODO.md` refunds a test invoice and would show it.

Deviations:
- Outside "Owns": the comment on the events in `packages/server/src/billing/events.ts`, the list of events in `docs/ARCHITECTURE.md`, a new case and the count in `packages/server/test/billing/revenue-webhook.test.ts`, the test under `Flaky:`, three lines in `docs/DECISIONS.md`.
- The generator was corrected for the time of a reading, not for an amount. The brief allows a correction only with a working; the working above shows the times and that the amounts stay.

Skipped: the live comparison with Stripe (`docs/HUMAN_TODO.md`, item 43-2).
