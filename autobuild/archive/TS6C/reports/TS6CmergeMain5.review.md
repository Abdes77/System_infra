VERDICT: APPROVED
Independent review: Fable, high; the reviewer did not see the work

Reviewed: the merge commit 869309453 (parents a15162fee, track TS6C, and 3709b473e, main; merge base fccd63fb6) in /tmp/claude-0/s/911975607107/scratchpad/next, and `git diff f912cf5b0 a15162fee`. Read only: no file of the checkout changed, no test, no migration, no git write; `git status --short` there is empty at the end. Line numbers are of the merge commit.

No MUST. The merge loses nothing of either side, no grant is added, no test is weakened, and no hidden conflict was found between main's 481 commits and the track. Three SHOULD, all in documents; none needs a second look at code.

## Frozen contract files changed

Against the track (a15162fee):

- /home/user/System_infra/docs/contracts/tenancy.md: sha256 164b3f1a6c125fa13f78cd44b2370719a240e3bfa5713224c0cfb67a07f859c2. It is exactly what git merged by itself (the same hash in the tree of `git merge-tree`). Main's change (§1.4: `tenant.tax_vat_checks` has `SELECT, INSERT` only) and the track's (§1.7 one sentence, §3 rows `database_tenants`, `database_touch`, `dispatch_endpoint`) are both there, each byte for byte as on its own side, in different paragraphs. Record: docs/DECISIONS.md:12741, a merge line of a2958b17... (the track, a15162fee) and 8582b69c... (main, 3709b473e); both have a complete line before it (12731 and 12253), neither is a parent of another merge line, and the two parents of 869309453 hold the file at those hashes.
- /home/user/System_infra/docs/contracts/records.md: main's file unchanged (9bfb1564..., "§6.4 a time in a cursor"), its record line is main's, docs/DECISIONS.md:12176.
- /home/user/System_infra/tools/contract-frozen.json: main's hash for records.md, the merged hash for tenancy.md, every other line as on both sides.

Against main (3709b473e) only tenancy.md differs. docs/contracts/configuration.md is unchanged on both sides. No file under `packages/*/test/contract/**` changed. `node tools/checks/frozen.mjs --reviewed`: "frozen ok: 54 frozen files match the manifest and are reviewed".

## A. `git diff f912cf5b0 a15162fee`

- Code: three files, comments only. packages/jobs/src/registry.ts:201 and packages/jobs/src/sleep.ts:58-63 (the lateness of `mayWait`, now "just under two hours at the most", with the finding), packages/server/test/background/schedules-may-wait.test.ts:3 (a comment; the asserted list of five names is unchanged). No statement, no test body, no migration changed.
- `tools/accept/suites.json` and `docs/acceptance/suites.json` are main's again: identical to fccd63fb6 at a15162fee and identical to 3709b473e in the merge. Core 12,594 s of 12,600, all 15,849 s: 6 s free, so the 109 s the three suites need (56 + 32 + 21, each 1.5 times its slowest run, the arithmetic is right) do not fit. docs/DECISIONS.md:12738 and docs/HUMAN_TODO.md:1665 say so plainly.
- Finding TS6C-L2-1 (autobuild/FINDINGS.md:584): the short wording, no detail. True as far as code can show: `/api/health/ready` opens the queue of every database a variable names (packages/server/src/health/facts.ts:158-176), which is why the advised way keeps a hosted database awake. Consistent with docs/HOWTO.md:2210-2215, docs/RUNBOOK.md:2647 and 2662-2663, docs/THREAT_MODEL.md:268 and docs/DECISIONS.md:12739. docs/HUMAN_TODO.md has no instruction to store that credential. The long wording is in no ancestor of the merge (f912cf5b0 is not one). One sentence is left: SHOULD-3.
- Finding TS6C-L2-2 (FINDINGS:585): true. The five intervals are in the code: `limits.measure` 900 s, `records.counts` and `schedule.holds.sweep` 600 s, `inbox.sweep` 300 s, `records.index.fill` 3,600 s. The attempt is out of the code (no `isRepair` in packages/jobs/src); its review is autobuild/archive/TS6C/reports/TS6CmayWait.review.md (changes requested; 180 of 180 minutes awake against 45). Consistent with HOWTO:826-829, docs/ARCHITECTURE.md:978-982, HUMAN_TODO:1664 (TS6C-2), DECISIONS:12739. Not carried into two places: SHOULD-1, SHOULD-2.
- Finding TS6C-L2-4 (FINDINGS:587): true. One note per kind for the whole platform (`servesCursor`, packages/jobs/src/lane.ts:230; written every 10 s, packages/jobs/src/worker.ts:546-553); the worker knows no region; the pass leaves a database alone when it finds a live worker (packages/jobs/src/drain.ts:276, 471), so the cost is connections, never a job run twice.
- Threat model row CF-TS6C-3: what is left is true (function body, grants, null for a restored copy: packages/db/migrations/platform/3023_dispatch_endpoint.sql) and points to the finding and the guide.

