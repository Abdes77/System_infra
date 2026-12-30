# T16C: what each step waits for

Read on 29 December 2026 at `73076e7491` (this branch, with `main` `4117a99956` merged: all of T15D, and of T15I the steps T15IS01a and T15IS05b, which this branch had before).
Done: see `node autobuild/ab.mjs status`.

**Now, in plan order: T16CS07a, 07b, 08, 09, 10, 11, 12, 13** (06b, 15 and 01b are done since 30 December 2026). They wait only for one another (`depends_on`). 07a to 10 and 12 are built and independently reviewed already, 13 is built, as patches that apply one after the other: `autobuild/wip/<id>-draft.patch`, each with its report and, where reviewed, its review report. How far each is: `autobuild/reports/T16C-handover.md`.

| Step | Waits for | Names it takes from there | Read in |
| --- | --- | --- | --- |
| T16CS16 | **T15I in `main`** (T15IS14: the role `finance`), `main` merged here | the role | brief |
| T16CS18, 19, 21, 22 | T16CS16; T16CS21 also a merge of `main` just before it | | |
| T16CS14 | **TBLK2 and TBLK3 in `main`** (part 60), `main` merged here; T16CS18 | `@erp/module-registry`, `viewProcedure`, the view makers | design part 60 |

T16CS16 stops nothing before T16CS18. When T16CS13 is done and T15I is not in `main`: `pause` with that reason. T15I is chain A's (`claude/final-build-t15i-f-a`); order 1010 has T16C working again in chain C.

**After the merge of 29 December 2026 the orchestrator restores three files** that it lost, because `main` had deleted the ones of its own track by the same name: `autobuild/state.json`, `autobuild/SPEC.md`, `autobuild/PLAN_REVIEW.md` from `HEAD^1`
of `73076e7491` (`git show cad6aace08:autobuild/state.json > autobuild/state.json`, and so on). `autobuild/plan.json` is written again already. At the next merge of `main` the same four are kept. The briefs name only `autobuild/specs/T16C/SPEC.md` (its Q16 texts for posting are
the same; the newest wording of every requirement is `requirements` in `plan.json`).

## T16CS14: views and operations, not a hook

`docs/design/part-60.md` (D11 and section 11, rows T16C and TUI13) overrules lines 728 to 747 of `docs/design/part-16.md`: no module adds a hook member again. The step is rewritten: it registers module views and operations, and stands after T16CS18, so that it blocks nothing.
**Rule R-A:** when T16CS18 is done and TBLK2 or TBLK3 is not in `main`, go on with T16CS19 only after taking the step out of the plan (delete it from `steps`, `replan`; Q16.24 stays covered by T16CS21 and T16CS22) and tell TUI13 on the board that it
gets the step with this brief. TBLK1 is being built by chain A; TBLK2 and TBLK3 have not begun. When they are merged with other file names than the brief and the plan's checks have, correct both before the step starts.

## The value of a receipt line (`given_value`), decided 29 December 2026

Need A16-54-3 (orders 285 and 300): a receipt line may carry a value of its own in place of a unit cost. The column goes into **this** track: migration 1601 and the registry (T16CS02b), the template (T16CS03), `NewMoveLine.value` and `toPlanLines` (T16CS07b).
Reason: the design of part 54 does not plainly build it itself. Line 326 asks T16C for it, line 97 has migration 5442 only "if T16C has not brought it". 1601 is not built yet, so here it costs one column and no later change of a guard trigger; 5442 is then not needed.
Need A16-54-1 (stock held for a work order): part 54 (TWRK4S04) adds `registerStockHolds`. T16CS07a keeps one marked place after the balances are locked and before the plan is written, with the rule in its comment. A16-54-2 is withdrawn.

## The full verify

No builder and no reviewer runs a full `pnpm verify` or waits for one. When a builder's work is ready, the orchestrator runs **one** on a commit of exactly that content (on a rebuilt `erp_test`, one run at a time, not across midnight UTC) and writes the
line `Verify: exit <n>` into `autobuild/reports/<id>.md` before `gate`: each step's checks ask for `Verify: exit 0` there. A reviewer who changed product code makes one more run needed. T16CS22 changes documents only and quotes the line of T16CS21.

## The gap between two steps (30 December 2026)

