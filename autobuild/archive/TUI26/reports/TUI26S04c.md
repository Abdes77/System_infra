STATUS: DONE

Verify: whole run of the group owed
Deploy: none. No migration, no online step, no new variable. From the release on, the next daily run of `advertising.funds-closeout` ends collection in every workspace that was cancelled and is over by then, and what is left of its prepaid money goes back 7 days after that run.

`events.ts`: untouched.

Everything below ran on 1 January 2027 on bf4b67060e (main a2562ec47d with chain E's repairs 18), with `erp_test` made anew (`dropdb erp_test`, `pnpm db:setup`, `pnpm db:migrate`: exit 0).

## What was built

- **`packages/server/src/advertising/funds/closing.ts`**: `isClosed` became `isOver(tenantId, runtime, platform)`. Status `closed` is over and comes first; only for an `active` workspace is `workspace_end` asked, and it is over when `gone_at` is not null. An answer that does not come is an error. `endAfterClosing` asks it after it read the funding row and decides again under the lock, as before.
- **`packages/server/src/advertising/funds/job.ts`**: `runCloseout` asks `isOver` before the feature key.
- **`docs/RUNBOOK.md`**, "After reopening, look at the advertising money": the same holds for a workspace bought again after its end (asked for by the track session).
- **`packages/server/test/advertising/funds/ended.test.ts`**: 28 cases. The subscription is dated by the clock of the database, `clock_event_at` with it; the days of the money pass on the clocks of the process and of the stand-in.

What bf4b67060e changed beside this (`packages/server/src/billing/closing.ts`, `packages/server-admin/src/lifecycle/closing.ts`, migration 5997) was read: none of it changes `workspace_end`, and a closing still sets the status `closed`.

## Done when

- **The new file**: `pnpm test packages/server/test/advertising/funds/ended.test.ts`: exit 0, 1 file, 28 tests. Its first run had one red, an assertion of the new test itself: an order that needs no more money is a charge of 0 without an invoice. It now holds the amounts and the number of invoices.
- **Time of the database**: each ended workspace is asserted to have `gone_at` on the day its subscription ended, stage `shut` and status `active`.
- **Cancelled, with unspent money**: with the key, without it, and when the key went first: collection ends at the next daily run, nothing back one second before 7 days, all of it on the day, once, and no change on days 8, 18 and 60. Nothing charged: no call of `invoices.pay` on the day of the renewal, no new budget taken, the open invoice void.
- **Cancelled but still open, and in its 14 days**: the charge for January is made and paid.
- **Shut for a debt, and cancelled with an older debt**: nothing charged, ended or paid back with the key; without it the 7 and 30 days of a key that went.
- **Bought again**: six cases: a refund under way, before the money went back with and without a new budget, before the daily run, while the run is under way, and an order between the answer and the lock.
- **Two jobs at once, and a process that dies**: four runs at the same moment; one job while the other is at `void_marked`, `refund_booked` or `credit_note`, each way round for the refund; a death at each of these points.
- **Closed as before, TADY's own tests unchanged**: `pnpm test packages/server/test/advertising packages/server/test/billing/ended-debt.test.ts`: exit 0, 70 files, 4,670 tests, `closed.test.ts` and all of `funds` among them. A workspace closed without a date has its own case, in which `workspace_end` is never asked.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.

## Each rule reversed

Each change was made alone, the new file run, and the code put back (the same checksum before and after; then 28 of 28 green).

| Reversed | Red of 28 |
| --- | --- |
| `workspace_end` not asked | 20 |
| the key asked before `isOver` | 18 |
| the second question goes by the status alone | 20 |
| `gone_at` asked for every status | 1, closed without a date |
| no answer taken as "not over" | 2, one for each question |
| a workspace shut for a debt taken as over | 8 |
| `agreedAt` not compared under the lock | 1, the order between the answer and the lock |

Not run: the plan's last check, the line of the whole run of TUI26S03, which is the track session's; `pnpm verify`, which the brief forbids; the browser suites, for no screen changed.

Rule 14: nothing was searched; the step is platform-specific.

Deviations: the comments of `endAfterClosing` and `endClosed` changed too, since they said "closed" only. `docs/RUNBOOK.md` is not under "Owns"; the track session asked for the passage.

Skipped: none.

## Closing block

- Decisions: three lines `- TUI26S04c: ...` at the end of `docs/DECISIONS.md`.
- Fields and names for later steps: `isOver(tenantId, runtime, platform)` of `packages/server/src/advertising/funds/closing.ts`; the audit action stays `advertising.funds.closed_ended` for both cases.
- Changed older tests: none
- Plan changes needed: none
- For the chain session: who stopped his budget before the end keeps the day of that stop, up to 30 days. Who buys again and sets no budget gets the rest back on its day; no page tells him so, only the RUNBOOK tells staff. The money of a workspace shut for a debt stays as TADY built it; the owner is asked about that one.
