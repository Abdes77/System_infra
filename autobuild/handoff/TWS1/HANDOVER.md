# Hand-over of track TWS1 (the server of sites)

**THE WAKE RULE (chain session, 25 December 2026, 05:19 UTC), for this session at its first wake after any stop of more than two hours, BEFORE ANY WORK:** (1) `git fetch origin`; `node autobuild/coord.mjs board`; `node autobuild/coord.mjs orders --chain d`. (2) If another chain has claimed TWS1, or this branch or a copy of it (a name ending in -b, -e or -f) holds commits that are not this session's: do nothing, change nothing, push nothing; send the chain session two lines (what you saw) and wait. (3) Only if the track is still chain D's and the branch is as it was left: go on from this file, first merging main (8bd90d915 or later) between two steps.

**Now (30 December, 18:20 UTC): 13 of 21 steps closed. S08b (apps/site) is built, read by three independent reviewers and GREEN in a full verify (exit 0, 4,181 s, 172,743 passed, `verify-S08b-m8.txt`), with main 2f26226093 and ce3475a2dd merged. It waits only for its gate.** The track rests until Tuesday 5 January, 21:03 UTC.
The step's code is uncommitted in the working tree and whole in `wip.patch` beside this file (its first line says how to apply it). `ab.mjs` stands at "S08b build, attempt 1".
**Do not run `ab.mjs gate` yet, and do not exchange ab.mjs by hand.** The old tool deletes our autobuild/plan.json (board 1199). The repaired one (8e16c6c9d0) put in by hand is itself named as tampering by the guard and costs the step an attempt; started beside the old one under another name it goes round the guard: both refused by the chain session (30 December, 18:19). The guard record is not made anew either.
What to do, in this order:
1. Rest until Tuesday 5 January, 21:03 UTC, or until the chain session says that pull request 329 (the repaired ab.mjs) is in main. Then merge that main into the open step S08b, by a builder agent as in TWS1-merge-8.md (S08b's work saved first and put back; `pnpm install` with the network once; that main also has bundle 17 with the repaired role-safety.ts); one full verify alone on the machine as a background command of the session (`bash .tmp/verify-run.sh S08b-m9`; .tmp is not in git: drop erp_test, db:setup, db:migrate, page-data-settings alone, vacuum analyze, `pnpm verify` into a log); green: bring the `Verify:` line and the paragraph under it in the step's report up to date, then `gate --wait 540`. Red by time in files that are not ours: no second run, tell the chain session.
   After the gate look whether 28 old files autobuild/steps/TUI08S*.md came back (the guard restores what stood there when S08b was issued): take them out in a commit of their own after the step.
2. The review phase: `next` deletes TWS1S08b.review.md (both earlier reviews are kept as TWS1S08b.review-1.md, the third reading as TWS1S08b.reading-3.md). A fresh reviewer reads the step's diff once more, without a full verify and, as far as possible, without a change. Before its gate: `pause "main has to be merged before S09"`.
3. After it closes: one line to the chain session; the ruling below into both SPEC files, briefs S12, S13a, S13b and NOTES; merge main if it moved on; replan if needed; `resume`; S09.
4. For S10: `minPassed` of `test:e2e` is 260; S13a: `test:a11y` 61; S13b: `report.mjs --extras` ends with 1 on main's own files too (kpi:k1, kpi:k2).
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

- **`sites.core` stays off for everyone until tenant migrations 3811 to 3814 are in main TOGETHER** (board order 259; 3814 alone closes nothing). Reason: `tenant_fn.restore_swap` lets the database role `erp_admin` plant a yes (`autobuild/reports/TWS1S02.review.md`, item 1). Write it into the `Deploy:` line and `docs/HUMAN_TODO.md` (S13b); S12 tries the attack again after that merge. The repair is on `claude/final-build-ts10b` (25ceee8d2). TWS1 does not repair it: a 45xx migration would undo theirs.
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
