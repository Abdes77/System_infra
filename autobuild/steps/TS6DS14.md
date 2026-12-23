# TS6DS14 · Harden: the move from end to end

Group 2.

## Outcome

One pass over everything a move can do to a tenant's data, by someone who looks for what the steps did not think
of. Every finding is repaired with a test, or written down with its reason (Q30.52 to Q30.57, Q30.63).

- Every case of design 5.4 is present and passes (the table in `autobuild/reports/TS6DS12.md`); what the track's
  review reports left open is closed (`grep -n "open\|not fixed\|Findings" autobuild/reports/TS6DS*.review.md`).
- Look for, and prove or repair:
  - a transaction of the engine that sends a statement before the tenant is set; replica mode outside
    `writeTenant`; a statement built from table data or from an operator's words
  - every writer that passes `hosting.enter` by: owner functions called as `erp_admin` (restore, purge),
    migrator tools (`db:storage`, `feed:reset`, `db:logs`, `db:online`), the daily `db:parts`: what each does to
    a tenant in `copying`, `read_only`, `switching` and `switched`, in a table in the report
  - each row of the state table in `autobuild/steps/TS6DS07b.md` against the code, with the platform database,
    the source and the target failing one at a time
  - two operators, two moves on one pair of databases, a move and `pnpm db:migrate`, a new release between copy
    and window
  - a target whose credential changes, a registry row set to `disabled` during the copy, a table added by a
    migration while the copy runs, workers that stop serving the target
  - what a stale process reads between the platform's update and the source's `moved`
  - deletion, export, restore and archive beside a move; every cursor that keeps a database id or an address
  - a one-time outside effect whose record a move refuses: the refresh of a connection's OAuth token (the vendor
    rotates it; `connectors/oauth/refresh.ts`, `ensureRefreshLease`), a payment call, a mail without a key
  - a pool that ends after 5 s under a worker's transaction of 30 s (TS6A-F3); a reporting copy that comes back
    after hours; a switch to the standby while a move is open (`tools/standby/switch.mjs`)
  - that switch while a tenant is **in its window**: `feed:reset -- --all` raises every other tenant and exits 1, so
    stage `after` stops and `health` has not run. Decided: this stays, no code change; the operator ends the move
    and runs `--resume` (TS6DS16 writes it down). Prove with a test that this way ends: a move found in `read_only`
    whose saved horizon comes from another server (one above and one below the current transaction number) and
    whose epoch nobody raised: `runMove` ends `switched` with both sides equal and the epoch raised, or gives up
    to `ready`, and `feed:reset -- --all` then exits 0
  - the lock of TS6DS06d: every way into `copying` and `read_only` goes through `setState` (no other update of
    `tenant_moves.state` in `packages/**` and `tools/**`, except `scheduled` and staff's own)
- **Four findings left to track T11F** (merge review of 23 December 2026). Look whether `main` or T11F brought
  them; the report has a line each, and what is missing goes to the closing report, not into this step:
  `exportSourceFor` picks `branch` for a database only the registry knows; `lifecycle.exportLink` and
  `archiveLink` write no row in the tenant's log (`docs/REQUIREMENTS.md` section 9, B5); `DIRECT` and `OPENER` of
  `logged.test.ts` do not know `purgeTenantBatch`; `finishArchiveRuns` is silent for a registry-only database.
- `docs/THREAT_MODEL.md`: lines for the move (assets, threats, the protection and its test), added only.

## Read

- `docs/design/part-30.md` 2.16 to 2.23 and 5.4
- `packages/db/src/copy/**`, `packages/db/src/move-{rules,schedule,guard}.ts`, `packages/db/src/online.ts`,
  `tools/db/{move,setup,ensure}.mjs`, `packages/jobs/src/run.ts` (`runJob`)
- `packages/server/src/hosting/**`, `packages/server-admin/src/procedures/{moves,delete}.ts`,
  `packages/server-admin/src/databases/**`, `packages/server-admin/src/lifecycle/{delete,archive}.ts`,
  `packages/server-admin/src/restore/{engine,replay}.ts`, `packages/server-admin/src/lifecycle/{export,branch}.ts`,
  `packages/db/src/{archive-drop,snapshot}.ts`
- `docs/THREAT_MODEL.md` (the lines of TS6A)

## Owns

- repairs in the code named under "Read", with cases in this track's tests; `docs/THREAT_MODEL.md` and
  `docs/DECISIONS.md` (added lines)

## Do not change

- Applied migrations (a repair is a new file `303<n>_…`), frozen files without a record line, KPI targets,
  existing isolation cases.

## Done when

- `pnpm test packages/db/test/copy packages/db/test/hosting tools/db/test/move.test.ts packages/jobs
  packages/server/test/hosting packages/server/test/isolation/hosting-move.test.ts
  packages/server-admin/test/moves.test.ts packages/server-admin/test/databases` passes; `pnpm kpi:k1 --gate`
  exits 0
- `pnpm kpi:move --gate --log` at full size exited 0 when this step changed `packages/db/src/copy` (the gate
  checks it); else the reading of TS6DS13b stands and the report says so
- `node tools/checks/frozen.mjs` exits 0. With `--reviewed` it may name only `T11FS01.review.md`, which comes with
  track T11F's archive (`autobuild/archive/T11F/reports`) when that track is in `main`; any other line is yours
- the report has a line per point above: what was tried, what was found, the test
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- New features; documents other than the threat model (TS6DS16).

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

## For the reviewer

Fable, high: the independent review of this track's change to tenant isolation, required before the merge. Spend
the time on what no Fable review has read, or what changed since one did:
- the engine, `packages/db/src/copy/**`, in the order a move runs: tenant set on every transaction; replica mode
  only in the target's writes; no statement built from table data; the replay of generated tables; lock
  protocol; switch; cleaning and abort, and on which connection each delete runs (`purge.ts` had its own Fable
  review: read what calls it, and it again where that review ran on Opus);
- **deletion, export, restore and archive beside a move**: `lifecycle/{delete,export,branch,archive}.ts`,
  `procedures/delete.ts`, `restore/**` with `moved_since` in `replay.ts`, `snapshot.ts`, `archive-drop.ts`;
  **the resolution of the merge** in export, deletion and purge: `git show --remerge-diff d675b8be1 --
  packages/db/src/purge.ts packages/db/src/index.ts packages/server-admin/src packages/server-admin/test`;
  **jobs**: `runJob` in `packages/jobs/src/run.ts`; `packages/db/src/online.ts`
  and the other owner tools;
- **who holds what**: `tools/db/setup.mjs` and `ensure.mjs` give `erp_migrator` two new rights, `SET` on
  `session_replication_role` and membership of `pg_read_all_stats` (it can read the text of every role's running
  statements): right for this role, for no other, and what the hosted databases get;
- the client functions, the notice, sign-in and the staff path only as far as they changed since their own Fable
  reviews: `git diff <commit "TS6DS01b: review", "TS6DS10b: review", "TS6DS10c: review", "TS6DS11a: review">..HEAD
  -- <their files>`; in full where that review ran on Opus.

Then try to break the claims of the builder's table. **If the account's Fable usage is 70 % or more**, an Opus
high review that saw none of the work covers exactly this list, and the orchestrator adds the line to
`autobuild/FABLE_OWED.md`.
