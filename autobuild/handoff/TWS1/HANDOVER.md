# Hand-over of track TWS1 (the server of sites)

**THE WAKE RULE (chain session, 25 December 2026, 05:19 UTC), for this session at its first wake after any stop of more than two hours, BEFORE ANY WORK:** (1) `git fetch origin`; `node autobuild/coord.mjs board`; `node autobuild/coord.mjs orders --chain d`. (2) If another chain has claimed TWS1, or this branch or a copy of it (a name ending in -b, -e or -f) holds commits that are not this session's: do nothing, change nothing, push nothing; send the chain session two lines (what you saw) and wait. (3) Only if the track is still chain D's and the branch is as it was left: go on from this file, first merging main (8bd90d915 or later) between two steps.

**READ THIS FIRST (1 January 2027, written by the track session of chain F, session_016RdqYjYvDoenFRKhqWD1aQ, for chain E; coordinator's order 1420). Everything below the line "History" is older and yields to it.**

## State

- Branch `claude/final-build-tws1-f`, head: the newest commit of the branch (`git log -1`). **19 of 21 steps are closed**, S12 the last. Left: **S13a** (acceptance: the suites), **S13b** (the documents), then the closing and the landing. The run is paused.
- `main` a41261b5da (bundle 23) is merged: 2a4770d587, its follow-up bc807794b8, report `autobuild/reports/TWS1-merge-14.md`.
- Draft pull request: 359 (title and text are to be made new at the closing). A push to this branch starts a run of GitHub; the two of 1 January were cancelled by hand, so `verify` and `e2e` are red there for that reason alone.

## What is checked, and what is not

| What | State |
| --- | --- |
| The one required review of isolation, sign-in and permissions | **done, may merge**: `autobuild/reports/TWS1-isolation.review.md`, on the state before the merge of main. Its second look at what the merge changed (sign-in, role check, names, purge): **may merge**, `autobuild/reports/TWS1-merge-14.review.md`; one medium finding in `packages/db/src/role-safety.ts` is repaired. That repair was written by the reviewer, so somebody else reads it; the result stands at the end of that file. The row in `autobuild/FABLE_OWED.md` can be closed at the closing |
| The independent reading of packages/db | done: 592bfc874b (S11b), 056f5e9aba (S12) |
| The last whole verify | exit 0, 176,641 passed, **before S12 and before the merge of main** (`verify-S11b.txt`). A new one on the final head runs from about 09:33 to 10:55 UTC; result, pushed by a script: `autobuild/handoff/TWS1/verify-final.txt`. With exit 0 and only documents changed after it, it counts for S13a (order 1214) |
| After the merge, on bc807794b8 | typecheck, lint, check, `frozen --reviewed`, `e2e-gate --reviewed`: exit 0. Tests of packages/db, api-contract, config, module-registry, i18n, server-admin, the apps and tools, and the folders of packages/server the merge touches: 30,059 passed |
| Browser suites (`test:e2e`, with `e2e/sites.spec.ts`) | **not run on this head.** Last green on GitHub's run 53045344862 (2ac7d99734) |
| K1, K2 | last on S12's branch: 0 leaks in 5,169 cases; 26,541 of 26,541. Not after the merge |
| KWS4, KWS6 | met in S11a and S12 (0 of 31,833 pages; 77.4 s of 90). S13a measures them again |
| KWS5 | met four times, last 3.5 and 14.3 ms, 0 errors (S11b) |
| KWS7 | the bundle half is met; **the timing is missed and stays recorded so** (1.204 times, allowed 1.05). Decided by the chain session: no third run; condition before `sites.core` (docs/HUMAN_TODO.md 12.TWS1-3) |

## Next step

1. `pnpm install --frozen-lockfile; pg_ctlcluster 16 main start; pnpm db:setup; pnpm db:migrate`; `node autobuild/ab.mjs takeover`; `node autobuild/ab.mjs resume`; `node autobuild/ab.mjs next`. It gives **S13a, already issued by itself after S12; nothing of it is built**. On another branch name, set `branch` in `autobuild/plan.json` first, before `takeover`.
2. S13a: the whole verify with `mkdir -p .tmp; bash autobuild/handoff/TWS1/verify-run.sh TWS1S13a` (about 85 minutes, alone on the machine; it prepares `erp_test` itself and saves and pushes the result). Then the report, then the gate, which runs the slow suites itself.
3. Three numbers in S13a's brief are older than the merge: `test:e2e` asks for **297** now (main's 296 and ours), not 269 or 270; main is a41261b5da, not ac70546eec; platform 5990, 2090 and tenant 3811 to 3815 and 3002 are all in the branch. A brief cannot be edited while its step is issued: the gate refuses it. The same holds for `autobuild/plan.json`.
4. `test:e2e` is near its limit of 2,400 s (orders 1186, 1255, 1258): what to do when it is missed on time stands in the brief.
5. S13b: `workspace_end` **is built** (`packages/server/src/sites/serve.ts`), so it is written as built. `.env.example`, THREAT_MODEL and RUNBOOK say it already. 12.TWS1-2 should name `PLATFORM_DATABASE_URL` and `TENANT_DATABASE_URL`, and the two secrets of main the website server refuses: `HOSTNAME_HASH_KEY`, `DATABASE_DISPATCH_SECRET_KEYS`.
6. Closing: autobuild/CHAIN.md, "A track session", step 6. Archive to `autobuild/archive/TWS1/`; the reading of deleted files is `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive' ':!autobuild/specs/TWS1'`. Main is merged again only when the lane says so.

