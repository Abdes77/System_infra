# Merge point 2a, rehearsed: T15D into T15I

- **Merged:** `3b1fec3e13acd47908c41035ef7733df23c4ce55` of `origin/claude/final-build-t15d`, "T15DS02: review" (13:03 UTC, 23 December), the commit NEEDS.md names. It holds T15DS01 and T15DS02 with their reviews, and the T15D plan. It holds nothing else: its other history is `main` `73dab2b50`, which this tree already had.
- **It does not bring T14N or T14F**, although the task text said so. No commit of either is in it (`git log 3b1fec3e1 | grep -E 'T14NS|T14FS'` is empty), nor in T15D's head `69fa083e2`. NEEDS.md is right: they come with merge 2b. T15IS02b does not need them.
- **Later T15D commits left out:** `27d1585f1` (T15DS03: review) and two plan commits after it. T15IS02b needs only T15DS01 and T15DS02, and 2b brings the rest.
- **Local result:** commit `8bc514318` in the worktree `t15i-side-02a`, parents `42c3ce1c8` (plan corrections) and `3b1fec3e1`. Never pushed.

## Commands to repeat it

Clean tree, no agent running, no `ab.mjs` command until the merge is committed. Merge 1 and T15IS05b must be in the tree first: `resolve.py` expects T15K's entries and stops without them.

```sh
cd /home/user/System_infra
git fetch origin
bash /tmp/claude-0/s/794011199913/scratchpad/merge2a/repeat.sh 3b1fec3e13acd47908c41035ef7733df23c4ce55
git diff --name-only --diff-filter=U        # these files are resolved in the tree and wait for `git add`; one resolve.py calls "not known here" goes by NEEDS.md
pnpm install                                # changed nothing here
git add -A && pnpm contract:record          # prints ONE merge line: append it to docs/DECISIONS.md (it is below)
node tools/checks/frozen.mjs && git add -A && git commit --no-edit
pg_ctlcluster 16 main start; pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target test
node autobuild/steps/t15i-checks.mjs beside packages/db packages/server-admin packages/api-contract/ packages/config packages/server/test/invoicing
node tools/checks/frozen.mjs --reviewed     # only after the commit: it looks the merge up in git
```

`packages/server-admin` is my addition to the `beside` line of NEEDS.md: T15D changed the tenant restore there.

The line `contract:record` printed here, with the same hashes as long as both sides of `docs/contracts/tenancy.md` are unchanged:

- CONTRACT 2026-12-23 | file: `docs/contracts/tenancy.md` | sha256: 9e5e5e45db9551614d6091f7a919a4c4fa8ab0d78db93e5fe45d160b2a594223 | merge of: 595c22691cbd46ab662ba6cc65c90199a27b21906e6b61337acb48212cb0e965, 9cc7425947bf3b577b6cec3d550d6dbb48239ea2c59bdbe7ba664a36dd961db9

After the independent review of the merge, the line `checks needs T15IS02b` asks for:

- T15I merge2a: origin/claude/final-build-t15d 3b1fec3e1 merged; T15DS01, T15DS02.

`resolve.py` asserts every edit and writes nothing at all when one does not fit; it reads the base, `HEAD` and `MERGE_HEAD` from git. I repeated the script in a separate clone whose `docs/DECISIONS.md` had one more T15I line: the result differed from `8bc514318` in that line and in the CONTRACT line that is appended afterwards, nowhere else.

## The 13 conflicted files

