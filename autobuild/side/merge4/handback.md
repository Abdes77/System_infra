# Merge 4 rehearsal: ours c66471da4 (T15IS08 reviewed) + T15D e62ebe79c (state of 25 Dec 08:00 UTC)

Red tests of 06:20 UTC, one line each:
- intake + seed, 2 red: both "timed out in 5000ms" in packages/intake/test/profile-edge.test.ts at load 16; the file alone: 28 passed.
- isolation, 1 red: real, reports.test.ts case 3: our extra job run in beforeAll emptied A's queue before main's counted run; after.py takes our 3 lines out; since then green.

Repeat, in a clean checkout standing on our commit (stops on anything it does not know; commits nothing):
`bash <this folder>/repeat.sh <worktree> <our commit> <T15D commit>` -> tree for these two commits: `1e8c0d3bf50697baa1bd3008a31cdc0fed10a84c` (`git write-tree`; a line in DECISIONS.md carries the day of the run, so another day gives another tree).
resolved-against-theirs.patch: every resolved file as a diff to e62ebe79c, in case the script is of no use.

## Conflicts (24, and 3 more since T15IS08, at the end)
- plan.json, state.json, PLAN_REVIEW.md (SPEC.md): ours. steps/T15DS12.md, T15DS13.md: theirs. kpi.json: theirs (measure again).
- DECISIONS, FINDINGS, FABLE_OWED, OPEN_QUESTIONS, THREAT_MODEL: both, by section. Our merge line 6e2ae8d7 (tenancy.md, merge 3) became a change record, because T15D's f8a7c70f also names 8243824e as a parent.
- ARCHITECTURE: one sentence joined (eighteen values stays, ServicePlace and TaxWarning added). tenancy.md 1.4: main's sentence on migration 3200 plus our two exceptions; merge line d6e83e86.
- features.ts, contract.test.ts, testing.ts, billing/support.ts: main's keys, then finance.tax, finance.periods, invoicing.core.
- schema/tenant.ts (by whole tables), tenant-tables.ts, client-role.extras.json: both. tenant-tables.test.ts: 59 restore, 66 keep, 8 guard, 2 counters, 5 transient, worked out from the manifest.
- tools/seed/index.mjs: both head comments. contract-frozen.json, pnpm-lock.yaml: by their tools.
after.py, two repairs. (1) The import package of main lists every field type of a template and did not know `legalEntity` (our invoice.legal_entity); tools/seed/template-intake.test.ts was red. Added as `orgUnit` is: packages/intake/src/{types,plan,headers}.ts, tools/seed/template-intake.ts, two lines of docs/design/part-40.md, and the type's row in the two test tables that list every type (packages/intake/test/headers.test.ts, plan.test.ts).

