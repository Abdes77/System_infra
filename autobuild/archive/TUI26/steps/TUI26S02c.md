# TUI26S02c · Cancelled, a debt or not; and a debt we never heard of

Depends on: TUI26S02a. The spec is `autobuild/SPEC.md`; its decisions D1 to D15 are not reopened here. Protect the paying customer first: a wrong shut is worse than a day of free access.

## Outcome

One column says whether a workspace is over because it was cancelled, also while an old debt is open, so that the website of a company that left goes offline and that of a company that only does not pay stays with staff's choice. And a subscription Stripe gave up, whose debt we never heard of, shuts nobody without 14 days.

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S02a, S02c, S02b, S03. The track session does all of it (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck and lint may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S02c: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S02c.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.

- **Corrected on 30 December 2026 by the track session, after the first attempt:** the build is finished and its report says BLOCKED for one reason, a mistake of the plan: `frozen.mjs --reviewed` was asked for before the review exists. The gate now runs `node tools/checks/frozen.mjs` at the build and `--reviewed` once `autobuild/reports/TUI26S02c.review.md` is there. The work of the first attempt is in the working tree: do not build it again. Read its report and the diff, run the checks of the plan that ran before, repair what is red, correct the report and its first line. The reviewer's report names `docs/contracts/tenancy.md` by its full path.

## Read

- autobuild/SPEC.md D2, D3, D6, D7, D13, D15; the closing blocks of the reports of S01a, S01b and S02a; autobuild/reports/TUI26S02a.review.md, "What Stripe sends when a subscription ends" and the open point about `unpaid`
- packages/db/migrations/platform/5990_workspace_end.sql whole; the call of the hold in packages/server/src/billing/ask-end.ts (`unpaid`, `paused`)
- packages/db/test/platform/ended-support.ts and ended-workspace.test.ts

## Owns

- packages/db/migrations/platform/5990_workspace_end.sql: `billing_end_checks`, `workspace_end`, `auth_subscription_save` and what they need, nothing else of it. No other branch and no server has this file yet, so it is edited in place and no 5993 is made
- packages/db/src/contract.ts, platform-api.ts, schema/platform.ts, only for the new column and the note; docs/contracts/tenancy.md (the row of `workspace_end`), with its record line `- CONTRACT 2026-12-30: ...` in docs/DECISIONS.md and what `node tools/checks/frozen.mjs --reviewed` asks for
- packages/db/test/platform/ended-cancelled.test.ts (new), ended-support.ts, and what older tests assert about the columns of `workspace_end`; packages/server/test/billing/ended-unpaid.test.ts (new); packages/server/test/isolation-inputs/platform-api.ts if its list asks for it; docs/DECISIONS.md, new lines at its end

## Do not change

- packages/server/src/**: the event path is closed; D15 is built in the SQL, below `events.ts`. The sweep's own call of the hold stays as it is.
- Access, `ended_at`, `gone_at`, the days: `cancelled` changes none of them. Website and advertising code of other tracks is not here.

## Interfaces

- `workspace_end(...)` gets the column `cancelled boolean` as its LAST one, `cancelled: boolean` in the TypeScript answer. True or false, never null; false for a closed workspace that was never cancelled, for one that runs, and for one cancelled to a day to come.
- `platform.billing_end_checks.end_asked boolean not null default false`, written by `auth_subscription_save` when the row turns to `canceled`: true when the row held, or the new one brings, `cancel_at_period_end` or `cancel_at`. Taken back before the end: false. A later save of the ended row with both empty never takes it back. The locks and their order stay as the head of 5990 says.
- D15 in `auth_subscription_save`: from `active`, `trialing` or `past_due` to `unpaid` or `paused`, no `past_due_since`, and the workspace over by then: the hold of at least 14 days from now, by `billing_end_hold_write`. Repeats of the same event lengthen nothing. A workspace with another current subscription, or none that ended before, is not touched.
- **After a change of 5990** every local database that ran it has another checksum. Make `erp_test` anew, which holds only what the tests put there: `dropDatabase` of tools/db/lib.mjs, then `node tools/db/ensure.mjs`. Never write a checksum by hand. While you do that nothing else uses the database.

## Done when

- every check of the step passes
- `ended-cancelled.test.ts`, each on rows as they come: cancelled and over, no debt: true; cancelled to the period's end or to a date, with a debt from before the last paid day: true once it is over, while `ended_at` and `gone_at` are null; the event of the end without both marks: still true; ended by Stripe after failed payments, never asked: false, while the debt is open; that debt paid: as `ended_at` says; asked, taken back, then ended for the debt: false; two subscriptions, only the last one decides; one still runs: false; a row that ended before the note existed: by its two columns; closed by staff: by the same rule, not by the status
- the days, the stage and `gone_at` of every case of `ended-workspace.test.ts` are what they were: no assertion there changes but lists of columns
- `ended-unpaid.test.ts`, by real events: `payment_failed` lost, then `updated` with `unpaid`, beside a subscription that ended 300 days ago: open for 14 days, then shut; the same event three times: the same day; `payment_failed` comes an hour later: the debt's stages decide; with the clock running first: as before this step; alone, without an old one: as before
- `ended-cost.test.ts` passes with its limits unchanged

## Out of scope

- The question in the website's gate, TADY's two places, mails (S02b), pages.
