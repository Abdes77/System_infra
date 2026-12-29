STATUS: DONE

# TIMPKS06 · The plan: its format, its issues, its order

Built `packages/intake/src/plan.ts` (`planSchema`, `planIssues`, `loadOrder`), `src/date-format.ts` (`isDateFormat`), the three exports in `src/index.ts`, `test/plan.test.ts`, `test/date-format.test.ts`, `test/plan-samples.ts` (`goodPlan()`, `goodTables()`, `goodTargets()`, each a fresh copy), and eight lines in `docs/DECISIONS.md`.

## Done when

1. `pnpm verify` exits 0. Run in the background, once, to its end: last lines `verify: pnpm test ok in 1542.6 s`, `verify: ok in 1542.8 s`, `exit 0`.

Verify: exit 0
Verify time: 1543 s

2. `plan.test.ts` (the step's check command): `368 tests passed, every label counted`. It counts a `code:` title for each of the 19 codes, five or more `order:` titles, `good:`, both `schema:` tests of each of the 13 limits, `schema: unknown member` at two depths, and 252 `pair:` tests. The expected answers of the pairs are written out in the test.
3. `date-format.test.ts` (the step's check command): `84 tests passed, every label counted` (`accepts:` for the 22 date shapes and the 12 date-time ones, `refuses:` for more than 15 bad patterns).

Other checks of the step:
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- `pnpm test packages/intake/`: `13 passed (13)`, `1064 passed (1064)`.
- The esbuild browser bundle of `src/index.ts` is silent; the five named files exist.
- The compile-time type test was seen to fail (`tsc`, TS2344) with one field type taken out of the schema, then restored.

Used: nothing new. `zod`, `date-fns`, `@date-fns/utc` and `@erp/money` (`isCurrency`, `isTimeZone`) were already dependencies. Searched the installed packages for a graph library for the levels and cycles (`toposort`, `graphlib`, `tarjan`: none installed); at most 50 objects need only a few lines, so the registry was not searched. No file copied.

UI deferred: none (logic only).

Deviations:
- `planIssues` types its tables as `Pick<SourceTable, 'name' | 'columns'>`, the `{ name, columns }` of design 14.3.
- P5 is stricter than the brief in one point: each time letter may stand in one run only (`H h m s` up to two letters, `a` up to three), so `ss.SSS` and `aaaa` are refused.
- Choices no brief settles are the `TIMPKS06` lines at the end of `docs/DECISIONS.md`. The one TIMPKS07 and TIMPKS09 should know: a new field of type reference has no `referenceTo`, so only the referenced object has to exist.

Skipped: none.
