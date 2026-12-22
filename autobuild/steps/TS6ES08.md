# TS6ES08 · Copying records back

Group 2: tracks TS6A, TS6B, TS6D and T11F are in this branch.

**Words.** A *restored copy* is one tenant's data as it was at a moment, in a database of its own beside the live one
(this track). A *restore* is track TRST1's: the live tenant itself goes back in place (`tenantRestore.*`, `pnpm
tenant:restore`, `platform.tenant_restore_runs`). Never use one word for the other, in names, texts or comments.

## Outcome

A staff member's request to copy records back is carried out in the live tenant, record by record, through the record
store (Q30.84; design 2.26, 6.4): `tools/db/restored-copy/copy-back.ts`, `runCopyBack(requestId, deps)`. It is the one new
file that may use `systemPolicy()`.

- **Which records.** `{ ids }`: these ids of the named type. `{ deleted: true }` and `{ changed: true }`: not the report's lists
  (capped, and older than now) but a fresh walk of `compareRecords` with `typeId`, in pages; its cursor is kept in the
  request row, so a stop goes on. Only ids found in the copy, whose only tenant is the restore's, are touched: an id of
  another tenant or type is not in the copy and is answered `not_in_copy`.
- **Each record**: `readCopied` (200 at a time) from `copyTenantDb`, then `writeBackRecord` with the live tenant's store
  dependencies: `getTenantDb(tenantId, 'client')`, the published schema (`defaultSchemaOf`), `systemPolicy()`, the actor
  `{ userId: null, staffId: <who asked>, requestId: 'restored-copy:<request id>' }`, the source `{ copyId, requestId, at }` and
  `fieldsThen`: the field ids of the type in the configuration **published at the moment**, read from the copy.
  packages/config gains `publishedSchemaOf(db: TenantDb)` for that, without the loader's cache (it is keyed by tenant and
  version and would answer the live configuration for the copy, or keep the copy's for the live tenant). A type the live
  configuration no longer has: the request fails `unknown_type`.
- **While people work.** Each record is its own short transaction under the row's lock: a person's save beside it waits, and
  both versions are in the history. An overwrite is meant, whatever the live version (design 2.26). A record written by
  this request is never written by it again (TS6ES01), so a run after a kill does not undo a later save.
- **Two requests at once**: a session advisory lock `erp:copy-back:<tenant id>` on the platform database; requests of one tenant
  run one after the other in the order they were made. A second process waits at most 60 s, then leaves them.
- **Results** in the request row: `{ counts: { updated, restored, unchanged, purged, refused, not_in_copy }, ids: { <outcome>: [...] },
  refused: [{ id, codes: [{ field, code }] }], missingFiles: [{ id, files }], truncated }`, at most 10,000 ids per list;
  outcome, ids and codes, never a value or a message. A `ValidationError` of one record is its own `refused` and the rest
  goes on; any other error stops the run (state `running`, `error` a code) and the next run goes on from the cursor. Saved
  every 50 records.
- **Before the first and every 50 records**: the copy is `ready` and not past `expires_at`, the tenant active, no open deletion
  and no open in-place restore run (`restore_open`), `REPLAY_REQUIRED` as in TS6ES04, and `onlineStepsSince(platform, at)` of
  TS6ES06b empty (`online_step_since:<id>`: a step converts the live rows only, so the copy's are in the old form). Else the request ends `failed` with the code; what was written stays, and the row says it.
  `TenantMovingError` (a move's read-only minutes), `TenantMovedError` and `TenantBusyError` leave the request `running`: retried
  every 5 s for 60 s, then left for the next run.
- **The other way round**: a restore guard `restored_copies.copy_back_open`, `registerCopyBackRestoreGuard()` in
  packages/server-admin/src/restored-copies/guard.ts, refuses an in-place restore (track TRST1) while a copy-back request of
  the tenant is `requested` or `running`. Its swap replaces `records` and `record_versions`: it would undo what was copied back
  and remove the rows that prove "written before". Registered where T11F registers its guard: the package's index and
  tools/tenant-restore/cli.ts.
- **Contract** (design 6.4): `tools/db/restored-copy/copy-back.ts` in docs/contracts/permissions.md §6.1 and
  packages/permissions/test/contract/system-importers.allow.json; §6.2's count follows (nine entries before the merge, plus
  what the merge brought); and the third frozen file, packages/permissions/test/contract/system-importers.test.ts, whose
  first case holds the same list and its number in the title. §6.1 also says that `@erp/records/system` exports
  `writeBackRecord` and `readCopied`. `pnpm contract:record` and one `- CONTRACT` line per file with clause, reason (a record
  goes back only through the store, on a staff member's request, in both audit logs) and review
  `autobuild/reports/TS6ES08.review.md`.

## Read

- docs/design/part-30.md 2.26, 5.5, 6.4; docs/contracts/permissions.md §6.1, §6.2; the frozen test beside the allow file; docs/HOWTO.md "How to change a frozen
  contract"
- packages/records/src/store/{write-back,compare}.ts (headers and signatures)
- packages/config/src/server/loader.ts lines 40 to 115, packages/server/src/usage-sweep.ts (`defaultSchemaOf`)
- tools/db/restored-copy/{run,rows}.ts, tools/db/test/restored-copy/kit.ts; packages/db/src/restored-copy.ts (`copyTenantDb`)
- packages/server/src/schedule/records.ts lines 1 to 60 (how a system importer states its reason)

## Owns

- tools/db/restored-copy/copy-back.ts; packages/server-admin/src/restored-copies/guard.ts and its two registrations;
  packages/config/src/server/{loader,index}.ts (the one function) with a case in
  packages/config/test; the three contract files named above; tools/db/test/restored-copy/copy-back.slow.test.ts (new)

## Done when

- `node autobuild/steps/ts6e-checks.mjs tests tools/db/test/restored-copy/copy-back.slow.test.ts:19` prints ok: changed, deleted,
  purged and unchanged records by ids, by `deleted` and by `changed`; afterwards every value equals the copy's (numbers,
  computed fields and fields added since excepted, each named) and the history, audit row and staff id are right; an id of
  another tenant, of another type and an unknown one change nothing; a refused record beside good ones; a kill after each
  saved batch and in the middle of one, then a user's save, then the run again: the save stays; two requests of one
  tenant in two processes; an in-place restore asked beside a request, both ways; an online step done since; a copy that
  expires, a tenant that is closed and one that turns `read_only` in the middle; a
  marker value nowhere in the row, output or error; no workflow run starts for a tenant with a workflow on "record changed"
- `pnpm test:contract packages/permissions/test/contract` passes; `node tools/checks/frozen.mjs` exits 0
- the report quotes the records per second of a run over 2,000 records
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Files' bytes, settings, roles, messages: only records are copied back. The command line (TS6ES10). Rule 14: no search.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database or service:
  `unset NEON_API_KEY` in every command you run.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s, and wait
  for it (12 to 23 minutes). It contains typecheck, lint, check and all ordinary tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests fail
  that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red twice is
  `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was checked. One
  who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit 0` alone on its
  line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- Ids and counts only in rows, reports, logs, errors and answers: never a value of a record, a URL, a password or a key.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
- No new screen and no new browser test (owner, 9 December 2026).
- A new test file that creates or migrates a database, or copies one, is named `*.slow.test.ts`, so `pnpm verify` stays
  under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>` (without the variable vitest leaves it out without a
  word). The gate runs every named file and fails when one did not run. A case there may take up to 60 s; share one copy
  or database per file where no case changes it. The report has one line `Slow files: <file> <seconds> s` per slow file.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track TS6E`. Shared
  documents get added lines only.
- Names of other tracks were compared with the merged code before this group began. Where one still differs, the code
  wins; say so under `Deviations:`.

## For the reviewer

List `docs/contracts/permissions.md`, `packages/permissions/test/contract/system-importers.allow.json` and
`packages/permissions/test/contract/system-importers.test.ts` by their full paths in the review report. This file switches every permission rule off: can it write into any tenant, type or record but the
ones the request names? Can the schema of the copy reach a cache the app reads? The independent security review of the track reads it again.
