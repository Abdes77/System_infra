# TS6DS10a: handover (23 December 2026)

The patch is `autobuild/failed/TS6DS10a.patch`, not reviewed. Both red verifies come from the machine, not from the step and
not from the size of the test database, as the builder supposed. Measured by the orchestrator afterwards, nothing else running:

- `sql-isolation`, `implies`, `request-path` together with `erp_test` at 1,101 MB: green, slowest cases 4.3, 3.8, 3.8 s. With
  `erp_test` dropped and built anew (27 MB): 3 failed at 5.0 s, slowest `implies` 4.3 s. So the size is not the cause.
- `implies.test.ts` is computation only. Its case took 2.5 s inside the first full verify of this container (05:45 UTC, 1,741 s)
  and 3.8 to 4.3 s at 13:30, then about 6 s alone at 13:34. CPU steal 0.0 to 0.3 %, load low.
- Full verifies here: 1,741, 1,756, 1,797, 1,797, 1,799, 1,713, 1,818, 1,872, 1,734, 1,777 s, all exit 0; then 1,974 and 2,286 s, red.

This is the step's one rescue: a second failure blocks it. Before `resume`, `implies.test.ts` alone must be back near 2.5 s
for its slowest case, or the build must be in another container.

# Report of the first builder

STATUS: BLOCKED

The step is built and its own tests pass. It is blocked for one reason: `pnpm verify` is red twice, so there is no
`Verify: exit 0` line. The tests that stayed red are in code this step does not touch (see Findings).

## Built

- `packages/server/src/hosting/move-notice.ts`: `hostingMoveScheduled`, registered as
  `outboxHandlers['hosting.move_scheduled']` in `packages/server/src/cron.ts`.
- `packages/server/src/emails/hosting-move-notice.tsx`, `hostingMoveNoticeMessage` in `emails/index.ts`, namespace
  `hostingMove` in `emails/locales/en.json`.
- `packages/server/test/hosting/move-notice.test.ts` (7 cases), `packages/server/test/isolation-jobs/hosting.ts`.
- `packages/server/test/email/union.test.ts`: one added entry in its list of `sendEmail` callers.

Searched and used (rule 14): nothing to search; the existing `sendEmail`, `react-email` layout and `tenantAdmins`.

## Done when

1. `pnpm test packages/server/test/hosting/move-notice.test.ts`: passes. In the second full run:
   `✓ |node| packages/server/test/hosting/move-notice.test.ts (7 tests) 1039ms`.
2. `pnpm test packages/server/test/isolation/jobs.test.ts`: passes. Run with the file above:
   `Test Files 2 passed (2), Tests 60 passed (60)`; in the second full run
   `✓ tenant job on.hosting.move_scheduled: runs for A while B and C hold marked rows; ...`.
3. typecheck, lint, check: ok in both full runs (second run: `pnpm typecheck ok in 75.3 s`,
   `pnpm lint ok in 10.3 s`, `pnpm check ok in 135.0 s`). The line `Verify: exit 0` is NOT given: see below.

`ps -ef | grep -c "[v]itest"` prints 0; no process of this step is left running.

## Findings:

- Verify run 1: exit 1 after 1974 s; 7 failed, 57759 passed, 48 skipped.
  - `packages/server/test/email/union.test.ts` "names platform: true or a tenant ..." was caused by this step (the
    new caller was not in its list). Fixed by adding the entry, as the test's comment asks; 18 of 18 pass.
  - `packages/db/test/contract/sql-isolation.test.ts`, four cases "... only rows of that tenant are reached
    (§2.4, R29)": 5,000 ms timeout.
  - `packages/server/test/request-path/request-path.test.ts` "a locked tenant answers 402 on every procedure ...":
    5,000 ms timeout.
  - `packages/server/test/inbox/ai/kpi.test.ts` "KINB9 ...": p95 8,178 ms, target 8,000 ms.
- Verify run 2 (with the union fix): exit 1 after 2286 s; 5 failed, 57761 passed, 48 skipped.
  - the same four `sql-isolation.test.ts` cases (timeout);
  - `packages/records/test/scope-index-review/implies.test.ts` "over 4,000 generated rules ...": 5,000 ms timeout.
- The failing files run on their own afterwards (not a third verify): still 5 failed, 29 passed. Three
  `sql-isolation` cases at 5,001 to 5,006 ms (the fourth passed at 3,982 ms), `request-path` 402 at 5,005 ms, KINB9
  failed. `implies.test.ts` passed at 3,581 ms.
- Likely cause (an inference, not proven): the local test database has grown. `erp_test` is 1,101 MB while
  `erp_dev` is 25 MB, and the global setup closed about 2,400 test tenants. `sql-isolation` reads the tenant tables
  of that database, so it gets slower as rows pile up. I did not drop or recreate the database, and changed no
  test limit. Suggested for whoever retries: recreate the local test databases, or start on a fresh machine, then
  run `pnpm verify` once. These cases were not run against the commit without this step.
- A wait in this session first read an old `verify.exit` (`exit 0`) that an earlier run had left in the shared
  scratchpad folder. It was not this step's result and is not used here. A later agent should use its own file
  names there.
- Once per window rests on the email provider's idempotency keys, which Resend (and the fake) keep for 24 hours.
  A repeat more than 24 hours after the first send would mail again; platform mail has no log row of its own.
- From Resend's documented behaviour, not tried here: a second event with the same key but a different message
  (the workspace renamed, or another `expectedMinutes`) is answered 409. The handler would count that as a failed
  send and the outbox would repeat the event until its attempts run out, although the first mail did go out.

## For TS6DS10b

- `windowAt` must be `YYYY-MM-DDTHH:MM:SS[.fraction]Z` (what `Date.toISOString()` writes). A PostgreSQL text form
  or a `+00:00` offset is refused. All three fields must be present; `expectedMinutes` is `null` when unknown.
- The idempotency key uses `windowAt` normalised with `toISOString()`, so two spellings of one instant are one window.

DECISIONS: TS6DS10a: `windowAt` is accepted only as ISO UTC with `Z` and seconds, and is normalised in the
idempotency key, so one instant is one window however it is written.
DECISIONS: TS6DS10a: an expected length of 1 is written "about 1 minute".
DECISIONS: TS6DS10a: added the new platform-mail caller to the list in `test/email/union.test.ts` (outside "Owns"),
because that test requires every `sendEmail` caller to be listed there.

Deviations: the one added entry in `packages/server/test/email/union.test.ts` (above). No file that the unmerged
tracks change was touched; no doc was edited.

Skipped: none. No live check: no email account is used.

Plan changes needed: none from this step. The items the coordinator already holds in the plan's notes from group 1
reports (for TS6DS07a to TS6DS10c) stand as they are.
