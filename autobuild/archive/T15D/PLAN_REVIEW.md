# Plan review of track T15D

`node autobuild/ab.mjs validate`: valid, 0 errors, 2 warnings, both meant: the last step is `docs` (as in T14F and T14N: it writes down what acceptance measured), and milestone M3 has no `integrate` step (S11 in
M4 joins the pieces; a separate step would only add a full verify). `S01` to `S14` are the briefs `autobuild/steps/T15DS01.md` to `T15DS14.md`; "script" is `autobuild/steps/t15d-checks.mjs`; "the need" is
T14F with T14N, on `origin/claude/final-build-t14n`. Rounds 1 (critics A, B, C) and 2 of the review are applied; each finding has its line below.

## Rules for the track session

The track session merges the need. No brief waits for it or reports BLOCKED for it; `waits` in the gate is a guard only.

### Order

S01, S02, S03, S04, S05 (`nothing open`), **merge 1**, S06, S07, S08, S09, S10, **merge 3** (main f1fd90d20, which holds T14F and T14N whole; merge 2 is in merge 1), S08b (writes of many rows and `service_place`, asked by track T15I and the chain session on 24 December), S11, S12, **merge 4** (main 2e056ed73), S13, S14.

One step at a time. **Side by side is dropped:** S05 calls `documentStatus`, which S04 builds, so it follows S04. S03 with S04 alone would save little and cost a worktree, a patch and a second set of rules; they have no dependency on each other if the track session ever needs it.

### Before the start

Nothing. The rows `| T15D-start | K3 |` and `| T15D-start | K6 |` that `measure` reads are committed (ba64dca9b).

### Full verify and K1

The script's `verify` and `k1` wait until no other vitest runs on this machine (at most 30 minutes), then prune the closed test tenants (`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`). Checked before use: it deletes only tenants already closed for more than 5 minutes, with their rows, job rows and local files, only in the four local test databases (`erp_test`, `erp_test_platform`, `erp_test_tenant`, `erp_test_tenant_b`);
its guard refuses another host or database, a production setting and a file bucket. K1, K2, `test:legacy`, K3, K4, K6 and a full verify never run beside other tests.

### When to merge the need

Only while no agent is running and no step is issued.

1. **Merge 1, before S06.** Run `node autobuild/ab.mjs pause "merge T14N"` before the gate of the review of S05. `gate` still judges and closes that step and prints `paused` in place of the next step. Merge the head of `origin/claude/final-build-t14n` (today 9e3ecdf78: T14F complete with its reviews and main 7cdb25467, T14NS01 with its review), run the commands below, `node autobuild/ab.mjs resume`, `next`.
2. **Merge 2, before S12**, the same way before the gate of the review of S11: T14NS02 (with later T14N steps when they are there). If T14NS02 is ready before, take it at any pause: nothing before S12 needs it. If it is not ready then, the run stays paused. Never issue a step to see whether the guard passes.
3. **Merge 3, before S13**: the head of the need again if it moved, and `main` if T14F or T14N is merged there. Then S13 needs its own full verify, whose builder does it by itself (`verified` says so).

**How.** `git fetch origin claude/final-build-t14n`, `git merge --no-ff --no-commit origin/claude/final-build-t14n` (never a squash: `waits` reads the commit subjects). Conflicts today (`git merge-tree`): PLAN_REVIEW.md, SPEC.md, plan.json, kpi.json, DECISIONS, KPI_LOG; after S04 expect also docs/contracts/records.md, docs/contracts/configuration.md, packages/records/src/model/schema.ts and tools/contract-frozen.json.

