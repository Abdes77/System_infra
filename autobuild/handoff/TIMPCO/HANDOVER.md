# TIMPCO: handover (pull request 163)

Track: `setRecordOwner` of `@erp/records`, which hands over a record the caller made and still owns.
Built, reviewed and archived in `autobuild/archive/TIMPCO/`. Nothing calls it.

## Where it stands (24 December 2026)

- Pushed: `03fa71fed` (main b97228fc merged; full `pnpm verify` exit 0, 73,820 tests passed).
- Local only, not pushed: `550c1f743`, a merge of TIMPV1's head `8858454a1` (it holds main f1fd90d20), and
  the commits after it. If this machine is gone, do that merge again as below.
- Next: wait for the chain session (`session_01Mqro95Ett8VU4D2ZEMwCTN`) to write "at the head, merge main".

## Verified on the merged tree

See the last section; what is not listed there has not run.

## The merge, if it must be repeated

1. `git fetch --unshallow origin` (the frozen check looks merges up in git), then merge.
2. `docs/DECISIONS.md`, `docs/KPI_LOG.md`: both sides. `autobuild/kpi.json`, `docs/acceptance/suites.json`:
   the other side's. `tools/contract-frozen.json`: `pnpm contract:record`, with its merge lines.
3. The track's merge lines of 23 December for `permissions.md` (9e2d7485) and `records.md` (65023735) become change
   records citing `autobuild/reports/TIMPCOmerge.review.md`: T21C and T14F name the same parents.
4. `packages/records/test/owner/callers.test.ts` lists the files that name `owner_id`. Read each new one; add it
   only when it does not change the owner of a stored record (`sources/pipedrive.ts` was added so).

## At the head

`git fetch origin main && git merge origin/main` (title `TIMPCO: merge origin/main <sha>`); `pnpm install
--frozen-lockfile`; `pnpm db:setup`; `pnpm db:migrate`; `pnpm contract:record`; typecheck, lint, check;
`node tools/checks/frozen.mjs --reviewed`; `node tools/checks/e2e-gate.mjs --reviewed`; push once; tell the
chain session the head.

Deploy: nothing (no variable, no start-up check, no migration of this track).

## Results on the merged tree

- frozen --reviewed, e2e-gate --reviewed, typecheck, lint, check: ok. Owner tests: 250 passed.
