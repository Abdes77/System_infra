APPROVED

# Review of T15U's merge 5: T15I `faa02365d` (M1) and main `13d894911` (M2)

Independent review by an agent that did not see the work, 30 December 2026. M1 `755752d7f` (parents `a2212271a`, `faa02365d`),
M2 `daa95fc0f` (parents `755752d7f`, `13d894911`), report commit `3ddb65bab`. Read and compared only: no install, typecheck,
test or database. A green `pnpm verify` of this head stays the condition for merging. Nothing but this file was written.

## MUST

None.

## SHOULD

### 1. T15IS17b as planned does not fit main's rule for kept tables any more

`packages/server-admin/src/lifecycle/retained.ts:42`, `kept-tables.ts:21`, `delete.ts:1423`, `delete.ts:1461`; `docs/HOWTO.md:3396`.

- **What the code shows.** Main (TWS9-F1) made `changed` a required member of `RetainedTable`: a `timestamptz` column that every write
  of a row sets. The entry in T15I's brief of T15IS17b is `{ kind, table, at, id }`, and `invoicing_payments` (migration 1520) has only `created_at` and
  `voided_at`. A void leaves `created_at` as it was.
- **Consequence.** With `changed: 'created_at'`, the easy way to satisfy the type, a payment voided after its row was written and before the closing goes unseen
  by `standingOf`: the file kept for years says that the payment counts. Nothing is wrong today, as the list is empty.
  The merge's report names the missing step, but not this. Main also builds the new passes and file names (`-rows-2`) that points 2 (a), (b) and (d) of that brief ask for.
- **Repair (T15I, in the brief of T15IS17b).** Name the column on purpose: `voided_at` works (the count sees a new row, the sum over ids and times sees the
  one void a row can have), with a test for a void between the two readings. Take the points main has built out of the brief.

### 2. The brief of T15US10 should choose its account anew: `records` does not run in a closed workspace

`packages/jobs/src/run.ts` (`decide`), `packages/jobs/src/account.ts` (`settles`); `autobuild/steps/T15US10.md:29`.

- **What the code shows.** For a closed tenant `decide` passes by every job that does not `settles`, and nothing is recorded. The brief says `account: 'records'`, so that a posted
  invoice is always recorded with the provider. The merge's report says that no job of T15U needs `settles`; that is true of the jobs that exist, not of this one.
- **Consequence.** A US invoice is posted and the workspace is closed before the job ran: the provider never gets the transaction. This was so before the merge too; main now has the means.
- **Repair (T15U, in that brief).** Weigh `settles` ("stores what already happened outside"). Its list is closed, so it needs its line and reason in
  `packages/server/test/jobs/accounts.test.ts`. If it stays `records`, a `- T15US10:` line says what happens to such an invoice.

## Frozen files

Approved, each compared word by word with every parent:

- `docs/contracts/permissions.md`
  - `ec89630e…` (now) against main `41d8bd72…`: the only changes are three importers in 6.1, "nine" to "twelve", and their sentences in 6.2. Against T15I `54828cf9…`: only main's sentence on the
    reporting copy and clause 5.8 are added. Against T15U `a96925a0…`: additions, and "eleven" to "twelve". No sentence of any side is gone or weaker.
  - `a96925a0…`, whose record line became a change record that names this review: it is `2dfec6a9…` with main's clause 5.7, and `5d1f92e1…` with `post.ts` and `recalc.ts` and their sentences. Nothing else.
    The reason given is true: main's merge line `9e639797…` names `5d1f92e1…` as a parent, and a hash can be a parent once.
- `docs/contracts/tenancy.md` (`4eb2fc22…`): main's file with the two exceptions of 1.4 (`invoicing_payments`, `invoicing_tax_waits`, both without `DELETE`). All of main's region clauses are there.
- `packages/permissions/test/contract/system-importers.allow.json` and `packages/permissions/test/contract/system-importers.test.ts`: T15I's, with the twelve entries that 6.1 names.
- `tools/contract-frozen.json`: `frozen.mjs` answers ok for 54 files. `--reviewed` was red only because this file did not exist; both new merge lines were found in git.
- Record lines: the four of T15U that are gone are second lines for hashes that keep a line (`9b5d089d…`, `307ad8d2…`, `2dfec6a9…`, `a96925a0…`). No line of main is gone.

