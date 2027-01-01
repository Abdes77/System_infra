# TIMPC: closed (1 January 2027, chain F)

All 13 steps are done; the run stands in this folder. What follows was the hand-over before the closing.

- Built on `claude/final-build-timpc-f`, draft pull request 338, which takes the place of 290. Never merged by us; chain F's chain session merges.
- 12 of 13 steps are closed (S01 to S08). Open: S09 (acceptance, documents), then the closing (`autobuild/CHAIN.md`, step 6).
- S07b's whole run was local (6,840 s, exit 0). `apps/client/test/shared-sign-in.test.tsx` was red once in it and green when repeated; it is not of this track and was reported to the chain session.
- The required review on Fable is done: `autobuild/reports/TIMPC.fable-review.md` (high 0, medium 0, low 3). No second one is owed.
- After S08 main 07ecfa14fa (bundle 22) is merged; static and 1,179 focused tests are green. S08's whole run was local (exit 0); `restore/swap.test.ts` was red once in it (the order of two stored rows its test needs) and green when repeated, and `lifecycle/archive.test.ts` was red at the turn of the month (repaired in bundle 22).
- No hourly check-in exists: the permission control refused it, and it was not set another way.
- Clashes with TIMPS, TIMPS2, TIMPSC and TIMPVW stand in the review; a merge by hand of `savePlan` is expected with TIMPSC.
- Go on with: `pg_ctlcluster 16 main start`, `pnpm install --frozen-lockfile`, `pnpm db:migrate`, `node autobuild/ab.mjs takeover`, `node autobuild/ab.mjs start`; then the printed agent with the printed prompt.
- For the closing report (S06a): options added to existing fields and the look stay out of `made` when the round was proposed again before settling; kept records refuse with `records_kept`, and asking whether they still exist is a later point.
- The four scripts here are the session's helpers (copy them to the scratchpad, whose path they name): `gate.sh` runs the gate and gives GitHub's machines
  back when the lane waits; `first.sh <id> <built commit>` prunes test tenants and runs the whole verify locally beside GitHub's; `cancel.sh` cancels
  runs of our own branch only; `lane.sh wait` tells whether the lane waits.
- `whole <id> resume packages/<x>/test` serves only a repair that is committed. A repair made in a review is newer than the run's start, so the gate refuses it:
  then run the whole verify anew.
- After every merge of main compare `autobuild/{plan,state}.json`, `SPEC.md`, `PLAN_REVIEW.md` and `autobuild/archive` with the parents: once git moved ours into another track's archive.
- For the closing report: draft pull request 290, never merged by us; repairs taken from outside the track (`566add2fb7`, `36fe23fba3`, six test repairs of bundle 13);
  reds of main's tests seen: `shared-list.test.tsx` (S03), `trials/lock-order.test.ts` (S05), both repaired in main since; the whole run of S05 was red once by our own
  `setup-ops.test.ts`, which needed `intake.core` in a fresh database (repaired). S08 compares TIMPS, TIMPS2 and TIMPSC.
- Steps from S06 on: a set-up can stay `not_ready` for its owner without the builder; `stale_patch` in storage 2 is told as `own: false` (known limit, S05's review).
- For the closing report also: a plan of some 400 KB made mostly of new options can pass the size limit of `packages/intake` by settling; it is refused as `too_large` and nothing changes (S06).
