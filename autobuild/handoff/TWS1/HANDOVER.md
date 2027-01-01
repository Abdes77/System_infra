# Hand-over of track TWS1 (the server of sites)

**THE WAKE RULE (chain session, 25 December 2026, 05:19 UTC), for this session at its first wake after any stop of more than two hours, BEFORE ANY WORK:** (1) `git fetch origin`; `node autobuild/coord.mjs board`; `node autobuild/coord.mjs orders --chain d`. (2) If another chain has claimed TWS1, or this branch or a copy of it (a name ending in -b, -e or -f) holds commits that are not this session's: do nothing, change nothing, push nothing; send the chain session two lines (what you saw) and wait. (3) Only if the track is still chain D's and the branch is as it was left: go on from this file, first merging main (8bd90d915 or later) between two steps.

**Now (31 December, 23:45 UTC, chain F, session_016RdqYjYvDoenFRKhqWD1aQ, branch claude/final-build-tws1-f; report only to session_016RdqYhGuzd8qWTWriut11c):** 17 of 21 steps closed, S11a the last (fda135a0ef). Next: S11b (in the build), S12, S13a, S13b, then the closing.
- **S11b:** the measuring code (18 files under tools/kpi) and two repairs in packages/db (a silent tenant database; a platform connection left to the pages beside the door) were written ahead and lie in the working tree; the patches are in this session's scratchpad (`s11b-ahead.patch`, `s11b-repairs.patch`, `s11b-ahead.md`). If all is gone, build it from its brief. Owed after the builder: the counted run alone on the machine (`KWS_STEP=TWS1S11b node tools/kpi/sites.mjs --only KWS5,KWS7 --gate`, about 45 minutes), then the whole verify (it is due at this step, order 1263). KWS7 may end without a reading: its margin is 5 % and this machine wanders more.
- **Chain session, 31 December, 23:50:** the repairs of S11b in packages/db touch tenant isolation (tenant-db.ts, the door_* calls of platform-api.ts), so besides the closing review one independent reading that did not see the work: S11b's reviewer makes it; name the commit to the chain session. All of packages/db/test has to run (the whole verify does). With S12: export the type `TestTenant` where packages/server/test/sites/*support.ts import it from (`@erp/db/testing`), one line, if it is still missing. After S12 take main with bundle 22 (about 01:15 UTC; or `origin/claude/chain-f-bundle-22`).
- **1 January 2027, 02:55, agreed with the chain session:** S12 is built and reviewed on a second machine by session_016RdqYmqm3qoKRuhbKPDeJK, branch claude/final-build-tws1-s12-f from fda135a0ef, all of its brief but the point "a statement that is cancelled before the server told its parameter types" (`onOneConnection`, packages/db), which is done here after S11b. Its reviewed head is merged here after S11b; the gate runs only here. Usage may end at about 10:00 UTC, so the order is: S11b closed, S12 in, main merged, S13a; the Fable review as soon as the code stands, not last.
- **KWS7 (S11b):** the chain session decided that the track's own registered feature keys do not count in "0 bytes more" (conditions in docs/DECISIONS.md). First counted run, 1 January, 00:30: KWS5 met; KWS7's timing missed (records.list 1.38, home page 1.27; control 1.18 and 1.11). After the builder's repairs ONE second counted run; if it misses again, no third: both numbers and the control's go to the chain session, which decides.
- **1 January 2027, 04:40:** both counted runs of S11b are made; KWS5 and the bundle half are met, KWS7's timing is missed and stays recorded so (docs/DECISIONS.md, docs/HUMAN_TODO.md 12.TWS1-3); no third run. The independent reading of packages/db is made and its repairs are in; its report waits as `TWS1S11b.review.md` in this session's scratchpad until the gate asks for the review, then it goes to autobuild/reports/. Running: the whole verify (`verify-run.sh S11b`), then `Verify: exit 0` into the report, the gate, the review, the gate. Then S12's reviewed head (ask session_016RdqYmqm3qoKRuhbKPDeJK at 06:20 if nothing was heard), then bundle 23 (its frozen head, else main at 08:00 UTC), then S13a.
- **1 January 2027, 06:35 (newer than the line above):** S11b is closed (592bfc874b, a3b18efad5). Its first gate refused the changed plan; the step was reported BLOCKED and the plan changed by `replan`, as ORCHESTRATOR.md says. S12 is joined (6c1d3c93a4). Open as S12's uncommitted work: the repair of a statement that is cancelled early (docs/DECISIONS.md, last line of TWS1S12). Running: `package-tests.sh S12` (result in `packages-S12.txt`; then the line `Package tests: exit 0` in the report for the final code, the gate, a review of the repair by the Fable review below, the gate) and the one required Fable review on a copy (`iso` in the session's scratchpad, results `iso.patch` and `TWS1-isolation.review.md` there).
- TWS8's note on `sites.clean` (1 January 2027, read in the code): it works in slices and has only its daily schedule, where the next slice does run. Whoever starts it by an event one day must give it another way to go on, for the first commit of a run closes its event. `sites.forget`, which an event does start, does all in one commit.
- **Owed after main's platform migration 2091** (board order 1409; repairs 19, second piece; comes with chain E's bundle 6, after bundle 24): the names of websites must be added in three places, or a deleted workspace's names stay at the hosting: the function `platform_api.hostnames_leaving` (a new migration of ours), `ownNames` in `packages/server-admin/src/lifecycle/names.ts`, and the job `packages/server/src/domain-release.ts`. Built here when 2091 is in main before this track lands, else as a small follow-up at once. Condition before `sites.core` is switched on: it belongs into docs/HUMAN_TODO.md, 12.TWS1, at the closing.
- Findings of S12 that stay TWS1's: F5 (withdrawals are counted per site for everybody; low), F6 (sitemap.xml with a query and unknown hosts ask the database each time; low), to be settled before `sites.core` is switched on. F4 is with the keeper (bundle 24).
- After the merge of main: a page for websites' names shows the `record` of CONFLICT `hostname_proof`; `workspace_end` (platform 5990) comes with TUI26 in bundle 23 and its question belongs into serve.ts with a test, if TUI26 did not add it.
- One point about the note of a tenant's database is with the keeper, as a condition before any tool that moves workspaces to another database; the chain session has it.
- TWS8 (branch claude/final-build-tws8-f-b) changes `docOf` in packages/server/test/sites/store-support.ts (leaves out sections of the part `form`) and adds form-feature.test.ts: keep both sides when the branches meet.
- **Main is merged once more only, at the closing** (chain session, 31 December): bundles 21 and 22 come first. Tell the chain session when S12 is through; it says which head. Until then PR 359 conflicts with main and GitHub starts no run; that is right.
- TWS12 and TWS3 build on 213ab6694f (board order 1294): exported signatures of sites/{store,pages,preview-pages,register,index,visitor,addresses,settings,erase}.ts and apps/site/server stay; a repair goes into a new file where there is a choice; tell the chain session file and function when one of them really changes.
- GitHub's run 53045344862 on 2ac7d99734: all green but three cases of packages/server-admin/test/lifecycle/archive.test.ts, which are red between 22:00 and 24:00 UTC on the last day of a month (main's own test; reported). `e2e/sites.spec.ts` is green there, so S11b raises `minPassed` of `test:e2e` from 269 to 270; at the closing read main's number again.
- **Order 259 is met:** tenant 3811 to 3815 are in main and in this branch; the attack was tried again and refused. What this file, NOTES.md or a brief says about waiting for them is history; S13b writes it so. `sites.core` is still off until the track's own acceptance and the owner's settings.
- Whole verify by order 1263: after every third step, so at S11b, then acceptance and closing; S12 has `Package tests: exit 0` in place of it: `bash autobuild/handoff/TWS1/package-tests.sh <label> <paths>`.
- Order 1256: a refused command is not done another way (put it into every prompt).
- A whole verify: `mkdir -p .tmp; bash autobuild/handoff/TWS1/verify-run.sh <label>` as a background command of the session's own tool (about 85 minutes). `test:e2e` is at its limit: orders 1186, 1255, 1258.

