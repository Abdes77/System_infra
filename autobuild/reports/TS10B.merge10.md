# TS10B.merge10: merge of origin/main (07ecfa14fa) into the track (be071484de)

670 commits, mainly TS6B (databases that only the registry knows, their versions, making and removing one), TS7B (regions), the pages people make for themselves, printing and reports. TS10BS27 is part of the track's side; its review was still running. The decisions are in `docs/DECISIONS.md`, "TS10B, tenth merge of main".

## Conflicts

| File | Decision |
|---|---|
| `autobuild/FINDINGS.md`, `docs/DECISIONS.md` | Both sides, compared as sets of lines: what is missing of one side is only a wording the other side has since replaced. Two older CONTRACT records of `tenancy.md` became records of a change, because main merged from the same text and a hash is the parent of one merge only |
| `packages/db/src/generated/apply.ts` | Both: main's list of databases, its look at the database's own id and `database_not_reached`; the track's columns, indexes, look at the types and vacuum, in databases of the registry too |
| `packages/server/src/middleware/procedure-errors.ts` | Comment only: both |
| `packages/server/test/isolation/dispatch-role.test.ts` | Both sides' imports |
| `tools/contract-frozen.json` | The hashes of the merged files; CONTRACT record of `tenancy.md` (`merge of:`) in DECISIONS |
| `tools/db/typemoves.mjs`, `typemoves.test.ts` | Both: the track's `revert` and placements under main's rule that no typed URL and nothing a driver said is printed; the cases of both, and a typed URL as `--tenant` |

## Repaired besides

- **`pnpm db:typemoves revert` of a workspace in a database only the registry knows.** The records went back, and then the command failed: `mirrorAsMigrator` (`packages/db/src/generated/mirror.ts`) knew the environment's URLs alone, so staff kept seeing the old state. It takes the sealed URL now, and the command refuses before its first write when there is none that opens. Case "reaches a database that only the registry knows" of `packages/records/test/move/revert.test.ts`, red first without the change in `mirror.ts`. One sentence in `docs/RUNBOOK.md`.
- `packages/records/src/index.ts`: main exports `utcText` from `store/get.ts`, the track had moved it to `sql/field-sql.ts` (type error).

Looked through and left: main's versions and checks of a database compare the migration files, not the tables, so a generated table disturbs neither; the removal of a database reads every table of schema `tenant`, generated ones included, along `tenant_id`; the isolation probe examines them like any other table; no new statement of main reads or writes a shared record table; no new `catch` swallows `RecordTypeMovingError`; the track's two jobs and staff procedures write no column of `platform.databases`, so the guards 3012 to 3016 do not touch them; `generated/replay.ts` stays with the environment's databases, as main decided.

## Migrations

Every file of both sides is byte for byte the same as in its parent. Main adds platform 1290, 3010 to 3014, 3016, 3115 and tenant 3011, 4730; the track adds tenant 3302. No number collides. Three new databases, main's files first (318, then 1), the track's first (309, then 10), and all at once (319), end with the same `pg_dump --schema-only` and the same ledger.

## Commands

The tests ran on a PostgreSQL server of this merge's own, in a network and mount namespace of its own (so `localhost:5432` and the socket folder were that server for the tests and every process they start), on databases `erp_mrg10_*` (`logs` = `legacy`), with a configuration without the global setup that renames every target. The shared databases were not reached.

| Command | Exit | Result |
|---|---|---|
| `pnpm install --frozen-lockfile` | 0 | |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0 | 350 fixtures of 51 checks |
| `node tools/checks/frozen.mjs` | 0 | 54 frozen files match |
| `packages/records/test/move`, `packages/db/test/generated`, `packages/db/test/restore`, `tools/db/typemoves.test.ts` | 0 | 534 passed |
| `packages/db/test`: `generated/registry.slow`, `hosts`, `migrate`, `registry`, `regions`, `role-safety`, `queue*`, `isolation-probe`, `personal-pages-table`, `tenant-tables`, `platform/staff-roles`, `dated/parts-cli`, with the slow ones | 0 | 1,004 passed; two of them only after the missing database `dev` and the one `.env.test` names were made in the merge's own server |
| `tools/db/create`, `databases`, `regions-target`, `tools/checks/test/ci-workflow`, `tools/neon-mock`, with the slow ones | 0 | 408 passed |
| `packages/jobs/test` | 0 | 317 passed, 3 skipped |
| `packages/server/test/background`, `records-moving`, `health` | 0 | 328 passed |
| `packages/server/test/isolation` | 0 | 5,024 passed |
| `packages/records/test`, `packages/db/test/write-path` | 0 | 4,674 passed, 4 skipped |
| `packages/server/test/print`, and the slow files of `fleet`, `record-type-moves` and `background/record-type-moves-idle` | 0 | 486 passed, 1 skipped |
| `packages/server-admin/test/restore`, `fleet`, `databases`, `record-type-moves`, `lifecycle`, `export-delete` | 0 | 1,190 passed |

## Not run

- The full `pnpm verify`, the browser suites, `pnpm test:moved` and `pnpm test:split`.
- `packages/db/test/live/neon.live.test.ts` of main: it needs a real account.
- The independent review of the changed contract and of the generated phase is owed: `autobuild/reports/TS10Bmerge10.review.md`, which must name `docs/contracts/tenancy.md`.
