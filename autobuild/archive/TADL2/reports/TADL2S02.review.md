# Review of TADL2S02: the wire: state, schedule, total (money)

By an agent that did not see the work. No error was found in what the three operations send or read. Four problems, three repaired.

**OPEN, for the chain session: the gate's `report` check is red.** See problem 1.

## Problems

1. **MUST, not repaired here.** `tadl2-checks.mjs report TADL2S02 'Rule 14:' 'Provides:' 'Pages opened:'` fails: in `autobuild/reports/TADL2S02.md` line 33 `Provides:` stands alone and its answer starts on the next line (contract, section 5). Rule 11 lets a reviewer write only its own report, so the builder's is untouched. The repair is to join line 33 with the first item below it: ``Provides: `linkedinAds` (frozen) and `LINKEDIN_NOTES`, from `@erp/ads-wire-linkedin` ``. Tried on a copy outside the tree: the check then says ok. Nothing else in that report fails.
2. **SHOULD, repaired.** Two fixtures said `confirmed: true` for an answer no page shows. `readState/answer-completed.json`: the page shows no answer with `COMPLETED` (the note of `readState` says so itself). `readState/answer-group.json`: the page's sample without an end is `ACTIVE`, the fixture has `DRAFT`. Both are `confirmed: false` now, and their notes say what is not shown.
3. **SHOULD, repaired (money, for S10 and S11).** The note of `setRun` read as if only `startAgain: true` could start spending. A LinkedIn campaign that is `ACTIVE` and stands still only because its end was reached (`CAMPAIGN_END_DATE_HOLD`, a serving status apart from `status`) may run again with a later end alone. The note says it now and tells the caller to treat each call as one that can start spending. The request is as the brief settles it.
4. **SHOULD, repaired.** The same for a group: the note of `setGroupTotal` did not say that a later end or a higher total may start a stopped group again. It does now.

Problems 3 and 4 follow from the serving statuses on LinkedIn's pages; nothing was tried against LinkedIn. One assertion each holds the notes (`test/run.test.ts`, `test/group-budget.test.ts`).

Changed after the full run: `packages/ads-wire-linkedin/src/notes.ts` (text of two notes), `packages/ads-wire-linkedin/test/run.test.ts`, `packages/ads-wire-linkedin/test/group-budget.test.ts`, `packages/ads-wire-linkedin/test/fixtures/readState/answer-completed.json`, `packages/ads-wire-linkedin/test/fixtures/readState/answer-group.json`

## The brief's question, per input

- **Can it start something that was paused?** `setRun`: only `startAgain: true` puts `status` in the body; anything that is no boolean throws. Whether `COMPLETED` hides a pause is the caller's to know. `setGroupTotal` never sends a status. For what stands still at its end, see 3 and 4.
- **Can it move an end further than asked?** No. The end is 00:00Z of the day after `endDay`, exclusive on both pages, so the last day runs in full and no more. Whether the day asked for is later than the one that stands is not known to the wire; both notes and the spec treat the two as raising.
- `startAt` goes out unchanged; `totalMinor` has to be a safe whole number above 0; the ids are digits only; the account comes from the context alone.

## Pages compared

Pages opened: on 23 December 2026, version `li-lms-2026-11`, through the fetch tool:
- `create-and-manage-campaign-groups`, whole. Update of the budget: `patch.$set.totalBudget` with `amount` (text) and `currencyCode`, as ours. `runSchedule.start` and `.end` are `long`, the end exclusive and required with a total. No sample has `runSchedule` in an update: the fixtures say so.
- `create-and-manage-campaigns`, as quotes. "Reactivate a Completed Campaign": `patch.$set` with `runSchedule` `{ end, start }` and `status` `ACTIVE`, the members of `setRun` with `startAgain`. The form without `status` is shown nowhere: the fixture says so. The sample of `readState/answer.json` agrees with the page's.
- `error-responses`, whole. The codes, statuses and texts of the error fixtures agree. It also names `INSUFFICIENT_CAMPAIGN_GROUP_BUDGET` (400, a campaign group needs a minimum available budget), useful for the live check of `setGroupTotal`.

## Also checked

- `src/wire.ts`, `src/adapter.ts` and `src/account-of.ts` are unchanged. No frozen contract file was changed. Nothing was copied, so no row in `THIRD_PARTY.md` is due.
- The harness: the rules, gaps and planted faults of the 28 are all still there and run a second time over the three; each of the 28 keeps its number of broken answers.
- Eight faults planted by hand in `run.ts` and `group-budget.ts` (another id accepted, an empty body read as "not found", an end equal to the start, `startAgain` unchecked, a word of any length, the wrong collection, a fixed currency, a wrong id in the answer) were each found by the tests, and taken out again.
- `docs/ARCHITECTURE.md` does not name the two new exports; TADL2S20 owns that section.

## Commands

- `pnpm test packages/ads-wire-linkedin`: 29 files, 1,877 tests, all passed. The conformance test printed `KAD14 28 of 28` and `KAD14 extras 3 of 3` before the repairs; its assertions of both lines passed after them.
- `tadl2-checks.mjs`: `free`, `scope`, `extras readState setRun setGroupTotal`, `fixtures TADL2S02` and `verified TADL2S02` ok; `report` red (problem 1).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after the repairs.
- The full `pnpm verify` was not run (contract, section 1).