**Ruling on cancelled companies (30 December, 07:54 and 10:47), to be written into both SPEC files, briefs S12, S13a, S13b and NOTES when S08b is closed:** a company that cancelled and whose paid time is over has its website offline. Only where the stage is `shut` and the choice is `keep`: ask `platform_api.workspace_end(tenant).cancelled` (boolean, never null; TUI26, 474274dac5, migration 5990); true: offline, why `closed`; false: the choice holds. Place: packages/server/src/sites/serve.ts, about line 260. Whichever of TWS1 and TUI26 lands second adds it with its test; no copy of TUI26's function.

**The whole verify (ruling 1031, 29 December):** stays required at exit 0; GitHub's run with every job green on the pushed head of a DRAFT pull request of this track (title with TWS1, not in the lane) may replace the local one. One run at a time, own older ones cancelled, no push for a run while a pull request of the lane waits for a machine, after 20 minutes of waiting cancel and run it here. A reviewer never runs a full verify (order 1007).

**KWS9 (e) in `autobuild/kpi.json` came with TWS18 and counts for nothing until its S13c: the closing of TWS1 must not count it.**

Branch `claude/final-build-tws1`. Written again at every closed step; this file and the branch are enough to go on.

## Where it stands (@@STAMP@@)

@@STATE@@

