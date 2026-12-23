# TS7CS05c · Generated migrations on a pair: the standby first

**Needs TS6A, TS6B and TS7A merged here, and main with TS10A** (`node autobuild/steps/ts7c-checks.mjs ready all`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing). Built after TS7CS05a and before TS7CS05b. The names of TS10A below were read in main b97228fce; the merged code wins.

## Outcome

The tables that `pnpm db:migrate` makes from rows (design part-33 2.2: `tenant.rt_m_<40 hex>`, one for each moved record type) exist on a standby before its primary has them, so a pair with such a type goes on streaming and can be set up, rebuilt and switched (Q31.32). Nothing writes a type move yet (TS10B will), so today this protects a pair before the first one.
**What main does today** (autobuild/FINDINGS.md, "bundle of TS7A and TS10A"): with a standby the phase is left out on both sides and `--generated` is refused. TS7CS05a kept that for `--all`. The four open points named there are settled here; mark the line "repaired in TS7CS05c".

## Read

- autobuild/steps/TS7C-common.md; docs/design/part-33.md 2.2, 2.6; packages/db/src/generated/apply.ts (header, `applyCreate`, `applyColumns`, `applyIndexes`, `applyOne`, `parityOne`, `applyGeneratedMigrations`), replay.ts (whole)
- packages/db/src/migrate.ts (`migrateGenerated`, `generatedFromArgs`, `migrateExitCode`), tools/db/migrate.mjs, packages/db/src/migrate-targets.ts; tools/standby/tables.mjs (`STANDBY_SKIP`), sync.mjs (`syncTables`, `ensurePublication`, `standbySync`), setup.mjs (`initPair`, `fenceAndEmpty`), migrate.mjs
- packages/db/test/generated/support.ts, packages/db/test/migrate/standby-order.slow.test.ts lines 1 to 100 (TS7CS05a)

## Owns

