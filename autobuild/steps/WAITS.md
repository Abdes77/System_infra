# T16C: what each step waits for

T16C starts early. This branch has T16V (`@erp/stock`), T12B, T12C, T14C, T14E, T03, T02A, T02B, T07D, T15J and
T15T. It does **not** have T15I (invoices) and, through it, T15D (typed tables, document guards, system rows,
posting numbers, periods), T15K, T12D, T14F, T14N and T14K. State read on 23 December 2026.

**Four steps can be built now: T16CS02a, T16CS06a, T16CS05, T16CS04b.** Every other step waits until the
orchestrator has merged T15D and T15I (T12D, T14F, T14N come with them) into this branch, with an independent review of the
merge. "Source" says where the name was read: **code** = on the track's own branch, **spec** = in its spec or
design only, so the builder compares with the merged code first.

| Step | Touches a missing need | Need | Step and requirement of it, names | Source |
| --- | --- | --- | --- | --- |
| T16CS02a | no: now | | | |
| T16CS06a | no: now | | | |
| T16CS05 | no: now | | | |
| T16CS04a, T16CS04b | no: now | | | |
| T16CS01 | yes | T15D | T15DS03 (Q15.42, Q15.43): `TypedTableDef`, `typedTable`; T15DS05 (Q15.45): `documents.ts`, `SystemCtx`, `insertSystemRows` | spec |
| | | T12D | `actionRule` (`packages/records/src/store/actions.ts`), for `allowsInChange` | code |
| T16CS02b | yes | T15D | T15DS01 (Q15.40): `tenant_fn.document_guard`, `document_line_guard`; T15DS02 (Q15.41): `period_open`, periods table; T15DS03, T15DS04 (Q15.42 to Q15.44): registry, refusals of the store | spec |
| T16CS03 | yes | T15I | T15IS01 (Q15.60): `templates/crm/objects/product.json`, fields `kind`, `unit` | spec |
| | | T15D | T15DS06 (Q15.46): `autoNumber.at: 'post'` | spec |
| | | T14F, T14N | field type `legalEntity`; `{FY}` with `perFieldId` | spec |
| | | T12D | field `tags`, `BUILT_IN_TAGS` with `financial` | code |
| T16CS15 | yes | T15I | T15IS14: role `finance` | spec |
| | | T12D | `actions` on type rules | code |
| T16CS06b | yes | T15D | T15DS03 (Q15.42): `documentTypeOf`, `fieldOfColumn` | spec |
| | | T15I | `product` type, through T16CS03 | spec |
| T16CS07a | yes | T15D | T15DS05 (Q15.45): `lockDocument`, `readChildren`, `writeSystemColumns`, `insertSystemRows`; T15DS06 (Q15.46): `takePostingNumber`; T15DS07 (Q15.47): `assertPeriodOpen` | spec |
| | | T12D | `store.allows(typeId, action, recordId?)` | code |
| | | T15I | T15IS06: the shape of posting in `packages/server/src/invoicing/` | spec |
| T16CS07b | yes | T15D | T15DS05: `insertSystemRows`, `lockDocument`; T12D only through `allowsInChange` of T16CS01 | spec |
| T16CS08 | yes | T15D | T15DS05: `writeSystemColumns` on an operational column of a posted row; T15DS07 | spec |
| T16CS09 | yes | T15D | T15DS05: `writeSystemColumns` | spec |
| T16CS10 | yes | T15D, T12D | through T16CS07b | spec; code |
| T16CS14 | yes | T15I | T15IS13: its hook member, as a model only | spec |
| T16CS16 | yes | T15I | T15IS15: its upgrade test, as a model; T15IS01 | spec |
| T16CS11 | only through its own steps | T15D | T16CS08, T16CS09, T16CS10 | |
| T16CS12 | yes | T15D | T15DS01: `DOCUMENT_PARENT`; T15DS09: `isolation/part-15.test.ts` as a model | spec |
| T16CS13 | yes | T15D, T12D | T15DS04 (Q15.44): `document_posted`; T15DS03 (Q15.43): `invalid_storage`, `invalid_column`; named actions | spec; code |
| T16CS17, T16CS18, T16CS19, T16CS21, T16CS22 | only through their own steps | | T16CS18 also uses `finance.periods.*` (T15DS07) | spec |

Nothing here uses a name of T15K; its merge changes the same lists (table counts, feature keys, isolation inputs):
keep both sides and take the numbers from the tests. T16CS21 also waits for `main` merged into this branch.

## Which spec step became which plan step

| Spec | Plan | Why split |
| --- | --- | --- |
| T16CS02 | T16CS02a (1600, 1602, 1603), T16CS02b (1601, registry); the key went to T16CS04b, the dependency rule to T16CS06a | only 1601 needs T15D's guard functions |
| T16CS04b | T16CS04b (key, group, two warehouse procedures); each `moves.*` procedure comes with its handler in T16CS06b, T16CS07a, T16CS08, T16CS10 | the isolation suite calls every contract procedure |
| T16CS05 | T16CS05 (module), its handlers in T16CS04b | handlers need the contract |
| T16CS06 | T16CS06a (pure amounts), T16CS06b (context, preview) | the arithmetic needs no record type |
| T16CS07 | T16CS07a (posting), T16CS07b (creating moves and lines from code) | two risks, two reviews |
| T16CS20 | none: its K3 comparison and the K4 proof (migrations applied under load) are in T16CS21, after `main` is merged | what is measured is what ships |
| T16CS17 | the same id, right after T16CS15 | it needs only the entry type; a slow card is found early |
| all others | the same id | |