| Files | Rule |
| --- | --- |
| `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` | our side, always (`git checkout HEAD -- <file>`); their `state.json` would corrupt this run |
| `autobuild/steps/T14*`, `t14*-checks.mjs`, `autobuild/reports/T14*` | theirs, unchanged |
| `docs/DECISIONS.md` | both sides: their lines under their headings first, our section last |
| `autobuild/FABLE_OWED.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`, `autobuild/UI_DEFERRED.md`, `autobuild/FINDINGS.md`, `docs/HUMAN_TODO.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/HOWTO.md` | both sides, theirs first |
| `autobuild/kpi.json`, `docs/acceptance/*` | theirs, except KPIs measured later on this branch; S13 measures all of them again |
| `docs/contracts/records.md` | both sides by meaning, clause by clause: §3.1, §3.2 and §6.8 theirs (tokens, `legalEntity`), §1.2, §1.5 and the words S04 added to §3.2 ours |
| `docs/contracts/configuration.md` | both sides: §4.2 the sentence of S04 ours, the rest theirs |
| `tools/contract-frozen.json` | either side, then `pnpm contract:record`; add the `merge of:` lines it prints |
| `packages/records/src/model/schema.ts` | both: `patternSound` theirs, the `table` rules of `schemaIssues` ours |
| `packages/config/src/format/stack.ts`, `packages/records/src/formula/plans.ts` (S04), if they conflict | both by meaning: our layer rule in `entryIssues`, our rule for document and line tables; their other lines |
| lists of feature keys (features.ts, api-contract test/contract.test.ts with its title, server testing.ts, billing/support.ts) | both; `money.numbering` where they put it (after `money.currencies`), `finance.periods` last |
| `pnpm-lock.yaml`, `packages/records/package.json` | theirs (this track adds no dependency), then `pnpm install --frozen-lockfile` |
| other code and tests | both sides by meaning; a conflict in packages/records, packages/db or packages/server/src/money is a change to isolation or permissions and gets an independent review of its own |

**After.** `pnpm install --frozen-lockfile`; `pg_ctlcluster 16 main start`; `pnpm db:migrate`; `node tools/checks/frozen.mjs`; `node autobuild/steps/t15d-checks.mjs surface`; `… quick`; `node autobuild/ab.mjs validate`; `pnpm test packages/records/test/documents packages/records/test/entity-field packages/records/test/store packages/server/test/money packages/server/test/finance packages/api-contract packages/config/test`.
Then commit and push; after the commit `… waits T14FS05+review T14NS01+review` (merge 2 and 3: with `T14NS02` added). `.tmp-k3.log` and `.tmp-k6.log` are never committed.

**If merged code differs from a brief** (a renamed function, another place of `raiseCounter`): the merged name wins and the behaviour of the design stays; tell the builder in one sentence.

**Fable.** No step or review of this track runs on Fable: the start order of the session puts every review on Opus. S11 writes one row in `autobuild/FABLE_OWED.md` for the whole track; put it into the ready message.

**K1 over its cap.** When the S13 report has a line `K1 over its cap:`, pass it on word for word in the ready message, as missed.

## The gate form

- `quick` starts typecheck, lint and check side by side. Checked in tools/verify.mjs, tools/verify-run.mjs, the 38 scripts of tools/checks/index.json and what they start: **safe**. typecheck writes only turbo's cache (`.turbo`, ignored by git and by the linter), lint only reads, `check` writes only in temporary folders, and its one server
  (deploy-build) takes a free port and a scratch database of its own. `verify-selftest.mjs`, which plants files in the tree, is not in that index. One thing is shared: every `verify.mjs --only` empties `.tmp/verify` and runs `ensure`. None of the three uses that folder; `ensure` runs once alone first and has nothing left to do when the three start. `quick` must never
  run beside the full verify, whose tests write their report into `.tmp/verify`. **The real `quick` was run by the chain session: all three exit 0 in 97 s, tree clean.**
- `cases` runs all test paths of a gate in **one** vitest run with ERP_CONTRACT=1 and counts the titles per named file from its report. A named file allows no skipped case; under the `--with` paths a failure fails the gate and each path must have run a file.
- `test:contract:indexed`, `test:legacy`, K2 and K1 stay calls of their own. K3, K4 and K6 run alone in S13.

### Test paths before and after (findings C5, C6)

Every path of the first plan is still run in the gate of a step that changes the same code. `tools/contract-pending.json` is `[]`, so `test` and `test:contract` ran the same tests.

