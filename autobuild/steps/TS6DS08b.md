# TS6DS08b · The command `pnpm db:move`, and the whole move in one run

Group 2. Kind `integrate`: it runs everything built so far as one process and fixes the seams.

## Outcome

An operator schedules, plans, runs, watches and aborts moves from the terminal, like the other `db:` commands
(Q30.59; design 2.17, 2.23).

- **The rules of a schedule** live in one place, for the command and the staff API:
  `packages/db/src/move-schedule.ts`, exported from `@erp/db`:
  - `scheduleTenantMove(platform: SqlRunner, input, { clock, hasFiles, served? }): Promise<{ id } | { problems:
    MoveProblem[] }>`, with the codes `same_database`, `target_not_active`, `target_full` (a shared target that
    does not accept or holds `max_tenants`), `target_not_empty` (a dedicated target with a tenant),
    `cross_region` (`crossRegionRefusal`), `too_soon` (window earlier than `notice_hours` from now),
    `open_move`, `tenant_not_active`, `operation_open`, and `target_not_served` when the caller could look (the
    command can read `jobs.workers` of the target; staff cannot, the preflight tells them later). The unique
    index decides between two at once (`open_move`, not an error). The input may carry `expectedMinutes`.
  - `rescheduleTenantMove`: only in `scheduled`, `copying`, `ready`; the same `too_soon` rule with the move's
    own `notice_hours`; clears `notice_sent_at` and `error`, so the new time is announced.
- **The command** `tools/db/move.mjs`, script `db:move`, made as `tools/db/databases.mjs` is (strict options,
  `--target`, every other error scrubbed):
  - `schedule --tenant --to --window <ISO UTC> --reason [--notice-hours n]`: measures first (`measureTenant`,
    `estimateWindow`) and stores the minutes with the row, because the notice goes out within a minute; `plan
    --id`: prints rows, bytes, refusals and minutes, and stores them
  - `run --id [--now] [--keep-days n] [--rows-per-second n] [--max-active n]`; `abort --id`; `list [--open]`
  - `drain --from --to --start <ISO> --per-hour n --reason`: the source's `accepts_new = false` first; one
    scheduled move, measured, per active tenant without an open one, windows spread from the start, each with
    its notice. It warns when a move's expected minutes are longer than the spread, and ends with how many
    tenants still point at the source and of which status: closed ones leave by their deletion, and a database
    with any tenant cannot be retired.
  - `run --watch [--lead-hours 24]`, until a signal. One thing at a time, never a wait inside one move (`wait:
    false`, `sliceMs`). Each turn does the first that applies: a move found in `read_only`, `verifying`,
    `switching` or `switched` without its marks, or with `abort_requested`; a window that is due; a `ready` move
    whose window is within 15 minutes; a `scheduled` or `copying` move inside the lead, earliest window first,
    for a slice that ends before the next window; minutes for a move that staff scheduled without; a cleaning
    that is due. A move that fails does not stop the others.
  - An online pass does not yield after `sliceMs` and may take 30 minutes, and the check of one very large table
    looks at no signal before its end (TS6DS07a). No other move's window may wait for that: the watch stops the
    pass through `signal` when such a window comes near, and the check looks at it between its ranges. A stopped
    pass counts as not done.
  - After a window was given up the move is `ready` and its window still due. The watch does not come back before
    the `at` that `runMove` answered, and never by itself when the error is `verify_failed`: staff decide (design
    2.21), with `run --id` or a new time, which clears the error.
  - From `switching` on `runMove` tries until it is through or its `signal` comes, also with `wait: false`. Every
    call passes a `signal`, and a target or platform that stays away holds the watch for a bounded time only, then
    it serves the other moves and comes back to this one first. A move that answers `route_differs` or
    `not_hosted` needs a person: it is printed once, not tried on every turn.
  - `Ctrl-C` ends a run between batches; in the window it finishes or gives up the window first and says so.
- `runMove` gets `rebuildPointers` of `packages/jobs/src/rebuild.ts` here (`({ tenantId, role })`). It reads the
  process environment: the command sets it as `tools/jobs/rebuild.ts` does (`rebuildEnv`), so it needs the client and
  admin URLs too.
