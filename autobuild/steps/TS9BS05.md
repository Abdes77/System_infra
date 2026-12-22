# TS9BS05 · The record store answers from stored totals

## Outcome

With the option `rollups`, `totals` answers from stored totals exactly when that is provably the answer the caller would get
live, and says when it was computed; in every other case nothing changes. This is the step where a mistake would show a person a total they may
not see, so the caller's own read rule decides on every single request and nothing of it is stored.

## Read

- autobuild/steps/TS9B-common.md (all of it)
- `sed -n '/^### 2.4/,/^### 2.5/p;/^### 2.10/,/^### 2.13/p;/^## 6/,/^## 7/p' docs/design/part-32.md`
- packages/records/src/store/totals.ts, totals-sql.ts, rollup/answer.ts, rollup/directory.ts, get.ts (`readAccessOrNull`), condition.ts (`compileCondition`, the scope of a rule), totals-memory.ts, guard.ts
- packages/records/src/rollup/match.ts (`MatchInput`), constraints.ts (`toConstraints`)
- docs/contracts/permissions.md §3 and §5.2, docs/contracts/records.md §6.7; docs/HOWTO.md "How to change a frozen contract"
- packages/records/test/totals-memory.test.ts, totals-then-by-policy.test.ts (how policies are tested)

## Owns

- packages/records/src/store/totals.ts, get.ts (one member), index.ts, packages/records/test/rollup/store-answer.test.ts
- docs/contracts/permissions.md §5.2 and docs/contracts/records.md §6.7 (added sentences), tools/contract-frozen.json (by `pnpm contract:record`), its record lines in docs/DECISIONS.md

## Do not change

- `packages/*/test/contract/**`, the tests of the live path

## Interfaces

In `totals`, after the query was checked exactly as today (same refusals, same order, same messages, before the database):

1. `readAccessOrNull` puts the rule it compiled into its answer (`ReadAccess.read: AccessRule`), so the reduction and the SQL can never start from two different rules.
2. Read constraints: a rule with `via` is `'unmappable'`; no `when` is `null`; else `toConstraints` over **all** fields of the type with exactly the scope of `compileCondition` (`user.id`, `now`), null meaning `'unmappable'`. Filter constraints: over the fields **visible** to the
   caller with the query's scope (`scopeOf`). `now` is taken once per call for both ways.
3. In the one read transaction: `readSettings`, `rollupsOf`, `matchRollup` with `unknownMembers: q.thenBy !== undefined` and `behind` = rollups whose epoch is not current, or with pending changes and `syncedAt` null or older than `TOTALS_MAX_AGE_SECONDS`.
4. A plan: `answerFromRollup` inside the same guard as the live statement (`runGuarded` from the same live count). `computedAt` = `now` of `rollupsOf` when nothing was pending, else `syncedAt`. Null, or no plan: the live way, in the same transaction.
5. `explainTotals`: a **live** result gets `advice: { reason }` when the type has an active rollup or at least `TOTALS_PLAN_FROM` live records. Never otherwise, never on a stored answer. `preparing` when `answerFromRollup` answered null.
6. The totals memory: the key holds `rollups` when it is on (an unchanged key text without it). With `explainTotals` the memory is not used at all. A kept stored answer keeps its `computedAt`.

`exactCount` and `moneyCounts` are answered too. Without the option `rollups` not one statement more is sent than today.

**Contracts** (records.md §6.7 and permissions.md §5.2): the texts of design section 6, with three corrections: stored totals "may also hold changes committed after `computedAt`, and never miss one committed before it"; a field computed by a formula is never in them; `advice` is given only by a store
created with `explainTotals`. §5.2 also says that the stored rows and members never reach a caller in any other way and are deleted when the feature is off.

## Tests: `store-answer.test.ts`, names with these tags; each compares with a store without `rollups`

- `role-change:` the rollup was built under one role; the policy then gains a condition, then another person's: each answer is that caller's own live answer
- `field-hidden:` hidden after the build: as measure, group and filter `unknown_field`, the same refusal as live; `hidden-scope:` a rule on a hidden field that is a dimension is served, grouping by it refused
- `link-rule-live:` a rule with `via`, one with `or` over two fields and one naming a computed field go the live way
- `stale-live:` pending and synced 121 s ago; `epoch-live:`; `building-live:`; `memory-separate:`; `no-option:` (the statements sent are today's); `refusals:` (every refusal of §6.7 is the same with and without the option)
- `advice:` each reason, and that the object holds the reason only

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s05` and `... cases s05 legacy` pass
- `pnpm test packages/records/test` and `pnpm test:contract packages/records/test/contract packages/permissions/test/contract` pass, unchanged; `pnpm test:contract:indexed packages/records/test/contract` too
- `node tools/checks/frozen.mjs` passes with one record line per changed contract file (clause, reason, review `autobuild/reports/TS9BS05.review.md`)
- the report has `Verify: exit 0`, `Reused:`, `Deviations:` and `Frozen files:` (each by full path)

## Out of scope

- Who switches the option on (TS9BS09); the wide proofs (TS9BS06, TS9BS12).

## For the reviewer

You did not see the work. Check above all: steps 1 to 4 against permissions.md §3; that no path answers without `matchRollup`; that nothing about the caller is stored; both contract texts against the code. Name both contract files by full path.