## Judged in order

- **Tenant isolation.** The cases of T15IS12 (`part-15-invoicing.test.ts`), its inputs, its job entry and the K2 matrix are T15I's files, byte for byte. The world has both sides' rows.
  "Every statement names the tenant itself", run by itself on the merged sources: 20 tables, none open. `us-tax/`, which it does not read, has no SQL.
  Main's changes to `not-compared.test.ts` and `logs.test.ts` are in whole.
- **Roles and feature keys.** `roles.json` equals T15I's. 111 keys, none twice, the same order in the three lists. `invoicing.core` and `finance.tax_provider` are left out of both test plans.
- **Assistant.** Each of the eight `invoicing.*` and two `finance.taxProvider.*` procedures has its row; the other rule files equal main's. `documents.post` went from `never` (merge 4)
  to `always` with a card. That is no loosening unseen: without `expectedTotal` there is no card, and the handler refuses such a call of the assistant (`procedures/invoicing.ts:86`), with a test in `run.test.ts`.
- **Reaction.** By the tables `rt_invoice` and `rt_invoice_line`, whatever the features; registered in the three files that `assistant/index.ts` imports. Both sides' cases stand.
- **Restore.** 68 restore, 74 keep, 8 guard, 9 transient, 2 counter, counted from the manifest. `EMPTY_FORMS` and `VERSIONED` have both settings tables. The lines on the knowledge profile
  that look removed in the diff of `record-version.test.ts` stand once, a few lines higher.
- **Export and deletion.** Columns compared by script with the migrations: the four tables of 1520, 1521, 1541 to 1544, the three of 1540 and main's two of 4640: no difference. The purge takes its tables from the catalog.
- **Guard triggers.** The lists of 1540 still let through the columns T15I's credits and payments write on a posted invoice.
- **Regions.** `region-sweeps` (1180 files) and `job-account` (70 jobs) are green. The one job of invoicing starts from events, walks no tenants and names its account. `finance` and `invoicing` open tenant data through the given `db` only.
- **Migrations.** 276 files, green; no number twice in a target. The branch adds 1520, 1521, 1540 to 1544 and changes none of main's.
- **More of the kind the merger found.** Looked for keys twice in every JSON file, in `tenant-tables`, `tenant-rows`, `export-columns`, `names.ts` and the exports of the schema; for lines that stand more often than on either side;
  and for lines a side removed that came back. Nothing further. Catalogs: no key of main or T15I is missing or has another text; T15U's eight other texts are T15I's now.
- **The repaired catalog test.** Not weakened: it skips one file, and a new case fails when anything else uses `us-tax/`. Run by itself: 78 codes, none without a text, no text without a code.
- **`invoicing-upgrade.test.ts`.** Its list has all twelve fields the branch adds to `company`.
- **autobuild/.** T15I's plan, state, briefs, `side/` and hand-over did not slip in: `plan.json`, `state.json` and `steps/` equal T15U's. Its 14 reports did, as said.
- **Documents.** `kpi.json`, `suites.json` and the count baseline are main's; the lock file is main's with `@erp/ledger` for `packages/server`. The lines missing from the shared documents are older wordings or rows closed since.

## Compared

- `git show --remerge-diff` of both merges for packages, tools and docs/OPEN_QUESTIONS.md.
- By script, for every file both sides changed (52 and 53): the lines a side added that the result lacks. All are superseded texts, titles, counts or hashes. `suites.json` was only counted.
- Files one side changed that differ from it: outside `autobuild/` two, `invoicing-upgrade.test.ts` and `invoicing.test.tsx`, both repairs the report names.
- The diff of the result against main for the shared code under `packages/*/src`.

Not run: `assistant-actions` and `feature-keys` (they need the packages; the rows and keys were compared by reading and script), typecheck, tests, K1, K2, K4, the browser suites.

## Second half

**APPROVED** (third look, at `a6ca4bdfff`; both MUST are closed)

