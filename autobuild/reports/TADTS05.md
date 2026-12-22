STATUS: BLOCKED

TADTS05 · Reading campaigns, ad groups and ads, and finding by marker

The code is finished and every check of the package is green. One "Done when" item is missing: no full `pnpm verify` was green on this container.

Full verify: not green, to be run on the new container.

Built: `src/{objects,find,days}.ts`, their lines in `src/index.ts`, `src/notes.ts`, `src/vendor/words.json` and `test/open.ts`; 33 fixtures; `test/{objects,find,days,days.node}.test.ts` with the shared `test/days-run.ts`; nine lines in `docs/DECISIONS.md`, three in `docs/HUMAN_TODO.md`, six in `autobuild/FINDINGS.md`.

## Done when

1. Fixture check of the plan: exit 0. Checks 1 to 4 of `autobuild/plan.json` (contract hash, package tests, fixture check, behaviour script) were run as written, all exit 0. Fixtures (build / answer / error): `listObjects` 6 / 7 / 2, `getObject` 3 / 4 / 2, `findByMarker` 3 / 4 / 2.
2. Build and answer fixtures for each kind and stage: yes. A hand-made campaign beside a Smart+ one appears once (`objects.test.ts`, "has a hand-made campaign beside a Smart+ one, each once"); rows of `/ad/get/` with either Smart+ value never (`answer-ads-manual`, "drops the rows of ad that stage one has, and no others").
3. Every secondary status of the enumeration stands in the review table: compared with the 126 values copied into `objects.test.ts` (120 of doc 1737174886619138, six of doc 1843317378982914).
4. A budget that raises itself, an unknown budget mode, an unknown status, an id of 19 digits: each has a test in `objects.test.ts`.
5. Every build fixture holds `STATUS_ALL` (a test reads all 12); a deleted campaign, ad group and ad come back as `removed` (fixtures and a test over all six deleted statuses, on both paths).
6. `findByMarker` returns two matches when there are two, and none for a marker that only resembles (`find.test.ts`, for each kind).
7. The gate's commands: `pnpm --filter @erp/ads-wire-tiktok typecheck` clean; `biome check` "No fixes applied"; `pnpm test packages/ads-wire-tiktok` 24 files, 915 tests passed; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0. **Not met: the full verify** (next section).
8. The headings are below.

## The full runs, all red

No test of `packages/ads-wire-tiktok` failed in any of them. Every failing file passed when run alone afterwards. No test, limit or timeout was changed.

| Run | Result | Failing test | Limit passed | Alone |
| --- | --- | --- | --- | --- |
| 1 | exit 1 in 1,915 s | `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff …" | 120 s timeout | 40 of 40 |
| 2 | exit 1 in 1,807 s | `packages/server/test/isolation/print.test.ts`, "T10A case 8: tenant job print.render …" and, after it, "… print.outputs.cleanup …" | 5 s timeout; then "what of tenant B changed" | 17 of 17 |
| 2 | | `packages/server/test/auth/signin-takeover.test.ts`, "unknown address and no password look the same" | 50.9 ms, limit 50 | 34 of 34 |
| 3 | exit 1 in 1,897 s | `print.test.ts`, the same two | 5 s timeout | 17 of 17 |
| 3 | | `packages/db/test/storage-state.test.ts`, "currentTenantStorage throws outside a tenant transaction …" | none: a late read still succeeded, looks like a race | 28 of 28 |
| 3 | | `tools/kpi/test/kpi.test.ts`, "runSuite" (`beforeAll`) | 10 s hook timeout | passes |
| 4 | exit 1 in 1,790 s | `tools/kpi/test/kpi.test.ts`, "runSuite" (`beforeAll`) | 10 s hook timeout | passes |
| 5 (new `erp_test`) | exit 1 in 1,805 s | `print.test.ts`, the same two | 5 s timeout | 17 of 17 |
| 5 | | `packages/records/test/scope-index-review/implies.test.ts`, "over 4,000 generated rules …" | 5 s timeout (5.4 s) | 3 of 3 |

- Two more starts are not counted. The very first was killed by a restart of the container after about 17 minutes. One between runs 3 and 4 ended after 11 s at lint through my own mistake: a timing check with `--reporter=json` had left `.vitest/json/output.json` in the repository; I removed it.
- Between runs 2 and 3 I ran `VACUUM ANALYZE` on the local `erp_test`; it did not help.
- Before run 5 `erp_test` (1,044 MB) was dropped and made again (24 MB), as the orchestrator asked. It did not help either: 1,790 s before, 1,805 s after.
- The likely cause is the container. Against the green run of TADTS04 (1,237 s, before the restart) tests take a median 1.5 times as long, plain computation without a database included: `implies.test.ts` 1.9 s then, 5.4 s now.
- `print.render` took 4.2 s of its 5 s even in that green run, so it may fail on the next slow machine too.

`.tmp/tadt/verify-TADTS05.json` and `.log` hold run 5 (exit 1), so the gate refuses them until a new run replaces them. The logs of the runs are `.tmp/tadt/verify-TADTS05-run1.log` to `-run5.log`.

Not confirmed:
- listObjects: whether `budget_auto_adjust_strategy` comes with every daily budget of the Smart+ path. The page lists the field, the rows of its example lack it. Without it the budget is null.
- getObject: whether an unknown id gives an empty list (read as null) or the error 40007; `total_page` of an empty list.
- findByMarker: how the loose name filter treats a marker in brackets; how long after a creation the lists show the object.
- All stand in `WIRE_NOTES`, in fixtures with `confirmed: false` and in `docs/HUMAN_TODO.md` as three TADT-5 lines.

For the chain session:
- The full verify must be run to its end on the new container; until then this step is not done.
- If TikTok really leaves `budget_auto_adjust_strategy` out when it is `UNSET`, our own campaigns read `dailyMinor: null`, the guard refuses every raise in that account, and a read-back after `setBudget` (TADTS09) cannot confirm the amount. It is the safe side, as the brief asks, but the first thing to settle with a live account.
- `listObjects` does not see Promote campaigns (made in the TikTok app) or TopView ads: TikTok leaves both out unless asked for them alone (docs 1785880454546433, 1739315828649986), and Q41.912 has two stages. What they spend is missing from the list, and by default from the reports too (TADTS10). Seeing them needs a third stage; a Promote campaign has no readable budget, so it would stop every raise in its account. That is a decision for the chain session.
- A budget scheduled for tomorrow on a Smart+ ad group cannot be seen: its page has no field for it.
- `getObject` gives null for an object made by hand (Smart+ path only, as the brief says): null does not mean that it is gone.
- TADTS06: `src/days.ts` has `dayInZone`; `test/days-run.ts` is the place for the tests of the other direction.
- The failing tests above stand in `autobuild/FINDINGS.md` as TADT-TADTS05-1 to -6.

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
