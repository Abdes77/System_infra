# Merge point 1, rehearsed: T15K into T15I

- **Merged:** `daeda956e86a63efd081f867cffb5eb1ed3afe67` of `origin/claude/final-build-t15k`, "T15KS08: review" (15:28 UTC, 23 December). It holds T15KS01 to T15KS08, T14K and main `869ea4c4d`.
- **Rehearsed twice.** First with `a3ed6b841`, the last reviewed state when I began (local commit `f6c5ed41c`); then with `daeda956e`, when T15KS08 got its review. Both give the same 17 conflicts with the same resolutions. Beyond `a3ed6b841` the newer one brings only T15KS08's reports, 4 lines of `docs/DECISIONS.md`, `docs/THREAT_MODEL.md`, `autobuild/kpi.json`, `finance/vat.ts` (one function exported), `finance/hardening.test.ts` (new) and `isolation/part-15.test.ts`.
- **Local result:** commit `e88e2237d` in the worktree `t15i-side-02a`, parents `01038fa72` (walk of T15IS16a) and `daeda956e`. Never pushed.

## Commands to repeat it

Clean tree, no agent running, no `ab.mjs` command until the merge is committed. `repeat.sh` is NEEDS.md's procedure plus `resolve.py`; it stops with the merge open.

```sh
cd /home/user/System_infra
git fetch origin
bash /tmp/claude-0/s/794011199913/scratchpad/merge1/repeat.sh daeda956e86a63efd081f867cffb5eb1ed3afe67
git diff --name-only --diff-filter=U        # a file resolve.py does not know (KPI_LOG.md, kpi.json) is resolved by NEEDS.md
pnpm install                                # changed nothing here: "Lockfile is up to date"
git add -A && pnpm contract:record          # here: "nothing to record"
node tools/checks/frozen.mjs && git add -A && git commit --no-edit
pg_ctlcluster 16 main start; pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target test
node autobuild/steps/t15i-checks.mjs beside packages/db packages/api-contract/ packages/config packages/server/test/invoicing
node tools/checks/frozen.mjs --reviewed
```

I also ran `repeat.sh` (with `a3ed6b841`) in a separate clone whose `docs/DECISIONS.md` had 21 more T15I lines. The result differed from `f6c5ed41c` in those 21 lines only.

`resolve.py` reads the conflict markers and `HEAD`/`MERGE_HEAD`. It asserts each edit and stops at the file that does not fit; files it already printed as `resolved` are written. A stop means: resolve that file by hand and by the table, then comment out the finished blocks and run it again.

Then the independent review of the merge, and this line in the T15I section of `docs/DECISIONS.md` (`checks needs T15IS05b` refuses without it):

- `- T15I merge1: origin/claude/final-build-t15k daeda956e merged; T15KS02 to T15KS08, T14K.`

## The 17 conflicted files

Resolved copies of the 13 files outside `autobuild/` are in `/tmp/claude-0/s/794011199913/scratchpad/merge1/<path>`.
"Copy" holds only if the file at `HEAD` of the main checkout equals `01038fa72` (`git diff 01038fa72 HEAD -- <file>` is empty). Running `resolve.py` is safer than copying.

| File | How and why | Main checkout |
| --- | --- | --- |
| `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` | this track's own run files (`git checkout HEAD --`) | by the commands; never copy |
| `docs/DECISIONS.md` | both sides in full. T14K, T15K, then T15I **last**, so `cat >>` still lands in the T15I section | **resolve again**: it has grown |
| `docs/ARCHITECTURE.md` | section 10, one hunk: rows `money.packs`, `finance`, then `invoicing` | **resolve again** if the document changed since; else copy |
| `packages/api-contract/src/schemas/index.ts` | both exports, alphabetical: `finance`, `invoicing` | copy |
| `packages/api-contract/test/contract.test.ts` | key list `money.packs`, `finance.tax`, `invoicing.core`; the title names all three | copy |
| `packages/config/src/features.ts` | three entries, `invoicing.core` last (NEEDS.md) | copy |
| `packages/db/src/schema/tenant.ts` | T15K's file, then `invoicingSettings` at the end. git had mixed the shared lines of two tables into one hunk, so the markers must not be resolved line by line | copy |
| `packages/db/src/tenant-tables.ts` | both sides' entries, T14K, T15K, T15I | copy |
| `packages/db/test/client-role.extras.json` | both sides' grants, one comma added | copy |
| `packages/db/test/tenant-rows.ts` | five factories: `country_pack_entities`, three tax tables, `invoicing_settings` | copy |
| `packages/db/test/tenant-tables.test.ts` | counts added: base 53 restore, T15I 54, T15K 56, merged **57**; keep 39 in all and 37 without the feed (T15K); both comments, and the `invoicing_settings` assertion | copy |
| `packages/server/src/testing.ts` | `TENANT_FEATURES` leaves out all three keys; both comments | copy |
| `packages/server/test/billing/support.ts` | the same for the helper plan | copy |
| `packages/server/test/billing-stage/matrix.test.ts` | `reads` holds T15K's seven new reads and `invoicing.settings.get` | copy |

