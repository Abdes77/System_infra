# TWS9closed: independent review of the repair 41bb2ddc3 (an event of a closed workspace is ignored)

Reviewed on branch `claude/final-build-tws9-e` at db07b03c6, without having seen the work. Also read: 55f51c59b
(acceptance list) and db07b03c6 (finding TWS9-F1, which is decided and not built here).

## Verdict

**The repair stands.** The line "not `active`" and the answer 200 are safe and may stay until the follow-up of
finding TWS9-F1, which has to replace the line. No product code was changed. Two statements of the documents were
wrong in a way that matters to an operator and are corrected; one test was added. What the repair costs is real and
is not repaired here, because no small change repairs it (answer 2).

## Findings

| # | Severity | Finding | What was done |
| --- | --- | --- | --- |
| 1 | medium (documents) | `docs/RUNBOOK.md` and `docs/ARCHITECTURE.md` said a reopened workspace is "as after a time without the key". It is not: without the key the address answers 404 and Stripe repeats the event for some days; a closed workspace answers 200, so the event is never sent again, however short the closing was. An operator would have counted on repeats that do not come. | Both paragraphs corrected; the RUNBOOK now names the way for older payments (send the event again from Stripe's dashboard: nothing of it was stored, so it causes a look, which the test holds). |
| 2 | low (documents) | "Opened again, `payments.daily` takes up the overdue looks" is true only for an open payment of at most 15 days; `reviveOverdue` gives an older one the alarm `payment_stuck` and no look. | Said in both documents. |
| 3 | low (documents) | "as the hooks of the inbox and of Calendly do" stood beside "answer 200". Their own addresses answer 401 for such a tenant; only the not-taking is the same. | Reworded in `docs/ARCHITECTURE.md`. |
| 4 | low (test) | The test held the gate for one type only (`checkout.session.completed` of a payment that is `started`). The price is about disputes and refunds of a payment that is paid, the path of an event that is only noted went untested, and the statement "events of the account itself are still stored" had no test at all. | New test in `packages/server/test/tenant-payments/hook.test.ts`, "a closed workspace": a dispute and a noted event leave nothing (no call to Stripe, payment, event rows, audit rows and notices as before), the event of the account is stored, and the dispute sent again after the reopening is worked off. Red without the gate (below). |
| 5 | for the follow-up | The gate stands in the way of TWS9-F1 by exactly one line: with it, an event that confirms or fails a refund sent for a closed workspace is ignored. Nothing else (no table, no contract, no function) has to be undone. | Not built (decided). Written into `docs/DECISIONS.md`: what the line has to become. |
| 6 | open, low | The status is not read under a lock (answer 3). | Not changed; it is the deletion's matter and the same for every writer of the platform. |
| 7 | open, medium once a tenant has payments | The price itself: events ignored while closed are gone (answer 2). No tenant has `payments.tenant` today, and `docs/HUMAN_TODO.md` already forbids closing a workspace with payments until the follow-up. | Not repaired; described. |

No frozen contract file was changed, by the repair or by this review. Nothing was copied from elsewhere.

## 1. Is "not active" the right line?

A tenant has two statuses only (`platform.tenants.status`: `active`, `closed`). Everything else is a billing stage or
a state of its database, and the repair does not touch those.

| What the workspace is | Status | A payment event | A refund event | A dispute event |
| --- | --- | --- | --- | --- |
| feature `payments.tenant` off | `active` | worked off | worked off | worked off |
| not paying us: `past_due` | `active` | worked off | worked off | worked off |
| read-only: `restricted` | `active` | worked off | worked off | worked off |
| shut for not paying | `active` | worked off | worked off | worked off |
| "suspended" | no such status exists | | | |
| database being moved or restored | `active` | 500, no alarm; Stripe sends again and it is worked off then | the same | the same |
| closed (staff `tenants.close`, or a trial without a card that ended unpaid) | `closed` | 200, nothing asked, nothing stored | the same | the same |
| being deleted | `closed` | as closed; after the last transaction the account is gone and the event finds no tenant (200) | the same | the same |

Events of the account itself (`account.updated`, `account.application.deauthorized`) are worked off in every row
but the last one's end; they write in the platform database only (`refreshAccount`).

Q45.909 holds: it speaks of the feature and of the billing stage, and neither is asked, before or after the
repair. "Never lost without a trace" holds in this sense: the money is in the tenant's own Stripe account; here, a
payment that was open at the closing is looked at after a reopening when it is at most 15 days old and gets the
alarm `payment_stuck` when it is older; a deleted workspace keeps no payment rows by design.

The line is the safe one, and it is the same line at which the jobs stop (`@erp/jobs` skips a closed tenant), so a
closed workspace does nothing at all. But it is wider than the cause. The cause is the removal of rows, which begins
days after the closing (7 days of notice for an automatic deletion), not the closing. The narrower line, "a deletion
has begun to remove rows", needs a function of the platform that the client role may call: a change of what that
role can read, with its own review. That is the follow-up's size, not a repair's.

## 2. Is 200 the right answer?

Neither answer writes, so the stopped deletion is avoided either way; the choice is between a lost event and
failures at the address all tenants share.

- 500 at the place of the check would fail **every** event of the account for as long as the workspace stays
  closed, the tenant's sales elsewhere with the same account too, because the check stands before the payment is
  looked for. That is worse than the previous reviewer wrote, and it settles it.
- 500 only for an event that names a payment of ours (read first, write nothing) would save a closing of under about
  three days. Not made: a closed workspace usually stays closed, so nearly every repeat is wasted, and the follow-up
  replaces the line anyway by working the event off.

What the looks catch after a reopening (`reviveOverdue`, `reviveRefunds`, the daily comparison in `look.ts`), and
what stays missed until something else causes a look at that payment:

| Happened while closed | After reopening |
| --- | --- |
| an open payment was paid, failed or expired | looked at when the payment is at most 15 days old; older: alarm `payment_stuck`, no look |
| a refund of ours was still `asked` | tried again (finding TWS9-F1 is about the time before) |
| a refund or dispute on a payment made in the last three days | found by the daily comparison |
| a refund in Stripe's dashboard on a payment that had a refund known here in the last 30 days, or one under way | found |
| a refund of ours that the bank returned later | found within 30 days of the refund, missed after |
| a first refund in Stripe's dashboard on an older payment | **missed** |
| a dispute opened or decided on an older payment | **missed**; the admins are not told its last day |
| an event that is only noted | not noted (it changes no state) |

A refund through `payments.refund` looks at Stripe first, so a missed refund cannot be given back a second time.

**No small and safe change closes the gap, so none was made.** Three things are missing: no procedure reopens a
workspace (it is done by hand), so there is nothing to hook a catch-up on; an ignored event leaves no mark of its
payment; and comparing every payment that has money is one call to Stripe each, with no bound on age (a dispute can
come months later). The two honest ways: (a) the follow-up changes the line to "the deletion has begun to remove
rows" for every payment event, not for refunds alone, which ends the price; or (b) a mark in the platform database
at the ignoring (a migration, a function for the client role, its grants and review) and a catch-up that reads
Stripe's list of events since then (a new operation of the provider and of the stand-in). (a) is the smaller and is
needed for TWS9-F1 anyway.

## 3. Is there still a window?

Yes. The status is read from the platform database, then Stripe is asked (up to 20 s), then the rows are written in
the tenant's database: two databases, no lock, not one transaction. The repair narrows the cause from "any event of
a closed workspace" to "an event that was under way when the workspace closed"; it does not end it. The same is
true of every writer that is under way at that moment, on `main` too, so it is the deletion's matter (track T11F),
not this repair's, and no steps are written here.

What can follow, from the code: a row cannot outlive the deletion, because both writing paths of an event lock the
payment's row first and write nothing when it is gone, and what they write hangs on that row by a foreign key. A
deletion can still be stopped in that case; it ends `failed` with the alert `lifecycle_failed`, and running
`tenants.delete` again makes a new operation that removes what is left (an automatic one is made again after 24
hours). So: rare, loud and recoverable.

## 4. Does the test prove it, and do the documents match?

The first test ("of a closed workspace is ignored, and worked off once the workspace is open again") proves that
nothing is asked and nothing stored, and that the event id is not noted as seen. Its second half does not prove a
catch-up: it sends the event again by hand, which Stripe does not do by itself. With the added test both are red
without the gate (`{ status: 200, calls: 3 }` where `calls: 0` is expected). No test runs the deletion beside an
event; the previous reviewer showed the foreign-key refusal once and kept no test of it. Such a test belongs to the
follow-up, which changes the deletion.

Documents: three statements corrected (findings 1 to 3). The rest of the paragraph in `docs/ARCHITECTURE.md`, the
line in `docs/DECISIONS.md` and the query in `docs/RUNBOOK.md` match the code (`run.ts` skips a closed tenant's
jobs, `refreshAccount` writes the platform only, the deletion waits for nothing of payments, the columns of the
query exist).

## 5. Commit 55f51c59b

`tools/accept/suites.json` equals `main`'s f4948a84c (`git diff --quiet`, exit 0). The documents say truly that
KWS20 is not in the acceptance run: `docs/BUILD_REPORT.md` (the bold line of "Final build, track TWS9"; the suite
row is gone), `docs/DECISIONS.md` (the line that replaces the earlier ones, which stay as history),
`docs/acceptance/suites.json` (the entry is gone), `autobuild/archive/TWS9/HANDOFF.md` and
`autobuild/reports/TWS9merge.md`. The reading stays in `autobuild/kpi.json` and `docs/KPI_LOG.md`. `pnpm check`,
which holds the report against the list, exits 0.

## Files changed by this review

- `docs/ARCHITECTURE.md`, "A closed workspace and its deletion" (three sentences).
- `docs/RUNBOOK.md`, "A workspace that took payments is closed or deleted" (the last sentence).
- `docs/DECISIONS.md`, one line at the end.
- `packages/server/test/tenant-payments/hook.test.ts`, one test added, none changed.

## Commands

| Command | Exit |
| --- | --- |
| `git diff --quiet f4948a84c HEAD -- tools/accept/suites.json` | 0 |
| `pnpm exec vitest run packages/server/test/tenant-payments/hook.test.ts` | 0 (45 passed) |
| the same with `-t "closed workspace"` and the gate line taken out of `events.ts` | 1 (2 failed, as they must); the file was put back unchanged |
| `pnpm exec biome check` on the four changed files | 0 |
| `pnpm check` | 0 |
| `pnpm --filter @erp/server typecheck` | 0 |

`pnpm verify` was not run again: it takes 50 minutes on this machine (2,998 s in the separate copy, exit 0 on
55f51c59b). What changed since is three documents and one test file, and the commands above cover them.

## What stays open

1. The price of the repair (answer 2): the two missed rows of the table. Ends with way (a) in the follow-up of
   TWS9-F1.
2. The follow-up must change `events.ts` (the gate), both closed-workspace tests in `hook.test.ts`, and the
   paragraphs in `docs/ARCHITECTURE.md` and `docs/RUNBOOK.md`.
3. The window of answer 3, with the deletion (T11F).
4. No procedure reopens a workspace, and no document says how it is done by hand.
