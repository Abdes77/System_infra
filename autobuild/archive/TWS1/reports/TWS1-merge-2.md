STATUS: DONE

Merge: 8fc5719724a6cb21b56866f37ec721f2408f9d44, main 2e056ed73a9a941b10f929c5b5b0e13e710cf89b into 0e35084b6 (S08a1, built and not yet reviewed)
Repairs: none were needed, so there is no second commit. The commit after it, 1cfafb5a0 (hand-over), is the chain session's.

There is no `Verify:` line: the full `pnpm verify` was not run; the independent reviewer runs it next.

## What was run

All on the content of 8fc571972. Nothing was cut off by the pause: both test runs had ended with exit 0 before it.

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each, run again after the merge commit |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | exit 0 each (the clone is not shallow) |
| tests the brief names: `packages/db/test`, `packages/server/test/` sites (with the door), isolation, images and billing-stage, `packages/api-contract/test`, `packages/server-admin/test/export-delete`, `packages/site`, `tools/checks`; and the isolation tests of `server-admin/test/fleet` and `records/test/rollup` | exit 0 in 768 s; 355 files, 10,876 tests passed, none skipped (`.tmp/m2-tests.out`) |
| more: every other test file that reads the feature keys or the cron jobs; connectors, background, advertising and billing of `packages/server/test`; restore of `packages/server-admin/test`; `tools/build/test`; `packages/egress` | exit 0; 178 files, 5,178 tests passed, 1 file and 3 tests skipped (`.tmp/m2-tests2.out`) |
| `apps/client/test/page-data-settings.test.tsx` alone | 12 passed at the first try |

`erp_test` was dropped and set up again before the tests, which migrated it from nothing.

Not run: the full `pnpm verify`, `pnpm test:e2e`, `test:a11y`, every `kpi:` command, and all test files outside the two lists.

## The 23 files in conflict

- `autobuild/FABLE_OWED.md`, `autobuild/FINDINGS.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`: both sides, main's first.
- `autobuild/kpi.json`: main's readings and TWS18's KWS9, equal to the one at 18d94bb5c. No reading added.
- `docs/ARCHITECTURE.md`: both sides, main's sections first.
- `docs/BUILD_REPORT.md`: main's text whole and unchanged, then the section of TWS18. `findings.mjs --report --write` had nothing to change.
- `docs/DECISIONS.md`: both sides, ours last, under a new heading "Final build, track TWS1 (with TWS18)". One old line was rewritten, see "Not mechanical".
- `packages/api-contract/test/contract.test.ts`, `packages/config/src/features.ts`: both; main's `advertising.*` keys, then `sites.*`, also in the title.
- `packages/db/src/contract.ts`: both; the door's three functions, main's ten `ads_*`, then the types of both.
- `packages/db/src/platform-api.ts`, `packages/db/src/tenant-db.ts`: joined by hand, see below.
- `packages/db/src/schema/platform.ts`: both, every table whole.
- `packages/db/test/client-role.extras.json`: both.
- `packages/server-admin/test/export-delete/export-delete.test.ts`: both; our website case, then main's two advertising cases.
- `packages/server/src/cron.ts`: both; `doorCleanJob()` before `feedExpireJob()`, then main's `adsManagersJob()`; the rates fetch stays last.
- `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`: main's comment with the `sites.*` keys added.
- `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/client-functions.test.ts`: both.
- `tools/checks/pins.mjs`: both; main's `exactForms` for `@duckdb/node-api` is there.
- `tools/contract-frozen.json`: main's, then `pnpm contract:record`, with its merge line for `docs/contracts/tenancy.md`.

The lock file was merged by git; `pnpm install` changed nothing in it.

## Not mechanical: worth a review

**`platform-api.ts`, two hunks.**
1. `poolOf`: main gave the pool `types: JSON_TYPES`; ours sizes it by `setDbLimits` and adds `eager_types` when a size is set. The pool now has all of it: `max` is the process's own number, else 4 as on main; `types` stands after the spread, because main's check `json-types` refuses a spread behind it.
2. The list of functions: the door's three, then main's ten `ads_*`. The door's two keep their `limitMs`.

Git merged the rest: main's `objectOf` (plans and trial limits stored as a JSON string) and its two new error codes. Main did not touch `rows`, `pingDb` or the transactions, so `withinLimit`, `PlatformTimeout`, `onOneConnection` and the shorter of two limits are as reviewed in merge 1. Main's new functions go through `rows` and so have the process's limit too.

**`tenant-db.ts`, two hunks.**
1. Imports: main's `JSON_TYPES` and our three names from `platform-api.ts`.
2. `driverPool`: main's `types: JSON_TYPES` in the place of our copy of the same two types, again after the spread. `asJsonText` is gone, as on main. Pool sizes, `sharingPool`, `connect_timeout`, `oneStatement` and the statement timeout are unchanged.

**`contract.ts`, one hunk:** additions only.

Tried on `erp_test`, reading only, in a process without `setDbLimits` and in one with 3, 2 and 2,000 ms: a text for `$1::jsonb`, `$1::text::jsonb` and `$1::json` arrives as an object or array on the platform pool and the tenant pool, inside and outside a transaction.

**A line of `docs/DECISIONS.md` was rewritten.** The contract record ff415b42 of merge 1 was a merge line that names main's aabc31b3. A merge line of main now names that hash too, and a hash can be a merge parent once (`docs/HOWTO.md`). It is a change record now, with the review of S01, as was done with 973dffc8 in merge 1.

