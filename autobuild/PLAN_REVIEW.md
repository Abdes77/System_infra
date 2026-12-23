# Plan review of track T15D

`node autobuild/ab.mjs validate`: valid, 0 errors, 2 warnings, both meant: the last step is `docs` (as in T14F and T14N: it writes down what acceptance measured), and milestone M3 has no `integrate` step (T15DS10 in
M4 joins the pieces; a separate step would only add a full verify). `S01` to `S12` are the briefs `autobuild/steps/T15DS01.md` to `T15DS12.md`; "script" is `autobuild/steps/t15d-checks.mjs`; "the need" is
T14F with T14N, on `origin/claude/final-build-t14n`.

## Rules for the track session

The track session merges the need. No brief waits for it or reports BLOCKED for it; `waits` in the gate is a guard only.

### Order

S01, S02, then S03, S04 and S05 (`nothing open`), **merge 1**, S06, S07, S08, S09, **merge 2** (T14NS02), S10, **merge 3** (what else is ready, and `main`), S11, S12.

### Before the start

Commit the start readings (docs/KPI_LOG.md, autobuild/kpi.json) with the plan. `measure` needs the rows `| T15D-start | K3 |` and `| T15D-start | K6 |`; both are in the file in the working tree, not yet committed.

### Two builders side by side: S03, S04 and S05

Each depends on S02 only and the paths are disjoint. S02 has already put the tables of all three into every shared list, so none of them touches packages/db. At most two at a time on this machine (4 CPUs); S03 with S04 first.

| Step | Owns, besides its reports |
| --- | --- |
| S03 | packages/server/src/finance/periods.ts; packages/server/src/procedures/finance.ts, procedures/index.ts; packages/server/src/testing.ts; packages/server/test/finance/periods.test.ts, isolation-inputs/finance.ts, billing-stage/matrix.test.ts, billing/support.ts; packages/api-contract/src/contract/finance.ts, contract/index.ts, schemas/finance.ts, schemas/index.ts, test/contract.test.ts; packages/config/src/features.ts; docs/ARCHITECTURE.md (one row of section 10); what `pnpm contract:export` writes |
| S04 | packages/server/src/finance/renders.ts; packages/server/test/finance/renders.test.ts |
| S05 | packages/records/src/model/typed-tables.ts, typed-tables/, model/schema.ts, model/index.ts, src/index.ts; packages/records/test/documents/; packages/config/test/typed-tables.test.ts, test/contract/format.test.ts; packages/server-admin/test/contract/templates.test.ts; tools/documents/; docs/contracts/records.md; tools/contract-frozen.json |

Shared: docs/DECISIONS.md and autobuild/FABLE_OWED.md belong to the step that `ab.mjs` has issued. The other builder writes its lines in its report under `Decisions to append:`; they are appended when its step is issued.

1. `ab.mjs next` issues one step; its builder works in this checkout. For the other: `git worktree add ../t15d-side HEAD`, `pnpm install --frozen-lockfile --offline` there, and a builder on the step's model with its brief and the sentence "You work in <path>; run no full verify, no K1, K2 or `test:legacy`; run no database test while
   `pgrep -f 't15d-checks.mjs verify'` finds a run; leave the `Verify:` line open". Both use the same local databases, whose migrations are the same after S02.
2. When the first step is closed and `next` issues the second: bring the worktree's change in as a patch (`git -C ../t15d-side add -A; git -C ../t15d-side diff --cached --binary | git apply --index`), **never as a merge commit**: the script reads only first-parent commits without merges and would not see the step's paths. Then its builder finishes in this checkout:
   the lines to append, one full verify, the report. Remove the worktree with `git worktree remove`.
3. If the patch does not apply or a check fails because of the other step, the builder in this checkout repairs it. No review is saved: each step has its own.

A full verify, K1, K2, `test:legacy`, K3, K4 and K6 never run beside another builder's database tests.

### When to merge the need

Only while no agent is running and no step is issued.

1. **Merge 1, before S06.** Run `node autobuild/ab.mjs pause "merge T14N"` before the gate of the review of the last of S03, S04 and S05. `gate` still judges and closes that step and prints `paused` in place of the next step. Merge the head of `origin/claude/final-build-t14n` (today a3d1a4647: T14F to T14FS04 and T14NS01), run the commands below, `node autobuild/ab.mjs resume`, `next`.
   If the review of T14NS01 is not on it yet, merge anyway; the review arrives with merge 2, and the gate of S10 asks for it.
2. **Merge 2, before S10**, the same way before the gate of S09's review: T14NS02 (with T14NS03 and the last T14F steps when they are there). If T14NS02 is not ready, the run stays paused. Never issue a step to see whether the guard passes.
3. **Merge 3, before S11**: the head of the need again if it moved, and `main` if T14F or T14N is merged there. Then S11 needs its own full verify, whose builder does it by itself (`verified` says so).

**How.** `git fetch origin claude/final-build-t14n`, `git merge --no-ff --no-commit origin/claude/final-build-t14n` (never a squash: `waits` reads the commit subjects). Conflicts today (`git merge-tree`): FABLE_OWED, kpi.json, DECISIONS, KPI_LOG; after the plan is committed also the files of the first row, after S05 docs/contracts/records.md and packages/records/src/model/schema.ts.

