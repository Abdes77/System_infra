# TS6DS11c · Two alert rules: a move that failed, a database that is full

Group 2.

## Outcome

Staff are told when a move needs them and when a database takes no more tenants (Q30.62; design 2.12, 4.4).
`packages/server-admin/src/databases/alert-rules.ts` with `DATABASE_RULES`, added to `rulesPart([...])` in
`packages/server-admin/src/fleet/tick.ts`. The engine compares conditions, so nothing calls `raiseAlert` by
hand, and rule codes hold no dot.

| Rule | Severity, subject, seconds | True while | Key and params |
| --- | --- | --- | --- |
| `database_move_failed` | `critical`, `database`, 300 | a move is `failed` (for 7 days), or open with an `error`; or is in `read_only`, `verifying` or `switching`, or `switched` without `stats.sourceMoved` and `stats.queueRebuilt`, with `updated_at` older than 5 minutes: its runner died (code `runner_gone`) | key by move id; `moveId`, `tenantId`, `fromId`, `toId`, `code` from a closed list of the engine's codes, else `other` |
| `database_capacity` | `warning`, `database`, 3,600 | a shared, active database does not accept new tenants and is at 90 % or more of `max_tenants` or `max_bytes` | key by database id; `databaseId`, `tenants`, `limit` |

`database_capacity` reads `platform.databases` and `platform.tenants` only, so it is right whether staff or the
tick of track TS6C closed the database. The texts go into `packages/server-admin/src/fleet/locales/en.json`; the
text of `runner_gone` says that the workspace cannot save and which command goes on (`pnpm db:move run --id`).
So does the text of `route_differs` and `not_hosted` in `read_only`, `verifying` or `switching`, which no run ends
by itself: a person has to look at where the tenant is served. These two, and `verify_failed`, are in the closed
list, and an `error` may hold several codes, split by `, `: the first one known is shown.
A cleaning stopped by a code of `MoveSafetyError` is an open move with an `error`: its text says that nothing was
deleted and that a person has to look.

## Read

- `docs/HOWTO.md` "Add an alert rule"
- `packages/server-admin/src/lifecycle/alert-rules.ts` and
  `packages/server-admin/test/lifecycle/alert-rules.test.ts` (the pattern),
  `packages/server-admin/src/fleet/tick.ts` (`rulesPart`)
- `packages/db/migrations/platform/3030_tenant_moves.sql`; the table of states in `autobuild/steps/TS6DS07b.md`;
  the error codes: `grep -rnE "code|error" packages/db/src/copy/{preflight,generated,hosting,window,switch,turn,hooks,purge,clean}.ts`

## Owns

- `packages/server-admin/src/databases/alert-rules.ts`, the line in `fleet/tick.ts`, the texts,
  `packages/server-admin/test/databases/alert-rules.test.ts`

## Done when

- `pnpm test packages/server-admin/test/databases/alert-rules.test.ts packages/server-admin/test/fleet` passes:
  each condition at its threshold and just below or before it, its key and params, the filled text without a
  placeholder, one mail per address, and that it resolves when the move is rescheduled, cancelled or goes on;
  the test's own tenants and databases only
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- TS6C's capacity tick; a page for alerts.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- After your last change, one full `pnpm verify` to its end (1,450 to 2,000 s), in the background with a timeout
  of 3,600 s (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed,
  run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and
  below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there.
  If tests fail that this change cannot touch, run it once more and put both runs and the tests under
  `Findings:`; red twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
