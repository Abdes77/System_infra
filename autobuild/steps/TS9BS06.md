# TS9BS06 · The record store answers from stored totals

## Outcome

With the option `rollups`, `totals` answers from stored totals exactly when that is provably the answer the caller would get
live, and says when it was computed; in every other case nothing changes. This is the step where a mistake would show a person a total they may
not see, so the caller's own read rule decides on every single request and nothing of it is stored.

## Read

- autobuild/steps/TS9B-common.md (all of it)
- `sed -n '/^### 2.4/,/^### 2.5/p;/^### 2.10/,/^### 2.13/p;/^## 6/,/^## 7/p' docs/design/part-32.md`
- packages/records/src/store/totals.ts, totals-sql.ts, rollup/answer.ts, rollup/directory.ts, get.ts (`readAccessOrNull`), condition.ts (`compileCondition`, the scope of a rule), totals-memory.ts, guard.ts, `systemReader` and `ComputedReader` in computed.ts, `rollupByTotals` in packages/records/src/formula/load.ts
- packages/records/src/rollup/match.ts (`MatchInput`), constraints.ts (`toConstraints`)
- docs/contracts/permissions.md §3 and §5.2, docs/contracts/records.md §6.7; docs/HOWTO.md "How to change a frozen contract"
- packages/records/test/totals-memory.test.ts, totals-then-by-policy.test.ts (how policies are tested)

## Owns

- packages/records/src/store/rollup/store-totals.ts (the function), get.ts (one member), index.ts, totals.ts (exports only), contract.ts (comments), packages/records/test/rollup/store-answer.test.ts
- docs/contracts/permissions.md §3.2, §5.2 and §6, docs/contracts/records.md §6.7 (added sentences), tools/contract-frozen.json (by `pnpm contract:record`), its record lines in docs/DECISIONS.md

## Do not change

- `packages/*/test/contract/**`, the tests of the live path

## Interfaces

**Where it hooks in.** `rollups` and `explainTotals` are read in `createRecordStore` and used by the public `store.totals` only: a function around today's `totals(ctx, q, options, memory)`. They are **not** members of `StoreContext`, and `totals` itself, which `systemReader` calls inside a save, stays the live one. `readComputed` gets today's live `totals` with the
memory, not the new function: a formula must not mix a stored COUNT with a live MIN. So the live path, its memory and its statements are untouched.

The function, for a store with `rollups`, after the same checks and refusals as today (same order, same messages, before the database):

1. `readAccessOrNull` puts the rule it compiled into its answer (`ReadAccess.read: AccessRule`), so the reduction and the SQL can never start from two different rules.
2. Read constraints: a rule with `via` is `'unmappable'`; no `when` is `null`; else `toConstraints` over **all** fields of the type with exactly the scope of `compileCondition` (`user.id`, `now`), null meaning `'unmappable'`. Filter constraints: over the fields **visible** to the
   caller with the query's scope (`scopeOf`). `now` is taken once per call.
3. In one read transaction: `readSettings`, `rollupsOf`, `matchRollup` with `unknownMembers: q.thenBy !== undefined` and `behind` = rollups that are not `trusted`; that have pending changes and `syncedAt` null or older than `TOTALS_MAX_AGE_SECONDS`; and, with `fresh: true`, all that have any pending change.
4. A plan: `answerFromRollup` inside `runGuarded` as the live statement is. `computedAt` = `now` of `rollupsOf` when nothing was pending, else `syncedAt`. The answer is returned at once and **never** goes into the totals memory.
5. No plan, or null: today's `totals`, memory included, in its own transaction. Its key and its results know nothing of rollups.
6. With `explainTotals` a live result gets `advice: { reason }` on a copy when the type has an active rollup or at least `TOTALS_PLAN_FROM` live records (`preparing` when `answerFromRollup` gave null). Never otherwise, never on a stored answer.

`exactCount` and `moneyCounts` are answered too. Without the option `rollups` not one statement more is sent than today. Correct the comment of `TotalsOptions.fresh`: it says when stored totals may still answer.

**Contracts.** The new sentences must not contradict the clauses that stay:

