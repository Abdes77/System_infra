STATUS: BLOCKED

`pnpm verify` on the branch ends with exit 1 at `pnpm lint`: one line of TWS18's file `packages/server/src/sites/door/browser/ticket.ts` breaks main's new lint rule, and this task forbids changing that file. Everything else is green. See "What blocks".

Merge 1: 0e3f77d39ac9ffab7700b9394ff34ddf98340f65, main 0255113b2199715b8012059919201333de6dfa66
Merge 2: 7c8b38fddf009ffe122461d99c5995438ccbe7cb, TWS18 18d94bb5c8ac620dd81b1e97f4339bb00518a1e1
Repairs: 5bdfd6362 (test files and a decision line only). Nothing is pushed.
Main moved during the work to 1a4435b2d (one commit, #207, the owner's order of the groups); not merged.

## What blocks

- `packages/server/src/sites/door/browser/ticket.ts:116`, `if (!kept()) fresh();`: `lint/nursery/noFloatingPromises`, an error since main's `biome.json`. TWS18's `biome.json` at 18d94bb5c does not have the rule, main does not have the file: neither is red alone, only together.
- Proposed repair, one word: `if (!kept()) void fresh();`. By reading, `fresh()` cannot reject (`ask` catches everything). Tried in a throwaway worktree of 5bdfd6362: `biome check .` had no error left. It is NOT in the branch. TWS18's owner is away until 29 December, so somebody who may change the file has to decide.

## What was run on 5bdfd6362

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 1 after 189 s at `pnpm lint`, which stopped the tests (`.tmp/verify-TWS1-merge.out`) |
| `node tools/verify.mjs --only test` | exit 0 in 3,685 s; 2,294 files and 91,990 tests passed, 34 files and 63 tests skipped (`.tmp/verify-TWS1-merge-tests.out`) |
| `--only typecheck`, `--only check` | exit 0 |
| `--only lint` | exit 1, the one error above |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | exit 0 |
| `apps/client/test/page-data-settings.test.tsx` alone | exit 0 at the first try |

There is no `Verify: exit 0` line, because it is not true.

Before 5bdfd6362 the targeted run (sites, isolation, db, api-contract, door, images, `@erp/site`, kws9, build) had 1 red of 10,171: the export case under "Repairs". None of the tests known to be red by chance was red in the full test run.

Not run: `pnpm test:e2e`, any `kpi:` command.

## Conflicts of merge 1 (main)

- `autobuild/FABLE_OWED.md`: main's file and our row on the sql-isolation slices.
- `docs/DECISIONS.md`: both sides, ours last. Our merge line for `docs/contracts/tenancy.md` (973dffc8) became a change record with the same review: main names its parent 3551e7cf too, and a hash can be a merge parent once.
- `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts`: both; the `sites.*` keys last, also in the title.
- `packages/db/src/schema/platform.ts`, `schema/tenant.ts`, `tenant-tables.ts`, `test/tenant-rows.ts`, `test/client-role.extras.json`: both.
- `packages/db/test/tenant-tables.test.ts`: main's, with 70 keep (68 without the feed) and six transient.
- `packages/server-admin/src/procedures/delete.ts`, `export.ts`: main's. Main moved deletion and export to `src/lifecycle/`; our two lines for `site_domains` are there now.
- `packages/server-admin/test/export-delete/export-delete.test.ts`: both; our case uses main's `downloaded`.
- `packages/server/package.json`, `src/app.ts`, `src/cron.ts`, `src/jobs/index.ts`: both.
- `packages/server/src/middleware/runtime.ts`: main's (`fresh` beside `get`) with our parameter `ttlMs`.
- `packages/server/src/testing.ts`, `test/billing/support.ts`: main's comments with the `sites.*` keys.
- `packages/server/test/isolation/world.ts`: main's, with our lines (below).
- `tools/contract-frozen.json`: recorded again, with its merge line.
- Not in conflict, added: `packages/server/test/isolation/lifecycle.test.ts` seeds a website name and expects it in the export.

## Conflicts of merge 2 (TWS18)

- `autobuild/HANDOVER.md` (no conflict): it is TWS18's hand-over and came in with the merge; ours is `autobuild/handoff/TWS1/HANDOVER.md`.
- `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`: ours, unchanged against 6fff76e3d. TWS18's own copies are therefore only on its branch.
- TWS7's reports and briefs (deleted at TWS18, moved by main): main's place, `autobuild/archive/TWS7/`.
- `autobuild/kpi.json`: main's readings (CHAIN.md rule 5) and TWS18's KWS9 as it stands there. Nothing was measured again. **Its pass for KWS9 (e) must not be relied on**: TWS18's own hand-over (`autobuild/HANDOVER.md`) says that reading "counts for nothing", its method passed or missed by chance; S13c measures again.
- `docs/` ARCHITECTURE, BUILD_REPORT, DECISIONS, HOWTO, KPI_LOG, THREAT_MODEL, `contracts/tenancy.md`, `.env.example`, `pnpm-workspace.yaml`, `tools/checks/pins.mjs`, `vitest.config.ts`: both sides.
- `pnpm-lock.yaml`: main's, then `pnpm install`. `tools/contract-frozen.json`: recorded again, with its merge line.
- `packages/db/src/contract.ts`, `schema/platform.ts`, `test/client-role.extras.json`, `packages/server/package.json`, `src/cron.ts`, `test/isolation-inputs/platform-api.ts`, `test/isolation/client-functions.test.ts`: both.
- `packages/db/src/platform-api.ts`: joined by hand, **worth a review**. TWS18's `withinLimit` and `PlatformTimeout` stand beside our `setDbLimits`. A call with its own `limitMs`, and `pingDb`, end at the shorter of the two limits and throw `PlatformTimeout`; other statements keep `onOneConnection`.

## Lines of main or TWS18 that are gone

Every file both sides had changed was compared by script, also those git merged by itself.

- Main, replaced on purpose by TWS1's version: 3 rows of `tenancy.md` (they now name `site_domains`), pool, ping and statements in `platform-api.ts` (S03b), `domainRecheckJob()` in `cron.ts`, a comment in `emails/index.ts`, a comment and a title in `client-functions.test.ts`; and the counts, titles, comments and commas named above. In `tools/build/functions.mjs` TWS18 replaced one import line.
- TWS18: only lines main has newer: TWS7's files (`packages/site`, `markdown.ts`, `tools/kpi/sites/lib.mjs`, `kws2.mjs`, `sites.test.ts`, one HOWTO line), `egress-only.mjs`, three packages in the lock file, the K1 reading, old CI fixtures. `packages/site` equals main; door, images and `kws9*` equal 18d94bb5c.

## Fingerprint

- Ours: the entry `platform.site_domains` in `readFingerprint`, the seeded name of each tenant (`siteHost`).
- TWS18's `platform.door_marks` has no `tenant_id`, `organization_id` or `reference_id` (key, count, end), so nothing was added.
- `NOT_COMPARED` is not in main 0255113b2 or in 1a4435b2d; pull request 184 is still to come.

## Repairs after the merges

- The export case of a split and a legacy tenant is two cases now, every expectation kept. It took 4,733 ms on main itself and 5,007 to 5,032 ms with our seven tables, over the 5 s of a case; now 2.4 s and 2.1 s.
- A new case in `packages/db/test/db-limits.test.ts` proves the shorter of the two limits.
- The clone was shallow and `frozen.mjs --reviewed` needs the history: `git fetch --unshallow`.

## Migrations

No collision: platform 4500, 4501, 4578; tenant 4502 to 4508. The existing `erp_dev` took 25 files and then 4578; databases made from nothing migrated too.

## Protect lists

`node .tmp/prot.mjs`: `missing now: none` for every step, S01 to S13b.

## What the briefs S06 to S13b say that is no longer true

- All: TWS7 is complete in main (every step done, archived in `autobuild/archive/TWS7/`). TWS18S10, S11b (it took the place of S11), S12 and S13 are built and reviewed. "12 to 30 minutes" for a full verify is far too low: the tests alone took 61 minutes here.
- S06: the four steps it needs (TWS18S01, S03, S11b, S12) are done and reviewed at 18d94bb5c. `@erp/site` is not yet a dependency of `packages/server`; the step adds it. `ObjectStore` is in `object-store.ts` from line 96, its two `write` at 401 and 689. The names in the table exist.
- S08a2: `for=` and `DOOR_RULES` are built, and **`DOOR_RULES` is empty**: `ticketAnswer` answers 400 `bad_request` for every `for`, or without one, until a track adds its line. Its tests must pass `rules` in the third argument (`DoorDeps`), and the route needs a way to do so.
- S08b: `FUNCTION_FILES` is built, `writePictureThread` is gone. An entry knows only `threads` and `wasm`, and `writeFunctionFiles` loops over both, so `site/site.js` and `site/fonts/*` need a third kind there; `tools/build/functions.mjs` is not on the protected list. Port 3103 is free. With `platformConnections: 2` the door, which runs up to 2 statements at once for at most 1.5 s, can hold the whole platform pool.
- S09: `picture_unavailable` is built. Its lines for UI_DEFERRED.md are overruled by order 79. The billing matrix has new lines from main.
- S10: the acceptance limits add up to 15,849 of 16,200 s, not 16,195; the core ones to 12,594 of 12,600 s. `minPassed` of `test:e2e` is 191.
- S12: its text names TWS7S11 and TWS18S14 as the reviews of those parts; the first is done, the second open. Deletion and export of names are in `packages/server-admin/src/lifecycle/`.
- S13a, S13b: the open steps are TWS18S13c, S13b, S14, S14b, S15 and S16; nothing of TWS7. S13b will move `door/browser/ticket.ts` to `@erp/site`. S13b's rows in UI_DEFERRED.md are overruled as in S09. `report.mjs --extras`, which S13b must bring to exit 0, is red on main 0255113b2 with the same 9 lines.

## Wrong in others' files

- TWS18: the lint error above. Its HOWTO example in "Add a public endpoint to sites" uses the rule `contact`, which has no line in `DOOR_RULES`, so `openDoor` would throw.
- Main: `report.mjs --extras` is red. The export case above was at 95 % of its limit there; any track that adds tenant tables would have met it.
