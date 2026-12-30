# TIMPC: where it stands (30 December 2026, 20:45 UTC, resting until Tuesday 5 January 21:03 UTC)

- 8 of 12 steps are closed (S01 to S06a with S04a), each with a green whole run; that of S06a (4,573 s, no re-run) also covers the merge of main 4695771d6c.
- Nothing is half built. TIMPCS07 was printed by the gate but NOT started. Open: S07, S07a, S08, S09, then the closing.
- First, between the steps: merge main (at least 9a262aa7a4, with the repaired `ab.mjs`; the chain session names the newest id); then `python3 -I autobuild/handoff/TIMPC/brief07a.py` once from the root
  (the reason `records_kept` and the form of the run rows for S07a's brief); then static, the focused tests, K1, commit, takeover.
- The check-in trigger was switched off by the chain session (its word, not checked here): switch it on again when the work goes on.
- `s08-notes.md` holds the points for S08; put them into its brief before S08 starts. Among them the guard ruled on 30 December: a new option whose label is only an id of the source is shown as open, not as a name.
- Agreed with TIMPS: its S10b (`003d051cbb` on claude/final-build-timps) writes `counts.objects` for every table and `batch_import_id` null for each ended load whose rows are settled. By its own message; S08 compares it with our `isStanding`.
- For the closing report (S06a): options added to existing fields and the look stay out of `made` when the round was proposed again before settling; kept records refuse with `records_kept`, and asking whether they still exist is a later point.
- Go on with: `pg_ctlcluster 16 main start`, `pnpm install --frozen-lockfile`, `pnpm db:migrate`, `node autobuild/ab.mjs takeover --lean`,
  `node autobuild/ab.mjs watchdog trig_01GMj2dGKbaWUKkcwg8hSepx`, `node autobuild/ab.mjs start`; then the printed agent with the printed prompt.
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
