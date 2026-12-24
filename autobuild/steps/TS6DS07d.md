# TS6DS07d · Abort and cleaning

Group 2.

## Outcome

A move can be given up before its switch, and the old copy goes away seven days after it (Q30.57; design 2.21
"Cleaning" and "Abort"): `packages/db/src/copy/clean.ts`, called by `runMove`. Rows are deleted only by
`emptyTenant` of TS6DS07c and hosting states are set only by `setHosting` of TS6DS06b.

- **Abort** `abortMove(id, deps)`, in every state before `switching`: `scheduled` → `aborted` at once; later, in
  this order: `abort_requested` stored in the cursor (committed: the intent survives a kill); source `active` if it
  was `read_only`; if the target's hosting row is `incoming`, the target emptied with `expect: 'incoming'`, then
  its hosting row put back to `stats.targetHostingBefore` (a `moved` row of an earlier stay returns; removed only
  when there was none, because without a row the lazy rule of `hosting.enter` would serve the tenant there); state
  `aborted`. Without an `incoming` row there nothing was copied, or the abort got past this part before: nothing
  is deleted. A generated table stays, empty, with its ledger.
- A running runner sees `abort_requested` (also set by staff, TS6DS11a) between batches and rounds and aborts itself.
  TS6DS07b already keeps a window from opening, or gives it up, with `abort_requested`, and leaves the move `ready`
  with that error: now the abort follows. `runMove` (which looks at it nowhere else yet) finishes an abort it finds
  before any preflight, which would refuse with `operation_open` while a deletion waits for this very move, and never
  copies on; the command waits for the runner's lock. From `switching` on it is refused with the state. The states:
  the table in `autobuild/steps/TS6DS07b.md`.
- **Cleaning** in `runMove`, from `cleanup_after` on: state `cleaning`, `emptyTenant` on the source with `expect:
  'moved'`, `done`. The `moved` row stays for ever. Resumable; `failed` never: a stopped cleaning stays `cleaning`
  and goes on. A `MoveSafetyError` stops it, stays in `error`, and is not tried again by itself: a person looks.
- **No copier beside the purge** (review of TS6DS07c). The copy writes the target without the tenant's lock, so rows of
  a copy that still runs would land behind the purge. Before `emptyTenant` starts, the abort holds the runner's lock
  `erp:move:<id>` and every lane of the copy has ended. Both callers pass their `signal`: a batch that never gets its
  locks is tried without an end of its own.
- **Only its own copy.** A cleaning empties `from_database_id` and an abort `to_database_id` of the move's own
  row, never a database a caller names.

## Read

- `docs/design/part-30.md` 2.21 (from step 5), 5.4 case 6
- `packages/db/src/copy/{purge,hosting,move,rows,window,switch}.ts`; the state table in
  `autobuild/steps/TS6DS07b.md`; `packages/db/test/copy/{kit,switch.test}.ts`

## Owns

- `packages/db/src/copy/{clean,move,index}.ts`, `packages/db/test/copy/clean.test.ts`, `kit.ts`

## Interfaces

- Provides `abortMove` to TS6DS08b, TS6DS11a, TS6DS12.

## Done when

- `pnpm test packages/db/test/copy/clean.test.ts` passes on target `multi`:
  - an abort from `scheduled`, `copying`, `ready`, `read_only` and `verifying`: the tenant writes on the source,
    no row of it in a copied table of the target, no hosting row there, the neighbour in the target unchanged
    (`tenantSums`); refused from `switching`, `switched` and `cleaning`
  - `abort_requested` set while the runner copies: it stops within one batch; an abort killed after each part
    and a `runMove` after it: `aborted`, never a copy that goes on over emptied tables; a move back that is
    aborted leaves the old `moved` row and an app role is refused there
  - an abort asked while a deletion of the tenant is queued: `aborted`, not `operation_open`
  - an abort beside a copy with a batch still open: the purge starts after it has ended, and no row is left
  - a client's write held open while the abort sets the source `active` and the target's row back: it is waited
    for (`setHosting`), and nothing is lost
  - cleaning before `cleanup_after` does nothing; after it, the source is empty, the `moved` row stays, a stale
    route is still refused, the live copy on the target is unchanged (sums before and after) and the source's
    neighbour too; killed after each table and started again
  - a real move A to B to A through `runMove`: the cleaning of the first runs before the second may start, and
    after the second the live rows in A are the same as before; a cleaning whose conditions do not hold any more
    stops with its code and deletes nothing
- `pnpm test packages/db/test/copy` passes; no case over 5 s
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The purge itself (TS6DS07c); jobs (TS6DS07e); the staff "Cancel" (TS6DS11a); a deletion of the tenant while the
  old copy exists (TS6DS11b); archive runs (TS6DS11d).

## Rules of every step of this plan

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

Fable, high: this step decides when, and in which database, all rows of a tenant are deleted, and which copy serves it
afterwards. Trace, for the abort and for the cleaning, which database each call names and in which order the states
change: a kill between two parts must never leave the tenant served from an emptied copy, and no path may empty the
database the registry names. **If the account's Fable usage is 70 % or more**, an Opus high review that saw none of
the work covers exactly these points; the orchestrator then adds the line to `autobuild/FABLE_OWED.md`.
