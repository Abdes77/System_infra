STATUS: DONE

# TADL2S02: the wire: state, schedule, total (money)

Built in a separate worktree, beside TADL2S01.

## Done when

1. **Every fixture passes; both KAD14 lines are printed.** `npx vitest run packages/ads-wire-linkedin/test/conformance.test.ts --silent=false --reporter=verbose` prints `KAD14 28 of 28` and `KAD14 extras 3 of 3`. The rules, gaps and planted faults run over both sets ("the harness over KAD14", "the harness over KAD14 extras").
2. **A test each** (`test/run.test.ts`, `test/group-budget.test.ts`): a start that has passed goes out unchanged; `status` is in the body only with `startAgain: true`; every refusal of the brief, for both changing operations; yen (0 digits) and dinar (3 digits) in `setGroupTotal`, also as fixtures.
3. **Generated test**: `mulberry32`, 2,000 inputs for `setRun` and 2,000 for `setGroupTotal`. What must come out is worked out apart from `src`; each input gives a `TypeError` exactly when it must, else exactly the expected body (so no other member), the start of the input, an end after the start and after `ctx.now`, and the account of the context.
4. **Hostile texts and broken answers** run over the three: `injection.test.ts` (each `build*` fixture, and the list of places), `parse-never-throws.test.ts` (`Exceptions of parse: 0 of 5516`). `accountOf` needed no change: `account-of.test.ts` takes the new fixtures by itself, and `run.test.ts` shows it with a foreign id in the input.
5. **`pnpm test packages/ads-wire-linkedin`**: 29 files, 1,876 tests, all passed. `src/wire.ts`, `src/adapter.ts` and `src/account-of.ts` are unchanged (`git diff --exit-code`).
6. **Gate**: `tadl2-checks.mjs` `free`, `scope`, `extras readState setRun setGroupTotal` and `fixtures TADL2S02` say ok. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each end with exit 0. `report` and `verified` read this file, so they were not run by the builder (writing it is the last action).

Verify: exit 0 in 1364.7 s

It was the full `pnpm verify`, under the shared lock, one run, after the last change to code, tests and `docs/DECISIONS.md`.

Five faults planted by hand in `src/run.ts` and taken out again were each found by the tests: `ACTIVE` always sent (4 tests failed), an end equal to now accepted (4), a start in the past moved to now (15), an end one day too late (20), an unreadable member of the schedule read as null (11).

Types in tests: `packages/ads-wire-linkedin/tsconfig.json` covers `src` only. Checked once with a config below `.tmp/` that includes the tests: no error in a file of this step; one that was there before, `test/names.test.ts` line 24 (`isWellFormed` is not in that library setting). Not touched.

Rule 14: no search. The step adds three requests to our own wire with the package's own helpers (`restRequest`, `objectPath`, `update`, `updated`, `moneyAboveZero`, `days.ts`, `idIn`, `readJson`, `parsing`); no dependency added, nothing copied.

Pages opened: on 23 December 2026, version `li-lms-2026-11`, the two pages the brief names and the page of errors:
- `https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11`, read in full. The update sets `totalBudget` with `amount` and `currencyCode`, as ours. It does **not** show `runSchedule` in an update; the schema says that the end is required when a total is set. "A successful response returns a 204 code" stands below the deletion, not beside the update.
- `https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11`, read through quotes the fetch tool made of it, not as whole text. "Reactivate a Completed Campaign" shows `patch.$set` with `runSchedule` `{ end, start }` and `status` `ACTIVE`, with `X-RestLi-Method: PARTIAL_UPDATE`: the same members as ours with `startAgain`. The form without `status` is shown nowhere.
- `https://learn.microsoft.com/en-us/linkedin/marketing/error-responses?view=li-lms-2026-11`, read in full, for the error fixtures.

What no page shows is `confirmed: false` in its fixture; all three notes are `confirmed: false`.

Provides: `linkedinAds` (frozen) and `LINKEDIN_NOTES`, from `@erp/ads-wire-linkedin`
- `linkedinAds.readState: WireOperation<{ kind: 'campaign' | 'ad_group'; id: string }, { id: string; word: string; startAt: number | null; endAt: number | null } | null>`, effect `read`
- `linkedinAds.setRun: WireOperation<{ adGroupId: string; startAt: number; endDay: string; startAgain: boolean }, { id: string }>`, effect `change`
- `linkedinAds.setGroupTotal: WireOperation<{ campaignId: string; startAt: number; endDay: string; totalMinor: number }, { id: string }>`, effect `change`
- inside the package: `wholeSchedule(ctx, { startAt, endDay }): { start: number; end: number }` in `src/run.ts`; `update` and `updated` of `src/changes.ts`
- tests: `EXTRAS`, `ExtraName`, `EXTRA_EFFECTS` in `test/operations.ts`. For S03: add the four names there, to `linkedinAds` and to `LINKEDIN_NOTES`; raise "3 of 3" and the toys and rows of `PLANTED` in `conformance.test.ts`; add to `inputs` (injection) and `SUCCESS` (parse-never-throws).

Deviations: none in behaviour; four small points:
- `readState` is `unreadable` also for an answer without an id or without a status (line in `docs/DECISIONS.md`).
- The test of broken answers gives the extras their cases on top of the 5,000, so none of the 28 gets fewer (line in `docs/DECISIONS.md`).
- `surface.test.ts`: the title of the first test still says "wire and WIRE_NOTES and no other", because the brief keeps every other line; a comment below it names the two new exports.
- `docs/ARCHITECTURE.md` ("LinkedIn ads wire", public surface) does not name the two new exports yet; it is not among the files of this step.

For the reviewer and S10, S11:
- The page of errors shows a `PARTIAL_UPDATE` with a start in the past refused as `DATE_TOO_EARLY`. The page of campaigns wants the original start, which lies in the past for a campaign that ran. Whether LinkedIn takes an unchanged start that has passed is therefore open until the live check; a refusal is a 400, read as `not_applied`. It stands in the note of `setRun`.
- `startAgain: true` starts a paused LinkedIn campaign too. The wire cannot know that; the caller decides (Q41.1591).

Skipped: none in this step. Nothing was sent to LinkedIn; its live check belongs to a later step.

Size: 154 + 580 (lines added: code, tests; JSON not counted)
