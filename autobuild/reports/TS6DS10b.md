STATUS: DONE

## Built

- `packages/server/src/hosting/notice-sweep.ts`: `hostingNoticeSweepJob()`, entry `hosting-notice` of `jobs` in
  `packages/server/src/cron.ts`, after `adsManagersJob()` and before `fxFetchJob()`.
- `hosting.notice`: `packages/api-contract/src/contract/hosting.ts`, `packages/server/src/procedures/hosting.ts`, and
  their entries in the two indexes.
- Texts: namespace `hosting` in `en.json` and `ar-XB.json`, and in `NAMESPACES` of `packages/i18n/src/init.ts`.
- Tests: `packages/server/test/hosting/{notice,notice-sweep}.test.ts` with `support.ts`,
  `packages/server/test/isolation-inputs/hosting.ts`.
- `docs/ARCHITECTURE.md` (section 3, one paragraph; section 10, one table row), four lines in `docs/DECISIONS.md`.

Searched and used (rule 14): nothing to search, the step is platform-specific. The sweep follows `feed/expire-job.ts`;
events, mail and marks use the existing `commitChange`, `move-notice.ts` and the functions of migration 3030.

## Done when

1. `pnpm test packages/server/test/hosting packages/server/test/billing-stage/matrix.test.ts
   packages/server/test/background/cron.test.ts packages/server/test/money/fx-fetch.test.ts packages/i18n
   packages/api-contract tools/test/vitest-projects.test.ts`: `Test Files 17 passed (17)`, `Tests 288 passed (288)`.
   The slowest case took 4,269 ms (`matrix.test.ts`, stage `ok`); no case took 5 s.
   - Sweep: one event and one audit row in the move's own tenant, one mail per admin, a second run does nothing; a stop
     between event and mark (two events, one mail); a new window, also one set between event and mark; a tenant in
     `read_only` and one whose database refuses the connection are one log line each and the next is told; two runs at once.
   - `notice_hours` 0: 30 minutes ahead it is announced, mailed, marked and shown; with a passed window there is no
     event, mail or mark, and `hosting.notice` still answers.
   - Procedure: null without a move, before the 24 hours and from `switched` on; the six states in between; while the
     database refuses writes; only the caller's tenant; 401 without a session.
2. `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (3846 cases, 0 failed; tenant tables covered 130 of 130; tenant procedures
   covered 307 of 307; tenant jobs covered 70 of 70)`. The 307 are every procedure of the tenant and portal
   contracts, so `hosting.notice` is one of them. It ran before the last change, which is one test file outside the K1
   suite (`managers.test.ts`); the full verify after that change contains the K1 suite as tests.
3. typecheck, lint, check and all tests: the full `pnpm verify` after the last change, `Test Files 2396 passed | 34
   skipped (2430)`, `Tests 97599 passed | 63 skipped (97662)`.

Verify: exit 0
Verify time: 2251 s

Before this report `ps -ef | grep -c "[v]itest"` printed 0.

UI_DEFERRED: the row TS6DS11 that stands there already (track TUI24 builds it). The banner in the shell's top area calls
`hosting.notice` at load, every 10 minutes and at once after any `TENANT_MOVING` answer. Null: no banner. States
`scheduled`, `copying`, `ready`: `hosting.notice.before` with `{{date}}`, `{{time}}` and `count` = `expectedMinutes`, or
`hosting.notice.beforeUnmeasured` with `{{date}}` and `{{time}}` when `expectedMinutes` is null. States `read_only`,
`verifying`, `switching`, and after a `TENANT_MOVING` answer: `hosting.notice.during`. It disables no button.

## Findings:

Three full verifies ran.

- Run 1, exit 1 after 2,343 s, caused by this step: `packages/server/test/advertising/transport/managers.test.ts`
  ("stands in the cron list just before the rates fetch"). Corrected, see Deviations.
- Run 2, exit 1 after 2,210 s: two cases of `packages/records/test/totals-tenant-parallel.test.ts` ("keeps the other
  tenant out of a total by choice / by month that runs with parallel workers": `expected 0 to be greater than or equal to
  1`, PostgreSQL started no parallel worker). The file is on the brief's list of known red and this change does not touch
  it. Alone: `Tests 6 passed (6)`.
- Run 3, on the same tree as run 2: exit 0.
- Limit of the sweep: a run takes the 50 nearest windows. If 50 or more moves fail minute after minute, those with later
  windows are not reached. `tenant_moves_due_notices` has no cursor to go past them.
- A database that does not answer holds a run until the driver gives up on the connection. The run then stops for lack of
  budget, and the next run of the same process takes the failed move last.
- Order 684: `defineJob` has no field `account`, and this step adds no `defineJob`; the sweep is an entry of the cron list.
  Wanted behaviour: it also writes for an account that does not pay (`records`), because the move happens to it too.

Deviations:

- Three existing tests outside "Owns" that list what this step adds: `managers.test.ts` said that `ads-managers` is the
  last entry but one. The brief puts the new entry between it and the rates, so the case now names the last three
  entries exactly. `matrix.test.ts` got `hosting.notice` in its list of reads, and `i18n.test.ts` the namespace `hosting`.
- `packages/i18n/src/init.ts` names the namespace, or the app would not load the texts.
- An addition to the pattern of `expire-job.ts`: a move that failed is tried last in the next run (DECISIONS).
- The new tests run on a scratch database of their own, because the sweep takes the due moves of the whole installation.
- `pnpm contract:export` and `pnpm api:openapi` were not run: `pnpm check` (`contract`, `public-api`) did not ask for them.
- `autobuild/kpi.json` changed through `pnpm kpi:k1`.

Skipped: none.