## B. The merge

`git merge-tree --write-tree a15162fee 3709b473e` gives tree 9b9349fd with eight conflicts. `git diff --stat 9b9349fd 869309453` names exactly those eight files; every other file is what git merged by itself.

- packages/db/test/client-role.extras.json: 208 entries at the base, 211 on the track, 215 on main, 218 in the merge. Every grant of both sides once, none twice, none added, none removed; main's order kept, the track's three (`database_tenants`, `database_touch`, `dispatch_endpoint`) at the end.
- packages/db/test/write-path/exports.test.ts: both entries kept, `isWriteHeldUp` (main) then `keepAlive` (track), each with its comment.
- tools/contract-frozen.json: above.
- autobuild/kpi.json: main's file exactly. All eleven readings the track had changed were also changed, later, by main; no key and no reading only the track had is lost.
- autobuild/FINDINGS.md, docs/BUILD_REPORT.md, docs/DECISIONS.md, docs/KPI_LOG.md: main's file with the track's lines added after it, 0 lines of main removed. FINDINGS +11 and KPI_LOG +35 are the track's lines exactly; BUILD_REPORT +56 is the track's 55 and one empty line; DECISIONS +112 is the track's 109 with one of them rewritten (section D), one empty line and two new lines. The two lines of the track's side that are not in the merge are main's own lines that main rewrote since (FINDINGS: need A12-54-3 closed; BUILD_REPORT: one sentence of T14K).
- packages/db/src/tenant-db.ts: main's `waiting` and `markHeldUp` are in the failure path (lines 1108-1112), the track's `noteWrite` after a committed read-write transaction (line 1123); they share no statement. packages/db/src/platform-api.ts, contract.ts, index.ts, packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/client-functions.test.ts, docs/ARCHITECTURE.md, HOWTO.md, HUMAN_TODO.md, RUNBOOK.md, THREAT_MODEL.md: for each, the track's change on top of main and main's change on top of the track are line for line what each side made.
- `tools/accept/suites.json`, `docs/acceptance/suites.json`: main's.
- Tests: no `.skip`, `.only`, `.todo` added against main. The track's own files (packages/jobs, registry, queue, touch, capacity, fleet rules, migrations 3020 to 3023, tools/backup, their tests) are unchanged by the merge; main's restore, lock, isolation and migration files are unchanged by it. `autobuild/specs/TS6C/SPEC.md` is absent because the track archived it at dd8ffdab6, before the earlier reviews.

## C. Hidden conflicts between fccd63fb6..3709b473e and the track

None found. Main's side: pull requests 225, 208, 189 and 226; 1,093 files, of which 319 are the new package intake-docs (no database, no job) and 313 are under autobuild.

