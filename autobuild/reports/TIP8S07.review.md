# Review of TIP8S07: The rollback that refuses

Reviewed: `git diff 96648aa58b ccc1e22d50`. No fault in the code was found. One gap in the tests was closed.

## Found and changed

1. **Missing test, minor.** Every record type in `rollback.test.ts` was a `json` type. Three branches of the new code were never run: a value in a column of its own (`hasValue` in `packages/records/src/presence.ts`), a type whose records are rows of a table of its own (`presenceOf`), and the rule that such a table is counted by its type only (`stored` in `layer-data.ts`, a line in `docs/DECISIONS.md`). Added `refused: storage 1 a type in a table of its own` and the same for storage 2 in `packages/config/test/layers/rollback.test.ts`: a row of a foreign type in the same table does not refuse, a record does, a deleted record with a value (0) in a new column refuses the lowered module. Both passed at once; the code was right and was not changed.

Changed frozen files: none, by the step or by this review.

## What was run after the change

- The vitest command of the gate: exit 0, `9029 tests passed, every label counted` (16, 16, 6, 6, 6, 1). The two new tests take about 0.15 s each.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each. The first `pnpm lint` was red on the format of the new test lines only; formatted, then run again.
- `record-tables`, `imports`, `frozen`: ok.
- No whole `pnpm verify`, as the brief says for the reviewer. The builder's log ends with `verify: ok in 3750.2 s` and `TIP8S07 verify exit 0`; it is older than the added test.

## What was checked by reading

- **Order of the refusals** in both stores: `stale_base`, `unknown_version`, `too_long`, then `layer_has_data`, then the caller's check, as contract 7.15 says.
- **The looks.** `LookNeeded` is thrown in `validate`, so nothing is written; a look is used only for the version it was made for; three looks, then `stale_base`. `rollbackUpgrade` turns that into `not_upgraded`, as before.
- **Raw layers.** Both the parts and the schema of the questions are made from the raw layers, so a field left out by `when` is still known and `valueCount` does not throw for it.
- **The limit.** Only SQLSTATE 57014 becomes `count: null`; `tenant-db.ts` hands the driver's error on as it is. Its own limit of the transaction is another error and stays one.
- **SQL.** The tenant is the first condition everywhere; ids, options and limits are parameters; a table name from a manifest must be a key of `TENANT_TABLES` and is quoted; only numbers of rows leave the database.
- **Who sees the count.** A person without the right gets 403 before the store is asked (tested over HTTP).
- **The callers.** Only `publishing.ts` and `upgrade.ts` take `rollback` from the store; `control.ts` and `tenant-config.ts` go through them. Both pages show the sentence without path and code.
- No stub, secret, copied file or industry word; no path under `protect` changed.

## Left as they are

The builder's findings TIP8-F07-1 to F07-4 were read against the code and are true. The one with weight is F07-2: under the lock, a value of a pack's field is not asked, nor a class whose field has no ready record index. One saved between the two looks passes until TIP8S11, which has to ask everything again. The brief sets this limit.