| Step (old) | Before | Now, in one `cases` run |
| --- | --- | --- |
| S01 (01), S02 (02) | the step's two files with `cases`, one run each; `pnpm test packages/db packages/server-admin/test/restore packages/server/test/isolation/tables.test.ts` | the two files, `--with` the same three paths |
| S03 (03) | periods.test.ts; `pnpm test packages/api-contract packages/server/test/billing packages/server/test/billing-stage packages/server/test/isolation/procedures.test.ts packages/config/test` | periods.test.ts, `--with` the same five |
| S04 (05) | four files; `pnpm test` of records/test/{documents,rollup,via,model}, packages/config, tools/perf/test, tools/documents; `test:contract` of records, config and server-admin test/contract | five files (formulas.test.ts new), `--with` all of these and records/test/formula |
| S05 (04) | renders.test.ts; `pnpm test packages/server/test/files packages/server/test/print packages/server/test/finance` | renders.test.ts, `--with` the same three |
| S06, S07 (06) | two files; `pnpm test packages/records packages/server/test/record-jobs packages/server/test/csv`; `test:contract packages/records/test/contract`; `test:contract:indexed`; `test:legacy` | S06: store-writes.test.ts, `--with` the same three. S07: background-writes.test.ts, `--with packages/records packages/server/test/record-jobs packages/server/test/background`. Both: `test:contract:indexed`, `test:legacy` |
| S08 (07) | system-writes.test.ts; `pnpm test packages/records packages/permissions/test` | the same, one run |
| S09 (08) | two files; `pnpm test packages/records packages/config packages/api-contract packages/server/test/record-jobs`; `test:legacy` | the same, one run; `test:legacy` |
| S10 (09) | two files; K2, K1 | the two in one run; K2, K1 |
| S11, S12 (10) | two files; `pnpm test packages/server/test/finance packages/server/test/money packages/records/test/documents packages/db/test/documents`; `test:legacy`; K2, K1 | S11: documents-flow.test.ts, `--with` the same four; `test:legacy`, K2, K1. S12: gap-free.test.ts, `--with packages/server/test/finance packages/server/test/money packages/records/test/numbering packages/records/test/store packages/records/test/documents` |

numbers.test.ts (KD2) is run three times alone by its builder, as before. Every builder also runs the full `pnpm verify`.

## Steps of the spec's outline that were merged or split, and why

- Old S08's migration and factories go into S02: the four tables share the same lists.
- Old S03 and S11 (registry; check of existing configuration): the tool is small and calls the rule; the reviewer of the rule judges it best.
- Old S09 and S10 (K1 and K2 cases): the same light tenants and the same knowledge; one verify and one review less.
- Old S12, S13 and S15 (integration, harden, threat model): the reviewer who sees the whole flow is the one to check the repairs and each sentence of the threat model against its test.
- Old S14 and S16 (speed and upgrade; acceptance): both only measure, on the same source tree.
- **Split in round 1:** the store path (S06) and the background writes (S07) have files, tests and failures of their own; `gap_free` (S12) is the only build step that needs T14NS02, so the flow (S11) does not wait for it.
- Kept apart, because each is judged alone: guards (S01), tables with the attacks (S02), system writes (S08), numbers under concurrency (S09).

17 steps became 14. Every requirement Q15.40 to Q15.52 and every KPI has a step (`autobuild/plan.json`). Models: 11 steps opus high, 3 sonnet medium (S05, S13, S14); every review opus high; S13 has none.

## Findings of round 1

Steps are named by their new number. Each was checked against the code.

