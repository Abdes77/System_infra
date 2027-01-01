STATUS: DONE

Merge 1: 428274813af3a5bec401058ebbb826f277c7bd64, main 9d38f8b310f83044613236cdfe3baf5136820e94 into abea835e4 (S08a2 closed), 20 files in conflict
Merge 2: 8c74dbd5ceba47aa308a4d4c9201c9e6569ea742, TWS18's final head ef5a4e4d433dea35d93aaee705c725f0a1254aa0 (claude/final-build-tws18-e), 5 files in conflict
Repairs: none were needed after the merges, so there is no third commit. Both merges are pushed. The commit on top, a3bc71952 (a finding and two briefs), is the chain session's; it changes `autobuild/` only.

There is no `Verify:` line: the full `pnpm verify` was not run; the next step's builder and reviewer run it.

## What was run

All on the code of 8c74dbd5c.

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck` | exit 0 for each merge, before its commit |
| `--only lint`, `--only check` | exit 0 each, on merge 2 only |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | exit 0 each |
| tests the brief names: `packages/db/test`; `packages/server/test/` sites (with the door), isolation, images, billing-stage; `packages/api-contract/test`; `packages/server-admin/test/` export-delete and restore; `packages/site`; `tools/checks`; and `server-admin/test/fleet/isolation.test.ts`, `packages/records/test/rollup` | exit status not kept; 400 files, 11,966 tests passed, none failed or skipped, 772 s, first run (`.tmp/m3-tests.out`) |
| more: other test files that read the feature keys, the cron jobs or the export and restore lists; `packages/config`, `egress`, `tax`; background, billing, connectors and advertising of `packages/server/test`; `server-admin/test/lifecycle`; `tools/build/test`, `tools/kpi/test` | exit 0; 224 files, 12,790 tests passed, 1 file and 3 tests skipped (`.tmp/m3-tests2.out`) |
| `apps/client/test/page-data-settings.test.tsx` alone | 13 passed at the first try |

`erp_test` was dropped and set up again before the tests; the test setup migrated it from nothing.

Not run: the full `pnpm verify`, `pnpm test:e2e`, `test:a11y`, every `kpi:` command (KWS9 too), and all test files outside the two lists.

## The conflict files of merge 1 (main)

- `autobuild/FINDINGS.md`, `docs/ARCHITECTURE.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`: both sides, main's first.
- `autobuild/kpi.json`: main's readings and KWS9; compared by script. No reading added.
- `docs/BUILD_REPORT.md`: main's text whole and unchanged, then the section of TWS18. `findings.mjs --report` accepts it.
- `docs/DECISIONS.md`: both, ours last under its heading. One old line rewritten, see "Not mechanical".
- `packages/api-contract/test/contract.test.ts`, `packages/config/src/features.ts`: both; main's `finance.tax`, then `sites.*`, also in the title.
- `packages/db/src/schema/platform.ts`: both; main's `intake_profiles`, then our two tables, each whole.
- `packages/db/src/tenant-tables.ts`: both; `tax_vat_checks`, then our six.
- `packages/db/test/client-role.extras.json`: both.
- `packages/db/test/tenant-tables.test.ts`: main's cases with the sums counted again: 71 keep (69 without the feed's two), 58 restore, six transient.
- `packages/server-admin/test/export-delete/export-delete.test.ts`: main's. Main had split the same case in two as we had; only two comments differed.
- `packages/server/package.json`: both, `@erp/site` and `@erp/tax`.
- `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`: main's comment with the `sites.*` keys added.
- `packages/server/test/isolation/world.ts`: both rows, our website name and main's import-profile offer.
- `pnpm-lock.yaml`: both, then `pnpm install`; no line of main's is gone.
- `tools/contract-frozen.json`: main's, then `pnpm contract:record`, with its merge line for `docs/contracts/tenancy.md`.

## The conflict files of merge 2 (TWS18)

- `autobuild/plan.json`, `autobuild/state.json`: ours, byte for byte. `SPEC.md`, `PLAN_REVIEW.md` and this track's steps, reports, specs and handoff were not changed by either merge.
- `docs/DECISIONS.md`: both; TWS18's 23 lines after its own, then ours. At the end the merge line and the line about this merge.
- `packages/server/test/isolation/client-functions.test.ts`: both; our lines, and TWS18's comment naming 4579.
- `tools/contract-frozen.json`: ours, then `pnpm contract:record`.

`autobuild/kpi.json` did not conflict: KWS9 equals the one in ef5a4e4d43, every other reading equals main.

## Not mechanical: worth a review

**`packages/site/src/client/ticket.ts` is not TWS18's byte for byte.** TWS18's version has `if (!kept()) fresh();`, and main's rule `noFloatingPromises` refuses it (tried: one error). So our word `void` and its comment line stay; git had carried both to the new place. The old folder `door/browser` is gone. When TWS18 merges main it needs the same word.

**`packages/server/test/sites/door-touch.test.ts`** keeps its place and all its cases; only its import and head comment name the new file. TWS18 has none of these cases: its `packages/site/test/ticket.test.ts` and `browser.test.ts` do not look for unhandled rejections.

**A line of `docs/DECISIONS.md` was rewritten.** The contract record 2c5ac07d of merge 2 of this branch was a merge line that names main's 3c8c2417. A merge line of main now names that hash too, and a hash can be a merge parent once (`docs/HOWTO.md`). It is a change record now, with the review of S01, as was done twice before.

**`platform-api.ts` and `tenant-db.ts`** were merged by git alone. Main's new functions (`intake_profile_*`) and TWS18's `door_count_all` go through `rows`, so they have the process's limit. Main's mark for a write that waited for the tenant's locks (`markHeldUp`) stands around our transaction code unchanged. Read, and covered by the tests above; no trial of its own.

## Lines of theirs that are gone (order 250)

Compared by script for every file both sides changed, also those git merged alone.

Of main no line is lost. Replaced:
- `platform-api.ts` (40 different lines), `tenant-db.ts` (12): the pool, ping, statement and transaction code that S03b and TWS18 replaced. All are older than our last merge of main; none is new.
- `docs/contracts/tenancy.md` (3): `provision_tenant`, `portal_domain_request` and the sentence after the table, which name `site_domains`.
- `tenant-tables.test.ts` (4): the sums and the title.
- `contract.test.ts`, `testing.ts`, `billing/support.ts` (1 each): the title and two comments that also name `sites.*`.
- `client-functions.test.ts` (2): a comment and a title that name websites.
- `export-delete.test.ts` (1): the list `left`, with `site_previews`. `cron.ts` (1): `domainRecheckJob()` has our argument.
- `client-role.extras.json`, `packages/server/package.json` (1 each): a comma. `contract-frozen.json` (1): the hash of `tenancy.md`.

Of TWS18, outside `autobuild/`, one new line is gone: the one in `ticket.ts` above. Its other missing lines are older text that main or this track has since changed. The door's sources and tests and `packages/server/src/images` equal ef5a4e4d43.

`cron.ts`, `lifecycle/delete.ts`, `lifecycle/export.ts` and `restore/outside.ts` differ from main only by our lines for websites and the door.

## The restore of a tenant (board orders 799, 810)

- **Nothing had to be renamed.** None of our seven tenant tables (4502 to 4508) has a column `version`, read from the catalog of the migrated database. The save counter of a site is `sites.rev`; the number of a site's version is `site_versions.number`.
- The step also takes only tables of kind `restore`. Ours are `keep` (six) and `transient` (`site_previews`), so `VERSIONED` stays as main has it.
- No new test was written, because main's own covers it: "KR2: replaces A's restore tables by the snapshot's in one swap, the kept rows stay" (`swap.test.ts`) makes a real run and compares every row of every `keep` table by its hash, and asks for at least one row in each. That holds `site_versions.number`, the yes in `site_approvals` and `sites.live_approval_id`. It passed.
- **A sentence of ours is not true** (read in the code, not run): the comment in `tenant-tables.ts` and the TWS1S02 line in DECISIONS say old private links are gone after a restore. The swap touches only `restore`, `guard` and `counter` tables (`STAGED` in `restore/stage.ts`), so a link made before a restore goes on working until its 7 days are over. The version it shows is kept too, so I see no harm beyond that. Not changed here: either the sentence or the behaviour is a decision for a step.

## Isolation test (pull request 184)

`readFingerprint` is main's whole; ours in `world.ts` are the entry `platform.site_domains`, the seeded name and its insert. Nothing was added to `NOT_COMPARED`.

## Migrations

- No collision: ours platform 4500, 4501, tenant 4502 to 4508; TWS18 platform 4578 and the new 4579. Main brought platform 4030 to 4034, tenant 1500 to 1502.
- `erp_dev` took the 9 new files, a second run 0. A fresh `erp_test` migrated. No column was renamed, so `erp_dev` need not be built again.
- **Tenant migrations 3811 to 3814 are not in main 9d38f8b310, none of the four.** Only 3810 is there, so `sites.core` stays off for everybody.

## Checks named in the brief

- `node .tmp/prot.mjs`: `missing now: none` for all 18 steps, S01 to S13b; its four lines "touched protected" say `none`.
- `node tools/checks/report.mjs --extras`: exit 1 with one line, `suite kpi:k1 result should be "fail" as in suites.json`. The same line and exit code come from a plain copy of 9d38f8b310, so it is main's: its last K1 run ended at 240 s.

## What the briefs S08b to S13b say that is no longer true

Every path they name was looked up; the missing ones are what the steps themselves make. The new briefs S08a3 and S08c in `handoff/TWS1/next/` were not checked.

- S08b: `stack.mjs` no longer hands `TENANT_SECRETS_KEYS` over by hand: `secretsEnv(name)` in `tools/dev/lib.mjs` gives it to the client API, the worker and the seed and empties it for every other name, so also for the site app. Item 9: a sending's counters are one call now (`door_count_all`), the use of its ticket another; `TABLE_MS` 1,500 and two at once are unchanged. The new secrets listed in merge 2's report still apply; main added none since.
- S09: nothing.
- S10: `minPassed` of `test:e2e` is 199, so "191 to 192" is 199 to 200. The last recorded run took 1,960.8 s with 199 passed, so about 439 s are free, not 310. The sums 15,849 and 12,594 are unchanged.
- S11a: nothing beyond merge 2's note on `JSON_TYPES`.
- S11b: TWS18S13c is done: KWS9 (e) is measured with a new method (`kws9-ratio.mjs`, `kws9-awake.mjs` beside `kws9-load.ts`), the pattern to read for quiet stretches and intervals.
- S12: TWS18S14 is done (no MUST), its repairs are S14b. Reading "4502 to 4509" is still right, 4509 is free. 3811 to 3814 are not there.
- S13a, S13b: the branch to ask is `origin/claude/final-build-tws18-e`, not `claude/final-build-tws18`, which still stands at 18d94bb5c. Of the open steps they list only the acceptance is left, now called TWS18S16c.
- S13b: `report.mjs --extras` has one line on main, not eight. The `Deploy:` line needs 4578 and 4579 too if TWS18 has not been deployed before.

HANDOVER.md still says KWS9 (e) counts for nothing until TWS18S13c: that step is done and its reading is in `kpi.json`, but TWS18's acceptance S16c is open.