**`json-types`:** only the two pools above needed a change. Our `$n::jsonb` in SQL stays: with these types it stores the same as `$n::text::jsonb`, and main's own store writes it too.

## Lines of main that are gone (order 250)

Compared by script for every file both sides changed, also those git merged alone. No line is lost; these were replaced:

- `platform-api.ts` (40 different lines), `tenant-db.ts` (12): the pool, ping, statement and transaction code that S03b and TWS18 replaced. Main's lines there are older than its last merge; the only new ones, the two pool options, are kept.
- `docs/contracts/tenancy.md` (3): `provision_tenant`, `portal_domain_request` and the sentence after the table, which now name `site_domains`.
- `export-delete.test.ts` (15): `idsOf` moved out of its case, a comment, and the list `left` with `site_previews` added; from merge 1.
- `client-functions.test.ts` (2): a comment and a title that name websites now.
- `contract.test.ts`, `testing.ts`, `billing/support.ts` (1 each): the title and the two comments named above.
- `cron.ts` (1): `domainRecheckJob()` has our argument.
- `client-role.extras.json`, `packages/server/package.json` (1 each): a comma.
- `contract-frozen.json` (1): the hash of `tenancy.md`.

Of our side only lines went that main has newer. Among them are the K1, K2, K3, K4 and K6 readings, the security line of BUILD_REPORT, and one DECISIONS line and the file `packages/db/test/feed-lock.ts`, which main removed itself.

## Isolation test (pull request 184)

- `readFingerprint` is main's whole. Ours in `world.ts`: the entry `platform.site_domains`, and the seeded name (`siteHost`) of each tenant. Nothing was added to it in this merge.
- Nothing was added to `NOT_COMPARED`. `platform.site_domains` is our only platform table with one of the three columns; `site_switch` and `door_marks` have none.
- Tried: without our entry `org-units.test.ts` and `platform-api.test.ts` fail with "compares nothing of platform.site_domains". Put back, both pass (773 tests).

`lifecycle/delete.ts` and `export.ts` keep their line for `site_domains`. Main's deletion now locks the tenant's row first; our line stands after that lock.

## Migrations

- No number twice: platform 4500, 4501 and 4578, tenant 4502 to 4508; main brings platform 3900 to 3902, 4100 and 4101.
- `erp_dev` took main's 5 files, a second run 0. A fresh `erp_test` took 209 files.
- **Tenant migrations 3811 to 3814 are not in main 2e056ed73, none of the four.** Only 3810 is there, so `sites.core` stays off for everybody.

## Not this track's text

- `autobuild/plan.json`, `SPEC.md`, `PLAN_REVIEW.md`, and `steps/TWS1*`, `reports/TWS1*`, `specs/TWS1`, `handoff/TWS1` were unchanged by the merge commit. `state.json` was already changed by the orchestrator before the merge and is left as it was, uncommitted.
- Pull request 207: `autobuild/tracks/part-*.json` and `tracks.json` did not conflict, because this branch never changed them. They equal main, priority values included.
- `packages/site` equals main. The door and the pictures equal 18d94bb5c apart from the ruled word in `browser/ticket.ts`. No fault was found there.

## Checks named in the brief

- `node .tmp/prot.mjs`: `missing now: none` for all 18 steps, S01 to S13b; its four lines "touched protected" say `none`.
- `report.mjs --extras` is still red on main: exit 1 in a worktree of 2e056ed73 (removed again) and exit 1 here, with the same 8 lines: K3's verdict, the results of `kpi:k3` and `staff-roles`, and no row for `signin:takeover`, `signin:routes`, `signin:existing-sessions`, `signin:library-facts` and `ai:actions`.

## What the briefs S08a2 to S13b say that is no longer true

Every path they name was looked up. The missing ones are what the steps themselves make (`apps/site`, `e2e/sites.spec.ts`, `packages/site/dist/site.js`, the archive).

- S08a2, S09, S13a: nothing.
- S08b: `.env.example` has new secrets of main that the list in `health.ts` must refuse: five `OAUTH_*_ADS_SECRET`, `ADS_MICROSOFT_DEVELOPER_TOKEN`, `ADS_MANAGER_PRIVATE_KEY`, `ADS_MANAGER_PUBLIC_KEY` (public, but the test finds it by its name), `FINDER_S3_ACCESS_KEY_ID` and `FINDER_S3_SECRET_ACCESS_KEY`. `FINDER_IMPORT_DATABASE_URL` is a secret whose name the planned test does not catch: name it by hand. `stack.mjs` gives the staff processes `NO_CLIENT_KEYS` from `tools/dev/lib.mjs`, a pattern for item 4. Port 3103 is still free.
- S10: "2,090 s of 2,400 s, about 310 s free" is too good. That run is of 23 December with 190 tests; main has since added 13 (`e2e/two-users.spec.ts` 9, `e2e/device/says-offline.spec.ts` 4), and `minPassed` is still 191. Measure the suite first; "191 to 192" then no longer fits the count. The sum of all limits, 15,849 of 16,200 s, is unchanged.
- S11a, S11b: every connection a script under `tools/kpi` opens needs `types: JSON_TYPES`, last in options written in the call, or `json-types` turns `pnpm check` red. Files under a `test/` folder are exempt.
- S12: 3811 to 3814 are not there, so its branch "not all there" applies. Staff transactions that write what belongs to a tenant now take the tenant's row first (`packages/server-admin/src/tenant-lock.ts`); question 2 may try a deletion against `site_domain_request`.
- S13b: its "eight lines" of `report.mjs --extras` are still right.
