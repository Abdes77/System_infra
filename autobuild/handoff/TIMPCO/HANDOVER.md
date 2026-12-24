# TIMPCO: handover (pull request 163)

Track: `setRecordOwner` of `@erp/records`, which hands over a record the caller made and still owns.
Built, reviewed and archived in `autobuild/archive/TIMPCO/`. Nothing calls it.

## Where it stands (24 December 2026)

- Pushed: `03fa71fed` (main b97228fc merged).
- Local only, not pushed: the merges `550c1f743` (TIMPV1's head 8858454a1), `3fae27d1d` (main 42dad6d6b) and
  `686c666d2` (main 4b92b1610), and the small commits between and after them. If this machine is gone, merge the
  newest main into `03fa71fed` once, as below.
- Independent review of the three merges: approved, no must (`reports/TIMPCOmerges.review.md` in the archive).
- Next: pull request 184 lands first. Then the chain session (`session_01Mqro95Ett8VU4D2ZEMwCTN`) writes "at the
  head, merge main". Push once, and only with K1 `--gate` at exit 0.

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

## Results on 686c666d2

- typecheck, lint, check, frozen `--reviewed`, e2e-gate `--reviewed`: ok. `pnpm test:e2e`: exit 0, 196 passed.
- `pnpm verify`: exit 1, 1 of 92,001 tests (TIMPCO-F5 in `autobuild/FINDINGS.md`).
- `pnpm kpi:k1 --gate`: exit 1, 9 of 3,634 cases right after verify, 4 on the quiet machine (TIMPCO-F2 and F6).
