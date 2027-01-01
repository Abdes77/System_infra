# TUI26S02e · Never shut out by the first message

Depends on: TUI26S02d. The spec is `autobuild/SPEC.md`; its decisions are not reopened here. A small step: one rule, in the place where S02d gives the 14 days, and two cases that the review of S02d left.

## Outcome

A customer is never shut out by the first message he gets. When Stripe ends a subscription whose debt we never heard of and no mail has named a day for that debt, the 14 days start from the end, once per debt.

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S02a, S02c, S02b, S02d, S02e, S03. The track session does all of it (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck and lint may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S02e: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S02e.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.



## Read

- autobuild/SPEC.md D6, D10, D13, D15 (its last part, "Ruled on 30 December, 15:39 UTC"); the reports TUI26S02d.md and TUI26S02d.review.md; the closing block of TUI26S02b.md
- packages/db/migrations/platform/5990_workspace_end.sql: `auth_subscription_save`, `billing_end_hold_write`, the notes of `billing_end_checks`; 5991: `billing_notices_take`, `names_day`, `billing_end_told`; packages/server/src/jobs/billing-notice.ts, the order of telling

## Owns

- packages/db/migrations/platform/5990_workspace_end.sql: what `auth_subscription_save` and `billing_clock_save` do about a debt never heard of, `cancelled` of `workspace_end`, and a note in `billing_end_checks` if it needs one; edited in place, for no server and no other branch has it
- packages/db/src/contract.ts, schema/platform.ts, only if a note gets a column; docs/contracts/tenancy.md only if a sentence becomes untrue, then with its record line
- packages/db/test/platform/ended-cancelled.test.ts, ended-support.ts, the model of ended-workspace.test.ts; packages/server/test/billing/ended-unpaid.test.ts; docs/DECISIONS.md, new lines at its end

## Do not change

- packages/server/src/**, 5991, 5992. If the rule cannot be told from what 5991 and the job write, that is `STATUS: BLOCKED` with the reason.
- The days of anybody who was named a day, who asked for the end, whose debt clock ran, or who pays.

## Interfaces

- "A mail named a day for this debt": a notice of this workspace that names a day, marked as sent, written since we first heard of this debt. Marked as sent is enough; whether it arrived is not asked. A notice that lapsed without a mail named nothing: where the data cannot tell the two apart, choose the side that shuts nobody, and say so.
- Once per debt: the new start is noted, so that no repeat, no late event, no second end and no later run gives it again. A payment clears it with the other notes of S02d.
- Under the locks and in the order of the head of 5990. After a change of 5990 make the local test databases that ran it anew (`erp_test`, `erp_multi_*`, `erp_moved_*`; leave `erp_dev` and `erp_test_platform` alone).
- `node tools/checks/frozen.mjs --reviewed` cannot pass before the review of this step; the gate knows it. Do not report BLOCKED for it and write no review.

## Done when

- every check of the step passes
- by real events, with the sweep and the mails: `unpaid`, no mail, the end more than 14 days later: open for 14 days from the end, one mail that names that day, then shut and one mail that access ended
- the same end repeated, by the event and by the sweep, before and after those 14 days, and the events in the other order: no second start
- a mail had named a day before (an older ended subscription beside it, as S02c has it): the old day stands
- paid in between, then given up again: the new debt counts for itself
- `unpaid`, then somebody asks for the end, and one who cancelled: no days
- the end within 14 days of `unpaid`, with no mail before it: this rule holds for it too, so 14 days from the end; the cases of S02d that expected the first day change for that reason only, and each is named in the report
- `unpaid`, ended by Stripe, a month and a year paid, `invoice.paid` told before and after the end, and twice: open to the end of the paid period in every order, never less; a payment that covers no later period: as before
- `cancelled` after a debt paid behind Stripe's own end: false, within the days and after them; the cases of S02c that expected true change for that reason only, each named in the report; asked for: true, paid or not; docs/contracts/tenancy.md says it so, with its record line
- one line in docs/DECISIONS.md for the accepted limit of an end made by hand at Stripe
- the limits of `ended-cost.test.ts` hold unchanged

## Out of scope

- A mail at `unpaid` itself; the reason of an end that Stripe's event carries.
