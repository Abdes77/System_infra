# Merge point 2b, rehearsed early: T15D (with T14N, T14F, T12D) into T15I

- **Ref:** `89ce83e248ec3295b484818a91d06fa699f2b7e9` of `origin/claude/final-build-t15d`, "T15DS06: Store writes on typed document tables" (head at 21:05 UTC, 23 December). It holds main `7e4746361`, T12D, T14F, T14N and T15DS01 to T15DS06. "T15DS06: review" was not there yet.
- **This is a rehearsal, not merge 2b.** T15DS07 to T15DS09 are missing, so `checks needs` of the later steps cannot pass on this commit. Repeat it when T15DS09 is reviewed.
- **Local commits** in the worktree `t15i-side-02a`, never pushed: `864ec137c` (merge, on `1a8ba4818`: T15IS02b as a local base) and `f06fb8771` (two tests, below).

## Commands to repeat it

Clean tree, no agent running, no `ab.mjs` command until the merge is committed.

```sh
cd /home/user/System_infra
git fetch origin
M=/tmp/claude-0/s/794011199913/scratchpad/merge2b
bash $M/repeat.sh <reviewed commit of T15D>      # NEEDS.md's procedure and resolve.py; stops on anything unknown, leaves the merge open
git apply $M/procedures-test.patch               # the contract test of finance.*, below
pnpm install && git add -A && pnpm contract:record   # append the lines it prints to docs/DECISIONS.md
node tools/checks/frozen.mjs && git add -A && git commit --no-edit
pg_ctlcluster 16 main start; pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target test   # twice
node tools/checks/frozen.mjs --reviewed
```

`repeat.sh` ran again in a separate clone with one more T15I line in DECISIONS.md: the result differed in that line only (and the CONTRACT line, which is appended afterwards). It refuses an unclean tree, an open merge and a call without a ref. A stop names the file: resolve that one by hand.

## Conflicts (31 besides the step files)

| Files | Rule |
| --- | --- |
| `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `steps/` | ours; the other track's step files are removed |
| `autobuild/kpi.json`, `docs/acceptance/suites.json` | theirs (NEEDS.md); our own K readings must be taken again |
| `docs/DECISIONS.md` | both sides in full, T15I's section last |
| `ARCHITECTURE.md`, `BUILD_REPORT.md`, `KPI_LOG.md`, `THREAT_MODEL.md`, `FABLE_OWED.md` | three-way per `## ` section, then line by line; both sides' rows kept |
| `docs/contracts/tenancy.md` 1.4, `contract-frozen.json` | the sentences of both; hash recorded again |
| `contract/finance.ts`, `schemas/finance.ts`, `procedures/finance.ts`, `isolation-inputs/finance.ts`, `schemas/index.ts` | one file with T15K's and T15D's procedures; both use `callContext` of `money.ts` |
| `config/src/features.ts`, `contract.test.ts`, `field-options.test.ts` | order `money.packs`, `finance.tax`, `finance.periods`, `invoicing.core` (last) |
| `db/src/schema/tenant.ts`, `client-role.extras.json`, `tenant-rows.ts`, `tenant-tables.test.ts` | whole table blocks and rows of both; counts from the merged manifest: 58 restore, 45 keep (43 without the feed), 2 counter, 3 transient, 8 guard |
| `server/package.json`, `testing.ts`, `billing/support.ts`, `billing-stage/matrix.test.ts`, `pnpm-lock.yaml` | union; `pnpm install` left the lock file as it was |
| `server/test/permissions/builder-grants.test.ts` | **a 32nd conflict you will have and my tree had not:** your T15IS01a gave this test `records.formulas`, T09F gives it `datasources.core`. `resolve.py` now keeps both; I ran the script once more with your version of the file (the head `da11c553f`): it resolves, and nothing else differs |

**Silent faults git makes, with no conflict:** it writes `finance,` twice in `api-contract/src/contract/index.ts` and `server/src/procedures/index.ts`. `resolve.py` removes the second.

**Frozen contract:** our 2a line and T15D's merge line name the same parent `9cc7425947…`, which the check refuses. The 2a line becomes a change record, as T10B, T11A, T20A and TS10A did. It names `autobuild/reports/T15Imerge2a.review.md`; that review must exist and name `docs/contracts/tenancy.md`. One new CONTRACT merge line, `b14bc011…`.

## Two tests of T15K that meet T15D's code (no conflict shows them)

1. **`finance/procedures.test.ts` "is exactly the nine procedures".** T15D adds `finance.periods.list`, `.lock`, `.reopen`. Repaired in `f06fb8771` (`merge2b/procedures-test.patch`): the three are pinned too, with their own feature, grant and effect; the nine stay as they were.
2. **OPEN: `finance/hardening.test.ts` "no module of src/finance keeps anything between two calls".** T15D's `periods.ts` line 25 has a list made at load (`PERIOD_AREAS`). I changed neither the test (it would be weaker) nor T15D's code (not mine). Full `pnpm verify` is red on the merge until T15D takes a two-line change: `merge2b/periods-areas.patch` makes the list inside a function. Tried in a clone: with it `hardening` and `periods` pass (86 tests).

