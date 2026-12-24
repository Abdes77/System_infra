# T16C: what each step waits for

Read on 24 December 2026 at `feababe35` (this branch). It holds `main` 3dc414200, T15D's steps 1 to 7 (`f3955dace`, with T14N) and T15I
at `33306b705` (T15IS01a and T15IS05b done; with T15K and T14K). It does **not** hold T15DS08 and later, nor T15IS14.
Done: T16CS02a, T16CS06a, T16CS05, T16CS04a, T16CS04b.

**Now: T16CS01a, T16CS02b, T16CS03, T16CS17, T16CS06b, T16CS15.** Every other step waits for a merge that the orchestrator makes, with an
independent review of the merge.

| Step, in plan order | Waits for | Names it takes from there | Read in |
| --- | --- | --- | --- |
| T16CS01a | nothing | registry (T15DS04), background writes (T15DS07), `actionRule` (T12D): here | code |
| T16CS02b | T16CS01a | guards 1510 to 1515, `period_guard`, `tenant.period_locks` (T15DS01 to 03), registry (T15DS04), store refusals (T15DS06): here | code |
| T16CS03 | T16CS02b; T15I with T15IS01a is merged | `templates/crm/objects/product.json`: `kind` (`goods`, `service`), `unit` (C62, HUR, DAY, MON, KGM, MTR, LTR, KWH): as the brief says | code of T15I |
| T16CS17 | T16CS03 | the entry type | |
| T16CS06b | T16CS03 | the five types and `product`; `fieldOfColumn` is here | |
| T16CS15 | T16CS03 | the rules of admin, warehouse, sales, viewer; not `finance` | |
| T16CS01b | **T15DS08** | `documents.ts`: `SystemCtx`, `insertSystemRows`, `writeSystemColumns` | brief |
| T16CS07a | **T15DS08, T15DS09**; T16CS01b, T16CS06b | also `lockDocument`, `readChildren`, `fillEmpty`; `takePostingNumber`, `autoNumber.at` | brief |
| T16CS07b, 08, 09, 10, 14, 11, 12, 13 | T16CS07a and one another (`depends_on` in the plan) | T15DS08's functions. Models when they are there, not needed: T15IS06, T15IS13, T15DS10 | brief |
| T16CS16 | T16CS07a, T16CS15; **merge of T15I with T15IS14** | the role `finance` | brief |
| T16CS18, T16CS19 | every step before | | |
| T16CS21, T16CS22 | T16CS19; **`main` merged here**, with T15D and T15I in it | | |

T15I's own order: T15IS02b, T15IS01b (waits for T15DS09), then T15IS14. So one merge of T15I as it stands makes four steps buildable (03, 17, 06b, 15), and one of T15D
after T15DS09 everything up to T16CS13; only T16CS16 and what follows needs T15IS14. The trial merge of T15I `33306b705` into this branch conflicts in about 37 files: the shared lists, documents and records of both
tracks, `docs/contracts/tenancy.md`, `schema/tenant.ts`, the `finance` contract and handlers, `isolation/world.ts`. Its T15IS05b is reviewed.

**The tool.** `state.json` still has the old T16CS01 as issued, and its guard file is gone with the old machine (it was taken before the two merges). The plan has no step of that id any more (T16CS01a, T16CS01b): `next` then drops it and issues
T16CS01a afresh. `replan` refuses while a step is in progress.

**State since 24 December 2026, after the merge of T15D `20fa276b6` (T15DS08, T15DS09), which goes before the lines below:** T16CS05b is new and first; T16CS01b and everything
up to T16CS13 is free as well. Only T16CS16 (needs T15IS14) and what follows it waits.

**At the merge of `main`** (board order 270; main was `cc4631227`): between two steps, a real merge commit. `autobuild/ab.mjs` comes from main. `fingerprint` in
`packages/server/test/isolation/world.ts` is main's whole version with `whole.ts`, plus only our fixtures and platform tables. A test named in `docs/security/findings.json` exists, unskipped.
`sso/entry.test.ts`, `tools/test/e2e-shards.test.ts` and `packages/db/test/snapshot.test.ts` are no longer red by chance: a red one is a finding for the chain session. A new action in CI is pinned to a commit id.
Promises nobody waits for are a lint error in all code. For each conflict file, lines missing from main's side are explained or put back.

