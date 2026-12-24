STATUS: DONE

Merge of `origin/main` b069e2035 (pull requests 210 and 213) into `claude/final-build-ts6d-e`. Nothing is committed; what
was resolved or changed is staged and `.git/MERGE_HEAD` stands. **`pnpm verify` was not run**: the reviewer runs it.

## Conflicts

| File | Resolved |
| --- | --- |
| `docs/DECISIONS.md` | both sides, no line lost (`diff` against either parent has no removed line). Main's sections come first, this track's section stays last |
| `packages/db/src/snapshot.ts` | the import of `JSON_TYPES` (main) and `type Sql`. `databaseIdOf` is left out: `snapshotTenantDb` takes a database id since TS6DS06c and nothing in the file calls it |

## Order 432: the connections

No case was found in which a move encodes a value twice or a value arrives as a JSON string, neither with the shared types
nor before them. A move sends JSON as `$n::text::json` or `$n::text::jsonb`, which both encodings store alike.

| Where | Connection | JSON on it | Verdict |
| --- | --- | --- | --- |
| `copy/open.ts` `openLane` (`openCopySide`, `openPlatformLane`) | `connect` | rows as `$1::text::json`; cursor and stats as `$n::text::jsonb` | right |
| `copy/open.ts` `withOwner` | `connect` | none of its own | right |
| `copy/generated.ts` `ledgerOf`, `generated/replay.ts` (4) | `connect` | the ledger has no JSON column | right |
| `copy/reporting-copy.ts` | reporting pool of `tenant-db.ts` | none | right |
| `copy/{bulk,catchup,verify,plan,policies,preflight,purge,hosting,rows,session,switch,turn,window,move}.ts` | open none, work on the lanes above | see below | right |
| `move-guard.ts` `withToolLocks` | `connect` | none | right |
| `online.ts` | `connect` | step state, `$2::jsonb` with a text (main's repair) | right |
| `generated/apply.ts` (2) | `connect` | `last_error`, `$n::jsonb` with an object | right |
| `logs-switch.ts` | `connect`, `openTenantPool` | none as a parameter | right |
| `purge.ts` | `openTenantPool` | none | right |
| `snapshot.ts` | own pool, `types: JSON_TYPES` | reads only | right |
| `tools/db/{feed-reset,storage,parts,typemoves,databases}.mjs` | `connect` | `databases.mjs`: `provider_ref`, an object | right |
| `tools/db/{setup,ensure,logs,prune-test-tenants,reporting}.mjs` | none of their own: `psql`, or functions of `packages/db` | none | right |
| `tools/db/{global-setup,rebuild-grown}.mjs` | plain `postgres(` | two numbers of a lock; on the check's list with that reason | right |
| `server-admin/src/lifecycle/{export,delete,branch,operations,move-settle}.ts`, `restore/{engine,outside,swap}.ts` | `authDb`, the tenant pools, the snapshot pool | `$n::text::jsonb`; one `$2::jsonb` with a text in `swap.ts` on the tenant pool, which always took a text as JSON | right |
| `server/src/hosting/move-notice.ts` | the platform API | none | right |

How each kind of value travels in a move:

- **Copied columns** are read as `column::text` and written through `json_to_recordset` with a cast to the column's type, in the
  bulk copy, the rounds and the repair (all three call `writeRows`). The driver never parses them. JSON null is the text `null`,
  SQL null is null.
- **Sums and fingerprints** are over `row(…)::text` in the database.
- **There is no COPY stream**: a move reads with a cursor and inserts.
- **Cursor and stats** go out as text and come back parsed by the driver.

Connections of tests:

- `packages/db/test/dated/scratch.ts` made plain ones, and the lanes of `copy/kit.ts` are among them. **Changed**: it takes
  `JSON_TYPES` now, so the copy tests encode as the product does.
- `rows.test.ts` uses `connect`; `withConn` has the types.
- `reporting.replica.test.ts` (2) and `test/multi.ts` stay plain: they send no JSON.

## The proof

New: `packages/db/test/copy/json-values.test.ts`.

1. A whole move by `runMove`, on connections the runner opens itself, from `scheduled` to `switched`. An object, an array, a
   string, a string that holds JSON, the string "null", a number, a boolean, JSON null and SQL null arrive with the same
   `jsonb_typeof` and text by the bulk copy, by a round and by the window's repair (the run's log names the repaired table).
   After every turn `jsonb_typeof` of `cursor` and `stats` is `object`; so are `cursor.copy`, its `progress` during the bulk
   copy, and `stats.hooks` after the switch.
2. The platform lane, a side's lane (also inside `writeTenant`) and `withOwner` store the full table of `test/json-table.ts`.

It fails when it should; each change was made, seen red and taken back:

| Change | Red |
| --- | --- |
| `connect` without the types | case 2 |
| the same, and `rows.ts` with `$n::jsonb` | cases 1 and 2 (`cursor.copy` a string, `stats` an array) |
| the writer encodes a `jsonb` value once more | case 1 |

## Files git merged silently

Read `generated/apply.ts`, `online.ts`, `migrate.ts`, `platform-api.ts` and `tenant-db.ts` against both parents: no finding.

- `movedAway`, `movingTenants` and their cases in `test/generated` stand; main changed only two comments in `apply.ts`.
- `online.ts` has the refusal during a move and main's `saveState`.
- `migrate.ts` is main's file.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` | ok; lockfile unchanged; 0 files applied to `erp_dev` |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` at the same time | 0, 0, 0; `json-types ok: 45 files of 2397 read`. `pnpm check` once more on the final documents: 0 |
| one `pnpm test`: `packages/db/test/copy`, `generated`, `snapshot.test.ts`, and the tests of what changed (below) | exit 0, `Test Files 91 passed (91)`, `Tests 1488 passed (1488)`, 196 s |

The tests of what changed: the users of `dated/scratch.ts` that are not `*.slow.test.ts`, both `json-encoding.test.ts`, `migrate`,
`registry`, `server/test/hosting`, `server-admin/test/lifecycle` and `export-delete`, `tools/db`, `json-types.test.ts`.

Frozen contracts: check `frozen` passes and asks for nothing, so `pnpm contract:record` was not run. Three lines "TS6D merge of
b069e2035" stand in this track's section of `docs/DECISIONS.md`.

## Findings

- A `jsonb` value that is stored as a JSON string is copied as that string. A move repairs nothing; both sides must be equal.
  No tenant row of that kind is known: the tenant pool has taken a text as JSON since it was first written (S010).

Deviations: none.

Skipped: none.

## Not verified

- `pnpm verify`, and any browser suite.
- The `*.slow.test.ts` files, five of which use the changed `dated/scratch.ts`, and `reporting.replica.test.ts` (`pnpm test:replica`).
- A hosted database: nothing ran against one.
- `autobuild/steps/*.md` and `autobuild/plan.json` belong to another agent: not read, not changed, not staged by me.
