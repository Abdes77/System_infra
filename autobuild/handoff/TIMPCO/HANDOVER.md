# TIMPCO: handover (pull request 163)

Track: `setRecordOwner` of `@erp/records`, which hands over a record the caller made and still owns.
Built, reviewed and archived in `autobuild/archive/TIMPCO/`. Nothing calls it.

## Where it stands (24 December 2026)

- Pushed at the head of the lane on 24 December 2026: this branch with six merges of main, the last one `c96ea7818`
  (main 09b89123d). The second to the sixth merge were made on this machine and pushed together.
- Independent review of all merges: approved, no must (`reports/TIMPCOmerge.review.md` and
  `reports/TIMPCOmerges.review.md` in the archive).
- Next: GitHub's jobs and a K1 `--gate` run by the chain session (`session_01Mqro95Ett8VU4D2ZEMwCTN`) on the exact
  pushed commit. Both green: the chain session merges. A track session never merges.

## The merge, if it must be repeated

1. `git fetch --unshallow origin` (the frozen check looks merges up in git), then merge. The frozen check sees a
   merge only after it is committed.
2. `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/FINDINGS.md`: both sides. `autobuild/kpi.json`,
   `docs/acceptance/suites.json`, `fingerprint` in `packages/server/test/isolation/world.ts`: main's.
   `packages/records/src/index.ts`: both exports. `tools/contract-frozen.json`: `pnpm contract:record`.
3. A hash can be a merge parent once. Where main's merge line names the same parent, the track's own older merge
   line becomes a change record that cites a review which saw that file.
4. `docs/contracts/records.md`: §6.8 is main's text with the track's one sentence; main's two points on stored
   totals stand right before it.
5. `packages/records/test/owner/callers.test.ts` lists the files that name `owner_id`. Read each new one; add it
   only when it does not change the owner of a stored record.

## At the head

`git fetch origin main && git merge origin/main` (title `TIMPCO: merge origin/main <sha>`); `pnpm install
--frozen-lockfile`; `pnpm db:setup`; `pnpm db:migrate`; typecheck, lint, check; `node tools/checks/frozen.mjs
--reviewed`; `node tools/checks/e2e-gate.mjs --reviewed`; `pnpm kpi:k1 --gate`; the test folders the new commits
touch; push once; tell the chain session the head. Pull request 184 makes K1 stricter for new tables; this track
has none.

Deploy: nothing (no variable, no start-up check, no migration of this track).

## Results

- `c96ea7818`: typecheck, lint, check, frozen `--reviewed`, e2e-gate `--reviewed`: ok. The full verify and the browser
  suites did not run on it here; GitHub's jobs run them.
- `acd363a2f` (main 4b92b1610 merged): K2, K3 and K6 met (`docs/KPI_LOG.md`, `autobuild/kpi.json`). K1 `--gate`, on the
  same code (0d0a9a308) after a clean-up of the test database: exit 1, 1 of 3,634 cases, over its 5 s (TIMPCO-F7).
- `686c666d2`: `pnpm test:e2e` exit 0, 196 passed. `pnpm verify` exit 1, 1 of 92,001 tests, over its 5 s (TIMPCO-F5).