## Deploy lines

`Deploy:` platform migrations 4500 to 4502 and tenant migrations 4502 to 4508, before the new build, additive (none of main's migrations defines the same object; tried in both orders). A new hosting project `site` from `apps/site`; nothing of it is created and nothing is deployed. Its variables: `SITES_DOMAIN` (vanyresites.com, to be bought by the owner: 12.TWS1-1), `HOSTING_SITE_PROJECT_ID`, `SITES_SIGNING_KEY`, `APP_ENV`, `APP_REGION`, `PLATFORM_DATABASE_URL` and `TENANT_DATABASE_URL` of `erp_client` only, the object store; what must NOT be there: `packages/server/src/sites/secrets.json`. About 1 GB of memory for the client app's function (pictures). `SITES_RISK_CHECK=stand-in` works only with `APP_ENV` `development` or `test`. Without `SITES_DOMAIN` nothing of the product changes: `sites.core` is off and in no plan.

## Conditions before `sites.core` is switched on for any company

1. 12.TWS1-1 and 12.TWS1-2 (domain, hosting project), and a real look at suspicious websites (TWS12): without it nothing goes online.
2. KWS7's timing measured again with the database on a machine of its own, and met (12.TWS1-3).
3. **The names of websites leave the hosting when a workspace is deleted** (board order 1409). Waits for main's platform migration 2091 (chain E's bundle 6, after bundle 24). Three places: the function `platform_api.hostnames_leaving` (a new migration of ours; 4503 or 4504 are free, 4565 to 4569 are TWS12's), `ownNames` in `packages/server-admin/src/lifecycle/names.ts`, and the job `packages/server/src/domain-release.ts`. In this track when 2091 is in main before it lands, else a small follow-up at once.
4. TWS1-F6 (an address with a query, and unknown hosts, ask the database each time; low) and TWS1-F7 (a staff stop holds within about 11 minutes, not 90 seconds, while the company's database gives no answer; low; proposal for TWS12). `autobuild/FINDINGS.md`. TWS1-F5 (withdrawals are counted for all colleagues together; low) is open too and no condition.
5. Before any tool moves a workspace to another database: a point with the keeper, known to chain F's chain session.

## Who waits, and what they have to know

- **TWS12 and TWS3 wait for this landing.** They build on 213ab6694f (order 1294): the exported signatures of `packages/server/src/sites/{store,pages,preview-pages,register,index,visitor,addresses,settings,erase}.ts` and of `apps/site/server` are unchanged since.
- TWS8 (`claude/final-build-tws8-f-b`) changes `docOf` in `packages/server/test/sites/store-support.ts` and adds `form-feature.test.ts`: keep both sides.
- TWS6: a yes of purpose `test` has no look at suspicious content; the look runs before a test winner becomes the site. TWS18 or the builder: a yes covers the ids of pictures, not their bytes; a changed picture gets a new id.
- A page for websites' names shows the `record` of the `CONFLICT` with the reason `hostname_proof`; `sites.list` needs `sites.core`, `siteDomains.list` and `.remove` do not.
- `sites.clean` works in slices and has only its daily schedule. Who starts it by an event must give it another way to go on: the first commit of a run closes its event.
- All other lines for other tracks: `NOTES.md`, "For other tracks", and the `For the chain session:` of each report.

## Standing rules

- Nothing goes online, nothing is bought, the owner is asked nothing. A track never merges its own pull request. Attack steps of a fault open in main go by message only: the repository is public.
- A command the permission check refuses is not done another way (order 1256; in every prompt). No test, check or limit is weakened. No file of TWS7 (`packages/site/**`, `tools/build/site-script.mjs`, `tools/kpi/sites.mjs`, `tools/kpi/sites/lib.mjs`) or TWS18 (`packages/server/src/sites/door/**`, `packages/server/src/images/**`) is changed.
- `tools/kpi/sites.mjs --help` starts a real measurement. Measurements run alone.
- `packages/server-admin/test/lifecycle/archive.test.ts` is red from 22:00 to 24:00 UTC on the last day of a month: main's own test, reported.

## History

- **Order 259 is met:** tenant 3811 to 3815 are in main and in this branch; the attack was tried again and refused. What this file, NOTES.md or a brief says about waiting for them is history; S13b writes it so. `sites.core` is still off until the track's own acceptance and the owner's settings.
- Whole verify by order 1263: after every third step, so at S11b, then acceptance and closing; S12 has `Package tests: exit 0` in place of it: `bash autobuild/handoff/TWS1/package-tests.sh <label> <paths>`.
- Order 1256: a refused command is not done another way (put it into every prompt).
- A whole verify: `mkdir -p .tmp; bash autobuild/handoff/TWS1/verify-run.sh <label>` as a background command of the session's own tool (about 85 minutes). `test:e2e` is at its limit: orders 1186, 1255, 1258.

**Ruling on cancelled companies (30 December, 07:54 and 10:47), to be written into both SPEC files, briefs S12, S13a, S13b and NOTES when S08b is closed:** a company that cancelled and whose paid time is over has its website offline. Only where the stage is `shut` and the choice is `keep`: ask `platform_api.workspace_end(tenant).cancelled` (boolean, never null; TUI26, 474274dac5, migration 5990); true: offline, why `closed`; false: the choice holds. Place: packages/server/src/sites/serve.ts, about line 260. Whichever of TWS1 and TUI26 lands second adds it with its test; no copy of TUI26's function.

**The whole verify (ruling 1031, 29 December):** stays required at exit 0; GitHub's run with every job green on the pushed head of a DRAFT pull request of this track (title with TWS1, not in the lane) may replace the local one. One run at a time, own older ones cancelled, no push for a run while a pull request of the lane waits for a machine, after 20 minutes of waiting cancel and run it here. A reviewer never runs a full verify (order 1007).

**KWS9 (e) in `autobuild/kpi.json` came with TWS18 and counts for nothing until its S13c: the closing of TWS1 must not count it.**

Branch `claude/final-build-tws1`. Written again at every closed step; this file and the branch are enough to go on.

## What came next then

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
