# TUI26S02f · Only the invoice that was paid counts

Depends on: TUI26S03. The spec is `autobuild/SPEC.md`; its decisions are not reopened here. Protect the paying customer first, and give nobody a period he did not pay for.

## Outcome

When a customer pays an invoice, the database is told which subscription and which period it was for, and counts only that. Nobody has a year of access for a small old invoice, or for the subscription he did not pay.

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S02a, S02c, S02b, S02d, S02e, S03, S02f. The track session does all of it (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck and lint may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S02f: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S02f.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.




## Work already in the tree (for the builder)

An earlier builder stopped halfway. Its work is in the working tree, uncommitted, and its notes are in `.tmp/S02f-wip.md`: read them first and carry on from "Next three". Judge that work as your own; nothing of it is settled. If the tree or the notes are missing: `git show 70b5259672:autobuild/archive/TUI26/handoff/wip.patch` and `...:autobuild/archive/TUI26/handoff/S02f-wip.md`. The local databases are new, so 5993 may still be edited; afterwards make `erp_test` anew if it took an older text.

## Read

- autobuild/SPEC.md D2, D3, D6, D15, D16; autobuild/reports/TUI26S02e.review.md, "A period nobody paid for"; the closing blocks of S02d, S02e and S03
- packages/server/src/billing/events.ts whole (its head: the clock, the order of events, the token); revenue.ts, `subscriptionOfInvoice`, and how it tells a proration and reads an invoice at Stripe; every other caller of `billing_clock_save` and `billing_end_hold`
- packages/db/migrations/platform/5990_workspace_end.sql: `billing_clock_save`, `billing_clock_turned`, `billing_debt_paid`, `billing_end_paid`, `billing_end_hold`, `auth_subscription_save`
- Stripe's documentation or the types of the installed `stripe` package: an invoice's lines, their period, proration, `billing_reason`. Name what you read.

## Owns

- packages/server/src/billing/events.ts: only what hands over the paid subscription and its period; ask-end.ts, change.ts and other callers only where the same function's input changes; packages/server/src/billing/revenue.ts only for a helper both need
- one new migration packages/db/migrations/platform/5993_paid_invoice.sql, additive: 5990 to 5992 stay as they are. Look that no number above 5992 is taken in main (`git ls-tree --name-only origin/main packages/db/migrations/platform/`)
- packages/server-admin/test/trials/lock-order.test.ts, additively, for the question about locks below
- packages/db/src/{contract,platform-api}.ts, schema/platform.ts; docs/contracts/tenancy.md and tools/contract-frozen.json with a record line, only if a sentence becomes untrue
- packages/db/test/platform/ended-cancelled.test.ts, ended-support.ts, ended-workspace.test.ts (its model); packages/server/test/billing/ended-unpaid.test.ts, ended-support.ts; new test files beside them; packages/server/test/isolation-inputs/platform-api.ts; docs/DECISIONS.md, new lines at its end

## Do not change

- The rest of events.ts: it went through a closed money review. The report lists every changed line of it with its reason, for the next money review reads that list. 5980 to 5989 and TADY's branch (`onFundsEvent`) stay untouched.
- What a debt we knew of does: a paid invoice stops the clock exactly when it does today. This step decides only which PERIOD counts.

## Interfaces

- The paid subscription and the period come from the invoice of the event; where it does not carry them, from the invoice read at Stripe by its id. Never from our row, never from "the latest".
- No period from: an invoice of zero, prorations only, an invoice without a subscription. An old invoice gives its own period, which may be over.
- With two subscriptions only the one that was paid counts, for the days, the notes of its debt and `paid_at` alike.
- The facts are missing, or Stripe does not answer in the time the event has: nobody is shut out by that, what stands keeps standing, no new period is given, and a throttled report says so to staff, without a name or an address. If the event is delivered again, it may be made good then.
- An old server that names nothing (it runs beside the new one during a release) loses nobody a day: say what the database does with its calls, and test it.
- Under the locks and in the order of the head of 5990. After a new migration the local test databases take it by themselves; drop none but your own.
- `node tools/checks/frozen.mjs --reviewed` cannot pass before the review of this step; the gate knows it. Do not report BLOCKED for it and write no review.

## Done when

- every check of the step passes
- red first, then green, by real events: (1) a yearly subscription is `unpaid`, a small or older invoice is paid: no year; (2) two subscriptions are left behind, one is paid: only its period
- an invoice of zero, a proration, a one-off invoice: no period; an invoice of a month and one of a year: that period, to its last day
- each of these with the events in every order and each twice, and in random stories against the bodies of before: nobody who paid his subscription's own invoice has a day less than before; every day that is gone was paid by nobody. Say in the report how many stories, and list each kind of difference
- the invoice without the facts, Stripe not answering, then answering at the second delivery
- advertising money: its events change nothing here, as before
- the order of locks (question of the chain session): a save of a RUNNING subscription takes its own row first and the workspace's later, or never; the save of an ENDED one takes the workspace's first, as `packages/server-admin/src/tenant-lock.ts` says everybody does. Can the two wait for each other in a ring, for one workspace with two subscriptions, or beside a deletion? The report answers with the locks each takes, one by one, the foreign keys' and triggers' too. If yes, both take the workspace's first (`auth_subscription_save` replaced in 5993). Either way one test has both under way, with the deletion too, and none ends in 40P01
- the limits of `ended-cost.test.ts` hold unchanged; an event asks Stripe nothing more than today where the event carries the facts (the calls counted)

## Out of scope

- Refunds and credit notes; the pages.