- packages/db/src/generated/{apply,replay}.ts, packages/db/src/migrate.ts (the call of the phase, `standbySteps`), tools/db/migrate.mjs, tools/standby/generated.mjs (new), tools/standby/{tables,sync,setup,migrate}.mjs
- packages/db/test/migrate/standby-generated.slow.test.ts (new); added cases in tools/db/migrate.test.ts, tools/standby/test/tables.test.ts, tools/standby/test/migrate.test.ts (its two cases of the interim, "refuses the generated-migrations phase" and `generated: 'skip'`, change to the new behaviour, named in the report), packages/db/test/generated/*.test.ts; packages/db/test/write-path/exports.test.ts (own line); docs/DECISIONS.md (new lines at the end), autobuild/FINDINGS.md (that line)

## Interfaces

- **The order, item by item.** `applyGeneratedMigrations` gets an optional hook, called for each `create`, `columns`, `index` and `parity` entry of a database that has a standby, after the entry is rendered from the primary's own rows and before its first statement runs on the primary: `{ databaseId, name, tenantId, typeId, kind, sql, checksum }`. The hook runs it on the standby, records it there and commits; only then does the primary run it.
  The list of what to do comes from the primary, never from the standby's copied rows, which may be behind. Without a hook the phase is what it is today, statement for statement.
- **Each side keeps its own ledger.** `meta.generated_migrations` joins `STANDBY_SKIP`, for the reason of `meta.schema_migrations`: each side writes its row in the transaction that ran the SQL, with the same name, SQL and checksum, so `nextN` and `recorded` are right on the opened standby. A pair that already publishes the table: a run takes it out of the publication and refreshes the subscription **before** the standby writes a row there, or the copy stops on a double key.
  States (`tenant.record_type_placements`, `tenant.record_type_columns`, `platform.record_type_moves`) are written on the primary only and arrive by the copy.
- **Run and checked as in `replay.ts`:** `verifyLedgerRow` and `runEntry` are used, exported inside the package; no second runner. The session on the standby holds the lock `erp:migrate:meta` there and works as `erp_migrator`, so owner, grants, row security and the policy are those the primary gets.
- **A run that stopped between the two sides.** The standby has an entry of that name with the same checksum: nothing to do. With other SQL (the plan changed meanwhile), or an entry the primary's ledger lacks: it is undone on the standby first (index, added columns, or the table), in one transaction with its ledger row, and only while the pair's standby is `standby`, the table is not in the subscription or the column holds no value; anything else is the item's failure.
- **Failures.** An entry that fails on the standby fails that item only: code `standby_failed`, the row stays pending, the primary ran nothing, `index_attempts` does not count, other tenants go on. A standby that is lost or locked: the items of its database wait with one line, the other databases go on; it is never taken for a lost connection of the primary. `migrateExitCode` stays: `--generated` ends with 1, a release is not held back by an item.
- **After the phase** `standbySync` publishes the new table and refreshes the subscription, so rows written meanwhile come with its copy. `syncTables`, also the watcher's, never adds a table to the publication that the standby lacks: it makes the missing generated ones first (next point), else leaves the table out and names it.
- **A standby that lacks generated tables** (a new one, `standby:init`, `--rebuild` of an old side, or a primary the phase visited alone): `tools/standby/generated.mjs` runs `replayGeneratedMigrations` from the primary to the standby for each tenant of the primary's ledger. `initPair` calls it before `fenceAndEmpty`, which refuses missing tables; an old side that has entries its new primary lacks undoes them as above.
- **Which databases.** The phase visits every target of `migrationTargets`, registry databases too (today it knows only `loadDbEnv`, and skips the rest with a line). A `switched` or `retired` side, a standby not set up yet and a database without a standby: the primary alone.
- **The commands.** `pnpm db:migrate --all` runs files, then the phase, then the sync, all with the standby first. `pnpm db:migrate --generated`, alone or with `--all`, runs the phase over every target in this order: tools/db/migrate.mjs passes the steps in, so the hourly workflow keeps its exact command (TS7CS05b gives it the secrets). `--no-generated` stays. The refusals of TS7CS05a stay for a plain `pnpm db:migrate` and for starting `migrate.ts` directly, `--generated` included.
  `pnpm standby:migrate` without options runs the phase in the same order for the environment's pairs.
- Lines name ids, ledger names and codes only.

## Tests

`standby-generated.slow.test.ts` (two private clusters: `main` with the platform in it by the environment, `b` by the registry, a tenant each, placements written as packages/db/test/generated/support.ts does): a pending plan in each: the `create` of each table on B before A, read from the servers' logs as in TS7CS05a; then `columns`, an `index` and `parity` after an extra tenant migration, the same; rows written on A before and after the sync arrive on B (`tableDigests`); owner, forced row security, policy and grants of the table are the same on both sides; both ledgers equal, no row by the copy, the pair streams;
stopped after the standby's commit, then run again; stopped, the plan changed, then run again; the standby of `b` stopped: its items wait, `main`'s are done, exit 1 with `--generated` and nothing made on A for `b`; a primary visited alone, then the sync and `standby:init --rebuild`: streams; a new standby for a primary with two such tables; after a switch the next item runs on the new primary with the right number.
Ordinary tests: which command passes the steps; the hook's order and the failure codes with an injected hook; the skip list; without a hook the statements of today.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests packages/db/test/migrate/standby-generated.slow.test.ts:9 packages/db/test/generated packages/db/test/migrate/standby-order.slow.test.ts packages/db/test/migrate/standby-lost.slow.test.ts packages/db/test/migrate/standby-refusal.test.ts tools/db/migrate.test.ts tools/standby/test/tables.test.ts tools/standby/test/migrate.test.ts tools/standby/test/migrate.slow.test.ts tools/standby/test/migrate-seeds.slow.test.ts tools/standby/test/setup.slow.test.ts tools/standby/test/sync.slow.test.ts` prints ok
- `pnpm db:migrate --generated && pnpm db:migrate --all && pnpm db:migrate --generated` exits 0
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`, and one line for each of the four open points of the finding
- docs/DECISIONS.md has lines `- TS7CS05c: ...` for: the order item by item with the primary's list, a ledger on each side, what is undone on a standby, a lost standby makes items wait and holds back no release, the phase over registry databases

## Out of scope

The workflow and its check (TS7CS05b). Writing a type move, copying a type's records into its table and the switch of reads (TS10B). Rule 14: no search.

## For the reviewer

Can a primary have a generated table, column or published row its standby cannot take? Can the undoing on a standby drop anything that came by the copy, or run on a side that is a primary? Can one tenant's failing item, or a standby that is gone, stop another tenant or a release?
