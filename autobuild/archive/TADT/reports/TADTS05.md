STATUS: DONE

TADTS05 · Reading campaigns, ad groups and ads, and finding by marker

Verify: exit 0 in 1041 s

This step was started in another container and finished here. The code is that of commit da16b8a3. It was checked again against the brief and TikTok's pages, and nothing in it had to be changed. This session changed only this report.

Built: `src/{objects,find,days}.ts`, their lines in `src/index.ts`, `src/notes.ts`, `src/vendor/words.json` and `test/open.ts`; 33 fixtures; `test/{objects,find,days,days.node}.test.ts` with the shared `test/days-run.ts`; nine lines in `docs/DECISIONS.md`, three in `docs/HUMAN_TODO.md`, six in `autobuild/FINDINGS.md`.

Checked again in this session: the eight pages of the brief were downloaded anew. Compared with them: the filters, their default for removed objects, the page sizes, the budget modes and strategies, the operation statuses, the Smart+ types and the secondary statuses. The notes of all 33 fixtures and the addresses of the build fixtures were read; not every fixture body was compared field by field again.

## Done when

1. Fixture check of the plan: check 3 of `autobuild/plan.json`, run as written, exit 0. Checks 1 (contract hash), 2 (package tests) and 4 (behaviour script) exit 0 too. Fixtures (build / answer / error): `listObjects` 6 / 7 / 2, `getObject` 3 / 4 / 2, `findByMarker` 3 / 4 / 2.
2. Build and answer fixtures for each kind and stage: yes. A hand-made campaign beside a Smart+ one appears once (`objects.test.ts`, "has a hand-made campaign beside a Smart+ one, each once"); rows of `/ad/get/` with either Smart+ value never (`answer-ads-manual`, "drops the rows of ad that stage one has, and no others").
3. Every secondary status of the enumeration stands in the review table: compared with the 126 entries copied into `objects.test.ts` (120 of doc 1737174886619138, six of doc 1843317378982914). A script over the downloaded pages found five more names, all in rows of "Material secondary status" (`material_second_status_list`), a field that this step does not read; if one came all the same, its review would be `unknown`.
4. A budget that raises itself, an unknown budget mode, an unknown status, an id of 19 digits: each has a test in `objects.test.ts`.
5. Every build fixture holds `STATUS_ALL` (a test reads all 12); a deleted campaign, ad group and ad come back as `removed` (fixtures and a test over all six deleted statuses, on both paths).
6. `findByMarker` returns two matches when there are two, and none for a marker that only resembles (`find.test.ts`, for each kind).
7. The gate's commands:
   - `pnpm --filter @erp/ads-wire-tiktok typecheck`: exit 0.
   - `pnpm exec biome check packages/ads-wire-tiktok`: "Checked 133 files. No fixes applied."
   - `pnpm test packages/ads-wire-tiktok`: 24 files, 915 tests passed.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   - Full verify: `VERIFY-END exit 0 in 1041 s`, on the first run in this container, with nothing beside it. 1,426 test files passed and 26 skipped; 51,656 tests passed, 46 skipped, 0 failed. None of the skipped tests is in this package (check 2 refuses skipped tests). The typecheck phase took 0.4 s, after the run of `--only typecheck` just before.
8. The headings are below.

Checks 5 and 6 of the plan read this report and could not be run before it was written.

## Earlier red runs, in the old container

Five full runs there ended with exit 1, each in tests outside this package; every failing file passed alone. No test, limit or timeout was changed. They stand in `autobuild/FINDINGS.md` as TADT-TADTS05-1 to -6.

| Test | Red in runs | Limit passed there | In the green run here |
| --- | --- | --- | --- |
| `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff …" | 1 | 120 s | 3.0 s |
| `packages/server/test/isolation/print.test.ts`, "T10A case 8: tenant job print.render …" | 2, 3, 5 | 5 s | 2.5 s |
| same file, "… print.outputs.cleanup …" (after the case above) | 2, 3, 5 | none: "what of tenant B changed" not empty | passed |
| `packages/server/test/auth/signin-takeover.test.ts`, "unknown address and no password look the same" | 2 | 50.9 ms apart, limit 50 | passed |
| `packages/db/test/storage-state.test.ts`, "currentTenantStorage throws outside a tenant transaction …" | 3 | none: looks like a race | passed |
| `tools/kpi/test/kpi.test.ts`, "runSuite" (`beforeAll`) | 3, 4 | 10 s | passed |
| `packages/records/test/scope-index-review/implies.test.ts`, "over 4,000 generated rules …" | 5 | 5 s (5.4 s) | 1.7 s |

The five runs took 1,790 to 1,915 s, the green one here 1,041 s. That fits the earlier builder's view that the old container was slow; one green run does not prove it for the case that looks like a race.

Not confirmed:
- listObjects: whether `budget_auto_adjust_strategy` comes with every daily budget of the Smart+ path. The page lists the field, the rows of its example lack it. Without it the budget is null.
- getObject: whether an unknown id gives an empty list (read as null) or the error 40007; `total_page` of an empty list.
- findByMarker: how the loose name filter treats a marker in brackets; how long after a creation the lists show the object.
- All stand in `WIRE_NOTES` and in `docs/HUMAN_TODO.md` as three TADT-5 lines. The fixtures that rest on them have `confirmed: false`; the delay after a creation has no fixture.

For the chain session:
- If TikTok really leaves `budget_auto_adjust_strategy` out when it is `UNSET`, our own campaigns read `dailyMinor: null`, the guard refuses every raise in that account, and a read-back after `setBudget` (TADTS09) cannot confirm the amount. It is the safe side, as the brief asks, but the first thing to settle with a live account.
- `listObjects` does not see Promote campaigns (made in the TikTok app) or TopView ads: TikTok leaves both out unless asked for them alone (docs 1785880454546433, 1739315828649986), and Q41.912 has two stages. What they spend is missing from the list, and by default from the reports too (TADTS10). Seeing them needs a third stage; a Promote campaign has no readable budget, so it would stop every raise in its account. That is a decision for the chain session.
- A budget scheduled for tomorrow on a Smart+ ad group cannot be seen: its page has no field for it.
- `getObject` gives null for an object made by hand (Smart+ path only, as the brief says): null does not mean that it is gone.
- TADTS06: `src/days.ts` has `dayInZone`; `test/days-run.ts` is the place for the tests of the other direction.

Rule 14: no search was made and nothing was copied. Days use `Intl.DateTimeFormat`, as the brief says; `THIRD_PARTY.md` is unchanged.

Deviations:
- A non-`UNSET` strategy makes `lifetimeMinor` null too, not only `dailyMinor`. (DECISIONS)
- An ad group with a `scheduled_budget`, and a budget of 0 under a mode that needs one, have no known budget. The brief does not speak of either. (DECISIONS)
- `endDay` is read only with `schedule_type` `SCHEDULE_START_END`, else null. (DECISIONS)
- The marker does not count inside a longer run of letters and digits. (DECISIONS)
- A `parentId` for a campaign is refused with `not_supported`; a row without its parent's id is read with `parentId: null`. (DECISIONS)
- The review follows the secondary status alone, also for a paused object: TikTok then gives a `…_DISABLE` status, which the table maps to `unknown`.
- `test/days-run.ts` is not among the owned paths; it holds the tests that both day files run, like `cursor-run.ts`.

Skipped: the live check `node tools/ads/live-tiktok.mjs` (built by TADT2, needs a TikTok account): `docs/HUMAN_TODO.md`, TADT-5.