- Jobs and schedules: none new. packages/jobs is untouched by main; no `defineSchedule`, `defineJob`, `onEvent`, queue name or `everySeconds` is added outside tests. The handlers of the five `mayWait` schedules are unchanged (main's change to `limits/quota.ts` is the reader of a quota, not the job).
- Tables that name a tenant: `tenant.tax_entity_settings`, `tenant.tax_registrations`, `tenant.tax_vat_checks` (each with `tenant_id` first in the key and `tenant_fn.protect`) and `platform.intake_profile_offers`. Main gave each its entry (packages/server/test/isolation/world.ts, packages/db/src/tenant-tables.ts, packages/server-admin/src/restore/outside.ts). The track adds no table.
- Definer functions. Main's new test packages/server/test/isolation/not-compared.test.ts reads every function `erp_client` reaches. The track's three name `platform.databases`, `platform.database_credentials` and `platform.tenants` only, none of the eight tables left out of the fingerprint, and none builds a statement at run time, so the pinned list of two stays right. Main's platform-api.test.ts asks that every input swaps an id of the other tenant: the track's three do. Main's four functions and the track's three are all in the function list of client-functions.test.ts. Main's migrations make no grant to `erp_dispatch` and no blanket grant.
- Openers: no new `postgres(`, `openQueue` or pool on main's side; the one new caller of `getTenantDb` is the seed (tools/seed/inbox-demo.mjs). `node tools/checks/json-types.mjs`: "43 files of 2673 read; every connection encodes JSON alike". `db-access` ok.
- Lock order. Main adds a third place to packages/server-admin/src/tenant-lock.ts (the shelf of import profiles, after the tenant's row) and, in the tenant database, the swap's exclusive records lock (packages/server-admin/src/restore/swap.ts, order written at its head). The track takes neither: packages/server-admin/src/databases/capacity.ts:178-204 locks rows of `platform.databases` only, in id order, with a lock timeout, and counts tenants outside the transaction (:76); packages/server-admin/src/procedures/jobs.ts holds no platform transaction and writes to the tenant database through `commitChange`, which takes the records lock shared before any row, as main's order asks of every write. No code of main's range locks a row of `platform.databases`. No ring can form.
- Restore. Main's restore code reaches the tenant's database through `getTenantDb(tenantId, 'admin')` only and the queue through `rebuildPointers` (packages/server-admin/src/restore/engine.ts:604-608), which writes through `commitChange`; it reads nothing of the registry and opens no queue. A restore is a staff job, and a staff lane's writes are not exempt from the touch (packages/jobs/src/lane.ts:485), so the client worker of a sleeping dedicated database is woken for the rebuilt pointers.
- Fleet rules: main changed nothing under packages/server-admin/src/fleet in this range; the order is the one the third merge review approved.
- Migrations: 3020 to 3023 (track) and 4030 to 4034, tenant 1500 to 1502 (main) share no object. `node tools/checks/migrations.mjs`: "211 migration files".

## D. docs/DECISIONS.md

- Line 12731, the change record of a2958b17...: every claim is true. The file with that hash is the track's (a15162fee, and 9fcefc79b, the third merge). Against main's file 3c8c2417... (60cd040ec and fccd63fb6) it adds one sentence in §1.7 and the three rows in §3, nothing else. 41bfae85... is the change record of line 12727 and the file of dd8ffdab6, the other parent of 9fcefc79b. autobuild/archive/TS6C/reports/TS6CmergeMain3.review.md is approved and names the file by full path with that hash. Main's line 12253 names 3c8c2417... as a merge parent, and the check refuses a hash as a parent twice (tools/checks/frozen.mjs:301), so the line could not stay a merge line. The same was done at line 12727 at the third merge.
- Line 12741, the new merge line: right (above).
- Line 12742: right. Eight files in conflict; both sides kept, main's first; kpi.json main's; no new schedule, queue or opener; the new tables have their entries; 3020 to 3023 keep their numbers. See NOTE-2.
- Main's lines: 0 removed, 0 changed.

## Findings

SHOULD-1. docs/BUILD_REPORT.md:7591 and 7620-7629. The track's section says "Every planned step was built", and its list "Left open" names neither finding TS6C-L2-2 (medium, a known defect) nor that the three suites are not in the acceptance run. docs/DECISIONS.md:12738-12739 and docs/HUMAN_TODO.md:1664-1665 say both in capitals. Failure caused: whoever reads the build report alone takes the track for complete and sleeping for ready. Fix: two lines under "Left open" and the sentence at 7591 corrected.

SHOULD-2. docs/RUNBOOK.md:2668-2670, "Switch sleeping on or off". The only condition named is that the workers and the staff app run this track's code. FINDINGS:585 says the defect must be repaired before `sleep on` is used for a customer. Failure caused: an operator who follows the runbook switches sleeping on, and quotas and four other repair jobs of that customer can then run up to two hours late; no data is lost. Fix: one sentence there with the finding's id.

SHOULD-3. autobuild/archive/TS6C/reports/TS6CmergeMain4.review.md:80 (its NOTE-1). The track shortened the section on finding TS6C-L2-1 in that report (line 41) but this sentence still says which processes are meant. Failure caused: the detail the short wording was to keep out is still in the tree, in one sentence. Fix: shorten it the same way, marked as line 41 is.

NOTE-1. `node tools/checks/report.mjs` fails on the merge with one line, "suite kpi:k1 result should be "fail" as in suites.json", and fails with the same line on main 3709b473e alone. It is main's state (main's reading of kpi:k1 is a fail at 240.1 s), not the merge's, and the check is not part of `pnpm check`. The track's row at docs/BUILD_REPORT.md:87 ("pass", 257.4 s, "reading of `docs/acceptance/suites.json`") names a file that is main's now and no longer holds that reading.

NOTE-2. docs/DECISIONS.md:12742 names "pull requests 208, chain D's and chain C's bundles"; main's first-parent history has four (225, 208, 189, 226). And of the eight conflicts `tools/contract-frozen.json` is neither "both sides kept" nor main's: it holds the hash of the merged file, which line 12741 records. Nothing false follows from either.

NOTE-3. The next track that merges main 3709b473e with a change of its own to tenancy.md will name 8582b69c... as a merge parent too. Whichever of the two reaches main second must turn its merge line into a change record, as this track did twice.

## Commands and results

- `git merge-tree --write-tree a15162fee 3709b473e`: tree 9b9349fd, eight conflicts; `git diff --stat 9b9349fd 869309453`: those eight files only.
- `git diff f912cf5b0 a15162fee -- packages`: three files, comments only.
- A script over the four versions of client-role.extras.json (sets, duplicates, order) and of kpi.json (keys, changed readings): results in section B.
- Line sets and added lines of the four conflicted documents, `git diff --numstat` of each against main: section B.
- For twelve files changed on both sides: the track's change on top of main and main's on top of the track compared with each side's own change: identical in all.
- sha256 of docs/contracts/tenancy.md, records.md and configuration.md at fccd63fb6, a15162fee, 3709b473e, 869309453, dd8ffdab6, 9fcefc79b, 60cd040ec, 3dc414200.
- On the checkout, read only, each "ok": `node tools/checks/frozen.mjs --reviewed`, json-types, db-access, migrations (211 files), markers, staff-jobs, contract (1010 procedures), record-tables, log-tables, findings --report, feature-keys, runbook, env-example, quota-sites, public-api, pending --none, e2e-gate, imports, auth-imports, no-eval, layout, pins, licences, logical-css, design-colors, literal-text, no-crm-code, claude-md, ci-workflow, deploy-config, notify-only, egress-only, script-sandbox, settings-docs, rollup-importers, connector-call-sources, ai-tasks, ai-catalogue, experiments-imports, site-script.
- `node tools/checks/report.mjs` on the merge, on main and on the track (files taken out with `git archive` into the scratchpad): NOTE-1.
- Searches of main's 71,306 added and removed lines outside intake-docs for jobs, schedules, openers, definer functions, locks, the registry, walks over all tenants and the health and sleep code: section C.

## Not checked

- No test, no typecheck, no lint, no migration, no K1, no browser suite was run by me: the checkout and the one test database were in use. That main's new isolation tests pass together with the track's functions is read from the code, not run. The coordinator's own log of a run on this tree (n-test.log: 325 files, 8,980 tests passed) was seen, not repeated.
- `check:selftest` and `deploy-build` (they write outside the checkout or run long).
- The order of migrations main will see (4030 to 4034 applied before 3020 to 3023) was not run; the files share no object.
- Whether main's new tests are slower or less steady with the track's code beside them (K1 with five workers on four CPUs).
- Anything hosted: no hosting, no real key ring, no worker restart, no database that really suspends.
- The orders of the board that the decision lines cite (463, 545, 685, 730, 755, 764) and which chain owns which pull request.
- The seed's new guard against a database that is not on this machine reads the environment only, not credentials stored in the registry; that is main's code and an earlier track's registry, outside this merge.