- permissions.md §3.2: one sentence: `totals` may, instead of a query with that condition, answer from stored totals under §5.2, which gives the total of the same rows.
- permissions.md §5.2, a paragraph of its own, worded as **the one exception** to "keyed by tenant, type id and record id" and to "no count ... unless it can be recomputed from the rows `getMany` returned": what the copy is (`tenant.totals_rollup_rows`, built from `tenant.totals_rollup_members`, one member per tenant, rollup and record); that only a total leaves it, never a row, id or key of it
  in another way; that it answers only when the caller's own current read rule and the filter reduce exactly to what is stored and every field is visible (§3.5); **that it may be up to 120 seconds old: it holds every change committed up to `computedAt`, may hold later ones, and may so count a record the caller lost, or miss one the caller gained, in that time by a change of the record (a change of the rule or role counts at once)**; the three guards of
  common section 2 item 8; no field computed by a formula; not kept in the totals memory; deleted when the feature is off.
- permissions.md §6: `@erp/records/rollup-maintenance` also reads records without a policy; it gives counts only, and the check `rollup-importers` names who may import it.
- records.md §6.7: design section 6, with the same age and the rule for `fresh`; `advice` comes only from a store created with `explainTotals`.

## Tests: `store-answer.test.ts`, names with these tags; each compares with a store without `rollups`

- `role-change:` the rollup was built under one role; the policy then gains a condition, then another person's: each answer is that caller's own live answer
- `field-hidden:` hidden after the build: as measure, group and filter `unknown_field`, the same refusal as live; `hidden-scope:` a rule on a hidden field that is a dimension is served, grouping by it refused
- `link-rule-live:` a rule with `via`, one with `or` over two fields and one naming a computed field go the live way
- `stale-live:` pending and synced 121 s ago; `epoch-live:`; `cursor-ahead-live:` a cursor above the horizon, nothing pending; `expired-log-live:` synced over an hour ago, the change-log rows gone; `building-live:`
- `memory-separate:` a stored answer is not kept: after a later pass the next call has the new number, and the memory never holds a result with `computedAt`
- `fresh-pending-live:` a save, then `fresh: true`: the save is in the answer (live); with nothing pending `fresh` is answered from stored totals
- `system-read-live:` a record is saved whose rule and whose stored `job` rollup count records of its type, on a store with `rollups` and a live, synced rollup: the value written holds this very save; `computed-live:` a formula field computed on read with COUNT and MIN gives live numbers
- `no-option:` (the statements sent are today's); `refusals:` (every refusal of §6.7 is the same with and without the option)
- `advice:` each reason, and that the object holds the reason only

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s06` and `... cases s06 legacy` pass
- `pnpm test packages/records/test` and `pnpm test:contract packages/records/test/contract packages/permissions/test/contract` pass, unchanged; `pnpm test:contract:indexed packages/records/test/contract` too
- `node tools/checks/frozen.mjs` passes with one record line per changed contract file (clause, reason, review `autobuild/reports/TS9BS06.review.md`)
- the report has `Verify: exit 0`, `Reused:`, `Deviations:` and `Frozen files:` (each by full path)

## Out of scope

- Who switches the option on (TS9BS10); the wide proofs (TS9BS07, TS9BS13).

## For the reviewer

You did not see the work. Check above all: steps 1 to 4 against permissions.md §3; that a save, a rule and a formula can never read a stored total; that no path answers without `matchRollup`; that nothing about the caller is stored; both contract texts against the code. Name both contract files by full path.

## Also in this step: `docs/contracts/tenancy.md` (from the review of TS9BS01)

TS9BS01 put `tenant.totals_key`, `totals_add`, `totals_add_1` and the aggregate `totals_sum` in schema
`tenant`, because §1.5 gives `erp_client` nothing in `tenant_fn`. Add to `docs/contracts/tenancy.md`,
with one record line per clause and `pnpm contract:record`, only these sentences:

- §1.4 and §1.7: the `EXECUTE` rights of these four functions, exactly as migration 3200 grants them.
- §2.1: beside its tables the schema holds these four functions; they read no table, are not
  `security definer`, and `public` may not execute them.

Change nothing else in that file. The reviewer checks each sentence against migration 3200 and names
the file by its full path in the review report.