Third look. The trials were run again and end as they say; 6 and 6b now refuse. A debt is gone only when the review's gate passed (`review: "applied"`, which `ab.mjs` writes nowhere else), or by a green commit in which the step is done already, so with its last code.
T15US15 needs a local run and looks for every debt before it. T15US16 has `verified` in its checks, and its brief agrees with the plan.
SHOULD, one rest: T15US16 is the last step, so nobody looks for its own debt. Three red gates of its review still write it `done` ("not reviewed"). It changes documents only, the code has T15US15's local run, and the rule of the lane (`autobuild/COORDINATION.md`, `verify` and `e2e` green on the head) stops the landing, so this is no MUST.
Repair: before the track is closed, run `verified` once more by hand for a step id after it, or look that T15US16 says `applied`.

The second look, at `009441836f`, was CHANGES NEEDED (MUST 1 closed, MUST 2 not yet):

Second look. The eight trials end as they say. **MUST 1 is closed:** T15US15 has no way past a local run, and its gate looks for every debt of the steps before it. **MUST 2 is open by one way:** `owedRuns` believes a line that the review's gate refused.
`park` of `ab.mjs` (line 152) keeps `autobuild/reports` when it drops a review, so the refused line stays. `owedRuns` then takes `Verify: exit 0 in <n> s` without looking at the log or the tree, and a `Verify: GitHub … <sha>` of any green commit without comparing it with the step.
Trials 4 and 6 show it with one and the same line: refused as "other code", then "debt paid". So a wrong head or a stale local log, refused three times, still closes the step, and T15US15 does not see it.
Repair: no debt when `state.json` says `review: "applied"` (that gate passed); for every other done step with the promise, only a green commit that contains the step's closing commit, or has its tree outside `autobuild/`, pays; the bare `exit 0` line never does. Trial 6 must then refuse.
SHOULD: `T15US16.md:75` says the step has no review; `plan.json` gives it one, its gate never calls `verified`, and line 5 of the brief wants a full run only when code changed. Put the brief right, and let its gate refuse a change outside `autobuild/` and `docs/` without that run.
The first SHOULD below is settled by the comment in the helper, the second is given to T15US07. What follows is the first look, at `5b83abce39`.

Independent, by reading only, of `322bf4a2ca`, `e4038a52b9`, `bfaf18254a`, `52ea255bf8`, `5b83abce39` and `autobuild/steps/t15u-checks.mjs`. The merged product code is right: no finding on tenant isolation, jobs, keys or catalogs.
Both MUST are in the gate of order 1031: a step can be closed as done without any green full run. The code that is merged does not depend on them; repair them before the next step of T15U is built.

### MUST

1. **T15US15 closes on the builder's word alone.** `onGitHub` (`autobuild/steps/t15u-checks.mjs`, the branch `current.phase === 'build'`) answers ok when the report has the line `Full verify: on GitHub, owed at the review`.
   It does not ask whether there is a review. T15US15, the acceptance step, has `review` null in `autobuild/plan.json`, and `cmdGate` of `autobuild/ab.mjs` ends such a step at once
   (`if (c.phase === 'build' && step.review) … else finalize(…, 'none')`). Its brief (`autobuild/steps/T15US15.md:91`) now tells the builder to write exactly that line, and its other checks leave the verify out (line 52).
   - Consequence: following the brief as written closes the acceptance of the track with no full verify, local or on GitHub.
   - Repair: take the "owed" line only when the step in `plan.json` has a review; else ask GitHub (or want the local log) in the build phase too. Correct T15US15's brief: no reviewer, so the run must be green at its own gate.

2. **Three red gates of the review close a step as done.** The comment above `onGitHub` says the review's gate "alone ends a step" and "wants it green". `failReview` (`autobuild/ab.mjs`, the end of the function, line 1092) does otherwise:
   after the third failure it calls `finalize(plan, s, step, 'dropped', false)`, and the step is `done`, "kept as built". That was safe while the build's gate had proven a full verify; now it only took a promise.
   - Consequence: GitHub is red for a fault of the build, or merely not finished when the gate is asked three times. The step is `done`, the following ones build on it, and nobody has seen a green run. Only "(not reviewed)" is shown, nothing about the run.
     A gate asked too early is a failed try too: `verified` exits 1 for a job in progress, and `runOne` asks a second time at once.
   - Repair: let the build's gate want the green run itself. The tree comparison allows it: the orchestrator pushes the built tree to the draft pull request before the gate, and the gate takes the `Verify: GitHub, … <sha>` line from the build's report.
     When the promise stays, `verified` of every later step (and the last one) must refuse while an earlier step has `review: "dropped"` in `state.json` and an owed line without a green commit; and a job still running should be waited for or told apart from a red one.

