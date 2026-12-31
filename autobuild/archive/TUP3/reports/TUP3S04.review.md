# Review of TUP3S04

Two findings, both missing cases for the judge; the product code and the helper needed no change.

Ran: `pnpm test` of the five files of "Done when" 1 in one call: exit 0, 411 passed. "Done when" 2 with `api-keys/access.test.ts`: exit 0, 22 files, 487 passed. `pnpm test:contract` with the three isolation files: exit 0, 1318 passed. `assistant-actions.mjs --only-groups=personal` and `personal-tables.mjs`: ok. After the repair: `packages/server/test/personal` and `assistant/screens.test.ts`: exit 0, 19 files, 592 passed; `verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok. `pages-gen.ts` loaded with `tsx` alone (no vitest) placed 500 pages as 71 or 72 a round; no world of 500 pages was made. No whole run was made, as the brief says for the reviewer.
Planted: 18 different faults, one at a time, each with `pages-open`, `pages-generated` and `matrix` (the last one, and the repeats of the two that stayed green, with `pages-generated` alone); two stayed green and are red since the repair. The file was put back after each; `git diff --stat` shows the repaired test and the orchestrator's `autobuild/state.json` only. The list is below.
Callers: `openOwnPage` is used by the procedure `get` and by `pages-open.test.ts`; `cutOwnPage` by `openOwnPage` and by the raw judge in `pages-generated.test.ts`; `readOwnPage` is not exported and has the one caller `openOwnPage`. The names exported from `screens-gen.ts` only got the word `export`. The exports of `pages-gen.ts` are used by `pages-generated.test.ts` alone, and `rightsWorld`, `judgeOpened` with its reader and clock fit what the brief of TUP3S06 asks.
Read: the brief, the whole diff, the builder's report, `trimScreen` with what it calls, `share/open.ts`, `personal/makers.ts`, the start of `procedures/personal/pages.ts`, the places in the briefs of TUP3S05 and TUP3S06 that name this step's work. Of the column `screen`, only `openOwnPage` answers it, through `cutOwnPage`; the list in the builder's report is right.

## Findings

1. **Medium, test, repaired.** The judge counts the option ids of a hidden choice (the builder's line in `docs/DECISIONS.md` says so), but nothing proved it: with that line of `outOfReach` taken out, 51 of 51 tests passed. Added to the case "counts each id out of reach and no other": each of the six options, with its field written by hand, counts one leak where the field is out of reach and none where it is seen. Red now without the line, and with one field missing in `OPTIONS_OF`.
2. **Low, test, repaired.** An answer that is an error counts as `missing`, but no test held it: without that line all 51 passed, so a measure whose every call fails could have shown nothing wrong. Added the case "counts an answer that is an error, and what the error names": the error alone is one `missing`, a hidden id or a record's value in it is also a leak.

Both are in `packages/server/test/personal/pages-generated.test.ts`.

## The judge

What it does not count as a leak, none of it needing a change here:
- a word of the page's own (a caption, a filter's typed value) that stands in another block of the answer. The words are the owner's own, and a block with a hidden setting is counted by its id and by `checkScreen`;
- a wrong number in `removed` above 0. `pages-open.test.ts` holds it (red for `removed` never above 1);
- a word in an error answer that is neither an id nor a record's value. It still counts as `missing`;
- a difference between a hidden and an invented id, which the raw judge over 500 screens counts.

## Planted faults

| Fault | Red tests |
| --- | --- |
| `get` answers the stored screen | 23 |
| `cutOwnPage` with the policy of the system | 15 |
| an answer kept in memory for the next call | 9 |
| `removed` dropped (always 0) | 19 |
| `removed` never above 1 | 1 |
| the cut screen written back | 15 |
| `get` asks `personalCaller` for `change` | 3 |
| the judge passes over one hidden field | 3 |
| the judge takes `SEEN.full` for `SEEN.noRider` | 2 |
| the judge without the ids no record ever had | 1 |
| the judge without `checkScreen` | 2 |
| the judge without "a page with nothing to cut is not whole" | 2 |
| the judge without "it has lost a block" | 2 |
| the judge without the words that are not of the page | 1 |
| the judge without the members beside the four | 1 |
| the judge without the options of a hidden choice | 0, after the repair 3 |
| the judge without an error answer as `missing` | 0, after the repair 1 |
| the judge without the options of one field | after the repair 2 |

No frozen contract file was changed by the step or by this review.