## What comes next

1. Merge main (between two steps: `ab.mjs pause`, merge, `resume`; the run is paused now), then the small step the chain session ordered on 25 December (style after a release, robots.txt: top of `NOTES.md`), then S08b, then S09, and on to S13b (`node autobuild/ab.mjs next` prints the prompt). What each prompt must say besides, the `Deploy:` line, the HUMAN_TODO lines and the notes for other tracks: `NOTES.md` beside this file; for every agent: `FACTS.md`.
2. **TWS1 cannot land before TWS18**, whose head 18d94bb5c is merged here. Chain E carries it on at `claude/final-build-tws18-e`: code final at 49014a774, the rebuilt door reviewed (board order 807). Merge that after main, before S08b: the browser script moved to `packages/site/src/client/ticket.ts`; a rule needs a line in `DOOR_RULES` and a driver in `drivers.ts`. Our one-word change in the old `door/browser/ticket.ts` must not bring that file back. Never push to TWS18's branches.
3. S13b's check `report.mjs --extras` is red on main itself (rows of `docs/BUILD_REPORT.md`): main has to repair it; the check stays as it is.

## Rulings of the chain session, not yet built

- (Met on 31 December, see the top.) **`sites.core` stays off for everyone until tenant migrations 3811 to 3814 are in main TOGETHER** (board order 259; 3814 alone closes nothing). Reason: `tenant_fn.restore_swap` lets the database role `erp_admin` plant a yes (`autobuild/reports/TWS1S02.review.md`, item 1). Write it into the `Deploy:` line and `docs/HUMAN_TODO.md` (S13b); S12 tries the attack again after that merge. The repair is on `claude/final-build-ts10b` (25ceee8d2). TWS1 does not repair it: a 45xx migration would undo theirs.
- Screens (order 79): no new rows in `autobuild/UI_DEFERRED.md` and no screen of its own here; the reports list the screens the track owes, the chain session places them.
- `Verify: exit 0` stays the gate of every step. Another wording for S01 was offered and withdrawn; the permission system refused that change of the gate.
- Reviews (24 December): the reviewer runs the step's tests, tries to break the code, follows each new function to all callers and lists what was run and read. A review that ran nothing is done again.
- One full verify may be shared by steps that own different files, each reviewed (order 159), only where the gate takes it unchanged.
- Never change a file TWS7 or TWS18 owns; a fault there goes to the chain session in one message.

## Merges of main

