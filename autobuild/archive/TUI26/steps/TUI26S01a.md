# TUI26S01a · The rule in the database

Depends on: nothing. The spec is `autobuild/SPEC.md`; its decisions D1 to D12 are not reopened here. Protect the paying customer first: a wrong shut is worse than a day of free access.

## Outcome

`platform_api.billing_state` shuts a workspace whose subscription ended because it was cancelled, from the end of what it paid, and nobody else. One function says who is gone, since when, and until when the data is kept; 90 and 14 stand only in this SQL. Workspaces that ended before this migration stay open until they were told.

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S01a, S01b. The track session does all of it (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck and lint may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S01a: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S01a.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.

## Read

- autobuild/SPEC.md: R1, R2, R5, R7, D1 to D9, and corrections 4, 5, 15 to 17
- packages/db/migrations/platform: 0641:33-199, 0642:170-240, 5985:1-90; in 5981:310-352 the clock; in 5983:36-85 the token of a subscription
- docs/HOWTO.md: "Add a migration", "How to add a definer function", "How to change a frozen contract"
- one example per kind of test: packages/db/test/platform/billing-state.test.ts (a rule), billing-fixed-dates.test.ts (a repair of stored data, and what a stopped clock clears)
- look at 599x and at every branch once more for a second change of these functions

## Owns

- packages/db/migrations/platform/5990_*.sql (not edited once applied anywhere but here: then a new number); packages/db/src/{platform-api,contract}.ts and packages/db/src/schema/platform.ts; packages/db/test/**
- docs/contracts/tenancy.md; tools/contract-frozen.json (by `pnpm contract:record`); docs/DECISIONS.md, new lines at its end only
- packages/server-admin/src/lifecycle/export.ts, only `PLATFORM_COLUMNS_LEFT_OUT` and the column lists above it: each new column with its reason, or exported
- packages/server/test/isolation-inputs/platform-api.ts; packages/server/test/billing/subscription-end.test.ts and packages/server-admin/test/tenants/subscription-end.test.ts, only the cases that assert today's fault

## Do not change

- Applied migrations, 5980 to 5989 above all; any other product code of the servers; `clock-model.test.ts`; the sweep and the notices (S01b).

## Interfaces

Exactly these names, each `platform_api` one with a wrapper in `@erp/db`, grants to `erp_client` and `erp_admin` by name, an isolation input and a line in tenancy.md. All in 5990, one transaction:

- Columns `platform.tenant_billing.end_hold_for`, `end_hold_at`, `end_hold_until`, `platform.tenant_overrides.gone_floor` (timestamptz, null). Table `platform.billing_end_checks (stripe_subscription_id text primary key, period_unpaid boolean not null default false, first_asked_at, asked_at, answered_at, reported_at timestamptz)`: no tenant. Not columns of `billing_subscription_marks`: a write there changes the token of an event under way.
- `auth_subscription_save` also takes `cancel_at` (named: written, not named: kept). When a row turns from `unpaid` or `paused` to `canceled` it notes `period_unpaid` (D2). While the cursor `billing.ends_pass` exists and is not `done`, it sets the hold of D6 when a current row without a stored end turns `canceled` (D5). Look at the lock order of its callers first (5981, 5985).
- A helper in schema `platform` that alone knows D2 and the open-until day, for ended rows and for running ones taken as ended; `billing_state` calls it only where no current subscription was found. Same columns, STABLE, order of D3. Rule (5): before the open-until day all dates null; after it state and stage `shut`, `shut_at` that day, `restricted_at` and `close_at` null.
- `platform_api.workspace_end(p_tenant_id)`: one row with the columns of the table in D7, by those names. `infinity` never leaves it.
- A trigger before an update of `grace_until`, `shut_until` on `tenant_overrides` keeps `gone_floor = least(the day that held, now())`. It reads, and writes its own row only; the lock order of 5985 stays.
- New body of `platform.billing_clock_turned` (D3): at a stop with every subscription that began over, only passed dates go. Any other start or stop as today.
- `platform_api.billing_end_hold(p_tenant_id, p_end)`: D6. With `p_end` null only under the condition of `pay_opens_days`, written once; it then clears `period_unpaid` of the workspace's rows. Answers the date that stands, or null.
- The data part: the holds of D6 (also without a row in `tenant_billing`); a dated hold (`end_hold_for` and `end_hold_until` both 14 days on) for current rows with `canceled_at` and no `cancel_at_period_end`; the cursor `billing.ends_pass` with the value `from:<the time one hour on, ISO UTC>`, only if a current row without a stored end exists.

## Done when

- every check of the step passes, the slow files and `kpi:k1 --gate` among them
- `ended-workspace.test.ts` holds a model of D2, D3 and D6 in TypeScript that shares no code or SQL with the rule, and compares: the whole table (each status of one and of two rows, {canceled, unpaid} and {canceled, paused} with and without a clock, a row that was `unpaid` when it ended, dates null, past and to come, a debt from before, at and after the end, card-less trial, staff's dates before and after the hold was set, hold none, dated, infinite, a null hold asked for under each of these, status closed) and at least 2,000 generated lives with a fixed seed: 0 differences, and no current subscription is ever `shut` by rule (5)
- a named case for every bullet of D2 and each "not" of R2; a missing renewal stays open; paid 100 days after the end: open 14 days, `delete_at` 90 days after those; paid twice: the day does not move
- `billing-fixed-dates.test.ts` gains, by ACCESS and not by `delete_at`: an ended workspace that owes, with a date of staff to come: open until that day after a payment and after a voided invoice, also when `billing_set_past_due` of an old server stops the clock; a passed date goes; one that runs on: both go, as today
- the day shown is the day kept: `would_end_at` of a running subscription beside an ended leftover, once `unpaid`, of a longer period, equals `ended_at` after the cancellation; a yearly period paid after its end counts in full
- `workspace_end`: every column while it runs, is cancelled, held, open by a date, shut, closed, owes; 90 after a cancellation, a closing by staff and a card trial cancelled before its charge; 30 for a card-less trial; stored 30, 60, 400; staff's date cleared, a stopped clock clearing it, opened again: `delete_at` never earlier than one answered before; a date in 2036 corrected to 2027 leaves no trace of 2036
- `ended-before-release.test.ts` runs the data part on workspaces of each sort: nobody's state changes in the moment of the migration; an old `shut_until` two days after the release: open for 14 days from it; an end that comes before the pass is through, with and without `canceled_at`: 14 days; the same with the cursor `done` or absent: none
- `ended-cost.test.ts`, 5,000 seeded workspaces: `billing_state` per call takes at most 1.5 times what the body of 0641 takes in the same run; the figures stand in the report
- the record lines of the frozen files stand at the end of docs/DECISIONS.md, review `autobuild/reports/TUI26S01a.review.md`

## Out of scope

- The sweep, notices and checkout in SQL (S01b); mails, Stripe calls, pages, the lifecycle.