**PARKED on 24 December 2026** by the chain session (owner's order 317: screens first), 7 of 27 steps closed. When it writes "T16C, go on":
1. `pg_ctlcluster 16 main start`; the hourly check-in on again; merge T15D's head with the reviewed T15DS08b (batch form of the system write, for postings near 1,000 lines) with an independent review, and add it to the
   brief of T16CS07a. When main is to be merged as well (it repairs the chance failure of `sso/entry.test.ts`, red in two full verifies here), do it at the same point, with the points of order 270 below.
2. T16CS02b: `git apply autobuild/wip/T16CS02b.patch` after its `start`/`next`, let a builder finish it (check it, full verify, report), delete the patch, then gate and review. Its first lines say what is missing.
3. Order 300: the need A16-54-3 of part 54 stands as order 285 words it (read it on the board; it concerns the marked place in T16CS07a and what stands there).

## Which spec step became which plan step

| Spec | Plan | Why split |
| --- | --- | --- |
| T16CS01 | T16CS01a (`history`, `keys`, `allowsInChange`), T16CS01b (rows by key) | only the second needs T15DS08 |
| T16CS02 | T16CS02a (1600, 1602, 1603), T16CS02b (1601, registry); the key went to T16CS04b, the dependency rule to T16CS06a | only 1601 needed T15D's guard functions |
| T16CS03 | T16CS03 (types), the number pattern in T16CS07a | `at: 'post'` is T15DS09's |
| T16CS04 | T16CS04a (a test of T16CS02a repaired), T16CS04b (key, group, two warehouse procedures); each `moves.*` procedure comes with its handler in T16CS06b, T16CS07a, T16CS08, T16CS10 | the isolation suite calls every contract procedure |
| T16CS05 | T16CS05 (module), its handlers in T16CS04b | handlers need the contract |
| T16CS06 | T16CS06a (pure amounts), T16CS06b (context, preview) | the arithmetic needs no record type |
| T16CS07 | T16CS07a (posting), T16CS07b (creating moves and lines from code) | two risks, two reviews |
| T16CS15 | T16CS15, the rights of `finance` in T16CS16 | the role is T15IS14's |
| T16CS20 | none: its K3 comparison and the K4 proof (migrations applied under load) are in T16CS21, after `main` is merged | what is measured is what ships |
| T16CS17 | the same id, right after T16CS03 | it needs only the entry type; a slow card is found early |
| all others | the same id | |

## Screens

Rule 16 of `autobuild/RULES.md` now builds screens with their feature. The board gives the stock screens to track **TUI13** (chain C, part 59), which waits for T16C, so this track builds none and adds no row
to `autobuild/UI_DEFERRED.md`. T16CS22 writes what TUI13 needs. The brief of T16CS04b (done) still names the old list.

## Restore of a tenant with stock

`rt_stock_entry` has the restore kind `guard`, the same as T15D's `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` and `document_renders` (`packages/db/src/tenant-tables.ts`; design part-38: "legally fixed documents:
`guard`"). T16CS02b gives `rt_stock_move` and `rt_stock_move_line` the same. So a restore is refused by **the same rule** as with posted invoices: `changed_since:<table>` when the live rows differ from those of the restore point. Stock that did not
change since then does not stop it. Ours is not stricter: for invoices, too, a changed draft is enough. The other side of it holds for both: a tenant that posts every day can be restored in place only to a moment after its last
posting. No step corrects anything. `rt_stock_balance`, `rt_stock_reorder` and `inventory_warehouses` are `restore`; when the entries are unchanged, so are the balances' quantities.

## Later parts

`registerStockHolds` (part 54) is built by TWRK4. T16CS07a only keeps one marked place after the balances are locked and before the plan is written.

## Protected paths that go in once their file exists

A path in `protect` that git does not know protects nothing. None is missing in the plan now. Add these when the file is committed, then `replan`:

| Step | Path | Exists after |
| --- | --- | --- |
| T16CS15, T16CS16 | `templates/crm/objects/product.json`, `templates/crm/objects/stock_{move,move_line,entry,balance,reorder}.json` (one path each) | T16CS03 |
| T16CS07a | the same without `stock_move.json` | T16CS03 |
| T16CS15, T16CS16, T16CS07a | T15I's `invoice*.json` in the same folder | the merge of T15I with T15IS01b |
| T16CS01b, and later steps that do not protect `packages/db` whole | `packages/db/migrations/tenant/1601_inventory_moves.sql` | T16CS02b |

## Side by side

Two steps may run at the same time when they are in one row. The second builder gets a worktree and a PostgreSQL
cluster of its own. `docs/DECISIONS.md` is the one shared file: lines are appended, never patched. T16CS01a and T16CS02b run one after the other (both own `typed-tables.ts`).

| Together | Owned files, no overlap |
| --- | --- |
| T16CS06b with T16CS15 | `inventory/{context,preview}.ts`, contract, handler and input files, `isolation/world.ts`, `isolation-inputs/types.ts` · `templates/crm/objects/roles.json`, `crm-template.test.ts`, `packages/config/test`, `matrix/actions-oracle.ts` |
| T16CS01b with T16CS15 or T16CS06b | `packages/records/src/store/documents.ts`, `src/system.ts` and its test · as above |
| T16CS09 with T16CS10 | `inventory/{reorder,post}.ts`, `jobs/index.ts`, `isolation-jobs/inventory.ts`, frozen files · `inventory/count.ts`, contract, handler and input files, `isolation/world.ts`, `isolation-inputs/types.ts` |
| T16CS12 with T16CS13, or T16CS14 with either | `isolation/**`, `isolation-inputs/**` · `matrix/part-16.test.ts` · `packages/blocks`, `packages/runtime` |
| T16CS16 with T16CS12 or T16CS14 | `roles.json`, `crm-template.test.ts`, `packages/config/test`, `packages/server-admin/test/inventory-upgrade.test.ts` · as above |

A repair in `packages/server/src/inventory/` by T16CS12 or T16CS13 goes through the orchestrator, one at a time.
**Full `pnpm verify` runs go one at a time, in turn, with the other builder idle**, also when each has its own cluster. The database `erp_test` is dropped and built again
before each, so nothing else may use that cluster then.
Never beside another step: a KPI run, the browser suites, T16CS11, T16CS17 and T16CS21 (they measure time).

A reviewer runs the "Done when" tests, typecheck, lint and check; a full verify only when it changed product code, with its
result in the review.

## Fable reviews owed

The spec gives the reviews of T16CS01, T16CS02, T16CS07, T16CS08, T16CS09, T16CS12 and T16CS13 to Fable. They run
on Opus at high. The orchestrator writes one line in `autobuild/FABLE_OWED.md` for each of these plan steps:
**T16CS01a, T16CS01b, T16CS02a, T16CS02b, T16CS07a, T16CS07b, T16CS08, T16CS09, T16CS12, T16CS13**, and for the two that change permissions, **T16CS15 and T16CS16**.
The second attempt of a Sonnet step runs on Opus at high.

## Validation warnings, answered

- "the last step should be kind accept": the documents come after the acceptance, as the track's order asks.
- "milestone M1 / M2 has 5 / 6 steps but no integrate step": M1 is done and ended with T16CS04b, which ran its tables, module, contract
  and permission suites together; M2 is registry, tables, types, roles, a preview and one measurement. T16CS18 integrates the whole track.
- "step T16CS04a: brief has no Read heading": the step is done.

## Where spec, design and code differ, and what the briefs do

1. The spec ships six contract procedures before their handlers; the isolation suite calls each: every procedure
   ships with its handler.
2. The design reads the warehouse's settings before the transaction: posting reads them again inside it with a
   shared lock (T16CS07a), `warehouses.set` locks the row for update (T16CS05).
3. The design creates moves and lines "through `ctx.store` in one change"; the store opens its own transaction per write.
   They are system rows, and the person's create rules are proven inside the change (`allowsInChange`, made in T16CS01a, used in T16CS07a and T16CS07b).
4. The design reads products through the caller's store inside the transaction: a second connection under load. Read before it, compared inside (T16CS07a).
5. `count.ts` would need to be a fourth system importer; it writes through `post.ts`, the list stays at three (T16CS10).
6. Matrix case 3 wants `FORBIDDEN` for the `warehouse` role outside its units, but the role cannot read such a move:
   `NOT_FOUND`; `FORBIDDEN` is proven with a role that reads all (T16CS13).
7. The role rule names `warehouse` for move lines, which have no such field: link rules through `move`, without a condition; "only while
   draft" comes from the store's `document_posted` and the line guard (T16CS15, proven in T16CS13).
8. `CONFLICT` has no reason in the design: `version`, as `money.*` answers.
9. The spec's screen table names `inventory.warehouse.save` and `inventory.reorder.sync` as procedures: they are
   `inventory.warehouses.set` and a job (T16CS22 reports it).
10. The design's `numbers.ts` is `numbering.ts`; `records.md` has two clauses 6.13, the one on history is meant (T16CS01a).
11. The spec's acceptance has `verify` inside `accept:run`; here the builder of T16CS21 runs it once to its end (1,000 to 1,370 s on
    this container) and the gate reads its report line and the fresh results in `docs/acceptance/suites.json`.
