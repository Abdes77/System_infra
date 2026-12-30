# Review of the third merge of `main` into TADS

Reviewed: e7b0f80ed9, 92cbfe78de, c1ed2f9304 on `local/tads-main-3`, by an agent that did not make them.

**Verdict: both merges are right; no code had to change. Two gaps in our own run files are closed (below).**
Join this branch only after the gate of TADSS07e: that step stands in review, and with `main` in the tree `verified TADSS07e` fails (contract section 1).

## What was checked, and how

- **Nothing lost.** Both merges made again with `git merge-tree`; the committed trees differ from them only in the files in conflict and, in the second, in TUI08's archive and our four run files, which git had moved. Then line by line, outside `autobuild/steps`, `reports` and `archive`: the track's diff before
  (79c123d8e2 to 6fd15a327e) against after (5656e4d24a to HEAD), and `main`'s the same way. What differs: one blank line in DECISIONS.md, closing commas, the counted titles, a test repair of `ads-wire-google` that both sides already had, `kpi.json` (main's reading of K1) and HANDOVER with 24b.
- **Run files.** plan.json, state.json, SPEC.md, PLAN_REVIEW.md, our steps, reports and `archive/TADS` equal 6fd15a327e but for 24b and HANDOVER; `autobuild/archive` equals `main`. No file of `main` is missing. Every path outside the track's own files is a shared list of contract section 5 or a file a step names.
- **Counts.** `TENANT_TABLES` counted: 88 keep, 65 restore, 171 in all, as the test says. The baseline joined again by program from both parents and their base: equal, but for the two renamed titles and the sums.
- **Database functions.** All 17 functions of 4115 to 4119 are created there and nowhere else; ours alter, replace and drop nothing of `main`, and `main`'s 14 new migrations name no object of advertising. The runner applies by name what is missing, so both orders give the same.
- **Meaning.** Read: `tenants.reopen`, `tenants.close`, `billing_advance`, deletion, export columns, restore, `allowance.ts`, the job rules, alert rules, public links, the new checks, against our code. A closed workspace keeps its due rows, so it is named again once open; the switch over all platforms leaves closed ones out and is asked again at each claim.
- **Commands.** `node tools/verify.mjs --only check`: ok (48 checks). `tads-checks.mjs scope`, `clean`, `contract`, `needs`, `attacks`, `only` for 07e, 02c, 02d and 25a: ok; the self-test: ok. First-parent without merges still counts right: one plan commit, no file of `main` among ours.
  `tools/test/{shards,shard-split,vitest-projects}.test.ts`: 110 passed.

## Findings

1. **SHOULD, closed.** 24b left one case without an instruction: closed by the billing job after the 48-hour stop had failed, opened again before the first daily run. Now: `tenants.reopen` notes the stop **before** it opens, stays closed when that cannot be done, and touches no workspace that is open; cases and planted faults are named. The demand itself (every closing leaves a noted stop) is right: it goes further than the text of Q41.1143,
   which knows no reopening, and follows its rule that nothing starts by itself. Contract section 8 says the same.
2. **SHOULD, closed.** `main`'s new check `automations-registered` wants a line for every schedule in `packages/server/src/automations/exceptions.json`. No brief said so, and `scope` would have refused the file: steps 23, 24a, 24b and 27 would have been stuck between the two. Contract section 5 says it; `scope` now allows exactly that file, and `procedures/reopen.ts` for finding 1. Nothing else in the check changed.
3. No fault of `main` was found.

## A mistake of this review

The order was: no database. Running the three test files under `tools/test` started Vitest's global setup, which works on the **shared local PostgreSQL**: it migrated the targets `test`, `multi` and `moved` to this branch's migrations and closed 110 stale test tenants, about 08:20 UTC. `--only check` had asked the server before that (`tools/db/ensure.mjs`).
The checkout in /home/user/System_infra does not have `main`'s 14 new migrations, and a test run of TADSS07e's review was seen there right after. **Until the databases are made anew (contract section 5, with no test run up), a red there about unknown tables, functions, grants or migrations can come from this, and a green of that time is to be repeated.** Nothing was undone from here, because that would have disturbed that run.

## Not checked

The tests of the merged code against a database, typecheck and lint (the merge agent's typecheck was green; code is unchanged since), browser tests, the full run. The next full run covers the merge.
