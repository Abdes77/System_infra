# TS6ES06b · A copy's database filled with one tenant's past, and checked

Group 2: tracks TS6A, TS6B, TS6D and T11F are in this branch.

**Words.** A *restored copy* is one tenant's data as it was at a moment, in a database of its own beside the live one
(this track). A *restore* is track TRST1's: the live tenant itself goes back in place (`tenantRestore.*`, `pnpm
tenant:restore`, `platform.tenant_restore_runs`). Never use one word for the other, in names, texts or comments.

## Outcome

`loadPast` in `packages/db/src/restored-copy.ts` copies one tenant's rows of the past into the closed database of its copy and
proves that they are the same (Q30.82; design 2.25 step 3).

```ts
export function loadPast(o: { source: CopySide; target: CopySide; tenantId: string; at: Date; sourceDatabaseId: string;
  fromUrl?: boolean; progress; save(progress): Promise<void>; signal?; onTable? }): Promise<{ tables: number; rows: number }>;
export function onlineStepsSince(platform: SqlRunner, at: Date): Promise<string[]>;
export function copyTenantDb(databaseId: string, tenantId: string, env?): TenantDb;      // read only, as the migrator
```

- **Closed first**: it refuses a target whose `hosting.tenants` row of the tenant is not `restored` (`not_closed`), so "closed, then
  filled" does not depend on the order of calls.
- **Filled** by track TS6D's engine (`copyTenant` or `copyTable`, `verifyAndRepair` with its rounds; policies
  `MOVE_POLICIES`), bulk only: the past does not change. No throttle on a snapshot. Progress is saved per batch, so a killed
  run goes on; a batch written twice changes nothing. The dated parts for the tenant's oldest audit and outbox rows are
  made first, as track TS6D's runner does.
- **An older source.** Migrations are additive, so the past may lack tables and columns that the copy's database has. The
  catalog of the source decides: a table it lacks stays empty, a column it lacks keeps its default, and the check
  compares the columns both sides have. If the engine cannot be told that, it gets one optional parameter (the tables
  and columns to use) in bulk.ts and verify.ts; without it nothing about a move changes. A column the source has and the
  target lacks is a refusal (`newer_schema`).
- **Refused** before anything is copied:

| Code | When |
| --- | --- |
| `wrong_source` | the source's `hosting.settings` `database_id` is not `sourceDatabaseId`. A past from before migration 3001 has no schema `hosting`: allowed, for this check and the next |
| `not_hosted_then` | the source's `hosting.tenants` row of the tenant is `moved`, `incoming` or `restored` |
| `tenant_absent_at` | no row of the tenant in any copied table |
| `source_newer` | `fromUrl` (an operator's restored instance): the tenant has an audit or outbox row later than `at`. It is the live database, or was restored to another moment |
| `records_copying` | the tenant's record layout was being changed at the moment |
| `online_step_since:<id>` | `onlineStepsSince` names a step |

- **`onlineStepsSince`** reads `meta.online_steps` of the **live platform** database, the only place where steps are recorded
  (packages/db/src/online.ts; the table in a tenant database of its own is empty): every step `done` with `updated_at > at`,
  and every `running` one that still has a file (`loadSteps`). Its conversion would be missing in the copy. Not named: the
  two steps that only choose a table layout, `0250_records_split` and `1150_logs_switch`, in a constant with the reason.
  Step code walks the live databases only, so the same call with the same `at` also finds a step that ran after the copy
  was made: TS6ES07 and TS6ES08 use it.
- The copy keeps the record layout it had. When the tenant had no `storage_state` row of its own, the source's default is
  written as one. `copyTenantDb` gives `tx.storage` as the copy's own rows say, like `snapshotTenantDb` does; share that code.

## Read

- docs/design/part-30.md 2.18, 2.19, 2.21 step 3, 2.25; docs/design/part-38.md 2.11
- packages/db/src/copy/{policies,session,bulk,verify,preflight,open,move}.ts (the exports and headers);
  packages/db/src/restored-copy.ts; packages/db/src/online.ts; packages/db/src/snapshot.ts (`snapshotStorage`)
- packages/db/test/copy/kit.ts, packages/db/test/restored-copy/kit.ts, packages/db/test/tenant-rows.ts

## Owns

- packages/db/src/restored-copy.ts; packages/db/src/copy/{bulk,verify}.ts (one optional parameter);
  packages/db/test/restored-copy/{load.slow.test.ts,kit.ts}

## Do not change

- Existing cases of packages/db/test/copy/**, frozen files, applied migrations

## Done when

- `node autobuild/steps/ts6e-checks.mjs tests packages/db/test/restored-copy/load.slow.test.ts:15
  packages/db/test/copy/bulk.test.ts packages/db/test/copy/verify.test.ts packages/db/test/copy/runner.test.ts` prints ok:
  - a tenant with rows in every copied table and a neighbour in the source: every copied table equal, **no row of the
    neighbour in any table with a `tenant_id`**, `skip` tables empty; killed after every batch and gone on
  - a source without the newest table and with two columns dropped (a scratch database altered by the test); one without
    schema `hosting`; the tenant `legacy` in the past and `split` live
  - each refusal, nothing written; `onlineStepsSince` for a tenant in a **second** tenant database, whose own
    `meta.online_steps` is empty: a step done after `at` is named, one before it, a layout step and a recorded step
    without a file are not
- `node autobuild/steps/ts6e-checks.mjs leftovers` prints ok
- a case with 20,000 records prints its seconds and rows per second; the report quotes them
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- States, the row in `platform.restored_copies` (TS6ES07). Copying only some tables: the copy holds all rows of the
  tenant, sealed credentials and open outbox rows included, which is why it is closed first.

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

Can the optional parameter weaken the check of a move? Can a copy be called complete when a table, column or row of the
past was left out without a word?
