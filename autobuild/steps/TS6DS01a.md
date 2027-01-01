# TS6DS01a · After the merge: policies of the new tables, the subpath, the decisions

Group 2. **First step after `main` (with TS6A and nine other tracks) and T11F were merged** (d675b8be1); every
later step depends on it. Kind `integrate`: small, no new feature. The names in the later briefs were already
checked against the merged code; do not repeat that.

## Outcome

What was built before the merge fits the merged code. Until this step 69 tests in `packages/db/test/copy` are
red, all because 11 tables have no entry in `MOVE_POLICIES`.

1. **The two tracks are here** (the gate's first check): `packages/db/migrations/tenant/3001_hosting.sql`,
   `packages/db/migrations/tenant/1135_purge_batch.sql`, `packages/db/src/registry.ts`,
   `packages/server-admin/src/lifecycle/alert-rules.ts`. If one is missing, report `STATUS: BLOCKED` and name it.
2. **The 11 entries**, by the rules in the header of `policies.ts`. Read the writers of each table before you
   settle on the columns (`grep -rn "tenant.<table>" packages/*/src`); the start list:

| Table | Entry |
| --- | --- |
| `hosting.tenants` | `skip`: written by the move itself |
| `meta.generated_migrations` | `skip`: the ledger of the tables made in this database; TS6DS01c's replay writes the target's own rows |
| `tenant.network_policy` | `whole`: one row per tenant |
| `tenant.import_schedules` | `whole`: one row per scheduled import (name what limits them) |
| `tenant.inbox_wa_templates` | `whole`: Meta's own limit of templates per account; a row is up to 64 kB, so `batchRows` |
| `tenant.record_type_placements` | `whole`: one row per very large record type |
| `tenant.record_type_columns` | `whole`: one row per field of those types |
| `tenant.record_type_move_dirty` | `whole` with `sequence: 'seq'`: ids changed since a ready copy was last compared; a running copy, whose list is long, is refused (TS6DS01c) |
| `tenant.ai_conversations` | `append`: `since` `updated_at` and `closed_at` (`closeConversation` sets only the second) |
| `tenant.ai_messages` | `append` with `parent` `tenant.ai_conversations` by `conversation_id`, when every write of a message also sets the conversation's `updated_at` |
| `tenant.inbox_widget_sessions` | `append`: `id` and the time columns; `open` for a change that sets none (`pending_files`, `profile`, `identity_id`) |

3. **Entries of group 1 against the new writers.** T09F, TINB2, TWEM and T13D write tables that existed before:
   check that `since`, `open`, `parent` and the `bounded` text still hold for `tenant.imports`,
   `import_chunks` (a schedule now makes imports), `inbox_channels`, `inbox_messages`, `inbox_threads`,
   `inbox_identities`, `integration_connections`, `connector_calls` and `file_objects`. The report has a line per
   table: the writer read, and "holds" or the change.
4. **The case "goes on from there"** in `bulk.test.ts` needs a source row in every skipped table.
   `hosting.tenants` and `meta.generated_migrations` have none: plant them in the test. Do the same for whatever
   else is missing there. The assertion stays as it is.
5. **The subpath.** `packages/db/src/copy/index.ts` and the export `./copy` in `packages/db/package.json`
   (`@erp/db/copy`), with its entry and reason in `packages/db/test/write-path/exports.test.ts`. A rule in
   `.dependency-cruiser.cjs`: no `apps/**` and no `packages/*/src/**` outside `packages/db` imports it, only
   `tools/**` and tests (design 4.4).
6. **Group 1 on the merged base.** `packages/db/test/copy/*` and the notice mail pass. `commitChange` as the
   client now calls `hosting.enter`: the scratch pair's own database ids must fit the ids its environment names.
7. **Decisions of group 1.** Every line `grep -h '^DECISIONS:' autobuild/reports/TS6DS*.md` finds goes to the
   end of `docs/DECISIONS.md` below the heading `## Final build, track TS6D` (it is there), and below them, one
   line each, what was settled when the plan was made: row text by column name and not `row_to_json`; `record`
   entries carry the type column; `append` entries carry `since`, `open` or `parent`; the engine takes
   connections and does not open them; the migrator reads statistics (`pg_read_all_stats`) for the throttle;
   alert codes `database_capacity` and `database_move_failed`; `databases.read` made here if TS6B is not merged;
   the mail's key is the move, window and person.

## Read

- `packages/db/src/copy/policies.ts`, `packages/db/test/copy/{kit.ts,policies.test.ts}`, `bulk.test.ts` lines
  110 to 185; `packages/db/test/tenant-rows.ts` (all 11 but the two outside schema `tenant` have a row there)
- `packages/db/migrations/tenant/{3001,3301,1320,0950,1215,3610,3611}_*.sql`
- `packages/db/test/write-path/exports.test.ts`; `.dependency-cruiser.cjs` lines 45 to 110 and 340 to 400

## Owns

- `packages/db/src/copy/{policies,index}.ts`, `packages/db/package.json` (`exports`), `packages/db/test/copy/**`,
  `packages/db/test/write-path/exports.test.ts`, `.dependency-cruiser.cjs`, `docs/DECISIONS.md` (lines at the end)

## Done when

- `pnpm db:setup && pnpm db:migrate` exits 0 twice
- `pnpm test packages/db/test/copy packages/db/test/write-path packages/server/test/hosting/move-notice.test.ts`
  passes, and no assertion there was removed or weakened
- the report has the table of point 3 and `Plan changes needed:` with what you found, or "none"
- `docs/DECISIONS.md` has the lines of group 1 in the section
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Repairing the merge itself (the orchestrator's), the move row (TS6DS01b), generated tables `tenant.rt_m_…`
  (TS6DS01c), opening connections (TS6DS06b).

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
