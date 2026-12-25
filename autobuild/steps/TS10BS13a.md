# TS10BS13a · a text column is indexed by the md5 of its value, and by the whole value up to 500 characters

**When: after TS10A is merged into this branch** (the merge is the orchestrator's, not a step). If
`autobuild/archive/TS10A` is missing, the step was started too early: change nothing and report `STATUS: BLOCKED`.
Migrations 3300 and 3301 never change. TS10S (the staff procedures) may still be missing: nothing here needs it.

## Outcome

On a generated table PostgreSQL finds a text by its index under forced row security, also one that many records share;
no text, however long, makes a save fail; and a test shows by query plan what the index of each kind is good for
there.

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

- `autobuild/specs/TS10B/measure/index-forms.txt` (measured on 24 December 2026) and the head of `index-forms.sql`
- `docs/DECISIONS.md`: the lines `- TS10BS13` and `- TS10B plan, 24 December 2026: ...`
- `packages/db/src/generated/render.ts` (`TEXT_INDEX_LENGTH`, `fieldIndexes`, `textStart`, `createIndex`, the comment
  of `checkRenderedSql`), `apply.ts` (`TEXT_START`, `NEXT_PART`, `expectedIndexDef`), `replay.ts` (`verifyLedgerRow`)
- `packages/db/test/generated/{text-index,render,render-check,replay}.test.ts` (the cases of TS10BS13) and
  `support.ts`; `packages/records/src/move/columns.ts` with `packages/records/test/move/columns.test.ts`

## Owns

- `packages/db/src/generated/render.ts`, `apply.ts` (`expectedIndexDef` with its patterns, the name of the variant in
  `indexVariants` and `buildIndex`'s caller), `replay.ts` (only if a text form is named there);
  `packages/db/src/index.ts` (one export)
- `packages/db/test/generated/*.test.ts`: the expected text of text column indexes, `variant: 'sort'`
  (`render.test.ts`, `render-check.test.ts`, `text-index.test.ts`), the cases of TS10BS13, new cases;
  `index-use.test.ts` (new); `support.ts` (the client URL, below)
- `packages/records/src/move/columns.ts` (`text`, comments) and its test
- `docs/DECISIONS.md`: lines `- TS10BS13a: ...` at the end of the section of track TS10B

## Do not change

- Every migration; how and when an index is built, its name, the two variants and the order of a `create`; the indexes
  of every other kind; parity; the shared index; `docs/design/**`; the names of `BASE_TYPES`, `INTEGER_DEFAULT` and
  `FIXED_DEFAULTS` in `render.ts` (`tools/checks/record-tables.mjs` reads them)

## Interfaces

**Why.** PostgreSQL checks the policy of a table first, so a comparison is an index condition only when its functions
are marked leakproof. `left` is not; `md5(text)` and `texteq` are. Measured with 300,000 records: `left(f, 200)` 56
ms, every row read; `md5(f)` 0.01 ms, 4 pages. **Never** mark a function leakproof, use a `security definer` path,
change a policy or a role, or raise a limit.

- **`_i<n>`** of a text: `(tenant_id, type_id, md5("f_<hex>"), id) where "deleted_at" is null`: 32 characters for any
  value. It serves `eq` and `in` of long values; TS10BS15 always checks the whole value on the row.
- **`_i<n>u`** (`text: true`), until now the whole value in the order `und-x-icu`, becomes `(tenant_id, type_id,
  "f_<hex>" collate "C", id) where "deleted_at" is null and 500 >= length("f_<hex>")`, the number a constant of the
  renderer (`WHOLE_TEXT_LENGTH`, exported from `@erp/db` for TS10BS15). It serves `eq` and `in` of values up to 500
  characters (2,000 bytes) **from the index alone**: a value that 20,001 records share costs 191 pages (the shared
  index: 235), through `md5` 20,278. Not `und-x-icu`: a computed text may have 10,000 characters, also in a field that
  became computed after its table was made, and every save would fail ("index row requires 10064 bytes"); and a new
  ICU version can reorder letters, so that the index misses records. Sorting by a text stays the scan it is today. The
  variant is called `whole`, no longer `sort`.
- `columnsOf` answers `text: true` for every text class and for `choice`, computed ones too, but not for `longText`,
  which is never indexed.
- **The grammar** accepts, in a `create` or alone, `md5("f_<32 hex>")` as the third of four parts under a name
  `_i<n>`, and under a name `_i<n>u` exactly the form above, the same column twice. It accepts **no more**:
  `left(...)`, the collation `und-x-icu`, any other form under `_i<n>u`, a `where` with `length` elsewhere.
  `RenderedStatement.columns` still names `f_<hex>` once. `expectedIndexDef` gives the catalog's text: `md5(f_<hex>)`,
  and `WHERE ((deleted_at IS NULL) AND (500 >= length(f_<hex>)))`. `NEXT_PART`, `TEXT_INDEX_LENGTH` and the case that
  holds it equal to `TEXT_ENTRY_LENGTH` go.
- **Numbers stay as they are**: the plain `numeric` column. No function of PostgreSQL that takes a `numeric` is
  leakproof, a cast neither, so no index on a number can be a condition. The shared index has the same limit: both
  read all entries of the field from the index alone (some 45 ms each at 300,000), so a number is **as fast as before,
  not faster**. A stored `float8` column was rejected (DECISIONS). Money is a `bigint`: a condition when the currency
  is compared `collate "C"`.
- **Tables made with an older form.** None can be on a hosted database: nothing in the product makes a placement
  before TS10BS26 (no `insert` into `tenant.record_type_placements` in `packages/*/src`, `apps`; write it into
  DECISIONS). A local leftover fails closed (title below).
- `apply.test.ts` ("drops an index that ends invalid ...") and `mirror.test.ts` ("index_failed stays ...") make a
  build fail with a long text, which now fits. They plant a number of 8,000 random digits in a `numeric` column (4,000
  bytes; an index row takes 2,704) and repair it with a short number. A number has one index: `_i1`, ledger number 2, no
  column index recorded before it, so the ledger ends as `create` alone. Every other assertion stays.

**The database of these tests.** A test that makes a generated table runs on the local target `moved`, never on `test`:
the frozen catalog tests read every table there. Use the helpers of
`packages/db/test/generated/support.ts` (`ensureMoved`, `movedEnv`, `movedTenant`, `asMovedTenant`, `seedPlanned`,
`dropGeneratedTables`, `deleteMovedRows`, `deleteMovedTenants`); pass your own `tenantIds` to
`applyGeneratedMigrations`; purge what you made in `afterAll`. These helpers open raw connections; nothing here needs
`getTenantDb`.

A new case that builds an index concurrently uses its own scratch database, as `again.test.ts` does (TS10BS12).

`index-use.test.ts` works on one scratch database (`scratchTenantDatabase`, as `text-index.test.ts`): one table made
by the phase with an indexed field of every kind, 20,000 records and some of a second tenant, their entries of
**every** indexed field in `tenant.record_index_v2` (the shared index of a `split` tenant), then `vacuum (analyze)` of
both as the migrator. Each record has some 400 characters in `extra`, as in the measurement: over narrow rows
PostgreSQL may rightly read the table instead of an index on a number. That is a fault of the test data; switch no
scan off. **It asks as `erp_client`**: `withConn('client', target, fn, env)` with `app.tenant_id` set (`asMovedTenant`
connects as the migrator, the owner). The scratch environment names only the migrator's URL: `scratchTenantDatabase`
in `support.ts` adds `CLIENT_TENANT_DATABASE_URL_<ID>` in the same way, from `CLIENT_TENANT_DATABASE_URL`. The file
first proves that `current_user` is `erp_client`, neither owns the table nor bypasses row security, and that the table
forces it. It reads `Index Cond`, `Filter` and `Index Name` from `explain (format json)`, with no kind of scan
switched off.

Titles starting as written:

- `render.test.ts`, `text-index.test.ts`: "a text column is indexed by the md5 of its value, and by the whole value up
  to 500 characters"
- `index-use.test.ts`: "under forced row security the value is an index condition for every kind but a number": `eq`
  and `in` of a text through each of its two indexes and of a choice, ranges of a date and a date-time, `eq` of a
  uuid, `eq` and a range of money (currency `collate "C"`). The `in` as the store writes it (`= any(array(select
  md5(v) from jsonb_array_elements_text($n::jsonb) e(v)))`)
- `index-use.test.ts`: "a text that many records share is read from the index alone" (an index-only scan); "a text of
  500 and one of 501 characters are each found through their index"
- `index-use.test.ts`: "a number is read from its index in order and compared as a filter, as in the shared index":
  the plan names `_i<n>`, an index-only scan, for `eq`, a range and a sort; the comparison is a `Filter`, and so it is
  over `tenant.record_index_v2` (the plan names an index of its partition)
- `index-use.test.ts`: "rows of another tenant are never found through an index": the second tenant holds the same
  values; a lookup, a range and a sort of each kind answer the own ids only, and none without a tenant set
- `text-index.test.ts`: "a url of 2,000 random characters is saved with the index there"; "no text makes a save fail,
  however long" (10,000 random characters, 500 of four bytes; built over them too); "the rendered index is recognised
  in the catalog and built once"; "a replay on another database accepts it"; "an index with `left` is refused by the
  phase and by a replay" (`index_mismatch`, `sql_refused`; nothing dropped)
- `render.test.ts`: "the check refuses any other function, column count or number" (the cases of TS10BS13 turned round
  to both forms: `left("f_<hex>", 200)`, `md5("f_<hex>", 200)`, `md5(md5(...))`, `sha256(...)`, a schema, quotes,
  capitals, `tenant_id`, `extra`, a currency column; 499, 501, another column in `length`, `<`, `or`); "an index of a
  hostile plan is still refused"
- `columns.test.ts`: "every flagged text gets both indexes, a long text none"

## Done when

- `pnpm test packages/db/test/generated packages/records/test/move/columns.test.ts
  packages/server/test/isolation/record-type-moves.test.ts` passes with every title above
- the property-based cases of `render.test.ts` are as strict as before, and the report lists every changed expectation
  of an old test with its reason
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0, and the report has the line `Verify:
  exit 0`

## Out of scope

- The queries that use the index (TS10BS15); a faster number filter, for this table or the shared index.
- Screens (part 59, tracks TUI20 and TUI24): no change under `apps/` or `e2e/`, no new browser test; no limit raised, no
  test or check made weaker or skipped.

## For the reviewer

This changes what may become DDL. Read the grammar as an attacker: does any plan or stored ledger row pass that did
not before, other than these two forms, or an old one? Prove the index condition yourself, with your own table and a
role that does not own it. See `index-use.test.ts` fail with `left(...)` put back. Compare changed expectations one by
one.