## Side by side

Two steps may run at the same time when they are in one row. The second builder gets a worktree and a PostgreSQL
cluster of its own. `docs/DECISIONS.md` is the one shared file: lines are appended, never patched.

| Together | Owned files, no overlap |
| --- | --- |
| T16CS02a with T16CS06a | `packages/db/**`, `docs/contracts/tenancy.md`, `tools/contract-frozen.json` · `packages/server/src/inventory/plan-input.ts` and its test, `.dependency-cruiser.cjs`, `packages/server/package.json`, `pnpm-lock.yaml` |
| T16CS06a with T16CS05 or T16CS04b | as above · T16CS05: `inventory/warehouses.ts` and its test; T16CS04b: contract, key, handlers, isolation and matrix files, `isolation/world.ts`, `isolation-inputs/types.ts` |
| T16CS06b with T16CS15 | `inventory/{context,preview}.ts`, contract, handler and input files, `isolation/world.ts`, `isolation-inputs/types.ts` · `templates/crm/objects/roles.json`, `crm-template.test.ts`, `packages/config/test/templates` |
| T16CS16 with T16CS07b or T16CS08 | `packages/server-admin/test/inventory-upgrade.test.ts` · `inventory/{post,reverse}.ts`, contract, handler, input, world and frozen files |
| T16CS09 with T16CS10 | `inventory/{reorder,post}.ts`, `jobs/index.ts`, `isolation-jobs/inventory.ts`, frozen files · `inventory/count.ts`, contract, handler and input files, `isolation/world.ts`, `isolation-inputs/types.ts` |
| T16CS12 with T16CS13, or T16CS14 with either | `isolation/**`, `isolation-inputs/**` · `matrix/part-16.test.ts` · `packages/blocks`, `packages/runtime` |

A repair in `packages/server/src/inventory/` by T16CS12 or T16CS13 goes through the orchestrator, one at a time.
**Full `pnpm verify` runs go one at a time, in turn, with the other builder idle**, also when each has its own cluster.
Never beside another step: a KPI run, the browser suites, T16CS11, T16CS17 and T16CS21 (they measure time).

A reviewer runs the "Done when" tests, typecheck, lint and check; a full verify only when it changed product code, with its
result in the review.

## Fable reviews owed

The spec gives the reviews of T16CS01, T16CS02, T16CS07, T16CS08, T16CS09, T16CS12 and T16CS13 to Fable. They run
on Opus at high. The orchestrator writes one line in `autobuild/FABLE_OWED.md` for each of these plan steps:
**T16CS01, T16CS02a, T16CS02b, T16CS07a, T16CS07b, T16CS08, T16CS09, T16CS12, T16CS13.**
The second attempt of a Sonnet step runs on Opus at high.

## Validation warnings, answered

- "the last step should be kind accept": the documents come after the acceptance, as the track's order asks.
- "milestone M1 / M2 has 4 / 5 steps but no integrate step": M1 ends with T16CS04b, which runs its tables, module, contract
  and permission suites together; M2 is tables, types, roles and one measurement, without behaviour of their own. T16CS18 integrates
  the whole track.

## Where spec, design and code differ, and what the briefs do

1. The spec ships six contract procedures before their handlers; the isolation suite calls each: every procedure
   ships with its handler.
2. The design reads the warehouse's settings before the transaction: posting reads them again inside it with a
   shared lock (T16CS07a), `warehouses.set` locks the row for update (T16CS05).
3. The design creates moves and lines "through `ctx.store` in one change"; the store opens its own transaction per write.
   They are system rows, and the person's create rules are proven inside the change (`allowsInChange`, made in T16CS01, used in T16CS07a and T16CS07b).
4. The design reads products through the caller's store inside the transaction: a second connection under load. Read before it, compared inside (T16CS07a).
5. `count.ts` would need to be a fourth system importer; it writes through `post.ts`, the list stays at three (T16CS10).
6. Matrix case 3 wants `FORBIDDEN` for the `warehouse` role outside its units, but the role cannot read such a move:
   `NOT_FOUND`; `FORBIDDEN` is proven with a role that reads all (T16CS13).
7. The role rule names `warehouse` for move lines, which have no such field: link rules through `move`, without a condition; "only while
   draft" comes from the store's `document_posted` and the line guard (T16CS15, proven in T16CS13).
8. `CONFLICT` has no reason in the design: `version`, as `money.*` answers.
9. The spec's screen table names `inventory.warehouse.save` and `inventory.reorder.sync` as procedures: they are
   `inventory.warehouses.set` and a job (T16CS22 reports it).
10. The design's `numbers.ts` is `numbering.ts`; `records.md` has two clauses 6.13, the one on history is meant (T16CS01).
11. The spec's acceptance has `verify` inside `accept:run`; here the builder of T16CS21 runs it once to its end (1,000 to 1,370 s on
    this container) and the gate reads its report line and the fresh results in `docs/acceptance/suites.json`.
12. The design's card index has plain columns; the store sorts `desc nulls last` and closes with `r.id asc`, so the index is
    `entry_date desc nulls last, id desc nulls last` (T16CS02a) and the card sorts by `entry_date desc, id desc` (T16CS17).
13. The spec's `KS4` is taken by `tools/perf/writes.ts`: this track's readings are `T16C-KS1` to `T16C-KS4`.
14. The upgrade test is in `packages/server-admin/test`: `packages/server` may not import the staff API (T16CS16).
