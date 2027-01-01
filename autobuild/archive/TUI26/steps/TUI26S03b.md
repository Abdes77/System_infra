# TUI26S03b · The end we set on an older subscription fits what comes after it

Depends on: TUI26S03a. The spec is `autobuild/SPEC.md`; its decisions are not reopened here. Protect the paying customer first; a debt does not disappear by a date.

## Outcome

A customer cancels while an older `unpaid` subscription (U) holds a debt, and U gets its end. What happens after that, another plan, a later last day, a payment of the debt, finds U's end right: no debt is lost by it, and who pays has the days that were promised.

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S03b, S04a, S05, S06, S04c, S04b. The track session does all of it (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck and lint may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S03b: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S03b.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.






## Read

- autobuild/SPEC.md D2, D3, D6, D11, D15, D17, D18; the closing blocks of S02f, S03 and S03a and their reviews
- packages/server/src/billing/{cancel,cancel-record,end-wish,ask-end}.ts whole; events.ts, only to read: `attachPaid`, `nothingOwed`, `cameBack`, `secondInEvent`; change.ts
- packages/db/migrations/platform/5994_end_refused.sql whole; 5990 `workspace_end`, `billing_debt_paid`; 5993 `billing_end_hold`, `billing_debt_settled`, `auth_subscription_save`
- docs/DECISIONS.md, "Chain F repairs 24": its table

These were found by reading the code and not by a run. Prove each with a red test first; if one is not so, say why in the report and leave it.

1. **Another plan before U's end.** The wish is deleted once the end is set (cancel.ts, 5994), so nobody remembers that the end is ours. The customer buys a new plan; at U's end the clock stops (`cameBack`) and the debt counts no more, though nobody paid it.
2. **The debt paid between the last paid day and U's end.** `invoice.paid` writes the 14 days; then Stripe turns U `active`, and `billing_debt_paid` deletes them as a hold of a debt; in the other order none is written. He is shut at U's end, which can be an hour away.
3. **The last day moves later and U's end does not:** a change of plan after the cancellation; a renewal during the press (`changeEnds` hands the older day to `endOwing`; the second press skips U because it has an end); an end that staff set on U before the last day.
4. **Our own mark passes for an end at Stripe.** U's row is marked `cancel_at_period_end` before it is ended at once; Stripe fails; the mark stays, because `look` saves only a changed status. A later wish reads it as done: no end, no wish, no alert.

## Owns

- packages/server/src/billing/{cancel,cancel-record,end-wish,ask-end,change}.ts
- one new additive migration packages/db/migrations/platform/5995_end_follows.sql (look that the number is free in `origin/main`); packages/db/src/{contract,platform-api}.ts, schema/platform.ts, packages/db/test/client-role.extras.json
- packages/server/test/billing/{cancel,end-refused,ended-paid-late}.test.ts, a new test file beside them, their support files; packages/db/test/platform/ended-*.test.ts and ended-support.ts; packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/{platform-api,client-functions}.test.ts
- docs/contracts/tenancy.md with tools/contract-frozen.json and its record line, only if a sentence becomes untrue; docs/RUNBOOK.md, the entry of `billing_end_refused`; docs/ARCHITECTURE.md where it describes the wish; docs/DECISIONS.md, new lines at its end

## Do not change

- packages/server/src/billing/events.ts: if a finding cannot be put right without it, build the rest and say so under `Plan changes needed`. Migrations 5980 to 5994.
- What stops the clock (repairs 24). Who buys after U has ended is open, as today (D18 c).

## Interfaces

- That an end is ours stays on record until U is over or paid. Taking it back or setting it anew runs in the sweep, inside its budget, idempotent, with the alert of S03a when Stripe refuses it, too. It never charges anybody and never ends U at once.
- An end that staff set at Stripe is left alone; when it lies before the last paid day, staff see it in the same alert.
- A payment's 14 days go only when something runs that has no planned end. They are never shortened by the end of U.
- A cancellation or its taking back has one audit row per change.
- Under the locks and in the order of the head of 5993. An old server beside the new one loses nobody a day.

## Done when

- every check of the step passes
- each of the four, red before and green after, by real events: (1) also with Stripe's answer lost, also when the new plan is cancelled again; (2) in every order of the events and each twice, with less and with more than 14 days left of U's period; (3) each of its three ways; (4) with two failures in a row
- the debt stays owed throughout (1) and (3), `billing.status` names it, and paying it opens the workspace
- two runs of the sweep at once, the sweep beside a press, the sweep dying after Stripe did the work: one end, one audit row
- random stories of press, take back, buy, change, renew, pay and end, against the rules of D2, D3 and D18: nobody who paid is shut before the day he paid for or was promised, and no debt ends without a payment while U lives. Say how many stories
- a workspace without such an older debt asks Stripe nothing more than before (the calls counted); the limits of `ended-cost.test.ts` hold

## Out of scope

- The pages (S05 says before buying that the older invoice has to be paid too); calls to the real Stripe.