## Checks on this commit

| Check | Result |
| --- | --- |
| `pnpm typecheck`, `lint`, `check` | exit 0 each |
| `frozen.mjs` | ok, 53 files. `--reviewed` misses only the reports `T15DS06`, `T15Imerge2a`, `T15IS02b` `.review.md` (expected here) |
| `db:setup`, `db:migrate` for dev and test, twice | ok; the second run applies 0 files |
| `packages/db` | 3681 passed, 2 failed: `migrate/identity.test.ts` writes port 5432 as text, my cluster is 5434. Not the merge |
| `packages/config`, `packages/api-contract` | 1590 passed |
| `packages/permissions` | 14,159 passed |
| `packages/records` | 3415 passed, 4 skipped |
| server: `invoicing`, `finance`, `packs`, `billing`, `billing-stage`, `money`, `record-jobs`, `crm-template` | first run 1161 passed, 2 failed: the two tests above. `finance` again after the repair: only `hardening` fails |
| server: `isolation`, `isolation-jobs` | 2906 passed, 10 skipped; `tenant-restore` and one job failed because template0 of cluster 5434 was SQL_ASCII, so a restored copy counted bytes. I made it UTF8 as on 5432; both pass |
| `tools/checks`, `tools/contract`, `packages/server-admin` | 1621 passed, 31 skipped; three `restore` files failed for the same reason. `server-admin/test/restore` again after that: 127 passed |

With T15IS01b and T15IS14 on top I later ran nearly every other folder of `packages/server/test` too (`side-T15IS14.handback.md`): only `hardening` fails.

That nothing reached port 5432: `inet_server_port()` through the repository's own driver answers 5434. Once I sent two read-only statements to 5432 with `psql`; nothing was written.

Not run: full `pnpm verify`, K1, K2, K4, K6, browser suites.

## The three facts of merge 2b on this commit

- `parent first`: **there** (`packages/records/test/documents/store-writes.test.ts`, "document locks", 7 cases).
- `period lock`: **there** (`packages/server/test/finance/periods.test.ts`, "periods race", 5 cases).
- Column `posted_tax_code`: **there** (migration 1514). `line tax code` (the test of T15DS08): **not there**.

## To watch

- No texts exist for `document_posted`, `document_parent`, `number_taken`, `period_locked`, `system_column`.
- The dry run of the CSV import does not know system fields, so it may promise a value the store then drops.
- Find fields by their column (`fieldOfColumn`): a tenant may map a column with a field of its own.

## 24 December 2026: tried again with T15DS08

- `repeat.sh ccdf08c2b` ran unchanged in a separate clone of origin/claude/final-build-t15i at 294209ea1 with the patch and lines of T15IS02b committed first. `repeat.sh` and `resolve.py` needed no repair, so there is no older copy of them. No conflict marker was left. The clone is removed; no test ran in it.
- `procedures-test.patch` still applies. `periods-areas.patch` no longer applies and is not needed: T15DS08 made the list the function `periodAreas()`.
- `contract:record` prints one line, `docs/contracts/tenancy.md`, sha256 `b14bc0117df524b12577b9d70312f79cf21bd0140bb1e1ec69d4fc041d9f7fc2`, with `merge of: 131bb976d307b95bad8938056d829394ee16f5789cedd726e46b516b116ec054, f2178b628961b4b6a47b221388646a346df160e147819af341a9140736dc3af6`. With that line `frozen.mjs` is ok (53 files).
- After it the patches T15IS01b, T15IS14 and T15IS04 apply in this order with `git apply --3way`, without a conflict.
- The reviewed head add2dcb3b was merged only in the side worktree, not tried with `repeat.sh`. Over ccdf08c2b it changes `packages/records/src/store/documents.ts` (new refusals: a line of a deleted draft is `document_parent`, a system row stays with its document) and one test. No signature moved. Its only conflict besides `autobuild/state.json` was the end of `docs/DECISIONS.md`: both sides are kept, T15D's line first.
- Checks in the side worktree (merge, review repairs, T15IS08 in progress): typecheck exit 0; `packages/db` 3,697 passed, 2 failed (`migrate/identity.test.ts`, which writes port 5432 as text; the side cluster is 5434); `packages/records` 3,475 passed, 1 time limit (`system-writes.test.ts`, "more rows than the limit"), under load. Lint failed at first on two files of T15IS08 being written and passed after their repair; check passed later, with T15DS09 and both patches on top. `packages/server/test/{invoicing,finance}` passes on the final tree, `finance/hardening.test.ts` included.
- T15DS09 (84c4da573, code equal to the reviewed 20fa276b6) merged on top in the side worktree: conflicts only in `docs/DECISIONS.md` (both sides), `tools/contract-frozen.json` (`contract:record` writes it anew), `autobuild/state.json` and two briefs of T15D (left out). `repeat.sh` was not tried with it.
