# TS10BS14a · the record store serves a moved type from its own table

**When: after TS10A is merged into this branch** (the merge is the orchestrator's, not a step). If
`autobuild/archive/TS10A` is missing, the step was started too early: change nothing and report `STATUS: BLOCKED`.
Migrations 3300 and 3301 never change. TS10S (the staff procedures) may still be missing: nothing here needs it.

## Outcome

Inside a tenant transaction a json type whose placement is `moved` or `reverting` is handed to every SQL builder of
the record store as a table type: its generated table, its live columns, the rest in `extra`. Every method answers
exactly as before the move, and the configuration never changes.

## Gate note (CHAIN_C.md, difference 8)

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `lint` and `check`, not the full
`pnpm verify` (longer than its 1,000 s limit here); it asks for proof that you ran it. Last, when all else under "Done
when" passes, run `pnpm verify` once to its end: in the background with `timeout` 7200000, then wait (3,349 s after
the merge of 24 December). Only when it exits 0, write a line of its own in the report, exactly:

    Verify: exit 0

A failing test is not `exit 0`: fix the cause when it is yours; run one you did not touch alone, and when it passes
alone, name it in the report and run `pnpm verify` again. Change nothing after the green run. `pg_ctlcluster 16 main
start` before any database command; leave no process of yours running. **A reviewer** who changed something runs this
step's tests and the three `--only` commands instead.

## Read

- `docs/design/part-33.md` lines 46 to 71 (2.1), 271 to 283 (`placedType`) and 772 to 794 (the clauses)
- `packages/db/src/type-placements.ts` (`currentTypePlacement`)
- `packages/records/src/store/get.ts` (`splitLayout`, `jsonRecordTable`, `tableOf`, `valuesSql`, `rowColumns`),
  `packages/records/src/sql/field-sql.ts`, `packages/records/src/store/row-values.ts`
- `packages/records/src/store/condition.ts` (`branchTable`, `compileBranch`), `computed.ts` (`writeComputed`:
  `copying`), `links.ts`, `history.ts`, `unique.ts`, `actions.ts` (`allows`), `audit-detail.ts`, `access.ts`,
  `rights.ts`, `labels.ts`; with the merge of 24 December (`autobuild/reports/TS10B.merge2.md`, "For the later steps")
  `owner.ts` (`setRecordOwner`), `numbering.ts` (`numberableSql`, the count in `fillNumbers`), `totals-sql.ts` (the SQL
  of `totals.ts`) and `rollup/{maintain,sync}.ts` (stored totals): every use of `tableOf` and `fieldSql` (`grep -rnE
  "(tableOf|fieldSql)\(" packages/records/src/store`)
- `docs/contracts/records.md` §1.1, §1.5, §1.9, §5; `docs/HOWTO.md`, "How to change a frozen contract"

## Owns

- `packages/records/src/store/placement.ts` (new);
  `packages/records/src/store/{get,row-values,condition,computed}.ts`, `packages/records/src/sql/field-sql.ts`;
  another file of `packages/records/src/store` only where a decision by `storage`, or text built outside its
  transaction, is found
- `packages/records/test/move/placed.test.ts` (new), `packages/records/test/move/support.ts` (new: a tenant on `moved`
  with the sample json type in a generated table of its own)
- `docs/contracts/records.md` §1.1, §1.10 (new), §5; `tools/contract-frozen.json` (written by `pnpm contract:record`)
  and the record line it prints, filled in, at the end of `docs/DECISIONS.md`
- `docs/DECISIONS.md`: lines `- TS10BSnn: ...` at the end of the section of track TS10B

## Do not change

- Frozen test files; `packages/records/src/rollup/**` (its hash reads the configured type, which does not change, so a
  move rebuilds no stored totals)
- `index-plan.ts`, `guard.ts`, `index-entries.ts`, `counts.ts`, `index-fill.ts` (TS10BS15); `testing.ts` (TS10BS18)

## Times in a cursor (orders 448, 450 and 460: repaired, merged on 25 December)

The keeper's repairs 5 are on this branch (`docs/DECISIONS.md`, "Keeper's repairs 5"). The cursor of a list sorted by a
time holds microseconds: `utcText(sql, 'US')` of `store/get.ts` writes it, `exactTime` checks it and `afterSql` compares
it (both in `store/cursor.ts`). `list` reads the ids of the page as an array and each record by its id, so it reads the
records once whatever the statistics say. A moved type goes through the same functions and the same statement: import
them, write no second form of any, and change none of them.

## Interfaces

**Existing code.** Typed tables work end to end for `rt_sample`; this step adds no second way to read them.
Platform-specific: no package search.

- `placedType(type: RecordTypeDef): RecordTypeDef`: outside a tenant transaction, for a `table` type and for a json
  type without a placement in `moved` or `reverting`, the very same object; else `{ ...type, storage: 'table', table,
  fields }` where each field with a `live` column row has `column`. A field with an `added` or `filling` row has none
  yet (TS10BS23 adds the second write). Idempotent; kept per placement object in a `WeakMap`, so a list does not build
  it per field.