- **What the command must know of the installation.** The reporting copies are found by
  `REPORTING_TENANT_DATABASE_URL` and `…_<ID>` in the command's own environment: `plan` and `run` print one line
  per move, `reporting copy of <id>: checked` or `not configured here`, so an operator who left the variable out
  sees it. No option for the rows of a batch (a very small batch may not end on a busy tenant).
- `plan` and the estimate count main's 25 newer tables by themselves (`policies.ts`). That a tenant's stored totals are
  built again after a move is said in the runbook (TS6DS16), not in the output.
- **No secret in any output**: no URL, password or sealed value in stdout, stderr or the `error` column.

`measureTenant` answers `refusals` as table names, not `Refusal` objects; `seconds` of `estimateWindow` includes
its floor of 30 s. A cleaning stopped by a `MoveSafetyError` is not tried again by `--watch`; `run --id` does it.

What a run does with each state it finds: the table in `autobuild/steps/TS6DS07b.md`.
- **From TS6DS07d and its review.** `runMove` answers `next: null` for a `switched` move that waits for its cleaning: the
  watch reads `cleanup_after` itself. `next` may be `abort`. A person looks after the codes of `MoveSafetyError` and
  `not_hosted`: `--watch` skips a `cleaning` move whose `error` is one of them (`runMove` would try it again each time);
  `copy_running` and `window_lock` are tried again. With `wait: false` a runner that meets an abort in the bulk copy may
  end with `next: 'copy'`: the abort is then done by the next run, never read it as "the copy goes on". A cleaning looks
  only at `signal`, not at `sliceMs`.
- From the review of TS6DS09: pass the list of `moveHooks()` as it is, or none, in `deps.hooks`: the built-in region hook is known by
  object identity, and a copy of it would end every move with `hook_failed`.

## Read

- `docs/design/part-30.md` 2.17, 2.23; the table named above
- `tools/db/databases.mjs` and its test; `tools/jobs/rebuild.ts`; `packages/db/test/registry/no-leak.test.ts`
- `packages/db/src/copy/index.ts`, `move.ts`, `plan.ts`, `clean.ts`, `purge.ts` (header);
  `packages/db/src/move-rules.ts`; `packages/db/test/copy/kit.ts` (`scratchMulti`)

## Owns

- `tools/db/move.mjs`, `tools/db/test/move.test.ts`, `package.json` (`db:move`),
  `packages/db/src/move-schedule.ts`, `packages/db/src/index.ts` (its two exports),
  `packages/db/test/write-path/exports.test.ts` (their lines), `packages/db/test/copy/schedule.test.ts`; repairs
  in `packages/db/src/copy/**`, each with a case

## Interfaces

- Provides `scheduleTenantMove`, `rescheduleTenantMove`, `MoveProblem` to TS6DS11a; the command to TS6DS13a and
  the runbook.

## Done when

- `pnpm test packages/db/test/copy tools/db/test/move.test.ts packages/db/test/write-path` passes; every case
  that drains, watches or changes a registry row runs on `scratchMulti()`, whose env the child process gets (no
  `--target`): on `multi` it would move other files' tenants; no case over 5 s:
  - `schedule.test.ts`: each code; two schedules at once give one move; a reschedule that is too soon; a drain's
    spread
  - the command as a child process: `schedule` stores minutes; `run --now` moves a tenant whose unprocessed
    outbox events then run on the target; `abort`, `list`, a usage error for each command
  - `run --watch`: a window given up is not reopened before its time, and after `verify_failed` not at all; a move in
    `switching` whose target is away does not keep the others from their windows; an online pass of one move gives way
    to the window of another; two moves whose copies take longer than the gap between their windows both keep their
    windows; a move left in `switching` and one left `switched` without its marks are finished first; `SIGTERM` during
    the copy and a second run; a tenant with a generated table moves and its placed type reads the same
  - every line printed in these cases, and every `error` stored, holds no `postgres://`, no password and no
    `v1.` value
- the report has `Plan changes needed:` for the briefs TS6DS10b to TS6DS16, or "none"
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The staff API (TS6DS11a), measuring (TS6DS13a), creating databases (TS6B). Never run it against a hosted
  database.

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