12. The design's card index has plain columns; the store sorts `desc nulls last` and closes with `r.id asc`, so the index is
    `entry_date desc nulls last, id desc nulls last` (T16CS02a) and the card sorts by `entry_date desc, id desc` (T16CS17).
13. The spec's `KS4` is taken by `tools/perf/writes.ts`: this track's readings are `T16C-KS1` to `T16C-KS4`.
14. The upgrade test is in `packages/server-admin/test`: `packages/server` may not import the staff API (T16CS16).
15. The design's `lockSystemRowByKey` and `insertSystemRows` send `record.created`; T15D's functions send no event. The callers send one per written row (T16CS07a to T16CS10),
    and `lockSystemRowByKey` answers `created` for it (T16CS01b). The behaviour of the design stays, and stored roll-ups over lines and entries hear of them too.
16. The design has `legal_entity` "not required"; a pattern with `{FY}` needs a required `perFieldId`: `required: true` (T16CS03). The store asks the caller for no system field.
17. The design gives `number` its pattern with the types; `at: 'post'` is T15DS09's, so the pattern comes in T16CS07a and T16CS03 waits for less.
18. The design has the header's reason written "when empty": `fillEmpty` of T15DS08, on the draft (T16CS07a).
19. `readChildren` throws above 1,000 rows (the design let it cut): asked first with `readSystemRows` (T16CS07a).
20. The ledger and the balance have no guard trigger (design D12) and required columns: the registry says so (`required`), T15D's test stays exact both ways, no migration is needed for it (T16CS02b).