- `main` is merged only between two steps (order 1199: inside an open step the gate can delete `autobuild/plan.json`). The way there: `node autobuild/ab.mjs pause "<reason>"` **before** the last gate call of a step (the one that judges its review); the gate closes the step and answers `paused`. Then merge, put reviewed work in place, `replan` when the plan or a brief changed, commit, `resume`, `next`. No `takeover` in the own run.
- `next` deletes the report of the step it issues: put a report written before in place after it.
- Nothing at all runs beside a full verify (reviewers and builders read and write only); it takes about 66 minutes. Before it drop and rebuild `erp_test`, `erp_moved_platform`, `erp_moved_tenant` and `erp_multi_platform`: an old one keeps the name of a renumbered migration.
- Steps that own different files may share one full verify on the commit that holds them all (orders 159 and 1123). 07a, 07b, 08, 09 and 10 change the same files and need one each; 11, 12 and 13 may share one.
- Order 1190: every migration that adds a kind to `platform.retained_archives` writes the whole list, and the highest number wins. At each merge of `main` ours (`4179_retained_stock_ledger.sql`) gets every kind of main's list of that moment plus `stockledger`, under a number above the highest in `main`.
- Order 1175: no test leans on the order of `ConflictError` and `document_posted`.

## Open for the orchestrator

