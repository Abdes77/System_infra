# Hand-over of track T12H (2 January 2027, 17:50 UTC)

Chain E's session 01LiNex2PjHXpvggELkkWZx1 builds on (woken again at 06:34 UTC); nobody else takes the run over while the board says so. Branch `claude/final-build-t12h-e`, draft pull request 390 (only for whole
runs; base `claude/final-build-bundle-18-a`, contained here).

## First for whoever goes on (the account is at 92 percent: the track rests, the run is paused)

1. **T12HS11 is built and pushed (62c4eb45e6) and stays OPEN.** Its build gate is green, its reading review had no HIGH and is repaired; the formal review, its gate and the whole run are missing. Open is one thing: the comparison of KL5 in `pnpm rehearse:archive` (longest save in ms while a month is dropped; median at most 10 percent
   above the code before, highest at most 20 percent above its highest) is **not met**: before 609, 435, 786, 756, 1274, 1481 (median 771); with the step 490, 524, 565, 689, 5607, 43504 (median 627); the gate read 2490 and 1375. Earlier eight: `autobuild/reports/T12HS11.md`, `docs/DECISIONS.md`.
   To do: find why the API falls behind its load (readings 5 and 6 with the step: p50 4.0 and 23.9 s; the code before rises then too). Look first at the second API process that the audit reader has now (four processors here), and whether it is the hour on the machine: measure on a fresh one.
   The reader shared the loaded API before (reading review, finding 2), so going back is no repair. Then the limit in the step's check (1530 in `autobuild/plan.json` and its brief) is set from valid old readings, never laxer, by a replan before the gate.
   The guard is armed for the review: `resume`, `next` prints it; diff ff9b560e1f..62c4eb45e6 holds the merge 6a785a60ac (documents only).
2. **Main 7f32f7bd38 is in. Main faa371dc14 (bundle 31) is not**: 59 files, code among them (`packages/server-admin/src/procedures/{templates,upgrades}.ts`, `src/config/read-each.ts`, `apps/admin/src/routes/upgrades/page.tsx`, the admin contract). Join it with its own review **before** the whole run of T12HS11 (board order 1662).
3. Then T12HS11b and 11c; **neither is begun**, and nobody begins them before the chain session says so.

## State

- **21 of 35 steps are closed by the run**, T12HS01 to T12HS10 (closing commit of T12HS10: 3a4d24723b). Built and reviewed beside it and **joined**: T12HS13 (a39d39838c), T12HS15b (2e0b79ec46), T12HS15c, T12HS16a; `ab.mjs` still shows
  these four open, and the run confirms them when it reaches them (T12HS15c and T12HS16a have the text for it in their briefs; for 13 and 15b the same holds).
- **Main is merged** with the head of track TWS3 that lands next: e3a96c6884 (9751f78ce8, main 9b0cbaafe0 in it), repairs up to e7b56290bb, **approved** (`autobuild/reports/T12HmergeMain11.md`, `.review.md`); then TWS3's ccef9b9aaa
  (its screen of visitors, texts, documents; no conflict in code).
- **The whole GitHub run 53299570458 on 2b7560b68f is green**: T12HS10, T12HS13 and T12HS15b are confirmed, their lines are in `autobuild/GITHUB_VERIFY.md`.
- **T12H may not land without step T12HS11c.** Seven staff calls on a company's websites open its database in the request, as `erp_admin`, and are refused with `42501` in state B. They stand in `packages/server-admin/src/procedures/sites.ts`
  (line numbers of c11fc48c72): `staff.sites.get` :144, `stop` :149, `endStop` :162, `giveMainDomain` :178, `look` :202, `clear` :210, `build` :256; the two openings are at :114 (the first six) and :268 (`build`). The step is in the plan (35 steps now), its brief is `autobuild/steps/T12HS11c.md`, and the other open briefs are up to date with c11fc48c72; `replan` before the next step is issued. **T12HS11 is open, see above.**

## Next commands

1. On a copy of the branch: the copy's name into `"branch"`, your session's link into `"commit_trailer"` of `autobuild/plan.json`; commit. (The same session on the same branch: skip this.)
2. `pg_ctlcluster 16 main start`, `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`, then `--target test`, `--target split`, one after another.
3. `node autobuild/ab.mjs takeover --lean`, own check-in and `watchdog <id>`.
4. `resume`, `next`: the open step.

## The open steps, in the order proposed

1. T12HS11, 11b, 11c (or 11c before 11b, if only one still fits), 12, 13 (confirm only), 14, 15, then 15b, 15c, 16a (confirm only), 16b, 17, 18, 19 and the closing with the last, small join of main.
2. All of them stand on each other: a second machine does not help any more.
3. Time, measured: a build 25 to 170 minutes, the reading review 2 to 6, a short gate 5 to 12, a whole GitHub run about 40.

