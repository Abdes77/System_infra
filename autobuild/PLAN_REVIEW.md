# Review of the plan of T16C (23 December 2026)

Three read-only critics (Opus, high): A completeness and architecture, D step design, C model, effort and cost.
Round 1: 40 findings; every one is to be applied, in the form written here.

## A. Completeness and architecture

- A1 MUST (= D1) 02b: migration 1601 runs before 1602 and 1603 on a new database, so it cannot alter their tables. A recipe difference goes to a new additive file `1604_inventory_recipe.sql`, only when needed; name it in Owns, in the file lists of later steps and in the Deploy line.
- A2 MUST 01, 08, 09: `readSystemRows` cannot page. Add `opts.after?: string` (id greater than, ordered by id), tested over 1,000 rows; 08 pages all entries (revaluation entries have a null `line`), `minimumsFor` (09) loops too.
- A3 MUST 09, 01: the pair of a deleted reorder rule cannot be read. Add `opts.includeDeleted?: boolean` to `readSystemRows`, with a test; 09 uses it for `record.deleted`.
- A4 MUST 07a, 06b: `readChildren` returns at most 1,000. Refuse `too_many` at `lines` above 1,000 live lines, counted inside the change; same issue in the preview; test with 1,001 lines.
- A5 MUST 03: set `onDelete` on every reference (the default `clear` breaks on posted rows). `product` on line, entry, balance: `block`; on reorder: `cascade`; `move` on line: `cascade`; `move` and `line` on entry, and `reverses`: `block`. `blockedBy` reads `tenant.record_links`: 01 or 02b proves that system-inserted rows get link rows. Test: deleting a product with a posted line gives `REFERENCED`.
- A6 MUST 18, 15, 13: the `warehouse` role hides `unit_cost`, so its member cannot post an unpriced receipt (`cost_required`). Flow: the member creates, the admin enters the cost, the member posts. Matrix case 3 uses an issue or a priced receipt. 15 reports the limit.
- A7 MUST 08: a reversal must not run the draft checks. Name the checks it skips (product readable and kind, currency, cost); an archived unit or entity is allowed for a reversal; test each. The period lock and `insufficient_stock` stay.
- A8 SHOULD 08: map original line ids to the reversal's line ids for entries and line values; issue paths use the original's ids; assert both.
- A9 SHOULD 07a: optional input `checkedProducts`; without it read products with `readSystemRows` on `c.tx` and prove `read` with `allowsInChange`, which therefore moves to 07a or 01.
- A10 SHOULD 07b: `allowsInChange` shares only T12D's `actionRule`; read conditions apply to `read` and named actions, not to `create`; runs on `c.tx`. Test a role with create but no read.
- A11 SHOULD 09: the job also handles `record.created` of the balance type, so a rule saved beside the pair's first posting is not lost; test it.
- A12 SHOULD 06b, 07a: pass `rateType: entity.rateType`; one test with a non-spot manual rate.
- A13 SHOULD 02a, 17: card index `(tenant_id, product_id, warehouse_id, entry_date desc nulls last, id desc)`; 17 sorts `entry_date desc, id desc`; confirm with `explain` on seeded rows; DECISIONS line for the deviation. Check first how `list.ts` orders the id tie-breaker, and choose the index its real SQL can use.
- A14 SHOULD 15: line rules are `via: [{ field: move }]` without a status condition; draft-only comes from `document_posted` and the line guard, proven by K2 case 2. No BLOCKED for this.

## D. Step design