### SHOULD

1. **"Exactly this code" is not what GitHub ran.** `.github/workflows/ci.yml` checks out without a `ref`, so a run on a pull request tests the merge of the head into main, while the check runs hang on the head. Seen in the log of `static` for `ff09caad0b` (pull request 303):
   `git checkout … refs/remotes/pull/303/merge`, "Merge ff09caad0b… into 287ac68c80…". `treeWithoutRun(sha)` compares the disk with the head only (`t15u-checks.mjs`, `onGitHub`).
   - Consequence: when main is ahead, a step that is red by itself can be green through a repair on main, or the other way round; the next local runs then differ from the gate. The text "which holds this code" and the line in docs/DECISIONS.md say more than is proven. Order 1031 itself accepts such a run, so this is no MUST.
   - Repair: also want that main as it was at the run is inside `sha` (the merge then has the tree of the head), or say in both places that the run is of the code joined with main.

2. **The new behaviour in `cache.ts` has no test.** `packages/runtime/src/data/cache.ts:576-582`: `readAfterWrite` also reads the figures of an invoice again, so a write made offline refreshes them when it lands (`offline-app/binding.ts:391`); docs/DECISIONS.md states it.
   `packages/runtime/test/invoicing/invoicing.test.tsx:531` covers an own change online only. The code is right.
   - Consequence: the next conflict in this function can lose the line for offline writes unseen.
   - Repair: one case beside the online one, for a write that lands through the binding.

### Judged in order

- **packages/jobs is the reviewed code plus main's lines.** The added and removed lines of `a2212271aa..2283e0201f` and of `287ac68c80..5b83abce39` for `packages/jobs`, `db/src/queue.ts` and `db/test/queue.test.ts` are the same, line by line.
  The `run.ts` of the review (`sendGated`) came with `e4038a52b9`; `bfaf18254a` adds only the report and the state.
- **With TS7B's regions.** The gate asks `tenant_runtime` for the tenants of pointers of its own queue and never walks tenants, so the region's list of databases (`queueDatabases`, `servesDatabase`) bounds it. The drain passes `build` in each database's own pass; `lane.ts` too.
- **With `settles` and closed tenants.** `gated` needs `account: 'records'`, so no job is both. A closed tenant is a doubt: every job is queued and the runner decides, also the one that settles. `without` is taken from the names before `settles` or the account is looked at, in the one place both use.
- **`52ea255bf8`.** All 13 conflicts read. By script over the 19 files both sides changed: no added line lost but the joined title in `contract.test.ts`, the import and one comment in `cache.ts`. No file that one side changed differs from that side.
  No conflict mark is left. Keys: main's three `intake.*`, then `invoicing.core`, `finance.tax_provider`, the same order in both lists. Catalogs: no key twice, 5299 in each language, the same keys. `readAfterWrite` holds main's three lines and ours.
- **Count baseline.** Against main's: no file is gone, no file has fewer tests, 146838 to 152466 tests. The names that are gone were compared: titles rewritten on this branch, titles main itself no longer has where they stood (TUI05), and the ranges in the titles of `cross-cutting.test.ts`, which follow the list of procedures.
  One skipped test is new, `post-latency.test.ts`: a pair of `runIf` cases, one of which always runs.
- **The rest of the gate.** Tried and closed: another commit (the tree must be equal, untracked files count, only `autobuild/` is left out); a part of the jobs (`verify` and `e2e` are green only when every part succeeded); an old green run beside a new red one (the newest by id counts); a failed or refused question to GitHub (it fails).

Not run: anything of the product. Asked of GitHub, reading only: the check runs of `287ac68c80` and `ff09caad0b`, one log, the open pull requests.