| Files | Rule |
| --- | --- |
| `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` | our side, always (`git checkout HEAD -- <file>`); their `state.json` would corrupt this run |
| `autobuild/steps/T14*`, `t14*-checks.mjs`, `autobuild/reports/T14*` | theirs, unchanged |
| `docs/DECISIONS.md` | both sides: their lines under their headings first, our section last |
| `autobuild/FABLE_OWED.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`, `autobuild/UI_DEFERRED.md`, `autobuild/FINDINGS.md`, `docs/HUMAN_TODO.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/HOWTO.md` | both sides, theirs first |
| `autobuild/kpi.json`, `docs/acceptance/*` | theirs, except KPIs measured later on this branch; S11 measures all of them again |
| `docs/contracts/records.md` | both sides by meaning, clause by clause: §3.1, §3.2 and §6.8 theirs (tokens, `legalEntity`), §1.2, §1.5 and the words S05 added to §3.2 ours |
| `tools/contract-frozen.json` | either side, then `pnpm contract:record`; add the `merge of:` lines it prints |
| `packages/records/src/model/schema.ts` | both: `patternSound` theirs, the `table` rules of `schemaIssues` ours |
| lists of feature keys (features.ts, api-contract test/contract.test.ts with its title, server testing.ts, billing/support.ts) | both; `money.numbering` where they put it (after `money.currencies`), `finance.periods` last |
| `pnpm-lock.yaml`, `packages/records/package.json` | theirs (this track adds no dependency), then `pnpm install --frozen-lockfile` |
| other code and tests | both sides by meaning; a conflict in packages/records, packages/db or packages/server/src/money is a change to isolation or permissions and gets an independent review of its own |

**After.** `pnpm install --frozen-lockfile`; `pg_ctlcluster 16 main start`; `pnpm db:migrate`; `node tools/checks/frozen.mjs`; `node autobuild/steps/t15d-checks.mjs surface`; `… quick`; `node autobuild/ab.mjs validate`; `pnpm test packages/records/test/documents packages/records/test/entity-field packages/records/test/store packages/server/test/money packages/server/test/finance packages/api-contract packages/config/test`.
Then commit and push; after the commit `… waits T14FS04 T14NS01` (merge 2: `… waits T14NS02`). `.tmp-k3.log` and `.tmp-k6.log` are never committed.

**If merged code differs from a brief** (a renamed function, another place of `raiseCounter`): the merged name wins and the behaviour of the design stays; tell the builder in one sentence.

**K1 over its cap.** When the S11 report has a line `K1 over its cap:`, pass it on word for word in the ready message, as missed.

## The gate form

- `quick` starts typecheck, lint and check side by side. Checked in tools/verify.mjs, tools/verify-run.mjs, the 38 scripts of tools/checks/index.json and what they start: **safe**. typecheck writes only turbo's cache (`.turbo`, ignored by git and by the linter), lint only reads, `check` writes only in temporary folders, and its one server
  (deploy-build) takes a free port and a scratch database of its own. `verify-selftest.mjs`, which plants files in the tree, is not in that index. One thing is shared: every `verify.mjs --only` empties `.tmp/verify` and runs `ensure`. None of the three uses that folder; `ensure` runs once alone first and has nothing left to do when the three start. `quick` must never
  run beside the full verify, whose tests write their report into `.tmp/verify`. The logic was tested with a stand-in for tools/verify.mjs (all pass, one fails, `ensure` fails), not with the real phases, because a speed measurement was running.
- The test paths of a gate are one `pnpm test` call each. K3, K4 and K6 run alone in S11.

## Steps of the spec's outline that were merged, and why

- Old S08's migration and factories go into S02: the four tables share the same lists, and only then can S03, S04 and S05 run side by side.
- Old S03 and S11 (registry; check of existing configuration): the tool is 60 lines that call the rule; the reviewer of the rule judges it best.
- Old S09 and S10 (K1 and K2 cases): the same light tenants and the same knowledge; one verify and one review less.
- Old S12, S13 and S15 (integration, harden, threat model): the reviewer who sees the whole flow is the one to check the repairs and each sentence of the threat model against its test.
- Old S14 and S16 (speed and upgrade; acceptance): both only measure, on the same source tree.
- Kept apart, because each is judged alone: guards (S01), tables with the attacks (S02), store writes (S06), system writes (S07), numbers under concurrency (S08).

17 steps became 12. Every requirement Q15.40 to Q15.52 and every KPI has a step (`autobuild/plan.json`).

## Checked by the planner

- `surface`, `waits`, `owed`, `lines`, `record`, `verified`, `docs`, usage errors: run, with passing and failing input, in this checkout or a scratch clone with the need merged. Not run: `verify`, `cases`, `titles`, `k1`, `measure`, `acceptance` (they need the database or readings; unchanged from T14N's script but for names, step ids and K4).
- No critic has read this plan yet (`autobuild/CHAIN.md`: three read-only critics). Points they should press: the owner's early return in the guards (S01), the choice of `rt_sample` in two frozen tests (S05), background writes that leave posted rows alone (S06), `keyOf` in `replaceSystemRows` (S07), and "already issued" judged by the documents (S10).
