# TS6D: hand-over (chain F, 1 January 2027, stopped by order 1343)

Branch `claude/final-build-ts6d-f`, draft pull request 344 (it takes the place of 307). It is no request to land. Another chain first makes its own
copy of the branch, names it in `autobuild/plan.json`, then runs `node autobuild/ab.mjs takeover --lean` and `resume`. New container:
`git fetch --unshallow origin` (`frozen.mjs --reviewed` needs the history), `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`,
`pnpm db:setup`, `pnpm db:migrate`. The check-in of the old session is deleted. No hosted database was touched, nothing was bought.

## State: 30 of 33 steps closed

- Closed: everything up to TS6DS14. Last full verify, exit 0: a60780c5d7 (178,314 tests, `autobuild/reports/TS6DS14.md`).
- `main` is merged up to 07ecfa14fa (bundle 22 with TS6B in it).
- The plan was corrected on 1 January: TS6DS14L is new, TS6DS15 is now TS6DS15a. The acceptance could not begin on code that was not finished.

## Open: step TS6DS14L, issued, attempt 1, built, NOT CLOSED

It joins TS6B (databases are created, drained and removed) with the move, and adds the end of a move whose database is lost (`pnpm db:move end-lost`) and
a switch that compares again when it was cut off. Reports: `autobuild/reports/TS6DS14L.md`, `TS6D-merge-main-10.md`; reviews beside them.

- Green on 05636cb759: 7,620 cases of `packages/db` and the tools of the databases, 4,126 of the contract folders, 1,337 others, the slow files; typecheck,
  lint, check, both frozen checks; K1 0 leaks of 5,063 cases; `kpi:move` with 20,000 records (0 of 181,116 rows differ, window 1.2 s, 0 of 5,080 requests
  failed). Every named guard was taken out and seen red.
- GitHub's run 53077208348 on 127ce7441a was red in tests 2, 3, 4 and 7 (34 cases, five causes). All are repaired and green in the runs above.
- Independent isolation review (Fable): **approved, no changes needed**, for 74001feaed (`autobuild/reports/TS6DS14L.review.md`; the earlier readings in
  `TS6DS14Lreadings.review.md` and `TS6D-merge-main-10.review.md`). After it only reports, K1's reading and one log entry's wording (its S1) changed. Two
  small points are open for TS6DS16: N1 (the comment at `mayJoin` in `hosts/database-roles.ts`: say what the right shows, the statement texts of the
  server) and N2 (a runbook sentence: `end-lost` on a full server waits out the connection time before it answers).
- **Missing, and the only reason it is not closed:** one full `pnpm verify` to its end, or GitHub's complete green run on the pushed head. The gate asks for the
  line `Verify: exit 0` in the report. Order 1343 stopped the track before that run. Do not write the line without it.

## Next, in this order

1. Merge the `main` of that day inside the open step (a merge of `main` is not blamed on the step). `MERGE-11-notes.md` has the 19 conflicts met with bundle 23
   and what to read beyond them. Most important there:
   - three new tenant tables have no entry in `MOVE_POLICIES`: `invoicing_payments`, `invoicing_settings`, `assistant_turns`; `ai_proposals` has new columns;
   - the deletion function is narrower (keeper-46): confirm that `erp_migrator` is a member of its owner in databases made by `packages/db/src/hosts/roles.ts`,
     else `copy/purge.ts` is refused there;
   - migration 3002 marks each tenant that is `read_only` as being deleted: settle what a window does whose runner died;
   - not looked at: `copy/lost.ts` and 3030 to 3033 against keeper-46, new writers as the migrator, outside calls and last attempts of invoicing and the
     assistant in a window, isolation inputs and census.
   Commit by hand only what the merge needs; the joined places need an independent isolation review (Fable).
2. One full verify on the result, the line in the report, both gates: that closes TS6DS14L. `scripts/` holds helpers of an older session.
3. TS6DS15a, acceptance: see its brief and "What TS6DS15a must watch" in `TS6DS14L.md`. **The full reading of `pnpm kpi:move --gate --log` at 1,000,000
   records is owed**: the last one (1bc44a173a: 0 of 9,037,667 rows differ, 0 of 17,381 writes lost, window 41.2 s, 0 of 39,106 requests failed) is older
   than the engine's present code. Make no commit between its first command and its gate.
4. TS6DS16, documents. Its sentences stand in `TS6DS14.md`, `TS6DS14a.md`, `TS6DS14L.md`, `TS6D-merge-main-10.md` ("For TS6DS16").
5. The closing, `autobuild/CHAIN.md` step 6.

## Numbers taken

Platform migrations 3030, 3031, 3032, 3033; no tenant migration. Findings TS6D-F1 to F7.

## Deploy notes

All migrations are additive, no new variable, no online step. No move may be in `switching` while this version goes out: stop `pnpm db:move run`, look with
`pnpm db:move list --open`. Before the first move two grants to `erp_migrator` are the operator's on a hosted server (`docs/RUNBOOK.md`); without
`pg_read_all_stats` a move is refused with `stats_refused`.

## Waits for this track

- **TS6E** (restore of one workspace) waits for the engine in `packages/db/src/copy`; its chain gets branch and head when TS6DS14L is closed, with the
  findings TS6D-F6, F7 and N9 of the review.
- For TS10B: no type copy while the tenant has an open move. For TS7B: the staff API does not see a `crossRegion` hook.
- Owed on Fable (`autobuild/FABLE_OWED.md`): TS6DS10b, TS6DS10c. They ran on opus high.

## Traps

- **`takeover` and the `next` after it issue the open step again and DELETE `autobuild/reports/TS6DS14L.md`.** Put it back at once:
  `git checkout -- autobuild/reports/TS6DS14L.md`. The step is built; start no builder for it. Before the build gate move `TS6DS14L.review.md` out of
  `autobuild/reports`, and put it back before the review gate (that gate issues the review and deletes the old file).

- The gate guards `protect` paths, `plan.json` and the briefs from the moment a step is ISSUED, and it issues the next step by itself when it closes one. Plan
  and briefs change only through `replan`. A builder's report that begins with `STATUS: BLOCKED` opens the way to it, once per step.
- Contract log: a hash is a merge parent only once. When `main` names one of ours, the older line becomes a change record (precedent: the two lines of
  127ce7441a).
- `autobuild/kpi.json`: a smaller run of `kpi:move` overwrites the reading; put it back. Never run it beside vitest, and only one vitest at a time.
- `archive.slow.test.ts` is red on the last day of a month, `dated-parts.slow.test.ts` with an old scratch template; `sites/door/counters.test.ts` can fail
  from 22:30 to 23:00 UTC, `sealed-path.test.ts` across midnight UTC. `window.test.ts`, one case: TS6D-F4.
- After a merge look at `git diff --stat origin/main HEAD -- autobuild/archive`: files of other tracks there are put back from `origin/main` (order 1205).
- More, met in the last runs: "For the one who goes on" in `autobuild/reports/TS6DS14L.md`.