**The way of a step** (board order 1574): build; an independent reviewer (Opus, high) reads it and changes nothing (`READ.md` in this folder is the task); the builder repairs (SendMessage to the same agent); gate; formal review by the reader
(SendMessage, with the prompt `ab.mjs` prints); gate; push. Then one whole green GitHub run on the closing commit, its line in `autobuild/GITHUB_VERIFY.md`; the next step is built meanwhile, its gate stays shut until the line is there.
Runs that the gate of a build starts are cancelled (`gh api -X POST repos/abdes77/system_infra/actions/runs/<id>/cancel`); pull requests of the lane go first; a known chance red gets one `rerun-failed-jobs`.
The `--reviewed` checks (`tools/checks/frozen.mjs`, `tools/checks/e2e-gate.mjs`) run here, GitHub runs them for base `main` only.

## The last join with main (at the closing)

- Task after `MERGE.md`, review after `MERGE-REVIEW.md` (this folder), brought up to date; `autobuild/reports/T12HmergeMain11.md` shows the newest form.
- **Functions that both sides make anew** are the trap of every join: `tenant_fn.rule_of_restore` (ours now 4588; track TWS8 brings 3817 and then it has to be made once more behind ours, with `staff_reach.staff_role()`), `tenant_fn.sites_guard` (ours 4589).
  On a new database the higher number wins, on a migrated one the later file: a migration behind ours holds both, with cases in both orders. Used: tenant 4580 to 4589 and 4699.
- New tenant tables, and new openings as `erp_admin`, come with every join: search for them first.

## Traps

- **The plan and the briefs** change only while the run is paused and nothing is issued: `pause` before the gate of a review, then `replan`, `resume`, `next`. A new brief has to be `git add`ed.
- After each merge our `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` are there and `git diff --no-renames --stat <merged main> -- autobuild/archive` prints nothing. A step's printed diff range holds a merge that lies in it: name the step's own ranges to the reviewer.
- **Never run a test from a second worktree:** its migrations stay in the shared test databases. Repair, with no test running: drop `erp_test`, `erp_multi_*`, `erp_moved_*`, then `pnpm db:setup`, `pnpm db:migrate --target test`.
- A push without `[skip ci]` in its newest commit starts a whole GitHub run while 390 is open; `ab.mjs` writes no `[skip ci]`.
- The whole `pnpm verify` takes more than two hours here, longer than a background command may run: use GitHub's run, or the phases and `--only test --shard 1/2`, `2/2` of `tools/verify.mjs`.
- Stop hooks ask for a commit while a gate or a builder works: the gate commits; a commit in the middle breaks the run.

## Decisions of this session

- Reviews on Opus since order 1420; every one is a line in `autobuild/FABLE_OWED.md` (merge 10, T12HS08c, 08d, 09a, 09b, 10, 13, 15b, 15c, 16a). Done on Fable: the owed merges 2 to 7, merges 8 and 9, the repairs after 8, T12HS08b.
- New step T12HS11b (the queue reads and `reporting.status` leave the request); T12HS12 is the guard and its test alone.
- For the release, T12HS17's `Deploy:` line: the client side and its worker before the staff side (T12HS13); the admin project and the staff worker get this release together (T12HS09b: an older process that takes the first slice of a new export writes no row in the customer's log; older processes know neither
  `entryDue` nor `cancelDue`); the staff worker needs the hosting variables of the regions it makes workspaces in (T12HS09a); the credential `ops` of registry databases.

## Open findings

- KWS20 (`pnpm kpi:payments`) cannot run: T12HS17 repairs it.
- Main's own, passed on: the focus on the page of the portal's address (`apps/client/src/views/settings/domain-page.tsx:170-173`), a chance red of `e2e/portal/a11y-company.spec.ts:267`.
- T12HS17's brief collects the small open points of T12HS08d, 09a, 15c, 16a and the joins; T12HS19's the documents that are missing (`--revoke`, `--give-back`, `SWITCH_ADMIN_OPS_*`).
- Never tried: the hosted staff API's call of its own cron route between two real functions (T12HS07a); T12HS19 puts it on the list for the first release.
- T12I waits for T12H in main.

## For T12I (board 1395, from TWS8)

To erase a person: hold the record, call `eraseSitePerson` **before** the record is emptied or deleted, repeat the whole change on the code `entries_moved`, and call it once more after the commit
(head of `packages/server/src/sites/entries/erase.ts`).