- Done before S06: main 0255113b2 and TWS18 18d94bb5c (0e3f77d39, 7c8b38fdd), reviewed: `autobuild/reports/TWS1-merge-1.md` and `.review.md`. One word in TWS18's `door/browser/ticket.ts` was changed by a ruling of the chain session; TWS18 makes the same change.
- Second: main 2e056ed73 (8fc571972), after S08a1 was built; every line of main kept or explained; read by S08a1's reviewer, nothing to repair, full verify green: `autobuild/reports/TWS1-merge-2.md`, `TWS1S08a1.review.md`.
- Main 3709b473e or newer comes next, first of all after a stop. Board order 799: `test:e2e` has the floor 199 (S10); model callers ask `ai/allowance.ts`; **a new versioned tenant table is added to `packages/server-admin/src/restore/versions.ts`, or the restore's tests go red** (check our seven `sites` tables). Order 705: `utcText` from `packages/records/src/store/get.ts`, `afterSql` from `cursor.ts`, no copies of our own; an old cursor of a time sort is refused.
- Foreign commits carried here: TWS18 up to 18d94bb5c; condition: TWS18 lands first (now chain E's copy).
- The next merge, between two steps: between two steps, a real merge commit, lists keep both sides, order 250 (explain or put back every line of main that is gone), `fingerprint` in `packages/server/test/isolation/world.ts` main's whole plus our `platform.site_domains`; pull request 184 (order 338) then refuses platform tables with a tenant column that are in neither list. Pull request 207: main's priority values, our side of the part file.
- `pnpm kpi:k1` only with `--gate`. `ab.mjs`: "nothing decided" means run the same gate again.

## Owed to others

- Chain D: "ready" message with `Deploy:` line; the memory of the client app (`siteImages.add` decodes pictures there, about 1 GB), in S13b.
- TWS9: it asks (tenant, hostname); S03 exports `isActiveSiteAddress`. Whichever track lands second writes the line in `tenant-payments/seams.ts`. Until then payments refuse every return address.
- T12I, TWS3, TWS8, TWS10, TWS2, TWS17: `autobuild/reports/TWS1S05.md` and `.review.md`, "For the chain session": the order of the erasure's lines and of the locks.
- Fable review of tenant isolation and permissions: S12 writes the line in `autobuild/FABLE_OWED.md`.

## Not verified

- K1, K2, K4, KWS4 to KWS7 and `pnpm test:e2e` have not been run on this branch (S11 to S13).
- S03: a removed site name can show for up to 90 s (30 s here, 60 s in the network): exactly KWS6's limit.
- S03b, by its builder: restore-stage calls have no time limit, snapshot pools are not counted, a network failure was not tested.

## Traps

- Before a full `pnpm verify` (about 63 minutes, nothing beside it): drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, `vacuum analyze`, tenant count before and after beside the result; run `apps/client/test/page-data-settings.test.tsx` alone until green (cold cache turns all 12 cases red). A run across midnight UTC turned one test red.
- `inbox/ai/kpi.test.ts` KINB9 (limit 8,000 ms) reads 6,940 to 8,220 ms here: red in two full runs, by time (line 215). Red at line 166 is a missing answer (T09E-F2): keep the full log, tell the chain session.
- S07 and S09: `SiteDomainMissingError` is a fault of the settings, not of the person.
- S08a1, S09, S12, S13b: read "For the chain session" in `autobuild/reports/TWS1S07.review.md` (who may say yes, ids, tokens out of logs, `APP_ENV` and `SITES_RISK_CHECK` at go-live).
- S09: check the quota `storage.bytes` before adding a picture; order: `putSitePicture`, change with `addSiteImage`, `dropStoredPicture` after a failure or `repeated`, never inside a transaction.
- Seen red by chance: `schedule.test.ts` "TSCH attack 10", `prune-test-tenants.test.ts` at 120 s. Run alone, note, run the full verify again; never loosen a test.
- Frozen tests are not touched; `sql-isolation.test.ts` came from f0d00218c, the reviewed repair (main has it).
- The pull request goes through the lane: after "ready" no merge of main and no push until the chain session writes "at the head, merge main". A track never merges its own.

## To go on

`pnpm install --frozen-lockfile; pg_ctlcluster 16 main start; pnpm db:setup; pnpm db:migrate`, then `node autobuild/ab.mjs takeover`, then the loop of `autobuild/ORCHESTRATOR.md`. Chain session: `session_01Mqro99bdfY6PbkSeyZdbo5`. Check-in of this session: `trig_01J1i1Dav3FfqHP6aX54D4ZC`.