At the committed head of the main branch on 23 December, 15:18 UTC (`6b9e88fc0`) fewer steps are built, so fewer files conflict there. The full list appears once T15IS01a, 04a, 11a, 11b and 16a are in.

## Merged without a conflict

- **Removed:** the 12 files T15K brought into `autobuild/steps` and `autobuild/failed`: ten step briefs, `t15k-checks.mjs` and `T15KS03.patch`. Its reports in `autobuild/reports` stay, because the frozen check reads `T15KS02.review.md`.
- **`autobuild/kpi.json`:** T15K's K readings came in without a conflict, because this tree has none of its own. The main checkout does have its own and may conflict: NEEDS.md says take theirs.
- **Auto-merged with both sides present:** `contract/index.ts` of the API contract, `packages/server/src/procedures/index.ts`, `packages/server/package.json`, `pnpm-lock.yaml`, `autobuild/CHAIN_C.md` (ours already held T15K's part).
- **No further change was needed.** No count or list outside the conflicted files had to be adjusted by hand.
- **Contract record:** none. Only T15K changed a frozen file (`docs/contracts/tenancy.md`), and it brings its own two record lines.
- **Migrations applied:** 1420, 1500, 1501, 1502, on both databases of port 5434, which already had 1521.

May also conflict in the main checkout, not here: `docs/KPI_LOG.md` (both sides), once T15I has KPI rows there, and `autobuild/kpi.json`.

## Checks

On `f6c5ed41c` (T15K at `a3ed6b841`):

| Check | Result |
| --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 each |
| `node tools/checks/frozen.mjs`, and with `--reviewed` | ok, 53 files |
| `packages/{db,api-contract,config,tax,country-packs}`, `packages/permissions/test/matrix`, `tools/kpi` | 236 files, 19,326 tests passed |
| `packages/server/test/{invoicing,finance,packs,money,billing,billing-stage,record-jobs}`, `crm-template.test.ts` | 54 files, 938 tests passed |
| `packages/server/test/{isolation,isolation-jobs}` | 49 files, 2,597 tests passed, 276 s |

Again on `e88e2237d` (T15K at `daeda956e`), with the two new files of T15IS05b beside it:

| Check | Result |
| --- | --- |
| typecheck, lint, check, `frozen.mjs --reviewed` | exit 0 each |
| `packages/server/test/{invoicing,finance}` | 14 files, 319 tests passed |
| `packages/server/test/{isolation,isolation-jobs,packs,money}` | 68 files, 2,996 tests passed |

The package tests (`db`, `config` and the others) were not repeated: nothing under them differs between the two commits.

Not run: full `pnpm verify`, K1, K2, K4, K6, browser suites. The 276 s are no K1 reading (ordinary test run, two folders, shared machine), but K1's limit is 240 s and T15K's last reading was 235.4 s: **measure K1 soon after the real merge.**

## For the merge reviewer

1. `packages/db/src/schema/tenant.ts` and `packages/db/test/tenant-tables.test.ts`: the two files where a line-by-line resolution would go wrong.
2. `packages/db/test/client-role.extras.json`: the grants of the five tables against migrations 1420, 1500 to 1502 and 1521 (`tax_vat_checks` has only SELECT and INSERT, `country_pack_entities` no DELETE).
3. The three feature keys are off in both test plans and in `features.ts`.
4. `docs/THREAT_MODEL.md` has T14K's and T15K's rows only.
