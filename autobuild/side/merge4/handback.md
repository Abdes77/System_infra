# Merge 4 rehearsal: ours 9fe5e11b2 + T15D a36d9255c (state of 25 Dec 01:40 UTC)

Repeat, in a clean checkout standing on our commit (stops on anything it does not know; commits nothing):
`bash <this folder>/repeat.sh <worktree> <our commit> <T15D commit>` -> tree for these two commits: `ee7fc22e0de47ec5b0a4d0009970c43b112d1105` (`git write-tree`; a line in DECISIONS.md carries the day of the run, so another day gives another tree).
resolved-against-theirs.patch: every resolved file as a diff to a36d9255c, in case the script is of no use.

## Conflicts (24)
- plan.json, state.json, PLAN_REVIEW.md (SPEC.md): ours. steps/T15DS12.md, T15DS13.md: theirs. kpi.json: theirs (measure again).
- DECISIONS, FINDINGS, FABLE_OWED, OPEN_QUESTIONS, THREAT_MODEL: both, by section. Our merge line 6e2ae8d7 (tenancy.md, merge 3) became a change record, because T15D's f8a7c70f also names 8243824e as a parent.
- ARCHITECTURE: one sentence joined (eighteen values stays, ServicePlace and TaxWarning added). tenancy.md 1.4: main's sentence on migration 3200 plus our two exceptions; merge line d6e83e86.
- features.ts, contract.test.ts, testing.ts, billing/support.ts: main's keys, then finance.tax, finance.periods, invoicing.core.
- schema/tenant.ts (by whole tables), tenant-tables.ts, client-role.extras.json: both. tenant-tables.test.ts: 59 restore, 66 keep, 8 guard, 2 counters, 5 transient, worked out from the manifest.
- tools/seed/index.mjs: both head comments. contract-frozen.json, pnpm-lock.yaml: by their tools.
No after.py: nothing in our code needed a repair so far.

## Must be written at the real merge
- autobuild/reports/T15Imerge4.review.md, naming `docs/contracts/tenancy.md` by full path (record of 6e2ae8d7 points there).
- T15D's own autobuild/reports/T15Dmerge4.review.md does not exist yet; `frozen --reviewed` asks for it.

## Patches
t15i-side-T15IS08.patch does not apply plainly (permissions.md, jobs/index.ts, contract-frozen.json). T15IS08.on-merge4.patch is the same change on the merged tree and fits; its code is not run yet.

## Results
On this tree: typecheck, lint, check (json-types in it), frozen, validate exit 0. Every file only one side changed equals that side; residual.txt lists the lines both sides reworded.
On the tree of f0f58effb: migrations (our 196, then 15; repeat 0; same schema as from empty); invoicing, finance, crm, country packs, tax: 61 files, 9,947 passed, with no expected tax changed; stored totals over invoices (probes/) 3 passed.
Suites on this tree: results.txt after "HEAD 9fe5e11b2"; what has no line there was not run.
- db: 2 red, both in migrate/identity.test.ts: they compare the text "…:5432/…" and this cluster stands on 5436 (the same 2 as in merge 3).
- isolation: 76 files, 3,950 passed, so the stricter fingerprint finds our 5 tables (it reads schema tenant from the catalog; no entry by hand is needed, we have no platform table).
- invoicing group on this tree: 61 files, 9,953 passed.
