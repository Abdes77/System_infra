# Merge 4 rehearsal: ours 9fe5e11b2 + T15D e62ebe79c (state of 25 Dec 02:30 UTC)

Repeat, in a clean checkout standing on our commit (stops on anything it does not know; commits nothing):
`bash <this folder>/repeat.sh <worktree> <our commit> <T15D commit>` -> tree for these two commits: `b861d6bc613dc14c767468bdee9f40c49208dd7b` (`git write-tree`; a line in DECISIONS.md carries the day of the run, so another day gives another tree).
resolved-against-theirs.patch: every resolved file as a diff to e62ebe79c, in case the script is of no use.

## Conflicts (24)
- plan.json, state.json, PLAN_REVIEW.md (SPEC.md): ours. steps/T15DS12.md, T15DS13.md: theirs. kpi.json: theirs (measure again).
- DECISIONS, FINDINGS, FABLE_OWED, OPEN_QUESTIONS, THREAT_MODEL: both, by section. Our merge line 6e2ae8d7 (tenancy.md, merge 3) became a change record, because T15D's f8a7c70f also names 8243824e as a parent.
- ARCHITECTURE: one sentence joined (eighteen values stays, ServicePlace and TaxWarning added). tenancy.md 1.4: main's sentence on migration 3200 plus our two exceptions; merge line d6e83e86.
- features.ts, contract.test.ts, testing.ts, billing/support.ts: main's keys, then finance.tax, finance.periods, invoicing.core.
- schema/tenant.ts (by whole tables), tenant-tables.ts, client-role.extras.json: both. tenant-tables.test.ts: 59 restore, 66 keep, 8 guard, 2 counters, 5 transient, worked out from the manifest.
- tools/seed/index.mjs: both head comments. contract-frozen.json, pnpm-lock.yaml: by their tools.
after.py, one repair: the import package of main lists every field type of a template and did not know `legalEntity` (our invoice.legal_entity); tools/seed/template-intake.test.ts was red. Added as `orgUnit` is: packages/intake/src/{types,plan,headers}.ts, tools/seed/template-intake.ts, two lines of docs/design/part-40.md, and the type's row in the two test tables that list every type (packages/intake/test/headers.test.ts, plan.test.ts).

## Must be written at the real merge
- autobuild/reports/T15Imerge4.review.md, naming `docs/contracts/tenancy.md` by full path (record of 6e2ae8d7 points there).
- (T15Dmerge4.review.md now stands in T15D's branch.)

## Patches
t15i-side-T15IS08.patch does not apply plainly (permissions.md, jobs/index.ts, contract-frozen.json). T15IS08.on-merge4.patch is the same change on the merged tree and fits; its code is not run yet.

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

## With T15IS08 (rehearsed 05:55 UTC on a detached snapshot of the main checkout's working files, f6dba419b)
repeat.sh works there too; three more conflicts, each with a rule in resolve.py: permissions.md §6 (6.1, 6.2 ours, 6.3 main's; the tool writes merge line 9b5d089d), packages/server/test/inbox/kpi.test.ts and inbox/meta/kpi.test.ts (both feature keys). T15IS08.on-merge4.patch is then not needed.
Checks on it: results.txt after "WITH T15IS08".
