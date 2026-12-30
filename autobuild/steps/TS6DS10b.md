# TS6DS10b · The notice: the sweep and `hosting.notice`

Group 2.

## Outcome

The tenant hears of its move: the event of the mail (TS6DS10a) is written for each due move, and the app can ask
for the notice it will show (Q30.60, Q30.61; design 2.22, 4.4). No screen is built.

- **Sweep** `hostingNoticeSweepJob()` in `packages/server/src/hosting/notice-sweep.ts`, one entry `hosting-notice` of
  the `jobs` list in `packages/server/src/cron.ts` (after `adsManagersJob()`, before `fxFetchJob()`, which stays
  last). The route calls it once per tenant and minute, but it works for the whole installation: it follows
  `feed/expire-job.ts` (process memory, cursor `hosting.notice`, at most once a minute, the tenant id ignored). For
  each of `tenant_moves_due_notices(50)`: `commitChange` in **that move's tenant** as the system actor, audit action
  and event `hosting.move_scheduled`, payload `{ moveId, windowAt, expectedMinutes }` as `move-notice.ts` reads it:
  `windowAt` as `Date.toISOString()` writes it (another text form or offset is refused), all three fields present
  (minutes null only for a move an hour old that nobody measured); then `tenant_move_notice_sent(id, windowAt)` with
  the window that was announced: a reschedule in between stays due. One tenant's failure (a tenant being moved, a
  database that does not answer) is one log line and the others go on. A stop between the two calls writes a second
  event; the mail's key makes it one mail.
- **A move with `notice_hours` 0 is announced like any other** (decided 23 December 2026): the number says how far
  ahead a window must be, not that nobody is told. The sweep makes no exception and `3030` stays as it is: the
  event is the entry in the tenant's own log, and a mail too many does less harm than a workspace that is
  read-only without a word. Only a window that is no longer ahead when the sweep comes (or `run --now`) gets no
  mail; nothing waits for one (`notice_missing` of TS6DS07b asks only when `notice_hours > 0`), and
  `hosting.notice` answers for such a move too, from 24 hours before its window until the switch.
- **Procedure** `hosting.notice`: `packages/api-contract/src/contract/hosting.ts`,
  `packages/server/src/procedures/hosting.ts`; feature `core`, scope `tenant`, effect `read`, no input; output
  `{ windowAt: string, expectedMinutes: number | null, state } | null` with the six states of design 4.4. It
  asks `platformApi().tenant_move_notice(<the request's tenant>)` and reads no tenant data, so it works during
  the window. Every signed-in member may call it.
- **Texts** of the banner of design 2.22 in `packages/i18n/locales/en.json`, namespace `hosting` (`before` with
  date, time and minutes, `before` without minutes, `during`), and `pnpm i18n:test-language`.
- The inputs in `packages/server/test/isolation-inputs/hosting.ts`; the exported contract (`pnpm
  contract:export`, `pnpm api:openapi` if the checks ask).

## Read

- `docs/design/part-30.md` 2.22, 4.4; `docs/HOWTO.md` "Set `effect` on a new procedure"
- `packages/server/src/feed/expire-job.ts`, `packages/server/src/hosting/move-notice.ts`,
  `packages/server/src/cron.ts`
- `packages/api-contract/src/contract/limits.ts` and `packages/server/src/procedures/limits.ts` (a small read),
  `packages/server/test/isolation-inputs/limits.ts`

## Owns

- the new files; added entries in the contract and procedure indexes, `cron.ts`, the catalog;
  `packages/server/test/hosting/{notice,notice-sweep}.test.ts`

## Done when

- `pnpm test packages/server/test/hosting` passes:
  - the sweep: one event in the right tenant and one mail per admin; a second run does nothing; a stop between
    the two calls: still one mail; a rescheduled move notifies again, also when it is rescheduled between the
    event and the mark; a failing tenant does not stop the next; two runs at once
  - `notice_hours` 0, the window in 30 minutes: one event, one mail per admin, marked, and `hosting.notice`
    answers; the same with a window that has passed before the first sweep: no event, no mail, not marked, and
    `hosting.notice` still answers while the state is before `switched`
  - the procedure: null without a move, before the 24 hours, from `switched` on; the notice in between; only the
    caller's tenant
- `pnpm test packages/server/test/billing-stage/matrix.test.ts packages/server/test/background/cron.test.ts
  packages/server/test/money/fx-fetch.test.ts` passes; no case over 5 s
- `pnpm kpi:k1 --gate` exits 0 and covers `hosting.notice`
- the report has a `UI_DEFERRED:` line for the banner, for the row that stands there already (TS6DS11; track TUI24
  builds it): what it must do, `hosting.notice`, the catalog keys
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- What requests answer during a move (TS6DS10c); the app during a real move (TS6DS10d).
- The banner in `packages/runtime`, `e2e/hosting-move.spec.ts`, the accessibility scan (TUI24).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay (`account: 'waits' | 'drops' | 'records'` of `defineJob`) if that field
  exists; if not, its report says the wanted value.
- Known red in `main`, not this track's (run that file once more alone, name both results, weaken nothing):
  `records/test/totals-tenant-parallel`, `records/test/rollup/store-answer`, `records/test/owner/stored-totals`,
  `server/test/billing-stage/states`, `intake/test/plan-size`, `server/test/isolation/resolved-cache` (set-up),
  `export-delete.test.ts` and `isolation/cross-cutting.test.ts` (sign-in cases at 5,000 ms), KINB9,
  `ads-text/test/hardening`, `server/test/knowledge/profile`, `tools/db/prune-test-tenants` (120 s),
  `server-admin/test/plans/billing-policies`, `server/test/isolation/experiments.test.ts` (TAB1 attack 6),
  `server/test/assistant-files/readers.test.ts` (2 s), `server-admin/test/restore/import-schedules.test.ts` (A10),
  `server/test/isolation/schedule.test.ts` (TSCH2 attack 13).
- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- After your last change, one full `pnpm verify` to its end (about 2,300 s since main was merged), in the background
  with a timeout of 3,600 s (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it
  passed, run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line,
  and below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If
  tests fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test: this track's two screens were put off before 23 December 2026 and are built
  by part 59 (TUI20, TUI24).
- Every `postgres(` call names `types: JSON_TYPES` (`packages/db/src/json-types.ts`; the check `json-types`; `connect`
  of `migrate.ts` has them). A JSON text given for `$n::jsonb` is stored as the document: encode once, and a test reads
  `jsonb_typeof`. Every `fc.assert` of an async property is awaited.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.

## For the reviewer

Fable, high: a sweep that reads across tenants and writes into each, and a new tenant procedure. Check that each
write goes to the tenant of its own move, that nothing of one move reaches another tenant's event, mail or log,
and that the procedure's only tenant is the request's. **If the account's Fable usage is 70 % or more**, an Opus
high review covers these points and runs the isolation cases `on.hosting.move_scheduled` and `hosting.notice`
with the ids of B and C; the orchestrator then adds the line to `autobuild/FABLE_OWED.md`.