- `isMoving(typeId): boolean`: `switching` or `reverting`.
- Called first thing in `tableOf`, `rowColumns`, `fieldSql` and the functions of `row-values.ts`. Then look at every
  `type.storage` left in `packages/records/src/store` and `src/sql`: it either works on the placed type or gets a
  comment why the configured one is right. `isLongText` and `hasLongText` must see the placed type: a moved long text
  is in its column, not in `data_long`. The branch of `writeComputed` for `copying` layouts stays for json tables
  only.
- **SQL text built before its transaction** would name the shared table's columns. Two places do it today:
  `compileBranch` takes the SQL of the rule's own link field when it compiles (move it into the function it returns),
  and `fillNumbers` builds `numberableSql` once for two reads (build it in each). Look for more; the refusal passes of
  `list` and `totals`, whose text never runs, may stay, and so the key of the totals memory.
- `test/store/write-statements.json` stays byte for byte: a type that has not moved sends the statements of today.
- `condition.ts`: a branch of a read rule whose target has moved names the target's own table; the check of the table
  name sees the configured type outside a transaction and the placed one inside.
- `records.md`: §1.1 ends with "unless the tenant's placement moved the type (§1.10)"; §5: "`type` is the type as
  §1.10 places it in the running transaction"; a new §1.10 with the text of the design's lines 776 to 785 (there
  called §1.8, a number taken since).

**The database of these tests.** A test that plans, makes or moves a generated table runs on the local target `moved`,
never on `test`: the frozen catalog tests read every table there, and a row with `ddl_pending` left in `erp_test`
would make the next `pnpm db:migrate --target test` create its table. Use the helpers of
`packages/db/test/generated/support.ts` (`ensureMoved`, `movedEnv`, `movedTenant`, `asMovedTenant`, `seedPlanned`,
`dropGeneratedTables`, `deleteMovedRows`, `deleteMovedTenants`); pass your own `tenantIds` to
`applyGeneratedMigrations`; purge what you made in `afterAll`. These helpers open raw connections. `getTenantDb`,
`commitChange`, `createRecordStore` and the queue read only the process environment, so a test that uses them imports
a support file that sets `process.env` from `localDbEnv('moved')` at import (`packages/records/test/move/support.ts`,
made by TS10BS14a); such a file never also uses `test`.

A new case that builds an index concurrently beside other test files uses its own scratch database, as
`packages/db/test/generated/again.test.ts` does since the review of TS10BS12: on the shared `moved` such a build and
an open transaction of another file wait for each other.

`support.ts` sets the process environment as said above, and makes the table through `seedPlanned` and
`applyGeneratedMigrations`, copies with `copyAfter` of `packages/records/src/move/sql.ts` and sets the states as the
migrator. Titles starting as written: "outside a transaction and without a placement the type is the same object";
"every method answers the same before and after the move" (list with a filter and a sort on every field type and with
`action: 'export'`, get, getMany, labels, totals, search, history, `allows`, the audit details, create, update,
remove, on the same records); "writes go to the generated table and the shared table stays as it was"; "a reference
rule finds a moved target"; "a read rule of a moved type follows its own link field" (`reference` and
`multiReference`); "a delete rule and a number fill write the moved table"; "a number fill whose pattern needs a legal
entity numbers a moved type and counts the rest"; "a formula recalculation writes the moved table"; "a new owner and
the stored totals read and write the moved table" (`setRecordOwner`; stored totals made before the move are kept up by
a save after it, and `checkMembers` finds them right); "a hidden field stays hidden after the move"; "a field without
a column is read from and written to extra"; "a type moving back is still read from its own table"; "two tenants with
one type id each read their own table"; "pages sorted by createdAt and by updatedAt are exact on a moved type"
(ascending and descending, more records of one instant than a page holds and records that differ by microseconds only:
every record once, in the order of the database, as before the move); "a store on the reporting handle reads the table
its own transaction names" (`reportingStandInEnv`: main reads CSV exports so, and such a read may run twice, so no SQL
text is built outside its callback).

## Done when

- `pnpm test packages/records/test/move`, `pnpm test:contract packages/records packages/permissions/test/contract`,
  `pnpm test:contract:indexed packages/records packages/permissions/test/contract` and `pnpm test:legacy` pass, with
  every title above
- the report lists every place that asks for `storage` and what it sees
- the record line of `docs/contracts/records.md` names `autobuild/reports/TS10BS14a.review.md`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0, and the report has the line `Verify:
  exit 0`

## Out of scope

- Lists through the table's own indexes and counts (TS10BS15); the refusal (TS10BS16); the whole suites on a moved
  type (TS10BS18).
- Screens (part 59, tracks TUI20 and TUI24): no change under `apps/` or `e2e/`, no new browser test; no limit raised, no
  test or check made weaker or skipped.

## For the reviewer

Follow every read and write path of `packages/records/src`, and every SQL text outside it that takes `tableOf` or
`fieldSql` (`packages/server/src`, `tools/records`), from the type to the table. Look for text built outside the
transaction that runs it. Permission conditions first: a condition over a column that is not live yet, a branch to a
moved target. **Frozen files.** The review report must name each changed frozen file by its full path:
`docs/contracts/records.md`.
