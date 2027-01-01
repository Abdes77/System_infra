# TUI26S03a · A debt whose end Stripe refuses is seen and tried again

Depends on: TUI26S02f. The spec is `autobuild/SPEC.md`; its decisions are not reopened here. A small step.

## Outcome

A customer cancels while an older `unpaid` subscription still holds a debt. When Stripe refuses to end that one after the last paid day, staff see it, and the daily job tries again until it is done. Nothing is charged anew without anybody knowing, and no debt disappears.

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S02a, S02c, S02b, S02d, S02e, S03, S02f, S03a. The track session does all of it (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck and lint may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S03a: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S03a.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.





## Read

- autobuild/SPEC.md D3, D11, D17; autobuild/reports/TUI26S03.review.md whole; the closing blocks of S02a, S03 and S02f
- packages/server/src/billing/cancel.ts (step 5, `endAfter`, `resumeWorkspace`), cancel-record.ts, ask-end.ts (the sweep's part and its budget), stripe.ts (`setSubscriptionEnd`)
- how an alert of billing is opened, brought up to date, closed by itself or by staff: packages/db/migrations/platform/5982 and 5987, packages/server-admin/src/fleet/alerts.ts, docs/RUNBOOK.md where it names such alerts
- Stripe's documentation: does an `unpaid` subscription take `cancel_at`? If a page says it plainly, the report names the page and quotes the sentence; if none does, the report says so

## Owns

- packages/server/src/billing/{cancel,cancel-record,ask-end,stripe}.ts and a new file beside them if it is clearer; packages/server/src/procedures/billing.ts only for what the press answers
- one new additive migration packages/db/migrations/platform/5994_end_refused.sql, or none if 5990 to 5993 hold what is needed; packages/db/src/{contract,platform-api}.ts, schema/platform.ts
- packages/server-admin/src/fleet/alerts.ts and the catalog text of the new alert, only as far as an alert of a new kind needs it; docs/RUNBOOK.md, one entry: what the alert means and what staff do
- tools/stripe-mock, additively: a switch by which it refuses `cancel_at` on an `unpaid` subscription
- packages/server/test/billing/cancel.test.ts, a new test file for the job, packages/server/test/isolation-inputs/platform-api.ts, the older tests where a list of alerts grows; docs/DECISIONS.md, new lines at its end

## Do not change

- packages/server/src/billing/events.ts; migrations 5980 to 5993; the days and the stages of anybody.

## Interfaces

- The main cancellation is done and on record before the older one is asked for; a refusal there does not make the press read as failed. The answer says that the workspace is cancelled; the customer has nothing to press again. What went wrong is ours: the alert, with ids and Stripe's code only, no name, no address.
- A refusal (Stripe answers no) and a silence (no answer, 5xx, 429) both leave the wish on record. The daily job tries again inside the sweep's budget, never before the other customers' turn is safe, with an idempotency key of its own, so that a try whose answer was lost does nothing twice.
- The wish ends when the end is set, when the customer takes the cancellation back (`billing.resume`), when the debt is paid or when that subscription is over; then the alert closes by itself. Staff can close it by hand, and it does not come back for the same subscription and reason.
- It never ends that subscription earlier than the last paid day, and never at once while its debt is open.

## Done when

- every check of the step passes
- with the stand-in that refuses: the press answers as cancelled, the last paid day stands, one alert; the job tries the next day and again, one alert, not one for each try; Stripe then agrees: the end is set, the alert closed, one audit row
- silent at the press, then answering: the same without a second end
- taken back between two tries; the debt paid between two tries; that subscription ended by Stripe between two tries: no try after it, the alert closed
- two runs of the job at once, and the job beside a press; the job dies after Stripe did the work
- a workspace without such a debt asks Stripe nothing more than before (the calls counted); a sweep with many such wishes keeps its budget
- the debt stays owed throughout, and `billing.status` names it

## Out of scope

- Calls to the real Stripe; a page of its own for it.
