# TBLK2S02 · Filter, sort, cursor

## Outcome

One place decides what a person may filter and sort by and where a page ends. A hidden column, an unknown one and one not marked are refused with the same answer, before any query runs.

## Read

- autobuild/SPEC.md Q60.21 and "Corrections", 2, 8, 9; docs/design/part-60.md section 4.2 and the first four rows of the table of section 5
- packages/records/src/store/cursor.ts, its only user packages/records/src/store/list.ts (lines 120 to 300), src/store/filter-check.ts, src/expr/{check,schema,evaluate}.ts, src/sql/compile.ts, src/index.ts, package.json `exports`; docs/contracts/records.md 4.6, 4.7, 6.2 to 6.4
- packages/server/src/store-errors.ts, packages/server/src/procedures/records.ts (how `VALIDATION` is raised)

## Owns

- packages/server/src/module-views/{query,pseudo-type}.ts and index.ts (new); packages/server/test/module-views/query.test.ts (new)
- packages/records/src/store/cursor.ts (optional arguments and one optional member), a new subpath `./query` of packages/records (its file, its line in package.json `exports`) that exports `queryFingerprint`, `encodeCursor`, `decodeCursor`, `afterSql`, `exactTime`, `invalidCursor`, `compileExpr`; packages/records/test/store/cursor.test.ts (new)

## Do not change

- what `list` answers, its cursors and its statements, byte for byte; docs/contracts/**; packages/*/test/contract/**; TBLK1* files, tblk1.sh, tblk2.sh

## Interfaces

`readQuery(spec, input, { hidden, scope, hiddenDefault: 'id' | 'refuse' }): ViewQuery` with `{ filter: Expr | null, sort: { column, dir }[], limit, q, after: CursorPosition | null, type }`; `makeCursor(query, keys, id)`.

- **Columns this person may name**: marked in the spec (`filter`, `sort`) and not in `hidden`. Everything else is `VALIDATION` with one issue: path `filter` or `sort`, code `unknown_column`, no name of the column in it, for all three cases the same bytes. `Expr` also knows system names (`id`, `createdAt`, `ownerId`, …): refused alike unless the view has such a filterable column. All operands are looked at, both sides, every depth.
- The refusal comes first: a filter that is too deep and names a hidden column answers as one with an unknown column does.
- `filter_too_complex`: over 20 conditions or depth 3; `invalid_sort`: over two, or one column twice. A `var` in a filter takes only the scope's values of the record list today.
- Every other refusal of `parseExpr` or the check keeps its code, but none may tell of a hidden column (a wrong operator on a hidden column is `unknown_column`).
- **Cursor**: fingerprint over the view's full name, params, filter, sort (`queryFingerprint` with the view name as its type and the params beside it: add an optional member as `action` was added, so today's fingerprints stay). Another query's, a cut, or a changed cursor is `invalid_cursor`. The cursor is not sealed: whoever has it can read it. It holds nothing but what this person was given.
- **A hidden default sort is never applied.** `defaultSort` counts only when the caller names no sort and its column is not in `hidden`. Is it hidden, then with `'id'` `sort` is empty: the order is the id alone and the cursor holds the id alone. With `'refuse'` the question is refused as one that names that column in `sort` (for a view whose twin refuses then, S05). Neither the order nor the cursor of any answer comes from a hidden column.
- `decodeCursor(cursor, q, keys, { id? })`: default the UUID check of today; a view may give another check (at most 200 characters of printable text). `afterSql(atoms, values, id, params, { idSql, idCast, idDir }?)`: default `r.id`, `uuid`, ascending.
- **A position PostgreSQL can seek.** `(x is null or x < p or (x = p and …))` is a filter: every row before the page is read again, so the 1,000th page costs a thousand. Therefore an `Atom` may say `notNull: true`: no branch for null. Are all atoms `notNull` and all directions equal, that of the id too, the condition is one row comparison, `(a, b, id) < ($1::…, $2::…, $3::…)` (`>` ascending), which is an `Index Cond` on an index over the same columns (tried on PostgreSQL 16.16). In every other case the text is built as today. No call of today sets the member.
- `pseudo-type.ts`: the spec's columns as a `RecordTypeDef` whose field ids are the column names, so `evaluator` and `compileExpr` read them; choice columns bring their options.

## Done when

- query.test.ts: each refusal above; the three cases of `unknown_column` compared as whole answers; each nested form (`and`, `or`, `not`, `in`, `hasAny`, right-hand `field`); system names
- 500 random filters on random rows (seeded, the seed printed): the rows `evaluate` keeps are those the compiled SQL keeps on PostgreSQL (`select … from (values …)`), nulls and empty text among them
- 200 random pages: forward to the end gives each row once, in both directions, with nulls, equal sort values and an id that is no UUID; the row comparison and the long form keep the same rows where both are allowed
- a hidden default sort, both ways: `'id'` gives the order of the ids and a cursor whose decoded text holds the id alone; `'refuse'` gives the same bytes as a sort that names an unknown column
- cursor.test.ts: the cursors and `afterSql` texts of today's calls are the same bytes as before (fixed expected values)
- `pnpm test packages/records/test/store packages/records/test/contract packages/records/test/expr` and `pnpm check:imports` pass

## Commands

While you build, run only this step's tests, one part at a time or two side by side with `VITEST_MAX_WORKERS=1` each (four CPUs; a test near its 5 s fails under more):

- `pnpm test packages/server/test/module-views/query.test.ts`
- `pnpm test packages/records/test/store packages/records/test/contract`
- `pnpm test packages/records/test/expr packages/records/test/list-one-read.test.ts packages/records/test/index-plan.test.ts`

Never together: two commands of the browser stack, two that write `apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`). `pg_ctlcluster 16 main start` first if PostgreSQL is down. A command that may take over nine minutes: `bash autobuild/steps/tblk2.sh run <name> '<command>'`, started once; end your turn rather than ask again and again.

Last, when every code file is final, run every command named under "Done when" once more, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn. **You do not run `pnpm verify`.** This step's code is in the one whole run of TBLK2S03 (order 1214): it comes after the review of TBLK2S03, on GitHub or in a worktree here. A red one costs hours, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen or repeat less of a test or a check.
A line the gate looks for in the report starts at the first column, without markup.
## For the reviewer

You did not see the work. Find a filter or a sort whose answer, time or error differs between a hidden and an unknown column. Is a record list's cursor of yesterday still read?
**You never run the full verify and never wait for one**; this step has none of its own.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- Any SQL over a real table (S03), any view.