- D2 MUST 06a, 06b, 07a, 07b, 08, 09, 10, 14: gates pass with the work missing. `test -f` for each named source and test file; a grep for the procedure in `contract/inventory.ts`.
- D3 MUST 07b, 08: `createMoveInChange(c, input, opts?: { reverses?: string })`; reversals exempt from the `already_exists` source rule, with a test.
- D4 MUST 04, 06b, 07a, 08, 10: isolation inputs need new ids: own `isolation/world.ts` and `isolation-inputs/types.ts`; name the ids (warehouse unit; draft, posted and count move); `refresh` reads the newest with its version. Update the side-by-side table.
- D5 MUST 17: `perf:stock` creates `erp_perf` if absent and migrates it itself (as `tools/kpi/k3.mjs` 227-229), without the K3 seed; a gate limit that fits.
- D6 SHOULD: K3 is compared like for like: read before the stock seed, or after the stock tenant is removed.
- D7 SHOULD 17: own `docs/KPI_LOG.md`; allow repairs in `packages/server/src/inventory`, anything else is BLOCKED.
- D8 SHOULD: K3 is proven by its row in `docs/KPI_LOG.md` without "not measured" or "no reading" (now in 21).
- D9 SHOULD 22: grep the heading `Inventory (track T16C)` and one fixed new phrase per document.
- D10 SHOULD 01: `test -f` of `stock-keys.test.ts`; grep both function names in `documents.ts`.
- D11 SHOULD 07b: `allowsInChange` takes `recordIds: readonly string[]` and answers in one statement; test 1,000 lines as a person.
- D12b SHOULD 11: own the folder's test files for the shared `afterEach` line; add T16CS10 to `depends_on`.
- D13 SHOULD: one rule in plan.json, WAITS.md and the briefs: full verifies run one at a time, in turn, the other builder idle.

## C. Model, effort and cost

- C1 MUST 21: take `docs/acceptance` out of `protect`; own `docs/acceptance/suites.json`.
- C2 MUST 21: `skip_verify: true` plus the check `grep -q '^Verify: exit 0'` on its report, backed by the builder's full run (as T14ES13b, T15JS07, T16VS07b).
- C3 MUST 11 (= D12a): KS1 to KS3 run in a short form without a time target in a plain run, and in full only with `INVENTORY_KPI=1`, set in the checks of 11 and 21 and in the `how` of KS1 to KS3. The correctness assertions stay in the short form.
- C4 MUST all reviews: the reviewer runs the "Done when" tests, typecheck, lint and check; a full verify only when it changed product code, with its result in the review.
- C5 MUST WAITS.md: attempt 2 of a Sonnet step runs on Opus at high; delete the four-tier sentence (`fable` is no longer in `models`).
- C6 MUST: delete T16CS20; its K3 comparison and the "migrations applied under load" proof (K4) go to 21, after `main` is merged; repoint kpis, `depends_on` and mentions.
- C7 SHOULD 22: no full run, quote the `Verify:` line of the step before; gate `--only check` only.
- C8 SHOULD 21: the builder runs the long suites once; the gate reads a fresh `pass` per suite from `docs/acceptance/suites.json` (third check of T14ES13b); `frozen:reviewed`, `e2e-gate:reviewed` and `run.mjs --floor` stay live.
- C9 SHOULD 03: build on Sonnet medium, review on Opus high; the exact set of tagged fields asserted.
- C10 SHOULD 17: depends on 03 only, right after 15; nothing else runs while it measures.
- C11 SHOULD 16: the only path is `packages/server-admin/test/inventory-upgrade.test.ts`; may run beside 07b or 08.
- C12 SHOULD 12, 13: drop the `pnpm test` check contained in the KPI gate.
- C13 SHOULD 21: limits: `perf:stock` 3,000 s; those of the suites as C8 leaves them.
- C14: the id KS4 is taken (`tools/perf/writes.ts`); the readings of this track carry the track id (`T16C-KS1` to `T16C-KS4`) in KPI_LOG, output lines and variables.

## Round 1, answers

All findings not named here are applied as written.

- A13: applied with another index. `packages/records/src/store/list.ts` line 329 writes `<column> desc nulls last` for every sort, then `r.id asc`; an index with plain `id desc` (nulls first) does not serve that order. The index is `(tenant_id, product_id, warehouse_id, entry_date desc nulls last, id desc nulls last) where deleted_at is null`; T16CS02a proves it with `explain`, T16CS17 sorts by `entry_date desc, id desc`.
- A9, A10, D11: `allowsInChange` is made in T16CS01, not in 07b: that step already edits `@erp/records/system`, and 07a needs it first. 07b only uses it.
- D5: the model is `ensureDatabase` in `tools/perf/fleet-seed.ts` (line 87), exported and used; `tools/kpi/k3.mjs` 227-229 does not create the database.
- D6: both: `perf:stock` removes its tenant at the end, and T16CS21 reads K3 before it.