- `tools/test/count-baseline.json`: joined by script in merge 6 (`autobuild/reports/T16C-merge-6.md`); `taken` and `commit` are main's. Six names and the cases of 73 files are behind in main itself; not this track's.
- An open step is saved as a patch in `autobuild/wip/<id>-open.patch` ("WIP, not reviewed") while its verify runs; the patch goes with the gate.
- `main` 5656e4d24a (merge 6, reviewed) and c504fa1d67 (merge 7) are merged. While a step is open commit nothing under `autobuild/steps` and pick no commit: the gate takes it for the builder's change. A merge of `main` during a step is accepted when its second parent is `main` itself.
- **At the next merge of `main`** (from e7da8fba17 on it carries TUI08's own run files): keep OUR `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`; no step or report of TUI08 is ours.
- Posting several moves in one change (T16CS07b, T16CS08, part 17): all balances of all moves go into one call of `lockSystemRowsByKey`, else two such changes can deadlock (reasoned while building T16CS01b, not tested). `docs/design/part-16.md` 4.2 and D10 still describe the lock row by row; brief T16CS01b is the newer text.
- **One full verify for several steps** (board orders 159 and 1123): reviewed steps that own different files may share one run on the commit that holds them all. So T16CS06b, 15 and 01b are reviewed ahead, then verified together; T16CS07a, 07b, 08, 09 and 10 change the same files and get a run each; T16CS11, 12 and 13 may share one.
- For the chain session with "ready", outside this track: (1) the record store never uses the index of the stock card: `packages/records/src/sql/compile.ts` line 83 writes `(… = …) is true`, which PostgreSQL matches to no index; the target T16C-KS4 is met at a million entries, the slowest card read 278 to 301 ms
  (`autobuild/reports/T16CS17.md`). (2) `packages/db/src/write-path.ts` inserts the events of a change one statement at a time: about 6,000 for a transfer of 1,000 lines, 2 to 3 s of the 5 s here without a network between.
- Finding outside the track, from reading only: somebody moved out of a unit may still download a report export made before, until it expires. Goes to the chain session with "ready".

- **Open, found by the review of T16CS08:** a move that was reversed keeps its place in the unique index of the source (`rt_stock_move_source_key`, migration 1601: `reverses_id is null`), so its source document can never get a new move (`already_exists`). For an invoice that is what the design asks (a second issue is impossible); for a purchase receipt (part 17) design line 1014
  says one *live* receipt. Part 17 decides; the change would be one additive migration (`1608`: `and status <> 'reversed'`). Goes to the chain session with "ready".
- **The list of kinds of `platform.retained_archives`** (chain C, 30 December 2026): every migration that widens it writes the whole list, so the one with the highest number must hold all kinds. T18L brings `4174` with `ledgeraccounts` and is expected in `main` before this track.
  At the merge of a `main` that holds `4174`: add `ledgeraccounts` to the list in `4179_retained_stock_ledger.sql`, and write `yearsFrom: 'books'` in `retained.ts` where it has `books: true`. If this track is ready first, tell the chain session: T18L then renumbers above 4179. Their test `retained-kinds.test.ts` is red when it is forgotten.
- A test database of this machine that had `1605` and rows of `stockledger` stops at `4172` (23514): make it anew (`verify.sh` does). A database of a customer never had 1605.
- `main` 37dc321c4c (merge 8, reviewed) and 2f26226093 (merge 9) are merged.

## Which spec step became which plan step

| Spec | Plan | Why split |
| --- | --- | --- |
| T16CS01 | T16CS01a (`history`, `keys`, `allowsInChange`), T16CS01b (rows by key) | only the second needed T15DS08 |
| T16CS02 | T16CS02a (1600, 1602, 1603), T16CS02b (1601, registry); the key went to T16CS04b, the dependency rule to T16CS06a | only 1601 needed T15D's guard functions |
| T16CS03 | T16CS03 (types), the number pattern in T16CS07a | the pattern is proven by the posting |
| T16CS04 | T16CS04a (a test of T16CS02a repaired), T16CS04b (key, group, two warehouse procedures); each `moves.*` procedure comes with its handler in T16CS06b, T16CS07a, T16CS08, T16CS10 | the isolation suite calls every contract procedure |
| T16CS05 | T16CS05 (module), its handlers in T16CS04b, T16CS05b (repairs of its second review) | handlers need the contract |
| T16CS06 | T16CS06a (pure amounts), T16CS06b (context, preview) | the arithmetic needs no record type |
| T16CS07 | T16CS07a (posting), T16CS07b (creating moves and lines from code) | two risks, two reviews |
| T16CS14 | the same id, with other content (above), after T16CS18 | part 60 |
| T16CS15 | T16CS15, the rights of `finance` in T16CS16 | the role is T15IS14's |
| T16CS20 | none: its K3 comparison and the K4 proof (migrations applied under load) are in T16CS21, after `main` is merged | what is measured is what ships |
| T16CS17 | the same id, right after T16CS03 | it needs only the entry type; a slow card is found early |
| all others | the same id | |

## Screens

Rule 17 of `autobuild/RULES.md` (blocks first) and the board give the stock screens to track **TUI13** (chain C, part 59), which builds them from the general blocks and waits for T16C. This track builds none and adds no row
to `autobuild/UI_DEFERRED.md`. T16CS22 writes what TUI13 needs. The brief of T16CS04b (done) still names the old list.

## Deletion, export and restore of a tenant with stock

- **Deletion.** `lifecycle/documents.ts` keeps posted documents of every registered document table with their lines by itself, so moves and lines need no entry; the entries have `stockledger` in `RETAINED_ON_DELETION` (platform migration 4179).
- **Export.** `TENANT_COLUMNS` in `lifecycle/export-columns.ts` has a line per table; T16CS02b adds the two new ones. **Versions.** `restore/versions.ts` covers only tables of the kind `restore`: none for moves and lines.
- **Restore.** `rt_stock_entry` has the restore kind `guard`, as `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` and `document_renders`; T16CS02b gives `rt_stock_move` and `rt_stock_move_line` the same. So a restore is refused by **the same rule** as with posted invoices:
  `changed_since:<table>` when the live rows differ from those of the restore point. The other side of it holds for both: a tenant that posts every day can be restored in place only to a moment after its last posting. No step corrects anything.
  `rt_stock_balance`, `rt_stock_reorder` and `inventory_warehouses` are `restore`; when the entries are unchanged, so are the balances' quantities.

## Migration numbers

Taken: tenant 1600, 1602, 1603, 1606, 1607, 1601; platform 4179 (was 1605 until 30 December 2026). Free: 1604 (only for a difference of 1602 or 1603 from the recipe) and 1608 to 1619; 1620 is T16I's.

## Protected paths that go in once their file exists

A path in `protect` that git does not know protects nothing. None is missing in the plan now. Add these when the file is committed, then `replan`:

| Step | Path | Exists after |
| --- | --- | --- |
| T16CS15, T16CS16 | `templates/crm/objects/product.json`, `templates/crm/objects/stock_{move,move_line,entry,balance,reorder}.json` (one path each) | T16CS03 |
| T16CS07a | the same without `stock_move.json` | T16CS03 |
| T16CS16 | T15I's `invoice*.json` in the same folder | the merge of `main` with T15I |
| T16CS01b, and later steps that do not protect `packages/db` whole | `packages/db/migrations/tenant/1601_inventory_moves.sql` | T16CS02b |

## Side by side

Two steps may run at the same time when they are in one row. The second builder gets a worktree and a PostgreSQL
cluster of its own. `docs/DECISIONS.md` is the one shared file: lines are appended, never patched.

| Together | Owned files, no overlap |
| --- | --- |
| T16CS06b with T16CS15 | `inventory/{context,preview}.ts`, contract, handler and input files, `isolation/world.ts`, `isolation-inputs/types.ts`, `assistant/rules/inventory.ts`, both catalogs, `billing-stage/matrix.test.ts` · `templates/crm/objects/roles.json`, `crm-template.test.ts`, `packages/config/test`, `matrix/actions-oracle.ts` |
| T16CS01b with T16CS15 or T16CS06b | `packages/records/src/store/{documents,numbering}.ts`, `src/system.ts` and its test · as above |
| T16CS09 with T16CS10 | `inventory/{reorder,post}.ts`, `jobs/index.ts`, `isolation-jobs/inventory.ts`, `assistant/{reactions,index}.ts`, `reactions.test.ts`, frozen files · `inventory/count.ts`, contract, handler and input files, `isolation/world.ts`, `isolation-inputs/types.ts`, `assistant/rules/inventory.ts`, both catalogs, `billing-stage/matrix.test.ts` |
| T16CS12 with T16CS13 | `isolation/**`, `isolation-inputs/**` · `packages/permissions/test/matrix/part-16.test.ts` |
| T16CS16 with T16CS12 or T16CS13 | `roles.json`, `crm-template.test.ts`, `packages/config/test`, `packages/server-admin/test/inventory-upgrade.test.ts` · as above (T16CS13 reads `roles.json`: a new rule there means its suite runs once more) |

Never together: T16CS06b, 07a, 08, 10 and 14 with one another (contract, inputs, assistant rows, catalogs). A repair in `packages/server/src/inventory/` by T16CS12 or T16CS13 goes through the orchestrator, one at a time.
Never beside another step: the full verify, a KPI run, the browser suites, T16CS11, T16CS17 and T16CS21 (they measure time).

## At a merge of `main`

Between two steps, a real merge commit, an independent review (board order 270). `autobuild/ab.mjs` comes from main; `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` stay ours. `fingerprint` in `packages/server/test/isolation/world.ts` is main's whole version plus only our
fixtures and platform tables. `tools/contract-frozen.json` is main's, then `pnpm contract:record`. For each conflict file, lines missing from main's side are explained or put back.

## Fable reviews owed

The spec gives the reviews of T16CS01, T16CS02, T16CS07, T16CS08, T16CS09, T16CS12 and T16CS13 to Fable. They run
on Opus at high. The orchestrator writes one line in `autobuild/FABLE_OWED.md` for each of these plan steps:
**T16CS01a, T16CS01b, T16CS02a, T16CS02b, T16CS07a, T16CS07b, T16CS08, T16CS09, T16CS12, T16CS13**, and for those that change permissions, **T16CS14, T16CS15 and T16CS16**.
The second attempt of a Sonnet step runs on Opus at high.

## Validation warnings, answered

- "the last step should be kind accept": the documents come after the acceptance, as the track's order asks.
- "milestone M1 / M2 has no integrate step": M1 is done and ended with T16CS04b, which ran its suites together; M2 is registry, tables, types, roles, a preview and one measurement. T16CS18 integrates the whole track.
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
11. The spec's acceptance has `verify` inside `accept:run`; here the orchestrator runs it once on a commit before the gate ("The full verify" above), and the gate
    reads the report's line and the fresh results in `docs/acceptance/suites.json`.
12. The design's card index has plain columns; the store sorts `desc nulls last` and closes with `r.id asc`, so the index is
    `entry_date desc nulls last, id desc nulls last` (T16CS02a) and the card sorts by `entry_date desc, id desc` (T16CS17).
13. The spec's `KS4` is taken by `tools/perf/writes.ts`: this track's readings are `T16C-KS1` to `T16C-KS4`.
14. The upgrade test is in `packages/server-admin/test`: `packages/server` may not import the staff API (T16CS16).
15. The design's `lockSystemRowByKey` and `insertSystemRows` send `record.created`; T15D's functions send no event. The callers send one per written row (T16CS07a to T16CS10),
    and `lockSystemRowByKey` answers `created` for it (T16CS01b). The behaviour of the design stays, and stored roll-ups over lines and entries hear of them too.
16. The design has `legal_entity` "not required"; a pattern with `{FY}` needs a required `perFieldId`: `required: true` (T16CS03). The store asks the caller for no system field.
17. The design gives `number` its pattern with the types; it comes in T16CS07a, with the posting that proves it.
18. The design has the header's reason written "when empty": `fillEmpty` of T15DS08, on the draft (T16CS07a).
19. `readChildren` throws above 1,000 rows (the design let it cut): asked first with `readSystemRows` (T16CS07a).
20. The ledger and the balance have no guard trigger (design D12) and required columns: the registry says so (`required`), T15D's test stays exact both ways, no migration is needed for it (T16CS02b).
21. The design's hook `inventory` (4.7) is overruled by part 60: views and operations (T16CS14). Part 60 lists `check` as an operation; it only reads, so it is a view.
22. A receipt line may carry a value of its own (`given_value`): not in the design of part 16, asked by part 54 (above).
