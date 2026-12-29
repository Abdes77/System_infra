STATUS: DONE

Built: `packages/server-admin/src/revenue/daily.ts` (`revenuePart`, `REVENUE_MIN_LEFT_MS`) and `index.ts`, the part `revenue` directly after `credits` in `defaultFleetParts()`, and `packages/server-admin/test/revenue/daily.test.ts` (24 cases).

## Done when

1. `node autobuild/steps/tab2-checks.mjs named '<the eleven names of the brief>' packages/server-admin/test/revenue/daily.test.ts`: "24 tests passed, every asked name among them". The further cases are in the same run:
   - A budget that ends after three events: seven events over three ticks (3, 3, 1), the second tick on the next day; each event started with 15, 12 or 9 seconds left, never with 6.
   - A kill between storing a refund and moving the cursor: the lease stands for a minute, then the pass goes on; the refund is done again and its rows are the same.
   - An event that fails for 30 days: open for 30 passes, then given up; reported once in all, with type and code only.
   - 45 days without a worker: 30 are read, `detail.gap` is 15.
   - 250 events over three pages of the list (three list calls counted).
   - Also: an open event that grew too old while no worker ran; Stripe out of reach; the last event done dropped by Stripe; an invoice of 501 lines cut off after 500; 5,001 rows to take the person off; a failure there.
2. `pnpm test packages/server-admin/test/fleet packages/server/test/isolation/fleet.test.ts`: 12 files, 114 tests passed. No existing test changed; none lists the default parts by name.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full `pnpm verify` through `tab2-verify.sh`: `VERIFY-END exit 0 in 1067 s`.

Verify: exit 0 in 1067 s

Rule 14: nothing generic. Stripe is read through the installed SDK; claims, leases, reports and the reading of an event use what the repository has (`updateCursor`, `throttledReport`, `revenueOfEvent`).

Settled details:
- The cursor `fleet.revenue` keeps the times of all open events by type and code, not only the oldest. So one that grew too old while no worker ran is still reported, and the number given up is exact.
- An open event is given up by the first pass that can no longer read it (older than 30 days). The report goes out after the claim of that pass: a process killed exactly between the two loses the report, not the count. Several events of one type and code given up together make one report.
- An unfinished pass goes on where it stopped, also on a later day; that day's own pass begins with the next tick after it.
- When Stripe no longer has the last event done, the list goes on by that event's time.
- An invoice whose stored rows are a whole number of full batches (500) is read again, not skipped.
- A pass is done only when the persons are taken off too, over several ticks when needed. When that fails, the pass ends all the same, the error is reported, and the next day tries again.
- An invoice that is skipped moves the cursor with the next write, not with one of its own: it cost no call to Stripe.
- `gap` counts days that nobody read; it is only there when it is above 0. Nothing is reported for it.

For later steps:
- `detail` of the part: `read`, `added`, `open`, `givenUp`, `cleared`, `done` (0 or 1), sometimes `gap` and `stopped` (`budget`, or `lease` when another process took the pass over). They are counts of the whole pass; `units` counts the events of this tick that were not skipped. The cursor holds `day`, `from`, `began`, `last`, `open`, `done` and the same counts except that `open` is there a list of times by `<type> <code>`. The runbook of TAB2S05e can name these.
- A "given up" report reads `revenue: <event type> could not be stored for 30 days (<code>)`. The code is `unknown_company`, `not_final` or that of the error. A charge whose only refund was canceled also answers `not_final`, so it is reported as given up after 30 days although nothing is missing.
- `@erp/server` now also exports `EVENT_STRIPE_MS`, `REVENUE_BATCH` and `usesStripeMock`.
- The end of a pass takes the person off every row of the database that is old enough. A test that runs the part should use a clock in the past, as `daily.test.ts` does (2020), or it empties the rows of other test files.
- `fleet/tick.ts` and `revenue/daily.ts` import each other, as the other parts do: use nothing of tick.ts while the module loads. That is why `REVENUE_MIN_LEFT_MS` is a number; a test holds it equal to `EVENT_STRIPE_MS` plus the margin.

Deviations:
- Outside "Owns": `BATCH` of `packages/server/src/billing/revenue.ts` is exported as `REVENUE_BATCH`, and the three exports above were added to the index files, so that no number is written twice. `docs/ARCHITECTURE.md` (the fleet tick) has a paragraph and two names more; `docs/DECISIONS.md` has four lines.
- The brief says the cursor keeps the time of the oldest open event; it keeps all of them (see "Settled details").

Open check: nothing here has seen the real Stripe. To confirm with a live key: that the key of the staff process may list events, and that `events.list` answers `resource_missing` for a `starting_after` it dropped.

Skipped: none.