## Must be written at the real merge
- autobuild/reports/T15Imerge4.review.md, naming `docs/contracts/tenancy.md` by full path (record of 6e2ae8d7 points there).
- (T15Dmerge4.review.md now stands in T15D's branch.)

## Results
On ee7fc22e (T15D at a36d9255c; the tree above has seven more files, all T15D's): typecheck, lint, check (json-types in it), frozen, validate exit 0. Every file only one side changed equals that side; residual.txt lists the lines both sides reworded.
On the tree of f0f58effb: migrations (our 196, then 15; repeat 0; same schema as from empty); invoicing, finance, crm, country packs, tax: 61 files, 9,947 passed, with no expected tax changed; stored totals over invoices (probes/) 3 passed.
Suites: results.txt by HEAD line; what has no line there was not run.
- db: 2 red, both in migrate/identity.test.ts: they compare the text "…:5432/…" and this cluster stands on 5436 (the same 2 as in merge 3).
- isolation: 76 files, 3,950 passed, so the stricter fingerprint finds our 5 tables (it reads schema tenant from the catalog; no entry by hand is needed, we have no platform table).
- invoicing group on this tree: 61 files, 9,953 passed.
- On bcfc2a70 (without after.py): typecheck, lint, check, frozen, validate 0; records 4,167; api-contract, config, country packs, tax, intake 14,705; permissions 20,170; restore, crm-upgrade, fleet 254 passed.
- tools on bcfc2a70: 38 red in 7 files: one real (after.py), the others name port 5432 in the test. Run again with the port changed: line `port` and `finder` in results.txt.
- On the final tree b861d6bc (with after.py): typecheck, lint, check, frozen, validate 0. Import suites 5,503 passed, 7 red, all "timed out in 5000ms" (edge, profile-edge, xlsx) on a loaded machine: rerun alone is line `intake-red-alone`.
- After T15IS08 is in our head: resolve.py stops on permissions.md and system-importers if main's text of §6 clashes; T15IS08.on-merge4.patch shows the joined text (6.1 and 6.2 ours, 6.3 main's).
- FINAL 05:50 UTC, on b861d6bc: 3 red import files alone 323 passed; tools/seed 393 passed; finder command 84 passed; more (server packs, money, permissions, webhooks, intake ...) 3,411 passed. Port swapped in tests that name 5432: 92 passed, 4 red that depend on the default port or on .env.test itself (files unchanged from T15D).

## With T15IS08 (9874eea6a)
Three more conflicts, each with a rule in resolve.py: permissions.md section 6 (6.1, 6.2 ours, 6.3 main's; the tool writes merge line 9b5d089d), packages/server/test/inbox/kpi.test.ts and inbox/meta/kpi.test.ts (both feature keys). packages/server/src/jobs/index.ts merges without a conflict, both registrations stay.
(2) after.py: packages/server/test/isolation/reports.test.ts merged without a conflict and was red: both sides run A's waiting jobs in beforeAll, ours before main's, so main's `ran > 0` saw 0. Our 3 lines go; main's run also checks what the jobs did to B and C.

On 9874eea6a + e62ebe79c: typecheck, lint, check, frozen, validate 0. packages/intake + tools/seed 3,882 passed, 2 timeouts at load 16, that file alone 28 passed. invoicing group 9,984 passed. permissions/test/contract 831 passed. inbox kpi, assistant-files attacks, totals, jobs 83 passed. isolation 3,950 passed, 1 red = repair (2); after it reports + jobs 78 passed. more 3,410 passed, 1 timeout (ai-map-request), alone 49 passed.

On c66471da4 + e62ebe79c (the commits of the real merge 350d17ba0): typecheck, lint, check, frozen, validate 0; invoicing group 9,986 passed.

## Not proven
- No full pnpm verify, no browser suites, no K3/KPI measurement on the merged tree; packages/server as a whole, packages/blocks, apps and the other packages only by typecheck, lint, check.
- db, records, permissions as a whole, upgrade, restore and tools ran before T15IS08 joined, not again. The stored-totals probe too.
- 4 tests of tools and db that need port 5432 (default port, text of .env.test) cannot pass on 5436; run them on the main cluster.
- The isolation group on the final head: complete only on 9874eea6a (3,950 passed, the 1 red repaired and green alone); on c66471da4 stopped before its end.
- `frozen --reviewed`: needs the real commit and autobuild/reports/T15Imerge4.review.md; no independent review of this merge yet.
- Our tax engine passes no servicePlace and drops `warnings` (T15IS16b): a service to a consumer in another member state gets the seller's rate, main's new default.

## Merge 5 (main 8bd90d915 or later)
Not tried; from reading resolve.py only.
1. repeat.sh: MERGE_HEAD is main, so the case for autobuild/steps/T15D* and the ours-list (plan, state, SPEC, PLAN_REVIEW) must be looked at again; more than one merge base stops it.
2. resolve.py: keep the general part (sections, hunks, three, union, the proof at the end). Drop or renew the rules of this merge: change record of 6e2ae8d7, tenancy.md 1.4, permissions.md 6, the two inbox kpi tests, feature keys. Each asserts its text and stops, it does not guess.
3. after.py: empty it (its repairs are in 350d17ba0). Then look for silent double fixes as in reports.test.ts, and at our reads that page through the record store.