- **A1** applied: only a template brings a type on a `mapAll` table (`entryIssues`, `invalid_storage`); K2 case 3 also on a tenant without the template (S04, S10). No known limit stays.
- **A2** applied: document, then line, in the store, background, system and fill writes, with forced two-connection tests (S06 `document locks=5`, S07 `background locks=2`).
- **A3** applied: the `found` query leaves fixed rows out; test with more posted rows than `limit` (S07).
- **A4** applied: the parent field is a `reference` with `onDelete: 'cascade'`, else `invalid_column` (S04; told to T15I).
- **A5** applied: `autoNumber` without `at: 'post'` on a system field is `invalid_setting` (S09).
- **A6** applied: the fill leaves out lines of a document that is no draft; a guard's refusal is a skip (S09).
- **A7** applied: system writes compute the stored formulas (S08). The rule taken for the rest, the smallest that is sound: `stored: true` is refused on document and line tables, and a formula that reads an operational field is computed when read (S04).
- **A8** applied through `fillEmpty`: only empty fields, never date, company or parent (S08).
- **A9** applied: `optional` columns in the registry (S04, HOWTO in S14).
- **A10** applied: `not_posted` through `documentStatus` of S04; S05 therefore follows S04; K1 case 7 is a refusal (S10).
- **A11** applied: `number_taken` (S06; proven at posting in S09).
- **B1** applied by dropping side by side.
- **B2** applied: `tenant_id` is answered 42501 by row security; KD1 names it and the free columns as exceptions (S01, S02).
- **B3** moot: no step is built in a worktree, so the paragraph is not in the briefs.
- **B4** applied (= A5).
- **B5** applied in the script: `verify` and `k1` start only when no other vitest runs.
- **B6** applied: the names of the partitions' primary keys, `id taken=3` on two json layouts and `rt_invoice` (S06).
- **B7** applied: `--least 1` in the gate; the `test` target is dropped from "Done when" (S04).
- **B8** applied: `surface` skips `*.test.ts` for environment reads.
- **B9** applied: the access tests of S05 use a small json type.
- **C1** applied in part: no `fable` in this track (the session's start order; `autobuild/CHAIN_C.md` difference 4). The ten owed rows became one, written by S11 and held by one `owed` check; the numbers step is not in it; SPEC correction 14 says it as it is.
- **C2** applied: signature settled with the caller's `TypePolicy`; S05 is sonnet medium, review opus high.
- **C3** applied: prune before each full verify (what the tool deletes: above).
- **C4** applied: prune, then K1 first in S13.
- **C5**, **C6** applied: table above.
- **C7** **not applied**: database and concurrency tests beside typecheck under full load make tests with a time limit less reliable. `quick` and the tests stay one after the other.
- **C8** applied: `gap_free` is S12, after the flow.
- **C9** applied: S06 and S07.
- **C10** applied: the reviewer of S11 reads `git log --first-parent --no-merges -p 73dab2b50..HEAD -- <paths>`.
- **C11** applied: `frozen.mjs --reviewed` and the typed check stand right after `verified`.
- **C12** applied: `Open point:` lines in every review report; later steps read only those.
- **C13** applied: headings and one `grep -n` per file in S14.

### Requests of T15I and T17O

All four are taken; none needs a "not taken" line in docs/DECISIONS.md.

1. **Posting fills empty user fields:** `fillEmpty: true` of `writeSystemColumns`: header fields, and an empty `tax_code` on a line while its document is a draft; a set value is never overwritten; without the option refused (S08 `system write=12`; S11 `flow posting=2`).
2. **Line edit against posting:** create, update and remove lock the document first (S06 `document locks=5`, two connections for each of the three writes).
3. **Period lock against a posting in flight:** `assertPeriodOpen` takes the company row itself, `for key share`; `lockPeriod` takes it `for update`; works with no lock row; postings of one company do not wait for each other there (S03 `periods race=6`, counted by `cases`).
4. **Restore:** the owner's early return covers insert, update and delete in all three guards (S01 `guard owner=4`); `restore_swap` with a posted and a reversed invoice, lines, tax rows, a render and a month lock over their dates (S02 `invoice restore=3`).

## Findings of round 2

Checked against the code of the need (9e3ecdf78; T14NS02 is not there yet, so finding 3 is checked against its brief). S01 was being built meanwhile: nothing in it changes.

- **1** applied: on a document table a formula over `updated_at` or `updated_by` is computed when read (S04 `registry formulas=5`, SPEC correction 18).
- **2** applied: `status` moves to the formulas computed when read; `posted_at` takes its place among the stored ones (S08).
- **3** applied with another rule. The critic's (refuse when a document carries the counter's last number) fails twice: a raise that was too small leaves last and next number both used, so the company cannot post and the next raise is refused; and a changed text (`INV-` to `RE-`, raise, back) opens a gap. Taken: a raise is free while no document stands in the scope, and later may only skip numbers that a document already carries (S12 `gap free=12`, SPEC correction 25). For that the counter of `at: 'post'` goes only by the document's own company and date (S09 `posting setting=8`, `posting number=7`). Price: a series per kind of document is not possible.
- **4** applied: the case locks the currency in a committed change first; the brief says where first postings wait (S03).
- **5** applied: the last lock of a line carries the read rule again and is `state.raw` (S06 `document locks=5`).
- **6** applied: several documents are locked first, in id order (S07, S08, the recipe of S14, the T15I list of S13, SPEC correction 16).
- **7** applied: checks on one column are named `<table>_<column>_check` in 1512 (S02 `invoice tables=6`) and become `unknown_option` or `invalid_format` at the field (S06 `document refusal=8`, SPEC correction 26).

## Checked by the planner

- Run in this checkout or a scratch clone with the need merged by a stand-in merge (no database): `surface`, `waits`, `owed`, `lines`, `record`, `docs` and every usage error; `surface`, `waits`, `owed` and `lines` with passing and failing input, `record` and `docs` only failing.
- Run with stand-ins for `pnpm` and `pgrep`: `verify` (waits, prunes, a failing prune is no condition), `verified`, `cases` (enough, too few, a skipped case in a named file, a failure and an empty path under `--with`).
- Not run: the real prune, `verify` and `cases` against the database, `titles`, `k1`, `measure`, `acceptance`.

## Added after the review

- T15I asked (23 December 2026) for the tax code a line was posted with. Taken: `posted_tax_code`, a system column of `rt_invoice_line`, migration 1514 in T15DS04, beside the registry that must agree with the trigger. The repair file, if one is needed, is now 1515.