| File | How and why |
| --- | --- |
| `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` | this track's own run files (`git checkout HEAD --`) |
| `docs/DECISIONS.md` | both sides in full, in the order T14K, T15K, T15D, T15I. T15I stays last, so `cat >>` still lands in it |
| `docs/KPI_LOG.md` | both sides in full: 14 rows of T14K and T15K, then T15D's three |
| `docs/contracts/tenancy.md` | §1.4, one sentence: T14K's and T15K's exceptions, then T15D's. No word of either side changed, only the `and` before `tenant.tax_vat_checks` went. `resolve.py` proves that neither side changed anything else in the file |
| `tools/contract-frozen.json` | the hash of the merged `tenancy.md`; `contract:record` writes the same |
| `packages/db/src/schema/tenant.ts` | the base, T14K's and T15K's tables, T15D's five, then `invoicingSettings`. git mixed the shared lines of two tables into the hunks, so the markers must not be resolved line by line |
| `packages/db/src/tenant-tables.ts` | both `keep` entries: `tax_vat_checks`, `period_locks` |
| `packages/db/test/tenant-rows.ts` | all factories; `invoicing_settings` last |
| `packages/db/test/client-role.extras.json` | both sides' grants, one comma; `resolve.py` checks that the result is exactly the union |
| `packages/db/test/tenant-tables.test.ts` | counts added: 57 restore (T15K, T15I), **40** keep in all and **38** without the feed (T15K and T15D add one each; each side alone said 39 and 37), five guard; all comments and assertions of both sides |

## Merged without a conflict

- **Removed:** the 15 files T15D brought into `autobuild/steps`: 14 step briefs and `t15d-checks.mjs`. Its four reports stay; the frozen check reads `T15DS01.review.md` and `T15DS02.review.md`.
- **`autobuild/kpi.json`:** T15D's K3 and K6 start readings came in. In the main checkout it may conflict; `repeat.sh` then takes theirs, as NEEDS.md says (that branch of the script had no conflict to run on here).
- **New files:** migrations 1510 to 1513 and five files in `packages/db/test/documents`.
- **Changed:** `docs/RUNBOOK.md`, `packages/server-admin/src/restore/{replay,swap}.ts` and `packages/server-admin/test/restore/swap.test.ts`. T15I and T15K did not touch them.
- **Against this track, outside `autobuild`:** 22 files. `packages/server`, `packages/api-contract` and `packages/config` are not touched.
- **Migrations applied:** 1510, 1511, 1512, 1513 on both databases of port 5434, which already had 1521. A second run applied 0.
- **New kinds of audit object:** none. T15D's two steps write no audit rows.

## Checks on `8bc514318`

| Check | Result |
| --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 each |
| `node tools/checks/frozen.mjs`, and `--reviewed` after the commit | ok, 53 files |
| `packages/{db,api-contract,config}`, `tools/{checks,contract}` | exit 0; 180 files, 4,833 tests passed |
| `packages/server-admin` | exit 0; 109 files passed, 2 skipped (live); 1,226 tests passed, 7 skipped |
| `packages/server/test/{invoicing,finance,isolation,isolation-jobs,packs,money}` | exit 0; 82 files, 3,335 tests passed (366 s) |

`packages/db` is the only package both sides changed; the others were run because T15D changed the restore and because the isolation suites read every tenant table from the catalog.
Not run: full `pnpm verify`, K1, K2, K4, K6, browser suites. **Measure K1 after the real merge**: it has five more tenant tables, and T15K's last reading was 235.4 s of 240 s.

## For the merge reviewer

1. `packages/db/src/schema/tenant.ts` and `packages/db/test/tenant-tables.test.ts`: the two files where a line-by-line resolution goes wrong. For the counts, both sides wrote the same number 39 for different tables.
2. `docs/contracts/tenancy.md` §1.4 against the grants in migrations 1420, 1502, 1511, 1512, 1513 and against `client-role.extras.json`.
3. `packages/server-admin/src/restore/swap.ts` now refuses a restore when a `guard` table changed after the check. That matters to T15IS02b, whose payments are the next `guard` table, and to every migration that fills a new column of one (open point of T15DS02's review).
4. Open points of T15DS01's and T15DS02's reviews that bind this track: whoever writes lines locks the document first; the posting code writes the tax rows itself and never trusts those of the draft.
